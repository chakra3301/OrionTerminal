// Raw Tauri buffers avoid expanding a stereo bounce into an array of JSON integers.
use std::{fs::File, io::Read, path::Path};
use tauri::ipc::{InvokeBody, Request, Response};

const MAX_BYTES: usize = 256 * 1024 * 1024;

fn extension(path: &Path) -> Result<String, String> {
    if !path.is_absolute() {
        return Err("Choose an absolute file path.".into());
    }
    Ok(path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase())
}

fn read(path: &Path) -> Result<Vec<u8>, String> {
    let limit = match extension(path)?.as_str() {
        "oriondaw" | "flp" | "fsc" | "mid" | "midi" | "wav" | "aif" | "aiff" | "flac" | "mp3"
        | "aac" | "m4a" | "ogg" | "wv" | "opus" | "webm" | "zip" | "fst" | "gmsynth" | "sf2"
        | "dmpatch" | "tbio" | "mrp" | "groovepat" | "orionmix" => MAX_BYTES,
        "pyscript" | "orionmidi" => 64 * 1024,
        "musicxml" => 32 * 1024 * 1024,
        "orionscript" => 256 * 1024,
        _ => return Err("Choose a project, a MIDI sequence or an audio file.".into()),
    };
    let meta = std::fs::metadata(path).map_err(|e| e.to_string())?;
    if !meta.is_file() || meta.len() > limit as u64 {
        return Err(format!("Choose a file of {} KiB or less.", limit / 1024));
    }
    let mut bytes = Vec::with_capacity(meta.len() as usize);
    File::open(path)
        .map_err(|e| e.to_string())?
        .take(limit as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() > limit {
        return Err("File grew during import.".into());
    }
    Ok(bytes)
}

#[tauri::command]
pub async fn daw_read_file(path: String) -> Result<Response, String> {
    tauri::async_runtime::spawn_blocking(move || read(Path::new(&path)).map(Response::new))
        .await
        .map_err(|e| e.to_string())?
}

fn split_export(data: &[u8]) -> Result<(&str, &[u8]), String> {
    let mut fields = data.splitn(2, |x| *x == 0);
    let path = std::str::from_utf8(fields.next().unwrap_or_default()).map_err(|e| e.to_string())?;
    let bytes = fields.next().ok_or("The file is incomplete.")?;
    if bytes.len() > MAX_BYTES || bytes.is_empty() {
        return Err("The export must contain between 1 byte and 256 MiB.".into());
    }
    let valid = match extension(Path::new(path))?.as_str() {
        "oriondaw" | "orionscript" | "orionunit" | "orionmix" | "orionharmonic" => {
            bytes.starts_with(b"{") && bytes.ends_with(b"}")
        }
        "mid" | "midi" => bytes.starts_with(b"MThd"),
        "orionmidi" => bytes.len() <= 64 * 1024 && bytes.starts_with(b"{") && bytes.ends_with(b"}"),
        "musicxml" => {
            bytes.len() <= 32 * 1024 * 1024
                && bytes.starts_with(b"<?xml ")
                && bytes.trim_ascii_end().ends_with(b"</score-partwise>")
        }
        "pdf" => bytes.starts_with(b"%PDF-") && bytes.trim_ascii_end().ends_with(b"%%EOF"),
        "mp4" => bytes.get(4..12) == Some(b"ftypisom"),
        "png" => bytes.starts_with(b"\x89PNG\r\n\x1a\n") && bytes.get(12..16) == Some(b"IHDR"),
        "wav" => bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WAVE"),
        "flac" => bytes.starts_with(b"fLaC"),
        "mp3" => bytes.starts_with(b"ID3") || matches!(bytes, [255, x, ..] if *x & 0xe0 == 0xe0),
        "ogg" | "opus" => bytes.starts_with(b"OggS"),
        "aac" => matches!(bytes,[255,x,..] if *x & 0xf6 == 0xf0),
        "vstpreset" => (77..=1024 * 1024).contains(&bytes.len()) && bytes.starts_with(b"VST3"),
        "aupreset" => bytes.len() <= 512 * 1024 && bytes.starts_with(b"bplist00"),
        "groovepat" => std::str::from_utf8(bytes).is_ok_and(|xml| {
            xml.strip_prefix("<?xml version=\"1.0\" encoding=\"UTF-8\"?>")
                .is_some_and(|body| {
                    body.trim_start()
                        .starts_with("<GroovePattern Version=\"1.0\"")
                        && body.trim_end().ends_with("</GroovePattern>")
                })
        }),
        "ncp" => {
            let mut lines = bytes.split_inclusive(|&c| c == b'\n');
            bytes.len() == 278
                && (0..16).all(|i| {
                    let prefix = format!("Color{i}=00");
                    lines.next().is_some_and(|line| {
                        line.starts_with(prefix.as_bytes())
                            && line.len() == prefix.len() + 8
                            && line[prefix.len()..prefix.len() + 6]
                                .iter()
                                .all(u8::is_ascii_hexdigit)
                            && line.ends_with(b"\r\n")
                    })
                })
        }
        "tbio" => bytes.len() == 10042 && bytes.starts_with(b"2iBT"),
        "dmpatch" => bytes.len() == 288 && bytes.starts_with(b"3PMD"),
        "fsc" | "flp" | "fst" => bytes.starts_with(b"FLhd"),
        "zip" => bytes.starts_with(b"PK\x03\x04"),
        _ => false,
    };
    if !valid {
        return Err("Export type and file extension must match.".into());
    }
    Ok((path, bytes))
}

// Publish a complete copy only if the destination is still free. The target
// may have appeared since the user selected it in the native save dialog.
fn new_flp_copy(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if extension(path)? != "flp" || !bytes.starts_with(b"FLhd") {
        return Err("Choose a new .flp file.".into());
    }
    let parent = path.parent().ok_or("Choose a destination folder.")?;
    let tmp = parent.join(format!(".{}.orion.tmp", ulid::Ulid::new()));
    crate::fs_ops::atomic_write_bytes(tmp.to_str().ok_or("Invalid folder.")?, bytes)?;
    let result = std::fs::hard_link(&tmp, path);
    let _ = std::fs::remove_file(&tmp);
    result.map_err(|e| {
        if e.kind() == std::io::ErrorKind::AlreadyExists {
            "Choose a different name to keep the original FLP.".to_owned()
        } else {
            format!("Choose a folder that supports hard links. {e}")
        }
    })
}

#[tauri::command]
pub async fn daw_write_file(request: Request<'_>) -> Result<(), String> {
    let InvokeBody::Raw(data) = request.body() else {
        return Err("Expected a binary export.".into());
    };
    let exclusive = data.first() == Some(&0);
    let (path, bytes) = split_export(if exclusive { &data[1..] } else { data })?;
    let path = path.to_owned();
    let bytes = bytes.to_vec();
    tauri::async_runtime::spawn_blocking(move || {
        if exclusive {
            new_flp_copy(Path::new(&path), &bytes)
        } else {
            crate::fs_ops::atomic_write_bytes(&path, &bytes)
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn score_scripts_are_small_inputs_only() {
        let p = std::env::temp_dir().join(format!("orion-{}.pyscript", ulid::Ulid::new()));
        std::fs::write(&p, b"# note").unwrap();
        assert_eq!(read(&p).unwrap(), b"# note");
        std::fs::write(&p, vec![0; 65537]).unwrap();
        assert!(read(&p).is_err());
        assert!(split_export(b"/tmp/a.pyscript\0{}").is_err());
        std::fs::remove_file(p).unwrap();
    }
    #[test]
    fn midi_layout_files_are_bounded_json() {
        assert!(split_export(b"/tmp/map.orionmidi\0{}").is_ok());
        assert!(split_export(b"/tmp/map.orionmidi\0[]").is_err());
        let large = format!("/tmp/map.orionmidi\0{{{}}}", " ".repeat(64 * 1024));
        assert!(split_export(large.as_bytes()).is_err());
    }

    #[test]
    fn notation_exports_check_both_ends() {
        for (ext, body) in [
            (
                "musicxml",
                "<?xml version=\"1.0\"?>\n<score-partwise></score-partwise>\n",
            ),
            ("pdf", "%PDF-1.7\n%%EOF\n"),
        ] {
            let path = format!("/tmp/score.{ext}\0");
            assert!(split_export(format!("{path}{body}").as_bytes()).is_ok());
            assert!(split_export(format!("{path}{body}invalid").as_bytes()).is_err());
            assert!(split_export(format!("{path}invalid{body}").as_bytes()).is_err());
        }
    }

    #[test]
    fn bounded_audio_protocol_rejects_bad_extensions_and_relative_paths() {
        for frame in [
            b"mix.wav\0RIFF0000WAVE" as &[u8],
            b"/tmp/a.wav\0MThd",
            b"/tmp/a.midi",
            b"/tmp/a.txt\0{}",
            b"/tmp/out.mid\0",
            b"/tmp/a.oriondaw\0[]",
            b"/tmp/a.orionmix\0[]",
            b"/tmp/a.orionharmonic\0[]",
        ] {
            assert!(split_export(frame).is_err());
        }
        assert!(split_export(b"/tmp/v.mp4\0\0\0\0 ftypisom").is_ok());
        assert!(split_export(b"/tmp/v.mp4\0not mp4").is_err());
        assert!(split_export(b"/tmp/v.png\0\x89PNG\r\n\x1a\n\0\0\0\rIHDR").is_ok());
        assert!(split_export(b"/tmp/v.png\0not png").is_err());
        assert!(split_export(b"/tmp/a.orionmix\0{}").is_ok());
        assert!(split_export(b"/tmp/a.orionharmonic\0{}").is_ok());
        assert!(read(Path::new("/tmp/a.txt")).is_err());
    }

    #[test]
    fn groove_exports_require_a_complete_groove_pattern() {
        let path = "/tmp/groove.groovepat\0";
        let xml = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\r\n";
        let pattern = "<GroovePattern Version=\"1.0\">\r\n</GroovePattern>\r\n";
        let frame = format!("{path}{xml}{pattern}");
        assert!(split_export(frame.as_bytes()).is_ok());
        assert!(split_export(frame.trim_end().as_bytes()).is_ok());
        assert!(split_export(frame.replace("1.0\">", "1.2\">").as_bytes()).is_err());
        assert!(split_export(frame.replace("</GroovePattern>", "").as_bytes()).is_err());
        assert!(split_export(format!("{path}{xml}<html/>{pattern}").as_bytes()).is_err());
    }

    #[test]
    fn native_presets_require_matching_headers_and_sizes() {
        for (name, sig, min, max) in [
            ("/tmp/a.aupreset", b"bplist00" as &[u8], 8, 512 * 1024),
            ("/tmp/a.vstpreset", b"VST3", 77, 1024 * 1024),
        ] {
            let mut packet = name.as_bytes().to_vec();
            packet.push(0);
            let start = packet.len();
            packet.extend_from_slice(sig);
            packet.resize(start + min - 1, 0);
            assert!(split_export(&packet).is_err());
            packet.resize(start + min, 0);
            packet[start..start + sig.len()].copy_from_slice(sig);
            assert!(split_export(&packet).is_ok());
            packet[start] = 0;
            assert!(split_export(&packet).is_err());
            packet[start] = sig[0];
            packet.resize(start + max + 1, 0);
            assert!(split_export(&packet).is_err());
        }
    }

    #[test]
    fn flp_copy_never_overwrites_an_existing_file() {
        let path = std::env::temp_dir().join(format!("orion-{}.flp", ulid::Ulid::new()));
        new_flp_copy(&path, b"FLhd1").unwrap();
        assert!(new_flp_copy(&path, b"FLhd2").is_err());
        assert!(new_flp_copy(&path.with_extension("txt"), b"FLhd3").is_err());
        assert_eq!(read(&path).unwrap(), b"FLhd1");
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn atomic_roundtrip_keeps_raw_audio_and_unicode_path() {
        let path = std::env::temp_dir().join(format!("orion-音-{}.wav", ulid::Ulid::new()));
        let mut frame = path.to_str().unwrap().as_bytes().to_vec();
        let header = b"RIFF\x00\x00\xfe\xffWAVE";
        frame.push(0);
        frame.extend(header);
        let (name, bytes) = split_export(&frame).unwrap();
        assert_eq!(Path::new(name), path);
        crate::fs_ops::atomic_write_bytes(name, bytes).unwrap();
        let out = read(&path).unwrap();
        std::fs::remove_file(path).unwrap();
        assert_eq!(out, header);
    }
}

// WebKit does not decode every codec in a sample pack. Only accept media bytes,
// never a file/URL or an argument supplied by the imported project. The helper
// can read and write pipes only. Bound decoding separately from the input size.
const MAX_SAMPLE: usize = 96 * 1024 * 1024;
static DECODERS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(2);

fn stereo_wav(pcm: &[u8]) -> Result<Vec<u8>, String> {
    if pcm.is_empty() || pcm.len() % 4 != 0 || pcm.len() + 44 > MAX_SAMPLE {
        return Err("The decoded stereo WAV must fit in 96 MiB.".into());
    }
    let mut bytes = Vec::with_capacity(pcm.len() + 44);
    let size = pcm.len() as u32;
    bytes.extend_from_slice(b"RIFF");
    bytes.extend_from_slice(&(size + 36).to_le_bytes());
    bytes.extend_from_slice(b"WAVEfmt ");
    bytes.extend_from_slice(&16u32.to_le_bytes());
    bytes.extend_from_slice(&1u16.to_le_bytes());
    bytes.extend_from_slice(&2u16.to_le_bytes());
    bytes.extend_from_slice(&44100u32.to_le_bytes());
    bytes.extend_from_slice(&(44100u32 * 4).to_le_bytes());
    bytes.extend_from_slice(&4u16.to_le_bytes());
    bytes.extend_from_slice(&16u16.to_le_bytes());
    bytes.extend_from_slice(b"data");
    bytes.extend_from_slice(&size.to_le_bytes());
    bytes.extend_from_slice(pcm);
    Ok(bytes)
}

// A pipe can't seek to the APE footer. The WavPack demuxer can otherwise
// mistake a trailing tag for another block and reject a complete performance.
fn audio_blocks(data: &[u8]) -> &[u8] {
    if !data.starts_with(b"wvpk") {
        return data;
    }
    let mut offset = 0;
    while let Some(header) = data.get(offset..offset + 32) {
        if header.starts_with(b"APETAGEX") && data[data.len() - 32..].starts_with(b"APETAGEX") {
            let size = u32::from_le_bytes(header[12..16].try_into().unwrap()) as usize;
            if size >= 32 && size + 32 == data.len() - offset {
                return &data[..offset];
            }
            break;
        }
        if !header.starts_with(b"wvpk") {
            break;
        }
        let block_size = u32::from_le_bytes(header[4..8].try_into().unwrap()) as usize + 8;
        if block_size < 32 || block_size > data.len() - offset {
            break;
        }
        offset += block_size;
    }
    data
}

async fn decode_sample(data: &[u8]) -> Result<Vec<u8>, String> {
    use std::process::Stdio;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    if data.is_empty() || data.len() > MAX_SAMPLE {
        return Err("Choose an audio file up to 96 MiB.".into());
    }
    let _guard = DECODERS.acquire().await.map_err(|e| e.to_string())?;
    let ffmpeg = crate::media_download::media_download_engines()
        .ffmpeg
        .ok_or("WebKit could not read this sample. Install FFmpeg or convert it to PCM WAV.")?;
    let mut child = tokio::process::Command::new(ffmpeg)
        .args([
            "-nostdin",
            "-v",
            "error",
            "-max_alloc",
            "67108864",
            "-xerror",
            "-threads",
            "1",
            "-protocol_whitelist",
            "pipe",
            "-format_whitelist",
            "wv,ogg,wav,aiff,mp3,flac,aac,mov,matroska,webm",
            "-i",
            "pipe:0",
            "-map",
            "0:a:0",
            "-vn",
            "-sn",
            "-dn",
            "-ac",
            "2",
            "-ar",
            "44100",
            "-f",
            "s16le",
            "pipe:1",
        ])
        .env_clear()
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| e.to_string())?;
    let mut input = child.stdin.take().ok_or("Could not start audio decoder.")?;
    let output = child.stdout.take().ok_or("Could not read audio decoder.")?;
    let work = async {
        let write = async {
            let result = input.write_all(audio_blocks(data)).await;
            drop(input);
            result
        };
        let read = async {
            let mut result = Vec::new();
            output
                .take(MAX_SAMPLE as u64)
                .read_to_end(&mut result)
                .await
                .map_err(|e| e.to_string())?;
            if result.len() >= MAX_SAMPLE {
                return Err("Decoded audio exceeds 96 MiB.".to_string());
            }
            Ok(result)
        };
        let (_, pcm) = tokio::try_join!(
            async {
                write
                    .await
                    .map_err(|_| "Could not decode this audio file.".to_string())
            },
            read
        )?;
        if !child.wait().await.map_err(|e| e.to_string())?.success() {
            return Err("Could not decode audio. Try a PCM WAV file.".to_string());
        }
        stereo_wav(&pcm)
    };
    tokio::time::timeout(std::time::Duration::from_secs(30), work)
        .await
        .map_err(|_| "Audio decoding timed out.".to_string())?
}

#[tauri::command]
pub async fn daw_decode_audio(request: Request<'_>) -> Result<Response, String> {
    let InvokeBody::Raw(data) = request.body() else {
        return Err("Expected binary audio.".into());
    };
    decode_sample(data).await.map(Response::new)
}

#[cfg(test)]
mod decoder_tests {
    use super::*;
    #[test]
    fn wav_header_matches_stereo_pcm() {
        assert!(stereo_wav(&[1, 2]).is_err());
        let wav = stereo_wav(&[1, 2, 3, 4, 5, 6, 7, 8]).unwrap();
        assert_eq!(&wav[0..4], b"RIFF");
        assert_eq!(&wav[4..8], &44u32.to_le_bytes());
        assert_eq!(&wav[22..24], &2u16.to_le_bytes());
        assert_eq!(&wav[40..44], &8u32.to_le_bytes());
    }

    #[tokio::test]
    #[ignore = "Needs a local FFmpeg installation with WavPack"]
    async fn wavpack_roundtrip_and_non_audio_rejection() {
        let ffmpeg = crate::media_download::media_download_engines()
            .ffmpeg
            .unwrap();
        let sound = std::process::Command::new(ffmpeg)
            .args([
                "-nostdin",
                "-v",
                "error",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:duration=0.1",
                "-ac",
                "2",
                "-ar",
                "44100",
                "-f",
                "wv",
                "pipe:1",
            ])
            .output()
            .unwrap();
        assert!(sound.status.success());
        let wav = decode_sample(&sound.stdout).await.unwrap();
        assert_eq!(wav.len(), 4410 * 4 + 44);
        assert!(wav[44..].iter().any(|&v| v != 0));
        assert!(decode_sample(b"#EXTM3U\nexample.wav").await.is_err());
    }
}
