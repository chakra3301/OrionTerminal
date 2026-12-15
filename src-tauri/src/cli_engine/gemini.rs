//! Gemini CLI spawn spec: writes an isolated system-settings JSON (Orion MCP
//! server, injected via `GEMINI_CLI_SYSTEM_SETTINGS_PATH` so the user's real
//! config is untouched) + a persona system-prompt file, then builds the
//! `gemini -p -o stream-json` invocation. Pure arg-builder is unit-tested.

use crate::cli_engine::SpawnSpec;
use tauri::{AppHandle, Manager};

/// Bind recovery to the same on-disk OAuth account. Access tokens can
/// refresh during the turn, so fingerprint the refresh credential. The
/// generated system settings already enforce first-party Google sign-in.
pub(super) fn recovery_identity(project_root: &str) -> Option<String> {
    use sha2::{Digest, Sha256};
    use std::io::Read;

    // The CLI can also pick a different credential from env, a project .env,
    // or encrypted storage. In those cases a cached JSON token proves nothing.
    const OVERRIDES: &[&str] = &[
        "GEMINI_FORCE_ENCRYPTED_FILE_STORAGE",
        "GOOGLE_APPLICATION_CREDENTIALS",
        "GOOGLE_CLOUD_ACCESS_TOKEN",
        "GOOGLE_GENAI_USE_GCA",
        "CLOUD_SHELL",
    ];
    if OVERRIDES
        .iter()
        .any(|name| std::env::var_os(name).is_some_and(|v| !v.is_empty()))
    {
        return None;
    }
    fn read_local_file(path: &std::path::Path) -> Option<Vec<u8>> {
        const MAX_BYTES: u64 = 64 * 1024;
        let meta = path.metadata().ok()?;
        if !meta.is_file() || meta.len() > MAX_BYTES {
            return None;
        }
        let mut bytes = Vec::new();
        std::fs::File::open(path)
            .ok()?
            .take(MAX_BYTES + 1)
            .read_to_end(&mut bytes)
            .ok()?;
        (bytes.len() as u64 <= MAX_BYTES).then_some(bytes)
    }
    let profile = crate::cli_auth::cli_auth_scope("gemini_cli".into()).ok()?;
    let directory = std::fs::canonicalize(profile.directory).ok()?;
    let workspace = std::fs::canonicalize(project_root).ok()?;
    let home = std::env::var_os("HOME").map(std::path::PathBuf::from);
    for base in workspace.ancestors().chain(home.as_deref()) {
        for path in [base.join(".env"), base.join(".gemini/.env")] {
            if path.try_exists().ok()? {
                let env = String::from_utf8(read_local_file(&path)?).ok()?;
                if OVERRIDES.iter().any(|name| env.contains(name)) {
                    return None;
                }
            }
        }
    }
    let oauth: serde_json::Value =
        serde_json::from_slice(&read_local_file(&directory.join("oauth_creds.json"))?).ok()?;
    if !oauth["type"].is_null() && oauth["type"] != "authorized_user" {
        return None;
    }
    let refresh = oauth["refresh_token"]
        .as_str()
        .filter(|token| !token.is_empty())?;
    Some(format!(
        "{:x}",
        Sha256::digest(serde_json::json!([directory, refresh]).to_string())
    ))
}

/// Build the `gemini` headless argv. Prompt passed via -p (Gemini reads it as
/// an arg in non-interactive mode). Orion's MCP server is trusted explicitly;
/// that must not implicitly approve arbitrary native shell commands.
pub fn gemini_args(model: &str, prompt: &str, session_id: Option<&str>) -> Vec<String> {
    let mut a = vec![
        "-p".into(),
        prompt.into(),
        "-o".into(),
        "stream-json".into(),
        "-m".into(),
        model.into(),
        "--skip-trust".into(),
        "--approval-mode".into(),
        "default".into(),
    ];
    if let Some(sid) = session_id.filter(|s| !s.is_empty()) {
        a.push("--resume".into());
        a.push(sid.to_string());
    }
    a
}

// Gemini 0.61 ignores non-root system files. Give zero-grant requests an
// empty working directory and a private user profile without inherited tools.
#[derive(Debug)]
pub(super) struct ToolFreeHome(std::path::PathBuf);

impl Drop for ToolFreeHome {
    fn drop(&mut self) {
        // remove_dir_all unlinks symlinks without following them.
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

impl ToolFreeHome {
    #[cfg(target_os = "macos")]
    fn create(parent: &std::path::Path, account: &std::path::Path) -> Result<Self, String> {
        use std::os::unix::fs::{symlink, DirBuilderExt};
        let login = account.join("oauth_creds.json");
        if !login.is_absolute() || !login.symlink_metadata().is_ok_and(|m| m.is_file()) {
            return Err("Connect Google Gemini in Providers before using this model.".into());
        }
        let path = parent.join(format!("gemini-{}", ulid::Ulid::new()));
        std::fs::DirBuilder::new().mode(0o700).create(&path).map_err(|e| e.to_string())?;
        let home = Self(path);
        let config = home.0.join(".gemini");
        std::fs::create_dir(&config).map_err(|e| e.to_string())?;
        let settings = serde_json::json!({
            "security": {"auth": {"selectedType":"oauth-personal", "enforcedType":"oauth-personal", "useExternal":false}},
            "tools": {"core":[], "discoveryCommand":"", "callCommand":""},
            "admin": {"mcp":{"enabled":false}, "extensions":{"enabled":false}, "skills":{"enabled":false}},
            "hooksConfig": {"enabled":false},
            "privacy": {"usageStatisticsEnabled":false},
            "general": {"enableAutoUpdate":false}
        });
        crate::mcp_config::write_private(&config.join("settings.json"), settings.to_string().as_bytes())
            .map_err(|e| e.to_string())?;
        // Share the CLI's existing login in place. Copying it would fork token refreshes.
        symlink(login, config.join("oauth_creds.json")).map_err(|e| e.to_string())?;
        Ok(home)
    }

    #[cfg(not(target_os = "macos"))]
    fn create(_: &std::path::Path, _: &std::path::Path) -> Result<Self, String> {
        Err("This Gemini profile is only available on macOS.".into())
    }
}

pub(super) fn prepare(
    app: &AppHandle,
    prompt: &str,
    project_root: Option<&str>,
    session_id: Option<&str>,
    model: &str,
    system_append: &str,
    allowed_tools: Option<&[String]>,
    ui_run_id: Option<&str>,
    tool_free: bool,
) -> Result<SpawnSpec, String> {
    crate::mcp_grants::orion_only(allowed_tools)?;
    let cwd = project_root
        .filter(|p| !p.trim().is_empty())
        .map(|p| p.to_string())
        .or_else(|| std::env::var("HOME").ok())
        .unwrap_or_else(|| ".".into());

    let config_dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    let gem_dir = config_dir.join("cli-engines");
    std::fs::create_dir_all(&gem_dir).map_err(|e| e.to_string())?;

    let mut configs = Vec::new();
    let mut home = None;
    let (cwd, envs) = if tool_free {
        if allowed_tools != Some(&[]) || session_id.is_some_and(|s| !s.is_empty()) {
            return Err("This Gemini turn requires a fresh conversation without tools.".into());
        }
        let account = crate::cli_auth::cli_auth_scope("gemini_cli".into())?;
        let profile = ToolFreeHome::create(&gem_dir, std::path::Path::new(&account.directory))?;
        let path = profile.0.to_string_lossy().into_owned();
        home = Some(std::sync::Arc::new(profile));
        (path.clone(), vec![("GEMINI_CLI_HOME".into(), path)])
    } else {
        let server = crate::mcp_config::scoped_server(app, allowed_tools, ui_run_id)?;
        let json = crate::cli_engine::config::gemini_mcp_config(&server, allowed_tools);
        let settings = crate::mcp_config::ScopedConfig::write(&gem_dir, "gemini-settings", json.as_bytes())?;
        let path = settings.path().to_string_lossy().into_owned();
        configs.push(settings);
        (cwd, vec![("GEMINI_CLI_SYSTEM_SETTINGS_PATH".into(), path)])
    };
    // A shared GEMINI_SYSTEM_MD file races across app rails and replaces the
    // engine's own system prompt. Keep per-turn context in this turn instead.
    let prompt = if system_append.trim().is_empty() {
        prompt.to_string()
    } else {
        format!(
            "[Assistant instructions]\n{}\n\n{}",
            system_append.trim(),
            prompt
        )
    };

    Ok(SpawnSpec {
        program: "gemini".into(),
        args: gemini_args(model, &prompt, session_id),
        envs,
        cwd,
        stdin_data: None,
        _configs: configs,
        _gemini_home: home,
    })
}

#[cfg(test)]
mod gemini_args_tests {
    use super::gemini_args;
    #[test]
    #[cfg(target_os = "macos")]
    fn neon_home_uses_only_the_existing_login_and_cleans_up() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("orion-gemini-test-{}", ulid::Ulid::new()));
        std::fs::create_dir(&dir).unwrap();
        assert!(super::ToolFreeHome::create(&dir, &dir).is_err());
        let login = dir.join("oauth_creds.json");
        std::fs::write(&login, "fixture").unwrap();
        let home = super::ToolFreeHome::create(&dir, &dir).unwrap();
        let path = home.0.clone();
        assert_eq!(std::fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o700);
        let config = path.join(".gemini");
        assert_eq!(std::fs::read_link(config.join("oauth_creds.json")).unwrap(), login);
        let json: serde_json::Value = serde_json::from_slice(&std::fs::read(config.join("settings.json")).unwrap()).unwrap();
        assert_eq!(json["tools"]["core"], serde_json::json!([]));
        assert_eq!(json["security"]["auth"]["enforcedType"], "oauth-personal");
        assert_eq!(json["hooksConfig"]["enabled"], false);
        for name in ["mcp", "extensions", "skills"] { assert_eq!(json["admin"][name]["enabled"], false); }
        drop(home);
        assert!(!path.exists());
        assert_eq!(std::fs::read_to_string(login).unwrap(), "fixture");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn builds_headless_argv() {
        let a = gemini_args("gemini-2.5-pro", "hello", None);
        assert!(a.windows(2).any(|w| w[0] == "-p" && w[1] == "hello"));
        assert!(a.windows(2).any(|w| w[0] == "-o" && w[1] == "stream-json"));
        assert!(a
            .windows(2)
            .any(|w| w[0] == "-m" && w[1] == "gemini-2.5-pro"));
        assert!(a.contains(&"--skip-trust".to_string()));
        assert!(a
            .windows(2)
            .any(|w| w[0] == "--approval-mode" && w[1] == "default"));
    }
    #[test]
    fn appends_resume_when_session_present() {
        let a = gemini_args("gemini-2.5-pro", "hi", Some("sess9"));
        assert!(a.windows(2).any(|w| w[0] == "--resume" && w[1] == "sess9"));
    }
}
