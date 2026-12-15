//! The binary request begins with the codec, bitrate and a PCM format tag.
//! FFmpeg receives only raw, frame-aligned audio. No paths or options from a
//! project are forwarded to the encoder.
use std::{process::Stdio, time::Duration};
use tauri::ipc::{InvokeBody, Request, Response};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

const LIMIT: usize = 256 * 1024 * 1024;
static ENCODERS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(1);

struct Job<'a> {
    muxer: &'static str,
    codec: &'static str,
    format: &'static str,
    rate: u32,
    channels: u8,
    bitrate: u16,
    audio: &'a [u8],
    frames: usize,
}

fn parse(frame: &[u8]) -> Result<Job<'_>, String> {
    if frame.len() <= 10 || frame.len() > LIMIT {
        return Err("Export less than 256 MiB of PCM at once.".into());
    }
    let (muxer, codec) = match frame[0] {
        1 => ("flac", "flac"),
        2 => ("mp3", "libmp3lame"),
        3 => ("ogg", "libvorbis"),
        4 => ("opus", "libopus"),
        5 => ("adts", "aac"),
        _ => return Err("Unsupported audio codec.".into()),
    };
    let (format, bytes) = match frame[1] {
        16 => ("s16le", 2),
        24 => ("s24le", 3),
        32 if muxer != "flac" => ("f32le", 4),
        _ => return Err("Use PCM 16 or 24 bit, or float32 for lossy codecs.".into()),
    };
    let channels = frame[2];
    let bitrate = u16::from_le_bytes(frame[4..6].try_into().unwrap());
    let rate = u32::from_le_bytes(frame[6..10].try_into().unwrap());
    let audio = &frame[10..];
    let stride = channels as usize * bytes;
    if !matches!(channels, 1 | 2)
        || !matches!(rate, 32000 | 44100 | 48000 | 88200 | 96000)
        || !matches!(bitrate, 64 | 96 | 128 | 160 | 192 | 224 | 256 | 320)
        || audio.len() % stride != 0
        || audio.len() / stride > rate as usize * 1200
    {
        return Err("Invalid audio frame count or encoder settings.".into());
    }
    Ok(Job {
        muxer,
        codec,
        format,
        rate,
        channels,
        bitrate,
        audio,
        frames: audio.len() / stride,
    })
}

async fn encode(frame: &[u8]) -> Result<Vec<u8>, String> {
    let job = parse(frame)?;
    let path = crate::media_download::media_download_engines()
        .ffmpeg
        .ok_or("This export needs a local FFmpeg installation. WAV works without FFmpeg.")?;
    let _permit = ENCODERS.acquire().await.map_err(|e| e.to_string())?;
    let mut cmd = tokio::process::Command::new(path);
    cmd.args([
        "-nostdin",
        "-v",
        "error",
        "-max_alloc",
        "67108864",
        "-protocol_whitelist",
        "pipe",
        "-f",
        job.format,
        "-ar",
        &job.rate.to_string(),
        "-ac",
        &job.channels.to_string(),
        "-i",
        "pipe:0",
        "-map",
        "0:a:0",
        "-threads",
        "2",
        "-c:a",
        job.codec,
    ]);
    match job.muxer {
        "flac" => {
            cmd.args(["-compression_level", "6"]);
        }
        "ogg" => {
            // Quality mode is defined for both mono and stereo. Keep the
            // quality steps stable across the two channel counts.
            let quality = match job.bitrate {
                64 => 0,
                96 => 2,
                128 => 4,
                160 => 5,
                192 => 6,
                224 => 7,
                256 => 8,
                _ => 9,
            };
            cmd.args(["-q:a", &quality.to_string()]);
        }
        _ => {
            if job.muxer == "mp3" && job.rate > 48000 {
                cmd.args(["-ar", "48000"]);
            }
            if job.muxer == "opus" {
                cmd.args(["-ar", "48000"]);
            }
            cmd.args(["-b:a", &format!("{}k", job.bitrate)]);
        }
    }
    let mut child = cmd
        .args(["-f", job.muxer, "pipe:1"])
        .env_clear()
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| e.to_string())?;
    let mut input = child.stdin.take().ok_or("Could not start the encoder.")?;
    let output = child.stdout.take().ok_or("Could not read the encoder.")?;
    let failure = "Audio encoding failed. Check your local FFmpeg codecs or export WAV.";
    let work = async {
        let send = async {
            let result = input.write_all(job.audio).await;
            drop(input);
            result.map_err(|_| failure.to_string())
        };
        let read = async {
            let mut data = Vec::new();
            output
                .take(LIMIT as u64 + 1)
                .read_to_end(&mut data)
                .await
                .map_err(|e| e.to_string())?;
            if data.len() > LIMIT {
                return Err("Encoded file exceeds the 256 MiB export limit.".to_string());
            }
            Ok(data)
        };
        let (_, mut data) = tokio::try_join!(send, read)?;
        if !child.wait().await.map_err(|e| e.to_string())?.success() || data.is_empty() {
            return Err(failure.into());
        }
        // The streaming FLAC muxer cannot seek to fill in the 36-bit sample
        // count in STREAMINFO. Preserve its packed sample rate and bit depth.
        if job.muxer == "flac"
            && data.starts_with(b"fLaC")
            && data.len() >= 42
            && data[4] & 127 == 0
        {
            data[21] = (data[21] & 240) | (((job.frames as u64) >> 32) as u8 & 15);
            data[22..26].copy_from_slice(&(job.frames as u32).to_be_bytes());
        }
        Ok(data)
    };
    tokio::time::timeout(Duration::from_secs(180), work)
        .await
        .map_err(|_| "Encoding timed out.".to_string())?
}

#[tauri::command]
pub async fn daw_encode_audio(request: Request<'_>) -> Result<Response, String> {
    let InvokeBody::Raw(frame) = request.body() else {
        return Err("Expected raw PCM.".into());
    };
    encode(frame).await.map(Response::new)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn audio(codec: u8, bits: u8) -> Vec<u8> {
        let mut frame = vec![codec, bits, 2, 0, 192, 0];
        frame.extend_from_slice(&44100u32.to_le_bytes());
        for i in 0..4410 {
            let x = (0.6
                * (i as f32 * 440.0 * std::f32::consts::TAU / 44100.0).sin()
                * i32::MAX as f32) as i32;
            for _ in 0..2 {
                frame.extend_from_slice(&x.to_le_bytes()[4 - bits as usize / 8..]);
            }
        }
        frame
    }
    #[test]
    fn input_uses_only_known_pcm_formats_and_aligned_frames() {
        assert!(parse(&[0; 8]).is_err());
        assert!(parse(&audio(7, 16)).is_err());
        assert!(parse(&audio(1, 32)).is_err());
        let mut data = audio(1, 24);
        assert_eq!(parse(&data).unwrap().frames, 4410);
        data[2] = 0;
        assert!(parse(&data).is_err());
        data[2] = 2;
        data.pop();
        assert!(parse(&data).is_err());
    }
    #[tokio::test]
    #[ignore = "Requires FFmpeg with FLAC, MP3, Ogg Vorbis, Opus and AAC"]
    async fn codecs_accept_stereo_pcm_and_emit_valid_headers() {
        for (codec, signature) in [
            (1, &b"fLaC"[..]),
            (2, b"ID3"),
            (3, b"OggS"),
            (4, b"OggS"),
            (5, &[255]),
        ] {
            let bytes = encode(&audio(codec, 24)).await.unwrap();
            assert!(
                bytes.starts_with(signature),
                "unexpected header for {codec}"
            );
            if codec == 1 {
                assert_eq!(u32::from_be_bytes(bytes[22..26].try_into().unwrap()), 4410);
            }
        }
    }
}
