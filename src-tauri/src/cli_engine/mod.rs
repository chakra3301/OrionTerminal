//! Subscription-CLI subprocess engines (Phase 2c): OpenAI Codex CLI + Google
//! Gemini CLI. Mirrors `claude_cli`'s spawn/stream/cancel lifecycle and the
//! Orion MCP attachment, transcoding each engine's output into the
//! `claude:event`/`claude:exit` contract. Additive — no existing path changes.

pub mod codex;
pub mod config;
pub mod gemini;
pub mod transcode;

use once_cell::sync::Lazy;
use parking_lot::Mutex;
use serde::Serialize;
use std::collections::HashMap;
use std::process::Stdio;
#[cfg(not(target_os = "macos"))]
use std::process::Command;
use std::sync::Arc;
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command as TokioCommand;
use tokio::sync::Notify;

static CLI_CHILDREN: Lazy<Mutex<HashMap<String, Arc<Notify>>>> =
    Lazy::new(|| Mutex::new(HashMap::new()));

struct CliRun { id: String, cancel: Arc<Notify> }
impl CliRun {
    fn start(id: &str) -> Result<Self, String> {
        let mut runs = CLI_CHILDREN.lock();
        if runs.contains_key(id) { return Err("A CLI turn is already running or stopping for this chat".into()); }
        let cancel = Arc::new(Notify::new());
        runs.insert(id.into(), cancel.clone());
        Ok(Self { id: id.into(), cancel })
    }
}
impl Drop for CliRun {
    fn drop(&mut self) { CLI_CHILDREN.lock().remove(&self.id); }
}

fn reviewed_restricted_version(engine: CliEngine, output: &str) -> bool {
    let version = output.trim().strip_prefix("codex-cli ").unwrap_or(output.trim());
    // 0.163 re-reviewed 2026-10-21: every flag in `restrict_args` still exists and a
    // restricted turn could not run shell commands or write files.
    let prefixes: &[&str] = match engine { CliEngine::Codex => &["0.154.", "0.163."], CliEngine::Gemini => &["0.47."] };
    prefixes.iter().any(|prefix| version.strip_prefix(prefix).is_some_and(|patch| !patch.is_empty() && patch.bytes().all(|b| b.is_ascii_digit())))
}

const FX_RECOVERY_CODEX: &str = "codex-cli 0.169.0";

// An empty grant is an explicit policy. Never extend this review to an
// unrestricted request, a nonempty grant, an adjacent patch or an FX resume.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ToolFreeProfile { Codex169, Codex177, Gemini61 }

fn tool_free_profile(engine: CliEngine, output: &str, tools: Option<&[String]>) -> Option<ToolFreeProfile> {
    if !tools.is_some_and(<[String]>::is_empty) { return None; }
    match (engine, output.trim()) {
        (CliEngine::Codex, FX_RECOVERY_CODEX) => Some(ToolFreeProfile::Codex169),
        (CliEngine::Codex, "codex-cli 0.177.3") => Some(ToolFreeProfile::Codex177),
        (CliEngine::Gemini, "0.61.0") if cfg!(target_os = "macos") => Some(ToolFreeProfile::Gemini61),
        _ => None,
    }
}

fn fx_recovery_tools<'a>(engine: CliEngine, chat: &str, tools: Option<&'a [String]>) -> Option<&'a [String]> {
    if !cfg!(unix) || engine != CliEngine::Codex || !chat.starts_with("xdesign.fxThread.") {
        return None;
    }
    tools.filter(|tools| !tools.is_empty() && tools.iter().all(|tool| {
        tool.strip_prefix("mcp__orion__orion_fx_").is_some_and(|name| !name.is_empty())
    }))
}

#[derive(Serialize, Clone)]
struct EventPayload {
    #[serde(rename = "chatId")]
    chat_id: String,
    event: serde_json::Value,
}
#[derive(Serialize, Clone)]
struct ExitPayload {
    #[serde(rename = "chatId")]
    chat_id: String,
    code: Option<i32>,
    error: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CliEngine {
    Codex,
    Gemini,
}

impl CliEngine {
    pub fn from_str(s: &str) -> Option<CliEngine> {
        match s {
            "codex_cli" => Some(CliEngine::Codex),
            "gemini_cli" => Some(CliEngine::Gemini),
            _ => None,
        }
    }
}

/// Spawn parameters built by each engine's `prepare`, consumed by the shared
/// spawn+stream loop (`cli_send`).
#[derive(Debug, Clone)]
pub struct SpawnSpec {
    pub program: String,
    pub args: Vec<String>,
    pub envs: Vec<(String, String)>,
    pub cwd: String,
    /// Data to write to the child's stdin (prompt for engines that read stdin),
    /// then close. None = stdin null.
    pub stdin_data: Option<String>,
    pub _configs: Vec<crate::mcp_config::ScopedConfig>,
    _gemini_home: Option<std::sync::Arc<gemini::ToolFreeHome>>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct CliStatus {
    pub installed: bool,
    pub logged_in: bool,
    pub version: Option<String>,
    pub detail: String,
    pub auth_mode: Option<String>,
    pub subscription_ready: bool,
    pub image_ready: bool,
}

fn codex_logged_in_from(status_exit_ok: bool) -> bool {
    status_exit_ok
}
fn gemini_logged_in_from(creds_exists: bool) -> bool {
    creds_exists
}

fn protocol_diagnostic(event: &serde_json::Value) -> Option<String> {
    if event.get("type")?.as_str()? != "stderr" { return None; }
    let text = event.get("text")?.as_str()?;
    let parsed = serde_json::from_str::<serde_json::Value>(text).ok();
    let detail = parsed.as_ref().and_then(|value| value.pointer("/error/message"))
        .and_then(|value| value.as_str()).unwrap_or(text);
    Some(detail.chars().take(2048).collect())
}

fn cli_exit_error(engine: CliEngine, code: Option<i32>, stderr: &str) -> Option<String> {
    let code = code.filter(|code| *code != 0)?;
    let label = match engine {
        CliEngine::Codex => "Codex",
        CliEngine::Gemini => "Gemini",
    };
    let detail = stderr.trim();
    Some(if detail.is_empty() {
        format!("{label} CLI exited with code {code}")
    } else {
        format!("{label} CLI exited with code {code}: {detail}")
    })
}

fn detail_for(engine: CliEngine, installed: bool, logged_in: bool) -> String {
    match (installed, logged_in) {
        (false, _) => match engine {
            CliEngine::Codex => "Codex CLI not found. Install: npm i -g @openai/codex".into(),
            CliEngine::Gemini => {
                "Gemini CLI not found. Install: npm i -g @google/gemini-cli".into()
            }
        },
        (true, false) => match engine {
            CliEngine::Codex => "Installed. Run `codex login` to sign in to ChatGPT.".into(),
            CliEngine::Gemini => {
                "Installed. Run `gemini` once and choose Login with Google.".into()
            }
        },
        (true, true) => "Ready.".into(),
    }
}

fn applescript_string(s: &str) -> String {
    let mut out = String::from("\"");
    for ch in s.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            _ => out.push(ch),
        }
    }
    out.push('"');
    out
}

async fn probe_version(bin: &str) -> Option<String> {
    let out = crate::connector_status::probe(bin, &["--version"]).await?;
    if !out.status.success() {
        return None;
    }
    Some(String::from_utf8_lossy(&out.stdout).trim().to_string())
}

#[tauri::command]
pub async fn cli_login(engine: String) -> Result<(), String> {
    let _account = crate::cli_auth::change_account(&engine)?;
    let (bin, label) = match engine.as_str() {
        "claude" => ("claude", "Claude subscription login"),
        "codex_cli" => ("codex", "Codex ChatGPT login"),
        "gemini_cli" => ("gemini", "Gemini Google login"),
        _ => return Err("Unknown subscription connector".into()),
    };
    if probe_version(bin).await.is_none() {
        return Err(format!("{bin} CLI not found. Install it before connecting."));
    }
    crate::cli_auth::validate_login(&engine).await?;
    let script = crate::cli_auth::terminal_script(&engine)?;
    let _ = label;
    #[cfg(target_os = "macos")]
    {
        let mut command = TokioCommand::new("osascript");
        command            .args([
                "-e",
                "tell application \"Terminal\" to activate",
                "-e",
                &format!(
                    "tell application \"Terminal\" to do script {}",
                    applescript_string(&script)
                ),
            ]).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).kill_on_drop(true);
        let status = tokio::time::timeout(std::time::Duration::from_secs(30), command.status()).await
            .map_err(|_| "Opening Terminal timed out. Check macOS automation permissions.".to_string())?
            .map_err(|_| "Could not open the login terminal.".to_string())?;
        if !status.success() { return Err("Could not open Terminal. Allow Orion to control Terminal in macOS Privacy & Security → Automation, then retry.".into()); }
        return Ok(());
    }

    #[cfg(target_os = "windows")]
    {
        Command::new("cmd")
            .args(["/C", "start", label, "cmd", "/K", &script])
            .spawn()
            .map_err(|e| format!("failed to open login terminal: {e}"))?;
        return Ok(());
    }

    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    {
        let terminals: &[(&str, &[&str])] = &[
            ("x-terminal-emulator", &["-e", "sh", "-lc"]),
            ("gnome-terminal", &["--", "sh", "-lc"]),
            ("konsole", &["-e", "sh", "-lc"]),
            ("xterm", &["-e", "sh", "-lc"]),
        ];
        let mut last_err = String::new();
        for (program, args) in terminals {
            let mut cmd = Command::new(program);
            cmd.args(*args).arg(&script);
            match cmd.spawn() {
                Ok(_) => return Ok(()),
                Err(e) => last_err = e.to_string(),
            }
        }
        Err(format!("failed to open a login terminal: {last_err}"))
    }
}

#[tauri::command]
pub async fn cli_status(engine: String) -> CliStatus {
    let eng = match CliEngine::from_str(&engine) {
        Some(e) => e,
        None => {
            return CliStatus {
                installed: false,
                logged_in: false,
                version: None,
                detail: "unknown engine".into(),
                auth_mode: None,
                subscription_ready: false,
                image_ready: false,
            }
        }
    };
    match eng {
        CliEngine::Codex => {
            let version = probe_version("codex").await;
            let installed = version.is_some();
            let logged_in = if installed {
                codex_logged_in_from(
                    crate::connector_status::probe("codex", &["login", "status"])
                        .await
                        .map(|out| out.status.success())
                        .unwrap_or(false),
                )
            } else {
                false
            };
            let subscription = if logged_in {
                Some(crate::codex_subscription::status())
            } else {
                None
            };
            let detail = subscription
                .as_ref()
                .map(|status| status.detail.clone())
                .unwrap_or_else(|| detail_for(eng, installed, logged_in));
            CliStatus {
                installed,
                logged_in,
                version,
                detail,
                auth_mode: subscription
                    .as_ref()
                    .and_then(|status| status.auth_mode.clone()),
                subscription_ready: subscription
                    .as_ref()
                    .is_some_and(|status| status.subscription_ready),
                image_ready: subscription
                    .as_ref()
                    .is_some_and(|status| status.image_ready),
            }
        }
        CliEngine::Gemini => {
            let version = probe_version("gemini").await;
            let installed = version.is_some();
            let creds = crate::cli_auth::cli_auth_scope("gemini_cli".into()).ok()
                .is_some_and(|scope| std::path::Path::new(&scope.directory).join("oauth_creds.json").is_file());
            let logged_in = installed && gemini_logged_in_from(creds);
            let detail = detail_for(eng, installed, logged_in);
            CliStatus {
                installed,
                logged_in,
                version,
                detail,
                auth_mode: None,
                subscription_ready: false,
                image_ready: false,
            }
        }
    }
}

#[tauri::command]
pub async fn cli_subscription_fingerprint(
    engine: String,
    project_root: Option<String>,
) -> Result<Option<String>, String> {
    let _account = crate::cli_auth::use_account(&engine)?;
    match engine.as_str() {
        "claude" => crate::connector_status::require_claude_subscription(true).await,
        "codex_cli" => Ok(crate::codex_subscription::recovery_identity()),
        "gemini_cli" => Ok(gemini::recovery_identity(&codex::working_dir(project_root.as_deref()))),
        _ => Err("Unknown subscription connector.".into()),
    }
}

#[tauri::command]
pub async fn cli_send(
    app: AppHandle,
    engine: String,
    chat_id: String,
    prompt: String,
    project_root: Option<String>,
    session_id: Option<String>,
    model: String,
    system_append: String,
    image_path: Option<String>,
    allowed_tools: Option<Vec<String>>,
    ui_run_id: Option<String>,
    checkpoint_turn_id: Option<String>,
    cli_recovery: Option<crate::runtime::journal::CliRecoveryRequest>,
    expected_account: Option<String>,
    workflow: Option<crate::runtime::workflow::Workflow>,
) -> Result<(), String> {
    use crate::runtime::journal::{CliProgress, ConnectorCheckpoint, RecoveryConnector, CONTINUE};

    crate::ui_bridge::validate_run_id(ui_run_id.as_deref())?;
    let eng = CliEngine::from_str(&engine).ok_or_else(|| format!("unknown engine: {engine}"))?;
    let _account = crate::cli_auth::use_account(&engine)?;
    let run = CliRun::start(&chat_id)?;
    let cancel = run.cancel.clone();
    let allowed_tools = crate::mcp_grants::normalized(allowed_tools.as_deref())?;
    let mut fx_tools = None;
    let mut tool_free = None;
    if allowed_tools.is_some() {
        let program = match eng { CliEngine::Codex => "codex", CliEngine::Gemini => "gemini" };
        let output = tokio::select! {
            biased;
            _ = cancel.notified() => return Err("Cancelled before CLI start".into()),
            output = crate::connector_status::probe(program, &["--version"]) => output,
        };
        let version = output.filter(|out| out.status.success()).map(|out| String::from_utf8_lossy(&out.stdout).into_owned());
        tool_free = version.as_deref().and_then(|v| tool_free_profile(eng, v, allowed_tools.as_deref()));
        if cli_recovery.is_some() && image_path.is_none()
            && version.as_deref().is_some_and(|version| version.trim() == FX_RECOVERY_CODEX) {
            fx_tools = fx_recovery_tools(eng, &chat_id, allowed_tools.as_deref());
        }
        if fx_tools.is_none() && tool_free.is_none() && !version.as_deref().is_some_and(|version| reviewed_restricted_version(eng, version)) {
            let supported = match (eng, allowed_tools.as_deref()) {
                (CliEngine::Codex, Some([])) => "Codex 0.177.3, 0.169.0, 0.163.x or 0.154.x",
                (CliEngine::Codex, _) => "Codex 0.163.x or 0.154.x, or 0.169.0 for eligible FX Assist runs",
                (CliEngine::Gemini, Some([])) if cfg!(target_os = "macos") => "Gemini 0.61.0 or 0.47.x",
                (CliEngine::Gemini, _) => "Gemini 0.47.x",
            };
            return Err(format!("This task requires {supported}. Check the CLI version in Providers. No model request was started."));
        }
    }
    if eng == CliEngine::Codex && !crate::codex_subscription::status().subscription_ready {
        return Err("ChatGPT subscription login is required. Connect in Providers; API-key authentication will not be used for this subscription connector.".into());
    }
    let connector = match eng {
        CliEngine::Codex => RecoveryConnector::CodexCli,
        CliEngine::Gemini => RecoveryConnector::GeminiCli,
    };
    let scoped_fx = fx_tools.is_some();
    let resume_chat = cli_recovery.as_ref().is_some_and(|request| request.resume_chat);
    let project_root = if scoped_fx { None } else { project_root };
    let requested_cwd = codex::working_dir(project_root.as_deref());
    let projectless_recovery = eng == CliEngine::Codex && project_root.is_none();
    let has_image = image_path.is_some();
    let native_account = if cli_recovery.is_some() || expected_account.is_some() {
        match eng {
            CliEngine::Codex => crate::codex_subscription::recovery_identity(),
            CliEngine::Gemini => gemini::recovery_identity(&requested_cwd),
        }
    } else {
        None
    };
    crate::connector_status::check_account(expected_account.as_deref(), native_account.as_deref())?;
    let cwd = if scoped_fx {
        let turn = checkpoint_turn_id.as_deref().ok_or("The saved FX turn is missing.")?;
        crate::fs_ops::fx_cli_work_dir(turn, resume_chat)?
    } else {
        requested_cwd
    };
    let binding = cli_recovery
        .as_ref()
        .filter(|request| cfg!(unix) && (scoped_fx || allowed_tools.is_none() && !chat_id.starts_with("xdesign.fxThread."))
            && (!has_image || projectless_recovery && !request.resume_chat && request.project_id.is_none()))
        .and_then(|request| {
            let root = project_root.as_deref().or(projectless_recovery.then_some(cwd.as_str()))?;
            let binding = request.binding(native_account.as_deref()?, root, &model, &system_append)?;
            Some(if scoped_fx {
                crate::runtime::journal::fx_cli_binding(&binding, &chat_id, FX_RECOVERY_CODEX, fx_tools?)
            } else { binding })
        });
    let resume_project = cli_recovery.as_ref().and_then(|request| request.project_id.as_deref());
    let (mut checkpoint, resumed_session) = if resume_chat || resume_project.is_some() {
        let name = connector.name();
        let binding = binding.as_deref().ok_or_else(|| format!("This {name} account or tool policy cannot resume a saved turn."))?;
        let turn = checkpoint_turn_id.clone().ok_or("The saved turn is missing.")?;
        let project = match (resume_chat, resume_project, project_root.as_deref()) {
            (false, Some(id), Some(root)) => Some((id, root)),
            (true, None, None) if projectless_recovery => None,
            _ => return Err("Open the saved workspace or conversation before resuming.".into()),
        };
        let (checkpoint, session) = ConnectorCheckpoint::resume_cli(
            &app, &chat_id, turn, project, binding, connector,
        )?;
        (Some(checkpoint), Some(session))
    } else {
        (None, None)
    };

    let continuation = resumed_session.is_some();
    let prompt = if continuation { CONTINUE } else { &prompt };
    let system = if continuation { "" } else { &system_append };
    let session = resumed_session.as_deref().or(session_id.as_deref().filter(|_| !scoped_fx));
    let mut spec = match eng {
        CliEngine::Codex => codex::prepare(
            &app, prompt, Some(&cwd), session, &model, system,
            allowed_tools.as_deref(), ui_run_id.as_deref(), scoped_fx, tool_free,
        ),
        CliEngine::Gemini => gemini::prepare(
            &app, prompt, project_root.as_deref(), session, &model, system,
            allowed_tools.as_deref(), ui_run_id.as_deref(), tool_free == Some(ToolFreeProfile::Gemini61),
        ),
    }?;

    if let Some(path) = image_path.filter(|p| !p.trim().is_empty()) {
        if eng != CliEngine::Codex {
            return Err("Image attachments are not supported by this CLI connector yet.".into());
        }
        let meta = std::fs::metadata(&path).map_err(|e| format!("read attachment: {e}"))?;
        if !meta.is_file() || meta.len() > 20 * 1024 * 1024 {
            return Err("Image attachment must be a file smaller than 20 MB.".into());
        }
        let at = spec.args.len() - 1;
        spec.args.splice(at..at, ["--image".into(), path, "--".into()]);
    }
    tokio::select! {
        biased;
        _ = cancel.notified() => return Err("Cancelled before CLI start".into()),
        _ = std::future::ready(()) => {}
    }
    let mut cmd = TokioCommand::new(&spec.program);
    cmd.args(&spec.args);
    cmd.current_dir(&spec.cwd);
    cmd.env("PATH", crate::agent_cli::connector_path(&spec.program));
    subscription_environment(eng, &mut cmd);
    if tool_free == Some(ToolFreeProfile::Gemini61) {
        for key in ["GOOGLE_APPLICATION_CREDENTIALS", "GOOGLE_CLOUD_ACCESS_TOKEN", "GOOGLE_GENAI_USE_GCA",
            "GOOGLE_GEMINI_BASE_URL", "GOOGLE_VERTEX_BASE_URL", "CLOUD_SHELL", "GEMINI_SYSTEM_MD"] {
            cmd.env_remove(key);
        }
    }
    for (k, v) in &spec.envs {
        cmd.env(k, v);
    }
    crate::cli_auth::apply_profile(&mut cmd);
    cmd.stdin(if spec.stdin_data.is_some() {
        Stdio::piped()
    } else {
        Stdio::null()
    });
    cmd.stdout(Stdio::piped());
    cmd.stderr(Stdio::piped());
    cmd.kill_on_drop(true);

    if checkpoint.is_none() {
        checkpoint = ConnectorCheckpoint::begin(
            &app, &chat_id, checkpoint_turn_id, match eng { CliEngine::Codex => "the previous Codex run", CliEngine::Gemini => "the previous Gemini run" }, project_root.as_deref(),
        )?;
    }
    let budget = crate::runtime::workflow::Budget::open(&app, workflow)?;
    let (mut child, mut process_group) = budget.dispatch(|_| {
        crate::process_group::spawn(&mut cmd).map_err(|e| {
            format!(
                "failed to spawn `{}` — is the CLI installed and on PATH? ({})",
                spec.program, e
            )
        })
    })?;
    let mut progress = binding.and_then(|binding| {
        let checkpoint = checkpoint.as_ref()?;
        if has_image && !checkpoint.can_track_cli_image() {
            return None;
        }
        CliProgress::new(checkpoint, connector, binding, child.id()?, resumed_session, fx_tools)
    });

    if let Some(data) = spec.stdin_data {
        if let Some(mut stdin) = child.stdin.take() {
            tokio::spawn(async move {
                let _ = stdin.write_all(data.as_bytes()).await;
                let _ = stdin.shutdown().await;
            });
        }
    }

    let stdout = child.stdout.take().ok_or_else(|| "no stdout".to_string())?;
    let stderr = child.stderr.take().ok_or_else(|| "no stderr".to_string())?;

    let app_loop = app.clone();
    let chat_loop = chat_id.clone();
    let app_stderr = app.clone();
    let chat_stderr = chat_id.clone();
    let stderr_task = tokio::spawn(async move {
        let mut captured = String::new();
        let mut lines = BufReader::new(stderr).lines();
        while let Ok(Some(text)) = lines.next_line().await {
            let _ = app_stderr.emit(
                "claude:event",
                EventPayload {
                    chat_id: chat_stderr.clone(),
                    event: serde_json::json!({ "type": "stderr", "text": text }),
                },
            );
            if captured.len() < 16 * 1024 {
                if !captured.is_empty() {
                    captured.push('\n');
                }
                let remaining = 16 * 1024 - captured.len();
                captured.extend(text.chars().take(remaining));
            }
        }
        captured
    });
    let mut lines = BufReader::new(stdout).lines();
    let mut codex_state = transcode::CodexState::default();
    let mut gemini_state = transcode::GeminiState::default();
    let mut protocol_error = String::new();

    let result: Result<Option<i32>, String> = async {
        loop {
            tokio::select! {
                _ = cancel.notified() => {
                    process_group.terminate();
                    let _ = child.kill().await;
                    let _ = child.wait().await;
                    return Ok(None);
                }
                line = lines.next_line() => {
                    match line {
                        Ok(Some(text)) => {
                            if let Some((progress, checkpoint)) = progress.as_mut().zip(checkpoint.as_ref()) {
                                if let Ok(event) = serde_json::from_str(&text) {
                                    progress.observe(checkpoint, &event)?;
                                }
                            }
                            let events = match eng {
                                CliEngine::Codex => transcode::codex_line_to_events(&text, &mut codex_state),
                                CliEngine::Gemini => transcode::gemini_line_to_events(&text, &mut gemini_state),
                            };
                            for mut ev in events {
                                if ev.get("usage").is_some_and(|usage| usage.is_object()) {
                                    ev["usage_run_id"] = serde_json::json!(ui_run_id);
                                }
                                if let Some(detail) = protocol_diagnostic(&ev) { protocol_error = detail; }
                                if checkpoint.as_mut().is_some_and(|checkpoint| checkpoint.observe(&ev)) {
                                    continue;
                                }
                                let _ = app_loop.emit("claude:event", EventPayload {
                                    chat_id: chat_loop.clone(), event: ev });
                            }
                        }
                        Ok(None) => {
                            let status = child.wait().await.map_err(|e| e.to_string())?;
                            process_group.disarm();
                            if status.success() {
                                if let Some(progress) = &progress {
                                    progress.confirmed_session()?;
                                }
                            }
                            return Ok(status.code());
                        }
                        Err(e) => { process_group.terminate(); let _ = child.kill().await; return Err(e.to_string()); }
                    }
                }
            }
        }
    }
    .await;
    if result.is_err() {
        process_group.terminate();
        let _ = child.kill().await;
    }
    let stderr_text = stderr_task.await.unwrap_or_default();

    let result = match checkpoint.map(|checkpoint| checkpoint.finish(&result)).transpose() {
        Ok(event) => {
            if let Some(event) = event.flatten() {
                let _ = app.emit("claude:event", EventPayload { chat_id: chat_id.clone(), event });
            }
            result
        }
        Err(error) => Err(error),
    };
    match result {
        Ok(code) => {
            let detail = if protocol_error.is_empty() { &stderr_text } else { &protocol_error };
            let error = cli_exit_error(eng, code, detail);
            let _ = app.emit(
                "claude:exit",
                ExitPayload {
                    chat_id,
                    code,
                    error: error.clone(),
                },
            );
            error.map_or(Ok(()), Err)
        }
        Err(e) => {
            let _ = app.emit(
                "claude:exit",
                ExitPayload {
                    chat_id,
                    code: None,
                    error: Some(e.clone()),
                },
            );
            Err(e)
        }
    }
}

#[tauri::command]
pub fn cli_cancel(chat_id: String) -> Result<(), String> {
    if let Some(n) = CLI_CHILDREN.lock().get(&chat_id) {
        n.notify_one();
    }
    Ok(())
}

pub(crate) fn subscription_environment(engine: CliEngine, cmd: &mut TokioCommand) {
    cmd.env_remove("NODE_OPTIONS").env_remove("NODE_PATH");
    let keys: &[&str] = match engine {
        CliEngine::Codex => &["OPENAI_API_KEY", "CODEX_API_KEY", "OPENAI_BASE_URL"],
        CliEngine::Gemini => &["GEMINI_API_KEY", "GOOGLE_API_KEY", "GOOGLE_GENAI_USE_VERTEXAI", "CODE_ASSIST_ENDPOINT"],
    };
    for key in keys { cmd.env_remove(key); }
}

#[cfg(test)]
mod engine_tests {
    use super::CliEngine;

    #[test]
    fn subscription_environment_preserves_auth_homes_not_api_overrides() {
        for (engine, keys) in [
            (CliEngine::Codex, vec!["OPENAI_API_KEY", "CODEX_API_KEY", "OPENAI_BASE_URL"]),
            (CliEngine::Gemini, vec!["GEMINI_API_KEY", "GOOGLE_API_KEY", "GOOGLE_GENAI_USE_VERTEXAI", "CODE_ASSIST_ENDPOINT"]),
        ] {
            let mut cmd = super::TokioCommand::new("fixture");
            cmd.env("CODEX_HOME", "/isolated");
            super::subscription_environment(engine, &mut cmd);
            let env: std::collections::HashMap<_, _> = cmd.as_std().get_envs().collect();
            for key in keys.into_iter().chain(["NODE_OPTIONS", "NODE_PATH"]) {
                assert_eq!(env.get(std::ffi::OsStr::new(key)), Some(&None));
            }
            assert_eq!(env.get(std::ffi::OsStr::new("CODEX_HOME")), Some(&Some(std::ffi::OsStr::new("/isolated"))));
        }
    }

    #[test]
    fn unknown_cli_revisions_do_not_inherit_reviewed_permissions() {
        use super::reviewed_restricted_version as reviewed;
        assert!(reviewed(CliEngine::Codex, "codex-cli 0.154.0\n"));
        assert!(reviewed(CliEngine::Codex, "codex-cli 0.163.0\n"));
        assert!(!reviewed(CliEngine::Codex, "codex-cli 0.164.0"));
        assert!(reviewed(CliEngine::Gemini, "0.47.0\n"));
        assert!(!reviewed(CliEngine::Codex, "codex-cli 0.155.0"));
        assert!(!reviewed(CliEngine::Gemini, "0.47.0-nightly"));
        assert!(!reviewed(CliEngine::Gemini, ""));
    }

    #[test]
    fn photo_profiles_require_exact_versions_and_zero_grants() {
        use super::{tool_free_profile as profile, ToolFreeProfile::*};
        assert_eq!(profile(CliEngine::Codex, "codex-cli 0.169.0", Some(&[])), Some(Codex169));
        assert_eq!(profile(CliEngine::Codex, "codex-cli 0.177.3\n", Some(&[])), Some(Codex177));
        #[cfg(target_os = "macos")]
        assert_eq!(profile(CliEngine::Gemini, "0.61.0\n", Some(&[])), Some(Gemini61));
        for (engine, version) in [(CliEngine::Codex, "codex-cli 0.177.3"),
            (CliEngine::Codex, "codex-cli 0.169.0"), (CliEngine::Gemini, "0.61.0")] {
            assert_eq!(profile(engine, version, None), None);
            assert_eq!(profile(engine, version, Some(&["Read".into()])), None);
            assert_eq!(profile(engine, version, Some(&["mcp__orion__orion_fx_edit".into()])), None);
            assert!(!super::reviewed_restricted_version(engine, version));
        }
        for version in ["codex-cli 0.177.4", "codex-cli 0.169.1", "0.177.3", "0.61.1", "0.61.0-beta", ""] {
            for engine in [CliEngine::Codex, CliEngine::Gemini] {
                assert_eq!(profile(engine, version, Some(&[])), None);
            }
        }
    }

    #[tokio::test]
    async fn cancellation_during_preflight_is_retained_and_blocks_replacement() {
        let id = format!("preflight-test-{}", ulid::Ulid::new());
        let run = super::CliRun::start(&id).unwrap();
        super::cli_cancel(id.clone()).unwrap();
        assert!(super::CliRun::start(&id).is_err());
        tokio::time::timeout(std::time::Duration::from_millis(100), run.cancel.notified()).await.unwrap();
        drop(run);
        assert!(super::CliRun::start(&id).is_ok());
    }
    #[test]
    fn parses_known_engines() {
        assert_eq!(CliEngine::from_str("codex_cli"), Some(CliEngine::Codex));
        assert_eq!(CliEngine::from_str("gemini_cli"), Some(CliEngine::Gemini));
        assert_eq!(CliEngine::from_str("anthropic"), None);
    }
    #[test]
    fn auth_decisions_and_detail_copy() {
        use super::{codex_logged_in_from, detail_for, gemini_logged_in_from, CliEngine};
        assert!(codex_logged_in_from(true));
        assert!(!codex_logged_in_from(false));
        assert!(gemini_logged_in_from(true));
        assert!(detail_for(CliEngine::Codex, false, false).contains("npm i -g @openai/codex"));
        assert!(detail_for(CliEngine::Gemini, true, false).contains("Login with Google"));
        assert_eq!(detail_for(CliEngine::Codex, true, true), "Ready.");
    }
    #[test]
    fn protocol_errors_reach_the_exit_error_without_raw_json_wrapping() {
        let event = serde_json::json!({"type":"stderr", "text": "{\"error\":{\"message\":\"This model is not supported with a ChatGPT account\"}}"});
        let detail = super::protocol_diagnostic(&event).unwrap();
        assert_eq!(detail, "This model is not supported with a ChatGPT account");
        assert!(super::cli_exit_error(super::CliEngine::Codex, Some(1), &detail).unwrap().contains(&detail));
        assert!(super::protocol_diagnostic(&serde_json::json!({"type":"assistant"})).is_none());
        let large = serde_json::json!({"type":"stderr", "text":"é".repeat(5000)});
        assert_eq!(super::protocol_diagnostic(&large).unwrap().chars().count(), 2048);
    }

    #[test]
    fn nonzero_cli_exit_surfaces_stderr() {
        use super::{cli_exit_error, CliEngine};
        assert_eq!(cli_exit_error(CliEngine::Codex, Some(0), "warning"), None);
        assert_eq!(cli_exit_error(CliEngine::Codex, None, "cancelled"), None);
        assert_eq!(
            cli_exit_error(CliEngine::Codex, Some(2), "unexpected argument '-a'"),
            Some("Codex CLI exited with code 2: unexpected argument '-a'".into())
        );
    }
}
