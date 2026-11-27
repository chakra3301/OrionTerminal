use rusqlite::{params, Connection, OpenFlags, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs::{File, OpenOptions};
use std::path::Path;
use tauri::{AppHandle, Manager};

use super::provider::{Msg, ToolCall};
use super::MAX_ROUNDS;

mod cli;
pub(crate) use cli::{fx_cli_binding, CliProgress, CliRecoveryRequest, RecoveryConnector, CONTINUE};

const SNAPSHOT_BYTES: usize = 4 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub(super) enum Step {
    Model { round: usize },
    Tools { round: usize, next: usize },
}

impl Step {
    pub(super) fn round(self) -> usize {
        match self {
            Self::Model { round } | Self::Tools { round, .. } => round,
        }
    }

    pub(super) fn after_tool(round: usize, index: usize, total: usize) -> Self {
        if index + 1 < total {
            Self::Tools {
                round,
                next: index + 1,
            }
        } else {
            Self::Model { round: round + 1 }
        }
    }

    pub(super) fn pending_tools(
        self,
        history: &[Msg],
    ) -> Result<Option<(&[ToolCall], usize)>, String> {
        let Self::Tools { next, .. } = self else {
            return Ok(None);
        };
        let error = "The saved Orion tool step is incomplete";
        let (assistant, results) = history
            .split_at_checked(history.len().checked_sub(next).ok_or(error)?)
            .ok_or(error)?;
        let calls = assistant
            .last()
            .filter(|msg| msg.role == "assistant")
            .and_then(|msg| msg.tool_calls.as_deref())
            .ok_or(error)?;
        if next >= calls.len()
            || !results.iter().zip(calls).all(|(result, call)| {
                result.role == "tool"
                    && result.tool_call_id.as_deref() == Some(&call.id)
                    && result.name.as_deref() == Some(&call.name)
            })
        {
            return Err(error.into());
        }
        Ok(Some((calls, next)))
    }
}

#[derive(Serialize, Deserialize)]
pub(super) struct Snapshot<H, T> {
    pub(super) binding: T,
    pub(super) step: Step,
    pub(super) history: H,
    pub(super) answer: T,
}

pub(super) type SavedRun = Snapshot<Vec<Msg>, String>;

pub(crate) struct Journal {
    db: Connection,
    _lease: Option<File>,
    chat: String,
    turn: String,
    project: Option<(String, String)>,
    origin: String,
    table: &'static str,
    binding: Option<String>,
}

pub(crate) const XD_IMAGE_ACTION: &str = "the image provider request";
pub(crate) const XD_IMAGE_ANSWER: &str = "Image saved to Archives.";

impl Journal {
    pub(crate) fn xdesign_image(app: &AppHandle, chat: &str, turn: String) -> Result<Self, String> {
        let journal = Self::connect(app, chat, turn, None)?;
        let valid: bool = journal.db.query_row(
            "SELECT EXISTS (SELECT 1 FROM chats WHERE id = ?1 AND origin = 'xdesign')",
            [chat], |row| row.get(0),
        ).map_err(|e| e.to_string())?;
        if !valid {
            return Err("Open the original Design Partner conversation.".into());
        }
        Ok(journal)
    }

    pub(crate) fn begin_xdesign_image(&self) -> Result<(), String> {
        self.start()?;
        self.before_tool(XD_IMAGE_ACTION)
    }

    pub(crate) fn image_is_pending(&self) -> Result<bool, String> {
        self.db.query_row(
            "SELECT EXISTS (SELECT 1 FROM orion_agent_run_checkpoints
             WHERE chat_id = ?1 AND turn_id = ?2 AND state = 'running' AND tool_in_flight = ?3)",
            params![self.chat, self.turn, XD_IMAGE_ACTION], |row| row.get(0),
        ).map_err(|e| e.to_string())
    }

    pub(crate) fn save_xdesign_image(&self, path: &str, mime: &str, name: &str, bytes: u64) -> Result<(), String> {
        let time = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default().as_millis() as i64;
        let transaction = self.db.unchecked_transaction().map_err(|e| e.to_string())?;
        transaction.execute(
            "INSERT INTO assets (id, kind, title, file_path, mime_type, size_bytes, original_name, created_at)
             VALUES (?1, 'image', 'Generated image', ?2, ?3, ?4, ?5, ?6)",
            params![self.turn, path, mime, bytes, name, time],
        ).map_err(|e| e.to_string())?;
        self.finish("completed", XD_IMAGE_ANSWER)?;
        transaction.commit().map_err(|e| e.to_string())
    }
}

fn take_lease(path: &Path) -> Result<File, String> {
    let file = OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(path)
        .map_err(|_| "Cannot open Orion’s agent run lock")?;
    file.try_lock()
        .map_err(|_| "Another run in this conversation is still active")?;
    Ok(file)
}

impl Journal {
    pub(super) fn open(
        app: &AppHandle,
        chat: &str,
        turn: String,
        binding: Option<String>,
    ) -> Result<Self, String> {
        let journal = Self::connect(app, chat, turn, binding)?;
        journal.start()?;
        Ok(journal)
    }

    pub(super) fn connect(
        app: &AppHandle,
        chat: &str,
        turn: String,
        binding: Option<String>,
    ) -> Result<Self, String> {
        turn.parse::<ulid::Ulid>()
            .map_err(|_| "Invalid Orion turn ID")?;
        let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
        let key = format!("{:x}", Sha256::digest(chat.as_bytes()));
        let runs = dir.join("agent-run-locks");
        std::fs::create_dir_all(&runs).map_err(|_| "Cannot create Orion’s agent run locks")?;
        let lease = take_lease(&runs.join(key))?;
        let db =
            Connection::open_with_flags(dir.join("orion.db"), OpenFlags::SQLITE_OPEN_READ_WRITE)
                .map_err(|_| "Cannot open Orion’s agent checkpoint database")?;
        db.busy_timeout(std::time::Duration::from_secs(2))
            .map_err(|e| e.to_string())?;
        Self::new(db, Some(lease), chat, turn, binding)
    }

    fn new(
        db: Connection,
        lease: Option<File>,
        chat: &str,
        turn: String,
        binding: Option<String>,
    ) -> Result<Self, String> {
        let fx = chat.starts_with("xdesign.fxThread.");
        let (origin, id, root): (String, Option<String>, Option<String>) = if fx {
            db.query_row("SELECT 'fx', NULL, NULL FROM app_state WHERE key = ?1", [chat],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
        } else {
            db.query_row(
            "SELECT chats.origin, projects.id, projects.root_path
             FROM chats LEFT JOIN projects ON projects.id = chats.project_id
             WHERE chats.id = ?1 AND chats.origin IN ('orion', 'archives', 'xdesign', 'rosie')",
            [chat], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
        }.map_err(|_| "This conversation is no longer available in Orion")?;
        let project = if origin == "orion" {
            Some(id.zip(root).ok_or("This Orion conversation no longer has a saved project")?)
        } else {
            None
        };
        let binding = binding.map(|identity| {
            let target = match &project {
                Some((id, root)) => serde_json::json!([identity, id, root]),
                None if origin == "rosie" => serde_json::json!([identity, "rosie"]),
                None => serde_json::json!([identity, origin, chat]),
            };
            format!("{:x}", Sha256::digest(target.to_string().as_bytes()))
        });
        Ok(Self {
            db,
            _lease: lease,
            chat: chat.into(),
            turn,
            project,
            origin,
            table: if fx { "fx_agent_run_checkpoints" } else { "orion_agent_run_checkpoints" },
            binding,
        })
    }

    fn start(&self) -> Result<(), String> {
        let owner = if self.table == "fx_agent_run_checkpoints" {
            "SELECT key FROM app_state WHERE key = ?1"
        } else {
            "SELECT id FROM chats WHERE id = ?1 AND origin IN ('orion', 'archives', 'xdesign', 'rosie')"
        };
        let changed = self.db.execute(
            &format!("INSERT INTO {} (chat_id, turn_id, state)
             SELECT ?1, ?2, 'running' WHERE EXISTS ({owner})
             ON CONFLICT(chat_id) DO UPDATE SET turn_id = excluded.turn_id,
                 state = 'running', tool_in_flight = NULL, tools_finished = 0, answer = '', resume_json = NULL, cli_resume_json = NULL
             WHERE turn_id <> excluded.turn_id", self.table),
            params![self.chat, self.turn],
        ).map_err(|e| format!("Could not start Orion’s checkpoint: {e}"))?;
        if changed != 1 {
            return Err("This turn was already submitted or its conversation was removed".into());
        }
        Ok(())
    }

    pub(super) fn resume(&self, project_id: Option<&str>, project_root: Option<&str>) -> Result<SavedRun, String> {
        match (&self.project, project_id, project_root) {
            (Some((id, root)), Some(expected_id), Some(expected_root))
                if id == expected_id && root == expected_root => {}
            (None, None, None) => {}
            _ => return Err("Open the original conversation and workspace before resuming this run".into()),
        }
        let raw: Option<String> = self
            .db
            .query_row(
                &format!("SELECT resume_json FROM {}
             WHERE chat_id = ?1 AND turn_id = ?2 AND state <> 'completed' AND tool_in_flight IS NULL
               AND length(CAST(resume_json AS BLOB)) <= ?3", self.table),
                params![self.chat, self.turn, SNAPSHOT_BYTES],
                |row| row.get(0),
            )
            .optional()
            .map_err(|_| "Could not read Orion’s saved step")?;
        let raw = raw.ok_or(
            "This turn has no safe step to resume. Review the conversation before continuing.",
        )?;
        let saved: SavedRun =
            serde_json::from_str(&raw).map_err(|_| "Orion’s saved step could not be read")?;
        if self.binding.as_deref() != Some(&saved.binding) {
            return Err("Restore the run’s original model, permissions and context, or continue with a new message.".into());
        }
        if saved.step.round() >= MAX_ROUNDS {
            return Err("This turn reached its tool round limit".into());
        }
        saved.step.pending_tools(&saved.history)?;
        self.db.execute(
            &format!("UPDATE {} SET state = 'running' WHERE chat_id = ?1 AND turn_id = ?2", self.table),
            params![self.chat, self.turn],
        ).map_err(|_| "Could not reopen Orion’s saved step")?;
        Ok(saved)
    }

    pub(crate) fn turn_id(&self) -> &str {
        &self.turn
    }
    pub(super) fn project_root(&self) -> Option<&str> {
        self.project.as_ref().map(|(_, root)| root.as_str())
    }
    pub(super) fn resumable(&self) -> bool {
        self.binding.is_some()
    }

    pub(super) fn before_tool(&self, tool: &str) -> Result<(), String> {
        let changed = self
            .db
            .execute(
                &format!("UPDATE {} SET tool_in_flight = ?3
             WHERE chat_id = ?1 AND turn_id = ?2 AND state = 'running' AND tool_in_flight IS NULL", self.table),
                params![self.chat, self.turn, tool],
            )
            .map_err(|e| format!("Could not save Orion’s tool checkpoint: {e}"))?;
        if changed != 1 {
            return Err("The conversation changed before the tool could start".into());
        }
        Ok(())
    }

    pub(super) fn save_step(
        &self,
        step: Step,
        history: &[Msg],
        answer: &str,
        finished_tool: bool,
    ) -> Result<(), String> {
        if self.binding.is_none() && !finished_tool {
            return Ok(());
        }
        let snapshot = self
            .binding
            .as_deref()
            .filter(|_| step.round() < MAX_ROUNDS)
            .map(|binding| {
                serde_json::to_string(&Snapshot {
                    binding,
                    step,
                    history,
                    answer,
                })
            })
            .transpose()
            .map_err(|_| "Could not encode Orion’s saved step")?
            .filter(|json| json.len() <= SNAPSHOT_BYTES);
        // Commit the tool result and advance the cursor in the same write as clearing its in-flight flag.
        let changed = self.db.execute(
            &format!("UPDATE {} SET resume_json = ?3, tool_in_flight = NULL,
                 tools_finished = tools_finished + ?4
             WHERE chat_id = ?1 AND turn_id = ?2 AND state = 'running' AND (tool_in_flight IS NOT NULL) = ?4", self.table),
            params![self.chat, self.turn, snapshot, finished_tool],
        ).map_err(|e| format!("Could not save Orion’s run step: {e}"))?;
        if changed != 1 {
            return Err("The conversation changed before saving the run step".into());
        }
        Ok(())
    }

    pub(crate) fn finish(&self, state: &str, answer: &str) -> Result<(), String> {
        let end = answer.floor_char_boundary(128_000.min(answer.len()));
        let changed = self.db.execute(
            &format!("UPDATE {} SET state = ?3, answer = ?4,
                tool_in_flight = CASE WHEN ?3 = 'completed' THEN NULL ELSE tool_in_flight END,
                resume_json = CASE WHEN ?3 = 'completed' OR tool_in_flight IS NOT NULL THEN NULL ELSE resume_json END,
                cli_resume_json = NULL
             WHERE chat_id = ?1 AND turn_id = ?2 AND state = 'running'", self.table),
            params![self.chat, self.turn, state, &answer[..end]],
        ).map_err(|e| format!("Could not save Orion’s final checkpoint: {e}"))?;
        if changed != 1 {
            return Err("The conversation changed before saving the result".into());
        }
        Ok(())
    }
}

/// External connectors own their tool loop. A final result and a clean exit
/// are both required before Orion can confirm completion.
pub(crate) struct ConnectorCheckpoint {
    journal: Journal,
    answer: String,
    result: Option<serde_json::Value>,
}

impl ConnectorCheckpoint {
    pub(crate) fn begin(
        app: &AppHandle,
        chat: &str,
        turn: Option<String>,
        connector: &str,
        project_root: Option<&str>,
    ) -> Result<Option<Self>, String> {
        let Some(turn) = turn else { return Ok(None); };
        let journal = Journal::connect(app, chat, turn, None)?;
        let isolated_fx_dir = journal.table == "fx_agent_run_checkpoints" && project_root
            .map(Path::new)
            .is_some_and(|path| {
                path.parent() == Some(std::env::temp_dir().as_path())
                    && path.file_name().and_then(|name| name.to_str())
                        .and_then(|name| name.strip_prefix("orion-analysis-"))
                        .is_some_and(|id| id.parse::<ulid::Ulid>().is_ok())
                    && path.symlink_metadata().is_ok_and(|entry| entry.is_dir())
            });
        if !isolated_fx_dir && journal.project_root() != project_root {
            return Err("Open the original project before starting this run".into());
        }
        journal.start()?;
        journal.before_tool(connector)?;
        Ok(Some(Self { journal, answer: String::new(), result: None }))
    }

    pub(crate) fn observe(&mut self, event: &serde_json::Value) -> bool {
        match event.get("type").and_then(serde_json::Value::as_str) {
            Some("assistant") => {
                if let Some(content) = event.pointer("/message/content").and_then(serde_json::Value::as_array) {
                    let mut text = String::new();
                    for block in content.iter().filter(|block| block["type"] == "text") {
                        if let Some(part) = block["text"].as_str() {
                            let end = part.floor_char_boundary((128_000 - text.len()).min(part.len()));
                            text.push_str(&part[..end]);
                        }
                    }
                    if !text.is_empty() {
                        self.answer = text;
                    }
                }
                false
            }
            Some("result") => {
                self.result = Some(event.clone());
                true
            }
            _ => false,
        }
    }

    pub(crate) fn finish(
        self,
        exit: &Result<Option<i32>, String>,
    ) -> Result<Option<serde_json::Value>, String> {
        let mut result = self.result;
        if matches!(exit, Ok(Some(0))) && result.as_ref().is_some_and(|event| event["is_error"] != true) {
            self.journal.finish("completed", &self.answer)?;
            if let Some(event) = &mut result {
                event["checkpoint_turn_id"] = serde_json::json!(self.journal.turn_id());
            }
            return Ok(result);
        }
        if matches!(exit, Ok(None)) && self.journal.projectless_codex() && self.journal.saved_cli_continuation()?.is_some() {
            return Ok(None);
        }
        self.journal.finish(if matches!(exit, Ok(None | Some(130))) { "cancelled" } else { "failed" }, "")?;
        if matches!(exit, Ok(Some(0))) && result.is_none() {
            return Err("The connector exited without confirming completion. Review the conversation before continuing.".into());
        }
        Ok(result.filter(|event| event["is_error"] == true))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Fixture(std::path::PathBuf);

    impl Fixture {
        fn new() -> Self {
            let path = std::env::temp_dir().join(format!("orion-run-{}.db", ulid::Ulid::new()));
            let db = Connection::open(&path).unwrap();
            db.execute_batch(
                "CREATE TABLE projects (id TEXT PRIMARY KEY, root_path TEXT NOT NULL);
                 CREATE TABLE chats (id TEXT PRIMARY KEY, origin TEXT, project_id TEXT);
                 CREATE TABLE app_state (key TEXT PRIMARY KEY, value TEXT);
                 INSERT INTO projects VALUES ('project', '/workspace');
                 INSERT INTO chats VALUES ('chat', 'orion', 'project');",
            )
            .unwrap();
            db.execute_batch(include_str!(
                "../../migrations/0040_agent_run_checkpoints.sql"
            ))
            .unwrap();
            db.execute_batch(include_str!("../../migrations/0042_agent_resume_state.sql"))
                .unwrap();
            db.execute_batch(include_str!("../../migrations/0044_fx_agent_resume.sql"))
                .unwrap();
            db.execute_batch(include_str!("../../migrations/0046_codex_recovery.sql"))
                .unwrap();
            db.execute_batch(include_str!("../../migrations/0047_cli_recovery.sql"))
                .unwrap();
            db.execute_batch(include_str!("../../migrations/0051_fx_cli_recovery.sql"))
                .unwrap();
            Self(path)
        }

        fn journal(&self, identity: &str) -> Journal {
            let db = Connection::open(&self.0).unwrap();
            let lease = take_lease(&self.0.with_extension("lease")).unwrap();
            Journal::new(
                db,
                Some(lease),
                "chat",
                "turn".into(),
                Some(identity.into()),
            )
            .unwrap()
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = std::fs::remove_file(&self.0);
            let _ = std::fs::remove_file(self.0.with_extension("lease"));
        }
    }

    fn calls() -> Vec<ToolCall> {
        ["read", "edit"]
            .into_iter()
            .map(|name| ToolCall {
                id: format!("{name}-1"),
                name: name.into(),
                arguments: "{}".into(),
                gemini: None,
            })
            .collect()
    }

    fn result(call: &ToolCall, content: &str) -> Msg {
        Msg {
            role: "tool".into(),
            content: content.into(),
            tool_calls: None,
            tool_call_id: Some(call.id.clone()),
            name: Some(call.name.clone()),
            response_output: Vec::new(),
        }
    }

    #[test]
    fn fx_recovery_is_owned_by_one_saved_scene() {
        let fixture = Fixture::new();
        let scene = "xdesign.fxThread.project.board.first";
        let sibling = "xdesign.fxThread.project.board.second";
        let db = Connection::open(&fixture.0).unwrap();
        for key in [scene, sibling] {
            db.execute("INSERT INTO app_state VALUES (?1, '{}')", [key]).unwrap();
        }
        let reopen = |key, identity: &str| {
            Journal::new(
                Connection::open(&fixture.0).unwrap(),
                None,
                key,
                "turn".into(),
                Some(identity.into()),
            )
        };
        let journal = reopen(scene, "model and scene").unwrap();
        journal.start().unwrap();
        journal.save_step(Step::Model { round: 1 }, &[], "", false).unwrap();
        drop(journal);

        assert!(reopen(scene, "model and scene").unwrap().resume(None, None).is_ok());
        assert!(reopen(scene, "different model").unwrap().resume(None, None).is_err());
        assert!(reopen(sibling, "model and scene").unwrap().resume(None, None).is_err());
        db.execute("DELETE FROM app_state WHERE key = ?1", [scene]).unwrap();
        assert!(reopen(scene, "model and scene").is_err());
        assert_eq!(db.query_row("SELECT COUNT(*) FROM fx_agent_run_checkpoints", [], |row| row.get::<_, i64>(0)).unwrap(), 0);
    }

    #[test]
    fn reopening_between_tools_reuses_the_result_and_advances_to_the_next_model_request() {
        let fixture = Fixture::new();
        let journal = fixture.journal("scope");
        journal.start().unwrap();
        let calls = calls();
        let mut history = vec![Msg {
            role: "assistant".into(),
            content: "Checking files".into(),
            tool_calls: Some(calls.clone()),
            tool_call_id: None,
            name: None,
            response_output: Vec::new(),
        }];
        journal
            .save_step(
                Step::Tools { round: 0, next: 0 },
                &history,
                "Checking files",
                false,
            )
            .unwrap();
        journal.before_tool("read").unwrap();
        history.push(result(&calls[0], "Exact file contents"));
        journal
            .save_step(Step::after_tool(0, 0, 2), &history, "Checking files", true)
            .unwrap();
        drop(journal);

        let journal = fixture.journal("scope");
        let saved = journal.resume(Some("project"), Some("/workspace")).unwrap();
        assert_eq!(saved.history, history);
        assert_eq!(saved.answer, "Checking files");
        let (pending, index) = saved.step.pending_tools(&saved.history).unwrap().unwrap();
        assert_eq!(&pending[index..], &calls[1..]);
        assert!(journal.start().is_err());

        journal.before_tool("edit").unwrap();
        history.push(result(&calls[1], "Saved"));
        journal
            .save_step(Step::after_tool(0, 1, 2), &history, "Checking files", true)
            .unwrap();
        journal.finish("failed", "").unwrap();
        drop(journal);

        let journal = fixture.journal("scope");
        let saved = journal.resume(Some("project"), Some("/workspace")).unwrap();
        assert_eq!(saved.step, Step::Model { round: 1 });
        assert_eq!(saved.history, history);
        journal.finish("completed", "Done").unwrap();
        assert!(journal.resume(Some("project"), Some("/workspace")).is_err());
        let (finished, answer, snapshot): (u32, String, Option<String>) = journal
            .db
            .query_row(
                "SELECT tools_finished, answer, resume_json FROM orion_agent_run_checkpoints",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .unwrap();
        assert_eq!((finished, answer, snapshot), (2, "Done".into(), None));
    }

    #[test]
    fn rejects_a_concurrent_run_a_changed_policy_and_an_uncertain_tool() {
        let fixture = Fixture::new();
        let journal = fixture.journal("scope");
        journal.start().unwrap();
        journal
            .save_step(Step::Model { round: 0 }, &[], "", false)
            .unwrap();
        assert!(take_lease(&fixture.0.with_extension("lease")).is_err());
        drop(journal);

        let changed = fixture.journal("new-scope");
        assert!(changed.resume(Some("project"), Some("/workspace")).is_err());
        drop(changed);

        let journal = fixture.journal("scope");
        assert!(journal.resume(Some("project"), Some("/elsewhere")).is_err());
        assert!(journal.resume(Some("other-project"), Some("/workspace")).is_err());
        journal.resume(Some("project"), Some("/workspace")).unwrap();
        journal.before_tool("edit").unwrap();
        drop(journal);

        let journal = fixture.journal("scope");
        assert!(journal.resume(Some("project"), Some("/workspace")).is_err());
        let tool: String = journal
            .db
            .query_row(
                "SELECT tool_in_flight FROM orion_agent_run_checkpoints",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(tool, "edit");
    }
    #[test]
    fn rosie_can_resume_without_a_project_but_not_with_an_uncertain_tool() {
        let fixture = Fixture::new();
        Connection::open(&fixture.0).unwrap()
            .execute("UPDATE chats SET origin = 'rosie', project_id = NULL", [])
            .unwrap();
        let journal = fixture.journal("scope");
        journal.start().unwrap();
        journal.save_step(Step::Model { round: 0 }, &[], "", false).unwrap();
        assert!(journal.resume(Some("project"), Some("/workspace")).is_err());
        journal.resume(None, None).unwrap();
        journal.before_tool("orion_create_note").unwrap();
        drop(journal);

        let journal = fixture.journal("scope");
        assert!(journal.resume(None, None).is_err());
    }

}
