fn main() {
    // Newer phones use 16 KB memory pages; the NDK we build with (27) still links for 4 KB.
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("android") {
        println!("cargo:rustc-link-arg=-Wl,-z,max-page-size=16384");
    }
    // The plugins live in this app (Kotlin: VoicePlugin.kt, BrainPlugin.kt, PilotPlugin.kt, CommandPlugin.kt, NoticePlugin.kt, WritePlugin.kt, LivePlugin.kt, SharePlugin.kt): declare
    // their commands so the HUD may call them (capabilities/default.json).
    let plugin = |commands: &'static [&'static str]| {
        tauri_build::InlinedPlugin::new()
            .commands(commands)
            .default_permission(tauri_build::DefaultPermissionRule::AllowAllCommands)
    };
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .plugin("ultronvoice", plugin(&["listen", "speak", "voices", "stop", "qr", "code", "earsget", "earsstatus", "earsdelete"]))
            .plugin(
                "ultronbrain",
                plugin(&[
                    "cloud",
                    "aistop",
                    "gemma",
                    "gemmawarm",
                    "gemmaget",
                    "gemmastatus",
                    "gemmadelete",
                    "open",
                    "paste",
                    "saveqr",
                    "vaultget",
                    "vaultset",
                ]),
            )
            .plugin("ultronpilot", plugin(&["state", "allow", "prompt", "fly", "halt", "learn", "replay", "lessons", "unlearn", "look"]))
            .plugin("ultroncommand", plugin(&["run", "lookup"]))
            .plugin("ultronnotice", plugin(&["list", "allow", "reply"]))
            .plugin("ultronwrite", plugin(&["notes", "type", "place", "copy", "halt"]))
            .plugin(
                "ultronlive",
                plugin(&["state", "start", "stop", "set", "awake", "woken", "ready", "busy", "allowOrb", "front"]),
            )
            .plugin("ultronshare", plugin(&["save", "share", "file", "folder", "letgo", "shots"]))
            .plugin("ultroncalendar", plugin(&["state", "allow", "events"]))
            .plugin("ultronremind", plugin(&["state", "allow", "list", "put", "remove", "next", "here", "schedule", "unschedule", "plan", "focus"]))
            .plugin("ultronpen", plugin(&["circle", "next", "halt", "show", "listen"]))
            .plugin("ultrondock", plugin(&["power", "next", "bright"]))
            .plugin("ultronuntis", plugin(&["state", "search", "login", "loginQr", "logout", "sync", "interval", "data"])),
    )
    .expect("tauri build");
}
