// Raster image generation for XDesign's AI.
//
// Unlike the streaming chat runtime (`runtime/`), image generation is a single
// non-streaming request/response. Three backends keyed off the provider kind:
//   - codex_cli:         native ChatGPT-subscription transport (gpt-image-2)
//   - OpenAI-compatible: POST {base}/images/generations  (gpt-image-1 / dall-e-3)
//   - Google:            POST {base}/models/{model}:predict  (Imagen)
// Both return base64 PNG bytes that the frontend ingests into the Archives
// asset library and places as an editable image layer.
//
// Pure helpers (request builders + response parsers + size mapping) are
// unit-tested; the HTTP call is the thin side-effect (mirrors runtime/openai.rs).
// [P-AUTH] request/response shapes are doc-grounded; validate against a real
// key on the first live run and patch field names if they differ.

use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::AppHandle;

use crate::runtime::journal::{Journal, XD_IMAGE_ANSWER};

#[derive(Serialize, Clone, Debug)]
pub struct GeneratedImage {
    pub b64: String,
    pub mime: String,
}

const OPENAI_DEFAULT_BASE: &str = "https://api.openai.com/v1";
const GOOGLE_DEFAULT_BASE: &str = "https://generativelanguage.googleapis.com/v1beta";

fn trim_base<'a>(base_url: &'a str, default: &'a str) -> &'a str {
    let b = base_url.trim().trim_end_matches('/');
    if b.is_empty() {
        default
    } else {
        b
    }
}

// ---- OpenAI-compatible (gpt-image-1 / dall-e-3) ----------------------------

pub fn openai_image_endpoint(base_url: &str) -> String {
    format!(
        "{}/images/generations",
        trim_base(base_url, OPENAI_DEFAULT_BASE)
    )
}

/// dall-e-* needs `response_format: b64_json`; gpt-image-1 always returns
/// base64 and REJECTS the param, so we only send it for dall-e models.
fn is_dalle(model: &str) -> bool {
    model.to_lowercase().starts_with("dall-e")
}

fn openai_image_headers(key: &str) -> Vec<(String, String)> {
    let mut headers = vec![("content-type".into(), "application/json".into())];
    let key = key.trim();
    if !key.is_empty() {
        headers.push(("authorization".into(), format!("Bearer {}", key)));
    }
    headers
}

pub fn openai_image_body(model: &str, prompt: &str, size: &str) -> Value {
    let mut b = json!({
        "model": model,
        "prompt": prompt,
        "n": 1,
        "size": size,
    });
    if is_dalle(model) {
        b["response_format"] = json!("b64_json");
    }
    b
}

/// Pull the base64 PNG out of an OpenAI image response. Surfaces an `error`
/// envelope as a readable message. [P-AUTH] tolerant of the documented shapes:
/// b64_json (what we request) and, as a clear failure, a returned `url`.
pub fn parse_openai_image(v: &Value) -> Result<GeneratedImage, String> {
    if let Some(msg) = v.pointer("/error/message").and_then(|x| x.as_str()) {
        return Err(msg.to_string());
    }
    if let Some(b64) = v.pointer("/data/0/b64_json").and_then(|x| x.as_str()) {
        return Ok(GeneratedImage {
            b64: b64.to_string(),
            mime: "image/png".to_string(),
        });
    }
    // Some models/params return a hosted URL instead of base64. We requested
    // b64; tell the user plainly rather than failing opaquely.
    if let Some(url) = v.pointer("/data/0/url").and_then(|x| x.as_str()) {
        return Err(format!(
            "provider returned an image URL instead of base64 ({}). Set the model's image format to b64_json, or try gpt-image-1.",
            url
        ));
    }
    Err("no image data in response (expected data[0].b64_json)".to_string())
}

// ---- Google Imagen ---------------------------------------------------------

pub fn imagen_endpoint(base_url: &str, model: &str) -> String {
    format!(
        "{}/models/{}:predict",
        trim_base(base_url, GOOGLE_DEFAULT_BASE),
        model
    )
}

/// Map a "WxH" size to the closest Imagen aspect-ratio token. Imagen takes an
/// aspect ratio, not pixel dims.
pub fn size_to_aspect(size: &str) -> &'static str {
    let mut it = size.split(['x', 'X', '×']);
    let w = it.next().and_then(|s| s.trim().parse::<f64>().ok());
    let h = it.next().and_then(|s| s.trim().parse::<f64>().ok());
    match (w, h) {
        (Some(w), Some(h)) if w > 0.0 && h > 0.0 => {
            let r = w / h;
            // Pick the nearest supported Imagen ratio.
            let options: [(&str, f64); 5] = [
                ("1:1", 1.0),
                ("3:4", 3.0 / 4.0),
                ("4:3", 4.0 / 3.0),
                ("9:16", 9.0 / 16.0),
                ("16:9", 16.0 / 9.0),
            ];
            options
                .iter()
                .min_by(|a, b| {
                    (a.1 - r)
                        .abs()
                        .partial_cmp(&(b.1 - r).abs())
                        .unwrap_or(std::cmp::Ordering::Equal)
                })
                .map(|x| x.0)
                .unwrap_or("1:1")
        }
        _ => "1:1",
    }
}

pub fn imagen_body(prompt: &str, aspect: &str) -> Value {
    json!({
        "instances": [{ "prompt": prompt }],
        "parameters": { "sampleCount": 1, "aspectRatio": aspect },
    })
}

/// Pull the base64 image out of an Imagen `:predict` response.
pub fn parse_imagen(v: &Value) -> Result<GeneratedImage, String> {
    if let Some(msg) = v.pointer("/error/message").and_then(|x| x.as_str()) {
        return Err(msg.to_string());
    }
    let pred = v
        .pointer("/predictions/0")
        .ok_or_else(|| "no predictions in response".to_string())?;
    // Imagen :predict uses bytesBase64Encoded; some Gemini image variants nest
    // it under image.imageBytes / inlineData.data. Accept all.
    let b64 = pred
        .get("bytesBase64Encoded")
        .and_then(|x| x.as_str())
        .or_else(|| pred.pointer("/image/imageBytes").and_then(|x| x.as_str()))
        .or_else(|| pred.pointer("/inlineData/data").and_then(|x| x.as_str()))
        .ok_or_else(|| "no image bytes in prediction (expected bytesBase64Encoded)".to_string())?;
    let mime = pred
        .get("mimeType")
        .and_then(|x| x.as_str())
        .or_else(|| pred.pointer("/image/mimeType").and_then(|x| x.as_str()))
        .unwrap_or("image/png")
        .to_string();
    Ok(GeneratedImage {
        b64: b64.to_string(),
        mime,
    })
}

// ---- Command (thin side-effect) --------------------------------------------

/// Generate one raster image. `codex_cli` uses the native subscription bridge,
/// `google` uses Imagen, and every other kind uses its OpenAI-compatible image
/// endpoint. Returns base64 bytes + mime for frontend asset ingestion.
#[tauri::command]
pub async fn xdesign_image_gen(
    app: AppHandle,
    workflow: Option<crate::runtime::workflow::Workflow>,
    provider_kind: String,
    base_url: String,
    key_ref: String,
    model: String,
    prompt: String,
    size: String,
) -> Result<GeneratedImage, String> {
    let budget = crate::runtime::workflow::Budget::open(&app, workflow)?;
    generate(&provider_kind, &base_url, &key_ref, &model, &prompt, &size, &budget).await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CanvasImageRequest {
    chat_id: String,
    turn_id: String,
    provider_kind: String,
    base_url: String,
    key_ref: String,
    model: String,
    prompt: String,
    size: String,
}

const IMAGE_FORMATS: [(&str, &str); 3] = [
    ("png", "image/png"), ("jpg", "image/jpeg"), ("webp", "image/webp"),
];
const MAX_IMAGE_BYTES: usize = 64 * 1024 * 1024;

#[tauri::command]
pub async fn xdesign_generate_canvas_image(app: AppHandle, request: CanvasImageRequest) -> Result<&'static str, String> {
    let journal = Journal::xdesign_image(&app, &request.chat_id, request.turn_id)?;
    let dir = crate::asset::asset_dir(&app)?;
    journal.begin_xdesign_image()?;
    let image = generate(&request.provider_kind, &request.base_url, &request.key_ref, &request.model, &request.prompt, &request.size, &Default::default())
        .await.and_then(decode_canvas_image);
    let (bytes, ext, mime) = match image {
        Ok(image) => image,
        Err(error) => {
            journal.finish("failed", "")?;
            return Err(error);
        }
    };
    let path = dir.join(format!("{}.{}", journal.turn_id(), ext));
    let path = path.to_str().ok_or("Image asset path is invalid.")?;
    crate::fs_ops::atomic_write_bytes(path, &bytes)?;
    journal.save_xdesign_image(path, mime, &format!("generated.{ext}"), bytes.len() as u64)?;
    Ok(XD_IMAGE_ANSWER)
}

// Recover the narrow gap between writing the image and committing its media row.
#[tauri::command]
pub async fn xdesign_recover_canvas_image(app: AppHandle, chat_id: String, turn_id: String) -> Result<bool, String> {
    let journal = Journal::xdesign_image(&app, &chat_id, turn_id)?;
    if !journal.image_is_pending()? {
        return Ok(false);
    }
    let dir = crate::asset::asset_dir(&app)?;
    for (ext, mime) in IMAGE_FORMATS {
        let path = dir.join(format!("{}.{}", journal.turn_id(), ext));
        let Ok(meta) = path.symlink_metadata() else { continue; };
        if !meta.is_file() || meta.len() == 0 || meta.len() > MAX_IMAGE_BYTES as u64 {
            return Err("The saved image file is invalid.".into());
        }
        journal.save_xdesign_image(path.to_str().ok_or("Image asset path is invalid.")?, mime, &format!("generated.{ext}"), meta.len())?;
        return Ok(true);
    }
    Ok(false)
}

fn decode_canvas_image(image: GeneratedImage) -> Result<(Vec<u8>, &'static str, &'static str), String> {
    if image.b64.len() > (MAX_IMAGE_BYTES.div_ceil(3) * 4) {
        return Err("The image provider returned a file larger than 64 MB.".into());
    }
    let bytes = STANDARD.decode(image.b64).map_err(|_| "The provider returned invalid image data.")?;
    let ext = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") { "png" }
        else if bytes.starts_with(b"\xff\xd8\xff") { "jpg" }
        else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") { "webp" }
        else { return Err("The provider did not return a supported PNG, JPEG or WebP image.".into()); };
    if bytes.len() > MAX_IMAGE_BYTES {
        return Err("The image provider returned a file larger than 64 MB.".into());
    }
    let (extension, mime) = IMAGE_FORMATS.into_iter().find(|(format, _)| *format == ext).unwrap();
    Ok((bytes, extension, mime))
}

async fn generate(
    provider_kind: &str,
    base_url: &str,
    key_ref: &str,
    model: &str,
    prompt: &str,
    size: &str,
    budget: &crate::runtime::workflow::Budget,
) -> Result<GeneratedImage, String> {
    if provider_kind == "codex_cli" {
        return crate::codex_subscription::generate_image(prompt, size, budget).await;
    }

    let key = crate::provider_keys::read(key_ref).unwrap_or_default();
    if key.trim().is_empty() {
        return Err("no API key configured for this provider".into());
    }
    let client = reqwest::Client::new();

    let (url, body, headers): (String, Value, Vec<(String, String)>) = if provider_kind == "google"
    {
        (
            imagen_endpoint(base_url, model),
            imagen_body(prompt, size_to_aspect(size)),
            vec![
                ("content-type".into(), "application/json".into()),
                ("x-goog-api-key".into(), key.trim().to_string()),
            ],
        )
    } else {
        (
            openai_image_endpoint(base_url),
            openai_image_body(model, prompt, size),
            openai_image_headers(&key),
        )
    };

    let mut rb = client.post(&url).json(&body);
    for (k, v) in headers {
        rb = rb.header(k, v);
    }
    let request = rb.build().map_err(|e| e.to_string())?;
    let resp = budget.dispatch(|_| Ok(client.execute(request)))?.await.map_err(|e| e.to_string())?;
    let status = resp.status();
    let text = resp.text().await.map_err(|e| e.to_string())?;
    let v: Value = serde_json::from_str(&text).map_err(|_| {
        let brief: String = text.chars().take(500).collect();
        format!("HTTP {}: {}", status, brief)
    })?;
    if !status.is_success() {
        // Prefer a structured error message; fall back to the raw body.
        let parsed = if provider_kind == "google" {
            parse_imagen(&v)
        } else {
            parse_openai_image(&v)
        };
        return Err(parsed.err().unwrap_or_else(|| format!("HTTP {}", status)));
    }
    if provider_kind == "google" {
        parse_imagen(&v)
    } else {
        parse_openai_image(&v)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn openai_endpoint_defaults_and_respects_base() {
        assert_eq!(
            openai_image_endpoint(""),
            "https://api.openai.com/v1/images/generations"
        );
        assert_eq!(
            openai_image_endpoint("http://localhost:11434/v1/"),
            "http://localhost:11434/v1/images/generations"
        );
    }

    #[test]
    fn openai_body_omits_response_format_for_gpt_image() {
        let b = openai_image_body("gpt-image-1", "a cat", "1024x1024");
        assert_eq!(b["model"], "gpt-image-1");
        assert_eq!(b["prompt"], "a cat");
        assert_eq!(b["n"], 1);
        assert_eq!(b["size"], "1024x1024");
        assert!(b.get("response_format").is_none());
    }

    #[test]
    fn openai_body_sets_response_format_for_dalle() {
        let b = openai_image_body("dall-e-3", "a dog", "1024x1024");
        assert_eq!(b["response_format"], "b64_json");
    }

    #[test]
    fn openai_headers_omit_empty_authorization() {
        let no_key = openai_image_headers("  ");
        assert!(no_key.iter().all(|(k, _)| k != "authorization"));
        let with_key = openai_image_headers("sk-test");
        assert!(with_key
            .iter()
            .any(|(k, v)| k == "authorization" && v == "Bearer sk-test"));
    }

    #[test]
    fn parses_openai_image() {
        let v = json!({ "data": [{ "b64_json": "AAAA" }] });
        let g = parse_openai_image(&v).unwrap();
        assert_eq!(g.b64, "AAAA");
        assert_eq!(g.mime, "image/png");
    }

    #[test]
    fn openai_error_envelope_surfaces_message() {
        let v = json!({ "error": { "message": "billing hard limit reached" } });
        assert_eq!(
            parse_openai_image(&v).unwrap_err(),
            "billing hard limit reached"
        );
    }

    #[test]
    fn openai_missing_data_errors() {
        let v = json!({ "data": [] });
        assert!(parse_openai_image(&v).is_err());
    }

    #[test]
    fn imagen_endpoint_builds_predict_url() {
        assert_eq!(
            imagen_endpoint("", "imagen-4.0-generate-001"),
            "https://generativelanguage.googleapis.com/v1beta/models/imagen-4.0-generate-001:predict"
        );
    }

    #[test]
    fn imagen_body_shape() {
        let b = imagen_body("a forest", "16:9");
        assert_eq!(b["instances"][0]["prompt"], "a forest");
        assert_eq!(b["parameters"]["sampleCount"], 1);
        assert_eq!(b["parameters"]["aspectRatio"], "16:9");
    }

    #[test]
    fn parses_imagen() {
        let v =
            json!({ "predictions": [{ "bytesBase64Encoded": "BBBB", "mimeType": "image/png" }] });
        let g = parse_imagen(&v).unwrap();
        assert_eq!(g.b64, "BBBB");
        assert_eq!(g.mime, "image/png");
    }

    #[test]
    fn imagen_defaults_mime_when_absent() {
        let v = json!({ "predictions": [{ "bytesBase64Encoded": "CCCC" }] });
        assert_eq!(parse_imagen(&v).unwrap().mime, "image/png");
    }

    #[test]
    fn openai_url_response_is_a_clear_error() {
        let v = json!({ "data": [{ "url": "https://x/y.png" }] });
        let e = parse_openai_image(&v).unwrap_err();
        assert!(e.contains("url") || e.contains("URL"));
        assert!(e.contains("https://x/y.png"));
    }

    #[test]
    fn imagen_accepts_nested_image_bytes() {
        let v = json!({ "predictions": [{ "image": { "imageBytes": "DDDD", "mimeType": "image/jpeg" } }] });
        let g = parse_imagen(&v).unwrap();
        assert_eq!(g.b64, "DDDD");
        assert_eq!(g.mime, "image/jpeg");
    }

    #[test]
    fn imagen_error_and_empty() {
        let err = json!({ "error": { "message": "quota exceeded" } });
        assert_eq!(parse_imagen(&err).unwrap_err(), "quota exceeded");
        let empty = json!({ "predictions": [] });
        assert!(parse_imagen(&empty).is_err());
    }

    #[test]
    fn size_maps_to_nearest_aspect() {
        assert_eq!(size_to_aspect("1024x1024"), "1:1");
        assert_eq!(size_to_aspect("1792x1024"), "16:9");
        assert_eq!(size_to_aspect("1024x1792"), "9:16");
        assert_eq!(size_to_aspect("1536x1024"), "4:3");
        assert_eq!(size_to_aspect("1024x1536"), "3:4");
        assert_eq!(size_to_aspect("garbage"), "1:1");
    }
}
