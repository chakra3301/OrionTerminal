use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
};
const MAX_BYTES: u64 = 512 * 1024 * 1024;

pub(super) fn is_model(ext: &str) -> bool {
    matches!(ext, "glb" | "gltf" | "fbx" | "obj" | "stl" | "ply")
}

fn local_reference(root: &Path, current: &Path, reference: &str) -> Result<PathBuf, String> {
    if reference.contains('\\')
        || reference.starts_with('/')
        || reference.contains(':')
        || reference.contains('?')
        || reference.contains('#')
    {
        return Err(format!(
            "Model resource must be a local relative file: {reference}"
        ));
    }
    let base = tauri::Url::from_directory_path(current).map_err(|_| "Invalid model directory")?;
    let url = base.join(reference).map_err(|_| "Invalid model resource")?;
    let path = url
        .to_file_path()
        .map_err(|_| "Invalid model resource path")?;
    let canonical = path.canonicalize().map_err(|_| format!("Missing model resource: {reference}. Keep textures and buffers next to the model, or export a GLB."))?;
    if !canonical.starts_with(root) {
        return Err("Model resources must stay inside the selected model's folder".into());
    }
    Ok(path)
}

fn references(path: &Path) -> Result<Vec<String>, String> {
    let ext = super::ext_of(path);
    if !matches!(ext.as_str(), "gltf" | "obj" | "mtl") {
        return Ok(vec![]);
    }
    if fs::metadata(path).map_err(|e| e.to_string())?.len() > 16 * 1024 * 1024 {
        return Err(
            "Model text files must be smaller than 16 MB; use GLB for larger scenes".into(),
        );
    }
    let text = fs::read_to_string(path).map_err(|e| format!("Read model: {e}"))?;
    if ext == "gltf" {
        let json: serde_json::Value =
            serde_json::from_str(&text).map_err(|e| format!("Invalid glTF: {e}"))?;
        return Ok(["buffers", "images"]
            .iter()
            .flat_map(|key| json[*key].as_array().into_iter().flatten())
            .filter_map(|item| item["uri"].as_str())
            .filter(|uri| !uri.starts_with("data:"))
            .map(String::from)
            .collect());
    }
    Ok(text
        .lines()
        .filter_map(|line| {
            let line = line.trim();
            let (key, rest) = line.split_once(char::is_whitespace)?;
            if ext == "obj" && key == "mtllib" {
                return Some(rest.trim().to_string());
            }
            if ext == "mtl"
                && (key.starts_with("map_") || matches!(key, "bump" | "norm" | "disp" | "decal"))
            {
                // MTL options precede the filename; the standard option values are numeric.
                let rest = rest.trim();
                return Some(if rest.starts_with('-') {
                    rest.split_whitespace().last()?.to_string()
                } else {
                    rest.to_string()
                });
            }
            None
        })
        .collect())
}

/// Every import owns one folder, preserving relative glTF / OBJ material references.
pub(super) fn copy_bundle(source: &Path, destination: &Path) -> Result<(PathBuf, u64), String> {
    let source = source.canonicalize().map_err(|e| e.to_string())?;
    let root = source.parent().ok_or("Missing model directory")?;
    fs::create_dir(destination).map_err(|e| e.to_string())?;
    let result = (|| {
        let mut pending = vec![source.clone()];
        let mut seen = HashSet::new();
        let mut size = 0;
        while let Some(path) = pending.pop() {
            let relative = path
                .strip_prefix(root)
                .map_err(|_| "Model resource escaped its folder")?
                .to_path_buf();
            if !seen.insert(relative.clone()) {
                continue;
            }
            if seen.len() > 1024 {
                return Err("A model can include at most 1,024 resource files".into());
            }
            let canonical = path.canonicalize().map_err(|e| e.to_string())?;
            if !canonical.starts_with(root) {
                return Err("Model resource points outside its folder".into());
            }
            let target = destination.join(relative);
            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            size += crate::fs_ops::copy_regular_file(&canonical, &target, MAX_BYTES - size)?;
            for reference in references(&canonical)? {
                let current = path.parent().ok_or("Missing resource directory")?;
                // Resolve against the material's own folder, then enforce the model's root.
                let candidate = local_reference(root, current, &reference)?;
                if !candidate.starts_with(root) {
                    return Err("Model resource escaped its folder".into());
                }
                pending.push(candidate);
            }
        }
        Ok((
            destination.join(source.file_name().ok_or("Missing model filename")?),
            size,
        ))
    })();
    if result.is_err() {
        let _ = fs::remove_dir_all(destination);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    fn fixture() -> PathBuf {
        let p = std::env::temp_dir().join(format!("orion-model-{}", ulid::Ulid::new()));
        fs::create_dir_all(&p).unwrap();
        p
    }
    #[test]
    fn gltf_bundle_survives_without_original_files() {
        let root = fixture();
        let src = root.join("source");
        fs::create_dir(&src).unwrap();
        fs::write(src.join("mesh.gltf"),r#"{"asset":{"version":"2.0"},"buffers":[{"uri":"mesh%20data.bin"}],"images":[{"uri":"data:image/png;base64,AA=="}]}"#).unwrap();
        fs::write(src.join("mesh data.bin"), [1, 2, 3]).unwrap();
        let (path, size) = copy_bundle(&src.join("mesh.gltf"), &root.join("owned")).unwrap();
        fs::remove_dir_all(&src).unwrap();
        assert!(path.exists());
        assert_eq!(
            fs::read(root.join("owned/mesh data.bin")).unwrap(),
            [1, 2, 3]
        );
        assert!(size > 3);
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn obj_copies_material_and_textures_recursively() {
        let root = fixture();
        let src = root.join("source");
        fs::create_dir(&src).unwrap();
        fs::write(src.join("mesh.obj"), "mtllib mesh.mtl\nv 0 0 0").unwrap();
        fs::write(src.join("mesh.mtl"), "newmtl satin\nmap_Kd texture.png").unwrap();
        fs::write(src.join("texture.png"), [1, 2, 3]).unwrap();
        copy_bundle(&src.join("mesh.obj"), &root.join("owned")).unwrap();
        assert!(root.join("owned/texture.png").exists());
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn invalid_missing_remote_and_escaping_resources_leave_no_partial_bundle() {
        let root = fixture();
        let src = root.join("source");
        fs::create_dir(&src).unwrap();
        fs::write(root.join("private.bin"), "secret").unwrap();
        for reference in [
            "missing.bin",
            "../private.bin",
            "https://example.com/model.bin",
            "%2e%2e/private.bin",
        ] {
            fs::write(
                src.join("mesh.gltf"),
                serde_json::json!({"buffers":[{"uri":reference}]}).to_string(),
            )
            .unwrap();
            assert!(copy_bundle(&src.join("mesh.gltf"), &root.join("owned")).is_err());
            assert!(!root.join("owned").exists());
        }
        fs::remove_dir_all(root).unwrap();
    }
}
