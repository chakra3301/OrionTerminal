use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub(crate) enum BrowserRequest {
    Present {
        tab: String,
        frame: Option<[f64; 4]>,
        #[serde(skip_serializing_if = "Option::is_none")]
        cutout: Option<[f64; 4]>,
    },
    Backdrop {
        tab: String,
    },
    State {
        tab: String,
    },
    Close {
        tab: String,
    },
    Navigate {
        tab: String,
        url: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        profile: Option<String>,
    },
    Downloads {
        tab: String,
    },
    AdBlockerStatus {},
    SetAdBlocker {
        enabled: bool,
    },
    RevealDownload {
        tab: String,
        id: String,
    },
    Back {
        tab: String,
    },
    Forward {
        tab: String,
    },
    Reload {
        tab: String,
    },
    Stop {
        tab: String,
    },
    Share {
        tab: String,
        lease: String,
    },
    Revoke {
        tab: String,
        lease: String,
    },
    Snapshot {
        tab: String,
        lease: String,
    },
    Capture {
        tab: String,
        lease: String,
        generation: String,
    },
    Follow {
        tab: String,
        lease: String,
        generation: String,
        reference: u16,
    },
    Scroll {
        tab: String,
        lease: String,
        direction: i8,
    },
    Search {
        tab: String,
        lease: String,
        generation: String,
        reference: u16,
        query: String,
    },
}

impl BrowserRequest {
    fn validate(&self) -> Result<(), String> {
        let tab = match self {
            Self::AdBlockerStatus {} | Self::SetAdBlocker { .. } => return Ok(()),
            Self::Present { tab, frame, cutout } => {
                if frame.is_some_and(|bounds| !valid_rectangle(bounds)) {
                    return Err("Invalid browser viewport.".into());
                }
                if cutout.is_some_and(|bounds @ [x, y, width, height]| {
                    !valid_rectangle(bounds)
                        || !frame.is_some_and(|[_, _, view_width, view_height]| {
                            x + width <= view_width && y + height <= view_height
                        })
                }) {
                    return Err("Invalid browser overlay bounds.".into());
                }
                tab
            }
            Self::Share { tab, lease }
            | Self::Revoke { tab, lease }
            | Self::Snapshot { tab, lease }
            | Self::Capture { tab, lease, .. }
            | Self::Follow { tab, lease, .. }
            | Self::Search { tab, lease, .. }
            | Self::Scroll { tab, lease, .. } => {
                if ulid::Ulid::from_string(lease).is_err() {
                    return Err("Invalid browser session.".into());
                }
                if let Self::Follow {
                    generation,
                    reference,
                    ..
                } = self
                {
                    if ulid::Ulid::from_string(generation).is_err() || !(1..=80).contains(reference)
                    {
                        return Err("Invalid page reference.".into());
                    }
                }
                if let Self::Scroll { direction, .. } = self {
                    if !matches!(direction, -1 | 1) {
                        return Err("Invalid scroll direction.".into());
                    }
                }
                if let Self::Capture { generation, .. } = self {
                    if ulid::Ulid::from_string(generation).is_err() {
                        return Err("Invalid browser screenshot reference.".into());
                    }
                }
                if let Self::Search {
                    generation,
                    reference,
                    query,
                    ..
                } = self
                {
                    if ulid::Ulid::from_string(generation).is_err()
                        || !(1..=8).contains(reference)
                        || query.trim().is_empty()
                        || query.len() > 640
                        || query.chars().any(char::is_control)
                    {
                        return Err("Invalid site search.".into());
                    }
                }
                tab
            }
            Self::Navigate { tab, url, profile } => {
                let url = tauri::Url::parse(url).map_err(|_| "Enter a valid web address.")?;
                if url.as_str().len() > 8192
                    || !matches!(url.scheme(), "http" | "https")
                    || url.host_str().is_none()
                    || !url.username().is_empty()
                    || url.password().is_some()
                {
                    return Err("Enter an HTTP or HTTPS address without credentials.".into());
                }
                if profile.as_ref().is_some_and(|id| !valid_uuid(id)) {
                    return Err("Invalid browser profile.".into());
                }
                tab
            }
            Self::RevealDownload { tab, id } => {
                if !valid_uuid(id) {
                    return Err("Invalid browser download.".into());
                }
                tab
            }
            Self::Downloads { tab }
            | Self::Backdrop { tab }
            | Self::State { tab }
            | Self::Close { tab }
            | Self::Back { tab }
            | Self::Forward { tab }
            | Self::Reload { tab }
            | Self::Stop { tab } => tab,
        };
        if ulid::Ulid::from_string(tab).is_err() {
            return Err("Invalid browser tab.".into());
        }
        Ok(())
    }
}

fn valid_rectangle([x, y, width, height]: [f64; 4]) -> bool {
    [x, y, width, height]
        .into_iter()
        .all(|n| (0.0..=32_768.0).contains(&n))
        && width >= 1.0
        && height >= 1.0
}

fn valid_uuid(id: &str) -> bool {
    id.len() == 36 && id.bytes().enumerate().all(|(index, byte)| match index {
        8 | 13 | 18 | 23 => byte == b'-',
        _ => byte.is_ascii_hexdigit(),
    })
}

#[cfg(target_os = "macos")]
mod mac {
    use serde_json::Value;
    use std::{ffi::c_void, time::Duration};
    use tokio::sync::oneshot;

    type Reply = oneshot::Sender<Result<Value, String>>;
    unsafe extern "C" {
        fn orion_browser_request(
            host: *mut c_void,
            bytes: *const u8,
            length: usize,
            context: *mut c_void,
            callback: extern "C" fn(*mut c_void, *const u8, usize),
        );
    }

    extern "C" fn receive(context: *mut c_void, bytes: *const u8, length: usize) {
        let sender = unsafe { Box::from_raw(context.cast::<Reply>()) };
        let result = if bytes.is_null() || length > 440_000 {
            Err("The browser returned an invalid response.".into())
        } else {
            let bytes = unsafe { std::slice::from_raw_parts(bytes, length) };
            serde_json::from_slice::<Value>(bytes)
                .map_err(|_| "The browser returned an unreadable response.".to_owned())
                .and_then(|value| match value.get("error").and_then(Value::as_str) {
                    Some(error) => Err(error.to_owned()),
                    None => Ok(value),
                })
        };
        let _ = sender.send(result);
    }

    pub(super) async fn dispatch(
        window: tauri::WebviewWindow,
        bytes: Vec<u8>,
    ) -> Result<Value, String> {
        let (sender, reply) = oneshot::channel();
        window
            .with_webview(move |view| {
                let context = Box::into_raw(Box::new(sender)).cast();
                unsafe {
                    orion_browser_request(
                        view.inner(),
                        bytes.as_ptr(),
                        bytes.len(),
                        context,
                        receive,
                    )
                };
            })
            .map_err(|error| error.to_string())?;
        tokio::time::timeout(Duration::from_secs(8), reply)
            .await
            .map_err(|_| "The browser page took too long to respond.".to_owned())?
            .map_err(|_| "The browser closed.".to_owned())?
    }
}

#[tauri::command]
pub(crate) async fn orion_browser(
    window: tauri::WebviewWindow,
    request: BrowserRequest,
) -> Result<Value, String> {
    if window.label() != "main" {
        return Err("Open Orion Browser in the Studio window.".into());
    }
    request.validate()?;
    #[cfg(target_os = "macos")]
    {
        // Page scripts come from the app bundle. The caller supplies only typed arguments.
        let mut payload = serde_json::to_value(&request).map_err(|error| error.to_string())?;
        if matches!(request, BrowserRequest::Snapshot { .. }) {
            payload["script"] = include_str!("orion_browser_page.js").into();
            payload["revision"] = ulid::Ulid::new().to_string().into();
        }
        if matches!(request, BrowserRequest::Search { .. }) {
            payload["script"] = include_str!("orion_browser_search.js").into();
        }
        if matches!(request, BrowserRequest::Navigate { .. }) {
            payload["iconScript"] = include_str!("orion_browser_icon.js").into();
        }
        if matches!(
            request,
            BrowserRequest::Navigate { .. }
                | BrowserRequest::AdBlockerStatus {}
                | BrowserRequest::SetAdBlocker { .. }
        ) {
            payload["adRules"] = include_str!("orion_browser_ad_rules.json").into();
        }
        let capture = matches!(request, BrowserRequest::Capture { .. });
        let result = mac::dispatch(
            window.clone(),
            serde_json::to_vec(&payload).map_err(|error| error.to_string())?,
        )
        .await?;
        if capture {
            use base64::{engine::general_purpose::STANDARD, Engine as _};
            use tauri::Manager;
            let jpeg = result["jpeg"]
                .as_str()
                .ok_or("The page screenshot is unavailable.")?;
            let bytes = STANDARD
                .decode(jpeg)
                .map_err(|_| "The browser screenshot could not be decoded.")?;
            if bytes.len() > 320_000 || !bytes.starts_with(&[0xff, 0xd8, 0xff]) {
                return Err("The browser returned an invalid screenshot.".into());
            }
            let saved =
                crate::rosie_web_capture::save_capture(window.app_handle(), bytes, "review.jpg")
                    .await?;
            return serde_json::to_value(saved).map_err(|error| error.to_string());
        }
        Ok(result)
    }
    #[cfg(not(target_os = "macos"))]
    Err("Orion Browser is available on macOS.".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn rejects_urls_outside_http_and_unsupported_operations() {
        let tab = ulid::Ulid::new().to_string();
        for url in [
            "file:///tmp/notes",
            "javascript:alert(1)",
            "https://admin@example.com",
            "https://example.com",
        ] {
            let request = serde_json::from_value::<BrowserRequest>(
                json!({"kind":"navigate","tab":tab,"url":url}),
            )
            .unwrap();
            assert_eq!(request.validate().is_ok(), url == "https://example.com");
        }
        assert!(serde_json::from_value::<BrowserRequest>(
            json!({"kind":"snapshot","tab":tab,"lease":tab,"script":"alert(1)"})
        )
        .is_err());
    }

    #[test]
    fn ad_blocker_accepts_only_the_persistent_switch() {
        for request in [
            json!({"kind":"ad_blocker_status"}),
            json!({"kind":"set_ad_blocker","enabled":false}),
            json!({"kind":"set_ad_blocker","enabled":true}),
        ] {
            assert!(serde_json::from_value::<BrowserRequest>(request)
                .unwrap()
                .validate()
                .is_ok());
        }
        for request in [
            json!({"kind":"set_ad_blocker","enabled":"false"}),
            json!({"kind":"set_ad_blocker","enabled":true,"adRules":"[]"}),
            json!({"kind":"ad_blocker_status","tab":"any"}),
        ] {
            assert!(serde_json::from_value::<BrowserRequest>(request).is_err());
        }
    }

    #[test]
    fn profiles_and_downloads_require_opaque_identifiers() {
        let tab = ulid::Ulid::new().to_string();
        for (id, accepted) in [("9982ad2d-7959-4faf-9ce3-83706f782fa8", true), ("/tmp/orion.txt", false)] {
            let navigate = serde_json::from_value::<BrowserRequest>(json!({
                "kind": "navigate", "tab": tab, "url": "https://example.com", "profile": id,
            })).unwrap();
            let reveal = serde_json::from_value::<BrowserRequest>(json!({
                "kind": "reveal_download", "tab": tab, "id": id,
            })).unwrap();
            assert_eq!(navigate.validate().is_ok(), accepted);
            assert_eq!(reveal.validate().is_ok(), accepted);
        }
    }

    #[test]
    fn requires_positive_viewport_and_live_reference_identifiers() {
        let tab = ulid::Ulid::new().to_string();
        let frame = BrowserRequest::Present {
            tab: tab.clone(),
            frame: Some([0.0, 12.0, 360.0, -1.0]),
            cutout: None,
        };
        let link = BrowserRequest::Follow {
            tab: tab.clone(),
            lease: tab,
            generation: "stale".into(),
            reference: 1,
        };
        assert!(frame.validate().is_err());
        assert!(link.validate().is_err());
    }

    #[test]
    fn clips_only_inside_a_present_browser_viewport() {
        let tab = ulid::Ulid::new().to_string();
        for (frame, cutout, valid) in [
            (Some([30.0, 50.0, 500.0, 300.0]), [0.0, 10.0, 500.0, 290.0], true),
            (Some([30.0, 50.0, 500.0, 300.0]), [480.0, 0.0, 30.0, 100.0], false),
            (Some([30.0, 50.0, 500.0, 300.0]), [0.0, -2.0, 50.0, 100.0], false),
            (None, [0.0, 0.0, 100.0, 100.0], false),
        ] {
            let request = BrowserRequest::Present {
                tab: tab.clone(),
                frame,
                cutout: Some(cutout),
            };
            assert_eq!(request.validate().is_ok(), valid);
        }
    }

    #[test]
    fn search_and_capture_require_live_references_and_bounded_inputs() {
        let tab = ulid::Ulid::new().to_string();
        for (reference, query, accepted) in [
            (1, "blue & red?", true),
            (9, "help", false),
            (1, "\nhelp", false),
            (1, " ", false),
        ] {
            let request = serde_json::from_value::<BrowserRequest>(json!({
                "kind": "search", "tab": tab, "lease": tab, "generation": tab, "reference": reference, "query": query,
            })).unwrap();
            assert_eq!(request.validate().is_ok(), accepted);
        }
        let capture = BrowserRequest::Capture {
            tab: tab.clone(),
            lease: tab,
            generation: "old".into(),
        };
        assert!(capture.validate().is_err());
    }
}
