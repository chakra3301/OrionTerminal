//! Sizes of the actual wire JSON. Count only provider envelope fields, never
//! arbitrary keys in a tool's arguments, output or a user-authored message.
use super::journal::SNAPSHOT_BYTES;
use serde::Serialize;
use serde_json::Value;
use std::io::{self, Write};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ContextBytes {
    round: usize,
    total: usize,
    instructions: usize,
    schemas: usize,
    messages: usize,
    tool_results: usize,
    images: usize,
    framing: usize,
    snapshot: Option<usize>,
    snapshot_limit: usize,
}

struct Counter(usize);
impl Write for Counter {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        self.0 += buf.len();
        Ok(buf.len())
    }
    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

fn bytes(value: &Value) -> Option<usize> {
    let mut count = Counter(0);
    serde_json::to_writer(&mut count, value).ok()?;
    Some(count.0)
}

pub(super) fn measure(
    body: &Value,
    total: usize,
    round: usize,
    snapshot: Option<usize>,
) -> Option<ContextBytes> {
    let history = body
        .get("messages")
        .or_else(|| body.get("input"))
        .or_else(|| body.get("contents"))?;
    let mut instructions = match body
        .get("instructions")
        .or_else(|| body.get("system_instruction"))
    {
        Some(value) => bytes(value)?,
        None => 0,
    };
    let schemas = match body.get("tools") {
        Some(value) => bytes(value)?,
        None => 0,
    };
    let mut messages = bytes(history)?;
    let mut tool_results = 0;
    let mut images = 0;
    for item in history.as_array()? {
        if item["role"] == "system" {
            let n = bytes(item)?;
            instructions += n;
            messages = messages.checked_sub(n)?;
        } else if item["role"] == "tool" || item["type"] == "function_call_output" {
            tool_results += bytes(item)?;
        } else if let Some(parts) = item
            .get("parts")
            .or_else(|| item.get("content"))
            .and_then(Value::as_array)
        {
            for part in parts {
                if part.get("inlineData").is_some()
                    || matches!(part["type"].as_str(), Some("image_url" | "input_image"))
                {
                    images += bytes(part)?;
                } else if part.get("functionResponse").is_some() {
                    tool_results += bytes(part)?;
                }
            }
        }
    }
    let messages = messages.checked_sub(images)?;
    let framing = total.checked_sub(messages + images + instructions + schemas)?;
    Some(ContextBytes {
        round: round + 1,
        total,
        instructions,
        schemas,
        messages,
        tool_results,
        images,
        framing,
        snapshot,
        snapshot_limit: SNAPSHOT_BYTES,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::runtime::{
        provider::{self, ChatRequest},
        tools::ToolDef,
    };
    use base64::Engine;
    use serde_json::json;

    #[test]
    fn all_formats_count_large_fx_images_once_and_keep_private_data_off_the_event() {
        let mut png = b"\x89PNG\r\n\x1a\n".to_vec();
        png.resize(1_950_000, 87);
        let image = base64::engine::general_purpose::STANDARD.encode(png);
        let request = ChatRequest {
            model: "model".into(), system: "PRIVATE\n日本語 🪐".into(),
            tools: vec![ToolDef {name:"orion_fx_preview".into(),description:"PRIVATE".into(),parameters:json!({"type":"object"})}],
            messages: serde_json::from_value(json!([
                {"role":"user","content":"PRIVATE /files/src/💡.ts"},
                {"role":"assistant","content":"","tool_calls":[{"id":"preview","name":"orion_fx_preview","arguments":"{\"image_url\":\"PRIVATE\"}"}]},
                {"role":"tool","name":"orion_fx_preview","tool_call_id":"preview","content":json!({"ok":true,"previewId":"PRIVATE","image":{"mimeType":"image/png","data":image}}).to_string()}
            ])).unwrap(),
        };
        for (kind, endpoint) in [
            ("openai", "/chat/completions"),
            ("openai", "/responses"),
            ("google", ""),
        ] {
            let body = provider::for_endpoint(kind, endpoint).body(&request);
            let total = serde_json::to_vec(&body).unwrap().len();
            let m = measure(&body, total, 22, Some(SNAPSHOT_BYTES + 1)).unwrap();
            assert_eq!(m.round, 23);
            assert_eq!(
                m.total,
                m.instructions + m.schemas + m.messages + m.images + m.framing
            );
            assert_eq!(m.schemas, body["tools"].to_string().len());
            assert!(m.instructions >= request.system.len() && m.instructions < 150);
            assert!(m.messages < 2048 && m.tool_results > 12 && m.tool_results <= m.messages);
            assert!((image.len()..image.len() + 200).contains(&m.images));
            let event = serde_json::to_value(&m).unwrap();
            assert!(event.as_object().unwrap().values().all(Value::is_u64));
            assert_eq!(event["snapshot"], 4_194_305);
            assert_eq!(event["snapshotLimit"], 4_194_304);
            eprintln!("native bytes {kind}{endpoint}: {event}");
        }
    }

    #[test]
    fn unmeasured_snapshot_and_absent_token_counts_stay_unavailable() {
        let body = json!({"messages":[{"role":"user","content":"☀️\n"}]});
        let m = measure(&body, body.to_string().len(), 0, None).unwrap();
        assert_eq!(m.messages, body["messages"].to_string().len());
        assert_eq!(
            (
                m.snapshot,
                m.instructions,
                m.schemas,
                m.images,
                m.tool_results
            ),
            (None, 0, 0, 0, 0)
        );
        let gemini = provider::make_provider("google");
        for line in [
            r#"data: {"usageMetadata":{}}"#,
            r#"data: {"usageMetadata":{"promptTokenCount":9}}"#,
        ] {
            assert!(gemini.parse_sse_line(line).is_empty());
        }
    }
}
