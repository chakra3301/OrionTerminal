use serde::Serialize;
use serde_json::Value;
use tauri::AppHandle;
use futures_util::StreamExt;

#[derive(Serialize)]
pub(crate) struct CatalogModel {
    id: String,
    label: String,
}

fn parse_models(kind: &str, body: &Value) -> Result<Vec<CatalogModel>, String> {
    let google = kind == "google";
    let rows = body.get(if google { "models" } else { "data" })
        .or_else(|| body.as_array().map(|_| body))
        .and_then(Value::as_array).ok_or("The provider returned an unfamiliar model list")?;
    let mut models = std::collections::BTreeMap::new();
    for row in rows {
        let Some(id) = row[if google { "name" } else { "id" }].as_str() else { continue };
        let id = if google { id.strip_prefix("models/").unwrap_or(id) } else { id };
        if id.is_empty() || id.len() > 512 || id.chars().any(char::is_control) { continue; }
        if google && !row["supportedGenerationMethods"].as_array().is_some_and(|methods|
            methods.iter().any(|method| method == "generateContent" || method == "streamGenerateContent"))
        { continue; }
        let lower = id.to_ascii_lowercase();
        if ["embedding", "-embed-", "rerank", "whisper", "moderation", "safeguard", "gpt-image", "dall-e",
            "nano-banana", "-image", "-realtime", "-audio", "imagen-", "veo-", "lyria-", "-tts", "transcribe"]
            .iter().any(|part| lower.contains(part))
        { continue; }
        if row["architecture"]["output_modalities"].as_array().is_some_and(|types|
            !types.iter().any(|ty| ty == "text"))
            || row["type"].as_str().is_some_and(|ty|
                matches!(ty, "image" | "video" | "audio" | "embedding" | "rerank" | "moderation"))
        { continue; }
        if kind == "openai" && !["gpt-", "chatgpt-", "o1", "o3", "o4", "ft:"].iter().any(|prefix| lower.starts_with(prefix)) {
            continue;
        }
        let label = row[if google { "displayName" } else { "display_name" }].as_str()
            .or_else(|| row["name"].as_str().filter(|_| !google))
            .filter(|s| !s.is_empty() && s.len() <= 512 && !s.chars().any(char::is_control))
            .unwrap_or(id);
        models.insert(id.to_string(), label.to_string());
    }
    Ok(models.into_iter().map(|(id, label)| CatalogModel { id, label }).collect())
}

#[tauri::command]
pub(crate) async fn provider_list_models(app: AppHandle, provider_id: String) -> Result<Vec<CatalogModel>, String> {
    let (kind, mut url, key_ref) = super::policy::catalog_connection(&app, &provider_id)?;
    let key = super::provider_credential(&kind, &key_ref).await?;
    url.path_segments_mut().map_err(|_| "Invalid catalog URL")?.pop_if_empty().push("models");
    if kind == "google" { url.query_pairs_mut().append_pair("pageSize", "1000"); }
    let client = super::http_client().map_err(|_| "Cannot connect to the provider")?;
    let mut request = client.get(url).timeout(std::time::Duration::from_secs(20));
    for (name, value) in super::provider::make_provider(&kind).headers(&key) {
        request = request.header(name, value);
    }
    let response = request.send().await.map_err(|_| "Could not reach the provider’s model catalog")?;
    if !response.status().is_success() {
        return Err(format!("The provider’s catalog returned HTTP {}", response.status().as_u16()));
    }
    let mut bytes = Vec::new();
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|_| "Could not read the provider’s model catalog")?;
        if bytes.len() + chunk.len() > 8 * 1024 * 1024 { return Err("The provider’s model catalog is too large".into()); }
        bytes.extend_from_slice(&chunk);
    }
    let body = serde_json::from_slice(&bytes).map_err(|_| "The provider’s model catalog is not valid JSON")?;
    parse_models(&kind, &body)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn selects_conversational_models_from_both_catalog_formats() {
        let google = json!({"models":[
            {"name":"models/gemini-4-hydrogen","displayName":"Gemini 4 Hydrogen","supportedGenerationMethods":["generateContent"]},
            {"name":"models/gemini-embedding-002","supportedGenerationMethods":["embedContent"]},
            {"name":"models/gemini-nano-banana-2.1","supportedGenerationMethods":["generateContent"]}
        ]});
        let models = parse_models("google", &google).unwrap();
        assert_eq!(models.len(), 1);
        assert_eq!(models[0].id, "gemini-4-hydrogen");
        let compatible = json!({"data":[
            {"id":"vendor/chat"}, {"id":"vendor/chat"}, {"id":"vendor/pictures","architecture":{"output_modalities":["image"]}},
            {"id":"other/vision","type":"vision"}, {"id":"vendor/sound","type":"audio"}
        ]});
        let models = parse_models("openai_compat", &compatible).unwrap();
        assert_eq!(models.iter().map(|m| m.id.as_str()).collect::<Vec<_>>(), ["other/vision", "vendor/chat"]);
    }
}
