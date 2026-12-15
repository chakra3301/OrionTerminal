//! Per-turn guard. Only confirmed outcomes advance a counter. The cursor and
//! these small fingerprints are checkpointed together, never reconstructed
//! from arbitrary tool output in the conversation.
use super::{
    policy,
    provider::{Msg, ToolCall},
    tools::ToolDef,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::future::Future;
use std::path::Path;

const THRESHOLD: u8 = 3;
const MAX_FAILURES: usize = 128;
const CORRECTION: &str = "This exact action failed three times. Inspect the current state and change the arguments or approach. An unchanged retry will be blocked.";
pub(super) const STOP: &str = "Studio stopped repeated tool failures. The same action failed three times and further identical calls were blocked. Review saved changes and try a different approach.";

#[derive(Serialize, Deserialize, PartialEq, Eq, Clone, Copy, Debug)]
pub(super) enum Category {
    Denied,
    Arguments,
    NotFound,
    Stale,
    AlreadyExists,
    NoChange,
    MultipleMatches,
    MissingMatch,
    Locked,
    InvalidPath,
    ScriptExit(i32),
}

#[derive(Serialize, Deserialize, Clone, Debug)]
struct Failure {
    key: String,
    category: Category,
    #[serde(default)]
    scope: Scope,
    count: u8,
    blocked: u8,
}

#[derive(Serialize, Deserialize, Default, Clone, Debug)]
pub(super) struct FailureGuard {
    failures: Vec<Failure>,
}

pub(super) struct ToolReply {
    pub message: Msg,
    pub failed: bool,
    pub dispatched: bool,
}

impl ToolReply {
    fn new(call: &ToolCall, content: String, failed: bool, dispatched: bool) -> Self {
        Self {
            message: Msg {
                role: "tool".into(),
                content,
                tool_call_id: Some(call.id.clone()),
                name: Some(call.name.clone()),
                tool_calls: None,
                response_output: vec![],
            },
            failed,
            dispatched,
        }
    }

    pub fn skipped(call: &ToolCall, reason: &str) -> Self {
        Self::new(call, format!("error: {reason}"), true, false)
    }
}

fn uncertain(error: &str) -> bool {
    matches!(
        error,
        "The canvas edit could not be confirmed on disk."
            | "The FX tool outcome could not be confirmed on disk."
            | "ui action timed out (is the target app open?)"
    )
}

// The existing bridge returns untyped errors. Keep its allow-list narrow:
// unknown I/O failures, timeouts and cancellation are never counted.
fn known_error(error: &str) -> Option<Category> {
    use Category::*;
    match error {
        "Tool is not authorized for this run" | "Orion editor plugin is disabled." => Some(Denied),
        "edit produced no change" | "content is identical to the existing file — no change" => {
            Some(NoChange)
        }
        "This file already exists. Read it and use apply_edit." => Some(AlreadyExists),
        "Save the unsaved changes in this file before applying an edit." | "locked" => Some(Locked),
        e if e.starts_with("old_string not found") => Some(MissingMatch),
        e if e.starts_with("old_string is not unique") => Some(MultipleMatches),
        e if e.starts_with("Stale revision.") => Some(Stale),
        e if e.starts_with("plugin disabled:") => Some(Denied),
        e if e.starts_with("Use a project-relative")
            || e.starts_with("Coding tasks cannot follow")
            || e == "Only regular files can be read" =>
        {
            Some(InvalidPath)
        }
        e if e.ends_with("No such file or directory (os error 2)")
            || e.starts_with("no note with id:") =>
        {
            Some(NotFound)
        }
        e if e.ends_with(" required")
            || e.ends_with(" cannot be blank")
            || e.starts_with("old_string cannot be empty")
            || e.starts_with("Look up a symbol by itself")
            || e.starts_with("Provide ")
            || e.starts_with("Use a one-based")
            || e.starts_with("Use the byteOffset") =>
        {
            Some(Arguments)
        }
        _ => None,
    }
}

#[derive(Serialize, Deserialize, Default, PartialEq, Eq, Clone, Debug)]
enum Scope {
    #[default]
    Fixed,
    Project,
    File(String),
    Archives,
    Design,
}

impl Scope {
    fn for_call(name: &str, args: Option<&Value>, root: Option<&str>) -> Self {
        let Some(args) = args else {
            return Self::Fixed;
        };
        match name {
            "orion_read_file"
            | "orion_apply_edit"
            | "orion_write_file"
            | "orion_code_read_file"
            | "orion_code_apply_edit"
            | "orion_code_write_file" => {
                let Some(path) = args["path"].as_str() else {
                    return Self::Project;
                };
                let path = Path::new(path);
                let relative = root
                    .and_then(|base| path.strip_prefix(base).ok())
                    .unwrap_or(path);
                Self::File(format!(
                    "{:x}",
                    Sha256::digest(relative.as_os_str().as_encoded_bytes())
                ))
            }
            "orion_code_check"
            | "orion_code_preview"
            | "orion_run_in_terminal"
            | "orion_search_files"
            | "orion_code_search_files"
            | "orion_switch_project" => Self::Project,
            name if name.starts_with("orion_fx_") || name.starts_with("orion_xdesign_") => {
                Self::Design
            }
            name if name.contains("_note")
                || name.contains("_mood_board")
                || name == "orion_create_project" =>
            {
                Self::Archives
            }
            _ => Self::Fixed,
        }
    }

    fn changed_by(&self, tool: &str, target: &Self) -> bool {
        match tool {
            "orion_apply_edit"
            | "orion_write_file"
            | "orion_code_apply_edit"
            | "orion_code_write_file" => self == &Self::Project || self == target,
            "orion_switch_project" | "orion_run_in_terminal" => {
                matches!(self, Self::Project | Self::File(_))
            }
            "orion_update_note_body"
            | "orion_delete_note"
            | "orion_create_note"
            | "orion_create_project"
            | "orion_create_mood_board" => self == &Self::Archives,
            "orion_xdesign_apply" => self == &Self::Design,
            name if name.starts_with("orion_xdesign_add_")
                || name.starts_with("orion_fx_")
                    && !name.starts_with("orion_fx_get_")
                    && !name.starts_with("orion_fx_list_")
                    && name != "orion_fx_preview" =>
            {
                self == &Self::Design
            }
            _ => false,
        }
    }
}

fn key(call: &ToolCall, args: Option<&Value>, root: Option<&str>, scope: &Scope) -> String {
    let mut state = Sha256::new();
    state.update(call.name.as_bytes());
    state.update([0, u8::from(args.is_some())]);
    if let Some(args) = args {
        let mut canonical = args.clone();
        canonical.sort_all_objects();
        state.update(canonical.to_string());
        // An external editor can change a bound file between attempts, even
        // during a suspended turn. Never inspect paths on a denied call.
        if matches!(scope, Scope::File(_)) {
            if let (Some(root), Some(path)) = (root, args["path"].as_str()) {
                let root = Path::new(root);
                let rel = Path::new(path)
                    .strip_prefix(root)
                    .unwrap_or(Path::new(path));
                if let Some(meta) = rel
                    .to_str()
                    .and_then(|name| crate::rosie_code::file_path(root, name).ok())
                    .and_then(|file| file.symlink_metadata().ok())
                {
                    state.update(meta.len().to_le_bytes());
                    #[cfg(unix)]
                    {
                        use std::os::unix::fs::MetadataExt;
                        state.update(meta.ino().to_le_bytes());
                        state.update(meta.ctime().to_le_bytes());
                        state.update(meta.ctime_nsec().to_le_bytes());
                    }
                    if let Ok(modified) = meta.modified() {
                        if let Ok(age) = modified.duration_since(std::time::UNIX_EPOCH) {
                            state.update(age.as_nanos().to_le_bytes());
                        }
                    }
                }
            }
        }
    } else {
        if let Some(mut value) = (call.arguments.len() <= 524_288)
            .then(|| serde_json::from_str::<Value>(&call.arguments).ok())
            .flatten()
        {
            value.sort_all_objects();
            state.update(value.to_string());
        } else {
            state.update(call.arguments.as_bytes());
        }
    }
    format!("{:x}", state.finalize())
}

pub(super) fn failed_check(name: &str, text: &str) -> Option<i32> {
    if name != "orion_code_check" {
        return None;
    }
    let result: Value = serde_json::from_str(text).ok()?;
    if result["passed"] != false {
        return None;
    }
    i32::try_from(result["exitCode"].as_i64()?)
        .ok()
        .filter(|code| *code > 0)
}

impl FailureGuard {
    pub fn reset(&mut self) {
        self.failures.clear();
    }

    pub fn stopped(&self) -> bool {
        self.failures.iter().any(|failure| failure.blocked >= 2)
    }

    fn record(&mut self, key: String, category: Category, scope: Scope) -> bool {
        if let Some(entry) = self
            .failures
            .iter_mut()
            .find(|item| item.key == key && item.category == category)
        {
            entry.count = entry.count.saturating_add(1);
            return entry.count == THRESHOLD;
        }
        if self.failures.len() >= MAX_FAILURES {
            let index = self
                .failures
                .iter()
                .position(|f| f.count < THRESHOLD)
                .unwrap_or(0);
            self.failures.remove(index);
        }
        self.failures.push(Failure {
            key,
            category,
            scope,
            count: 1,
            blocked: 0,
        });
        false
    }

    pub async fn execute<F, Fut>(
        &mut self,
        call: &ToolCall,
        granted: &[ToolDef],
        project: Option<&str>,
        steering: bool,
        dispatch: F,
    ) -> Result<ToolReply, String>
    where
        F: FnOnce(Value) -> Fut,
        Fut: Future<Output = Result<Result<String, String>, String>>,
    {
        if steering {
            self.reset();
            return Ok(ToolReply::skipped(
                call,
                "Skipped after the user updated the instructions.",
            ));
        }
        if self.stopped() {
            return Ok(ToolReply::skipped(call, STOP));
        }
        let args = policy::authorized_args(call, granted);
        let scope = Scope::for_call(&call.name, args.as_ref().ok(), project);
        let key = key(call, args.as_ref().ok(), project, &scope);
        if let Some(entry) = self
            .failures
            .iter_mut()
            .find(|item| item.key == key && item.count >= THRESHOLD)
        {
            entry.blocked = entry.blocked.saturating_add(1);
            return Ok(ToolReply::skipped(
                call,
                if entry.blocked == 1 {
                    "Blocked after three identical failures. Change the input or use a different tool."
                } else {
                    STOP
                },
            ));
        }
        let (mut content, category, failed, dispatched) = match args {
            Err((category, reason)) => (format!("error: {reason}"), Some(category), true, false),
            Ok(args) => match dispatch(args).await? {
                Err(reason) if uncertain(&reason) => return Err(
                    "The tool stopped without a confirmed outcome. Review the workspace before continuing.".into()),
                Err(reason) => (format!("error: {reason}"), known_error(&reason), true, true),
                Ok(text) => {
                    let check = failed_check(&call.name, &text).map(Category::ScriptExit);
                    let fx_failed = call.name.starts_with("orion_fx_") && crate::fx_tool_output::decode(&call.name, &text).is_error;
                    let category = if fx_failed {
                        serde_json::from_str::<Value>(&text).ok().and_then(|v| v["error"].as_str().and_then(known_error))
                    } else { check };
                    (text, category, fx_failed || check.is_some(), true)
                }
            }
        };
        if let Some(category) = category {
            if self.record(key, category, scope) {
                if let Ok(Value::Object(mut object)) = serde_json::from_str(&content) {
                    object.insert("studio_correction".into(), Value::String(CORRECTION.into()));
                    content = Value::Object(object).to_string();
                } else {
                    content.push('\n');
                    content.push_str(CORRECTION);
                }
            }
        } else if !failed {
            self.failures
                .retain(|entry| entry.key != key && !entry.scope.changed_by(&call.name, &scope));
        }
        Ok(ToolReply::new(call, content, failed, dispatched))
    }
}
