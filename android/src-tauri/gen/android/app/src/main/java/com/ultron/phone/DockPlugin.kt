package com.ultron.phone

import android.app.Activity
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Plugin

/** The charger (frontend/src/lib/extras/dock.ts). */
@TauriPlugin
class DockPlugin(private val activity: Activity) : Plugin(activity)
