//! Symbol discovery and excerpts are modes of Read. Glob and Grep stay path-only.
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::io::Read;
use std::path::Path;

const MAX_LINES: usize = 25;
const RESPONSE_BYTES: usize = 8192;
const MAX_MATCHES: usize = 8;
const MAX_SOURCE_BYTES: usize = 16 * 1024 * 1024;
const PROJECT_BYTES: usize = 128 * 1024 * 1024;
const PROJECT_ENTRIES: usize = 40_000;
const PROJECT_DEPTH: usize = 12;

pub(crate) fn extended(args: &Value) -> bool {
    ["symbol", "startLine", "lineCount", "byteOffset", "revision"]
        .iter()
        .any(|key| args.get(key).is_some())
}

pub(crate) fn read(root: &Path, args: &Value) -> Result<Value, String> {
    crate::rosie_code::verify_root(root)?;
    if root.parent().is_none() {
        return Err("Choose a project folder.".into());
    }
    if let Some(symbol) = args.get("symbol") {
        if args.as_object().is_none_or(|map| map.len() != 1) {
            return Err(
                "Look up a symbol by itself, then read the matching path and startLine.".into(),
            );
        }
        return lookup(root, symbol.as_str().ok_or("Provide an exact identifier.")?);
    }
    let path = crate::rosie_code::file_path(
        root,
        args["path"]
            .as_str()
            .ok_or("Provide a project-relative path.")?,
    )?;
    if !extended(args) {
        return super::read_tool_file(&path).map(Value::String);
    }
    let start = number(args, "startLine", None)?;
    let count = number(args, "lineCount", Some(MAX_LINES))?;
    if start == 0 || count == 0 || count > MAX_LINES {
        return Err(format!(
            "Use a one-based startLine and 1 to {MAX_LINES} lines."
        ));
    }
    if args.get("byteOffset").is_some() && args.get("revision").is_none() {
        return Err("Provide the original revision to continue reading.".into());
    }
    let offset = number(args, "byteOffset", Some(0))?;
    let mut remaining = MAX_SOURCE_BYTES;
    let text = snapshot(&path, &mut remaining)?;
    let revision = digest(&text);
    if args
        .get("revision")
        .is_some_and(|expected| expected.as_str() != Some(&revision))
    {
        return Err("Stale revision. Look up the symbol or read the first range again.".into());
    }
    excerpt(&text, &revision, start, count, offset)
}

fn number(args: &Value, key: &str, default: Option<usize>) -> Result<usize, String> {
    match args.get(key) {
        Some(v) => v.as_u64().and_then(|v| usize::try_from(v).ok()),
        None => default,
    }
    .ok_or_else(|| format!("Provide an integer {key}."))
}

fn snapshot(path: &Path, remaining: &mut usize) -> Result<String, String> {
    let limit = MAX_SOURCE_BYTES.min(*remaining);
    let meta = path.symlink_metadata().map_err(|e| e.to_string())?;
    if !meta.is_file() {
        return Err("Only regular files can be read".into());
    }
    if meta.len() > limit as u64 {
        return Err("File exceeds the source snapshot limit.".into());
    }
    let file = std::fs::File::open(path).map_err(|e| e.to_string())?;
    if !file.metadata().map_err(|e| e.to_string())?.is_file() {
        return Err("Only regular files can be read".into());
    }
    // Invalid UTF-8 and binary files consume the scan allowance too.
    let mut bytes = Vec::new();
    let read = file.take(limit as u64 + 1).read_to_end(&mut bytes);
    *remaining = remaining.saturating_sub(bytes.len());
    read.map_err(|e| e.to_string())?;
    let error = "Choose a UTF-8 source file within the snapshot limit.";
    if bytes.len() > limit || bytes.contains(&0) {
        return Err(error.into());
    }
    String::from_utf8(bytes).map_err(|_| error.into())
}

fn digest(text: &str) -> String {
    format!("{:x}", Sha256::digest(text.as_bytes()))
}

fn excerpt(
    text: &str,
    revision: &str,
    start: usize,
    count: usize,
    offset: usize,
) -> Result<Value, String> {
    // Keep CRLFs, and count escaped characters so even the serialized result fits.
    let mut remaining = RESPONSE_BYTES - 512;
    let mut content = String::new();
    let mut next = Value::Null;
    let mut end = None;
    for (idx, line) in text.split_inclusive('\n').enumerate().skip(start - 1) {
        let number = idx + 1;
        let from = if number == start { offset } else { 0 };
        if from >= line.len() || !line.is_char_boundary(from) {
            return Err("Use the byteOffset from the previous range.".into());
        }
        let mut to = from;
        if number - start < count {
            for ch in line[from..].chars() {
                let cost = match ch {
                    '"' | '\\' | '\n' | '\r' | '\t' => 2,
                    c if c < ' ' => 6,
                    _ => ch.len_utf8(),
                };
                if remaining < cost {
                    break;
                }
                remaining -= cost;
                to += ch.len_utf8();
            }
        }
        if to > from {
            end = Some(number);
            content.push_str(&line[from..to]);
        }
        if to < line.len() {
            next = json!({"startLine": number, "byteOffset": to, "lineCount": count, "revision": revision});
            break;
        }
    }
    if end.is_none() && offset != 0 {
        return Err("The continuation is past the end of this file.".into());
    }
    Ok(json!({
        "content": content, "startLine": end.map(|_| start), "endLine": end,
        "byteOffset": offset, "revision": revision, "truncated": !next.is_null(), "next": next,
    }))
}

fn ident(c: char) -> bool {
    c.is_alphanumeric() || matches!(c, '_' | '$')
}

fn definition(prefix: &str, rust: bool) -> bool {
    let mut words = prefix.trim().trim_end_matches('*').split_whitespace().rev();
    let Some(keyword) = words.next() else {
        return false;
    };
    if rust {
        matches!(
            keyword,
            "fn" | "struct"
                | "enum"
                | "const"
                | "trait"
                | "mod"
                | "static"
                | "type"
                | "union"
                | "macro_rules!"
        ) && words.all(|w| {
            w == "pub"
                || w.starts_with("pub(")
                || matches!(w, "async" | "unsafe" | "const" | "extern")
        })
    } else {
        matches!(
            keyword,
            "function"
                | "class"
                | "const"
                | "let"
                | "var"
                | "interface"
                | "type"
                | "enum"
                | "namespace"
        ) && words.all(|w| {
            matches!(
                w,
                "export" | "async" | "default" | "declare" | "abstract" | "const"
            )
        })
    }
}

#[derive(Default)]
struct Matches {
    items: Vec<Value>,
    count: usize,
    bytes: usize,
}

impl Matches {
    fn add(&mut self, path: &str, line: usize, text: &str, revision: &str, kind: &str) {
        self.count += 1;
        if self.items.len() >= MAX_MATCHES {
            return;
        }
        let item = json!({
            "kind": kind, "path": path, "line": line, "revision": revision,
            "declaration": &text[..text.floor_char_boundary(320)],
        });
        let size = item.to_string().len() + 1;
        if self.bytes + size <= RESPONSE_BYTES - 256 {
            self.bytes += size;
            self.items.push(item);
        }
    }
}

fn lookup(root: &Path, symbol: &str) -> Result<Value, String> {
    if symbol.is_empty()
        || symbol.len() > 128
        || !symbol.chars().all(ident)
        || symbol.starts_with(char::is_numeric)
    {
        return Err("Provide one exact identifier, without a path or pattern.".into());
    }
    let mut definitions = Matches::default();
    let mut references = Matches::default();
    let mut incomplete = false;
    let mut remaining = PROJECT_BYTES;
    let walker = walkdir::WalkDir::new(root)
        .max_depth(PROJECT_DEPTH)
        .sort_by_file_name()
        .into_iter()
        .filter_entry(|entry| {
            !entry.file_type().is_dir()
                || entry.depth() == 0
                || !matches!(
                    entry.file_name().to_str(),
                    Some(
                        ".git"
                            | "node_modules"
                            | "target"
                            | "dist"
                            | "build"
                            | ".next"
                            | ".turbo"
                            | ".cache"
                            | ".venv"
                            | "__pycache__"
                            | "vendor"
                    )
                )
        });
    for (index, entry) in walker.enumerate() {
        if index >= PROJECT_ENTRIES || remaining == 0 {
            incomplete = true;
            break;
        }
        let Ok(entry) = entry else {
            incomplete = true;
            continue;
        };
        if !entry.file_type().is_file() {
            incomplete |= entry.file_type().is_dir() && entry.depth() == PROJECT_DEPTH;
            continue;
        }
        let path = entry.path();
        let ext = path.extension().and_then(|s| s.to_str()).unwrap_or("");
        if !matches!(
            ext,
            "ts" | "tsx"
                | "rs"
                | "js"
                | "jsx"
                | "mjs"
                | "py"
                | "go"
                | "swift"
                | "c"
                | "h"
                | "cpp"
                | "java"
        ) {
            continue;
        }
        let Some(rel) = path.strip_prefix(root).ok().and_then(Path::to_str) else {
            continue;
        };
        let Ok(text) = snapshot(path, &mut remaining) else {
            incomplete = true;
            continue;
        };
        if !text.contains(symbol) {
            continue;
        }
        let mut revision = None;
        for (i, line) in text.lines().enumerate() {
            let Some((pos, _)) = line.match_indices(symbol).find(|(pos, _)| {
                !line[..*pos].ends_with(ident) && !line[*pos + symbol.len()..].starts_with(ident)
            }) else {
                continue;
            };
            let is_def =
                matches!(ext, "ts" | "tsx" | "rs") && definition(&line[..pos], ext == "rs");
            let (matches, kind) = if is_def {
                (&mut definitions, "definition")
            } else {
                (&mut references, "text")
            };
            if matches.items.len() == MAX_MATCHES {
                matches.count += 1;
                continue;
            }
            let start = line.ceil_char_boundary(pos.saturating_sub(96));
            matches.add(
                rel,
                i + 1,
                line[start..].trim(),
                revision.get_or_insert_with(|| digest(&text)),
                kind,
            );
        }
    }
    let matches = if definitions.count > 0 {
        definitions
    } else {
        references
    };
    Ok(json!({
        "ambiguous": matches.count > 1, "total": matches.count, "incomplete": incomplete,
        "truncated": matches.count > matches.items.len(), "matches": matches.items,
    }))
}
