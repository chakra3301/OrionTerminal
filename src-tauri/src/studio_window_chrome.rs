#[tauri::command]
pub(crate) async fn set_studio_window_chrome(
    window: tauri::WebviewWindow,
    window_x: bool,
) -> Result<bool, String> {
    if window.label() != "main" {
        return Err("Only the main Studio window can change its chrome.".into());
    }
    #[cfg(all(target_os = "macos", not(any(orion_app, xdesign_app))))]
    {
        use std::ffi::c_void;
        unsafe extern "C" {
            fn orion_studio_set_window_chrome(window: *mut c_void, enabled: bool) -> bool;
        }
        let (done, reply) = tokio::sync::oneshot::channel();
        window
            .with_webview(move |view| {
                // The runtime runs this callback on the main thread and lends
                // the NSWindow pointer for the duration of the callback.
                let applied = unsafe { orion_studio_set_window_chrome(view.ns_window(), window_x) };
                let _ = done.send(applied);
            })
            .map_err(|error| error.to_string())?;
        reply.await.map_err(|_| "Studio window closed.".into())
    }
    #[cfg(not(all(target_os = "macos", not(any(orion_app, xdesign_app)))))]
    {
        let _ = window_x;
        Ok(false)
    }
}
