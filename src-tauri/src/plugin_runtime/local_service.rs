//! Approved local services only. Endpoint discovery and credentials never cross the sandbox.
use super::*;
use std::sync::Arc;
use tauri::ipc::Channel;
use tokio::sync::{mpsc, oneshot, watch};

const MAX_SEND: usize = 256 * 1024;
const MAX_RECEIVE: usize = 32 * 1024 * 1024;
const MAX_CHANNELS: usize = 4;
static OPENING: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(MAX_CHANNELS);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceEvent {
    channel: String,
    #[serde(rename = "type")]
    kind: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    message: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    reason: Option<&'static str>,
}

struct SendRequest {
    message: Value,
    reply: oneshot::Sender<Result<(), String>>,
}
struct Connection {
    plugin: String,
    fingerprint: String,
    sender: mpsc::Sender<SendRequest>,
    cancel: watch::Sender<bool>,
    times: Mutex<std::collections::VecDeque<std::time::Instant>>,
}
static CONNECTIONS: Lazy<Mutex<BTreeMap<String, Arc<Connection>>>> =
    Lazy::new(|| Mutex::new(BTreeMap::new()));

fn authorize(
    app: &AppHandle,
    plugin: &str,
    fingerprint: Option<&str>,
) -> Result<InstalledState, String> {
    let state = read_state(app, plugin)?;
    authorize_state(&state, fingerprint)?;
    Ok(state)
}
fn authorize_state(state: &InstalledState, fingerprint: Option<&str>) -> Result<(), String> {
    if !state.enabled || state.quarantined {
        return Err("Plugin is disabled or quarantined.".into());
    }
    if !state
        .granted_permissions
        .iter()
        .any(|p| p == "localService:emp")
    {
        return Err("EMP connection permission was not granted.".into());
    }
    if fingerprint.is_some_and(|f| f != state.fingerprint) {
        return Err("Plugin version changed; reopen EMP.".into());
    }
    Ok(())
}

pub fn close_plugin(plugin: &str) {
    let mut channels = CONNECTIONS.lock();
    channels.retain(|_, connection| {
        if connection.plugin != plugin {
            return true;
        }
        let _ = connection.cancel.send(true);
        false
    });
}
pub fn shutdown() {
    for (_, connection) in std::mem::take(&mut *CONNECTIONS.lock()) {
        let _ = connection.cancel.send(true);
    }
}

#[tauri::command]
pub fn plugin_emp_package(app: AppHandle) -> Result<String, String> {
    for resource in [
        "emp.orion-plugin",
        "_up_/resources/emp.orion-plugin",
        "resources/emp.orion-plugin",
    ] {
        if let Ok(path) = app
            .path()
            .resolve(resource, tauri::path::BaseDirectory::Resource)
        {
            if path.join(MANIFEST_FILE).is_file() {
                return Ok(path.to_string_lossy().into_owned());
            }
        }
    }
    #[cfg(debug_assertions)]
    {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../resources/emp.orion-plugin");
        if path.join(MANIFEST_FILE).is_file() {
            return Ok(path.to_string_lossy().into_owned());
        }
    }
    Err("The EMP package is missing from this Studio build.".into())
}

fn validate_message(message: &Value) -> Result<(), String> {
    let size = serde_json::to_vec(message)
        .map_err(|_| "Invalid service message.")?
        .len();
    if size > MAX_SEND {
        return Err("EMP messages must be at most 256 KiB. Attach local files by location.".into());
    }
    if message.get("jsonrpc").and_then(Value::as_str) != Some("2.0")
        || !message
            .get("id")
            .is_some_and(|id| id.is_string() || id.is_number())
        || !message
            .get("method")
            .and_then(Value::as_str)
            .is_some_and(|s| !s.is_empty() && s.len() <= 100)
    {
        return Err("Expected an EMP JSON-RPC request.".into());
    }
    if message["method"] == "hello" && message["params"]["protocolVersion"] != 1 {
        return Err("EMP protocol version 1 is required.".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn plugin_local_service_open(
    app: AppHandle,
    plugin_id: String,
    service: String,
    on_event: Channel<ServiceEvent>,
) -> Result<String, String> {
    let result = open(&app, &plugin_id, &service, on_event).await;
    append_audit(&app, &plugin_id, "localService.open", result.is_ok());
    result
}
async fn open(
    app: &AppHandle,
    plugin: &str,
    service: &str,
    events: Channel<ServiceEvent>,
) -> Result<String, String> {
    let _opening = OPENING.try_acquire().map_err(|_| "EMP is already connecting. Try again shortly.")?;
    if service != "emp" {
        return Err("Unknown local service.".into());
    }
    let fingerprint = {
        let _guard = PACKAGE_LOCK.lock();
        authorize(app, plugin, None)?.fingerprint
    };
    #[cfg(unix)]
    {
        let home = app
            .path()
            .home_dir()
            .map_err(|_| "Cannot locate this user's EMP installation.")?;
        #[cfg(target_os = "macos")]
        let root = home.join("Library/Application Support/EMP");
        #[cfg(not(target_os = "macos"))]
        let root = home.join(".local/share/EMP");
        use std::os::unix::fs::MetadataExt;
        let uid = fs::metadata(&home)
            .map_err(|_| "Cannot verify this user's EMP installation.")?
            .uid();
        let (reader, writer, hello) = connect(&root, uid).await?;
        let _guard = PACKAGE_LOCK.lock();
        authorize(app, plugin, Some(&fingerprint))?;
        let mut channels = CONNECTIONS.lock();
        if channels.values().filter(|c| c.plugin == plugin).count() >= MAX_CHANNELS {
            return Err("Close another EMP window before opening this one.".into());
        }
        let id = random_handle_id()?;
        let (sender, receiver) = mpsc::channel(64);
        let (cancel, cancelled) = watch::channel(false);
        let connection = Arc::new(Connection {
            plugin: plugin.into(),
            fingerprint,
            sender,
            cancel,
            times: Mutex::new(Default::default()),
        });
        channels.insert(id.clone(), connection.clone());
        tauri::async_runtime::spawn(run(
            app.clone(),
            id.clone(),
            connection,
            reader,
            writer,
            hello,
            receiver,
            cancelled,
            events,
        ));
        Ok(id)
    }
    #[cfg(not(unix))]
    {
        let _ = (fingerprint, events);
        Err("EMP's local daemon is currently supported on macOS and Unix.".into())
    }
}

#[tauri::command]
pub async fn plugin_local_service_send(
    app: AppHandle,
    plugin_id: String,
    channel: String,
    message: Value,
) -> Result<(), String> {
    let result = send(&app, &plugin_id, &channel, message).await;
    append_audit(&app, &plugin_id, "localService.send", result.is_ok());
    result
}
async fn send(app: &AppHandle, plugin: &str, channel: &str, message: Value) -> Result<(), String> {
    validate_message(&message)?;
    let connection = {
        let _guard = PACKAGE_LOCK.lock();
        let channels = CONNECTIONS.lock();
        let c = channels
            .get(channel)
            .filter(|c| c.plugin == plugin)
            .ok_or("EMP channel is closed.")?;
        authorize(app, plugin, Some(&c.fingerprint))?;
        c.clone()
    };
    {
        let now = std::time::Instant::now();
        let mut times = connection.times.lock();
        while times
            .front()
            .is_some_and(|t| now.duration_since(*t).as_secs() >= 60)
        {
            times.pop_front();
        }
        if times.len() >= 3600
            || times
                .iter()
                .rev()
                .take_while(|t| now.duration_since(**t).as_secs() < 1)
                .count()
                >= 120
        {
            return Err("EMP message rate limit exceeded.".into());
        }
        times.push_back(now);
    }
    let (reply, receive) = oneshot::channel();
    connection
        .sender
        .try_send(SendRequest { message, reply })
        .map_err(|_| "EMP channel is busy or closed.")?;
    tokio::time::timeout(std::time::Duration::from_secs(5), receive)
        .await
        .map_err(|_| "EMP send timed out.")?
        .map_err(|_| "EMP channel is closed.".to_string())?
}

#[tauri::command]
pub fn plugin_local_service_close(
    app: AppHandle,
    plugin_id: String,
    channel: String,
) -> Result<(), String> {
    let mut channels = CONNECTIONS.lock();
    if let Some(c) = channels.get(&channel) {
        if c.plugin != plugin_id {
            return Err("EMP channel belongs to another plugin.".into());
        }
    }
    if let Some(c) = channels.remove(&channel) {
        let _ = c.cancel.send(true);
    }
    append_audit(&app, &plugin_id, "localService.close", true);
    Ok(())
}

#[cfg(unix)]
fn private_file(root: &Path, name: &str, uid: u32, max: u64) -> Result<Vec<u8>, String> {
    use std::os::unix::fs::MetadataExt;
    let path = root.join(name);
    let meta = fs::symlink_metadata(&path)
        .map_err(|_| "EMP is unavailable. Open the EMP app, then reconnect here.")?;
    if !meta.is_file() || meta.uid() != uid || meta.mode() & 0o077 != 0 || meta.len() > max {
        return Err(
            "EMP's connection files must be private, owned by this user, and regular files.".into(),
        );
    }
    // Reject replacement by a symlink between inspection and opening as well.
    let file = File::open(path).map_err(|_| "Cannot open EMP connection files.")?;
    let opened = file
        .metadata()
        .map_err(|_| "Cannot inspect EMP connection files.")?;
    if opened.ino() != meta.ino() || opened.dev() != meta.dev() {
        return Err("EMP connection files changed; reconnect.".into());
    }
    let mut bytes = Vec::new();
    file.take(max + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| "Cannot read EMP connection files.")?;
    if bytes.len() as u64 > max {
        return Err("EMP connection file exceeds its limit.".into());
    }
    Ok(bytes)
}

#[cfg(unix)]
async fn read_frame<R: tokio::io::AsyncBufRead + Unpin>(
    reader: &mut R,
    max: usize,
) -> Result<Value, String> {
    use tokio::io::AsyncBufReadExt;
    let mut bytes = Vec::new();
    loop {
        let chunk = reader.fill_buf().await.map_err(|_| "EMP disconnected.")?;
        if chunk.is_empty() {
            return Err("EMP disconnected.".into());
        }
        let end = chunk.iter().position(|b| *b == b'\n').map(|n| n + 1);
        let count = end.unwrap_or(chunk.len());
        if bytes.len() + count > max {
            return Err("EMP response exceeded its message limit.".into());
        }
        bytes.extend_from_slice(&chunk[..count]);
        reader.consume(count);
        if end.is_some() {
            return serde_json::from_slice(&bytes).map_err(|_| "EMP returned invalid JSON.".into());
        }
    }
}

#[cfg(unix)]
async fn connect(
    root: &Path,
    uid: u32,
) -> Result<
    (
        tokio::io::BufReader<tokio::net::unix::OwnedReadHalf>,
        tokio::net::unix::OwnedWriteHalf,
        Value,
    ),
    String,
> {
    use std::os::unix::fs::{FileTypeExt, MetadataExt};
    use tokio::io::AsyncWriteExt;
    let meta = fs::symlink_metadata(root)
        .map_err(|_| "EMP is unavailable. Open the EMP app, then reconnect here.")?;
    if !meta.is_dir() || meta.mode() & 0o022 != 0 {
        return Err("EMP's data directory must be private to this user.".into());
    }
    if meta.uid() != uid {
        return Err("EMP's data directory belongs to another user.".into());
    }
    let discovery: Value =
        serde_json::from_slice(&private_file(root, "daemon.json", meta.uid(), 16 * 1024)?)
            .map_err(|_| "EMP discovery is invalid.")?;
    if discovery["protocolVersion"] != 1
        || discovery["socket"].as_str() != root.join("empd.sock").to_str()
        || discovery["tokenPath"].as_str() != root.join("token").to_str()
    {
        return Err("EMP discovery is incompatible. Open the current EMP app.".into());
    }
    let token = private_file(root, "token", meta.uid(), 512)?;
    let token = std::str::from_utf8(&token)
        .map_err(|_| "EMP credentials are invalid.")?
        .trim();
    if token.is_empty() {
        return Err("EMP credentials are unavailable.".into());
    }
    let socket = fs::symlink_metadata(root.join("empd.sock"))
        .map_err(|_| "EMP is unavailable. Open the EMP app, then reconnect here.")?;
    if !socket.file_type().is_socket() || socket.uid() != meta.uid() || socket.mode() & 0o077 != 0 {
        return Err("EMP socket is not private to this user.".into());
    }
    let stream = tokio::time::timeout(
        std::time::Duration::from_secs(3),
        tokio::net::UnixStream::connect(root.join("empd.sock")),
    )
    .await
    .map_err(|_| "EMP connection timed out.")?
    .map_err(|_| "EMP is unavailable. Open the EMP app, then reconnect here.")?;
    let (read, mut writer) = stream.into_split();
    let mut reader = tokio::io::BufReader::new(read);
    let hello = json!({"jsonrpc":"2.0","id":"orion-host-auth","method":"hello","params":{"protocolVersion":1,"token":token,"client":{"kind":"orion-plugin","version":"0.1.0"}}});
    let bytes = format!("{hello}\n");
    let result = tokio::time::timeout(std::time::Duration::from_secs(5), async {
        writer
            .write_all(bytes.as_bytes())
            .await
            .map_err(|_| "EMP authentication failed.")?;
        for _ in 0..128 {
            let reply = read_frame(&mut reader, 64 * 1024).await?;
            if reply["id"] != "orion-host-auth" {
                continue;
            }
            if reply.get("error").is_some() || !reply["result"].is_object() {
                return Err("EMP authentication failed. Reopen EMP.".to_string());
            }
            let result = &reply["result"];
            if result["protocolVersion"] != 1 || !result["daemonVersion"].is_string() {
                return Err("EMP protocol is incompatible.".into());
            }
            return Ok(json!({ "protocolVersion": 1, "daemonVersion": result["daemonVersion"] }));
        }
        Err("EMP authentication did not finish.".into())
    })
    .await
    .map_err(|_| "EMP authentication timed out.")??;
    Ok((reader, writer, result))
}

#[cfg(unix)]
#[allow(clippy::too_many_arguments)]
async fn run(
    app: AppHandle,
    id: String,
    connection: Arc<Connection>,
    mut reader: tokio::io::BufReader<tokio::net::unix::OwnedReadHalf>,
    mut writer: tokio::net::unix::OwnedWriteHalf,
    hello: Value,
    mut requests: mpsc::Receiver<SendRequest>,
    mut cancelled: watch::Receiver<bool>,
    events: Channel<ServiceEvent>,
) {
    use tokio::io::AsyncWriteExt;
    let emit = |message| {
        events
            .send(ServiceEvent {
                channel: id.clone(),
                kind: "message",
                message: Some(message),
                reason: None,
            })
            .map_err(|_| "EMP window closed.")
    };
    let reading = async {
        loop {
            let message = read_frame(&mut reader, MAX_RECEIVE).await?;
            {
                let _guard = PACKAGE_LOCK.lock();
                authorize(&app, &connection.plugin, Some(&connection.fingerprint))?;
            }
            emit(message)?;
        }
        #[allow(unreachable_code)]
        Ok::<(), String>(())
    };
    let writing = async {
        while let Some(request) = requests.recv().await {
            let allowed = {
                let _guard = PACKAGE_LOCK.lock();
                authorize(&app, &connection.plugin, Some(&connection.fingerprint)).map(|_| ())
            };
            if let Err(error) = allowed {
                let _ = request.reply.send(Err(error));
                break;
            }
            let result = if request.message["method"] == "hello" {
                emit(json!({"jsonrpc":"2.0","id":request.message["id"],"result":hello}))
                    .map_err(str::to_string)
            } else {
                let line = format!("{}\n", request.message);
                tokio::time::timeout(
                    std::time::Duration::from_secs(3),
                    writer.write_all(line.as_bytes()),
                )
                .await
                .map_err(|_| "EMP send timed out.".to_string())
                .and_then(|r| r.map_err(|_| "EMP disconnected.".to_string()))
            };
            let failed = result.is_err();
            let _ = request.reply.send(result);
            if failed {
                break;
            }
        }
    };
    tokio::select! { biased; _ = cancelled.changed() => {}, _ = reading => {}, _ = writing => {} }
    CONNECTIONS.lock().remove(&id);
    let _ = events.send(ServiceEvent {
        channel: id,
        kind: "closed",
        message: None,
        reason: Some("EMP disconnected. Reconnecting…"),
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn service_access_is_revocable_and_version_bound() {
        let manifest: PluginManifest =
            serde_json::from_str(include_str!("../../../integrations/emp/orion-plugin.json"))
                .unwrap();
        assert!(validate_manifest(&manifest).is_ok());
        let mut state = InstalledState {
            manifest,
            enabled: true,
            granted_permissions: vec!["localService:emp".into()],
            fingerprint: "original".into(),
            installed_at: 0,
            quarantined: false,
            quarantine_reason: None,
            workspace_grants: vec![],
        };
        assert!(authorize_state(&state, Some("original")).is_ok());
        assert!(authorize_state(&state, Some("replacement")).is_err());
        state.enabled = false;
        assert!(authorize_state(&state, None).is_err());
        state.enabled = true;
        state.quarantined = true;
        assert!(authorize_state(&state, None).is_err());
        state.quarantined = false;
        state.granted_permissions.clear();
        assert!(authorize_state(&state, None).is_err());
    }
    #[test]
    fn closing_a_plugin_revokes_only_its_connections() {
        let (sender, _receiver) = mpsc::channel(1);
        let (cancel, observed) = watch::channel(false);
        let name = format!("test-{}", ulid::Ulid::new());
        let a = format!("{name}-a");
        let b = format!("{name}-b");
        let make = |plugin: String| {
            Arc::new(Connection {
                plugin,
                fingerprint: "test".into(),
                sender: sender.clone(),
                cancel: cancel.clone(),
                times: Mutex::new(Default::default()),
            })
        };
        CONNECTIONS.lock().insert(a.clone(), make(a.clone()));
        CONNECTIONS.lock().insert(b.clone(), make(b.clone()));
        close_plugin(&a);
        assert!(*observed.borrow());
        assert!(!CONNECTIONS.lock().contains_key(&a));
        assert!(CONNECTIONS.lock().contains_key(&b));
        close_plugin(&b);
    }
    #[cfg(unix)]
    #[tokio::test]
    async fn authenticates_privately_and_rejects_unsafe_discovery_files() {
        use std::os::unix::fs::{MetadataExt, PermissionsExt};
        use tokio::io::AsyncWriteExt;
        let root = std::env::temp_dir().join(format!("emp-relay-{}", ulid::Ulid::new()));
        // Darwin's socket path budget is short; /tmp keeps this fixture below it.
        #[cfg(target_os = "macos")]
        let root = PathBuf::from("/tmp").join(root.file_name().unwrap());
        fs::create_dir(&root).unwrap();
        fs::set_permissions(&root, fs::Permissions::from_mode(0o700)).unwrap();
        let token = "fixture-secret-never-returned";
        fs::write(root.join("token"), token).unwrap();
        fs::write(root.join("daemon.json"), json!({"protocolVersion":1,"socket":root.join("empd.sock"),"tokenPath":root.join("token")}).to_string()).unwrap();
        for name in ["token", "daemon.json"] {
            fs::set_permissions(root.join(name), fs::Permissions::from_mode(0o600)).unwrap();
        }
        let listener = tokio::net::UnixListener::bind(root.join("empd.sock")).unwrap();
        fs::set_permissions(root.join("empd.sock"), fs::Permissions::from_mode(0o600)).unwrap();
        let server = tokio::spawn(async move {
            let (stream, _) = listener.accept().await.unwrap();
            let (read, mut write) = stream.into_split();
            let mut read = tokio::io::BufReader::new(read);
            let request = read_frame(&mut read, 4096).await.unwrap();
            assert_eq!(request["params"]["token"], token);
            write.write_all(format!("{}\n", json!({"jsonrpc":"2.0","id":request["id"],"result":{"protocolVersion":1,"daemonVersion":"fixture","unexpectedSecret":token}})).as_bytes()).await.unwrap();
        });
        let uid = fs::metadata(&root).unwrap().uid();
        let (_, _, hello) = connect(&root, uid).await.unwrap();
        server.await.unwrap();
        assert_eq!(
            hello,
            json!({"protocolVersion":1,"daemonVersion":"fixture"})
        );
        assert!(!hello.to_string().contains(token));
        fs::set_permissions(root.join("token"), fs::Permissions::from_mode(0o644)).unwrap();
        assert!(connect(&root, uid).await.unwrap_err().contains("private"));
        fs::remove_file(root.join("token")).unwrap();
        std::os::unix::fs::symlink(root.join("daemon.json"), root.join("token")).unwrap();
        assert!(connect(&root, uid).await.is_err());
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn requests_are_bounded_and_protocol_checked() {
        assert!(validate_message(&json!({"jsonrpc":"2.0","id":1,"method":"threads.list"})).is_ok());
        for message in [
            json!(null),
            json!({"jsonrpc":"2.0","method":"x"}),
            json!({"jsonrpc":"2.0","id":{},"method":"x"}),
            json!({"jsonrpc":"2.0","id":1,"method":"hello","params":{"protocolVersion":2}}),
            json!({"jsonrpc":"2.0","id":1,"method":"x","params":"x".repeat(MAX_SEND)}),
        ] {
            assert!(validate_message(&message).is_err());
        }
    }
    #[cfg(unix)]
    #[tokio::test]
    async fn incoming_frames_are_bounded_and_truncation_is_an_error() {
        let mut reader = tokio::io::BufReader::new(&b"{\"id\":1}\n{\"id\":2}\n"[..]);
        assert_eq!(read_frame(&mut reader, 20).await.unwrap()["id"], 1);
        assert_eq!(read_frame(&mut reader, 20).await.unwrap()["id"], 2);
        assert!(read_frame(&mut reader, 20).await.is_err());
        assert!(
            read_frame(&mut tokio::io::BufReader::new(&b"123456789\n"[..]), 5)
                .await
                .is_err()
        );
        assert!(
            read_frame(&mut tokio::io::BufReader::new(&b"{\"id\":1}"[..]), 20)
                .await
                .is_err()
        );
    }
}
