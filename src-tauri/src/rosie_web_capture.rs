#[cfg(target_os = "macos")]
mod mac {
    use std::{ffi::c_void, time::Duration};
    use tokio::sync::oneshot;

    static IN_PROGRESS: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    const MAX_PNG: usize = 12_000_000;

    unsafe extern "C" {
        fn orion_capture_website(
            html: *const u8,
            length: usize,
            context: *mut c_void,
            callback: extern "C" fn(*mut c_void, *const u8, usize),
        );
    }

    extern "C" fn receive(context: *mut c_void, png: *const u8, length: usize) {
        // The renderer owns the bytes until the callback returns and consumes the context once.
        let sender = unsafe { Box::from_raw(context.cast::<oneshot::Sender<Option<Vec<u8>>>>()) };
        let result = (!png.is_null() && (8..=MAX_PNG).contains(&length))
            .then(|| unsafe { std::slice::from_raw_parts(png, length).to_vec() });
        let _ = sender.send(result);
    }

    pub async fn capture(app: &tauri::AppHandle, src_doc: String) -> Result<Vec<u8>, String> {
        let _guard = IN_PROGRESS.lock().await;
        // A fixed parent and two opaque frames keep reviewed documents away from Studio state.
        let escaped = src_doc
            .replace('&', "&amp;")
            .replace('"', "&quot;")
            .replace('<', "&lt;")
            .replace('>', "&gt;");
        let html = format!(
            r#"<!doctype html><meta charset="utf-8"><style>html,body{{margin:0;background:#383838;overflow:hidden}}body{{display:flex;gap:20px}}iframe{{border:0;height:760px;display:block;background:white;flex:none}}</style><iframe title="Desktop" width="1280" sandbox="allow-scripts" srcdoc="{escaped}"></iframe><iframe title="Phone" width="390" sandbox="allow-scripts" srcdoc="{escaped}"></iframe>"#
        );
        let (sender, receiver) = oneshot::channel();
        app.run_on_main_thread(move || {
            let context = Box::into_raw(Box::new(sender)).cast();
            unsafe { orion_capture_website(html.as_ptr(), html.len(), context, receive) };
        })
        .map_err(|error| error.to_string())?;
        tokio::time::timeout(Duration::from_secs(12), receiver)
            .await
            .ok()
            .and_then(Result::ok)
            .flatten()
            .ok_or_else(|| "WebKit did not return a screenshot.".into())
    }
}

#[derive(serde::Serialize)]
pub struct WebsiteCapture {
    id: String,
    path: String,
}

fn folder(app: &tauri::AppHandle, id: &str) -> Result<std::path::PathBuf, String> {
    use tauri::Manager;
    if id.len() != 26 || ulid::Ulid::from_string(id).is_err() {
        return Err("Invalid review ID.".into());
    }
    Ok(app
        .path()
        .app_cache_dir()
        .map_err(|error| error.to_string())?
        .join("website-reviews")
        .join(id))
}

#[cfg(target_os = "macos")]
pub(crate) async fn save_capture(
    app: &tauri::AppHandle,
    bytes: Vec<u8>,
    filename: &str,
) -> Result<WebsiteCapture, String> {
    use tokio::io::AsyncWriteExt;
    let id = ulid::Ulid::new().to_string();
    let directory = folder(app, &id)?;
    tokio::fs::create_dir_all(&directory)
        .await
        .map_err(|error| error.to_string())?;
    let path = directory.join(filename);
    let written = async {
        let mut file = tokio::fs::OpenOptions::new()
            .create_new(true)
            .write(true)
            .mode(0o600)
            .open(&path)
            .await?;
        file.write_all(&bytes).await?;
        file.flush().await
    }
    .await;
    if let Err(error) = written {
        let _ = tokio::fs::remove_file(&path).await;
        let _ = tokio::fs::remove_dir(&directory).await;
        return Err(error.to_string());
    }
    Ok(WebsiteCapture {
        id,
        path: path.to_string_lossy().into_owned(),
    })
}

#[tauri::command]
pub async fn rosie_website_capture(
    app: tauri::AppHandle,
    src_doc: String,
) -> Result<WebsiteCapture, String> {
    if src_doc.is_empty() || src_doc.len() > 30_000_000 {
        return Err("Website preview exceeds the screenshot limit.".into());
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, src_doc);
        Err("Website screenshots require the macOS renderer.".into())
    }
    #[cfg(target_os = "macos")]
    {
        let png = mac::capture(&app, src_doc).await?;
        save_capture(&app, png, "review.png").await
    }
}

#[tauri::command]
pub async fn rosie_website_capture_remove(app: tauri::AppHandle, id: String) -> Result<(), String> {
    let directory = folder(&app, &id)?;
    for filename in ["review.png", "review.jpg"] {
        match tokio::fs::remove_file(directory.join(filename)).await {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(error.to_string()),
        }
    }
    let _ = tokio::fs::remove_dir(directory).await;
    Ok(())
}
