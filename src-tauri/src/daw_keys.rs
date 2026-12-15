//! Read a local FL Keys sample set. Requests identify a bank, never a file path.
//! Wave data is returned only to this process's sampler and is not saved in projects.
use std::fs;
use std::io::Read;
use std::path::Path;
use tauri::ipc::Response;

const FOLDER: &str = "Contents/Resources/FL/Plugins/Fruity/Generators/FL Keys/Wavtables";
const MAX_BYTES: usize = 24 * 1024 * 1024;
const MAX_WAVE: usize = 4 * 1024 * 1024;
const MAX_INFO: usize = 64 * 1024;

fn instrument(name: &str) -> Option<(&'static str, bool)> {
    match name {
        "Grand Piano" => Some(("Grand Piano", false)),
        "Roto Organ" => Some(("Roto Organ", false)),
        "Piano" | "mda Piano" => Some(("mda Piano", true)),
        "Rhodes" | "Rhodes (mda ePiano)" => Some(("Rhodes", true)),
        _ => None,
    }
}

fn record(buffer: &mut Vec<u8>, path: &Path, limit: usize) -> Option<()> {
    let name = path.file_name()?.to_str()?.as_bytes();
    let len = u16::try_from(name.len()).ok()?;
    let meta = fs::symlink_metadata(path).ok()?;
    let size = usize::try_from(meta.len()).ok()?;
    if !meta.is_file()
        || size == 0
        || size > limit
        || size + name.len() + buffer.len() + 6 > MAX_BYTES
    {
        return None;
    }
    buffer.extend_from_slice(&len.to_le_bytes());
    buffer.extend_from_slice(&(size as u32).to_le_bytes());
    buffer.extend_from_slice(name);
    let read = fs::File::open(path)
        .ok()?
        .take(size as u64)
        .read_to_end(buffer)
        .ok()?;
    (read == size).then_some(())
}

fn read_bank(root: &Path, name: &str) -> Option<Vec<u8>> {
    let (stem, raw) = instrument(name)?;
    let mut data = Vec::new();
    record(&mut data, &root.join(format!("{stem}.wti")), MAX_INFO)?;
    if raw {
        record(&mut data, &root.join(format!("{stem}.dat")), MAX_WAVE)?;
    } else {
        let dir = root.join(stem);
        if !fs::symlink_metadata(&dir).ok()?.is_dir() {
            return None;
        }
        let mut count = 0;
        for entry in fs::read_dir(&dir).ok()?.take(128) {
            let path = entry.ok()?.path();
            if path
                .extension()
                .is_some_and(|ext| ext.eq_ignore_ascii_case("wav"))
            {
                record(&mut data, &path, MAX_WAVE)?;
                count += 1;
            }
        }
        if count == 0 {
            return None;
        }
    }
    Some(data)
}

fn installed(name: &str) -> Option<Vec<u8>> {
    instrument(name)?;
    for app in [
        "FL Studio 2026.app",
        "FL Studio 2025.app",
        "FL Studio 2024.app",
        "FL Studio.app",
    ] {
        let root = Path::new("/Applications").join(app).join(FOLDER);
        if root.canonicalize().is_ok_and(|p| p == root) {
            if let Some(bytes) = read_bank(&root, name) {
                return Some(bytes);
            }
        }
    }
    None
}

#[tauri::command]
pub async fn daw_keys_bank(name: String) -> Result<Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        installed(&name)
            .map(Response::new)
            .ok_or_else(|| "No local sample set.".to_owned())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn restricted_to_known_instruments() {
        for input in [
            "",
            "../mda Piano",
            "Piano.dat",
            "Grand Piano/..",
            "/tmp/Rhodes",
        ] {
            assert!(installed(input).is_none());
        }
        assert_eq!(instrument("Piano"), instrument("mda Piano"));
    }

    #[test]
    fn separate_descriptor_and_wave_records() {
        let dir = std::env::temp_dir().join(format!("daw-keys-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        fs::write(dir.join("mda Piano.wti"), "[info]").unwrap();
        fs::write(dir.join("mda Piano.dat"), [1, 2]).unwrap();
        let bytes = read_bank(&dir, "Piano").unwrap();
        assert_eq!(&bytes[..6], &[13, 0, 6, 0, 0, 0]);
        assert_eq!(&bytes[6..25], b"mda Piano.wti[info]");
        assert_eq!(&bytes[25..31], &[13, 0, 2, 0, 0, 0]);
        assert_eq!(&bytes[31..], b"mda Piano.dat\x01\x02");
        #[cfg(unix)]
        {
            fs::remove_file(dir.join("mda Piano.dat")).unwrap();
            std::os::unix::fs::symlink("mda Piano.wti", dir.join("mda Piano.dat")).unwrap();
            assert!(read_bank(&dir, "Piano").is_none());
        }
        fs::remove_dir_all(dir).unwrap();
    }
}
