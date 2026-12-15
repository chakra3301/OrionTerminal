use super::*;

fn direct(root: &Path, args: &Value) -> Result<String, String> {
    crate::mcp_server::with_project_root(Some(path_text(root)?), || {
        crate::mcp_server::tool_read_file(args)
    })
}

async fn delegated(root: &Path, args: &Value) -> Result<Value, String> {
    let id = ulid::Ulid::new().to_string();
    let run = Run {
        root: root.to_owned(),
        package: package(root),
        cancelled: watch::channel(false).0,
    };
    RUNS.lock().unwrap().insert(id.clone(), Arc::new(run));
    let result = rosie_code_tool(id.clone(), "code_read_file".into(), args.clone(), vec![]).await;
    rosie_code_end(id).await;
    result
}

async fn both(root: &Path, args: &Value) -> Value {
    let direct = direct(root, args).unwrap();
    let result = delegated(root, args).await.unwrap();
    assert_eq!(serde_json::from_str::<Value>(&direct).unwrap(), result);
    assert!(direct.len() <= 8192 && result.to_string().len() <= 8192);
    result
}

#[tokio::test]
async fn actual_checkout_declarations_are_reachable_without_line_hints() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .canonicalize()
        .unwrap();
    for name in [
        "read_tool_file",
        "XDesignCanvasPreview",
        "FxEditor",
        "cycleCropGuide",
        "tool_read_note",
    ] {
        let found = both(&root, &json!({"symbol":name})).await;
        let hit = &found["matches"][0];
        assert_eq!(hit["kind"], "definition", "{name}: {found}");
        assert_eq!(found["ambiguous"], false, "{name}: {found}");
        let path = &hit["path"];
        let page = both(
            &root,
            &json!({"path":path, "startLine":hit["line"], "revision":hit["revision"]}),
        )
        .await;
        assert!(page["content"]
            .as_str()
            .unwrap()
            .lines()
            .next()
            .unwrap()
            .contains(name));
        assert_eq!(page["revision"], hit["revision"]);
        println!(
            "read evidence {name} {path} line={} lookup={} excerpt={} UTF-8 bytes per route",
            hit["line"],
            found.to_string().len(),
            page.to_string().len()
        );
    }
}

#[tokio::test]
async fn unicode_windows_reassemble_oversized_crlf_lines_and_never_resume_stale_bytes() {
    let project = Project::new();
    let root = &project.0;
    let text = format!("one\r\n{}\r\nend", "🌙引数\t\\\"".repeat(13000));
    project.write("page.ts", &text);
    let path = json!({"path":"page.ts"});
    let prefix = direct(root, &path).unwrap();
    assert_eq!(
        prefix,
        text.chars().take(65536).collect::<String>() + "\n…[truncated]"
    );
    assert_eq!(delegated(root, &path).await.unwrap(), prefix);
    let mut args = json!({"path":"page.ts","startLine":1,"lineCount":1});
    let mut collected = String::new();
    let mut last = (0, 0);
    let mut stale = Value::Null;
    for _ in 0..40 {
        let page = both(root, &args).await;
        assert_eq!(page["startLine"], page["endLine"]);
        let current = (
            page["startLine"].as_u64().unwrap(),
            page["byteOffset"].as_u64().unwrap(),
        );
        assert!(last < current);
        last = current;
        collected.push_str(page["content"].as_str().unwrap());
        if page["next"].is_null() {
            assert_eq!(page["truncated"], false);
            break;
        }
        assert_eq!(page["truncated"], true);
        args = page["next"].clone();
        args["path"] = json!("page.ts");
        if args["byteOffset"] != 0 {
            stale = args.clone();
        }
    }
    assert_eq!(collected, text);
    let eof = both(root, &json!({"path":"page.ts","startLine":4})).await;
    assert_eq!(eof["content"], "");
    assert!(eof["startLine"].is_null() && eof["endLine"].is_null() && eof["next"].is_null());
    for invalid in [
        json!({"startLine":0}),
        json!({"startLine":1,"lineCount":0}),
        json!({"startLine":1,"lineCount":26}),
        json!({"startLine":2,"byteOffset":1,"revision":stale["revision"]}),
        json!({"startLine":1,"byteOffset":1}),
    ] {
        let mut request = invalid;
        request["path"] = json!("page.ts");
        assert!(direct(root, &request).is_err());
        assert!(delegated(root, &request).await.is_err());
    }
    project.write("page.ts", "changed");
    assert!(direct(root, &stale).unwrap_err().contains("Stale revision"));
    assert!(delegated(root, &stale)
        .await
        .unwrap_err()
        .contains("Stale revision"));
}

#[tokio::test]
async fn exact_lookup_prefers_definitions_marks_fallback_and_stays_in_the_bound_project() {
    let project = Project::new();
    let other = Project::new();
    let root = &project.0;
    project.write(
        "one.ts",
        "// Zulu\nexport const ZuluExtra = 1;\nexport const Zulu = 1;\nconst other = δέλτα;",
    );
    project.write("two.rs", "pub(crate) fn Zulu() {}\nfn Zulu_2() {}");
    other.write(
        "one.ts",
        "export const Zulu = 999;\nconst privateSymbol = 1;",
    );
    #[cfg(unix)]
    std::os::unix::fs::symlink(&other.0, root.join("alias")).unwrap();
    let matches = both(root, &json!({"symbol":"Zulu"})).await;
    assert_eq!(matches["ambiguous"], true);
    assert_eq!(matches["total"], 2);
    assert_eq!(matches["matches"][0]["line"], 3);
    assert!(!matches.to_string().contains("999"));
    assert_eq!(
        both(root, &json!({"symbol":"δέλτα"})).await["matches"][0]["kind"],
        "text"
    );
    assert_eq!(
        both(root, &json!({"symbol":"privateSymbol"})).await["total"],
        0
    );
    assert_eq!(
        both(&other.0, &json!({"symbol":"privateSymbol"})).await["total"],
        1
    );
    for invalid in [
        json!({"symbol":"Zulu.*"}),
        json!({"symbol":"Zulu","path":"one.ts"}),
        json!({"path":"alias/one.ts","startLine":1}),
        json!({"path":"../one.ts","startLine":1}),
        json!({"path":other.0.join("one.ts"),"startLine":1}),
    ] {
        assert!(direct(root, &invalid).is_err());
        assert!(delegated(root, &invalid).await.is_err());
    }
}

#[tokio::test]
async fn partial_scans_and_capped_ambiguous_results_are_explicit() {
    let project = Project::new();
    for i in 0..12 {
        project.write(
            &format!("example-{i}.tsx"),
            "export const Many = () => null;\n",
        );
    }
    std::fs::write(project.0.join("binary.ts"), b"\xFF\x00").unwrap();
    let matches = both(&project.0, &json!({"symbol":"Many"})).await;
    assert_eq!(matches["total"], 12);
    assert_eq!(matches["matches"].as_array().unwrap().len(), 8);
    assert_eq!(matches["incomplete"], true);
    assert_eq!(matches["truncated"], true);
    assert_eq!(matches["ambiguous"], true);
    let invalid = json!({"path":"binary.ts","startLine":1});
    assert!(direct(&project.0, &invalid).is_err());
    assert!(delegated(&project.0, &invalid).await.is_err());
}
