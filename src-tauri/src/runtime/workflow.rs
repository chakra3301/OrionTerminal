//! A sibling checkpoint survives child chats, renderer restarts and retries.
//! Keeping it separate prevents a stale stage save from restoring spent calls.
use super::MAX_ROUNDS;
use rusqlite::{params, Connection, OpenFlags, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

pub(crate) const EXHAUSTED: &str = "The shared workflow model allowance is exhausted.";
const UNAVAILABLE: &str = "The workflow allowance could not be verified. Reopen the original task.";

#[derive(Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Workflow {
    id: String,
    chat_id: String,
}

#[derive(Serialize, Deserialize, Debug)]
struct Allowance {
    limit: usize,
    remaining: usize,
}

#[derive(Default)]
pub(crate) struct Budget(Option<(PathBuf, Workflow)>);

impl Budget {
    pub(crate) fn open(app: &AppHandle, workflow: Option<Workflow>) -> Result<Self, String> {
        let Some(workflow) = workflow else {
            return Ok(Self::default());
        };
        if [&workflow.id, &workflow.chat_id]
            .iter()
            .any(|s| s.is_empty() || s.len() > 512 || s.chars().any(char::is_control))
        {
            return Err(UNAVAILABLE.into());
        }
        let path = app
            .path()
            .app_config_dir()
            .map_err(|_| UNAVAILABLE)?
            .join("orion.db");
        Ok(Self(Some((path, workflow))))
    }

    fn connect(&self) -> Result<Option<(Connection, &Workflow)>, String> {
        let Some((path, workflow)) = &self.0 else {
            return Ok(None);
        };
        let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_WRITE)
            .map_err(|_| UNAVAILABLE)?;
        db.busy_timeout(std::time::Duration::from_secs(2))
            .map_err(|_| UNAVAILABLE)?;
        Ok(Some((db, workflow)))
    }

    pub(super) fn remaining(&self) -> Result<Option<usize>, String> {
        let Some((db, workflow)) = self.connect()? else {
            return Ok(None);
        };
        Ok(Some(workflow.read(&db)?.remaining))
    }

    // Call only at the launch boundary. A rejected preflight, a failed spawn
    // or a cancellation before dispatch never commits a decrement. HTTP
    // responses (including failures) are awaited only after this transaction.
    pub(crate) fn dispatch<T>(
        &self,
        launch: impl FnOnce(Option<usize>) -> Result<T, String>,
    ) -> Result<T, String> {
        let Some((mut db, workflow)) = self.connect()? else {
            return launch(None);
        };
        let tx = db
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|_| UNAVAILABLE)?;
        let mut state = workflow.read(&tx)?;
        let available = state.remaining;
        state.remaining = available.checked_sub(1).ok_or(EXHAUSTED)?;
        let json = serde_json::to_string(&state).map_err(|_| UNAVAILABLE)?;
        let changed = tx.execute(
            "INSERT INTO agent_workflow_tasks(id, chat_id, kind, revision, checkpoint_json, updated_at)
             SELECT ?1, id, 'model-allowance', 1, ?3, CAST(unixepoch('subsec') * 1000 AS INTEGER)
             FROM chats WHERE id = ?2
             ON CONFLICT(id) DO UPDATE SET revision = revision + 1,
             checkpoint_json = excluded.checkpoint_json, updated_at = excluded.updated_at
             WHERE chat_id = excluded.chat_id AND kind = excluded.kind",
            params![checkpoint_id(&workflow.id), workflow.chat_id, json],
        ).map_err(|_| UNAVAILABLE)?;
        if changed != 1 {
            return Err(UNAVAILABLE.into());
        }
        let result = launch(Some(available))?;
        tx.commit().map_err(|_| UNAVAILABLE)?;
        Ok(result)
    }
}

fn checkpoint_id(id: &str) -> String {
    format!("allowance.v1/{id}")
}

impl Workflow {
    fn read(&self, db: &Connection) -> Result<Allowance, String> {
        let row = db.query_row(
            "SELECT chat_id, kind, revision, checkpoint_json FROM agent_workflow_tasks WHERE id = ?1",
            [checkpoint_id(&self.id)], |row| Ok((row.get::<_,String>(0)?,row.get::<_,String>(1)?,row.get::<_,usize>(2)?,row.get::<_,String>(3)?))
        ).optional().map_err(|_| UNAVAILABLE)?;
        let Some((chat, kind, spent, raw)) = row else {
            return Ok(Allowance {
                limit: MAX_ROUNDS,
                remaining: MAX_ROUNDS,
            });
        };
        if chat != self.chat_id || kind != "model-allowance" || raw.len() > 256 {
            return Err(UNAVAILABLE.into());
        }
        let state: Allowance = serde_json::from_str(&raw).map_err(|_| UNAVAILABLE)?;
        if !(1..=MAX_ROUNDS).contains(&state.limit)
            || state.limit.checked_sub(spent) != Some(state.remaining)
        {
            return Err(UNAVAILABLE.into());
        }
        Ok(state)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Tasks(PathBuf);
    impl Tasks {
        fn new() -> Self {
            let path = std::env::temp_dir().join(format!("orion-budget-{}.db", ulid::Ulid::new()));
            let db = Connection::open(&path).unwrap();
            db.execute_batch("CREATE TABLE chats(id TEXT PRIMARY KEY); INSERT INTO chats VALUES ('source'),('other');").unwrap();
            db.execute_batch(include_str!(
                "../../migrations/0049_agent_workflow_tasks.sql"
            ))
            .unwrap();
            Self(path)
        }
        fn budget(&self, id: &str, chat: &str) -> Budget {
            Budget(Some((
                self.0.clone(),
                Workflow {
                    id: id.into(),
                    chat_id: chat.into(),
                },
            )))
        }
        fn tiny(&self, id: &str, n: usize) {
            Connection::open(&self.0).unwrap().execute(
                "INSERT INTO agent_workflow_tasks VALUES (?1, 'source', 'model-allowance',0,?2,0)",
                params![checkpoint_id(id),serde_json::to_string(&Allowance{limit:n,remaining:n}).unwrap()]).unwrap();
        }
    }
    impl Drop for Tasks {
        fn drop(&mut self) {
            let _ = std::fs::remove_file(&self.0);
        }
    }

    #[test]
    fn restart_uses_only_remaining_calls_and_a_real_retry_costs_one() {
        let tasks = Tasks::new();
        tasks.tiny("A", 3);
        let research = tasks.budget("A", "source");
        assert_eq!(research.dispatch(Ok).unwrap(), Some(3));
        drop(research);
        let coding = tasks.budget("A", "source");
        assert_eq!(coding.remaining().unwrap(), Some(2));
        assert_eq!(coding.dispatch(Ok).unwrap(), Some(2));
        assert_eq!(coding.dispatch(Ok).unwrap(), Some(1));
        assert_eq!(
            coding
                .dispatch::<()>(|_| panic!("over budget"))
                .unwrap_err(),
            EXHAUSTED
        );
        assert_eq!(tasks.budget("A", "source").remaining().unwrap(), Some(0));
        let other = tasks.budget("B", "source");
        for _ in 0..2 {
            let dispatched = other.dispatch(|_| Ok(Err::<(), _>("HTTP 503"))).unwrap();
            assert_eq!(dispatched, Err("HTTP 503"));
        }
        assert_eq!(other.remaining().unwrap(), Some(MAX_ROUNDS - 2));
    }

    #[test]
    fn only_observable_launches_count_and_invalid_owners_fail_closed() {
        let tasks = Tasks::new();
        let a = tasks.budget("A", "source");
        for error in ["Cancelled", "failed to spawn"] {
            assert_eq!(a.dispatch::<()>(|_| Err(error.into())).unwrap_err(), error);
        }
        assert_eq!(a.remaining().unwrap(), Some(MAX_ROUNDS));
        a.dispatch(Ok).unwrap();
        for (id, chat) in [("A", "other"), ("A", "missing"), ("B", "missing")] {
            assert!(tasks
                .budget(id, chat)
                .dispatch::<()>(|_| panic!("wrong owner"))
                .is_err());
        }
        let db = Connection::open(&tasks.0).unwrap();
        db.execute("UPDATE agent_workflow_tasks SET checkpoint_json='{}'", [])
            .unwrap();
        assert!(a.dispatch::<()>(|_| panic!("corrupt checkpoint")).is_err());
        db.execute("DELETE FROM chats WHERE id='source'", [])
            .unwrap();
        assert!(a.dispatch::<()>(|_| panic!("orphaned workflow")).is_err());
        assert_eq!(Budget::default().dispatch(Ok).unwrap(), None);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn failed_spawns_cost_nothing_and_a_started_child_costs_one_even_on_error() {
        use tokio::process::Command;
        let tasks = Tasks::new();
        tasks.tiny("cli", 1);
        let budget = tasks.budget("cli", "source");
        let start = |program: &str| {
            budget.dispatch(|_| {
                crate::process_group::spawn(&mut Command::new(program))
                    .map_err(|error| error.to_string())
            })
        };
        assert!(start("/nonexistent/orion-fixture-cli").is_err());
        assert_eq!(budget.remaining().unwrap(), Some(1));
        let (mut child, mut group) = start("/usr/bin/false").unwrap();
        let status = child.wait().await.unwrap();
        group.disarm();
        assert!(!status.success());
        assert_eq!(budget.remaining().unwrap(), Some(0));
        assert!(matches!(start("/usr/bin/true"), Err(message) if message == EXHAUSTED));
    }

    #[test]
    fn simultaneous_workflows_spend_independently_without_overdraft() {
        let tasks = Tasks::new();
        tasks.tiny("a", 2);
        tasks.tiny("b", 1);
        let workers: Vec<_> = ["a", "b", "a", "a", "b"]
            .into_iter()
            .map(|id| {
                let budget = tasks.budget(id, "source");
                std::thread::spawn(move || (id, budget.dispatch(Ok)))
            })
            .collect();
        let mut ok: Vec<_> = workers
            .into_iter()
            .filter_map(|worker| {
                let (id, result) = worker.join().unwrap();
                match result {
                    Ok(n) => Some((id, n.unwrap())),
                    Err(reason) => {
                        assert_eq!(reason, EXHAUSTED);
                        None
                    }
                }
            })
            .collect();
        ok.sort();
        assert_eq!(ok, [("a", 1), ("a", 2), ("b", 1)]);
    }
}
