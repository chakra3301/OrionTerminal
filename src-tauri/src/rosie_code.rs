use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::path::{Component, Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, LazyLock, Mutex};
use std::time::Duration;
use tauri::Manager;
use tokio::io::{AsyncRead, AsyncReadExt};
use tokio::process::{Child, Command};
use tokio::sync::watch;

const MAX_TEXT: usize = 512_000;
const PREVIEW_SCRIPTS: &[&str] = &["dev", "preview", "start"];

pub(crate) fn tool_definitions(existing: &Value) -> Vec<Value> {
    let mut definitions = ["read_file", "search_files", "apply_edit", "write_file"]
        .into_iter()
        .map(|name| {
            let original = format!("orion_{name}");
            let mut schema = existing.as_array().unwrap().iter()
                .find(|tool| tool["name"] == original).unwrap().clone();
            schema["name"] = json!(format!("orion_code_{name}"));
            schema["description"] = json!(match name {
                "read_file" => "Use a delegated project-relative path (65,536 characters), or symbol alone for exact TS, TSX and Rust declarations. Read a match with path, startLine and revision. Continue with path and the next fields.",
                "search_files" => "Find files by relative path substring in the delegated project.",
                "apply_edit" => "Replace an exact string in a project-relative file and save the edit.",
                _ => "Create a text file in the delegated project. Use apply_edit for existing files.",
            });
            schema
        })
        .collect::<Vec<_>>();
    definitions.extend([
        json!({
            "name": "orion_code_check",
            "description": "Run an existing package.json script from the delegated project and return its actual exit code and output. Read package.json to find checks. No shell command arguments.",
            "inputSchema": {"type": "object", "properties": {"script": {"type": "string"}}, "required": ["script"]}
        }),
        json!({
            "name": "orion_code_preview",
            "description": "Start an existing dev, preview, or start script in the delegated project on loopback. HTTP-probe a page and return its status and sampled HTML. Use only for runnable web projects.",
            "inputSchema": {"type": "object", "properties": {"script": {"type": "string"}, "path": {"type": "string"}}, "required": ["script"]}
        }),
    ]);
    definitions
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Target {
    project_id: String,
    root_path: String,
}

fn project_root(app: &tauri::AppHandle, target: &Target) -> Result<PathBuf, String> {
    crate::mcp_server::ensure_tool_plugin_enabled("orion_code_read_file")?;
    let db = app
        .path()
        .app_config_dir()
        .map_err(|e| e.to_string())?
        .join("orion.db");
    let conn =
        rusqlite::Connection::open_with_flags(db, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
            .map_err(|e| e.to_string())?;
    let path: String = conn
        .query_row(
            "SELECT root_path FROM projects WHERE id = ?1",
            [&target.project_id],
            |row| row.get(0),
        )
        .map_err(|_| "The saved Orion project is unavailable.")?;
    if path != target.root_path {
        return Err(
            "The saved project moved. Start a new coding task for its current location.".into(),
        );
    }
    let root = PathBuf::from(path)
        .canonicalize()
        .map_err(|e| e.to_string())?;
    if !root.is_dir() || root.parent().is_none() {
        return Err("Choose a saved project folder.".into());
    }
    Ok(root)
}

pub(crate) fn file_path(root: &Path, raw: &str) -> Result<PathBuf, String> {
    verify_root(root)?;
    let rel = Path::new(raw);
    if raw.is_empty()
        || raw.len() > 4096
        || raw.contains('\\')
        || rel
            .components()
            .any(|part| !matches!(part, Component::Normal(name) if name != ".git"))
    {
        return Err(
            "Use a project-relative file path without parent or Git metadata segments.".into(),
        );
    }
    let mut path = root.to_owned();
    for part in rel.components() {
        path.push(part.as_os_str());
        match path.symlink_metadata() {
            Ok(meta) if meta.is_symlink() => {
                return Err("Coding tasks cannot follow symbolic links in file paths.".into())
            }
            Ok(_) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(error.to_string()),
        }
    }
    Ok(path)
}

pub(crate) fn verify_root(root: &Path) -> Result<(), String> {
    if root.canonicalize().ok().as_deref() != Some(root) || !root.is_dir() {
        return Err("The coding task's project folder moved or is unavailable.".into());
    }
    Ok(())
}

#[derive(Clone, Default, PartialEq, Deserialize)]
struct Package {
    #[serde(default)]
    scripts: HashMap<String, String>,
    #[serde(rename = "packageManager")]
    manager: Option<String>,
}

fn package(root: &Path) -> Result<Package, String> {
    let path = file_path(root, "package.json")?;
    if !path.exists() {
        return Ok(Package::default());
    }
    if !path.is_file() {
        return Err("package.json must be a regular file.".into());
    }
    serde_json::from_str(&crate::fs_ops::read_file(path_text(&path)?)?)
        .map_err(|e| format!("Cannot read project scripts: {e}"))
}

struct Run {
    root: PathBuf,
    package: Result<Package, String>,
    cancelled: watch::Sender<bool>,
}

type Runs = Mutex<HashMap<String, Arc<Run>>>;
static RUNS: LazyLock<Runs> = LazyLock::new(Default::default);

struct Preview {
    script: String,
    port: u16,
    group: crate::process_group::ProcessGroup,
    child: Child,
}

static PREVIEWS: LazyLock<Mutex<HashMap<PathBuf, Preview>>> = LazyLock::new(Default::default);

pub(crate) fn shutdown() {
    let mut runs = RUNS.lock().unwrap();
    for (_, run) in runs.drain() {
        run.cancelled.send_replace(true);
    }
    PREVIEWS.lock().unwrap().clear();
}

#[tauri::command]
pub async fn rosie_code_begin(
    app: tauri::AppHandle,
    run_id: String,
    target: Target,
) -> Result<String, String> {
    let root = project_root(&app, &target)?;
    let root_path = path_text(&root)?;
    let run = Arc::new(Run {
        package: package(&root),
        root,
        cancelled: watch::channel(false).0,
    });
    let mut runs = RUNS.lock().unwrap();
    if runs.values().any(|existing| existing.root == run.root) {
        return Err("A coding task is already working in this project.".into());
    }
    runs.insert(run_id, run);
    Ok(root_path)
}

pub(crate) fn active_root(run_id: &str) -> Option<String> {
    let runs = RUNS.lock().ok()?;
    let run = runs.get(run_id)?;
    run.root.to_str().map(str::to_owned)
}

#[tauri::command]
pub async fn rosie_code_end(run_id: String) {
    if let Some(run) = RUNS.lock().unwrap().remove(&run_id) {
        run.cancelled.send_replace(true);
    }
}

fn path_text(path: &Path) -> Result<String, String> {
    path.to_str()
        .map(str::to_owned)
        .ok_or_else(|| "The project path must be UTF-8.".into())
}

fn arg<'a>(args: &'a Value, key: &str) -> Result<&'a str, String> {
    args[key].as_str().ok_or_else(|| format!("Provide {key}."))
}

fn edit(
    run: &Run,
    kind: &str,
    relative: &str,
    args: &Value,
    dirty: &[String],
) -> Result<Value, String> {
    let path = file_path(&run.root, relative)?;
    let absolute = path_text(&path)?;
    if dirty.contains(&absolute) {
        return Err("Save the unsaved changes in this file before applying an edit.".into());
    }

    let updated = if kind == "code_apply_edit" {
        let meta = path.metadata().map_err(|e| e.to_string())?;
        if !meta.is_file() || meta.len() > MAX_TEXT as u64 {
            return Err("Only regular text files up to 512 KB can be edited.".into());
        }
        let original = crate::fs_ops::read_file(absolute.clone())?;
        crate::mcp_server::replace_tool_text(
            &original,
            arg(args, "old_string")?,
            arg(args, "new_string")?,
            args["replace_all"].as_bool().unwrap_or(false),
        )?
    } else {
        if path.exists() {
            return Err("This file already exists. Read it and use apply_edit.".into());
        }
        arg(args, "content")?.to_owned()
    };
    if updated.len() > MAX_TEXT {
        return Err("The resulting file exceeds 512 KB.".into());
    }
    if *run.cancelled.borrow() {
        return Err("Coding task stopped.".into());
    }
    std::fs::create_dir_all(path.parent().ok_or("Invalid file path.")?)
        .map_err(|e| e.to_string())?;
    let revision = format!("{:x}", Sha256::digest(updated.as_bytes()));
    crate::fs_ops::save_file_atomic(absolute.clone(), updated)?;
    let relative = path_text(path.strip_prefix(&run.root).map_err(|e| e.to_string())?)?;
    Ok(json!({"path": relative, "absolutePath": absolute, "saved": true, "revision": revision}))
}

fn script_command(
    root: &Path,
    baseline: &Package,
    script: &str,
) -> Result<(Command, String), String> {
    if script.is_empty()
        || script.len() > 100
        || !script
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-:_.".contains(&b))
        || !script.as_bytes()[0].is_ascii_alphanumeric()
    {
        return Err("Provide a package.json script name.".into());
    }
    let current = package(root)?;
    let body = baseline
        .scripts
        .get(script)
        .ok_or("That script was not present when the task started.")?;
    let hooks = [format!("pre{script}"), format!("post{script}")];
    if current.manager != baseline.manager
        || current.scripts.get(script) != Some(body)
        || hooks
            .iter()
            .any(|hook| current.scripts.get(hook) != baseline.scripts.get(hook))
    {
        return Err("The script or its lifecycle hooks changed during this task. Review the script before running it.".into());
    }
    let manager = baseline
        .manager
        .as_deref()
        .and_then(|spec| spec.split('@').next())
        .unwrap_or_else(|| {
            if root.join("pnpm-lock.yaml").exists() {
                "pnpm"
            } else if root.join("yarn.lock").exists() {
                "yarn"
            } else {
                "npm"
            }
        });
    if !matches!(manager, "npm" | "pnpm" | "yarn" | "bun") {
        return Err("The project does not use a supported package manager for task checks.".into());
    }
    let mut command = Command::new(manager);
    command
        .current_dir(root)
        .args(["run", script])
        .stdin(Stdio::null())
        .kill_on_drop(true);
    Ok((command, body.clone()))
}

async fn bounded_output(mut stream: impl AsyncRead + Unpin) -> std::io::Result<String> {
    let mut buffer = [0u8; 4096];
    let mut bytes = Vec::new();
    loop {
        let count = stream.read(&mut buffer).await?;
        if count == 0 {
            break;
        }
        bytes.extend_from_slice(&buffer[..count]);
        if bytes.len() > 8192 {
            bytes.drain(..bytes.len() - 8192);
        }
    }
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

async fn check(run: &Run, script: &str) -> Result<Value, String> {
    let (mut command, _) = script_command(
        &run.root,
        run.package.as_ref().map_err(Clone::clone)?,
        script,
    )?;
    let (mut child, mut group) =
        crate::process_group::spawn(command.stdout(Stdio::piped()).stderr(Stdio::piped()))
            .map_err(|e| format!("Could not run {script}: {e}"))?;
    let mut cancellation = run.cancelled.subscribe();
    let (stdout, stderr) = (child.stdout.take().unwrap(), child.stderr.take().unwrap());
    let completed = async {
        let (stdout, stderr, result) =
            tokio::try_join!(bounded_output(stdout), bounded_output(stderr), child.wait())?;
        group.disarm();
        Ok::<_, std::io::Error>(json!({"script": script, "passed": result.success(),
            "exitCode": result.code(), "stdout": stdout, "stderr": stderr}))
    };
    tokio::select! {
        _ = cancellation.wait_for(|stopped| *stopped) => Err("Coding task stopped.".into()),
        result = tokio::time::timeout(Duration::from_secs(48), completed) => {
            result.map_err(|_| format!("Check {script} exceeded 48 seconds."))?.map_err(|e| e.to_string())
        }
    }
}

fn preview_url(port: u16, page: &str) -> Result<reqwest::Url, String> {
    let base = reqwest::Url::parse(&format!("http://127.0.0.1:{port}/")).unwrap();
    if !page.starts_with('/') || page.starts_with("//") || page.contains('\\') || page.len() > 2048
    {
        return Err("Provide a relative URL path starting with one slash.".into());
    }
    let url = base.join(page).map_err(|e| e.to_string())?;
    if url.origin() != base.origin() {
        return Err("Preview must stay on its loopback server.".into());
    }
    Ok(url)
}

async fn probe(client: &reqwest::Client, port: u16, page: &str) -> Result<Value, String> {
    let url = preview_url(port, page)?;
    let mut response = client
        .get(url.clone())
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = response.status();
    if !status.is_success() {
        return Err(format!("Preview returned HTTP {status}."));
    }
    let sample = response
        .chunk()
        .await
        .map_err(|e| e.to_string())?
        .unwrap_or_default();
    Ok(json!({"url": url.as_str(), "status": status.as_u16(),
        "sample": String::from_utf8_lossy(&sample[..sample.len().min(3500)])}))
}

async fn preview(
    root: &Path,
    baseline: &Package,
    script: &str,
    page: &str,
    mut cancellation: watch::Receiver<bool>,
) -> Result<Value, String> {
    if !PREVIEW_SCRIPTS.contains(&script) {
        return Err("Choose an existing dev, preview, or start script.".into());
    }
    preview_url(1, page)?;
    let (mut command, body) = script_command(root, baseline, script)?;
    let client = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(2))
        .build()
        .map_err(|e| e.to_string())?;
    let existing = {
        let mut previews = PREVIEWS.lock().unwrap();
        if let Some(server) = previews.get_mut(root) {
            let status = server.child.try_wait();
            if matches!(status, Ok(Some(_))) {
                server.group.disarm();
            }
            if server.script == script && matches!(status, Ok(None)) {
                Some(server.port)
            } else {
                previews.remove(root);
                None
            }
        } else {
            None
        }
    };
    if let Some(port) = existing {
        return probe(&client, port, page).await;
    }

    let port = std::net::TcpListener::bind(("127.0.0.1", 0))
        .and_then(|socket| socket.local_addr())
        .map_err(|e| e.to_string())?
        .port();
    command
        .env("HOST", "127.0.0.1")
        .env("HOSTNAME", "127.0.0.1")
        .env("PORT", port.to_string());
    if matches!(body.trim(), "vite" | "vite preview") {
        if matches!(command.as_std().get_program().to_str(), Some("npm")) {
            command.arg("--");
        }
        command.args([
            "--host",
            "127.0.0.1",
            "--port",
            &port.to_string(),
            "--strictPort",
        ]);
    }
    command.stdout(Stdio::null()).stderr(Stdio::null());
    let (mut child, mut group) = crate::process_group::spawn(&mut command)
        .map_err(|e| format!("Could not start {script}: {e}"))?;
    let ready = async {
        let mut last_error = String::new();
        for _ in 0..36 {
            if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
                group.disarm();
                return Err(format!("Preview script {script} exited with {status}. Run it in Orion to see its logs."));
            }
            match probe(&client, port, page).await {
                Ok(result) => return Ok(result),
                Err(error) => last_error = error,
            }
            tokio::time::sleep(Duration::from_millis(300)).await;
        }
        Err(format!(
            "Preview did not respond on the assigned loopback port. {last_error}"
        ))
    };
    let result = tokio::select! {
        _ = cancellation.wait_for(|stopped| *stopped) => Err("Coding task stopped.".into()),
        result = tokio::time::timeout(Duration::from_secs(18), ready) => result
            .map_err(|_| "Preview did not respond on the assigned loopback port. The script must honor HOST and PORT.".to_string())?,
    }?;
    if *cancellation.borrow() {
        return Err("Coding task stopped.".into());
    }
    PREVIEWS.lock().unwrap().insert(
        root.to_owned(),
        Preview {
            script: script.to_owned(),
            port,
            group,
            child,
        },
    );
    Ok(result)
}

#[tauri::command]
pub async fn rosie_code_tool(
    run_id: String,
    kind: String,
    args: Value,
    dirty: Vec<String>,
) -> Result<Value, String> {
    let run = RUNS
        .lock()
        .unwrap()
        .get(&run_id)
        .cloned()
        .ok_or("Coding task ended.")?;
    if *run.cancelled.borrow() {
        return Err("Coding task stopped.".into());
    }
    match kind.as_str() {
        "code_read_file" => {
            tokio::task::spawn_blocking(move || {
                let result = crate::mcp_server::code_reader::read(&run.root, &args)?;
                if *run.cancelled.borrow() { return Err("Coding task stopped.".into()); }
                Ok(result)
            }).await.map_err(|_| "The project read was interrupted.".to_string())?
        }
        "code_search_files" => {
            verify_root(&run.root)?;
            serde_json::from_str(&crate::mcp_server::search_tool_files(
                &path_text(&run.root)?,
                &args,
            )?)
            .map_err(|error| error.to_string())
        }
        "code_apply_edit" | "code_write_file" => {
            edit(&run, &kind, arg(&args, "path")?, &args, &dirty)
        }
        "code_check" => check(&run, arg(&args, "script")?).await,
        "code_preview" => {
            preview(
                &run.root,
                run.package.as_ref().map_err(Clone::clone)?,
                arg(&args, "script")?,
                args["path"].as_str().unwrap_or("/"),
                run.cancelled.subscribe(),
            )
            .await
        }
        _ => Err("Unknown coding task tool.".into()),
    }
}

#[tauri::command]
pub async fn rosie_code_open_file(
    app: tauri::AppHandle,
    target: Target,
    path: String,
) -> Result<String, String> {
    let file = file_path(&project_root(&app, &target)?, &path)?;
    if !file.is_file() {
        return Err("This result file is no longer in the Orion project.".into());
    }
    path_text(&file)
}

#[tauri::command]
pub async fn rosie_code_open_preview(
    app: tauri::AppHandle,
    target: Target,
    script: String,
    path: String,
) -> Result<Value, String> {
    let root = project_root(&app, &target)?;
    let (_controller, cancel) = watch::channel(false);
    preview(&root, &package(&root)?, &script, &path, cancel).await
}

#[cfg(test)]
mod tests {
    use super::*;
    mod reader;

    struct Project(PathBuf);

    impl Project {
        fn new() -> Self {
            let root = std::env::temp_dir().join(format!("orion-code-{}", ulid::Ulid::new()));
            std::fs::create_dir(&root).unwrap();
            Self(root.canonicalize().unwrap())
        }

        fn write(&self, path: &str, body: &str) {
            std::fs::write(self.0.join(path), body).unwrap();
        }

        fn run(&self) -> Run {
            Run {
                root: self.0.clone(),
                package: package(&self.0),
                cancelled: watch::channel(false).0,
            }
        }
    }

    impl Drop for Project {
        fn drop(&mut self) {
            PREVIEWS.lock().unwrap().remove(&self.0);
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn files_stay_in_the_named_project_and_preserve_unsaved_edits() {
        let project = Project::new();
        let other = Project::new();
        project.write("index.html", "before");
        other.write("index.html", "unrelated");
        let run = project.run();
        for path in ["../index.html", "/index.html", ".git/config"] {
            assert!(file_path(&run.root, path).is_err(), "{path}");
        }
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&other.0, run.root.join("other")).unwrap();
            assert!(file_path(&run.root, "other/index.html").is_err());
        }
        let args = json!({"old_string": "before", "new_string": "after"});
        let dirty = [path_text(&run.root.join("index.html")).unwrap()];
        assert!(edit(&run, "code_apply_edit", "index.html", &args, &dirty).is_err());
        assert_eq!(
            std::fs::read_to_string(run.root.join("index.html")).unwrap(),
            "before"
        );
        let receipt = edit(&run, "code_apply_edit", "index.html", &args, &[]).unwrap();
        assert_eq!(receipt["saved"], true);
        assert_eq!(
            std::fs::read_to_string(run.root.join("index.html")).unwrap(),
            "after"
        );
        assert_eq!(
            std::fs::read_to_string(other.0.join("index.html")).unwrap(),
            "unrelated"
        );
    }

    #[test]
    fn package_commands_use_existing_scripts_and_pin_lifecycle_hooks() {
        let project = Project::new();
        project.write("package.json", r#"{"scripts":{"test":"node test.mjs"}}"#);
        let baseline = package(&project.0).unwrap();
        assert!(script_command(&project.0, &baseline, "test").is_ok());
        for invalid in ["missing", "--version", "test;pwd", "test --watch"] {
            assert!(
                script_command(&project.0, &baseline, invalid).is_err(),
                "{invalid}"
            );
        }
        project.write(
            "package.json",
            r#"{"scripts":{"test":"node test.mjs","pretest":"node another.mjs"}}"#,
        );
        assert!(script_command(&project.0, &baseline, "test").is_err());
    }

    #[tokio::test]
    async fn reports_real_check_output_and_serves_live_project_content() {
        let project = Project::new();
        project.write("package.json", r#"{"scripts":{"test":"node check.mjs","fail":"node check.mjs fail","dev":"node server.mjs"}}"#);
        project.write(
            "check.mjs",
            "console.log(process.cwd()); process.exit(process.argv[2] ? 5 : 0);",
        );
        project.write(
            "server.mjs",
            r#"
import { createServer } from 'node:http';
createServer((req, res) => res.end('Orion preview: ' + req.url))
  .listen(Number(process.env.PORT), process.env.HOST);
"#,
        );
        let run = project.run();
        let passing = check(&run, "test").await.unwrap();
        assert_eq!(passing["exitCode"], 0);
        assert!(passing["stdout"]
            .as_str()
            .unwrap()
            .contains(&path_text(&run.root).unwrap()));
        let failure = check(&run, "fail").await.unwrap();
        assert_eq!(failure["exitCode"], 5);
        assert_eq!(failure["passed"], false);
        let baseline = run.package.as_ref().unwrap();
        assert!(preview_url(5000, "//example.com/").is_err());
        let preview_page = preview(&run.root, baseline, "dev", "/qa", run.cancelled.subscribe())
            .await
            .unwrap();
        assert_eq!(preview_page["status"], 200);
        assert_eq!(preview_page["sample"], "Orion preview: /qa");
        let reopened = preview(&run.root, baseline, "dev", "/qa", run.cancelled.subscribe())
            .await
            .unwrap();
        assert_eq!(reopened["url"], preview_page["url"]);
    }
}
