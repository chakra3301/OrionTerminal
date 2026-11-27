use base64::Engine;
use serde_json::{json, Value};

pub struct FxToolOutput {
    pub text: String,
    pub image: Option<String>,
    pub is_error: bool,
}

// The bridge transports JSON; connectors must receive actual image parts,
// not thousands of base64 tokens disguised as tool-result text.
pub fn decode(name: &str, text: &str) -> FxToolOutput {
    let plain = || FxToolOutput { text: text.into(), image: None, is_error: false };
    if !name.starts_with("orion_fx_") { return plain(); }
    let Ok(mut value) = serde_json::from_str::<Value>(text) else { return plain(); };
    let is_error = value.get("ok") == Some(&Value::Bool(false));
    let raw = value.as_object_mut().and_then(|v| v.remove("image"));
    let image = raw.as_ref().filter(|_| name == "orion_fx_preview" && !is_error)
        .filter(|i| i.get("mimeType").and_then(Value::as_str) == Some("image/png"))
        .and_then(|i| i.get("data").and_then(Value::as_str))
        .filter(|s| s.len() <= 2_666_668)
        .filter(|s| base64::engine::general_purpose::STANDARD.decode(s).is_ok_and(|b| b.len() <= 2_000_000 && b.starts_with(b"\x89PNG\r\n\x1a\n")))
        .map(str::to_owned);
    if raw.is_some() && image.is_none() && !is_error {
        value = json!({"ok":false,"error":"FX preview image is invalid or exceeds the image limit; render a smaller preview"});
        return FxToolOutput { text: value.to_string(), image: None, is_error: true };
    }
    FxToolOutput { text: value.to_string(), image, is_error }
}

pub fn mcp_result(name: &str, text: &str) -> Value {
    let result = decode(name, text);
    let mut content = vec![json!({"type":"text","text":result.text})];
    if let Some(data) = result.image { content.push(json!({"type":"image","mimeType":"image/png","data":data})); }
    json!({"content":content,"isError":result.is_error})
}

#[cfg(test)]
mod tests {
    use super::*;
    const PNG: &str = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
    #[test]
    fn fx_preview_is_image_content_and_metadata_has_no_encoded_pixels() {
        let value = mcp_result("orion_fx_preview", &json!({"ok":true,"previewId":"p1","image":{"mimeType":"image/png","data":PNG}}).to_string());
        assert_eq!(value["isError"], false);
        assert_eq!(value["content"][1]["type"], "image");
        assert_eq!(value["content"][1]["data"], PNG);
        assert!(!value["content"][0]["text"].as_str().unwrap().contains(PNG));
    }
    #[test]
    fn fx_errors_and_bad_images_cannot_look_successful() {
        assert_eq!(mcp_result("orion_fx_set_params", r#"{"ok":false,"error":"locked"}"#)["isError"], true);
        for image in [json!({"mimeType":"image/svg+xml","data":PNG}), json!({"mimeType":"image/png","data":"invalid"}), json!({"mimeType":"image/png","data":"A".repeat(2_666_669)})] {
            assert!(decode("orion_fx_preview", &json!({"ok":true,"image":image}).to_string()).is_error);
        }
    }
    #[test]
    fn other_tools_keep_their_original_text() {
        let text = r#"{"ok":false,"image":"ordinary user data"}"#;
        assert_eq!(decode("orion_read_note", text).text, text);
        assert!(!decode("orion_read_note", text).is_error);
    }
}
