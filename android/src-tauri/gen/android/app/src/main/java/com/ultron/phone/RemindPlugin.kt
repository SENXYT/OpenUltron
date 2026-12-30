package com.ultron.phone

import android.app.Activity
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Plugin

/** Reminders for an app, a place or a time (frontend/src/lib/extras/remind.ts). */
@TauriPlugin
class RemindPlugin(private val activity: Activity) : Plugin(activity)
