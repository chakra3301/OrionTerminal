//! MIDI output for explicitly armed destinations. The client sees endpoint
//! identities, never a native pointer. A stale window cannot use a grant
//! after close, and panic advances the generation of pending messages.

#[derive(serde::Serialize)]
pub struct Destination {
    endpoint: u32,
    unique: i32,
    name: String,
}

#[cfg(target_os = "macos")]
mod mac {
    use super::*;
    use std::ffi::{c_char, c_void, CStr};

    #[repr(C)]
    struct Message {
        when: f64,
        word: u32,
    }
    extern "C" {
        fn orion_midi_out_list(
            ctx: *mut c_void,
            found: extern "C" fn(*mut c_void, u32, i32, *const c_char),
        ) -> i32;
        fn orion_midi_clock_list(
            ctx: *mut c_void,
            found: extern "C" fn(*mut c_void, u32, i32, *const c_char),
        ) -> i32;
        fn orion_midi_clock_open(session: u32, endpoint: u32, unique: i32) -> f64;
        fn orion_midi_out_open(session: u32, endpoint: u32, unique: i32) -> f64;
        fn orion_midi_out_send(
            session: u32,
            generation: u32,
            events: *const Message,
            count: u32,
        ) -> f64;
        fn orion_midi_out_panic(session: u32, generation: u32);
        fn orion_midi_out_close(session: u32);
    }

    extern "C" fn found(ctx: *mut c_void, endpoint: u32, unique: i32, text: *const c_char) {
        // The Objective-C enumerator calls back synchronously on this thread.
        let output = unsafe { &mut *ctx.cast::<Vec<Destination>>() };
        let name = unsafe { CStr::from_ptr(text) }
            .to_string_lossy()
            .chars()
            .take(200)
            .collect();
        output.push(Destination {
            endpoint,
            unique,
            name,
        });
    }

    pub fn list(input: bool) -> Result<Vec<Destination>, String> {
        let mut ports = Vec::new();
        let ctx: *mut Vec<Destination> = &mut ports;
        let result = unsafe {
            if input {
                orion_midi_clock_list(ctx.cast(), found)
            } else {
                orion_midi_out_list(ctx.cast(), found)
            }
        };
        if result != 0 {
            return Err("Could not start CoreMIDI.".into());
        }
        Ok(ports)
    }

    pub fn open(session: u32, endpoint: u32, unique: i32, clock: bool) -> Result<f64, String> {
        let time = unsafe {
            if clock {
                orion_midi_clock_open(session, endpoint, unique)
            } else {
                orion_midi_out_open(session, endpoint, unique)
            }
        };
        if time == -2. {
            Err("This MIDI device is already connected to another port.".into())
        } else if time < 0. {
            Err("Output unavailable. Refresh the MIDI device list.".into())
        } else {
            Ok(time)
        }
    }

    pub fn send(session: u32, generation: u32, events: Vec<(f64, u32)>) -> Result<f64, String> {
        if events.len() > 1024 {
            return Err("Too many simultaneous MIDI events.".into());
        }
        let messages: Vec<_> = events
            .into_iter()
            .map(|(when, word)| Message { when, word })
            .collect();
        let time = unsafe {
            orion_midi_out_send(
                session,
                generation,
                messages.as_ptr(),
                messages.len() as u32,
            )
        };
        if time < 0. {
            return Err("MIDI output interrupted. Reconnect the selected device.".into());
        }
        Ok(time)
    }

    pub fn panic(session: u32, generation: u32) {
        unsafe { orion_midi_out_panic(session, generation) }
    }

    pub fn close(session: u32) {
        unsafe { orion_midi_out_close(session) }
    }
}

#[tauri::command]
pub fn daw_midi_out_list() -> Result<Vec<Destination>, String> {
    #[cfg(target_os = "macos")]
    {
        mac::list(false)
    }
    #[cfg(not(target_os = "macos"))]
    {
        Err("CoreMIDI output is available on macOS only.".into())
    }
}

#[tauri::command]
pub fn daw_midi_out_open(session: u32, endpoint: u32, unique: i32) -> Result<f64, String> {
    #[cfg(target_os = "macos")]
    {
        mac::open(session, endpoint, unique, false)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (session, endpoint, unique);
        Err("CoreMIDI output is available on macOS only.".into())
    }
}

#[tauri::command]
pub fn daw_midi_clock_list() -> Result<Vec<Destination>, String> {
    #[cfg(target_os = "macos")]
    {
        mac::list(true)
    }
    #[cfg(not(target_os = "macos"))]
    {
        Err("MIDI clock is available on macOS only.".into())
    }
}

#[tauri::command]
pub fn daw_midi_clock_open(session: u32, endpoint: u32, unique: i32) -> Result<f64, String> {
    #[cfg(target_os = "macos")]
    {
        mac::open(session, endpoint, unique, true)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (session, endpoint, unique);
        Err("MIDI clock is available on macOS only.".into())
    }
}

#[tauri::command]
pub fn daw_midi_out_send(
    session: u32,
    generation: u32,
    events: Vec<(f64, u32)>,
) -> Result<f64, String> {
    #[cfg(target_os = "macos")]
    {
        mac::send(session, generation, events)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (session, generation, events);
        Err("CoreMIDI output is available on macOS only.".into())
    }
}

#[tauri::command]
pub fn daw_midi_out_panic(session: u32, generation: u32) {
    #[cfg(target_os = "macos")]
    mac::panic(session, generation);
    #[cfg(not(target_os = "macos"))]
    let _ = (session, generation);
}

#[tauri::command]
pub fn daw_midi_out_close(session: u32) {
    #[cfg(target_os = "macos")]
    mac::close(session);
    #[cfg(not(target_os = "macos"))]
    let _ = session;
}
