use tauri::ipc::Channel;

#[cfg(target_os = "macos")]
mod mac {
    use super::*;
    use parking_lot::Mutex;
    type Timing = (u32, Channel<(u32, f64, f64)>);
    static TIMING: Mutex<Option<Timing>> = Mutex::new(None);
    type Input = (u32, Channel<[u32; 2]>);
    static OWNER: Mutex<Option<Input>> = Mutex::new(None);

    extern "C" {
        fn orion_midi_open(session: u32, send: extern "C" fn(u32, u32, u32)) -> i32;
        fn orion_midi_close(session: u32);
        fn orion_midi_clock_watch(
            session: u32,
            endpoint: u32,
            unique: i32,
            callback: extern "C" fn(u32, u32, f64, f64),
        ) -> i32;
    }

    extern "C" fn sync_tick(session: u32, word: u32, at: f64, now: f64) {
        let output = TIMING
            .lock()
            .as_ref()
            .filter(|(s, _)| *s == session)
            .map(|(_, x)| x.clone());
        if let Some(output) = output {
            if output.send((word, at, now)).is_err() {
                let _ = watch(session, 0, 0, None);
            }
        }
    }

    pub fn watch(
        session: u32,
        endpoint: u32,
        unique: i32,
        receiver: Option<Channel<(u32, f64, f64)>>,
    ) -> Result<(), String> {
        if session == 0 || (endpoint != 0 && receiver.is_none()) {
            return Err("Invalid MIDI clock session.".into());
        }
        let code = unsafe { orion_midi_clock_watch(session, endpoint, unique, sync_tick) };
        if code < 0 {
            return Err(if code == -2 {
                "Another MIDI clock is active."
            } else {
                "MIDI input unavailable. Refresh the device list."
            }
            .into());
        }
        let mut guard = TIMING.lock();
        if endpoint == 0 {
            if guard.as_ref().is_some_and(|(s, _)| *s == session) {
                guard.take();
            }
        } else if let Some(ch) = receiver {
            *guard = Some((session, ch));
        }
        Ok(())
    }

    extern "C" fn deliver(session: u32, source: u32, word: u32) {
        let channel = OWNER
            .lock()
            .as_ref()
            .filter(|(id, _)| *id == session)
            .map(|(_, ch)| ch.clone());
        if let Some(channel) = channel {
            if channel.send([source, word]).is_err() {
                close(session);
            }
        }
    }

    pub fn open(session: u32, receiver: Channel<[u32; 2]>) -> Result<u32, String> {
        if session == 0 {
            return Err("Invalid MIDI session.".into());
        }
        *OWNER.lock() = Some((session, receiver));
        // The Objective-C helper retains only this static function pointer and
        // a numeric generation. No Rust references cross the callback boundary.
        let count = unsafe { orion_midi_open(session, deliver) };
        if count < 0 {
            close(session);
            return Err("Could not create the CoreMIDI input port.".into());
        }
        Ok(count as u32)
    }
    pub fn close(session: u32) {
        let mut guard = OWNER.lock();
        if guard.as_ref().is_some_and(|(s, _)| *s == session) {
            guard.take();
            drop(guard);
            // Closing a stale webview must not disconnect a newer session.
            unsafe { orion_midi_close(session) };
        }
    }
}

#[tauri::command]
pub fn daw_midi_start(session: u32, receiver: Channel<[u32; 2]>) -> Result<u32, String> {
    #[cfg(target_os = "macos")]
    {
        mac::open(session, receiver)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (session, receiver);
        Err("Native CoreMIDI is available on macOS only.".into())
    }
}

#[tauri::command]
pub fn daw_midi_stop(session: u32) {
    #[cfg(target_os = "macos")]
    mac::close(session);
    #[cfg(not(target_os = "macos"))]
    let _ = session;
}

#[tauri::command]
pub fn daw_midi_clock_watch(
    session: u32,
    endpoint: u32,
    unique: i32,
    webview: tauri::Webview,
    receiver: Option<tauri::ipc::JavaScriptChannelId>,
) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        // A stop request sends null. Deserialize the optional ID first, then bind
        // an active listener to the webview that requested it.
        let receiver = receiver.map(|id| id.channel_on(webview));
        mac::watch(session, endpoint, unique, receiver)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (session, endpoint, unique, webview, receiver);
        Err("Native CoreMIDI is available on macOS only.".into())
    }
}
