use super::*;
use crate::runtime::{
    failure_guard::{FailureGuard, STOP},
    provider::{self, ChatRequest, Provider, StreamItem},
    tools::{ToolCallAccumulator, ToolDef},
};
use serde_json::{json, Value};

fn grant(name: &str) -> ToolDef {
    ToolDef {
        name: name.into(),
        description: String::new(),
        parameters: json!({"type":"object"}),
    }
}

fn batch(route: &str, provider: &dyn Provider) -> Msg {
    let calls: Vec<Value> = (0..8).map(|i| {
        let id = format!("call-{i}");
        let (name,args) = match i {
            0 => ("orion_code_write_file", r#"{"path":"a.ts","content":"saved"}"#),
            2 | 6 => ("orion_code_read_file", r#"{"path":"other.ts"}"#),
            3 => ("orion_code_apply_edit", r#"{"path":"a.ts","old_string":"x","options":{"a":1,"z":2}}"#),
            _ => ("orion_code_apply_edit", r#"{"options":{"z":2,"a":1},"old_string":"x","path":"a.ts"}"#),
        };
        match route {
            "google" => json!({"functionCall":{"id":id,"name":name,"args":serde_json::from_str::<Value>(args).unwrap()},"thoughtSignature":"signature"}),
            "responses" => json!({"type":"function_call","call_id":id,"name":name,"arguments":args}),
            _ => json!({"index":i,"id":id,"function":{"name":name,"arguments":args}}),
        }
    }).collect();
    let frame = match route {
        "google" => json!({"candidates":[{"content":{"parts":calls},"finishReason":"STOP"}]}),
        "responses" => json!({"type":"response.completed","response":{"output":calls}}),
        _ => json!({"choices":[{"delta":{"tool_calls":calls}}]}),
    };
    let mut acc = ToolCallAccumulator::default();
    let mut output = vec![];
    for item in provider.parse_sse_line(&format!("data: {frame}")) {
        match item {
            StreamItem::ToolCallDelta {
                index,
                id,
                name,
                args,
            } => acc.push(index, id.as_deref(), name.as_deref(), &args),
            StreamItem::GeminiCall {
                name,
                args,
                metadata,
            } => acc.push_gemini(name, args, metadata),
            StreamItem::ResponseOutput(items) => output = items,
            _ => (),
        }
    }
    Msg {
        role: "assistant".into(),
        content: String::new(),
        tool_calls: Some(acc.finish()),
        tool_call_id: None,
        name: None,
        response_output: output,
    }
}

fn ids(route: &str, body: &Value) -> Vec<Value> {
    match route {
        "google" => body["contents"][1]["parts"]
            .as_array()
            .unwrap()
            .iter()
            .map(|part| part["functionResponse"]["id"].clone())
            .collect(),
        "responses" => body["input"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|item| item["type"] == "function_call_output")
            .map(|item| item["call_id"].clone())
            .collect(),
        _ => body["messages"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|item| item["role"] == "tool")
            .map(|item| item["tool_call_id"].clone())
            .collect(),
    }
}

#[tokio::test]
async fn all_adapters_pair_calls_across_restarts_and_only_three_identical_edits_reach_dispatch() {
    for route in ["chat", "responses", "google"] {
        let provider = provider::for_endpoint(
            if route == "google" {
                "google"
            } else {
                "openai"
            },
            &format!("local/{route}"),
        );
        let grants = [
            "orion_code_write_file",
            "orion_code_read_file",
            "orion_code_apply_edit",
        ]
        .map(grant);
        let fixture = Fixture::new();
        let mut history = vec![batch(route, &*provider)];
        let calls = history[0].tool_calls.clone().unwrap();
        assert_eq!(calls.len(), 8);
        let mut guard = FailureGuard::default();
        let mut journal = fixture.journal("scope");
        journal.start().unwrap();
        journal
            .save_progress(
                Step::Tools { round: 0, next: 0 },
                &history,
                "",
                false,
                &guard,
            )
            .unwrap();
        let mut dispatched = vec![];
        for (i, call) in calls.iter().enumerate() {
            let reply = guard.execute(call,&grants,None,false,|_| {
                journal.before_tool(&call.name).unwrap();
                dispatched.push(call.id.clone());
                let value = if call.name.ends_with("apply_edit") { Err("old_string not found (must match the file exactly, including whitespace)".into()) }
                    else { Ok("success".into()) };
                std::future::ready(Ok(value))
            }).await.unwrap();
            if i == 4 {
                assert!(reply.message.content.contains("three times"));
            }
            if i == 5 || i == 7 {
                assert!(!reply.dispatched && reply.failed);
            }
            history.push(reply.message);
            journal
                .save_progress(
                    Step::after_tool(0, i, calls.len()),
                    &history,
                    "",
                    reply.dispatched,
                    &guard,
                )
                .unwrap();
            if matches!(i, 0 | 3 | 4 | 5) {
                drop(journal);
                journal = fixture.journal("scope");
                let saved = journal.resume(Some("project"), Some("/workspace")).unwrap();
                let (pending, next) = saved.step.pending_tools(&saved.history).unwrap().unwrap();
                assert_eq!((&pending[next..], next), (&calls[i + 1..], i + 1));
                guard = saved.guard;
                history = saved.history;
            }
        }
        assert!(guard.stopped());
        assert!(history.last().unwrap().content.contains(STOP));
        assert_eq!(
            dispatched,
            ["call-0", "call-1", "call-2", "call-3", "call-4", "call-6"]
        );
        let count: (i64, Option<String>) = journal
            .db
            .query_row(
                "SELECT tools_finished, tool_in_flight FROM orion_agent_run_checkpoints",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        assert_eq!(count, (6, None));
        let body = provider.body(&ChatRequest {
            model: "fixture".into(),
            system: String::new(),
            messages: history,
            tools: grants.to_vec(),
        });
        assert_eq!(
            ids(route, &body),
            (0..8)
                .map(|i| json!(format!("call-{i}")))
                .collect::<Vec<_>>()
        );
    }
}

fn call(name: &str) -> ToolCall {
    ToolCall {
        id: "id".into(),
        name: name.into(),
        arguments: r#"{"path":"a.ts"}"#.into(),
        gemini: None,
    }
}
async fn send(guard: &mut FailureGuard, name: &str, output: Result<&str, &str>) -> bool {
    guard
        .execute(&call(name), &[grant(name)], None, false, |_| {
            std::future::ready(Ok(output.map(str::to_owned).map_err(str::to_owned)))
        })
        .await
        .unwrap()
        .dispatched
}

#[tokio::test]
async fn distinct_categories_transients_success_workspace_changes_and_steering() {
    let mut guard = FailureGuard::default();
    let edit = "orion_apply_edit";
    let fail = Err("old_string not found");
    for _ in 0..5 {
        for transient in [
            "network timeout",
            "Turn cancelled",
            "Coding task stopped.",
            "connection reset",
        ] {
            assert!(send(&mut guard, edit, Err(transient)).await);
        }
    }
    for _ in 0..2 {
        assert!(send(&mut guard, edit, fail).await);
        assert!(send(&mut guard, edit, Err("edit produced no change")).await);
    }
    assert!(send(&mut guard, edit, Ok("success")).await);
    for _ in 0..3 {
        assert!(send(&mut guard, edit, fail).await);
    }
    assert!(!send(&mut guard, edit, fail).await);
    assert!(send(&mut guard, "orion_write_file", Ok("saved")).await);
    for _ in 0..3 {
        assert!(send(&mut guard, edit, fail).await);
    }
    let skip = guard
        .execute(&call(edit), &[grant(edit)], None, true, |_| async {
            panic!("steered")
        })
        .await
        .unwrap();
    assert!(!skip.dispatched);
    assert!(send(&mut guard, edit, fail).await);
    let script = "orion_code_check";
    let failed = Ok(r#"{"script":"test","passed":false,"exitCode":1,"stdout":"volatile"}"#);
    for _ in 0..2 {
        assert!(send(&mut guard, script, failed).await);
        assert!(
            send(
                &mut guard,
                script,
                Ok(r#"{"script":"test","passed":false,"exitCode":2}"#)
            )
            .await
        );
    }
    assert!(
        send(
            &mut guard,
            script,
            Ok(r#"{"script":"test","passed":false,"exitCode":1}"#)
        )
        .await
    );
    assert!(!send(&mut guard, script, failed).await);
    assert!(send(&mut guard, "orion_code_apply_edit", Ok("saved")).await);
    assert!(send(&mut guard, script, failed).await);
    for _ in 0..5 {
        assert!(send(&mut guard, "orion_read_file", failed).await);
    }
    let snapshot = serde_json::to_string(&guard).unwrap();
    assert!(!snapshot.contains("volatile") && !snapshot.contains("a.ts"));
}

#[tokio::test]
async fn denied_calls_never_run_or_record_phantom_writes_and_uncertain_ones_stop_immediately() {
    let fixture = Fixture::new();
    let mut guard = FailureGuard::default();
    let journal = fixture.journal("scope");
    journal.start().unwrap();
    let edit = call("orion_apply_edit");
    for _ in 0..4 {
        let denied = guard
            .execute(&edit, &[], None, false, |_| async { panic!("denied") })
            .await
            .unwrap();
        assert!(!denied.dispatched);
        journal
            .save_progress(Step::Model { round: 1 }, &[], "", false, &guard)
            .unwrap();
    }
    let uncertain = guard
        .execute(&edit, &[grant(&edit.name)], None, false, |_| {
            journal.before_tool(&edit.name).unwrap();
            std::future::ready(Ok(Err(
                "ui action timed out (is the target app open?)".into()
            )))
        })
        .await;
    assert!(uncertain.err().unwrap().contains("Review the workspace"));
    journal.finish("failed", "").unwrap();
    drop(journal);
    assert!(fixture
        .journal("scope")
        .resume(Some("project"), Some("/workspace"))
        .is_err());
}

#[tokio::test]
async fn external_file_change_reopens_the_same_action() {
    let directory = std::env::temp_dir().join(ulid::Ulid::new().to_string());
    std::fs::create_dir(&directory).unwrap();
    let directory = directory.canonicalize().unwrap();
    let mut guard = FailureGuard::default();
    let action = call("orion_read_file");
    for index in 0..5 {
        if index == 4 {
            std::fs::write(directory.join("a.ts"), "now present").unwrap();
        }
        let result = guard
            .execute(
                &action,
                &[grant(&action.name)],
                directory.to_str(),
                false,
                |_| std::future::ready(Ok(Err("No such file or directory (os error 2)".into()))),
            )
            .await
            .unwrap();
        assert_eq!(result.dispatched, index != 3);
    }
    std::fs::remove_dir_all(directory).unwrap();
}

#[tokio::test]
async fn only_a_relevant_change_resets_repeated_file_errors() {
    let mut guard = FailureGuard::default();
    let edit = "orion_code_apply_edit";
    let fail = Err("old_string not found");
    for _ in 0..3 {
        assert!(send(&mut guard, edit, fail).await);
    }
    let other = ToolCall {
        arguments: r#"{"path":"other.ts"}"#.into(),
        ..call("orion_code_write_file")
    };
    let reply = guard
        .execute(&other, &[grant(&other.name)], None, false, |_| async {
            Ok(Ok("saved".into()))
        })
        .await
        .unwrap();
    assert!(reply.dispatched);
    assert!(send(&mut guard, "orion_create_note", Ok("saved")).await);
    assert!(!send(&mut guard, edit, fail).await);
    assert!(send(&mut guard, "orion_code_write_file", Ok("saved")).await);
    assert!(send(&mut guard, edit, fail).await);
}
