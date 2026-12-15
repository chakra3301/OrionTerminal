use rusqlite::{params, Connection, OpenFlags, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

// Match the editor's 200k character budget, 12–70 line chunker and MiniLM output.
const MAX_LINES: usize = 200_001;
const MAX_CHUNKS: usize = MAX_LINES / 12 + 1;
const VECTOR_BYTES: usize = 384 * 4;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Replacement {
    project_id: String,
    path: String,
    #[serde(deserialize_with = "Option::deserialize")]
    expected_hash: Option<String>,
    hash: Option<String>,
    kind: Change,
    expected_count: usize,
    chunks: Vec<Chunk>,
}

#[derive(Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Change {
    Replace,
    Empty,
    Skipped,
    Removed,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Chunk {
    idx: usize,
    start_line: usize,
    end_line: usize,
    vector: String,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Outcome {
    Committed,
    Conflict,
    Unchanged,
}

fn valid_hash(hash: &str) -> bool {
    hash.len() == 40 && hash.bytes().all(|b| b.is_ascii_hexdigit())
}

fn validate(request: &Replacement) -> Result<(), String> {
    let path = &request.path;
    if request.project_id.is_empty()
        || request.project_id.len() > 128
        || !request
            .project_id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
        || path.len() > 4096
        || path.trim().is_empty()
        || path.contains(['\\', '\0'])
        || path.as_bytes().get(1) == Some(&b':')
        || path.split('/').any(|part| matches!(part, "" | "." | ".."))
    {
        return Err("Invalid code index identity".into());
    }
    if request
        .expected_hash
        .as_deref()
        .is_some_and(|hash| !valid_hash(hash))
        || request
            .hash
            .as_deref()
            .is_some_and(|hash| !valid_hash(hash))
        || request.expected_count != request.chunks.len()
        || request.expected_count > MAX_CHUNKS
    {
        return Err("Invalid code index hash or chunk count".into());
    }
    match request.kind {
        Change::Replace if request.hash.is_some() && !request.chunks.is_empty() => {}
        Change::Removed | Change::Empty | Change::Skipped
            if request.expected_hash.is_some()
                && request.hash.is_none()
                && request.chunks.is_empty() => {}
        _ => return Err("Incomplete code index replacement".into()),
    }
    let mut last_line = 0;
    for (idx, chunk) in request.chunks.iter().enumerate() {
        if chunk.idx != idx
            || chunk.start_line <= last_line
            || chunk.end_line < chunk.start_line
            || chunk.end_line > MAX_LINES
            || chunk.end_line - chunk.start_line >= 70
        {
            return Err("Invalid code index chunk range".into());
        }
        last_line = chunk.end_line;
        if chunk.vector.len() > VECTOR_BYTES * 4 + 1 {
            return Err("Oversized code index vector".into());
        }
        let bytes: Vec<u8> =
            serde_json::from_str(&chunk.vector).map_err(|_| "Invalid code index bytes")?;
        if bytes.len() != VECTOR_BYTES
            || !bytes
                .chunks_exact(4)
                .all(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]]).is_finite())
        {
            return Err("Invalid code index vector".into());
        }
    }
    Ok(())
}

// The directory tree can omit inaccessible or deeply nested directories. Only
// confirmed absence under an available project root authorizes pruning.
fn confirmed_missing(conn: &Connection, request: &Replacement) -> Result<bool, String> {
    let root: Option<String> = conn
        .query_row(
            "SELECT root_path FROM projects WHERE id = ?1",
            [&request.project_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    let Some(root) = root.map(PathBuf::from) else {
        return Ok(false);
    };
    if !root.is_absolute() || !root.is_dir() {
        return Ok(false);
    }
    match root.join(&request.path).symlink_metadata() {
        Ok(_) => Ok(false),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(true),
        Err(e) => Err(e.to_string()),
    }
}

fn replace(conn: &mut Connection, request: &Replacement) -> Result<Outcome, String> {
    validate(request)?;
    if request.kind == Change::Removed && !confirmed_missing(conn, request)? {
        return Ok(Outcome::Unchanged);
    }
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_millis() as i64;
    let tx = conn
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|e| e.to_string())?;
    let key = params![request.project_id, request.path];
    let (first, last): (Option<String>, Option<String>) = tx
        .query_row(
            "SELECT MIN(hash), MAX(hash) FROM code_embeddings WHERE project_id = ?1 AND path = ?2",
            key,
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(|e| e.to_string())?;
    if first != request.expected_hash || last != request.expected_hash {
        return Ok(Outcome::Conflict);
    }
    tx.execute(
        "DELETE FROM code_embeddings WHERE project_id = ?1 AND path = ?2",
        key,
    )
    .map_err(|e| e.to_string())?;
    if !request.chunks.is_empty() {
        let mut insert = tx.prepare(
            "INSERT INTO code_embeddings(project_id, path, chunk_idx, start_line, end_line, hash, vector, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)"
        ).map_err(|e| e.to_string())?;
        for chunk in &request.chunks {
            let written = insert
                .execute(params![
                    request.project_id,
                    request.path,
                    chunk.idx,
                    chunk.start_line,
                    chunk.end_line,
                    request.hash,
                    chunk.vector,
                    now
                ])
                .map_err(|e| e.to_string())?;
            if written != 1 {
                return Err("Incomplete code index insert".into());
            }
        }
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(Outcome::Committed)
}

#[tauri::command]
pub async fn replace_code_chunks(app: AppHandle, request: Replacement) -> Result<Outcome, String> {
    let path = app
        .path()
        .app_config_dir()
        .map_err(|e| e.to_string())?
        .join("orion.db");
    tauri::async_runtime::spawn_blocking(move || {
        let mut conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_WRITE)
            .map_err(|e| e.to_string())?;
        conn.busy_timeout(Duration::from_secs(5))
            .map_err(|e| e.to_string())?;
        replace(&mut conn, &request)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::types::Value;

    const SCHEMA: &str = include_str!("../migrations/0018_code_embeddings.sql");
    const OLD: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const NEW: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

    fn database() -> Connection {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch(SCHEMA).unwrap();
        db
    }

    fn request(expected: Option<&str>, hash: &str, count: usize) -> Replacement {
        let chunks = (0..count)
            .map(|idx| {
                let value = (idx + if hash == OLD { 1 } else { 10 }) as f32;
                Chunk {
                    idx,
                    start_line: idx * 12 + 1,
                    end_line: (idx + 1) * 12,
                    vector: serde_json::to_string(&value.to_le_bytes().repeat(384)).unwrap(),
                }
            })
            .collect();
        Replacement {
            project_id: "project".into(),
            path: "file.ts".into(),
            expected_hash: expected.map(str::to_owned),
            hash: Some(hash.into()),
            kind: Change::Replace,
            expected_count: count,
            chunks,
        }
    }

    fn rows(db: &Connection) -> Vec<(String, i64, i64, i64, String, Value, i64)> {
        db.prepare(
            "SELECT project_id, chunk_idx, start_line, end_line, hash, vector, updated_at
                    FROM code_embeddings ORDER BY project_id, path, chunk_idx",
        )
        .unwrap()
        .query_map([], |r| {
            Ok((
                r.get(0)?,
                r.get(1)?,
                r.get(2)?,
                r.get(3)?,
                r.get(4)?,
                r.get(5)?,
                r.get(6)?,
            ))
        })
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap()
    }

    #[test]
    fn accepts_only_a_bound_file_request_with_an_explicit_prior_state() {
        let input = serde_json::json!({
            "projectId": "project", "path": "src/sample.ts", "expectedHash": null,
            "hash": NEW, "kind": "replace", "expectedCount": 1,
            "chunks": [{"idx": 0, "startLine": 1, "endLine": 12,
                "vector": serde_json::to_string(&1f32.to_le_bytes().repeat(384)).unwrap()}]
        });
        let decoded: Replacement = serde_json::from_value(input.clone()).unwrap();
        let mut db = database();
        let result = replace(&mut db, &decoded).unwrap();
        assert_eq!(serde_json::to_value(result).unwrap(), "committed");
        for field in ["databasePath", "sql"] {
            let mut invalid = input.clone();
            invalid[field] = serde_json::json!("unexpected");
            assert!(serde_json::from_value::<Replacement>(invalid).is_err());
        }
        let mut missing = input;
        missing.as_object_mut().unwrap().remove("expectedHash");
        assert!(serde_json::from_value::<Replacement>(missing).is_err());
    }

    #[test]
    fn rolls_back_third_insert_failure_then_retries_the_entire_file() {
        let mut db = database();
        replace(&mut db, &request(None, OLD, 3)).unwrap();
        db.execute(
            "UPDATE code_embeddings SET vector = ?1 WHERE chunk_idx = 1",
            [1f32.to_le_bytes().repeat(384)],
        )
        .unwrap();
        let before = rows(&db);
        assert_eq!(before.len(), 3);
        assert!(matches!(before[1].5, Value::Blob(_)));
        db.execute_batch(
            "CREATE TEMP TRIGGER fail_third BEFORE INSERT ON code_embeddings
            WHEN NEW.chunk_idx = 2 BEGIN SELECT RAISE(ABORT, 'third insert failed'); END;",
        )
        .unwrap();
        let next = request(Some(OLD), NEW, 3);
        assert!(replace(&mut db, &next)
            .unwrap_err()
            .contains("third insert failed"));
        assert_eq!(rows(&db), before);
        db.execute_batch("DROP TRIGGER fail_third").unwrap();
        assert_eq!(replace(&mut db, &next).unwrap(), Outcome::Committed);
        let after = rows(&db);
        assert_eq!(after.len(), 3);
        for (i, row) in after.iter().enumerate() {
            assert_eq!(row.1, i as i64);
            assert_eq!(row.4, NEW);
            assert_eq!(row.5, Value::Text(next.chunks[i].vector.clone()));
        }
    }

    #[test]
    fn rejects_stale_replacements_and_clears_including_expected_absence() {
        let mut db = database();
        let initial = request(None, OLD, 3);
        replace(&mut db, &initial).unwrap();
        let current = request(Some(OLD), NEW, 2);
        replace(&mut db, &current).unwrap();
        let before = rows(&db);
        let mut clear = request(Some(OLD), OLD, 0);
        clear.hash = None;
        clear.kind = Change::Empty;
        for stale in [&initial, &current, &clear] {
            assert_eq!(replace(&mut db, stale).unwrap(), Outcome::Conflict);
            assert_eq!(rows(&db), before);
        }
        clear.expected_hash = Some(NEW.into());
        assert_eq!(replace(&mut db, &clear).unwrap(), Outcome::Committed);
        assert!(rows(&db).is_empty());
        assert_eq!(replace(&mut db, &current).unwrap(), Outcome::Conflict);
    }

    #[test]
    fn validates_identity_count_order_ranges_and_vectors_before_delete() {
        let mut db = database();
        replace(&mut db, &request(None, OLD, 3)).unwrap();
        let before = rows(&db);
        let invalid: &[fn(&mut Replacement)] = &[
            |r| r.project_id.clear(),
            |r| r.project_id = "a/b".into(),
            |r| r.path = "../file.ts".into(),
            |r| r.path = "/file.ts".into(),
            |r| r.path = "C:\\file.ts".into(),
            |r| r.path = "dir/./file.ts".into(),
            |r| r.hash = None,
            |r| r.expected_hash = Some("bad".into()),
            |r| r.expected_count += 1,
            |r| r.kind = Change::Skipped,
            |r| r.chunks[1].idx = 0,
            |r| r.chunks[1].idx = 3,
            |r| r.chunks[0].start_line = 0,
            |r| r.chunks[1].end_line = 2,
            |r| r.chunks[1].start_line = 12,
            |r| r.chunks[2].end_line = MAX_LINES + 1,
            |r| r.chunks[2].end_line = 95,
            |r| r.chunks[0].vector = "[0,1,2,3]".into(),
            |r| r.chunks[0].vector = "[256]".into(),
            |r| {
                r.chunks[0].vector =
                    serde_json::to_string(&f32::NAN.to_le_bytes().repeat(384)).unwrap()
            },
        ];
        for corrupt in invalid {
            let mut next = request(Some(OLD), NEW, 3);
            corrupt(&mut next);
            assert!(replace(&mut db, &next).is_err());
        }
        assert!(replace(&mut db, &request(Some(OLD), NEW, 0)).is_err());
        assert_eq!(rows(&db), before);
    }

    #[test]
    fn reopens_twenty_json_vectors_and_only_prunes_a_confirmed_project_removal() {
        let root = std::env::temp_dir().join(format!("orion-code-{}", ulid::Ulid::new()));
        std::fs::create_dir(&root).unwrap();
        let path = root.join("orion.db");
        let file = root.join("file.ts");
        std::fs::write(&file, "const sample = 1;").unwrap();
        let mut db = Connection::open(&path).unwrap();
        db.execute_batch(SCHEMA).unwrap();
        db.execute_batch("CREATE TABLE projects (id TEXT PRIMARY KEY, root_path TEXT NOT NULL)")
            .unwrap();
        db.execute(
            "INSERT INTO projects VALUES ('project', ?1)",
            [root.to_str().unwrap()],
        )
        .unwrap();
        let first = request(None, OLD, 20);
        replace(&mut db, &first).unwrap();
        let mut other = request(None, NEW, 1);
        other.project_id = "other".into();
        replace(&mut db, &other).unwrap();
        drop(db);
        let mut db = Connection::open_with_flags(&path, OpenFlags::SQLITE_OPEN_READ_WRITE).unwrap();
        let before = rows(&db);
        assert_eq!(before.len(), 21);
        for (idx, row) in before[1..].iter().enumerate() {
            assert_eq!(row.5, Value::Text(first.chunks[idx].vector.clone()));
        }
        let mut remove = request(Some(OLD), NEW, 0);
        remove.hash = None;
        remove.kind = Change::Removed;
        assert_eq!(replace(&mut db, &remove).unwrap(), Outcome::Unchanged);
        assert_eq!(rows(&db), before);
        std::fs::remove_file(file).unwrap();
        assert_eq!(replace(&mut db, &remove).unwrap(), Outcome::Committed);
        assert_eq!(rows(&db), before[..1]);
        drop(db);
        std::fs::remove_file(path).unwrap();
        std::fs::remove_dir(root).unwrap();
    }
}
