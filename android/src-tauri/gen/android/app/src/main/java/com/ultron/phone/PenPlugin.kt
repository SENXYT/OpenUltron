package com.ultron.phone

import android.app.Activity
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Plugin

/** The pen circle (frontend/src/lib/extras/circle.ts). */
@TauriPlugin
class PenPlugin(private val activity: Activity) : Plugin(activity)
