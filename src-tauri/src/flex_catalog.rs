//! Read the label directory only. No preset, index or sample payloads are
//! opened, and archive names are never used as paths.
use serde::Serialize;
use std::io::{self, Read};
use std::path::{Path, PathBuf};

const MAX_ENTRIES: u32 = 65_536;
const MAX_LABELS: usize = 8192;
const DIRECTORY_LIMIT: u64 = 8 * 1024 * 1024;

#[derive(Serialize)]
pub struct Pack {
    pack: String,
    presets: Vec<String>,
}

fn label(s: &str) -> bool {
    !s.is_empty()
        && s.chars().count() <= 160
        && !s.starts_with('.')
        && !s.contains("..")
        && s.chars()
            .all(|c| c.is_alphanumeric() || " _+()-'.".contains(c))
}

fn number(stream: &mut impl Read) -> io::Result<u32> {
    let mut bytes = [0; 4];
    stream.read_exact(&mut bytes)?;
    Ok(u32::from_be_bytes(bytes))
}

fn directory(mut stream: impl Read, file_size: u64, limit: usize) -> io::Result<Vec<String>> {
    let malformed = || io::Error::new(io::ErrorKind::InvalidData, "Invalid pack directory");
    if number(&mut stream)? != 2 {
        return Err(malformed());
    }
    let count = number(&mut stream)?;
    if count > MAX_ENTRIES {
        return Err(malformed());
    }
    let mut labels = Vec::new();
    let mut name = [0; 1024];
    let mut bytes = 8;
    let mut first = file_size.min(DIRECTORY_LIMIT);
    for _ in 0..count {
        if first < bytes + 4 {
            return Err(malformed());
        }
        let size = number(&mut stream)? as usize;
        bytes += size as u64 + 20;
        if !(2..=name.len()).contains(&size) || bytes > first {
            return Err(malformed());
        }
        stream.read_exact(&mut name[..size])?;
        if name[size - 1] != 0 {
            return Err(malformed());
        }
        let mut word = [0; 8];
        stream.read_exact(&mut word)?;
        let offset = u64::from_be_bytes(word);
        stream.read_exact(&mut word)?;
        let len = u64::from_be_bytes(word);
        if offset < bytes || offset > file_size || len > file_size - offset {
            return Err(malformed());
        }
        first = first.min(offset);
        if labels.len() < limit {
            if let Some(preset) = std::str::from_utf8(&name[..size - 1])
                .ok()
                .and_then(|text| text.strip_suffix(".flexpreset"))
                .filter(|s| label(s))
            {
                labels.push(preset.to_owned());
            }
        }
    }
    labels.sort_unstable();
    labels.dedup();
    Ok(labels)
}

fn packs(root: &Path) -> Vec<Pack> {
    let Some(entries) = root.read_dir().ok() else {
        return Vec::new();
    };
    let mut result = Vec::new();
    let mut remaining = MAX_LABELS;
    for entry in entries.flatten().take(512) {
        if remaining == 0 || result.len() >= 128 {
            break;
        }
        let path = entry.path();
        if path.extension().and_then(|s| s.to_str()) != Some("flexpack")
            || !entry.file_type().is_ok_and(|t| t.is_file())
        {
            continue;
        }
        let Some(pack) = path
            .file_stem()
            .and_then(|s| s.to_str())
            .filter(|s| label(s))
        else {
            continue;
        };
        let Ok(file) = std::fs::File::open(path.as_path()) else {
            continue;
        };
        let Ok(metadata) = file.metadata() else {
            continue;
        };
        let Ok(presets) = directory(file, metadata.len(), remaining) else {
            continue;
        };
        if presets.is_empty() {
            continue;
        }
        remaining -= presets.len();
        result.push(Pack {
            pack: pack.to_owned(),
            presets,
        });
    }
    result.sort_by(|a, b| a.pack.cmp(&b.pack));
    result
}

fn installed() -> Vec<Pack> {
    let Ok(entries) = std::fs::read_dir("/Applications") else {
        return Vec::new();
    };
    let mut paths: Vec<PathBuf> = entries
        .flatten()
        .filter(|entry| entry.file_type().is_ok_and(|t| t.is_dir()))
        .filter(|entry| {
            entry
                .file_name()
                .to_str()
                .is_some_and(|s| s.starts_with("FL Studio") && s.ends_with(".app"))
        })
        .map(|entry| {
            entry
                .path()
                .join("Contents/Resources/FL/Data/Patches/Packs/FLEX/Packs")
        })
        .filter(|path| path.is_dir())
        .collect();
    paths.sort_unstable();
    paths.pop().map_or_else(Vec::new, |base| packs(&base))
}

#[tauri::command]
pub async fn daw_flex_catalog() -> Result<Vec<Pack>, String> {
    tauri::async_runtime::spawn_blocking(installed)
        .await
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_visible_preset_labels_leave_the_directory() {
        let names = [
            "Keys.flexpreset",
            "../Escape.flexpreset",
            "Loop.flac",
            "A 2.flexpreset",
        ];
        let size = 8 + names.iter().map(|s| s.len() + 21).sum::<usize>();
        let mut data = vec![0, 0, 0, 2, 0, 0, 0, names.len() as u8];
        for name in names {
            data.extend_from_slice(&((name.len() + 1) as u32).to_be_bytes());
            data.extend_from_slice(name.as_bytes());
            data.push(0);
            data.extend_from_slice(&(size as u64).to_be_bytes());
            data.extend_from_slice(&4u64.to_be_bytes());
        }
        let end = size as u64 + 4;
        assert_eq!(
            directory(data.as_slice(), end, 10).unwrap(),
            ["A 2", "Keys"]
        );
        assert!(directory(data.as_slice(), end - 1, 10).is_err());
        assert!(directory(&data[..size - 1], end, 10).is_err());
        data[8] = 255;
        assert!(directory(data.as_slice(), end, 10).is_err());
    }
}
