use super::provider::{ChatRequest, Provider, StreamItem, TokenUsage};
use serde_json::{json, Value};

pub struct OpenAi;

impl Provider for OpenAi {
    fn endpoint(&self, base_url: &str, _model: &str) -> String {
        let base = base_url.trim().trim_end_matches('/');
        let base = if base.is_empty() {
            "https://api.openai.com/v1"
        } else {
            base
        };
        format!("{base}/chat/completions")
    }

    fn headers(&self, api_key: &str) -> Vec<(String, String)> {
        let mut h = vec![("content-type".to_string(), "application/json".to_string())];
        // Auth header omitted entirely when no key — local Ollama / LM Studio
        // are keyless.
        if !api_key.trim().is_empty() {
            h.push((
                "authorization".to_string(),
                format!("Bearer {}", api_key.trim()),
            ));
        }
        h
    }

    fn body(&self, req: &ChatRequest) -> Value {
        let mut messages: Vec<Value> = Vec::new();
        if !req.system.trim().is_empty() {
            messages.push(json!({ "role": "system", "content": req.system }));
        }
        let mut preview_images: Vec<Value> = Vec::new();
        for (index, m) in req.messages.iter().enumerate() {
            if m.role == "assistant" {
                if let Some(calls) = &m.tool_calls {
                    let tcs: Vec<Value> = calls
                        .iter()
                        .map(|c| {
                            json!({
                                "id": c.id,
                                "type": "function",
                                "function": { "name": c.name, "arguments": c.arguments },
                            })
                        })
                        .collect();
                    messages.push(json!({
                        "role": "assistant",
                        "content": m.content,
                        "tool_calls": tcs,
                    }));
                    continue;
                }
            }
            if m.role == "tool" {
                let output = crate::fx_tool_output::decode(m.name.as_deref().unwrap_or_default(), &m.content);
                messages.push(json!({
                    "role": "tool",
                    "tool_call_id": m.tool_call_id.clone().unwrap_or_default(),
                    "content": output.text,
                }));
                if let Some(data) = output.image {
                    preview_images.push(json!({"type":"text","text":format!("Rendered FX preview from tool call {}. Inspect this image before committing.",m.tool_call_id.as_deref().unwrap_or_default())}));
                    preview_images.push(json!({"type":"image_url","image_url":{"url":format!("data:image/png;base64,{data}")}}));
                }
                // Every outstanding tool call must have its result before a
                // synthetic user image message can enter the conversation.
                if req.messages.get(index + 1).is_none_or(|next| next.role != "tool") && !preview_images.is_empty() {
                    messages.push(json!({"role":"user","content":std::mem::take(&mut preview_images)}));
                }
                continue;
            }
            messages.push(json!({ "role": m.role, "content": m.content }));
        }
        let mut body = json!({
            "model": req.model,
            "stream": true,
            "stream_options": { "include_usage": true },
            "messages": messages,
        });
        if !req.tools.is_empty() {
            body["tools"] = crate::runtime::tools::openai_tools(&req.tools);
        }
        body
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
        if data == "[DONE]" {
            return vec![StreamItem::Done];
        }
        let Ok(v) = serde_json::from_str::<Value>(data) else {
            return Vec::new();
        };
        let mut out = Vec::new();
        if let Some(text) = v
            .pointer("/choices/0/delta/content")
            .and_then(|x| x.as_str())
        {
            if !text.is_empty() {
                out.push(StreamItem::TextDelta(text.to_string()));
            }
        }
        if let Some(tcs) = v
            .pointer("/choices/0/delta/tool_calls")
            .and_then(|x| x.as_array())
        {
            for tc in tcs {
                let index = tc.get("index").and_then(|x| x.as_i64()).unwrap_or(0);
                let id = tc.get("id").and_then(|x| x.as_str());
                let name = tc.pointer("/function/name").and_then(|x| x.as_str());
                let args = tc
                    .pointer("/function/arguments")
                    .and_then(|x| x.as_str())
                    .unwrap_or("");
                out.push(StreamItem::ToolCallDelta {
                    index,
                    id: id.map(|s| s.to_string()),
                    name: name.map(|s| s.to_string()),
                    args: args.to_string(),
                });
            }
        }
        let usage = &v["usage"];
        if let (Some(input_tokens), Some(output_tokens)) = (
            usage["prompt_tokens"].as_u64(),
            usage["completion_tokens"].as_u64(),
        ) {
            let details = &usage["prompt_tokens_details"];
            out.push(StreamItem::Usage(TokenUsage {
                input_tokens,
                output_tokens,
                total_tokens: usage["total_tokens"].as_u64().unwrap_or_else(|| input_tokens.saturating_add(output_tokens)),
                cached_input_tokens: details["cached_tokens"].as_u64(),
                cache_write_tokens: details["cache_write_tokens"].as_u64(),
            }));
        }
        if let Some(reason) = v.pointer("/choices/0/finish_reason").and_then(Value::as_str) {
            match reason {
                "stop" | "tool_calls" | "function_call" => out.push(StreamItem::Done),
                "length" | "content_filter" => out.push(StreamItem::Incomplete(reason.into())),
                _ => {}
            }
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::{OpenAi, TokenUsage};
    use crate::runtime::provider::{ChatRequest, Msg, Provider, StreamItem};

    #[test]
    fn distinguishes_complete_tool_rounds_from_truncated_output() {
        assert_eq!(OpenAi.parse_sse_line(r#"data: {"choices":[{"finish_reason":"tool_calls"}]}"#), vec![StreamItem::Done]);
        assert_eq!(OpenAi.parse_sse_line(r#"data: {"choices":[{"finish_reason":"length"}]}"#), vec![StreamItem::Incomplete("length".into())]);
    }

    #[test]
    fn fx_preview_images_follow_all_parallel_tool_results() {
        let png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
        let mut request = req("", vec![]);
        for (id, name, content) in [("preview", "orion_fx_preview", serde_json::json!({"ok":true,"previewId":"p1","image":{"mimeType":"image/png","data":png}}).to_string()), ("scene", "orion_fx_get_scene", "{}".into())] {
            request.messages.push(Msg {role:"tool".into(),content,tool_calls:None,tool_call_id:Some(id.into()),name:Some(name.into()),response_output:Vec::new()});
        }
        let body = OpenAi.body(&request);
        assert_eq!(body["messages"][0]["role"], "tool");
        assert!(!body["messages"][0]["content"].as_str().unwrap().contains(png));
        assert_eq!(body["messages"][1]["tool_call_id"], "scene");
        assert_eq!(body["messages"][2]["role"], "user");
        assert_eq!(body["messages"][2]["content"][1]["image_url"]["url"], format!("data:image/png;base64,{png}"));
    }

    fn req(system: &str, msgs: Vec<(&str, &str)>) -> ChatRequest {
        ChatRequest {
            model: "gpt-4o".into(),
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
    fn endpoint_defaults_when_base_blank() {
        assert_eq!(
            OpenAi.endpoint("", "gpt-4o"),
            "https://api.openai.com/v1/chat/completions"
        );
        assert_eq!(
            OpenAi.endpoint("http://localhost:11434/v1/", "x"),
            "http://localhost:11434/v1/chat/completions"
        );
    }

    #[test]
    fn headers_omit_auth_when_key_blank() {
        let h = OpenAi.headers("   ");
        assert!(h.iter().all(|(k, _)| k != "authorization"));
        let h2 = OpenAi.headers("sk-abc");
        assert!(h2
            .iter()
            .any(|(k, v)| k == "authorization" && v == "Bearer sk-abc"));
    }

    #[test]
    fn body_places_system_first_and_streams_with_usage() {
        let b = OpenAi.body(&req("be terse", vec![("user", "hi")]));
        assert_eq!(b["stream"], true);
        assert_eq!(b["stream_options"]["include_usage"], true);
        assert_eq!(b["messages"][0]["role"], "system");
        assert_eq!(b["messages"][0]["content"], "be terse");
        assert_eq!(b["messages"][1]["role"], "user");
        assert_eq!(b["messages"][1]["content"], "hi");
    }

    #[test]
    fn body_omits_system_when_blank() {
        let b = OpenAi.body(&req("", vec![("user", "hi")]));
        assert_eq!(b["messages"][0]["role"], "user");
    }

    #[test]
    fn parses_text_delta() {
        let line = r#"data: {"choices":[{"delta":{"content":"Hel"}}]}"#;
        assert_eq!(OpenAi.parse_sse_line(line), vec![StreamItem::TextDelta("Hel".into())]);
    }

    #[test]
    fn role_only_delta_is_ignored() {
        let line = r#"data: {"choices":[{"delta":{"role":"assistant"}}]}"#;
        assert!(OpenAi.parse_sse_line(line).is_empty());
    }

    #[test]
    fn parses_final_usage_chunk() {
        let line = r#"data: {"choices":[],"usage":{"prompt_tokens":1200,"completion_tokens":12,"total_tokens":1212,"prompt_tokens_details":{"cached_tokens":1024,"cache_write_tokens":128},"completion_tokens_details":{"reasoning_tokens":5}}}"#;
        assert_eq!(
            OpenAi.parse_sse_line(line),
            vec![StreamItem::Usage(TokenUsage {
                input_tokens: 1200, output_tokens: 12, total_tokens: 1212,
                cached_input_tokens: Some(1024), cache_write_tokens: Some(128),
            })]
        );
    }

    #[test]
    fn done_and_noise() {
        assert_eq!(OpenAi.parse_sse_line("data: [DONE]"), vec![StreamItem::Done]);
        assert!(OpenAi.parse_sse_line("").is_empty());
        assert!(OpenAi.parse_sse_line(": keep-alive comment").is_empty());
        assert!(OpenAi.parse_sse_line("data: {not json").is_empty());
    }

    #[test]
    fn parses_tool_call_fragments() {
        let l1 = r#"data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"orion_read_file","arguments":""}}]}}]}"#;
        let l2 = r#"data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"{\"path\":\"/x\"}"}}]}}]}"#;
        assert_eq!(
            OpenAi.parse_sse_line(l1),
            vec![StreamItem::ToolCallDelta {
                index: 0,
                id: Some("call_1".into()),
                name: Some("orion_read_file".into()),
                args: "".into()
            }]
        );
        assert_eq!(
            OpenAi.parse_sse_line(l2),
            vec![StreamItem::ToolCallDelta {
                index: 0,
                id: None,
                name: None,
                args: "{\"path\":\"/x\"}".into()
            }]
        );
    }

    #[test]
    fn body_includes_tools_when_present() {
        let mut r = req("", vec![("user", "hi")]);
        r.tools = vec![crate::runtime::tools::ToolDef {
            name: "orion_read_file".into(),
            description: "d".into(),
            parameters: serde_json::json!({"type":"object","properties":{}}),
        }];
        let b = OpenAi.body(&r);
        assert_eq!(b["tools"][0]["function"]["name"], "orion_read_file");
    }

    #[test]
    fn body_serializes_assistant_tool_calls_and_tool_result() {
        let mut r = req("", vec![]);
        r.messages = vec![
            Msg { role: "user".into(), content: "go".into(), tool_calls: None, tool_call_id: None, name: None, response_output: Vec::new() },
            Msg {
                role: "assistant".into(),
                content: "".into(),
                tool_calls: Some(vec![crate::runtime::provider::ToolCall {
                    id: "call_1".into(), name: "orion_read_file".into(), arguments: "{\"path\":\"/x\"}".into(),
                    gemini: None,
                }]),
                tool_call_id: None,
                name: None,
                response_output: Vec::new(),
            },
            Msg { role: "tool".into(), content: "file body".into(), tool_calls: None, tool_call_id: Some("call_1".into()), name: Some("orion_read_file".into()), response_output: Vec::new() },
        ];
        let b = OpenAi.body(&r);
        let msgs = b["messages"].as_array().unwrap();
        assert_eq!(msgs[1]["tool_calls"][0]["id"], "call_1");
        assert_eq!(msgs[1]["tool_calls"][0]["type"], "function");
        assert_eq!(msgs[1]["tool_calls"][0]["function"]["arguments"], "{\"path\":\"/x\"}");
        assert_eq!(msgs[2]["role"], "tool");
        assert_eq!(msgs[2]["tool_call_id"], "call_1");
        assert_eq!(msgs[2]["content"], "file body");
    }
}
