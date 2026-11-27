use base64::{engine::general_purpose::STANDARD, Engine};
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    path::{Path, PathBuf},
    sync::Arc,
    time::Duration,
};
use tauri::Manager;
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    net::{TcpListener, TcpStream},
    sync::{OnceCell, Semaphore},
};

const HTML_LIMIT: usize = 25 * 1024 * 1024;
const IMAGE_LIMIT: usize = 20 * 1024 * 1024;
static PREVIEW: OnceCell<Preview> = OnceCell::const_new();

struct Preview {
    address: std::net::SocketAddr,
    token: String,
}

#[derive(Deserialize)]
pub struct SiteImage {
    name: String,
    base64: String,
}

#[derive(Serialize)]
pub struct SitePreview {
    path: String,
    url: String,
}

fn root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("rosie-sites"))
}

fn valid_id(id: &str) -> bool {
    id.parse::<ulid::Ulid>().is_ok() && id.len() == 26
}

fn media_type(name: &str) -> Option<&'static str> {
    let (stem, ext) = name.split_once('.')?;
    if !matches!(stem, "art-1" | "art-2" | "art-3" | "art-4") {
        return None;
    }
    match ext {
        "png" => Some("image/png"),
        "jpg" => Some("image/jpeg"),
        "webp" => Some("image/webp"),
        "gif" => Some("image/gif"),
        _ => None,
    }
}

#[tauri::command]
pub async fn rosie_site_save(
    app: tauri::AppHandle,
    id: String,
    html: String,
    images: Vec<SiteImage>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || save_site(&root(&app)?, &id, html, images))
        .await
        .map_err(|e| e.to_string())?
}

fn save_site(root: &Path, id: &str, html: String, images: Vec<SiteImage>) -> Result<(), String> {
    use std::{collections::BTreeMap, fs, io::Write};

    if !valid_id(id) || html.len() > HTML_LIMIT || images.len() > 4 {
        return Err("Invalid website package.".into());
    }
    let mut files = BTreeMap::from([("index.html".to_string(), html.into_bytes())]);
    for image in images {
        if media_type(&image.name).is_none() || image.base64.len() > IMAGE_LIMIT.div_ceil(3) * 4 {
            return Err("Invalid website image.".into());
        }
        let bytes = STANDARD.decode(image.base64).map_err(|e| e.to_string())?;
        if bytes.len() > IMAGE_LIMIT || files.insert(image.name, bytes).is_some() {
            return Err("Website image is too large or has a duplicate name.".into());
        }
    }
    fs::create_dir_all(root).map_err(|e| e.to_string())?;
    let lock = fs::OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(false)
        .open(root.join(".publishing.lock"))
        .map_err(|e| e.to_string())?;
    lock.try_lock().map_err(|_| "Another website is being saved. Resume after it finishes.")?;

    let path = root.join(id);
    match fs::symlink_metadata(&path) {
        Ok(directory) => {
            let matches = directory.is_dir()
                && fs::read_dir(&path).map_err(|e| e.to_string())?.count() == files.len()
                && files.iter().all(|(name, expected)| {
                    let file = path.join(name);
                    fs::symlink_metadata(&file).is_ok_and(|meta| {
                        meta.is_file() && meta.len() == expected.len() as u64
                    }) && fs::read(file).is_ok_and(|actual| actual == *expected)
                });
            return if matches { Ok(()) } else { Err("The saved website differs. Its files were kept.".into()) };
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => return Err(e.to_string()),
    }

    let stage = root.join(format!(".{id}.building"));
    match fs::remove_dir_all(&stage) {
        Ok(()) => {}
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => return Err(e.to_string()),
    }
    fs::create_dir(&stage).map_err(|e| e.to_string())?;
    let result = (|| {
        for (name, bytes) in files {
            let mut file = fs::File::create_new(stage.join(name))?;
            file.write_all(&bytes)?;
            file.sync_all()?;
        }
        fs::rename(&stage, path)
    })();
    if result.is_err() {
        let _ = fs::remove_dir_all(stage);
    }
    result.map_err(|e| e.to_string())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RevisionBase {
    path: String,
    html: String,
    document: String,
    site_hash: String,
    design_hash: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RevisionEdit {
    site_hash: String,
    design_hash: String,
    html: String,
    document: String,
}

fn hash(value: &str) -> String {
    format!("{:x}", Sha256::digest(value.as_bytes()))
}

fn website_path(root: &Path, id: &str) -> Result<PathBuf, String> {
    if !valid_id(id) {
        return Err("Invalid website identity.".into());
    }
    let path = root.join(id).join("index.html");
    if path.canonicalize().ok().as_ref() != Some(&path) || !path.is_file() {
        return Err("The website files could not be found.".into());
    }
    Ok(path)
}

fn read_text(path: &Path) -> Result<String, String> {
    use std::io::Read;
    let mut file = std::fs::File::open(path)
        .map_err(|e| e.to_string())?
        .take(HTML_LIMIT as u64 + 1);
    let mut text = String::new();
    file.read_to_string(&mut text).map_err(|e| e.to_string())?;
    if text.len() > HTML_LIMIT {
        return Err("Website exceeds the preview size limit.".into());
    }
    Ok(text)
}

fn revision_db(app: &tauri::AppHandle) -> Result<Connection, String> {
    let db = crate::xdesign_history::open(crate::xdesign_history::database_path(app)?)?;
    revision_schema(&db)?;
    Ok(db)
}

fn revision_schema(db: &Connection) -> Result<(), String> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS rosie_site_revisions (
        job_id TEXT PRIMARY KEY, site_id TEXT NOT NULL, project_id TEXT NOT NULL,
        before_hash TEXT NOT NULL, after_hash TEXT NOT NULL, pending_html TEXT
    ); CREATE UNIQUE INDEX IF NOT EXISTS rosie_site_pending
        ON rosie_site_revisions(site_id) WHERE pending_html IS NOT NULL;",
    )
    .map_err(|e| e.to_string())
}

fn publish_revision(db: &mut Connection, root: &Path, site: &str) -> Result<(), String> {
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|e| e.to_string())?;
    let pending: Option<(String, String, String, String)> = tx.query_row(
        "SELECT job_id,before_hash,after_hash,pending_html FROM rosie_site_revisions WHERE site_id=?1 AND pending_html IS NOT NULL",
        [site], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
    ).optional().map_err(|e| e.to_string())?;
    if let Some((job, before, after, html)) = pending {
        let path = website_path(root, site)?;
        let live = hash(&read_text(&path)?);
        if live != after {
            if live != before {
                return Err(format!("Orion’s website changed on disk while publishing. Preserve your edit and restore the prior index.html from the revision snapshot {job} to resume."));
            }
            photocraft_format::atomic_write(&path, html.as_bytes()).map_err(|e| e.to_string())?;
        }
        tx.execute(
            "UPDATE rosie_site_revisions SET pending_html=NULL WHERE job_id=?1",
            [job],
        )
        .map_err(|e| e.to_string())?;
    }
    tx.commit().map_err(|e| e.to_string())
}

fn saved_document(db: &Connection, project: &str) -> Result<String, String> {
    if !valid_id(project) {
        return Err("Invalid XDesign project identity.".into());
    }
    db.query_row(
        "SELECT value FROM app_state WHERE key=?1",
        [format!("xdesign.project.{project}")],
        |row| row.get(0),
    )
    .map_err(|_| "The original XDesign project could not be found.".into())
}

#[derive(Serialize)]
pub struct LinkedSiteArtifacts {
    path: Option<String>,
    html: Option<String>,
    images: std::collections::BTreeMap<String, String>,
}

#[tauri::command]
pub async fn rosie_site_linked_artifacts(
    app: tauri::AppHandle,
    site: String,
    images: Vec<String>,
) -> Result<LinkedSiteArtifacts, String> {
    if !valid_id(&site) || images.len() > 4 || images.iter().any(|name| media_type(name).is_none()) {
        return Err("Invalid linked website or image.".into());
    }
    let root = root(&app)?;
    let mut result = LinkedSiteArtifacts { path: None, html: None, images: Default::default() };
    if let Ok(root) = root.canonicalize() {
        if let Ok(path) = website_path(&root, &site) {
            result.html = Some(read_text(&path)?);
            result.path = Some(path.to_string_lossy().into_owned());
        }
        for name in images {
            if let Some(bytes) = read_file(&root, &site, &name, IMAGE_LIMIT).await {
                let kind = media_type(&name).unwrap();
                // Website builds fingerprint the serialized data URL.
                let value = format!("\"data:{kind};base64,{}\"", STANDARD.encode(bytes));
                result.images.insert(name, hash(&value));
            }
        }
    }
    Ok(result)
}

#[tauri::command]
pub async fn rosie_site_revision_base(
    app: tauri::AppHandle,
    site: String,
    project: String,
) -> Result<RevisionBase, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = root(&app)?.canonicalize().map_err(|e| e.to_string())?;
        let path = website_path(&root, &site)?;
        let db = revision_db(&app)?;
        let html = read_text(&path)?;
        let document = saved_document(&db, &project)?;
        Ok(RevisionBase {
            path: path.to_string_lossy().into_owned(),
            site_hash: hash(&html),
            design_hash: hash(&document),
            html,
            document,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

fn snapshot_website(root: &Path, original: &Path, job: &str, html: &str) -> Result<(), String> {
    let directory = root.join(job);
    if directory.exists() {
        // An interrupted attempt may have already saved the prior files.
        let path = website_path(root, job)?;
        if read_text(&path)? != html {
            return Err("This revision snapshot belongs to a different website version.".into());
        }
        return Ok(());
    }
    let stage = root.join(format!(".revision-{}", ulid::Ulid::new()));
    std::fs::create_dir(&stage).map_err(|e| e.to_string())?;
    let result = (|| {
        photocraft_format::atomic_write(&stage.join("index.html"), html.as_bytes())
            .map_err(|e| e.to_string())?;
        for entry in std::fs::read_dir(original).map_err(|e| e.to_string())? {
            let entry = entry.map_err(|e| e.to_string())?;
            if entry.file_name().to_str().and_then(media_type).is_some() {
                crate::fs_ops::copy_regular_file(
                    &entry.path(),
                    &stage.join(entry.file_name()),
                    IMAGE_LIMIT as u64,
                )?;
            }
        }
        std::fs::rename(&stage, directory).map_err(|e| e.to_string())
    })();
    if result.is_err() {
        let _ = std::fs::remove_dir_all(stage);
    }
    result
}

fn commit_revision(
    db: &mut Connection,
    root: &Path,
    site: &str,
    project: &str,
    job: &str,
    edit: RevisionEdit,
) -> Result<(), String> {
    let path = website_path(root, site)?;
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|e| e.to_string())?;
    let existing: Option<(String, String)> = tx
        .query_row(
            "SELECT site_id,project_id FROM rosie_site_revisions WHERE job_id=?1",
            [job],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    if let Some((prior_site, prior_project)) = existing {
        if prior_site != site || prior_project != project {
            return Err("This revision targets a different project.".into());
        }
    } else {
        let before = read_text(&path)?;
        let document = saved_document(&tx, project)?;
        if hash(&before) != edit.site_hash || hash(&document) != edit.design_hash {
            return Err("The website or design changed during the revision. Start a new revision from the current version.".into());
        }
        let doc: serde_json::Value = serde_json::from_str(&document).map_err(|e| e.to_string())?;
        let boards = doc
            .pointer("/infinity/boards")
            .and_then(|value| value.as_array());
        let matches = boards.is_some_and(|boards| {
            boards.iter().any(|board| {
                board["kind"] == "fx"
                    && board["id"].as_str().is_some_and(|id| {
                        valid_id(id) && before.contains(&format!("data-orion-fx-board=\"{id}\""))
                    })
            })
        });
        if !matches {
            return Err("The Orion website does not belong to this XDesign project.".into());
        }
        if edit.html.len() > HTML_LIMIT {
            return Err("Revised website exceeds the preview size limit.".into());
        }
        crate::xdesign_history::validate(&edit.document)?;
        crate::xdesign_history::insert_named(
            &tx,
            project,
            &document,
            "Before Rosie website revision",
            crate::xdesign_history::now(),
        )?;
        tx.execute(
            "UPDATE app_state SET value=?2 WHERE key=?1",
            params![format!("xdesign.project.{project}"), edit.document],
        )
        .map_err(|e| e.to_string())?;
        tx.execute(
            "INSERT INTO rosie_site_revisions VALUES (?1,?2,?3,?4,?5,?6)",
            params![
                job,
                site,
                project,
                edit.site_hash,
                hash(&edit.html),
                edit.html
            ],
        )
        .map_err(|e| e.to_string())?;
        snapshot_website(
            root,
            path.parent().ok_or("Missing website directory")?,
            job,
            &before,
        )?;
    }
    tx.commit().map_err(|e| e.to_string())?;
    publish_revision(db, root, site)
}

#[tauri::command]
pub async fn rosie_site_revision_commit(
    app: tauri::AppHandle,
    site: String,
    project: String,
    job: String,
    edit: RevisionEdit,
) -> Result<(), String> {
    if ![&site, &project, &job].iter().all(|id| valid_id(id)) || job == site {
        return Err("Invalid website revision identity.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let root = root(&app)?.canonicalize().map_err(|e| e.to_string())?;
        commit_revision(&mut revision_db(&app)?, &root, &site, &project, &job, edit)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn rosie_site_revision_recover(
    app: tauri::AppHandle,
    site: String,
    project: String,
    job: String,
) -> Result<bool, String> {
    if ![&site, &project, &job].iter().all(|id| valid_id(id)) {
        return Err("Invalid website revision identity.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let mut db = revision_db(&app)?;
        let receipt: Option<bool> = db.query_row(
            "SELECT pending_html IS NOT NULL FROM rosie_site_revisions WHERE job_id=?1 AND site_id=?2 AND project_id=?3",
            params![job,site,project], |row| row.get(0),
        ).optional().map_err(|e| e.to_string())?;
        if receipt == Some(true) {
            let root = root(&app)?.canonicalize().map_err(|e| e.to_string())?;
            publish_revision(&mut db, &root, &site)?;
        }
        Ok(receipt.is_some())
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn rosie_site_preview(app: tauri::AppHandle, id: String) -> Result<SitePreview, String> {
    let root = root(&app)?;
    if !valid_id(&id) || !root.join(&id).join("index.html").is_file() {
        return Err("The website files could not be found.".into());
    }
    let path = root.join(&id);
    let preview = PREVIEW.get_or_try_init(|| start(root)).await?;
    Ok(SitePreview {
        path: path.to_string_lossy().into_owned(),
        url: format!("http://{}/{}/{}/", preview.address, preview.token, id),
    })
}

async fn start(root: PathBuf) -> Result<Preview, String> {
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| e.to_string())?;
    let address = listener.local_addr().map_err(|e| e.to_string())?;
    let mut token = [0u8; 24];
    getrandom::getrandom(&mut token).map_err(|e| e.to_string())?;
    let token = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(token);
    let state = Arc::new((root, address.to_string(), token.clone(), Semaphore::new(12)));
    tauri::async_runtime::spawn(async move {
        while let Ok((mut stream, _)) = listener.accept().await {
            let state = Arc::clone(&state);
            tauri::async_runtime::spawn(async move {
                let Ok(_permit) = state.3.try_acquire() else {
                    return;
                };
                let _ = tokio::time::timeout(
                    Duration::from_secs(8),
                    respond(&mut stream, &state.0, &state.1, &state.2),
                )
                .await;
            });
        }
    });
    Ok(Preview { address, token })
}

async fn respond(
    stream: &mut TcpStream,
    root: &Path,
    host: &str,
    token: &str,
) -> std::io::Result<()> {
    // All requests are private, flat, bounded, read-only files. Require the
    // actual loopback host to prevent browser DNS rebinding to a local preview.
    use tokio::io::AsyncReadExt;
    let mut lines = BufReader::new((&mut *stream).take(8192)).lines();
    let Some(request) = lines.next_line().await? else {
        return Ok(());
    };
    let mut host_ok = false;
    let mut headers_complete = false;
    while let Some(line) = lines.next_line().await? {
        if line.is_empty() {
            headers_complete = true;
            break;
        }
        if let Some((name, value)) = line.split_once(':') {
            if name.eq_ignore_ascii_case("host") {
                host_ok = value.trim() == host;
            }
        }
    }
    let mut request = request.split_whitespace();
    let method = request.next();
    let route = request
        .next()
        .and_then(|path| path.strip_prefix('/'))
        .unwrap_or("");
    let mut parts = route.split('/');
    let site = parts.next() == Some(token)
        && host_ok
        && headers_complete
        && matches!(method, Some("GET" | "HEAD"));
    let file = match (site, parts.next(), parts.next(), parts.next()) {
        (true, Some(id), Some(name), None) if valid_id(id) => {
            let name = if name.is_empty() { "index.html" } else { name };
            let kind = if name == "index.html" {
                Some("text/html; charset=utf-8")
            } else {
                media_type(name)
            };
            match kind {
                Some(kind) => read_file(
                    root,
                    id,
                    name,
                    if name == "index.html" {
                        HTML_LIMIT
                    } else {
                        IMAGE_LIMIT
                    },
                )
                .await
                .map(|bytes| (kind, bytes)),
                None => None,
            }
        }
        _ => None,
    };
    let (status, kind, body) = match file {
        Some((kind, body)) => ("200 OK", kind, body),
        None => (
            "404 Not Found",
            "text/plain; charset=utf-8",
            b"Preview file not found.".to_vec(),
        ),
    };
    let header = format!("HTTP/1.1 {status}\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nConnection: close\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nX-Content-Type-Options: nosniff\r\nContent-Security-Policy: default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'\r\n\r\n", body.len());
    stream.write_all(header.as_bytes()).await?;
    if method != Some("HEAD") {
        stream.write_all(&body).await?;
    }
    Ok(())
}

async fn read_file(root: &Path, id: &str, name: &str, limit: usize) -> Option<Vec<u8>> {
    use tokio::io::AsyncReadExt;
    let root = tokio::fs::canonicalize(root).await.ok()?;
    let expected = root.join(id).join(name);
    let actual = tokio::fs::canonicalize(&expected).await.ok()?;
    if actual != expected || !tokio::fs::metadata(&actual).await.ok()?.is_file() {
        return None;
    }
    let mut file = tokio::fs::File::open(actual)
        .await
        .ok()?
        .take(limit as u64 + 1);
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes).await.ok()?;
    (bytes.len() <= limit).then_some(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn website_publish_recovers_staging_and_retries_without_replacing_edits() {
        let dir = std::env::temp_dir().join(format!("rosie-build-test-{}", ulid::Ulid::new()));
        let id = ulid::Ulid::new().to_string();
        let staging = dir.join(format!(".{id}.building"));
        std::fs::create_dir_all(&staging).unwrap();
        std::fs::write(staging.join("partial"), "abandoned write").unwrap();
        let images = || vec![SiteImage {
            name: "art-1.png".into(),
            base64: STANDARD.encode([1, 2, 3]),
        }];
        let html = || "<main>First draft</main>".to_string();
        save_site(&dir, &id, html(), images()).unwrap();
        assert!(!staging.exists());
        save_site(&dir, &id, html(), images()).unwrap();
        let out = dir.join(&id);
        assert_eq!(std::fs::read(out.join("art-1.png")).unwrap(), [1, 2, 3]);
        std::fs::write(out.join("index.html"), "Edited later").unwrap();
        assert!(save_site(&dir, &id, html(), images()).is_err());
        assert_eq!(std::fs::read_to_string(out.join("index.html")).unwrap(), "Edited later");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn website_revision_keeps_a_checkpoint_and_can_finish_an_interrupted_publish() {
        let dir = std::env::temp_dir().join(format!("rosie-revision-test-{}", ulid::Ulid::new()));
        std::fs::create_dir(&dir).unwrap();
        let root = dir.canonicalize().unwrap();
        let site = ulid::Ulid::new().to_string();
        let project = ulid::Ulid::new().to_string();
        let board = ulid::Ulid::new().to_string();
        let job = ulid::Ulid::new().to_string();
        let original = root.join(&site);
        let path = original.join("index.html");
        let before = format!("<section data-orion-fx-board=\"{board}\">Before</section>");
        let after = before.replace("Before", "After");
        let doc = serde_json::json!({
            "pages": [], "activePageId": "p",
            "infinity": { "boards": [{ "kind": "fx", "id": board }] }, "motion": 1
        })
        .to_string();
        let next = doc.replace("\"motion\":1", "\"motion\":0.5");
        std::fs::create_dir(&original).unwrap();
        std::fs::write(&path, &before).unwrap();
        std::fs::write(original.join("art-1.png"), [1, 2, 3]).unwrap();

        let db_path = root.join("test.db");
        let db = Connection::open(&db_path).unwrap();
        db.execute_batch("CREATE TABLE app_state (key TEXT PRIMARY KEY, value TEXT NOT NULL);")
            .unwrap();
        db.execute(
            "INSERT INTO app_state VALUES (?1,?2)",
            params![format!("xdesign.project.{project}"), doc],
        )
        .unwrap();
        drop(db);
        let mut db = crate::xdesign_history::open(db_path.clone()).unwrap();
        revision_schema(&db).unwrap();

        let edit = |before: &str| RevisionEdit {
            site_hash: hash(before),
            design_hash: hash(&doc),
            html: after.clone(),
            document: next.clone(),
        };
        assert!(commit_revision(&mut db, &root, &site, &project, &job, edit("outdated")).is_err());
        assert!(!root.join(&job).exists());
        assert_eq!(saved_document(&db, &project).unwrap(), doc);
        commit_revision(&mut db, &root, &site, &project, &job, edit(&before)).unwrap();
        commit_revision(&mut db, &root, &site, &project, &job, edit(&before)).unwrap();

        assert_eq!(read_text(&path).unwrap(), after);
        assert_eq!(
            read_text(&root.join(&job).join("index.html")).unwrap(),
            before
        );
        assert_eq!(
            std::fs::read(root.join(&job).join("art-1.png")).unwrap(),
            [1, 2, 3]
        );
        assert_eq!(saved_document(&db, &project).unwrap(), next);
        let checkpoints = db
            .prepare("SELECT document FROM xdesign_checkpoints")
            .unwrap()
            .query_map([], |row| row.get::<_, String>(0))
            .unwrap()
            .collect::<Result<Vec<_>, _>>()
            .unwrap();
        assert_eq!(checkpoints, vec![doc]);

        // Replay the persisted publication from a freshly opened database.
        db.execute(
            "UPDATE rosie_site_revisions SET pending_html=?2 WHERE job_id=?1",
            params![job, after],
        )
        .unwrap();
        std::fs::write(&path, "local author edit").unwrap();
        drop(db);
        let mut db = crate::xdesign_history::open(db_path).unwrap();
        assert!(publish_revision(&mut db, &root, &site).is_err());
        assert_eq!(read_text(&path).unwrap(), "local author edit");
        std::fs::write(&path, &before).unwrap();
        publish_revision(&mut db, &root, &site).unwrap();
        assert_eq!(read_text(&path).unwrap(), after);
        assert!(db
            .query_row(
                "SELECT pending_html IS NULL FROM rosie_site_revisions",
                [],
                |row| row.get::<_, bool>(0)
            )
            .unwrap());
        std::fs::remove_dir_all(dir).unwrap();
    }
}
