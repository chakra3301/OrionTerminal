use super::provider::{ChatRequest, GeminiCall, Provider, StreamItem, TokenUsage};
use serde_json::{json, Value};

pub struct Gemini;

impl Provider for Gemini {
    fn endpoint(&self, base_url: &str, model: &str) -> String {
        let base = base_url.trim().trim_end_matches('/');
        let base = if base.is_empty() {
            "https://generativelanguage.googleapis.com/v1beta"
        } else {
            base
        };
        format!("{base}/models/{model}:streamGenerateContent?alt=sse")
    }

    fn headers(&self, api_key: &str) -> Vec<(String, String)> {
        let mut h = vec![("content-type".to_string(), "application/json".to_string())];
        if !api_key.trim().is_empty() {
            h.push(("x-goog-api-key".to_string(), api_key.trim().to_string()));
        }
        h
    }

    fn body(&self, req: &ChatRequest) -> Value {
        let mut contents = Vec::new();
        let mut pending_results = Vec::new();
        let mut preview_images = Vec::new();
        let mut call_ids = std::collections::HashMap::new();
        for (index, m) in req.messages.iter().enumerate() {
            if m.role == "assistant" {
                if let Some(calls) = &m.tool_calls {
                    call_ids.clear();
                    let mut parts: Vec<Value> = Vec::new();
                    if !m.content.trim().is_empty() {
                        parts.push(json!({ "text": m.content }));
                    }
                    for c in calls {
                        let args: Value = serde_json::from_str(&c.arguments).unwrap_or_else(|_| json!({}));
                        let mut part = json!({ "functionCall": { "name": c.name, "args": args } });
                        if let Some(metadata) = &c.gemini {
                            if let Some(id) = &metadata.id {
                                part["functionCall"]["id"] = json!(id);
                                call_ids.insert(c.id.as_str(), id.as_str());
                            }
                            if let Some(signature) = &metadata.thought_signature {
                                part["thoughtSignature"] = json!(signature);
                            }
                        }
                        parts.push(part);
                    }
                    contents.push(json!({ "role": "model", "parts": parts }));
                    continue;
                }
            }
            if m.role == "tool" {
                let name = m.name.clone().unwrap_or_default();
                let output = crate::fx_tool_output::decode(&name, &m.content);
                let mut part = json!({"functionResponse":{"name":name,"response":{"result":output.text}}});
                if let Some(id) = m.tool_call_id.as_deref().and_then(|id| call_ids.get(id)) {
                    part["functionResponse"]["id"] = json!(id);
                }
                pending_results.push(part);
                if let Some(data) = output.image { preview_images.push(json!({"inlineData":{"mimeType":"image/png","data":data}})); }
                if req.messages.get(index + 1).is_none_or(|next| next.role != "tool") {
                    pending_results.append(&mut preview_images);
                    contents.push(json!({"role":"user","parts":std::mem::take(&mut pending_results)}));
                }
                continue;
            }
            let role = if m.role == "assistant" { "model" } else { "user" };
            contents.push(json!({ "role": role, "parts": [{ "text": m.content }] }));
        }
        let mut b = json!({ "contents": contents });
        if !req.system.trim().is_empty() {
            b["system_instruction"] = json!({ "parts": [{ "text": req.system }] });
        }
        if !req.tools.is_empty() {
            b["tools"] = crate::runtime::tools::gemini_tools(&req.tools);
        }
        b
    }

    fn parse_sse_line(&self, line: &str) -> Vec<StreamItem> {
        let line = line.trim();
        let Some(data) = line.strip_prefix("data:") else {
            return Vec::new();
        };
        let data = data.trim();
        if data.is_empty() {
            return Vec::new();
        }
        let Ok(v) = serde_json::from_str::<Value>(data) else {
            return Vec::new();
        };
        let mut out = Vec::new();
        if let Some(parts) = v
            .pointer("/candidates/0/content/parts")
            .and_then(|x| x.as_array())
        {
            let text: String = parts
                .iter()
                .filter(|part| part["thought"] != true)
                .filter_map(|p| p.get("text").and_then(|t| t.as_str()))
                .collect();
            if !text.is_empty() {
                out.push(StreamItem::TextDelta(text));
            }
            for p in parts {
                if let Some(fc) = p.get("functionCall") {
                    let Some(name) = fc["name"].as_str() else { continue };
                    let args = fc
                        .get("args")
                        .map(|a| a.to_string())
                        .unwrap_or_else(|| "{}".to_string());
                    let metadata = GeminiCall {
                        id: fc["id"].as_str().map(String::from),
                        thought_signature: p["thoughtSignature"].as_str().map(String::from),
                    };
                    out.push(StreamItem::GeminiCall { name: name.into(), args, metadata });
                }
            }
        }
        if let Some(usage) = v.get("usageMetadata").filter(|u| u.is_object()) {
            let in_tokens = usage
                .get("promptTokenCount")
                .and_then(|x| x.as_u64())
                .unwrap_or(0);
            let out_tokens = usage
                .get("candidatesTokenCount")
                .and_then(|x| x.as_u64())
                .unwrap_or(0);
            out.push(StreamItem::Usage(TokenUsage {
                input_tokens: in_tokens,
                output_tokens: out_tokens,
                total_tokens: usage["totalTokenCount"].as_u64().unwrap_or_else(|| in_tokens.saturating_add(out_tokens)),
                cached_input_tokens: usage["cachedContentTokenCount"].as_u64(),
                cache_write_tokens: None,
            }));
        }
        if let Some(reason) = v.pointer("/candidates/0/finishReason").and_then(Value::as_str) {
            match reason {
                "STOP" => out.push(StreamItem::Done),
                "MAX_TOKENS" | "SAFETY" | "MALFORMED_FUNCTION_CALL" => out.push(StreamItem::Incomplete(reason.into())),
                _ => {}
            }
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::Gemini;
    use crate::runtime::provider::{ChatRequest, GeminiCall, Msg, Provider, StreamItem};

    #[test]
    fn distinguishes_complete_tool_rounds_from_truncated_output() {
        assert_eq!(Gemini.parse_sse_line(r#"data: {"candidates":[{"finishReason":"STOP"}]}"#), vec![StreamItem::Done]);
        assert_eq!(Gemini.parse_sse_line(r#"data: {"candidates":[{"finishReason":"MAX_TOKENS"}]}"#), vec![StreamItem::Incomplete("MAX_TOKENS".into())]);
    }

    #[test]
    fn fx_preview_uses_inline_image_content() {
        let png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
        let mut request = req("", vec![]);
        request.messages.push(Msg { role:"tool".into(), content:serde_json::json!({"ok":true,"previewId":"p1","image":{"mimeType":"image/png","data":png}}).to_string(), tool_calls:None, tool_call_id:Some("preview".into()), name:Some("orion_fx_preview".into()), response_output:Vec::new() });
        let body = Gemini.body(&request);
        assert!(!body["contents"][0]["parts"][0]["functionResponse"]["response"]["result"].as_str().unwrap().contains(png));
        assert_eq!(body["contents"][0]["parts"][1]["inlineData"]["mimeType"], "image/png");
        assert_eq!(body["contents"][0]["parts"][1]["inlineData"]["data"], png);
    }

    fn req(system: &str, msgs: Vec<(&str, &str)>) -> ChatRequest {
        ChatRequest {
            model: "gemini-2.0-flash".into(),
            system: system.into(),
            messages: msgs
                .into_iter()
                .map(|(r, c)| Msg {
                    role: r.into(),
                    content: c.into(),
                    tool_calls: None,
                    tool_call_id: None,
                    name: None,
                    response_output: Vec::new(),
                })
                .collect(),
            tools: vec![],
        }
    }

    #[test]
    fn endpoint_defaults_and_targets_sse() {
        assert_eq!(
            Gemini.endpoint("", "gemini-2.0-flash"),
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:streamGenerateContent?alt=sse"
        );
    }

    #[test]
    fn headers_use_goog_key_and_omit_when_blank() {
        assert!(Gemini.headers("").iter().all(|(k, _)| k != "x-goog-api-key"));
        assert!(Gemini
            .headers("AIza123")
            .iter()
            .any(|(k, v)| k == "x-goog-api-key" && v == "AIza123"));
    }

    #[test]
    fn body_maps_assistant_to_model_and_sets_system_instruction() {
        let b = Gemini.body(&req("persona", vec![("user", "hi"), ("assistant", "yo")]));
        assert_eq!(b["system_instruction"]["parts"][0]["text"], "persona");
        assert_eq!(b["contents"][0]["role"], "user");
        assert_eq!(b["contents"][0]["parts"][0]["text"], "hi");
        assert_eq!(b["contents"][1]["role"], "model");
    }

    #[test]
    fn parses_text_delta() {
        let line = r#"data: {"candidates":[{"content":{"parts":[{"text":"Hello"}],"role":"model"}}]}"#;
        assert_eq!(Gemini.parse_sse_line(line), vec![StreamItem::TextDelta("Hello".into())]);
    }

    #[test]
    fn parses_text_and_usage_on_same_line() {
        let line = r#"data: {"candidates":[{"content":{"parts":[{"text":"!"}]}}],"usageMetadata":{"promptTokenCount":7,"candidatesTokenCount":3,"cachedContentTokenCount":5,"thoughtsTokenCount":2,"totalTokenCount":12}}"#;
        assert_eq!(
            Gemini.parse_sse_line(line),
            vec![
                StreamItem::TextDelta("!".into()),
                StreamItem::Usage(super::TokenUsage {
                    input_tokens: 7, output_tokens: 3, total_tokens: 12,
                    cached_input_tokens: Some(5), cache_write_tokens: None,
                })
            ]
        );
    }

    #[test]
    fn ignores_noise() {
        assert!(Gemini.parse_sse_line("").is_empty());
        assert!(Gemini.parse_sse_line("data:").is_empty());
        assert!(Gemini.parse_sse_line("data: {bad").is_empty());
    }

    #[test]
    fn parses_function_call_with_thought_signature() {
        let line = r#"data: {"candidates":[{"content":{"parts":[{"thought":true,"text":"private"},{"thoughtSignature":"opaque","functionCall":{"name":"orion_read_file","id":"google-1","args":{"path":"/x"}}}]}}]}"#;
        let items = Gemini.parse_sse_line(line);
        assert_eq!(items.len(), 1);
        match &items[0] {
            StreamItem::GeminiCall { name, args, metadata } => {
                assert_eq!(name, "orion_read_file");
                assert_eq!(metadata.id.as_deref(), Some("google-1"));
                assert_eq!(metadata.thought_signature.as_deref(), Some("opaque"));
                let v: serde_json::Value = serde_json::from_str(args).unwrap();
                assert_eq!(v["path"], "/x");
            }
            other => panic!("expected GeminiCall, got {:?}", other),
        }
    }

    #[test]
    fn body_includes_function_declarations() {
        let mut r = req("", vec![("user", "hi")]);
        r.tools = vec![crate::runtime::tools::ToolDef {
            name: "orion_read_file".into(),
            description: "d".into(),
            parameters: serde_json::json!({"type":"object","properties":{"path":{"type":"string"}}}),
        }];
        let b = Gemini.body(&r);
        assert_eq!(b["tools"][0]["functionDeclarations"][0]["name"], "orion_read_file");
    }

    #[test]
    fn body_maps_tool_calls_and_results() {
        let mut r = req("", vec![]);
        r.messages = vec![
            Msg {
                role: "assistant".into(),
                content: "".into(),
                tool_calls: Some(vec![crate::runtime::provider::ToolCall {
                    id: "call_0".into(), name: "orion_read_file".into(), arguments: "{\"path\":\"/x\"}".into(),
                    gemini: Some(GeminiCall { id: Some("google-1".into()), thought_signature: Some("opaque".into()) }),
                }]),
                tool_call_id: None, name: None, response_output: Vec::new(),
            },
            Msg { role: "tool".into(), content: "body".into(), tool_calls: None, tool_call_id: Some("call_0".into()), name: Some("orion_read_file".into()), response_output: Vec::new() },
        ];
        let b = Gemini.body(&r);
        assert_eq!(b["contents"][0]["role"], "model");
        assert_eq!(b["contents"][0]["parts"][0]["functionCall"]["name"], "orion_read_file");
        assert_eq!(b["contents"][0]["parts"][0]["functionCall"]["args"]["path"], "/x");
        assert_eq!(b["contents"][0]["parts"][0]["thoughtSignature"], "opaque");
        assert_eq!(b["contents"][1]["role"], "user");
        assert_eq!(b["contents"][1]["parts"][0]["functionResponse"]["name"], "orion_read_file");
        assert_eq!(b["contents"][1]["parts"][0]["functionResponse"]["response"]["result"], "body");
        assert_eq!(b["contents"][1]["parts"][0]["functionResponse"]["id"], "google-1");
    }
}
