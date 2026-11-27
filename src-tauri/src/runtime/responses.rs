use serde_json::{json, Value};

use super::openai::OpenAi;
use super::provider::{ChatRequest, Provider, StreamItem, TokenUsage};

pub(super) struct Responses;

impl Provider for Responses {
    fn endpoint(&self, base_url: &str, _model: &str) -> String {
        format!("{}/responses", base_url.trim_end_matches('/'))
    }

    fn headers(&self, api_key: &str) -> Vec<(String, String)> {
        OpenAi.headers(api_key)
    }

    fn body(&self, req: &ChatRequest) -> Value {
        let mut input = Vec::new();
        let mut preview_images = Vec::new();
        for (index, message) in req.messages.iter().enumerate() {
            if message.role == "assistant" && !message.response_output.is_empty() {
                input.extend(message.response_output.iter().filter(|item|
                    matches!(item["type"].as_str(), Some("message" | "reasoning" | "function_call"))
                ).cloned());
                continue;
            }
            if message.role == "tool" {
                let output = crate::fx_tool_output::decode(message.name.as_deref().unwrap_or_default(), &message.content);
                input.push(json!({
                    "type": "function_call_output",
                    "call_id": message.tool_call_id,
                    "output": output.text,
                }));
                if let Some(image) = output.image {
                    preview_images.push(json!({"type":"input_text","text":format!("Rendered FX preview from tool call {}. Inspect it before committing.",message.tool_call_id.as_deref().unwrap_or_default())}));
                    preview_images.push(json!({"type":"input_image","image_url":format!("data:image/png;base64,{image}"),"detail":"auto"}));
                }
                if !preview_images.is_empty() && req.messages.get(index + 1).is_none_or(|next| next.role != "tool") {
                    input.push(json!({"role":"user","content":std::mem::take(&mut preview_images)}));
                }
                continue;
            }
            if !message.content.is_empty() {
                input.push(json!({"role":message.role,"content":message.content}));
            }
            if let Some(calls) = &message.tool_calls {
                input.extend(calls.iter().map(|call| json!({
                    "type":"function_call","call_id":call.id,"name":call.name,"arguments":call.arguments
                })));
            }
        }

        let mut body = json!({
            "model": req.model,
            "stream": true,
            "store": false,
            "include": ["reasoning.encrypted_content"],
            "reasoning": { "effort": "medium" },
            "input": input,
        });
        if !req.system.trim().is_empty() { body["instructions"] = json!(req.system); }
        if !req.tools.is_empty() {
            body["tools"] = json!(req.tools.iter().map(|tool| json!({
                "type":"function","name":tool.name,"description":tool.description,
                "parameters":tool.parameters,"strict":false
            })).collect::<Vec<_>>());
        }
        body
    }

    fn parse_sse_line(&self, line: &str) -> Vec<StreamItem> {
        let Some(data) = line.trim().strip_prefix("data:") else { return Vec::new(); };
        let Ok(event) = serde_json::from_str::<Value>(data.trim()) else { return Vec::new(); };
        match event["type"].as_str() {
            Some("response.output_text.delta" | "response.refusal.delta") => event["delta"]
                .as_str().map(|text| StreamItem::TextDelta(text.into())).into_iter().collect(),
            Some("response.incomplete" | "response.failed" | "error") => vec![StreamItem::Incomplete(
                event.pointer("/response/incomplete_details/reason")
                    .or_else(|| event.pointer("/response/error/code"))
                    .or_else(|| event.get("code")).and_then(Value::as_str)
                    .unwrap_or("API error").to_string()
            )],
            Some("response.completed") => {
                let response = &event["response"];
                let Some(output) = response["output"].as_array() else {
                    return vec![StreamItem::Incomplete("missing OpenAI output".into())];
                };
                let mut items = Vec::new();
                for (index, item) in output.iter().enumerate() {
                    if item["type"] != "function_call" { continue; }
                    let (Some(id), Some(name), Some(args)) = (
                        item["call_id"].as_str(), item["name"].as_str(), item["arguments"].as_str(),
                    ) else { return vec![StreamItem::Incomplete("invalid OpenAI tool call".into())]; };
                    items.push(StreamItem::ToolCallDelta { index: index as i64, id: Some(id.into()), name: Some(name.into()), args: args.into() });
                }
                items.push(StreamItem::ResponseOutput(output.clone()));
                let usage = &response["usage"];
                if let (Some(input), Some(output)) = (usage["input_tokens"].as_u64(), usage["output_tokens"].as_u64()) {
                    items.push(StreamItem::Usage(TokenUsage {
                        input_tokens: input, output_tokens: output,
                        total_tokens: usage["total_tokens"].as_u64().unwrap_or_else(|| input.saturating_add(output)),
                        cached_input_tokens: usage["input_tokens_details"]["cached_tokens"].as_u64(),
                        cache_write_tokens: usage["input_tokens_details"]["cache_write_tokens"].as_u64(),
                    }));
                }
                items.push(StreamItem::Done);
                items
            }
            _ => Vec::new(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use super::super::provider::Msg;

    #[test]
    fn replays_reasoning_and_tool_result_without_storing_provider_state() {
        let output = json!([
            {"type":"reasoning","id":"rs_1","summary":[],"encrypted_content":"encrypted"},
            {"type":"function_call","id":"fc_1","call_id":"call_1","name":"read","arguments":"{}"}
        ]);
        let items = Responses.parse_sse_line(&format!("data: {}", json!({
            "type":"response.completed",
            "response":{"output":output,"usage":{"input_tokens":10,"output_tokens":3}}
        })));
        assert!(matches!(&items[0], StreamItem::ToolCallDelta { id: Some(id), .. } if id == "call_1"));
        assert_eq!(items[3], StreamItem::Done);
        let StreamItem::ResponseOutput(output) = &items[1] else { panic!("missing output"); };
        let history: Vec<Msg> = serde_json::from_value(json!([
            {"role":"user","content":"Inspect the project"},
            {"role":"assistant","content":"","response_output":output},
            {"role":"tool","content":"Project found","tool_call_id":"call_1"}
        ])).unwrap();
        let body = Responses.body(&ChatRequest { model:"gpt-6.2-sol".into(), system:"".into(), messages:history, tools:vec![] });
        assert_eq!(body["store"], false);
        assert_eq!(body["include"][0], "reasoning.encrypted_content");
        assert_eq!(body["input"][1]["encrypted_content"], "encrypted");
        assert_eq!(body["input"][2]["call_id"], "call_1");
        assert_eq!(body["input"][3]["call_id"], "call_1");
    }
}
