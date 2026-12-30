package com.ultron.phone

import android.app.Activity
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Plugin

/** The calendar on the tablet (frontend/src/lib/extras/calendar.ts). */
@TauriPlugin
class CalendarPlugin(private val activity: Activity) : Plugin(activity)
