//! Open Ultron for Android. The HUD (frontend/) does the work; this shell adds
//! the phone's own speech recognizer and voice (VoicePlugin.kt), since Android's
//! WebView has no Web Speech API.

use tauri::plugin::{Builder, TauriPlugin};
use tauri::Runtime;

fn voice<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("ultronvoice")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _api.register_android_plugin("com.ultron.phone", "VoicePlugin")?;
            Ok(())
        })
        .build()
}

/// The phone's own brain: Gemma on the phone, and AI services a web page can't call.
fn brain<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("ultronbrain")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _api.register_android_plugin("com.ultron.phone", "BrainPlugin")?;
            Ok(())
        })
        .build()
}

/// Pilot: does things in other apps for you, once Android's Accessibility switch is on.
fn pilot<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("ultronpilot")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _api.register_android_plugin("com.ultron.phone", "PilotPlugin")?;
            Ok(())
        })
        .build()
}

/// Instant commands that need no AI: open an app, alarms, timers, music, volume, flashlight.
fn command<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("ultroncommand")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _api.register_android_plugin("com.ultron.phone", "CommandPlugin")?;
            Ok(())
        })
        .build()
}

/// Your notifications, once you allow it: read when you ask, answered after your yes.
fn notice<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("ultronnotice")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _api.register_android_plugin("com.ultron.phone", "NoticePlugin")?;
            Ok(())
        })
        .build()
}

/// Writes your text into Samsung Notes or another app. Sending stays with you.
fn write<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("ultronwrite")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _api.register_android_plugin("com.ultron.phone", "WritePlugin")?;
            Ok(())
        })
        .build()
}

/// Ultron in the background: its name, the floating orb, the notification.
fn live<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("ultronlive")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _api.register_android_plugin("com.ultron.phone", "LivePlugin")?;
            Ok(())
        })
        .build()
}

/// Pages in your handwriting: into the gallery or the downloads, or to Samsung Notes.
fn share<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("ultronshare")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _api.register_android_plugin("com.ultron.phone", "SharePlugin")?;
            Ok(())
        })
        .build()
}

/// Android's calendar, only to read.
fn calendar<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("ultroncalendar")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _api.register_android_plugin("com.ultron.phone", "CalendarPlugin")?;
            Ok(())
        })
        .build()
}

/// Reminders when you open an app, are somewhere, or at a time.
fn remind<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("ultronremind")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _api.register_android_plugin("com.ultron.phone", "RemindPlugin")?;
            Ok(())
        })
        .build()
}

/// Something you circle with the S Pen: only that piece of the screen.
fn pen<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("ultronpen")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _api.register_android_plugin("com.ultron.phone", "PenPlugin")?;
            Ok(())
        })
        .build()
}

/// Is the tablet charging?
fn dock<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("ultrondock")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _api.register_android_plugin("com.ultron.phone", "DockPlugin")?;
            Ok(())
        })
        .build()
}

/// Your timetable, homework and exams from WebUntis.
fn untis<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("ultronuntis")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _api.register_android_plugin("com.ultron.phone", "UntisPlugin")?;
            Ok(())
        })
        .build()
}

/// What happens to the app when its window goes (you swipe it away) while LiveService keeps running.
#[cfg(target_os = "android")]
mod outlive {
    use std::ffi::c_void;
    use std::sync::atomic::{AtomicBool, Ordering};
    use tauri::{AppHandle, RunEvent, Runtime, WebviewWindowBuilder};

    static KEEP: AtomicBool = AtomicBool::new(false);

    /// LivePlugin.kt, LiveNative.keep: is the service running?
    #[no_mangle]
    pub extern "system" fn Java_com_ultron_phone_LiveNative_keep(_env: *mut c_void, _this: *mut c_void, on: u8) {
        KEEP.store(on != 0, Ordering::SeqCst);
    }

    pub fn handle<R: Runtime>(app: &AppHandle<R>, event: RunEvent) {
        match event {
            // Without its last window the app would end, and the service with it.
            RunEvent::ExitRequested { code: None, api, .. } if KEEP.load(Ordering::SeqCst) => api.prevent_exit(),
            // You opened it again: a new window in the old process. The plugins still hold the old one, so they start over first.
            RunEvent::ActivityRequested { activity_id, .. } => {
                let again = app
                    .plugin(super::voice())
                    .and_then(|_| app.plugin(super::brain()))
                    .and_then(|_| app.plugin(super::pilot()))
                    .and_then(|_| app.plugin(super::command()))
                    .and_then(|_| app.plugin(super::notice()))
                    .and_then(|_| app.plugin(super::write()))
                    .and_then(|_| app.plugin(super::live()))
                    .and_then(|_| app.plugin(super::share()))
                    .and_then(|_| app.plugin(super::calendar()))
                    .and_then(|_| app.plugin(super::remind()))
                    .and_then(|_| app.plugin(super::pen()))
                    .and_then(|_| app.plugin(super::dock()))
                    .and_then(|_| app.plugin(super::untis()))
                    .and_then(|_| WebviewWindowBuilder::from_config(app, &app.config().app.windows[0]))
                    .and_then(|window| window.activity_id(activity_id).build());
                if let Err(e) = again {
                    eprintln!("Ultron could not open its window again: {e}");
                    std::process::exit(1); // the next tap on the icon starts afresh, instead of a black screen for good
                }
            }
            _ => {}
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(voice())
        .plugin(brain())
        .plugin(pilot())
        .plugin(command())
        .plugin(notice())
        .plugin(write())
        .plugin(live())
        .plugin(share())
        .plugin(calendar())
        .plugin(remind())
        .plugin(pen())
        .plugin(dock())
        .plugin(untis())
        .build(tauri::generate_context!())
        .expect("error while running Ultron")
        .run(|_app, _event| {
            #[cfg(target_os = "android")]
            outlive::handle(_app, _event);
        });
}
