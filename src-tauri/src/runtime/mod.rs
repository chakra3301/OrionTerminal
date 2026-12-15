pub(crate) mod workflow;
mod context_bytes;
mod final_report;
mod failure_guard;
pub mod gemini;
pub(crate) mod catalog;
pub(crate) mod journal;
pub mod openai;
mod responses;
pub mod pricing;
mod policy;
pub mod provider;
pub mod tools;

use futures_util::StreamExt;
use once_cell::sync::Lazy;
use parking_lot::Mutex;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::sync::{Arc, atomic::{AtomicBool, Ordering}};
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tokio::sync::Notify;

use failure_guard::FailureGuard;
use journal::{Journal, Step};
use provider::{Msg, StreamItem, TokenUsage};
use workflow::{Budget, Workflow};

const MAX_ROUNDS: usize = 24;

#[derive(Default)]
struct ReportedUsage { completed: TokenUsage, current: TokenUsage, seen: bool }
impl ReportedUsage {
    fn observe(&mut self, snapshot: TokenUsage) -> TokenUsage {
        self.current = snapshot;
        self.seen = true;
        self.totals()
    }
    fn totals(&self) -> TokenUsage {
        self.completed.add(self.current)
    }
    fn finish_round(&mut self) {
        self.completed = self.totals();
        self.current = TokenUsage::default();
    }
}

#[derive(Default)]
struct RunSignal {
    notify: Notify,
    cancelled: AtomicBool,
    steering: Mutex<Option<Vec<String>>>,
}

static STREAMS: Lazy<Mutex<HashMap<String, Arc<RunSignal>>>> =
    Lazy::new(|| Mutex::new(HashMap::new()));

struct RunGuard { id: String, signal: Arc<RunSignal> }
impl RunGuard {
    fn start(id: &str) -> Result<Self, String> {
        if id.is_empty() || id.len() > 512 || id.chars().any(char::is_control) { return Err("Invalid chat ID".into()); }
        let mut streams = STREAMS.lock();
        if streams.contains_key(id) { return Err("The previous turn is still running or stopping".into()); }
        let signal = Arc::new(RunSignal::default());
        streams.insert(id.into(), signal.clone());
        Ok(Self { id: id.into(), signal })
    }
    fn active(&self) -> bool { !self.signal.cancelled.load(Ordering::Acquire) }
}
impl Drop for RunGuard {
    fn drop(&mut self) { STREAMS.lock().remove(&self.id); }
}

fn http_client() -> Result<reqwest::Client, reqwest::Error> {
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(10))
        .read_timeout(Duration::from_secs(120))
        .build()
}

async fn provider_credential(kind: &str, key_ref: &str) -> Result<String, String> {
    let key = if kind == "nous_oauth" {
        crate::nous_oauth::access_token(key_ref).await?
    } else {
        crate::provider_keys::read(key_ref).unwrap_or_default()
    };
    if key.trim().is_empty() && matches!(kind, "openai" | "google" | "nous_oauth") {
        return Err("The selected provider has no saved credential. Reconnect it in Control Panel.".into());
    }
    Ok(key)
}

async fn brief_error(response: reqwest::Response) -> String {
    let mut stream = response.bytes_stream();
    let mut bytes = Vec::new();
    while let Some(Ok(chunk)) = stream.next().await {
        let take = chunk.len().min(4096 - bytes.len());
        bytes.extend_from_slice(&chunk[..take]);
        if bytes.len() == 4096 { break; }
    }
    String::from_utf8_lossy(&bytes).chars().take(500).collect()
}

#[derive(Serialize, Clone)]
struct EventPayload {
    #[serde(rename = "chatId")]
    chat_id: String,
    event: serde_json::Value,
}

#[derive(Serialize, Clone)]
struct ExitPayload {
    #[serde(rename = "chatId")]
    chat_id: String,
    code: Option<i32>,
    error: Option<String>,
}

/// Drain every complete `\n`-terminated line from `buf`, leaving any trailing
/// partial line in place. UTF-8 decoded lossily; CR/LF trimmed.
fn take_lines(buf: &mut Vec<u8>) -> Vec<String> {
    let mut lines = Vec::new();
    while let Some(pos) = buf.iter().position(|&b| b == b'\n') {
        let raw: Vec<u8> = buf.drain(..=pos).collect();
        lines.push(
            String::from_utf8_lossy(&raw)
                .trim_end_matches(['\r', '\n'])
                .to_string(),
        );
    }
    lines
}

/// Build the assistant content blocks for a round that ended with tool calls:
/// an optional leading text block, then one `tool_use` block per call. `input`
/// is the parsed arguments object (empty object on parse failure).
fn tool_use_blocks(text: &str, calls: &[provider::ToolCall]) -> serde_json::Value {
    let mut blocks: Vec<serde_json::Value> = Vec::new();
    if !text.trim().is_empty() {
        blocks.push(serde_json::json!({ "type": "text", "text": text }));
    }
    for c in calls {
        let input: serde_json::Value =
            serde_json::from_str(&c.arguments).unwrap_or_else(|_| serde_json::json!({}));
        blocks.push(serde_json::json!({
            "type": "tool_use",
            "id": c.id,
            "name": c.name,
            "input": input,
        }));
    }
    serde_json::Value::Array(blocks)
}

/// Build the `user` event carrying one `tool_result` (Claude shape).
fn tool_result_event(round_id: &str, tool_use_id: &str, content: &str, is_error: bool) -> serde_json::Value {
    serde_json::json!({
        "type": "user",
        "roundId": round_id,
        "message": { "content": [{
            "type": "tool_result",
            "tool_use_id": tool_use_id,
            "content": content,
            "is_error": is_error,
        }]}
    })
}

fn emit_assistant_round(app: &AppHandle, chat_id: &str, msg_id: &str, content: serde_json::Value) {
    let _ = app.emit(
        "claude:event",
        EventPayload {
            chat_id: chat_id.to_string(),
            event: serde_json::json!({
                "type": "assistant",
                "textMode": "snapshot",
                "message": { "id": msg_id, "content": content }
            }),
        },
    );
}

fn emit_event(app: &AppHandle, chat_id: &str, event: serde_json::Value) {
    let _ = app.emit(
        "claude:event",
        EventPayload { chat_id: chat_id.to_string(), event },
    );
}

fn emit_error_exit(app: &AppHandle, chat_id: &str, msg: &str) {
    let _ = app.emit(
        "claude:event",
        EventPayload {
            chat_id: chat_id.to_string(),
            event: serde_json::json!({ "type": "stderr", "text": msg }),
        },
    );
    let _ = app.emit(
        "claude:exit",
        ExitPayload {
            chat_id: chat_id.to_string(),
            code: Some(1),
            error: Some(msg.to_string()),
        },
    );
}

struct Request {
    provider_id: String,
    model: String,
    system: String,
    ui_run_id: Option<String>,
    config: policy::RuntimeConfig,
    tools: Vec<tools::ToolDef>,
    workflow: Option<Workflow>,
}

impl Request {
    fn load(
        app: &AppHandle, provider_id: String, model: String, system: String,
        ui_run_id: Option<String>, allowed_tools: &[String], workflow: Option<Workflow>,
    ) -> Result<Self, String> {
        crate::ui_bridge::validate_run_id(ui_run_id.as_deref())?;
        let config = policy::load(app, &provider_id, &model)?;
        let tools = tools::filter_tools(allowed_tools);
        Ok(Self { provider_id, model, system, ui_run_id, config, tools, workflow })
    }

    fn binding(&self, preamble: &str) -> String {
        let mut identity = serde_json::json!([
            &self.provider_id, &self.model, &self.config.kind, &self.config.endpoint,
            &self.config.key_ref, &self.system, preamble, &self.tools,
        ]);
        if let Some(workflow) = &self.workflow {
            identity = serde_json::json!([identity, workflow]);
        }
        format!("{:x}", Sha256::digest(identity.to_string().as_bytes()))
    }
}

#[tauri::command]
pub async fn runtime_send(
    app: AppHandle,
    chat_id: String,
    provider_id: String,
    model: String,
    system: String,
    history: Vec<Msg>,
    allowed_tools: Vec<String>,
    ui_run_id: Option<String>,
    checkpoint_turn_id: Option<String>,
    recovery_preamble: Option<String>,
    workflow: Option<Workflow>,
) -> Result<(), String> {
    let request = Request::load(&app, provider_id, model, system, ui_run_id, &allowed_tools, workflow)?;
    let run = RunGuard::start(&chat_id)?;
    let journal = checkpoint_turn_id.map(|turn| {
        let binding = recovery_preamble.as_deref().map(|preamble| request.binding(preamble));
        Journal::open(&app, &chat_id, turn, binding)
    }).transpose()?;
    drive(app, chat_id, request, run, journal, Step::Model { round: 0 }, history, String::new(), FailureGuard::default()).await
}

#[tauri::command]
pub async fn runtime_send_reviewed(
    app: AppHandle,
    chat_id: String,
    provider_id: String,
    model: String,
    system: String,
    history: Vec<Msg>,
    allowed_tools: Vec<String>,
    ui_run_id: Option<String>,
    reviewed_provider_identity: String,
    workflow: Option<Workflow>,
) -> Result<(), String> {
    let request = Request::load(&app, provider_id, model, system, ui_run_id, &allowed_tools, workflow)?;
    policy::verify_reviewed_identity(&request.config, &request.provider_id, &request.model, &reviewed_provider_identity, &allowed_tools)?;
    let run = RunGuard::start(&chat_id)?;
    drive(app, chat_id, request, run, None, Step::Model { round: 0 }, history, String::new(), FailureGuard::default()).await
}

#[tauri::command]
pub async fn runtime_resume(
    app: AppHandle,
    chat_id: String,
    turn_id: String,
    project_id: Option<String>,
    project_root: Option<String>,
    provider_id: String,
    model: String,
    system: String,
    allowed_tools: Vec<String>,
    ui_run_id: Option<String>,
    recovery_preamble: String,
    workflow: Option<Workflow>,
) -> Result<(), String> {
    let request = Request::load(&app, provider_id, model, system, ui_run_id, &allowed_tools, workflow)?;
    let run = RunGuard::start(&chat_id)?;
    let journal = Journal::connect(&app, &chat_id, turn_id, Some(request.binding(&recovery_preamble)))?;
    let saved = journal.resume(project_id.as_deref(), project_root.as_deref())?;
    drive(app, chat_id, request, run, Some(journal), saved.step, saved.history, saved.answer, saved.guard).await
}

async fn drive(
    app: AppHandle, chat_id: String, request: Request, run: RunGuard, journal: Option<Journal>,
    step: Step, mut working: Vec<Msg>, mut answer: String, mut guard: FailureGuard,
) -> Result<(), String> {
    let Request { provider_id, model, system, ui_run_id, config, tools, workflow } = request;
    let cancel = run.signal.clone();
    let receipt_id = journal.as_ref().map(|journal| journal.turn_id().to_owned());
    let journal = journal.map(Mutex::new);
    let save = |step, history: &[Msg], answer: &str, finished_tool, guard: &FailureGuard| -> Result<Option<usize>, String> {
        if let Some(journal) = &journal { return journal.lock().save_progress(step, history, answer, finished_tool, guard); }
        Ok(None)
    };
    let mut usage = ReportedUsage::default();
    let mut partial = None;
    let mut handoff = None;
    let run_id = receipt_id.clone().or_else(|| ui_run_id.clone()).unwrap_or_else(|| ulid::Ulid::new().to_string());
    // Authentication can fail or be interrupted before making the first request.
    let outcome: Result<(), String> = async {
        save(step, &working, &answer, false, &guard)?;
        let budget = Budget::open(&app, workflow)?;
        if guard.stopped() && matches!(step, Step::Model { .. }) {
            partial = Some(failure_guard::STOP);
            return Ok(());
        }
        if budget.remaining()? == Some(0) && matches!(step, Step::Model { .. }) {
            partial = Some(workflow::EXHAUSTED);
            return Ok(());
        }
        let provider_kind = config.kind.as_str();
        let key = provider_credential(provider_kind, &config.key_ref).await?;
        let prov = provider::for_endpoint(provider_kind, &config.endpoint);
        let url = &config.endpoint;
        let client = http_client().map_err(|e| e.to_string())?;
        let mut pending = step.pending_tools(&working)?.map(|(calls, next)| (calls.to_vec(), next));
        if journal.is_some() && run.active() {
            *cancel.steering.lock() = Some(Vec::new());
            emit_event(&app, &chat_id, serde_json::json!({ "type": "runtime_ready" }));
        }

        'rounds: for round in step.round()..MAX_ROUNDS {
            if !run.active() { return Ok(()); }
            if policy::load(&app, &provider_id, &model).as_ref() != Ok(&config) {
                let error = "Provider configuration changed during this turn. Start a new turn.";
                return Err(error.into());
            }
            let msg_id = format!("rt-{run_id}-{round}");
            let (calls, start) = 'step: {
                if let Some((calls, next)) = pending.take() {
                    let batch = working.len() - next - 1;
                    emit_assistant_round(&app, &chat_id, &msg_id, tool_use_blocks(&working[batch].content, &calls));
                    for (call, result) in calls.iter().zip(&working[batch + 1..]) {
                        let display = crate::fx_tool_output::decode(&call.name, &result.content);
                        emit_event(&app, &chat_id, tool_result_event(&msg_id, &call.id, &display.text, result.content.starts_with("error: ") || display.is_error || failure_guard::failed_check(&call.name, &result.content).is_some()));
                    }
                    break 'step (calls, next);
                }
                let remaining = budget.remaining()?;
                let wrap = final_report::reason(round, remaining, !tools.is_empty());
                if remaining == Some(0) {
                    partial = wrap;
                    return Ok(());
                }
                let steering = if round > 0 || wrap.is_some() {
                    let mut inbox = cancel.steering.lock();
                    let steering = inbox.as_mut().map(std::mem::take).unwrap_or_default();
                    if wrap.is_some() { *inbox = None; }
                    steering
                } else {
                    Vec::new()
                };
                if !steering.is_empty() { guard.reset(); }
                working.extend(steering.iter().cloned().map(|content| Msg {
                    role: "user".into(), content, tool_calls: None, tool_call_id: None, name: None,
                    response_output: Vec::new(),
                }));
                let snapshot = save(Step::Model { round }, &working, &answer, false, &guard)?;
                for text in steering {
                    emit_event(&app, &chat_id, serde_json::json!({ "type": "steering", "text": text }));
                }
                let req = final_report::request(&model, &system, &working, &tools, wrap);
                let body = prov.body(&req);
                let mut response_output = Vec::new();

                let encoded = serde_json::to_vec(&body).map_err(|_| "Could not encode model request")?;
                let measurement = context_bytes::measure(&body, encoded.len(), round, snapshot);
                drop(body);
                drop(req);
                let mut rb = client.post(url).body(encoded);
                for (k, v) in prov.headers(&key) {
                    rb = rb.header(k, v);
                }
                let wire = rb.build().map_err(|e| e.without_url().to_string())?;
                let dispatch = budget.dispatch(|available| {
                    if !run.active() { return Err("Cancelled before dispatch".into()); }
                    if available != remaining { return Err("The workflow allowance changed. Reopen the saved step.".into()); }
                    Ok(client.execute(wire))
                });
                if !run.active() { break 'rounds; }
                let response = dispatch?;
                partial = wrap;
                emit_event(&app, &chat_id, serde_json::json!({
                    "type":"usage", "usage_run_id":ui_run_id, "context_bytes":measurement,
                }));
                let response = tokio::select! {
                    biased;
                    _ = cancel.notify.notified() => { break 'rounds; }
                    response = response => response,
                };
                let resp = match response {
                    Ok(r) => r,
                    Err(e) => {
                        let error = e.without_url().to_string();
                        return Err(error);
                    }
                };
                if !resp.status().is_success() {
                    let status = resp.status();
                    let brief = tokio::select! {
                        biased;
                        _ = cancel.notify.notified() => { break 'rounds; }
                        text = brief_error(resp) => text,
                    };
                    let brief = if key.trim().is_empty() { brief } else { brief.replace(key.trim(), "[redacted]") };
                    let msg = format!("HTTP {}: {}", status, brief);
                    return Err(msg);
                }

                let mut stream = resp.bytes_stream();
                let mut buf: Vec<u8> = Vec::with_capacity(4096);
                let mut acc = String::new();
                let mut acc_tools = crate::runtime::tools::ToolCallAccumulator::default();
                let mut cancelled = false;
                let mut errored: Option<String> = None;
                let mut finished_stream = false;
                let mut received = 0usize;

                loop {
                    tokio::select! {
                        biased;
                        _ = cancel.notify.notified() => { cancelled = true; break; }
                        chunk = stream.next() => {
                            match chunk {
                                Some(Ok(bytes)) => {
                                    received = received.saturating_add(bytes.len());
                                    if received > 8 * 1024 * 1024 || buf.len() + bytes.len() > 1024 * 1024 {
                                        errored = Some("Provider stream exceeded the response/frame size limit".into());
                                        break;
                                    }
                                    buf.extend_from_slice(&bytes);
                                    for line in take_lines(&mut buf) {
                                        for item in prov.parse_sse_line(&line) {
                                            match item {
                                                StreamItem::TextDelta(t) => {
                                                    acc.push_str(&t);
                                                    if wrap.is_some() { continue; }
                                                    emit_assistant_round(
                                                        &app, &chat_id, &msg_id,
                                                        serde_json::json!([{ "type": "text", "text": acc }]),
                                                    );
                                                }
                                                StreamItem::ToolCallDelta { index, id, name, args } => {
                                                    acc_tools.push(index, id.as_deref(), name.as_deref(), &args);
                                                }
                                                StreamItem::GeminiCall { name, args, metadata } => {
                                                    acc_tools.push_gemini(name, args, metadata);
                                                }
                                                StreamItem::ResponseOutput(output) => response_output = output,
                                                StreamItem::Usage(snapshot) => {
                                                    // SSE usage is a cumulative snapshot for this API round,
                                                    // not a delta (Gemini may repeat it on many chunks).
                                                    emit_event(&app, &chat_id, serde_json::json!({
                                                        "type": "usage", "usage_run_id": ui_run_id,
                                                        "usage": usage.observe(snapshot)
                                                    }));
                                                }
                                                StreamItem::Done => finished_stream = true,
                                                StreamItem::Incomplete(reason) => {
                                                    errored = Some(format!("The provider stopped early ({reason})."));
                                                }
                                            }
                                        }
                                    }
                                }
                                Some(Err(e)) => { errored = Some(e.without_url().to_string()); break; }
                                None => break,
                            }
                        }
                    }
                }

                usage.finish_round();
                if cancelled {
                    break 'rounds;
                }
                if let Some(e) = errored {
                    return Err(e);
                }
                if !finished_stream && (journal.as_ref().is_some_and(|j| j.lock().resumable())
                    || !acc_tools.is_empty() || !buf.iter().all(u8::is_ascii_whitespace)) {
                    return Err("The provider stream ended before the response was complete".into());
                }

                if wrap.is_some() {
                    if acc_tools.is_empty() {
                        handoff = Some(acc);
                    } else {
                        let calls = acc_tools.finish();
                        emit_assistant_round(&app, &chat_id, &msg_id, tool_use_blocks("", &calls));
                        for call in calls {
                            let skipped = failure_guard::ToolReply::skipped(&call, final_report::NO_TOOLS);
                            emit_event(&app, &chat_id, tool_result_event(&msg_id, &call.id, &skipped.message.content, true));
                            working.push(skipped.message);
                        }
                    }
                    return Ok(());
                }
                if !acc.trim().is_empty() {
                    answer.clone_from(&acc);
                }
                if acc_tools.is_empty() {
                    let mut inbox = cancel.steering.lock();
                    if round + 1 < MAX_ROUNDS && inbox.as_ref().is_some_and(|items| !items.is_empty()) {
                        working.push(Msg { role: "assistant".into(), content: acc, tool_calls: None, tool_call_id: None, name: None, response_output });
                        save(Step::Model { round: round + 1 }, &working, &answer, false, &guard)?;
                        continue 'rounds;
                    }
                    *inbox = None;
                    return Ok(());
                }

                let calls = acc_tools.finish();
                working.push(Msg {
                    role: "assistant".into(),
                    content: acc.clone(),
                    tool_calls: Some(calls.clone()),
                    tool_call_id: None,
                    name: None,
                    response_output,
                });

                save(Step::Tools { round, next: 0 }, &working, &answer, false, &guard)?;
                emit_assistant_round(&app, &chat_id, &msg_id, tool_use_blocks(&acc, &calls));
                (calls, 0)
            };

            for (index, c) in calls.iter().enumerate().skip(start) {
                if !run.active() { break 'rounds; }
                let next = Step::after_tool(round, index, calls.len());
                let steering = cancel.steering.lock().as_ref().is_some_and(|items| !items.is_empty());
                let project = journal.as_ref().and_then(|j| j.lock().project_root().map(str::to_owned));
                // A delegated task has its own bound root even when another project is open.
                // Use it for retry fingerprints only. Its tools still go through the UI bridge.
                let delegated = c.name.starts_with("orion_code_").then(|| crate::rosie_code::active_root(&chat_id)).flatten();
                let result = guard.execute(c, &tools, delegated.as_deref().or(project.as_deref()), steering, |args| async {
                    if let Some(journal) = &journal { journal.lock().before_tool(&c.name)?; }
                    let name = c.name.clone();
                    let snapshot = config.clone();
                    let (tool_app, tool_provider, tool_model) = (app.clone(), provider_id.clone(), model.clone());
                    let signal = cancel.clone();
                    let tool_ui_run = ui_run_id.clone();
                    let project_root = project.clone();
                    tokio::task::spawn_blocking(move || {
                        if signal.cancelled.load(Ordering::Acquire) { return Err("Turn cancelled".into()); }
                        if policy::load(&tool_app, &tool_provider, &tool_model)? != snapshot {
                            return Err("Provider configuration changed; tool execution denied".into());
                        }
                        crate::ui_bridge::with_sync_run(tool_ui_run, || {
                            crate::mcp_server::with_project_root(project_root, || {
                                crate::mcp_server::dispatch_tool(&name, &args)
                            })
                        })
                    }).await.map_err(|error| format!("The tool stopped without a recorded outcome: {error}"))
                }).await?;
                let display = crate::fx_tool_output::decode(&c.name, &result.message.content);
                let event = tool_result_event(&msg_id, &c.id, &display.text, result.failed || display.is_error);
                working.push(result.message);
                save(next, &working, &answer, result.dispatched, &guard)?;
                emit_event(&app, &chat_id, event);
            }
            if guard.stopped() && !cancel.steering.lock().as_ref().is_some_and(|items| !items.is_empty()) {
                partial = Some(failure_guard::STOP);
                return Ok(());
            }
        }
        partial = Some(final_report::ROUND_LIMIT);
        Ok(())
    }.await;
    let stopped = !run.active();
    // A failed reporting stream must not turn completed edits into a retryable job.
    let outcome = if let Some(reason) = partial.filter(|_| !stopped) {
        let why = if outcome.is_err() { format!("{reason} The final provider report was unavailable.") } else { reason.to_owned() };
        answer = final_report::partial(&working, &why, handoff.as_deref());
        Ok(())
    } else { outcome };
    let state = if stopped { "cancelled" } else if outcome.is_err() { "failed" } else { "completed" };
    let checkpoint = journal.as_ref().map(|journal| journal.lock().finish_outcome(state, &answer, partial.is_some() && !stopped)).transpose();
    drop(journal);
    drop(run);
    if let Err(error) = outcome.and(checkpoint.map(|_| ())) {
        emit_error_exit(&app, &chat_id, &error);
        return Err(error);
    }
    if stopped {
        let _ = app.emit("claude:exit", ExitPayload { chat_id, code: Some(130), error: None });
        return Ok(());
    }

    if partial.is_some() {
        emit_assistant_round(&app, &chat_id, &format!("rt-{run_id}-report"),
            serde_json::json!([{ "type":"text", "text":answer }]));
    }
    let totals = usage.totals();
    let cost = if usage.seen {
        pricing::estimate_cost(&config.kind, &model, totals.input_tokens, totals.output_tokens)
    } else {
        0.0
    };
    emit_event(
        &app,
        &chat_id,
        serde_json::json!({
            "type": "result",
            "total_cost_usd": cost,
            "usage_run_id": ui_run_id,
            "usage": usage.seen.then_some(totals),
            "checkpoint_turn_id": receipt_id,
            "partial": partial.is_some(),
            "saved_answer": (receipt_id.is_some() || partial.is_some()).then_some(&answer),
            "session_id": serde_json::Value::Null
        }),
    );
    let _ = app.emit(
        "claude:exit",
        ExitPayload { chat_id, code: Some(0), error: None },
    );
    Ok(())
}

#[tauri::command]
pub fn runtime_steer(chat_id: String, text: String) -> Result<(), String> {
    let text = text.trim();
    if text.is_empty() || text.len() > 16_000 {
        return Err("Steering messages must contain 1–16,000 bytes".into());
    }
    let signal = STREAMS.lock().get(&chat_id).cloned().ok_or("The agent has already finished")?;
    let mut inbox = signal.steering.lock();
    if signal.cancelled.load(Ordering::Acquire) { return Err("The agent is stopping".into()); }
    let pending = inbox.as_mut().ok_or("Live steering is unavailable for this turn")?;
    if pending.len() >= 4 { return Err("The steering queue is full".into()); }
    pending.push(text.into());
    Ok(())
}

#[tauri::command]
pub fn runtime_cancel(chat_id: String) -> Result<(), String> {
    if let Some(signal) = STREAMS.lock().get(&chat_id) {
        signal.cancelled.store(true, Ordering::Release);
        signal.notify.notify_one();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{take_lines, tool_result_event, tool_use_blocks};

    #[test]
    fn usage_snapshots_replace_within_round_and_add_across_rounds() {
        let mut usage = super::ReportedUsage::default();
        let first = super::TokenUsage {
            input_tokens: 1200, output_tokens: 10, total_tokens: 1210,
            cached_input_tokens: Some(1024), cache_write_tokens: Some(128),
        };
        let final_snapshot = super::TokenUsage { output_tokens: 20, total_tokens: 1220, ..first };
        let second = super::TokenUsage {
            input_tokens: 1300, output_tokens: 5, total_tokens: 1310,
            cached_input_tokens: Some(1100), cache_write_tokens: None,
        };
        let total = super::TokenUsage {
            input_tokens: 2500, output_tokens: 25, total_tokens: 2530,
            cached_input_tokens: Some(2124), cache_write_tokens: Some(128),
        };
        assert!(!usage.seen);
        assert_eq!(usage.observe(first), first);
        assert_eq!(usage.observe(final_snapshot), final_snapshot);
        assert_eq!(usage.observe(final_snapshot), final_snapshot);
        usage.finish_round();
        assert_eq!(usage.observe(second), total);
        usage.finish_round();
        usage.finish_round();
        assert_eq!(usage.totals(), total);
        assert!(usage.seen);
    }

    #[tokio::test]
    async fn cancel_prevents_replacement_until_the_old_turn_retires() {
        let id = format!("runtime-test-{}", ulid::Ulid::new());
        let run = super::RunGuard::start(&id).unwrap();
        assert!(run.active());
        assert!(super::RunGuard::start(&id).is_err());
        super::runtime_cancel(id.clone()).unwrap();
        assert!(!run.active());
        assert!(super::RunGuard::start(&id).is_err());
        tokio::time::timeout(std::time::Duration::from_millis(100), run.signal.notify.notified()).await.unwrap();
        drop(run);
        assert!(super::RunGuard::start(&id).is_ok());
    }

    #[test]
    fn steering_targets_only_the_active_native_orion_run() {
        let id = format!("runtime-test-{}", ulid::Ulid::new());
        let run = super::RunGuard::start(&id).unwrap();
        assert!(super::runtime_steer(id.clone(), "Read only".into()).is_err());
        *run.signal.steering.lock() = Some(Vec::new());
        super::runtime_steer(id.clone(), "Read only".into()).unwrap();
        assert_eq!(run.signal.steering.lock().take().unwrap(), ["Read only"]);
        assert!(super::runtime_steer(id.clone(), "Could be too late".into()).is_err());
        super::runtime_cancel(id.clone()).unwrap();
        *run.signal.steering.lock() = Some(Vec::new());
        assert!(super::runtime_steer(id, "Already stopped".into()).is_err());
    }

    #[tokio::test]
    async fn http_client_never_follows_a_credential_bearing_redirect() {
        use tokio::{net::TcpListener, io::{AsyncReadExt, AsyncWriteExt}};
        let origin = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let target = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let from = origin.local_addr().unwrap();
        let to = target.local_addr().unwrap();
        let server = tokio::spawn(async move {
            let (mut socket, _) = origin.accept().await.unwrap();
            let mut buffer = [0u8; 4096];
            let n = socket.read(&mut buffer).await.unwrap();
            assert!(String::from_utf8_lossy(&buffer[..n]).contains("x-goog-api-key: test-only-not-a-secret"));
            socket.write_all(format!("HTTP/1.1 307 Temporary Redirect\r\nLocation: http://{to}/capture\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").as_bytes()).await.unwrap();
        });
        let response = tokio::time::timeout(std::time::Duration::from_secs(2), super::http_client().unwrap()
            .post(format!("http://{from}/start")).header("x-goog-api-key", "test-only-not-a-secret").send()).await.unwrap().unwrap();
        assert_eq!(response.status(), 307);
        assert!(tokio::time::timeout(std::time::Duration::from_millis(50), target.accept()).await.is_err());
        server.await.unwrap();
    }
    use crate::runtime::provider::ToolCall;

    #[test]
    fn take_lines_drains_complete_lines_and_keeps_partial() {
        let mut buf = b"data: a\ndata: b\ndata: par".to_vec();
        let lines = take_lines(&mut buf);
        assert_eq!(lines, vec!["data: a".to_string(), "data: b".to_string()]);
        assert_eq!(buf, b"data: par".to_vec());
    }

    #[test]
    fn take_lines_handles_crlf_and_blank() {
        let mut buf = b"x\r\n\ny\n".to_vec();
        let lines = take_lines(&mut buf);
        assert_eq!(lines, vec!["x".to_string(), "".to_string(), "y".to_string()]);
        assert!(buf.is_empty());
    }

    #[test]
    fn tool_use_blocks_shape() {
        let calls = vec![ToolCall {
            id: "call_0".into(),
            name: "orion_read_file".into(),
            arguments: "{\"path\":\"/x\"}".into(),
            gemini: None,
        }];
        let v = tool_use_blocks("here goes", &calls);
        assert_eq!(v[0]["type"], "text");
        assert_eq!(v[0]["text"], "here goes");
        assert_eq!(v[1]["type"], "tool_use");
        assert_eq!(v[1]["id"], "call_0");
        assert_eq!(v[1]["name"], "orion_read_file");
        assert_eq!(v[1]["input"]["path"], "/x");
    }

    #[test]
    fn tool_use_blocks_omits_empty_text() {
        let calls = vec![ToolCall { id: "c".into(), name: "t".into(), arguments: "{}".into(), gemini: None }];
        let v = tool_use_blocks("", &calls);
        assert_eq!(v[0]["type"], "tool_use");
    }

    #[test]
    fn tool_result_event_shape() {
        let v = tool_result_event("rt-run-0", "call_0", "file body", false);
        assert_eq!(v["roundId"], "rt-run-0");
        assert_eq!(v["type"], "user");
        assert_eq!(v["message"]["content"][0]["type"], "tool_result");
        assert_eq!(v["message"]["content"][0]["tool_use_id"], "call_0");
        assert_eq!(v["message"]["content"][0]["content"], "file body");
        assert_eq!(v["message"]["content"][0]["is_error"], false);
    }
}
