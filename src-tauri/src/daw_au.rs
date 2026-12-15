//! An isolated child owns every native plugin, including discovery.
//! Plugin state is treated as opaque data, passed only to an explicitly
//! selected component. Plugin code never runs in the Orion UI process.
use tauri::ipc::{Request, Response};

pub fn helper() -> ! {
    #[cfg(target_os = "macos")]
    {
        unsafe extern "C" {
            fn orion_daw_au_run() -> i32;
        }
        // The helper is entered before the desktop runtime or any window.
        // The Objective-C entrypoint owns stdin/stdout and all AU lifetimes.
        std::process::exit(unsafe { orion_daw_au_run() })
    }
    #[cfg(not(target_os = "macos"))]
    std::process::exit(1)
}

#[cfg(any(target_os = "macos", test))]
mod host {
    use serde_json::Value;
    use std::process::Stdio;
    use std::sync::{Arc, Mutex};
    use std::time::Duration;
    use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
    use tokio::process::{Child, ChildStdin, ChildStdout, Command};
    use tokio::sync::{mpsc, oneshot, Notify};

    const MAX_FRAMES: usize = 180 * 44100;
    const MAX_AUDIO: usize = 44 + MAX_FRAMES * 4;
    const MAX_HEADER: usize = 1024 * 1024;
    const MAX_METADATA: usize = 8 * 1024 * 1024;
    const MAX_BLOCK: usize = 32768;
    const MAX_STREAMS: usize = 8;
    const MAX_STATE: usize = 512 * 1024;
    const HELPER: &str = "--orion-daw-audio-unit";
    static SLOTS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(2);
    // Only currently running capture renders can be cancelled. No client
    // process ID or path is accepted, and cancellation needs no worker slot.
    static JOBS: Mutex<Vec<(u64, Arc<Notify>)>> = Mutex::new(Vec::new());

    struct Job(u64, Arc<Notify>);

    impl Job {
        fn start(id: u64) -> Result<Self, String> {
            let mut jobs = JOBS.lock().unwrap_or_else(|e| e.into_inner());
            if jobs.iter().any(|(n, _)| *n == id) {
                return Err("Duplicate Audio Unit render.".into());
            }
            let event = Arc::new(Notify::new());
            jobs.push((id, event.clone()));
            Ok(Self(id, event))
        }

        fn cancel(id: u64) {
            let jobs = JOBS.lock().unwrap_or_else(|e| e.into_inner());
            if let Some((_, event)) = jobs.iter().find(|(n, _)| *n == id) {
                event.notify_one();
            }
        }
    }

    impl Drop for Job {
        fn drop(&mut self) {
            JOBS.lock()
                .unwrap_or_else(|e| e.into_inner())
                .retain(|(id, _)| *id != self.0);
        }
    }

    fn wave(data: &[u8]) -> bool {
        let word = |n| u32::from_le_bytes(data[n..n + 4].try_into().unwrap()) as usize;
        (48..=MAX_AUDIO).contains(&data.len())
            && data.len() % 4 == 0
            && data.starts_with(b"RIFF")
            && data[8..16] == *b"WAVEfmt "
            && data[36..40] == *b"data"
            && word(4) == data.len() - 8
            && word(16) == 16
            && word(20) == 0x0002_0001
            && word(24) == 44100
            && word(28) == 44100 * 4
            && word(32) == 0x0010_0004
            && word(40) == data.len() - 44
    }

    #[derive(Clone, Copy, Debug, PartialEq, Eq)]
    enum Operation {
        List,
        Inspect,
        Midi(Option<u64>),
        Render(usize, Option<u64>),
        Cancel(u64),
        Monitor(u64),
        Control(u64),
        Stream(u64),
        Block(u64, usize),
        End(u64),
    }

    fn valid_clock(item: &Value) -> bool {
        let Some(row) = item.as_array() else {
            return false;
        };
        if !matches!(row.len(), 2 | 7 | 11) {
            return false;
        }
        let number = |i: usize, max: f64| row[i].as_f64().is_some_and(|v| (0.0..=max).contains(&v));
        if !row[0].as_f64().is_some_and(|v| (10.0..=522.0).contains(&v)) || !number(1, 1e6) {
            return false;
        }
        if row.len() == 2 {
            return true;
        }
        number(2, 1e7)
            && matches!(row[3].as_u64(), Some(1..=32))
            && matches!(row[4].as_u64(), Some(1 | 2 | 4 | 8 | 16 | 32))
            && number(5, row[1].as_f64().unwrap() + 1e-6)
            && matches!(row[6].as_u64(), Some(0..=10_000_000))
            && (row.len() == 7
                || number(7, 1e6)
                    && number(8, 1e6)
                    && row[7].as_f64() < row[8].as_f64()
                    && number(9, 1e7)
                    && number(10, 1e7)
                    && row[9].as_f64() < row[10].as_f64())
    }

    fn valid_state(id: &str, state: &str) -> bool {
        let Some((key, data)) = state.split_once(':') else {
            return false;
        };
        let binding = if id.len() == 24 {
            key == id
        } else {
            key.len() == 64 && key.bytes().all(|b| b.is_ascii_hexdigit())
        };
        let data = data.as_bytes();
        if !binding
            || data.is_empty()
            || data.len() % 4 != 0
            || data.len() > 4 * MAX_STATE.div_ceil(3)
        {
            return false;
        }
        let padding = if data.ends_with(b"==") {
            2
        } else if data.ends_with(b"=") {
            1
        } else {
            0
        };
        data.len() / 4 * 3 - padding <= MAX_STATE
            && data[..data.len() - padding]
                .iter()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/'))
    }

    fn validate(input: &[u8]) -> Result<Operation, String> {
        if input.len() > MAX_HEADER + 1 + MAX_AUDIO {
            return Err("Audio Unit request exceeds the three-minute limit.".into());
        }
        let mut split = input.splitn(2, |&b| b == 0);
        let head = split.next().unwrap_or_default();
        let audio = split.next().ok_or("Incomplete Audio Unit request.")?;
        if head.len() > MAX_HEADER {
            return Err("Too many Audio Unit settings or notes.".into());
        }
        let request: Value =
            serde_json::from_slice(head).map_err(|_| "Invalid Audio Unit request.")?;
        let op = request.get("op").and_then(Value::as_str);
        if request.get("effect").is_some_and(|v| !v.is_boolean()) {
            return Err("Invalid plugin role.".into());
        }
        if request
            .get("realtime")
            .is_some_and(|v| op != Some("stream") || !v.is_boolean())
        {
            return Err("Invalid plugin processing mode.".into());
        }
        let exporting = request["exportPreset"].as_bool() == Some(true);
        if request.get("exportPreset").is_some()
            && (!exporting || op != Some("inspect") || request.get("externalPreset").is_some())
        {
            return Err("Invalid native preset capture.".into());
        }
        if request.get("externalPreset").is_some()
            && (op != Some("inspect")
                || request["externalPreset"].as_bool() != Some(true)
                || request.get("state").is_none()
                || request["id"].as_str().is_none_or(|id| id.len() != 24))
        {
            return Err("Invalid Audio Unit preset.".into());
        }
        if let Some(size) = request.get("fixedBlock") {
            if (!exporting && !matches!(op, Some("render" | "stream" | "monitor")))
                || !matches!(size.as_u64(), Some(128 | 256 | 512))
                || !request["id"]
                    .as_str()
                    .is_some_and(|id| id.starts_with("cp:") || id.starts_with("v3:"))
            {
                return Err("Invalid processing buffer.".into());
            }
        }
        if let Some(bus) = request.get("inputBus") {
            if !matches!(op, Some("stream" | "block"))
                || request["effect"].as_bool() != Some(true)
                || !matches!(bus.as_u64(), Some(1..=31))
            {
                return Err("Invalid plugin sidechain bus.".into());
            }
        }
        if request.get("changes").is_some() && op != Some("block") {
            return Err("Parameter changes require a running native plugin.".into());
        }
        if let Some(buses) = request.get("outputBuses") {
            let valid = op == Some("stream")
                && buses.as_array().is_some_and(|ids| {
                    (1..=8).contains(&ids.len())
                        && ids.iter().all(|id| matches!(id.as_u64(), Some(0..=31)))
                        && ids.windows(2).all(|w| w[0].as_u64() < w[1].as_u64())
                });
            if !valid {
                return Err("Choose up to eight distinct plugin outputs.".into());
            }
        }
        if let Some(state) = request.get("state") {
            let id = request["id"].as_str().unwrap_or_default();
            if !matches!(
                op,
                Some("inspect" | "monitor" | "stream" | "render" | "midi")
            ) || !state.as_str().is_some_and(|s| valid_state(id, s))
            {
                return Err("Invalid native plugin snapshot or state larger than 512 KiB.".into());
            }
        }
        let job = match request.get("job") {
            Some(n) => Some(
                n.as_u64()
                    .filter(|n| (1..=9_007_199_254_740_991).contains(n))
                    .ok_or("Invalid Audio Unit job.")?,
            ),
            None => None,
        };
        if op == Some("cancel") && audio.is_empty() {
            return Ok(Operation::Cancel(job.ok_or("Missing Audio Unit job.")?));
        }
        if op == Some("list") && audio.is_empty() {
            return Ok(Operation::List);
        }
        if op == Some("block") && head.len() <= 256 * 1024 {
            if request
                .get("bpm")
                .is_some_and(|v| !v.as_f64().is_some_and(|n| (10.0..=522.0).contains(&n)))
                || request
                    .get("beat")
                    .is_some_and(|v| !v.as_f64().is_some_and(|n| (0.0..=1_000_000.0).contains(&n)))
            {
                return Err("Invalid plugin transport.".into());
            }
            let frames = request["frames"]
                .as_u64()
                .filter(|&n| (1..=MAX_BLOCK as u64).contains(&n))
                .ok_or("Invalid native instrument block length.")?;
            let effect = request["effect"].as_bool().unwrap_or(false);
            let size = match (effect, request.get("inputBus")) {
                (true, Some(_)) => frames as usize * 16,
                (true, None) => frames as usize * 8,
                _ => 0,
            };
            if let Some(clock) = request.get("transport") {
                let valid = clock.as_array().is_some_and(|points| {
                    points.len() == frames.div_ceil(512) as usize && points.iter().all(valid_clock)
                });
                if !valid {
                    return Err("Invalid native plugin transport.".into());
                }
            }
            if audio.len() != size {
                return Err("Invalid native effect input size.".into());
            }
            if let Some(values) = request.get("changes") {
                let changes = values
                    .as_array()
                    .filter(|v| v.len() <= 4096)
                    .ok_or("Too many native plugin automation events.")?;
                let mut previous = 0;
                for change in changes {
                    let Some(row) = change.as_array().filter(|row| row.len() == 3) else {
                        return Err("Invalid plugin automation event.".into());
                    };
                    previous = row[0]
                        .as_u64()
                        .filter(|&n| n >= previous && n < frames)
                        .ok_or("Invalid native automation event timing.")?;
                    if !row[1].as_u64().is_some_and(|id| id <= u32::MAX as u64)
                        || !row[2].as_f64().is_some_and(f64::is_finite)
                    {
                        return Err("Invalid native plugin parameter.".into());
                    }
                }
            }
            let events = request["events"]
                .as_array()
                .filter(|a| a.len() <= 4096)
                .ok_or("Too many instrument events in a block.")?;
            if effect && !events.is_empty() {
                return Err("Effects require stereo audio.".into());
            }
            let mut previous = 0;
            for event in events {
                let Some(values) = event.as_array().filter(|e| e.len() == 4) else {
                    return Err("Invalid instrument event.".into());
                };
                previous = values[0]
                    .as_u64()
                    .filter(|&n| n >= previous && n < frames)
                    .ok_or("Invalid instrument event timing.")?;
                if !matches!(values[1].as_u64(), Some(0x80..=0xef))
                    || !matches!(values[2].as_u64(), Some(0..=127))
                    || !matches!(values[3].as_u64(), Some(0..=127))
                {
                    return Err("Invalid native instrument MIDI message.".into());
                }
            }
            return Ok(Operation::Block(
                job.ok_or("Missing plugin session.")?,
                frames as usize,
            ));
        }
        if audio.is_empty() && head.len() <= 65536 {
            if op == Some("end") {
                return Ok(Operation::End(job.ok_or("Missing Audio Unit session.")?));
            }
            if op == Some("live") {
                if ["editor", "capture"]
                    .iter()
                    .any(|&k| request.get(k).is_some_and(|v| !v.is_boolean()))
                {
                    return Err("Invalid native editor option.".into());
                }
                if let Some(midi) = request.get("midi") {
                    let valid = midi.as_array().is_some_and(|events| {
                        events.len() <= 256
                            && events.iter().all(|event| {
                                event.as_array().is_some_and(|v| {
                                    v.len() == 3
                                        && matches!(v[0].as_u64(), Some(0x80..=0xef))
                                        && matches!(v[1].as_u64(), Some(0..=127))
                                        && matches!(v[2].as_u64(), Some(0..=127))
                                })
                            })
                    });
                    if !valid {
                        return Err("Invalid Audio Unit MIDI events.".into());
                    }
                }
                return Ok(Operation::Control(
                    job.ok_or("Missing Audio Unit session.")?,
                ));
            }
        }
        let id = request["id"]
            .as_str()
            .ok_or("Missing Audio Unit identifier.")?;
        let module = id.len() == 67
            && (id.starts_with("cp:") || id.starts_with("v3:"))
            && id[3..].bytes().all(|b| b.is_ascii_hexdigit());
        let unit = id.len() == 24
            && id.bytes().all(|b| b.is_ascii_hexdigit())
            && matches!(&id[..8], "61756d75" | "61756678" | "61756d66");
        if !module && !unit {
            return Err("Invalid installed plugin identifier.".into());
        }
        if exporting && id.starts_with("cp:") {
            return Err("Use an Orion preset for this plugin.".into());
        }
        if request
            .get("classIndex")
            .is_some_and(|v| !matches!(v.as_u64(), Some(0..=255)))
        {
            return Err("Invalid plugin class.".into());
        }
        if op == Some("inspect") && audio.is_empty() {
            return Ok(Operation::Inspect);
        }
        if op == Some("monitor") && audio.is_empty() {
            let effect = request["effect"].as_bool().unwrap_or(false);
            if !module && (effect == id.starts_with("61756d75")) {
                return Err("Mismatched plugin role.".into());
            }
            return Ok(Operation::Monitor(
                job.ok_or("Missing Audio Unit session.")?,
            ));
        }
        if op == Some("stream") && audio.is_empty() {
            if request
                .get("rate")
                .is_some_and(|r| !matches!(r.as_u64(), Some(8000..=192000)))
            {
                return Err("Unsupported native sample rate.".into());
            }
            let effect = request["effect"].as_bool().unwrap_or(false);
            if !module && (effect == id.starts_with("61756d75")) {
                return Err("Mismatched plugin role.".into());
            }
            return Ok(Operation::Stream(job.ok_or("Missing plugin session.")?));
        }
        if !matches!(op, Some("render" | "midi")) {
            return Err("Unknown Audio Unit operation.".into());
        }
        let frames = request["frames"]
            .as_u64()
            .filter(|n| (1..=MAX_FRAMES as u64).contains(n))
            .ok_or("Choose up to three minutes of audio.")? as usize;
        // For CLAP and VST3 the selected class's actual role is verified in
        // the helper after querying the factory in the installed module.
        let instrument = id.starts_with("61756d75") || (module && audio.is_empty());
        if op == Some("midi") {
            if (!audio.is_empty() && !wave(audio))
                || !request["notes"].as_array().is_some_and(|v| v.len() <= 8192)
            {
                return Err("Invalid MIDI burn input.".into());
            }
            return Ok(Operation::Midi(job));
        }
        if (instrument && !audio.is_empty()) || (!instrument && !wave(audio)) {
            return Err(
                "Effects require 44.1 kHz stereo PCM16 WAV input. Instruments take MIDI notes."
                    .into(),
            );
        }
        let notes = request
            .get("notes")
            .map_or(Some(0), |value| value.as_array().map(Vec::len));
        if !matches!(notes, Some(0..=8192)) || (instrument && notes == Some(0)) {
            return Err("Choose up to 8,192 notes for the instrument.".into());
        }
        Ok(Operation::Render(frames, job))
    }

    fn response(op: Operation, bytes: Vec<u8>) -> Result<Vec<u8>, String> {
        if let Operation::Render(frames, _) = op {
            if bytes.len() == 44 + frames * 4 && wave(&bytes) {
                return Ok(bytes);
            }
        }
        if bytes.len() <= MAX_METADATA {
            if let Ok(json) = serde_json::from_slice::<Value>(&bytes) {
                if let Some(message) = json["error"].as_str() {
                    return Err(message.chars().take(2048).collect());
                }
                match op {
                    Operation::List if json["units"].is_array() => return Ok(bytes),
                    Operation::Midi(_)
                        if json["events"].as_array().is_some_and(|e| e.len() <= 16384) =>
                    {
                        return Ok(bytes)
                    }
                    Operation::Inspect
                        if json["parameters"].is_array() && json["presets"].is_array() =>
                    {
                        return Ok(bytes)
                    }
                    _ => {}
                }
            }
        }
        Err("Invalid response from the Audio Unit process.".into())
    }

    async fn run(exe: &std::path::Path, input: &[u8], op: Operation) -> Result<Vec<u8>, String> {
        let mut child = Command::new(exe)
            .arg(HELPER)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true)
            .spawn()
            .map_err(|e| format!("Cannot start the Audio Unit process. {e}"))?;
        let mut stdin = child.stdin.take().ok_or("Missing Audio Unit input.")?;
        let stdout = child.stdout.take().ok_or("Missing Audio Unit output.")?;
        let max_len = match op {
            Operation::Render(frames, _) => (44 + 4 * frames).max(8192),
            _ => MAX_METADATA,
        };
        let send = async move {
            stdin.write_all(input).await?;
            stdin.shutdown().await
        };
        let receive = async move {
            let mut output = Vec::new();
            stdout
                .take(max_len as u64 + 1)
                .read_to_end(&mut output)
                .await?;
            if output.len() > max_len {
                return Err(std::io::Error::other("Audio Unit output too large"));
            }
            Ok(output)
        };
        let (_, bytes, status) = tokio::try_join!(send, receive, child.wait())
            .map_err(|e| format!("Audio Unit communication failed. {e}"))?;
        if !status.success() {
            return Err(
                "The Audio Unit process stopped unexpectedly. Try another unit or preset.".into(),
            );
        }
        response(op, bytes)
    }

    // Live monitors own the default output. Sequenced channels instead
    // return bounded float32 blocks to the existing DAW mixer.
    type Reply = Result<Vec<u8>, String>;
    type Packet = (Operation, Vec<u8>, oneshot::Sender<Reply>);
    struct Session {
        job: u64,
        stream: bool,
        queue: mpsc::Sender<Packet>,
        stop: Arc<Notify>,
    }
    static LIVE: Mutex<Vec<Session>> = Mutex::new(Vec::new());

    struct Monitor {
        child: Child,
        input: ChildStdin,
        output: BufReader<ChildStdout>,
        pairs: usize,
    }
    impl Monitor {
        fn start() -> std::io::Result<Self> {
            let mut child = Command::new(std::env::current_exe()?)
                .arg(HELPER)
                .env("ORION_DAW_AU_MONITOR", "1")
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .kill_on_drop(true)
                .spawn()?;
            let input = child
                .stdin
                .take()
                .ok_or_else(|| std::io::Error::other("Missing monitor input"))?;
            let output = BufReader::new(
                child
                    .stdout
                    .take()
                    .ok_or_else(|| std::io::Error::other("Missing monitor output"))?,
            );
            Ok(Self {
                child,
                input,
                output,
                pairs: 1,
            })
        }

        async fn exchange(&mut self, op: Operation, request: &[u8]) -> Reply {
            let message = "The native plugin stopped responding.";
            self.input.write_all(request).await.map_err(|_| message)?;
            let mut data = Vec::new();
            (&mut self.output)
                .take(if matches!(op, Operation::Control(_)) {
                    MAX_HEADER as u64
                } else {
                    65536
                })
                .read_until(0, &mut data)
                .await
                .map_err(|_| message)?;
            if data.pop() != Some(0) {
                return Err(message.into());
            }
            let reply = serde_json::from_slice::<Value>(&data).map_err(|_| message)?;
            if let Some(error) = reply["error"].as_str() {
                return Err(error.chars().take(2048).collect());
            }
            if let Operation::Stream(_) = op {
                let head = request.split(|&b| b == 0).next().unwrap_or_default();
                let request = serde_json::from_slice::<Value>(head).map_err(|_| message)?;
                self.pairs = request["outputBuses"].as_array().map_or(1, Vec::len);
                if !(1..=8).contains(&self.pairs)
                    || reply["pairs"].as_u64() != Some(self.pairs as u64)
                {
                    return Err("Invalid native plugin bus layout.".into());
                }
                return match reply["latency"].as_u64() {
                    Some(0..=1920000) => Ok(data),
                    _ => Err("Unsupported native instrument latency.".into()),
                };
            }
            if let Operation::Block(_, frames) = op {
                if reply["block"].as_u64() != Some(frames as u64)
                    || reply["pairs"].as_u64() != Some(self.pairs as u64)
                {
                    return Err(message.into());
                }
                data.resize(frames * 8 * self.pairs, 0);
                self.output
                    .read_exact(&mut data)
                    .await
                    .map_err(|_| message)?;
                return Ok(data);
            }
            let peak = reply["peak"]
                .as_f64()
                .is_some_and(|v| (0.0..=1.0).contains(&v));
            if !peak || reply["frames"].as_u64().is_none() {
                return Err(message.into());
            }
            Ok(data)
        }
    }

    async fn serve(
        mut worker: Monitor,
        mut queue: mpsc::Receiver<Packet>,
        stop: Arc<Notify>,
        stream: bool,
    ) {
        let mut first = true;
        let idle = Duration::from_secs(if stream { 60 } else { 10 });
        loop {
            let packet = tokio::select! {
                _=stop.notified()=>break,
                packet=tokio::time::timeout(idle,queue.recv())=>packet,
            };
            let Ok(Some((op, bytes, reply))) = packet else {
                break;
            };
            let limit = Duration::from_secs(if first {
                20
            } else if matches!(op, Operation::Block(..)) {
                5
            } else {
                3
            });
            let result = tokio::select! {
                _=stop.notified()=>break,
                result=tokio::time::timeout(limit,worker.exchange(op,&bytes))=>
                    result.unwrap_or_else(|_|Err("Native instrument timed out.".into())),
            };
            first = false;
            let failed = result.is_err();
            if reply.send(result).is_err() || failed {
                break;
            }
        }
        // EOF asks the unit to silence all voices and release Core Audio.
        // A stuck plugin cannot keep the old output device open indefinitely.
        drop(worker.input);
        if tokio::time::timeout(Duration::from_millis(300), worker.child.wait())
            .await
            .is_err()
        {
            let _ = worker.child.kill().await;
        }
        let mut live = LIVE.lock().unwrap_or_else(|e| e.into_inner());
        live.retain(|s| !Arc::ptr_eq(&s.stop, &stop));
    }

    async fn live_command(input: &[u8], op: Operation) -> Reply {
        let (reply, answer) = oneshot::channel();
        {
            let mut live = LIVE.lock().unwrap_or_else(|e| e.into_inner());
            let stream = matches!(op, Operation::Stream(_) | Operation::Block(..));
            let id = match op {
                Operation::End(id) => {
                    if let Some(i) = live.iter().position(|s| s.job == id) {
                        live.swap_remove(i).stop.notify_one();
                    }
                    return Ok(Vec::new());
                }
                Operation::Monitor(job) | Operation::Stream(job) => {
                    if live.iter().any(|s| s.job == job) {
                        return Err("Duplicate native instrument session.".into());
                    }
                    if !stream && live.iter().any(|s| !s.stream) {
                        return Err("Another instrument is being monitored.".into());
                    }
                    if stream && live.iter().filter(|s| s.stream).count() >= MAX_STREAMS {
                        return Err(
                            "Use at most eight simultaneous native instrument and effect streams."
                                .into(),
                        );
                    }
                    let worker = Monitor::start().map_err(|e| e.to_string())?;
                    let (queue, rx) = mpsc::channel(if stream { 2 } else { 64 });
                    let stop = Arc::new(Notify::new());
                    tokio::spawn(serve(worker, rx, stop.clone(), stream));
                    live.push(Session {
                        job,
                        stream,
                        queue,
                        stop,
                    });
                    job
                }
                Operation::Control(id) | Operation::Block(id, _) => id,
                _ => unreachable!(),
            };
            let session = live
                .iter()
                .find(|s| s.job == id && s.stream == stream)
                .ok_or("Native instrument session is closed.")?;
            if session.queue.try_send((op, input.to_vec(), reply)).is_err() {
                session.stop.notify_one();
                return Err("Native instrument overloaded. Restart playback.".into());
            }
        }
        answer
            .await
            .map_err(|_| "Native instrument session closed.".to_owned())?
    }

    pub(super) async fn invoke(input: &[u8]) -> Result<Vec<u8>, String> {
        let op = validate(input)?;
        if matches!(
            op,
            Operation::Monitor(_)
                | Operation::Control(_)
                | Operation::End(_)
                | Operation::Stream(_)
                | Operation::Block(..)
        ) {
            return live_command(input, op).await;
        }
        if let Operation::Cancel(id) = op {
            Job::cancel(id);
            return Ok(Vec::new());
        }
        let _slot = SLOTS
            .try_acquire()
            .map_err(|_| "An Audio Unit is busy. Wait for it to finish.")?;
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let seconds = match op {
            Operation::List => 10,
            Operation::Inspect => 20,
            Operation::Render(..) | Operation::Midi(_) => 60,
            _ => unreachable!(),
        };
        // Dropping the future on timeout or cancellation closes both pipes
        // and kills the child, even if the plugin is still loading.
        let task = tokio::time::timeout(Duration::from_secs(seconds), run(&exe, input, op));
        let result = if let Operation::Render(_, Some(id)) | Operation::Midi(Some(id)) = op {
            let job = Job::start(id)?;
            tokio::select! {
                _ = job.1.notified() => return Err("Audio Unit capture cancelled.".into()),
                result = task => result,
            }
        } else {
            task.await
        };
        result.map_err(|_| "Audio Unit timed out. The worker was stopped.".to_string())?
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn accepts_only_bounded_component_requests() {
            assert_eq!(validate(b"{\"op\":\"list\"}\0"), Ok(Operation::List));
            assert_eq!(
                validate(b"{\"op\":\"inspect\",\"id\":\"617566786c7061736170706c\"}\0"),
                Ok(Operation::Inspect)
            );
            assert!(validate(b"{\"op\":\"inspect\",\"id\":\"/tmp/plugin\"}\0").is_err());
            assert!(validate(
                b"{\"op\":\"render\",\"id\":\"617566786c7061736170706c\",\"frames\":12}\0junk"
            )
            .is_err());
            assert!(validate(b"{\"op\":\"render\",\"id\":\"61756d75646c73206170706c\",\"frames\":7940000,\"notes\":[[0,1,60,80]]}\0").is_err());
            assert!(validate(b"{\"op\":\"list\"}").is_err());
            assert!(validate(&vec![b'a'; MAX_HEADER + 2]).is_err());
        }

        #[test]
        fn module_ids_select_only_discovered_bundles_and_bounded_classes() {
            let check = |format: &str, digest: &str, class: u32, op: &str| {
                let request = serde_json::json!({
                    "op":op, "id":format!("{format}:{digest}"), "classIndex":class,
                    "frames":512,"notes":[[12,300,64,100]], "job":145,
                });
                let mut input = serde_json::to_vec(&request).unwrap();
                input.push(0);
                validate(&input)
            };
            for format in ["v3", "cp"] {
                let digest = "b2".repeat(32);
                assert_eq!(check(format, &digest, 0, "inspect"), Ok(Operation::Inspect));
                assert_eq!(
                    check(format, &digest, 255, "render"),
                    Ok(Operation::Render(512, Some(145)))
                );
                assert_eq!(
                    check(format, &digest, 1, "midi"),
                    Ok(Operation::Midi(Some(145)))
                );
                assert_eq!(
                    check(format, &digest, 1, "monitor"),
                    Ok(Operation::Monitor(145))
                );
                assert!(check(format, &digest, 256, "inspect").is_err());
                assert!(check(format, &digest[..63], 0, "inspect").is_err());
                assert!(check(format, "/tmp/example.plugin", 0, "inspect").is_err());
                assert!(check(format, &"xx".repeat(32), 0, "render").is_err());
            }
            assert!(check("xx", &"a1".repeat(32), 0, "inspect").is_err());
        }

        fn frame(value: Value, bytes: usize) -> Result<Operation, String> {
            let mut v = serde_json::to_vec(&value).unwrap();
            v.resize(v.len() + 1 + bytes, 0);
            validate(&v)
        }

        #[test]
        fn snapshots_bind_to_one_component_with_bounded_binary() {
            let id = "617566786c7061736170706c";
            let packet = |state: String| serde_json::json!({"id":id,"op":"monitor","effect":true,"job":1,"state":state});
            assert_eq!(
                frame(packet(format!("{id}:AAE=")), 0),
                Ok(Operation::Monitor(1))
            );
            assert!(frame(
                packet(format!(
                    "{id}:{}=",
                    "A".repeat(4 * MAX_STATE.div_ceil(3) - 1)
                )),
                0
            )
            .is_ok());
            assert!(frame(
                packet(format!("{id}:{}", "A".repeat(4 * MAX_STATE.div_ceil(3)))),
                0
            )
            .is_err());
            for state in [
                "wrong:AAE=",
                "617566786c7061736170706c:AA?=",
                "617566786c7061736170706c:",
                "617566786c7061736170706c:A===",
            ] {
                assert!(frame(packet(state.into()), 0).is_err());
            }
            assert!(frame(serde_json::json!({"op":"live","job":2,"capture":5}), 0).is_err());
            assert!(frame(serde_json::json!({"op":"live","job":2,"editor":"true"}), 0).is_err());
        }

        #[test]
        fn stream_validates_roles_rate_stereo_frames_and_ordered_midi() {
            let plugin = |effect: bool, rate: u32| serde_json::json!({"op":"stream","id":"617566786c7061736170706c","effect":effect,"job":2,"rate":rate});
            assert_eq!(frame(plugin(true, 48000), 0), Ok(Operation::Stream(2)));
            let mut live = plugin(true, 44100);
            live["realtime"] = Value::Bool(true);
            assert_eq!(frame(live.clone(), 0), Ok(Operation::Stream(2)));
            live["realtime"] = Value::Number(1.into());
            assert!(frame(live, 0).is_err());
            assert!(frame(plugin(false, 48000), 0).is_err());
            assert!(frame(plugin(true, 192001), 0).is_err());
            let block = |effect: bool, events: Vec<[u32; 4]>| serde_json::json!({"op":"block","job":2,"frames":64,"effect":effect,"events":events});
            assert_eq!(frame(block(true, vec![]), 512), Ok(Operation::Block(2, 64)));
            assert!(frame(block(true, vec![]), 511).is_err());
            assert!(frame(block(true, vec![[1, 144, 40, 64]]), 512).is_err());
            assert!(frame(block(false, vec![]), 512).is_err());
            assert!(frame(block(false, vec![[3, 144, 40, 64], [2, 128, 40, 0]]), 0).is_err());
            assert!(frame(block(false, vec![[64, 144, 40, 64]]), 0).is_err());
            assert_eq!(
                frame(block(false, vec![[0, 144, 40, 64], [63, 128, 40, 0]]), 0),
                Ok(Operation::Block(2, 64))
            );
        }

        #[test]
        fn validates_meter_and_loop_for_instruments_and_effects() {
            let block = |effect: bool, clock: Value| {
                let packet = serde_json::json!({"op":"block","job":12,"frames":321,
                    "effect":effect,"transport":[clock],"events":[]});
                frame(packet, if effect { 321 * 8 } else { 0 })
            };
            for effect in [true, false] {
                for valid in [
                    serde_json::json!([130, 2, 1, 3, 4, 0, 0]),
                    serde_json::json!([170, 5, 2.75, 7, 8, 4, 1, 1, 6, 0.53, 3]),
                ] {
                    assert_eq!(block(effect, valid), Ok(Operation::Block(12, 321)));
                }
                for invalid in [
                    serde_json::json!([120, 3, 1.5, 7, 9, 3, 1]),
                    serde_json::json!([120, 3, 1.5, 7, 8, 4, 1]),
                    serde_json::json!([120, 3, 1.5, 7, 8, 0, -1]),
                    serde_json::json!([120, 3, 1.5, 7, 8, 0, 0, 2, 1, 1, 3]),
                    serde_json::json!([120, 3, 1.5, 7, 8, 0, 0, 2, 6, 1, 1]),
                    serde_json::json!([120, 3, 1.5, 7, 8, 0, 0, 2, 6, 1]),
                ] {
                    assert!(block(effect, invalid).is_err());
                }
            }
        }

        #[test]
        fn validates_effect_clock_for_each_partial_or_full_quantum() {
            let block = |clock: Value| {
                let packet = serde_json::json!({"op":"block","job":12,"frames":513,
                    "effect":true,"transport":clock,"events":[]});
                frame(packet, 513 * 8)
            };
            assert_eq!(
                block(serde_json::json!([[155, 8.25], [145, 2.75]])),
                Ok(Operation::Block(12, 513))
            );
            for invalid in [
                serde_json::json!([[155, 8.25]]),
                serde_json::json!([[155, 8.25], [145, 2.75], [120, 0]]),
                serde_json::json!([[155, 8.25], [1, 0]]),
                serde_json::json!([[155, 8.25], [145, -1]]),
                serde_json::json!([[155, 8.25], [145, "beat"]]),
            ] {
                assert!(block(invalid).is_err());
            }
        }

        #[test]
        fn validates_ordered_bounded_parameter_changes_for_streams() {
            use serde_json::json;
            let check = |changes| {
                frame(
                    json!({"op":"block","frames":64,"job":11,"events":[],"changes":changes}),
                    0,
                )
            };
            assert_eq!(
                check(json!([[0, 4294967295u32, -12.1], [63, 0, 1]])),
                Ok(Operation::Block(11, 64))
            );
            for values in [
                json!([[0, 0]]),
                json!([[64, 1, 1]]),
                json!([[1, 0, 0], [0, 1, 1]]),
                json!([[0, 4294967296u64, 0]]),
                json!([[1, 3, null]]),
                json!(vec![[0, 0, 0]; 4097]),
            ] {
                assert!(check(values).is_err());
            }
        }

        #[test]
        fn native_presets_are_explicit_inspection_requests_only() {
            use serde_json::json;
            let au = "617566786c7061736170706c";
            let mut request = json!({"op":"inspect","id":au,"externalPreset":true});
            assert!(frame(request.clone(), 0).is_err());
            request["state"] = json!(format!("{au}:AQI="));
            assert_eq!(frame(request.clone(), 0), Ok(Operation::Inspect));
            request["exportPreset"] = json!(true);
            assert!(frame(request, 0).is_err());
            let mut export = json!({"op":"inspect","id":au,"exportPreset":true});
            assert_eq!(frame(export.clone(), 0), Ok(Operation::Inspect));
            export["id"] = json!(format!("cp:{}", "be".repeat(32)));
            assert!(frame(export.clone(), 0).is_err());
            export["id"] = json!(format!("v3:{}", "be".repeat(32)));
            export["fixedBlock"] = json!(256);
            assert_eq!(frame(export.clone(), 0), Ok(Operation::Inspect));
            export["op"] = json!("monitor");
            export["job"] = json!(5);
            assert!(frame(export, 0).is_err());
        }

        #[test]
        fn fixed_processing_size_is_a_per_module_audio_setting() {
            use serde_json::json;
            for format in ["v3:", "cp:"] {
                let id = format.to_owned() + &"e1".repeat(32);
                let mut packet = json!({"op":"stream","id":id,"job":20});
                for size in [128, 256, 512] {
                    packet["fixedBlock"] = json!(size);
                    assert_eq!(frame(packet.clone(), 0), Ok(Operation::Stream(20)));
                }
                for size in [json!("128"), json!(0), json!(511), json!(1024), json!(null)] {
                    packet["fixedBlock"] = size;
                    assert!(frame(packet.clone(), 0).is_err());
                }
                packet["fixedBlock"] = json!(256);
                packet["op"] = json!("inspect");
                assert!(frame(packet.clone(), 0).is_err());
                packet["op"] = json!("monitor");
                packet["id"] = json!("61756d75646c73206170706c");
                assert!(frame(packet.clone(), 0).is_err());
            }
        }

        #[test]
        fn checks_sparse_plugin_outputs_and_planar_sidechain_size() {
            use serde_json::json;
            let mut stream =
                json!({"op":"stream","id":"61756d75646c73206170706c","job":42,"rate":48000});
            stream["outputBuses"] = json!([0, 3, 9, 31]);
            assert_eq!(frame(stream.clone(), 0), Ok(Operation::Stream(42)));
            for buses in [
                json!([]),
                json!([0, 1, 2, 3, 4, 5, 6, 7, 8]),
                json!([3, 3]),
                json!([9, 0]),
                json!([32]),
                json!([-1]),
                json!([1.5]),
            ] {
                stream["outputBuses"] = buses;
                assert!(frame(stream.clone(), 0).is_err());
            }
            let mut block =
                json!({"op":"block","job":42,"frames":13,"effect":true,"events":[],"inputBus":31});
            assert_eq!(frame(block.clone(), 208), Ok(Operation::Block(42, 13)));
            assert!(frame(block.clone(), 104).is_err());
            block["inputBus"] = json!(32);
            assert!(frame(block.clone(), 208).is_err());
            block["inputBus"] = json!(1);
            block["effect"] = json!(false);
            assert!(frame(block, 0).is_err());
        }

        #[test]
        fn monitor_accepts_instruments_and_bounded_channel_midi_only() {
            let validate_packet = |value: serde_json::Value| {
                let mut bytes = serde_json::to_vec(&value).unwrap();
                bytes.push(0);
                validate(&bytes)
            };
            let start = |id: &str| serde_json::json!({"op":"monitor","id":id,"job":123});
            let midi =
                |events: Vec<[u16; 3]>| serde_json::json!({"op":"live","midi":events,"job":123});
            assert_eq!(
                validate_packet(start("61756d75646c73206170706c")),
                Ok(Operation::Monitor(123))
            );
            assert!(validate_packet(start("617566786c7061736170706c")).is_err());
            assert_eq!(
                validate_packet(midi(vec![[144, 60, 100], [128, 60, 0]])),
                Ok(Operation::Control(123))
            );
            for invalid in [
                [240, 0, 0],
                [255, 0, 0],
                [144, 60, 128],
                [128, 128, 0],
                [0, 1, 2],
            ] {
                assert!(validate_packet(midi(vec![invalid])).is_err());
            }
            assert!(validate_packet(midi(vec![[144, 32, 32]; 257])).is_err());
            assert!(validate_packet(serde_json::json!({"op":"live"})).is_err());
            assert_eq!(
                validate_packet(serde_json::json!({"op":"end","job":123})),
                Ok(Operation::End(123))
            );
        }

        #[test]
        fn rejects_incomplete_and_mislabelled_helper_output() {
            let bytes = br#"{"units":[]}"#.to_vec();
            assert!(response(Operation::List, bytes.clone()).is_ok());
            assert!(response(Operation::Inspect, bytes).is_err());
            assert!(response(Operation::Render(5, None), b"RIFF".to_vec()).is_err());
            assert_eq!(
                response(
                    Operation::Render(5, None),
                    br#"{"error":"missing"}"#.to_vec()
                ),
                Err("missing".into())
            );
        }

        #[tokio::test]
        async fn cancellation_targets_one_registered_job_and_releases_it() {
            let first = Job::start(420).unwrap();
            let other = Job::start(421).unwrap();
            assert!(Job::start(420).is_err());
            assert!(invoke(b"{\"op\":\"cancel\",\"job\":0}\0").await.is_err());
            assert!(invoke(b"{\"op\":\"cancel\",\"job\":420}\0").await.is_ok());
            assert!(
                tokio::time::timeout(Duration::from_secs(1), first.1.notified())
                    .await
                    .is_ok()
            );
            assert!(
                tokio::time::timeout(Duration::from_millis(1), other.1.notified())
                    .await
                    .is_err()
            );
            drop(first);
            assert!(Job::start(420).is_ok());
        }
    }
}

#[tauri::command]
pub async fn daw_audio_unit(request: Request<'_>) -> Result<Response, String> {
    #[cfg(target_os = "macos")]
    {
        let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
            return Err("Expected binary Audio Unit input.".into());
        };
        host::invoke(bytes).await.map(Response::new)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = request;
        Err("Audio Units are available in Orion Studio on macOS.".into())
    }
}
