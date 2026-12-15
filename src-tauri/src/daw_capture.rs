use serde::Serialize;
use tauri::ipc::Response;

#[derive(Serialize)]
pub struct Device {
    id: u32,
    channels: u32,
    rate: u32,
    active: bool,
    name: String,
}

#[derive(Default, Serialize)]
#[repr(C)]
pub struct Meter {
    frames: u32,
    rate: u32,
    capacity: u32,
    peak: u32,
    error: u32,
    trim: i32,
    hz: u32,
    aim: u32,
    monitoring: u32,
    levels: [u32; 16],
}

#[derive(serde::Deserialize, Clone, Copy)]
pub struct MonitorSettings {
    level: u32,
    print: bool,
    mask: u32,
    speed: u32,
    strength: u32,
    reference: u32,
    minimum: u32,
    side: u32,
}

#[cfg(any(target_os = "macos", test))]
#[repr(C)]
struct Monitor {
    level: u32,
    print: u32,
    mask: u32,
    speed: u32,
    strength: u32,
    reference: u32,
    minimum: u32,
    side: u32,
}

#[cfg(any(target_os = "macos", test))]
impl Monitor {
    fn checked(settings: Option<MonitorSettings>) -> Result<Self, String> {
        let s = settings.unwrap_or(MonitorSettings {
            level: 0,
            print: false,
            mask: 0,
            speed: 38,
            strength: 100,
            reference: 440,
            minimum: 85,
            side: 0,
        });
        if s.level > 50
            || s.mask > 4095
            || (s.print && s.mask == 0)
            || s.speed > 300
            || s.strength > 100
            || !(400..=480).contains(&s.reference)
            || !(55..=300).contains(&s.minimum)
            || s.side > 2
        {
            return Err("Check your headphone and pitch correction settings.".into());
        }
        Ok(Self {
            level: s.level,
            print: u32::from(s.print),
            mask: s.mask,
            speed: s.speed,
            strength: s.strength,
            reference: s.reference,
            minimum: s.minimum,
            side: s.side,
        })
    }
}

#[cfg(any(target_os = "macos", test))]
fn input_map(
    first: u32,
    channels: u16,
    inputs: Option<&[u32]>,
    monitor: &Monitor,
) -> Result<Vec<u32>, String> {
    if !matches!(channels, 1 | 2) || first >= 512 {
        return Err("Choose a mono input or a stereo pair.".into());
    }
    let Some(map) = inputs else {
        return Ok((first..first + u32::from(channels)).collect());
    };
    // A multitrack take is a single interleaved PCM stream. Reject bad
    // routes and any attempt to open a monitor before asking for access.
    if map.len() <= channels as usize
        || map.len() > 16
        || map[0] != first
        || (channels == 2 && map[1] != first + 1)
        || map
            .iter()
            .enumerate()
            .any(|(i, &pin)| pin >= 512 || map[..i].contains(&pin))
        || monitor.level != 0
        || monitor.mask != 0
    {
        return Err("Choose distinct inputs for dry multitrack recording.".into());
    }
    Ok(map.to_vec())
}

#[cfg(any(target_os = "macos", test))]
fn wave(source: &[u8], channels: u16, bits: u16, meter: &Meter) -> Result<Vec<u8>, String> {
    if !(1..=16).contains(&channels)
        || !matches!(bits, 16 | 24)
        || !(8000..=192000).contains(&meter.rate)
    {
        return Err("Unsupported input format.".into());
    }
    let stride = channels * bits / 8;
    let size = meter.frames as usize * stride as usize;
    if meter.frames == 0 || source.len() != size {
        return Err("No input audio was captured. Check your input settings.".into());
    }
    let skip = meter.trim.max(0) as usize * stride as usize;
    let pad = meter.trim.saturating_neg().max(0) as usize * stride as usize;
    if skip >= size || pad > meter.rate as usize * 2 * stride as usize {
        return Err("The take ended before the recording position.".into());
    }
    let bytes =
        ((size - skip + pad).min(96 * 1024 * 1024 - 46) / stride as usize) * stride as usize;
    let output_len = 44 + bytes + bytes % 2;
    let mut out = Vec::with_capacity(output_len);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&(output_len as u32 - 8).to_le_bytes());
    out.extend_from_slice(b"WAVEfmt \x10\0\0\0\x01\0");
    out.extend_from_slice(&channels.to_le_bytes());
    out.extend_from_slice(&meter.rate.to_le_bytes());
    out.extend_from_slice(&(meter.rate * u32::from(stride)).to_le_bytes());
    out.extend_from_slice(&stride.to_le_bytes());
    out.extend_from_slice(&bits.to_le_bytes());
    out.extend_from_slice(b"data");
    out.extend_from_slice(&(bytes as u32).to_le_bytes());
    out.resize(44 + pad, 0);
    out.extend_from_slice(&source[skip..skip + bytes - pad]);
    out.resize(output_len, 0);
    Ok(out)
}

#[cfg(target_os = "macos")]
mod mac {
    use super::*;
    use parking_lot::Mutex;
    use std::{
        ffi::c_void,
        ptr::NonNull,
        time::{Duration, Instant},
    };

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct Input {
        id: u32,
        channels: u32,
        rate: u32,
        active: u32,
        name: [u8; 256],
    }
    extern "C" {
        fn orion_inputs(out: *mut Input, maximum: u32) -> u32;
        fn orion_input_authorize() -> i32;
        fn orion_capture_start(
            device: u32,
            inputs: *const u32,
            channels: u32,
            bits: u32,
            monitor: *const Monitor,
        ) -> *mut c_void;
        fn orion_capture_mute(unit: *mut c_void);
        fn orion_capture_stop(unit: *mut c_void);
        fn orion_capture_free(unit: *mut c_void);
        fn orion_capture_poll(unit: *mut c_void, meter: *mut Meter);
        fn orion_capture_mark(unit: *mut c_void, ms: i32);
        fn orion_capture_data(unit: *mut c_void) -> *const u8;
    }
    pub fn devices() -> Vec<Device> {
        let mut items = vec![
            Input {
                id: 0,
                channels: 0,
                rate: 0,
                active: 0,
                name: [0; 256]
            };
            256
        ];
        let count = unsafe { orion_inputs(items.as_mut_ptr(), items.len() as u32) };
        items
            .into_iter()
            .take(count as usize)
            .map(|v| {
                let end = v.name.iter().position(|x| *x == 0).unwrap_or(v.name.len());
                Device {
                    id: v.id,
                    channels: v.channels,
                    rate: v.rate,
                    active: v.active != 0,
                    name: if end == 0 {
                        format!("Input {}", v.id)
                    } else {
                        String::from_utf8_lossy(&v.name[..end]).into_owned()
                    },
                }
            })
            .collect()
    }

    struct Capture {
        handle: NonNull<c_void>,
        session: u32,
        channels: u16,
        bits: u16,
        owner: Instant,
        last: Instant,
        progress: Instant,
        frames: u32,
    }
    // All control operations are serialized by CAPTURE. The HAL callback only
    // owns a preallocated PCM writer and exchanges counters using atomics.
    unsafe impl Send for Capture {}
    impl Drop for Capture {
        fn drop(&mut self) {
            unsafe { orion_capture_free(self.handle.as_ptr()) }
        }
    }
    static CAPTURE: Mutex<Option<Capture>> = Mutex::new(None);

    impl Capture {
        fn poll(&mut self) -> Meter {
            let mut m = Meter::default();
            unsafe { orion_capture_poll(self.handle.as_ptr(), &mut m) };
            let now = Instant::now();
            self.last = now;
            if self.frames != m.frames {
                self.frames = m.frames;
                self.progress = now;
            } else if self.progress.elapsed() > Duration::from_secs(3) {
                m.error = 1;
            }
            m
        }
    }

    pub fn open(
        session: u32,
        device: u32,
        first: u32,
        channels: u16,
        bits: u16,
        settings: Option<MonitorSettings>,
        inputs: Option<Vec<u32>>,
    ) -> Result<Meter, String> {
        let monitor = Monitor::checked(settings)?;
        let map = input_map(first, channels, inputs.as_deref(), &monitor)?;
        let channels = map.len() as u16;
        if !matches!(bits, 16 | 24)
            || session == 0
            || !devices()
                .iter()
                .any(|x| x.id == device && map.iter().all(|pin| *pin < x.channels))
        {
            return Err("Choose an available audio input.".into());
        }
        match unsafe { orion_input_authorize() } {
            0 => {}
            -2 => {
                return Err(
                    "Open the bundled Orion Studio app to request microphone access.".into(),
                )
            }
            -3 => return Err("The microphone request expired. Try starting a new take.".into()),
            _ => {
                return Err(
                    "Allow Orion Studio in System Settings → Privacy & Security → Microphone."
                        .into(),
                )
            }
        }
        let mut slot = CAPTURE.lock();
        if slot.is_some() {
            return Err("A recording is already in progress.".into());
        }
        let handle = NonNull::new(unsafe {
            orion_capture_start(device, map.as_ptr(), channels.into(), bits.into(), &monitor)
        })
        .ok_or(if monitor.level > 0 {
            "Could not start the input and monitor. Check the stereo output or turn headphones off in the recording panel."
        } else {
            "Could not start this audio input. Check its sample rate and channel selection."
        })?;
        let owner = Instant::now();
        let recording = slot.insert(Capture {
            handle,
            session,
            channels,
            bits,
            owner,
            last: owner,
            progress: owner,
            frames: 0,
        });
        let initial = recording.poll();
        // Stop the device even after a crashed WebView or a lost IPC response.
        std::thread::spawn(move || loop {
            std::thread::sleep(Duration::from_secs(1));
            let mut guard = CAPTURE.lock();
            let Some(take) = guard.as_ref() else { break };
            if take.session != session || take.owner != owner {
                break;
            }
            if take.last.elapsed() > Duration::from_secs(10) {
                guard.take();
                break;
            }
        });
        Ok(initial)
    }

    pub fn meter(session: u32, mark: Option<i32>, mute: bool) -> Result<Meter, String> {
        let mut slot = CAPTURE.lock();
        let recording = slot
            .as_mut()
            .filter(|v| v.session == session)
            .ok_or("Input recording has stopped.")?;
        if mute {
            unsafe { orion_capture_mute(recording.handle.as_ptr()) }
        }
        if let Some(ms) = mark {
            // A two-bar count-in can exceed 15 s at slow tempos. Bound the
            // delay above the longest 64-beat count-in at 10 BPM.
            unsafe { orion_capture_mark(recording.handle.as_ptr(), ms.clamp(-2000, 1_800_000)) }
        }
        Ok(recording.poll())
    }

    pub fn finish(session: u32, discard: bool) -> Result<Vec<u8>, String> {
        let mut slot = CAPTURE.lock();
        if slot.as_ref().map(|v| v.session) != Some(session) {
            return Err("Input recording has stopped.".into());
        }
        let mut take = slot.take().unwrap();
        let ptr = take.handle.as_ptr();
        unsafe { orion_capture_stop(ptr) };
        drop(slot);
        if discard {
            return Ok(Vec::new());
        }
        let m = take.poll();
        if m.frames > m.capacity {
            return Err("Invalid input length.".into());
        }
        let length = m.frames as usize * take.channels as usize * (take.bits / 8) as usize;
        if length > 96 * 1024 * 1024 {
            return Err("Recording is too large.".into());
        }
        // Stopping the unit above synchronously drains callbacks. The bytes are
        // valid until this take is dropped after the WAV payload is copied.
        let source = unsafe { std::slice::from_raw_parts(orion_capture_data(ptr), length) };
        wave(source, take.channels, take.bits, &m)
    }
}

#[tauri::command]
pub async fn daw_input_devices() -> Result<Vec<Device>, String> {
    #[cfg(target_os = "macos")]
    {
        tauri::async_runtime::spawn_blocking(mac::devices)
            .await
            .map_err(|e| e.to_string())
    }
    #[cfg(not(target_os = "macos"))]
    {
        Ok(Vec::new())
    }
}

#[tauri::command]
pub async fn daw_capture_start(
    session: u32,
    device: u32,
    first: u32,
    channels: u16,
    bits: u16,
    monitor: Option<MonitorSettings>,
    inputs: Option<Vec<u32>>,
) -> Result<Meter, String> {
    #[cfg(target_os = "macos")]
    {
        tauri::async_runtime::spawn_blocking(move || {
            mac::open(session, device, first, channels, bits, monitor, inputs)
        })
        .await
        .map_err(|e| e.to_string())?
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (session, device, first, channels, bits, monitor, inputs);
        Err("Use the browser audio input on this platform.".into())
    }
}

#[tauri::command]
pub fn daw_capture_poll(
    session: u32,
    mark: Option<i32>,
    mute: Option<bool>,
) -> Result<Meter, String> {
    #[cfg(target_os = "macos")]
    {
        mac::meter(session, mark, mute.unwrap_or(false))
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (session, mark, mute);
        Err("No audio capture.".into())
    }
}

#[tauri::command]
pub async fn daw_capture_finish(session: u32, discard: bool) -> Result<Response, String> {
    #[cfg(target_os = "macos")]
    {
        tauri::async_runtime::spawn_blocking(move || {
            mac::finish(session, discard).map(Response::new)
        })
        .await
        .map_err(|e| e.to_string())?
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (session, discard);
        Err("No audio capture.".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn monitor_requires_explicit_level_and_valid_pitch_settings() {
        let dry = Monitor::checked(None).unwrap();
        assert_eq!((dry.level, dry.print, dry.mask), (0, 0, 0));
        let mut s = MonitorSettings {
            level: 8,
            print: true,
            mask: 4095,
            speed: 12,
            strength: 100,
            reference: 440,
            minimum: 85,
            side: 1,
        };
        assert_eq!(Monitor::checked(Some(s)).unwrap().level, 8);
        s.level = 51;
        assert!(Monitor::checked(Some(s)).is_err());
        s.level = 0;
        s.mask = 0;
        assert!(Monitor::checked(Some(s)).is_err());
        s.print = false;
        s.minimum = 0;
        assert!(Monitor::checked(Some(s)).is_err());
    }
    fn sample(trim: i32) -> Meter {
        Meter {
            trim,
            frames: 4,
            rate: 48000,
            capacity: 256,
            ..Default::default()
        }
    }
    #[test]
    fn discrete_input_maps_keep_order_and_cannot_enable_output() {
        let mut off = Monitor::checked(None).unwrap();
        assert_eq!(input_map(2, 2, None, &off).unwrap(), vec![2, 3]);
        let pins = [4, 5, 2, 0, 1];
        assert_eq!(input_map(4, 2, Some(&pins), &off).unwrap(), pins);
        for invalid in [
            &[4, 5, 5][..],
            &[4, 5, 512],
            &[],
            &[4, 5],
            &[4, 2, 5],
            &[0; 17],
        ] {
            assert!(input_map(4, 2, Some(invalid), &off).is_err());
        }
        off.level = 1;
        assert!(input_map(4, 2, Some(&pins), &off).is_err());
        let audio: Vec<_> = (0..60).collect();
        let wav = wave(&audio, 5, 24, &sample(1)).unwrap();
        assert_eq!(&wav[22..24], &5u16.to_le_bytes());
        assert_eq!(&wav[32..34], &15u16.to_le_bytes());
        assert_eq!(&wav[44..89], &audio[15..]);
    }
    #[test]
    fn trims_in_frames_and_pads_odd_pcm_chunks() {
        let audio: Vec<_> = (0..12).collect();
        let wav = wave(&audio, 1, 24, &sample(1)).unwrap();
        assert_eq!(&wav[0..4], b"RIFF");
        assert_eq!(&wav[4..8], &46u32.to_le_bytes());
        assert_eq!(&wav[40..44], &9u32.to_le_bytes());
        assert_eq!(&wav[44..53], &audio[3..]);
        assert_eq!(wav[53], 0);
        let wav = wave(&[7; 16], 2, 16, &sample(-2)).unwrap();
        assert_eq!(&wav[44..52], &[0; 8]);
        assert_eq!(&wav[52..], &[7; 16]);
        assert_eq!(&wav[28..32], &192000u32.to_le_bytes());
    }
    #[test]
    fn checks_recording_format_and_size() {
        assert!(wave(&[0; 12], 1, 24, &sample(4)).is_err());
        assert!(wave(&[0; 12], 3, 24, &sample(0)).is_err());
        assert!(wave(&[0; 12], 1, 32, &sample(0)).is_err());
        assert!(wave(&[0; 8], 1, 24, &sample(0)).is_err());
    }
    #[cfg(target_os = "macos")]
    #[test]
    fn invalid_starts_do_not_activate_the_input() {
        assert!(mac::open(0, 0, 0, 2, 24, None, None).is_err());
        assert!(mac::open(5, 0, 513, 2, 24, None, None).is_err());
        assert!(mac::meter(5, None, false).is_err());
        assert!(mac::finish(5, false).is_err());
    }
}
