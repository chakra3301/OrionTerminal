use super::*;
use serde_json::Value;
use std::collections::HashSet;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CliRecoveryRequest {
    pub(crate) scope: String,
    pub(crate) project_id: Option<String>,
    #[serde(default)]
    pub(crate) resume_chat: bool,
}

impl CliRecoveryRequest {
    pub(crate) fn binding(
        &self,
        account: &str,
        project_root: &str,
        model: &str,
        system: &str,
    ) -> Option<String> {
        let root = std::fs::canonicalize(project_root).ok()?;
        let scope = serde_json::json!([account, root, model, system, self.scope]);
        Some(format!("{:x}", Sha256::digest(scope.to_string())))
    }
}

pub(crate) fn fx_cli_binding(binding: &str, chat: &str, version: &str, tools: &[String]) -> String {
    let scope = serde_json::json!([binding, chat, version, tools]);
    format!("{:x}", Sha256::digest(scope.to_string()))
}

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum RecoveryConnector {
    #[default]
    CodexCli,
    Claude,
    GeminiCli,
}

impl RecoveryConnector {
    pub(crate) fn name(self) -> &'static str {
        match self {
            Self::CodexCli => "Codex",
            Self::Claude => "Claude",
            Self::GeminiCli => "Gemini",
        }
    }

    fn tracks_tool(self, name: &str) -> bool {
        // A synchronous tool result is meaningful only for known tools.
        // Shell commands, delegated agents, hooks and arbitrary MCP tools may
        // leave work running after emitting a result.
        let mcp_tool = match self {
            Self::Claude => name.strip_prefix("mcp__orion__"),
            Self::GeminiCli => name.strip_prefix("mcp_orion_"),
            Self::CodexCli => None,
        };
        if matches!(
            mcp_tool,
            Some(
                "orion_read_file" | "orion_search_files" | "orion_apply_edit" | "orion_write_file"
            )
        ) {
            return true;
        }
        match self {
            Self::Claude => matches!(name, "Read" | "Glob" | "Grep"),
            Self::GeminiCli => matches!(
                name,
                "read_file" | "read_many_files" | "list_directory" | "grep_search" | "glob"
            ),
            Self::CodexCli => false,
        }
    }
}

#[derive(Serialize, Deserialize)]
struct Continuation {
    // Checkpoints written before migration 47 came from Codex exclusively.
    #[serde(default)]
    connector: RecoveryConnector,
    session: String,
    group: i32,
    binding: String,
}

pub(crate) const CONTINUE: &str = "Continue the interrupted turn in this saved session. Inspect the current workspace and the recorded tool results before making changes. Preserve work already completed. Do not repeat completed edits or commands. If an earlier action has an uncertain outcome, report it before attempting it again.";

fn valid_session(id: &str) -> bool {
    id.len() == 36
        && id.bytes().enumerate().all(|(at, b)| {
            if matches!(at, 8 | 13 | 18 | 23) {
                b == b'-'
            } else {
                b.is_ascii_hexdigit()
            }
        })
}

impl ConnectorCheckpoint {
    pub(crate) fn can_track_cli_image(&self) -> bool {
        self.journal.origin == "xdesign"
    }

    pub(crate) fn resume_cli(
        app: &AppHandle,
        chat: &str,
        turn: String,
        project: Option<(&str, &str)>,
        binding: &str,
        connector: RecoveryConnector,
    ) -> Result<(Self, String), String> {
        let journal = Journal::connect(app, chat, turn, None)?;
        let session = journal.take_cli_continuation(project, binding, connector)?;
        Ok((
            Self {
                journal,
                answer: String::new(),
                result: None,
            },
            session,
        ))
    }
}

impl Journal {
    pub(super) fn projectless_codex(&self) -> bool {
        matches!(self.origin.as_str(), "archives" | "rosie" | "xdesign" | "fx")
    }

    pub(super) fn saved_cli_continuation(&self) -> Result<Option<String>, String> {
        if self.origin == "fx" && !self.fx_thread_confirms_results()? {
            return Ok(None);
        }
        self.db.query_row(
            &format!("SELECT cli_resume_json FROM {}
             WHERE chat_id = ?1 AND turn_id = ?2 AND state = 'running'
               AND tool_in_flight IS NULL AND cli_resume_json IS NOT NULL", self.table),
            params![self.chat, self.turn],
            |row| row.get(0),
        ).optional().map_err(|e| format!("Could not read the saved CLI session: {e}"))
    }

    fn fx_thread_confirms_results(&self) -> Result<bool, String> {
        // The UI can save a scene edit before the CLI's event stream reaches
        // the journal. Compare both receipts before resuming that session.
        let row: Option<(String, usize)> = self.db.query_row(
            "SELECT thread.value, run.tools_finished FROM app_state thread
             JOIN fx_agent_run_checkpoints run ON run.chat_id = thread.key
             WHERE run.chat_id = ?1 AND run.turn_id = ?2 AND run.cli_resume_json IS NOT NULL",
            params![self.chat, self.turn],
            |row| Ok((row.get(0)?, row.get(1)?)),
        ).optional().map_err(|e| format!("Could not confirm the saved FX scene results: {e}"))?;
        let Some((raw, finished)) = row else { return Ok(false); };
        let Ok(thread) = serde_json::from_str::<Value>(&raw) else { return Ok(false); };
        if thread["runId"].as_str() != Some(self.turn.as_str()) || !thread["toolInFlight"].is_null() {
            return Ok(false);
        }
        let Some(items) = thread["items"].as_array() else { return Ok(false); };
        let Some(prompt) = items.iter().rposition(|item| item["kind"] == "user" && item["id"].as_str() == Some(self.turn.as_str())) else {
            return Ok(false);
        };
        Ok(items[prompt + 1..].iter().filter(|item| item["kind"] == "tool").count() == finished)
    }

    fn take_cli_continuation(
        &self,
        project: Option<(&str, &str)>,
        binding: &str,
        connector: RecoveryConnector,
    ) -> Result<String, String> {
        let name = connector.name();
        let original_target = match project {
            Some((id, root)) => self.project.as_ref().is_some_and(|saved| saved.0 == id && saved.1 == root),
            None => self.projectless_codex() && connector == RecoveryConnector::CodexCli,
        };
        if !original_target {
            return Err(format!("Open the original workspace or conversation before resuming {name}."));
        }
        let saved = self.saved_cli_continuation()?
            .ok_or_else(|| format!("This {name} turn has no safe saved session to resume."))?;
        let saved: Continuation = serde_json::from_str(&saved)
            .map_err(|_| format!("The saved {name} session is invalid."))?;
        if saved.connector != connector
            || saved.binding != binding
            || !valid_session(&saved.session)
        {
            return Err(format!("Restore the original {name} account, model and workspace settings before resuming."));
        }
        #[cfg(unix)]
        if saved.group <= 1 || crate::process_group::is_alive(saved.group) {
            return Err(format!("The original {name} process is still running. Wait for it to finish and try again."));
        }
        self.record_cli(None, Some(&format!("the resumed {name} run")), 0)?;
        Ok(saved.session)
    }

    fn record_cli(
        &self,
        continuation: Option<&Continuation>,
        busy: Option<&str>,
        finished: usize,
    ) -> Result<(), String> {
        let value = continuation
            .map(serde_json::to_string)
            .transpose()
            .map_err(|e| e.to_string())?;
        let changed = self
            .db
            .execute(
                &format!("UPDATE {}
             SET cli_resume_json = ?3, tool_in_flight = ?4, tools_finished = tools_finished + ?5
             WHERE chat_id = ?1 AND turn_id = ?2 AND state = 'running'", self.table),
                params![self.chat, self.turn, value, busy, finished],
            )
            .map_err(|e| format!("Could not save Orion’s CLI checkpoint: {e}"))?;
        if changed != 1 {
            return Err("The Orion conversation changed during the CLI run.".into());
        }
        Ok(())
    }
}

pub(crate) struct CliProgress {
    connector: RecoveryConnector,
    expected_session: Option<String>,
    session: Option<Continuation>,
    binding: String,
    group: i32,
    tools: HashSet<String>,
    fx_tools: HashSet<String>,
    uncertain: bool,
    awaiting_model: bool,
}

impl CliProgress {
    pub(crate) fn new(
        checkpoint: &ConnectorCheckpoint,
        connector: RecoveryConnector,
        binding: String,
        child_id: u32,
        expected_session: Option<String>,
        fx_tools: Option<&[String]>,
    ) -> Option<Self> {
        let focused = checkpoint.journal.projectless_codex() && connector == RecoveryConnector::CodexCli;
        if !cfg!(unix) || (!focused && checkpoint.journal.project.is_none()) {
            return None;
        }
        Some(Self {
            connector,
            expected_session,
            session: None,
            binding,
            group: i32::try_from(child_id).ok()?,
            tools: HashSet::new(),
            fx_tools: fx_tools.into_iter().flatten()
                .filter_map(|tool| tool.strip_prefix("mcp__orion__").map(str::to_owned)).collect(),
            uncertain: false,
            awaiting_model: focused || connector != RecoveryConnector::CodexCli,
        })
    }

    pub(crate) fn observe(
        &mut self,
        checkpoint: &ConnectorCheckpoint,
        event: &Value,
    ) -> Result<(), String> {
        self.observe_event(&checkpoint.journal, event)
    }

    pub(crate) fn confirmed_session(&self) -> Result<(), String> {
        if self.expected_session.is_some() && self.session.is_none() {
            return Err(format!(
                "{} exited without confirming the saved session.",
                self.connector.name()
            ));
        }
        Ok(())
    }

    fn observe_event(&mut self, journal: &Journal, event: &Value) -> Result<(), String> {
        let kind = event["type"].as_str().unwrap_or_default();
        let init = match self.connector {
            RecoveryConnector::CodexCli => kind == "thread.started",
            RecoveryConnector::Claude => kind == "system" && event["subtype"] == "init",
            RecoveryConnector::GeminiCli => kind == "init",
        };
        let finished = if init {
            self.open_session(event)?;
            0
        } else {
            match self.connector {
                RecoveryConnector::CodexCli => {
                    let finished = if journal.projectless_codex() {
                        self.focused_codex_event(&journal.origin, kind, &event["item"])
                    } else {
                        self.codex_event(kind, &event["item"])
                    };
                    let Some(finished) = finished else {
                        return Ok(());
                    };
                    finished
                }
                RecoveryConnector::Claude => {
                    let Some(finished) = self.claude_event(kind, event) else {
                        return Ok(());
                    };
                    finished
                }
                RecoveryConnector::GeminiCli => {
                    let Some(finished) = self.gemini_event(kind, event) else {
                        return Ok(());
                    };
                    finished
                }
            }
        };
        let name = self.connector.name();
        let busy = if self.uncertain || !self.tools.is_empty() {
            Some(format!("a {name} action without a recorded outcome"))
        } else if self.session.is_none() || self.awaiting_model {
            Some(format!("the previous {name} run"))
        } else {
            None
        };
        journal.record_cli(
            self.session.as_ref().filter(|_| busy.is_none()),
            busy.as_deref(),
            finished,
        )
    }

    fn open_session(&mut self, event: &Value) -> Result<(), String> {
        let field = if self.connector == RecoveryConnector::CodexCli {
            "thread_id"
        } else {
            "session_id"
        };
        let session = event[field].as_str().filter(|id| valid_session(id));
        if self
            .expected_session
            .as_deref()
            .is_some_and(|expected| Some(expected) != session)
            || self
                .session
                .as_ref()
                .is_some_and(|current| Some(current.session.as_str()) != session)
        {
            return Err(format!(
                "{} opened a different session than the saved turn.",
                self.connector.name()
            ));
        }
        self.session = session.map(|session| Continuation {
            connector: self.connector,
            session: session.into(),
            group: self.group,
            binding: self.binding.clone(),
        });
        Ok(())
    }

    fn codex_event(&mut self, kind: &str, item: &Value) -> Option<usize> {
        if !matches!(kind, "item.started" | "item.updated" | "item.completed") {
            return None;
        }
        let tool = item["type"].as_str().unwrap_or_default();
        if matches!(
            tool,
            "reasoning" | "agent_message" | "web_search" | "todo_list"
        ) {
            return None;
        }
        let Some(id) = item["id"].as_str() else {
            self.uncertain = true;
            return Some(0);
        };
        if kind == "item.completed" {
            self.tools.remove(id);
            let completed = item["status"] == "completed";
            // Preserve the Codex CLI's existing completion semantics.
            self.uncertain |= !completed
                || !matches!(tool, "file_change" | "command_execution" | "mcp_tool_call");
            Some(usize::from(completed && tool == "file_change"))
        } else {
            self.tools.insert(id.into()).then_some(0)
        }
    }

    fn focused_codex_event(&mut self, origin: &str, kind: &str, item: &Value) -> Option<usize> {
        if kind == "error" || kind == "turn.failed"
            || (kind == "item.completed" && item["type"] == "error")
        {
            // Codex also emits recoverable diagnostics here. Discard the
            // current checkpoint until another model event confirms progress.
            // Track uncertain tool outcomes independently.
            self.awaiting_model = true;
            return Some(0);
        }
        if !matches!(kind, "item.started" | "item.updated" | "item.completed") {
            return None;
        }
        match item["type"].as_str() {
            Some("reasoning" | "agent_message") => {
                if kind == "item.completed" && self.awaiting_model && self.tools.is_empty() {
                    self.awaiting_model = false;
                    return Some(0);
                }
                return None;
            }
            Some("todo_list") => return None,
            _ => {}
        }
        let known_tool = item["type"] == "mcp_tool_call" && item["server"] == "orion"
            && match (origin, item["tool"].as_str()) {
                ("archives" | "rosie", Some("orion_list_recent_notes" | "orion_search_archive" |
                    "orion_read_note" | "orion_search_assets")) => true,
                ("archives", Some("orion_create_note" | "orion_update_note_body")) => true,
                ("xdesign", Some("orion_xdesign_get_canvas" | "orion_xdesign_get_selection")) => true,
                ("fx", Some(tool)) => self.fx_tools.contains(tool),
                _ => false,
            };
        self.uncertain |= !known_tool;
        self.awaiting_model = true;
        let Some(id) = item["id"].as_str() else {
            self.uncertain = true;
            return Some(0);
        };
        if kind == "item.completed" {
            let success = known_tool && item["status"] == "completed" && item["result"].is_object()
                && item["error"].is_null() && item.pointer("/result/isError") != Some(&Value::Bool(true))
                && item.pointer("/result/is_error") != Some(&Value::Bool(true))
                && (origin != "fx" || fx_tool_result_saved(&item["result"]));
            return Some(self.finish_tool(&item["id"], success));
        }
        self.tools.insert(id.into()).then_some(0)
    }

    fn claude_event(&mut self, kind: &str, event: &Value) -> Option<usize> {
        if !matches!(kind, "assistant" | "user") {
            return None;
        }
        let blocks = event.pointer("/message/content")?.as_array()?;
        let mut finished = 0;
        let mut changed = false;
        for block in blocks {
            match (kind, block["type"].as_str()) {
                ("assistant", Some("text")) if self.awaiting_model && self.tools.is_empty() => {
                    self.awaiting_model = false;
                    changed = true;
                }
                ("assistant", Some("tool_use")) => {
                    self.start_tool(&block["id"], &block["name"]);
                    changed = true;
                }
                ("user", Some("tool_result")) => {
                    let success = block["is_error"] != true && !block["content"].is_null();
                    finished += self.finish_tool(&block["tool_use_id"], success);
                    changed = true;
                }
                _ => {}
            }
        }
        changed.then_some(finished)
    }

    fn gemini_event(&mut self, kind: &str, event: &Value) -> Option<usize> {
        match kind {
            "message"
                if event["role"] == "assistant" && self.awaiting_model && self.tools.is_empty() =>
            {
                self.awaiting_model = false;
                Some(0)
            }
            "tool_use" => {
                self.start_tool(&event["tool_id"], &event["tool_name"]);
                Some(0)
            }
            "tool_result" => {
                Some(self.finish_tool(&event["tool_id"], event["status"] == "success"))
            }
            _ => None,
        }
    }

    fn start_tool(&mut self, id: &Value, name: &Value) {
        self.awaiting_model = true;
        let allowed = name
            .as_str()
            .is_some_and(|name| self.connector.tracks_tool(name));
        if !id
            .as_str()
            .is_some_and(|id| !id.is_empty() && self.tools.insert(id.into()))
            || !allowed
        {
            self.uncertain = true;
        }
    }

    fn finish_tool(&mut self, id: &Value, success: bool) -> usize {
        // Wait for the next assistant message to show the connector has
        // returned to the model with these results in its conversation.
        let finished = id.as_str().is_some_and(|id| self.tools.remove(id)) && success;
        self.uncertain |= !finished;
        usize::from(finished && !self.uncertain)
    }
}

fn fx_tool_result_saved(result: &Value) -> bool {
    result["content"].as_array().is_some_and(|content| content.iter().any(|part| {
        part["type"] == "text" && part["text"].as_str()
            .and_then(|text| serde_json::from_str::<Value>(text).ok())
            .is_some_and(|reply| reply["ok"] == true)
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const SESSION: &str = "07956421-2a0e-7cf2-b217-1cb71836b32f";

    fn fixture() -> Journal {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch(
            "CREATE TABLE projects (id TEXT PRIMARY KEY, root_path TEXT);
             CREATE TABLE chats (id TEXT PRIMARY KEY, origin TEXT, project_id TEXT);
             INSERT INTO projects VALUES ('project', '/workspace');
             INSERT INTO chats VALUES ('chat', 'orion', 'project');",
        )
        .unwrap();
        db.execute_batch(include_str!(
            "../../../migrations/0040_agent_run_checkpoints.sql"
        ))
        .unwrap();
        db.execute_batch(include_str!("../../../migrations/0046_codex_recovery.sql"))
            .unwrap();
        db.execute_batch(
            r#"INSERT INTO orion_agent_run_checkpoints (chat_id, turn_id, state, codex_resume_json)
             VALUES ('chat', 'turn', 'running',
                     '{"session":"07956421-2a0e-7cf2-b217-1cb71836b32f","group":2147483647,"binding":"original"}');"#,
        ).unwrap();
        db.execute_batch(include_str!("../../../migrations/0047_cli_recovery.sql"))
            .unwrap();
        Journal::new(db, None, "chat", "turn".into(), None).unwrap()
    }

    fn progress(connector: RecoveryConnector) -> CliProgress {
        CliProgress {
            connector,
            expected_session: Some(SESSION.into()),
            session: None,
            binding: "original".into(),
            group: i32::MAX,
            tools: HashSet::new(),
            fx_tools: HashSet::new(),
            uncertain: false,
            awaiting_model: true,
        }
    }

    fn checkpoint(journal: &Journal) -> (Option<String>, usize) {
        journal.db.query_row(
            "SELECT cli_resume_json, tools_finished FROM orion_agent_run_checkpoints WHERE chat_id = 'chat'",
            [], |row| Ok((row.get(0)?, row.get(1)?)),
        ).unwrap()
    }

    #[cfg(unix)]
    #[test]
    fn migrated_codex_checkpoint_still_matches_only_original_connector_and_account() {
        let journal = fixture();
        let resume = |binding, connector| {
            journal.take_cli_continuation(Some(("project", "/workspace")), binding, connector)
        };
        assert!(resume("changed account", RecoveryConnector::CodexCli).is_err());
        assert!(resume("original", RecoveryConnector::Claude).is_err());
        assert_eq!(
            resume("original", RecoveryConnector::CodexCli).unwrap(),
            SESSION
        );
        assert!(resume("original", RecoveryConnector::CodexCli).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn archives_codex_requires_a_saved_turn_and_confirmed_note_result() {
        let fixture = fixture();
        fixture.db.execute("UPDATE chats SET origin = 'archives', project_id = NULL WHERE id = 'chat'", []).unwrap();
        let journal = Journal::new(fixture.db, None, "chat", "turn".into(), None).unwrap();
        let mut run = progress(RecoveryConnector::CodexCli);
        run.observe_event(&journal, &json!({"type":"thread.started","thread_id":SESSION})).unwrap();
        assert_eq!(checkpoint(&journal), (None, 0));
        run.observe_event(&journal, &json!({"type":"item.completed","item":{"type":"reasoning"}})).unwrap();
        assert!(journal.saved_cli_continuation().unwrap().is_some());
        run.observe_event(&journal, &json!({"type":"item.completed","item":{"type":"error","message":"Codex diagnostic"}})).unwrap();
        assert_eq!(checkpoint(&journal), (None, 0));
        let item = json!({"id":"note","type":"mcp_tool_call","server":"orion","tool":"orion_create_note"});
        run.observe_event(&journal, &json!({"type":"item.started","item":item})).unwrap();
        let mut result = item;
        result["status"] = json!("completed");
        result["result"] = json!({"content":[{"type":"text","text":"Note saved"}]});
        run.observe_event(&journal, &json!({"type":"item.completed","item":result})).unwrap();
        assert_eq!(checkpoint(&journal), (None, 1));
        run.observe_event(&journal, &json!({"type":"item.completed","item":{"type":"reasoning"}})).unwrap();
        assert!(journal.take_cli_continuation(None, "changed settings", RecoveryConnector::CodexCli).is_err());
        assert!(journal.take_cli_continuation(None, "original", RecoveryConnector::Claude).is_err());
        assert_eq!(journal.take_cli_continuation(None, "original", RecoveryConnector::CodexCli).unwrap(), SESSION);
        assert!(journal.take_cli_continuation(None, "original", RecoveryConnector::CodexCli).is_err());
    }

    #[test]
    fn archives_codex_holds_external_or_failed_tools_for_review() {
        for (server, failed) in [("other", false), ("orion", true)] {
            let mut run = progress(RecoveryConnector::CodexCli);
            let mut item = json!({"id":"note","type":"mcp_tool_call","server":server,"tool":"orion_create_note"});
            run.focused_codex_event("archives", "item.started", &item);
            item["status"] = json!("completed");
            item["result"] = json!({"isError":failed,"content":[]});
            assert_eq!(run.focused_codex_event("archives", "item.completed", &item), Some(0));
            assert!(run.uncertain);
        }
    }

    #[cfg(unix)]
    #[test]
    fn fx_codex_resumes_only_after_a_saved_scene_result_in_the_original_scope() {
        let original_tools = ["mcp__orion__orion_fx_get_scene".to_string()];
        let extended_tools = [original_tools[0].clone(), "mcp__orion__orion_fx_add_layer".into()];
        let scene = "xdesign.fxThread.project.board.original";
        let binding = fx_cli_binding("account and model", scene, "reviewed", &original_tools);
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch("CREATE TABLE app_state (key TEXT PRIMARY KEY, value TEXT NOT NULL)").unwrap();
        db.execute("INSERT INTO app_state (key, value) VALUES (?1, '{}')", [scene]).unwrap();
        db.execute_batch(include_str!("../../../migrations/0044_fx_agent_resume.sql")).unwrap();
        db.execute_batch(include_str!("../../../migrations/0051_fx_cli_recovery.sql")).unwrap();
        let journal = Journal::new(db, None, scene, "turn".into(), None).unwrap();
        journal.start().unwrap();

        let mut run = progress(RecoveryConnector::CodexCli);
        run.binding = binding.clone();
        run.fx_tools.insert("orion_fx_get_scene".into());
        let item = json!({"id":"fx","type":"mcp_tool_call","server":"orion","tool":"orion_fx_get_scene"});
        let mut result = item.clone();
        result["status"] = json!("completed");
        result["result"] = json!({"content":[{"type":"text","text":r#"{"ok":true}"#}]});
        let ack = json!({"type":"item.completed","item":{"type":"agent_message"}});
        for event in [
            json!({"type":"thread.started","thread_id":SESSION}),
            json!({"type":"item.started","item":item}),
            json!({"type":"item.completed","item":result}),
        ] {
            run.observe_event(&journal, &event).unwrap();
            assert!(journal.saved_cli_continuation().unwrap().is_none());
        }
        run.observe_event(&journal, &ack).unwrap();
        assert!(journal.saved_cli_continuation().unwrap().is_none());
        let write_receipts = |tools: usize| {
            let mut items = vec![json!({"kind":"user","id":"turn"})];
            items.extend(std::iter::repeat_n(json!({"kind":"tool","ok":true}), tools));
            journal.db.execute("UPDATE app_state SET value = ?1 WHERE key = ?2",
                params![json!({"runId":"turn","items":items}).to_string(), scene]).unwrap();
        };
        write_receipts(2);
        assert!(journal.saved_cli_continuation().unwrap().is_none());
        write_receipts(1);

        let resume = |scope: &str| journal.take_cli_continuation(None, scope, RecoveryConnector::CodexCli);
        for changed in [
            fx_cli_binding("account and model", scene, "reviewed", &extended_tools),
            fx_cli_binding("account and model", "xdesign.fxThread.project.board.other", "reviewed", &original_tools),
            fx_cli_binding("other account or model", scene, "reviewed", &original_tools),
        ] {
            assert!(resume(&changed).is_err());
        }
        assert_eq!(resume(&binding).unwrap(), SESSION);
        assert!(resume(&binding).is_err());
    }

    #[test]
    fn fx_codex_holds_unconfirmed_app_results_for_review() {
        let mut run = progress(RecoveryConnector::CodexCli);
        run.fx_tools.insert("orion_fx_get_scene".into());
        let mut item = json!({"id":"fx","type":"mcp_tool_call","server":"orion","tool":"orion_fx_get_scene"});
        run.focused_codex_event("fx", "item.started", &item);
        item["status"] = json!("completed");
        item["result"] = json!({"content":[{"type":"text","text":r#"{"ok":false}"#}]});
        assert_eq!(run.focused_codex_event("fx", "item.completed", &item), Some(0));
        assert!(run.uncertain);
    }

    #[test]
    fn claude_waits_for_all_results_and_the_next_model_response() {
        let journal = fixture();
        let mut run = progress(RecoveryConnector::Claude);
        run.observe_event(
            &journal,
            &json!({"type":"system","subtype":"init","session_id":SESSION}),
        )
        .unwrap();
        run.observe_event(
            &journal,
            &json!({"type":"assistant","message":{"content":[
                {"type":"tool_use","id":"one","name":"Read"},
                {"type":"tool_use","id":"two","name":"mcp__orion__orion_write_file"}
            ]}}),
        )
        .unwrap();
        let result = |id| json!({"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":id,"content":"ok"}]}});
        let ack =
            json!({"type":"assistant","message":{"content":[{"type":"text","text":"Done."}]}});
        run.observe_event(&journal, &result("one")).unwrap();
        run.observe_event(&journal, &ack).unwrap();
        assert_eq!(checkpoint(&journal), (None, 1));
        run.observe_event(&journal, &result("two")).unwrap();
        assert_eq!(checkpoint(&journal), (None, 2));
        run.observe_event(&journal, &ack).unwrap();
        let (saved, count) = checkpoint(&journal);
        assert_eq!(count, 2);
        let saved: Continuation = serde_json::from_str(&saved.unwrap()).unwrap();
        assert_eq!(saved.connector, RecoveryConnector::Claude);
        assert_eq!(saved.session, SESSION);
    }

    #[test]
    fn gemini_recognizes_orion_tools_by_its_native_qualified_name() {
        assert!(RecoveryConnector::GeminiCli.tracks_tool("mcp_orion_orion_write_file"));
        assert!(!RecoveryConnector::GeminiCli.tracks_tool("mcp_other_orion_write_file"));
        assert!(!RecoveryConnector::Claude.tracks_tool("mcp_orion_orion_write_file"));
    }

    #[test]
    fn gemini_rejects_a_different_session_and_keeps_uncertain_tool_results_in_review() {
        let journal = fixture();
        for (tool, status) in [("run_shell_command", "success"), ("read_file", "error")] {
            let mut run = progress(RecoveryConnector::GeminiCli);
            assert!(run.confirmed_session().is_err());
            assert!(run
                .observe_event(
                    &journal,
                    &json!({"type":"init","session_id":"01956421-2a0e-7cf2-b217-1cb71836b32f"})
                )
                .is_err());
            for event in [
                json!({"type":"init","session_id":SESSION}),
                json!({"type":"tool_use","tool_id":"one","tool_name":tool}),
                json!({"type":"tool_result","tool_id":"one","status":status,"output":"fixture"}),
                json!({"type":"message","role":"assistant","content":"Continuing."}),
            ] {
                run.observe_event(&journal, &event).unwrap();
            }
            assert_eq!(checkpoint(&journal), (None, 0));
            assert!(run.confirmed_session().is_ok());
        }
    }
}
