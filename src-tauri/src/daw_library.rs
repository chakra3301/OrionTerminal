use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Serialize)]
pub struct Catalog {
    root: String,
    files: Vec<String>,
    truncated: bool,
    morphine: Option<Vec<String>>,
    visualizer: Option<Vec<String>>,
    render_sample: Option<String>,
    piano_scripts: Option<Vec<String>>,
}

const MAX_VISITS: usize = 100_000;
const MAX_FILES: usize = 32_000;
const MAX_DEPTH: usize = 16;

fn supported(path: &Path, factory: bool) -> bool {
    let Some(ext) = path.extension().and_then(|x| x.to_str()) else {
        return false;
    };
    match ext.to_ascii_lowercase().as_str() {
        "wav" | "wv" | "aif" | "aiff" | "flac" | "mp3" | "ogg" | "opus" | "m4a" | "aac"
        | "webm" | "flp" | "fsc" | "mid" | "midi" | "oriondaw" => true,
        "sf2" | "gmsynth" | "dmpatch" | "tbio" | "mrp" | "orionmix" => true,
        "pyscript" | "orionscript" => !factory,
        "fst" => {
            // Internal compressor banks belong to Maximus. Dashboard's
            // "MIDI Out" preset belongs to a different generator.
            if factory
                && path.ancestors().any(|p| {
                    p.ends_with("Data/Compression")
                        || p.ends_with("System/Compression")
                        || p.ends_with("Dashboard")
                        || p.ends_with("FL Studio Mobile Rack FX")
                })
            {
                return false;
            }
            !factory
                || path.ancestors().any(|p| {
                    p.ends_with("Data/Patches/Mixer presets")
                        || p.ends_with("Data/Patches/Channel presets/Automation clips")
                        || p.ends_with("Data/Patches/Channel presets/Sampler")
                        || p.ends_with("Data/Patches/Packs/Legacy/Instruments/Strings")
                        || p.ends_with("Data/Patches/Scores/Automation")
                })
                || path.ancestors().any(|p| {
                    // Both a plugin-database entry (Plugin.fst) and a preset
                    // beneath a supported plugin's folder may hold its state.
                    let name = if p == path {
                        p.file_stem()
                    } else {
                        p.file_name()
                    };
                    name.and_then(|name| name.to_str()).is_some_and(|name| {
                        [
                            "3x Osc",
                            "Sampler",
                            "Automation Clip",
                            "Audio Clip",
                            "FPC",
                            "Fruity DX10",
                            "MiniSynth",
                            "FLEX",
                            "FL Keys",
                            "Ogun",
                            "Autogun",
                            "GMS",
                            "Transistor Bass",
                            "TS404 bassline synthesizer",
                            "TS404Track",
                            "Fruity Granulizer",
                            "Fruity Keyboard Controller",
                            "Fruity Envelope Controller",
                            "BooBass",
                            "Sakura",
                            "Toxic Biohazard",
                            "Kepler",
                            "Kepler Exo",
                            "SimSynth",
                            "Plucked!",
                            "BeepMap",
                            "Morphine",
                            "Sawer",
                            "PoiZone",
                            "Drumpad",
                            "Drumaxx",
                            "BassDrum",
                            "Fruity DrumSynth Live",
                            "Fruit Kick",
                            "Patcher",
                            "VFX Key Mapper",
                            "VFX Keyboard Splitter",
                            "VFX Level Scaler",
                            "VFX Color Mapper",
                            "MIDI Out",
                            "Fruity Slicer",
                            "Wave Traveller",
                            "Slicex",
                            "Sytrus",
                            "Harmless",
                            "Harmor",
                            "Fruity Limiter",
                            "Fruity PanOMatic",
                            "Fruity Balance",
                            "Fruity Peak Controller",
                            "Fruity Formula Controller",
                            "Control Surface",
                            "ZGameEditor Visualizer",
                            "Fruity NoteBook",
                            "Fruity NoteBook 2",
                            "Fruity HTML NoteBook",
                            "Edison",
                            "Fruity X-Y Controller",
                            "Fruity X-Y-Z Controller",
                            "Fruity Parametric EQ 2",
                            "Fruity Compressor",
                            "Fruity Delay 2",
                            "Fruity Reeverb 2",
                            "Fruity Soft Clipper",
                            "Fruity Stereo Enhancer",
                            "Soundgoodizer",
                            "Fruity WaveShaper",
                            "Fruity Fast Dist",
                            "Fruity Filter",
                            "Fruity Fast LP",
                            "Fruity Center",
                            "Fruity Free Filter",
                            "Fruity 7 Band EQ",
                            "Fruity Reeverb",
                            "Fruity Chorus",
                            "Fruity Delay 3",
                            "Fruity Stereo Shaper",
                            "Fruity Love Philter",
                            "Fruity Flangus",
                            "Fruity Delay Bank",
                            "Transient Processor",
                            "Fruity Blood Overdrive",
                            "Spreader",
                            "Fruity Multiband Compressor",
                            "Fruity Convolver",
                            "Fruity Vocoder",
                            "Vocodex",
                            "EQUO",
                            "LuxeVerb",
                            "Hyper Chorus",
                            "Fruity Flanger",
                            "Vintage Chorus",
                            "Frequency Splitter",
                            "Fruity Delay",
                            "Fruity Phaser",
                            "Frequency Shifter",
                            "Fruity Send",
                            "Fruity Bass Boost",
                            "Fruity Mute 2",
                            "Fruity Parametric EQ",
                            "Wave Candy",
                            "Fruity Spectroman",
                            "Fruity dB Meter",
                            "Pitch Shifter",
                            "Distructor",
                            "Low Lifter",
                            "Emphasis",
                            "Fruity Squeeze",
                            "Hardcore",
                            "Vintage Phaser",
                            "Fruity Scratcher",
                            "Transporter",
                            "Emphasizer",
                            "Effector",
                            "Maximus",
                            "Gross Beat",
                            "Pitcher",
                        ]
                        .iter()
                        .any(|supported| name.eq_ignore_ascii_case(supported))
                    })
                })
        }
        _ => false,
    }
}

fn library(path: &Path, factory: bool) -> Result<Catalog, String> {
    if !path.is_absolute() || !path.is_dir() || path.parent().is_none() {
        return Err("Select a sample or project folder.".into());
    }
    let mut catalog = Catalog {
        root: path.to_string_lossy().into_owned(),
        files: Vec::new(),
        truncated: false,
        morphine: None,
        visualizer: None,
        render_sample: None,
        piano_scripts: None,
    };
    let mut dirs = vec![(path.to_owned(), 0)];
    let mut visits = 0;
    'scan: while let Some((dir, depth)) = dirs.pop() {
        let entries = match dir.read_dir() {
            Ok(entries) => entries,
            Err(err) if depth == 0 => return Err(err.to_string()),
            Err(_) => continue,
        };
        for entry in entries.flatten() {
            visits += 1;
            if visits > MAX_VISITS || catalog.files.len() == MAX_FILES {
                catalog.truncated = true;
                break 'scan;
            }
            let Ok(name) = entry.file_name().into_string() else {
                continue;
            };
            if name.starts_with('.') {
                continue;
            }
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            // Never follow symlinks from a pack or enter application bundles.
            if kind.is_dir()
                && depth < MAX_DEPTH
                && !name.ends_with(".app")
                && name != "node_modules"
            {
                dirs.push((entry.path(), depth + 1));
            } else if kind.is_file() && supported(&entry.path(), factory) {
                if let Some(relative) = entry.path().strip_prefix(path).ok().and_then(Path::to_str)
                {
                    catalog.files.push(relative.to_owned());
                }
            }
        }
    }
    catalog.files.sort_unstable();
    Ok(catalog)
}

// Morphine stores its WAVs separately from FL/Data. Keep the ordinary
// browser root unchanged and inspect only this fixed sibling folder.
fn morphine_samples(root: &Path, catalog: &mut Catalog) {
    let mut folder = root.to_owned();
    for component in [
        "Plugins",
        "Fruity",
        "Generators",
        "Morphine",
        "Noise Samples",
    ] {
        folder.push(component);
        if !folder.symlink_metadata().is_ok_and(|m| m.is_dir()) {
            return;
        }
    }
    let Ok(entries) = folder.read_dir() else {
        return;
    };
    let mut paths = Vec::new();
    for (index, entry) in entries.flatten().enumerate() {
        if index >= MAX_VISITS || paths.len() + catalog.files.len() >= MAX_FILES {
            catalog.truncated = true;
            break;
        }
        let path = entry.path();
        if entry.file_type().is_ok_and(|ft| ft.is_file())
            && entry.file_name().to_str().is_some_and(|name| {
                !name.starts_with('.') && name.to_ascii_lowercase().ends_with(".wav")
            })
        {
            if let Some(path) = path.to_str() {
                paths.push(path.to_owned());
            }
        }
    }
    paths.sort_unstable();
    catalog.morphine = Some(paths);
}

// One legacy factory project explicitly uses this sound. Do not scan
// sibling folders or accept an artwork path supplied by a project.
fn render_sample(root: &Path, catalog: &mut Catalog) {
    let mut folder = root.to_owned();
    for component in ["Artwork", "Skins", "Default"] {
        folder.push(component);
        if !folder.symlink_metadata().is_ok_and(|m| m.is_dir()) {
            return;
        }
    }
    let file = folder.join("RenderSnd.wv");
    if !file.symlink_metadata().is_ok_and(|m| m.is_file()) {
        return;
    }
    if catalog.files.len() + catalog.morphine.as_ref().map_or(0, Vec::len) >= MAX_FILES {
        catalog.truncated = true;
        return;
    }
    catalog.render_sample = file.to_str().map(str::to_owned);
}

// Enumerate only the score-script directory. Files are read as bounded text
// on explicit selection. Do not load other plugin or system scripts.
fn piano_scripts(root: &Path, catalog: &mut Catalog) {
    let mut folder = root.to_owned();
    for component in ["System", "Config", "Piano roll scripts"] {
        folder.push(component);
        if !folder.symlink_metadata().is_ok_and(|m| m.is_dir()) {
            return;
        }
    }
    let Ok(entries) = folder.read_dir() else {
        return;
    };
    let total = catalog.files.len()
        + catalog.morphine.as_ref().map_or(0, Vec::len)
        + usize::from(catalog.render_sample.is_some());
    let mut list = Vec::new();
    for (n, entry) in entries.flatten().enumerate() {
        if n >= MAX_VISITS || total + list.len() >= MAX_FILES {
            catalog.truncated = true;
            break;
        }
        if entry.file_name().to_str().is_some_and(|name| {
            !name.starts_with('.') && name.to_ascii_lowercase().ends_with(".pyscript")
        }) && entry.file_type().is_ok_and(|ty| ty.is_file())
            && entry.metadata().is_ok_and(|m| m.len() <= 65536)
        {
            if let Some(path) = entry.path().to_str() {
                list.push(path.to_owned());
            }
        }
    }
    list.sort_unstable();
    catalog.piano_scripts = Some(list);
}

// Wizard presets are stored outside the normal data directory. Follow
// only known, local folders. The normal depth and visit limits still apply.
fn visualizer_presets(root: &Path, catalog: &mut Catalog) {
    let mut folder = root.to_owned();
    for name in [
        "Plugins",
        "Fruity",
        "Effects",
        "ZGameEditor Visualizer",
        "ComboWizard",
    ] {
        folder.push(name);
        if !folder.symlink_metadata().is_ok_and(|m| m.is_dir()) {
            return;
        }
    }
    if let Ok(wizard) = library(&folder, true) {
        let count = catalog.files.len()
            + catalog.morphine.as_ref().map_or(0, Vec::len)
            + usize::from(catalog.render_sample.is_some())
            + catalog.piano_scripts.as_ref().map_or(0, Vec::len);
        let mut presets = Vec::new();
        catalog.truncated |= wizard.truncated;
        for item in wizard.files {
            if !item.to_ascii_lowercase().ends_with(".fst") {
                continue;
            }
            if count + presets.len() >= MAX_FILES {
                catalog.truncated = true;
                break;
            }
            if let Some(path) = folder.join(item).to_str() {
                presets.push(path.to_owned());
            }
        }
        catalog.visualizer = Some(presets);
    }
}

fn factory_data() -> Result<PathBuf, String> {
    let mut installations = std::fs::read_dir("/Applications")
        .map_err(|e| e.to_string())?
        .flatten()
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
        .map(|entry| entry.path())
        .filter(|p| {
            p.file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.starts_with("FL Studio") && n.ends_with(".app"))
        })
        .map(|p| p.join("Contents/Resources/FL/Data"))
        .filter(|p| p.join("Patches/Packs").is_dir())
        .collect::<Vec<PathBuf>>();
    installations.sort_unstable();
    installations
        .pop()
        .ok_or("No local FL Studio packs were found. Choose the folder manually.".to_string())
}

// Resolve only local images in the installed visualizer's artwork folders.
// The preset never supplies a base directory, URL, or absolute disk path.
fn factory_visual(root: &Path, key: &str) -> Result<Vec<u8>, String> {
    use std::io::Read;
    let invalid = "Unrecognized local visualizer artwork.";
    let (prefix, relative) = if let Some(path) = key.strip_prefix("[plugpath]") {
        if !["Content/Bitmaps/", "ComboWizard/", "Effects/HUD/"]
            .iter()
            .any(|p| path.starts_with(*p))
        {
            return Err(invalid.into());
        }
        ("Plugins/Fruity/Effects/ZGameEditor Visualizer", path)
    } else if let Some(path) = key.strip_prefix("[presetpath]") {
        if !path.starts_with("Wizard/") {
            return Err(invalid.into());
        }
        (
            "Data/Patches/Plugin presets/Effects/ZGameEditor Visualizer",
            path,
        )
    } else {
        return Err(invalid.into());
    };
    let ext = Path::new(relative)
        .extension()
        .and_then(|v| v.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    let bound = match ext.as_str() {
        "png" | "jpg" | "jpeg" => 8 * 1024 * 1024,
        "svg" => 2 * 1024 * 1024,
        _ => return Err(invalid.into()),
    };
    if key.len() > 1024 || relative.split('/').count() > 14 {
        return Err(invalid.into());
    }
    let mut path = root.to_owned();
    for name in prefix.split('/').chain(relative.split('/')) {
        if name.is_empty()
            || name.starts_with('.')
            || name.contains([':', '\\'])
            || name.chars().any(char::is_control)
        {
            return Err(invalid.into());
        }
        path.push(name);
        let link = path.symlink_metadata().map_err(|_| invalid)?;
        if link.file_type().is_symlink() {
            return Err(invalid.into());
        }
    }
    let attr = path.metadata().map_err(|_| invalid)?;
    if !attr.is_file() || attr.len() > bound {
        return Err(invalid.into());
    }
    let mut bytes = Vec::with_capacity(attr.len() as usize);
    std::fs::File::open(path)
        .map_err(|_| invalid)?
        .take(bound + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| invalid)?;
    if bytes.len() as u64 > bound {
        return Err(invalid.into());
    }
    Ok(bytes)
}
#[tauri::command]
pub async fn daw_visual_image(key: String) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let data = factory_data()?;
        factory_visual(data.parent().ok_or("Missing FL installation")?, &key)
            .map(tauri::ipc::Response::new)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn daw_music_library(path: Option<String>) -> Result<Catalog, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if let Some(folder) = path {
            return library(Path::new(&folder), false);
        }
        // Factory content stays on this computer, in the user's own installation.
        let root = factory_data()?;
        let mut catalog = library(&root, true)?;
        if let Some(fl) = root.parent() {
            morphine_samples(fl, &mut catalog);
            render_sample(fl, &mut catalog);
            piano_scripts(fl, &mut catalog);
            visualizer_presets(fl, &mut catalog);
        }
        Ok(catalog)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn factory_mixer_effects_require_an_exact_supported_name() {
        for name in [
            "Fruity Parametric EQ 2/Cuts/High pass.fst",
            "ZGameEditor Visualizer/ComboWizard/Test.fst",
            "Fruity NoteBook.fst",
            "Fruity NoteBook 2/Pages.fst",
            "Fruity HTML NoteBook.fst",
            "Edison.fst",
            "Fruity delay 2/Stereo.FST",
            "Effects/Fruity Balance.fst",
            "Fruity Reeverb 2/Room.fst",
            "Fruity Compressor.fst",
            "Fruity DX10/Synth.fst",
            "Data/Patches/Channel presets/Automation clips/Shapes/Triangle.fst",
            "Data/Patches/Channel presets/Sampler/Envelope.fst",
            "Data/Patches/Packs/Legacy/Instruments/Strings/String patch.fst",
            "Data/Patches/Scores/Automation/Envelope.fst",
            "Data/Patches/Plugin database/Generators/Automation Clip.fst",
            "MiniSynth/Keys.fst",
            "Fruity Slicer/Chops.fst",
            "Slicex.fst",
            "Sytrus/Bass/Sub.fst",
            "Harmless/Bass/Sub.fst",
            "Harmor/Keys/Bell.fst",
            "Fruity Limiter/Compress.fst",
            "Fruity PanOMatic.fst",
            "Fruity Soft Clipper.fst",
            "Fruity Stereo Enhancer/Wide.fst",
            "Soundgoodizer.fst",
            "Fruity WaveShaper/Curve.fst",
            "Fruity Fast Dist.fst",
            "Fruity Filter/Low.fst",
            "Fruity Fast LP.fst",
            "Fruity Center.fst",
            "Fruity Free Filter.fst",
            "Fruity 7 Band EQ/Band.fst",
            "Fruity Reeverb.fst",
            "Fruity Chorus.fst",
            "FLEX.fst",
            "FL Keys/Grand.fst",
            "Ogun/Chime.fst",
            "Autogun.fst",
            "Patcher/Layer.fst",
            "VFX Key Mapper/Preset.fst",
            "VFX Keyboard Splitter.fst",
            "MIDI Out.fst",
            "Fruity Delay 3/Echo.fst",
            "Fruity Stereo Shaper.fst",
            "Fruity Love Philter/Filter.fst",
            "Fruity Flangus.fst",
            "Fruity Delay Bank.fst",
            "Transient Processor.fst",
            "Fruity Blood Overdrive.fst",
            "Spreader/Width.fst",
            "Fruity Multiband Compressor.fst",
            "Fruity Convolver.fst",
            "Fruity Vocoder.fst",
            "Vocodex/Vox.fst",
            "Effector.fst",
            "Maximus.fst",
            "Gross Beat/Gate.fst",
            "Pitcher.fst",
        ] {
            assert!(supported(Path::new(name), true));
        }
        assert!(!supported(Path::new("Fruity Delay 3 Demo/Echo.fst"), true));
        assert!(!supported(Path::new("Other Fruity Balance.fst"), true));
        assert!(!supported(
            Path::new("FL Studio Mobile Rack FX/Filter/Spreader.fst"),
            true
        ));
        assert!(!supported(
            Path::new("Harmless/Data/Compression/1.fst"),
            true
        ));
        assert!(!supported(
            Path::new("Harmor/System/Compression/2.fst"),
            true
        ));
    }
    #[test]
    fn discover_audio_scores_and_presets_skipping_hidden_files_and_links() {
        assert!(supported(
            Path::new("Data/Patches/Mixer presets/Custom/Track.fst"),
            true
        ));
        assert!(!supported(Path::new("Other/Mixer presets/Track.fst"), true));
        let root = std::env::temp_dir().join(format!("orion-catalog-{}", ulid::Ulid::new()));
        let osc = root.join("3x Osc");
        std::fs::create_dir_all(&osc).unwrap();
        for name in [
            "Sample.WAV",
            "3x Osc/Phát.fst",
            "X.fst",
            ".hidden.wav",
            "A.mid",
            "B.oriondaw",
            "Info.txt",
        ] {
            std::fs::write(root.join(name), []).unwrap();
        }
        #[cfg(unix)]
        std::os::unix::fs::symlink(&osc, root.join("link")).unwrap();
        let found = library(&root, true).unwrap();
        assert_eq!(found.files.len(), 4);
        assert_eq!(library(&root, false).unwrap().files.len(), 5);
        assert!(found.files.iter().any(|file| file.starts_with("3x Osc/")));
        assert!(!found.truncated);
        assert!(library(Path::new("."), false).is_err());
        assert!(library(Path::new("/"), false).is_err());
        let noise = root.join("Plugins/Fruity/Generators/Morphine/Noise Samples");
        std::fs::create_dir_all(&noise).unwrap();
        for f in ["Crash.wav", "Tone.mp3", ".hidden.wav", "Extra.fst"] {
            std::fs::write(noise.join(f), []).unwrap();
        }
        #[cfg(unix)]
        std::os::unix::fs::symlink(root.join("Sample.WAV"), noise.join("sample.wav")).unwrap();
        let mut catalog = found;
        morphine_samples(&root, &mut catalog);
        let skin = root.join("Artwork/Skins/Default");
        std::fs::create_dir_all(&skin).unwrap();
        let render = skin.join("RenderSnd.wv");
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(root.join("Sample.WAV"), &render).unwrap();
            render_sample(&root, &mut catalog);
            assert!(catalog.render_sample.is_none());
            std::fs::remove_file(&render).unwrap();
        }
        std::fs::write(&render, []).unwrap();
        render_sample(&root, &mut catalog);
        assert_eq!(catalog.render_sample.as_deref(), render.to_str());
        let scores = root.join("System/Config/Piano roll scripts");
        std::fs::create_dir_all(&scores).unwrap();
        for name in ["Good.pyscript", "Other.py", ".hidden.pyscript"] {
            std::fs::write(scores.join(name), []).unwrap();
        }
        std::fs::write(scores.join("Large.pyscript"), vec![0; 65537]).unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(root.join("Sample.WAV"), scores.join("Link.pyscript")).unwrap();
        piano_scripts(&root, &mut catalog);
        let wizard = root.join("Plugins/Fruity/Effects/ZGameEditor Visualizer/ComboWizard/Test");
        std::fs::create_dir_all(&wizard).unwrap();
        for name in ["Sky.FST", ".backup.fst", "Other.png", "Test.wav"] {
            std::fs::write(wizard.join(name), []).unwrap();
        }
        #[cfg(unix)]
        std::os::unix::fs::symlink(&osc, wizard.join("link")).unwrap();
        visualizer_presets(&root, &mut catalog);
        assert_eq!(
            factory_visual(&root, "[plugpath]ComboWizard/Test/Other.png").unwrap(),
            Vec::<u8>::new()
        );
        for bad in [
            "[plugpath]ComboWizard/Test/Sky.FST",
            "[plugpath]ComboWizard/../Test/Other.png",
            "/tmp/IMG.png",
            "https://example.org/file.svg",
            "[presetpath]Wizard//Test.svg",
            "[plugpath]Content/Bitmaps/.secret.png",
        ] {
            assert!(factory_visual(&root, bad).is_err());
        }
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(wizard.join("Other.png"), wizard.join("Alias.png")).unwrap();
            assert!(factory_visual(&root, "[plugpath]ComboWizard/Test/Alias.png").is_err());
        }
        assert_eq!(
            catalog.visualizer.unwrap(),
            vec![wizard.join("Sky.FST").to_string_lossy().into_owned()]
        );
        assert_eq!(
            catalog.piano_scripts.unwrap(),
            vec![scores.join("Good.pyscript").to_string_lossy().into_owned()]
        );
        assert!(supported(Path::new("User.pyscript"), false));
        assert!(supported(Path::new("User.orionscript"), false));
        assert!(!supported(Path::new("Other.pyscript"), true));
        assert_eq!(
            catalog.morphine.unwrap(),
            vec![noise.join("Crash.wav").to_str().unwrap().to_owned()]
        );
        std::fs::remove_dir_all(root).unwrap();
    }
}
