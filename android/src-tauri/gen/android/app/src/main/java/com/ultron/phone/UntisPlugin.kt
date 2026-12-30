package com.ultron.phone

import android.app.Activity
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.util.concurrent.Executors

@InvokeArg
class UntisArgs {
    var text: String = ""
    var server: String = ""
    var school: String = ""
    var name: String = "" // the school's, as you picked it
    var user: String = ""
    var password: String = ""
    var code: String = ""
    var minutes: Int = 0
}

/** WebUntis for frontend/src/lib/school/untis.ts. The work is in Untis.kt. What goes wrong is rejected with a sentence for you. */
@TauriPlugin
class UntisPlugin(activity: Activity) : Plugin(activity) {
    private val app = activity.applicationContext
    private val work = Executors.newCachedThreadPool()
    init { work.execute { try { Untis.arm(app) } catch (e: Exception) { Untis.say(e) } } } // after a forced stop Android has forgotten it

    private fun run(invoke: Invoke, job: (UntisArgs) -> JSObject) {
        val a = invoke.parseArgs(UntisArgs::class.java)
        work.execute { try { invoke.resolve(job(a)) } catch (e: Exception) { invoke.reject(Untis.say(e)) } }
    }

    @Command fun state(invoke: Invoke) = run(invoke) { Untis.state(app) }
    @Command fun search(invoke: Invoke) = run(invoke) { JSObject().put("schools", Untis.search(it.text.trim().take(100))) }
    @Command fun login(invoke: Invoke) = run(invoke) { Untis.signIn(app, it.server, it.school, it.name, it.user, it.password); Untis.state(app) }
    @Command fun loginQr(invoke: Invoke) = run(invoke) { Untis.signIn(app, it.code); Untis.state(app) }
    @Command fun logout(invoke: Invoke) = run(invoke) { Untis.signOut(app); Untis.state(app) }
    @Command fun sync(invoke: Invoke) = run(invoke) { Untis.sync(app); Untis.state(app) }
    @Command fun interval(invoke: Invoke) = run(invoke) { Untis.every(app, it.minutes); Untis.state(app) }
    /** What was fetched last, as JSON text; '' when nothing was. */
    @Command fun data(invoke: Invoke) = run(invoke) { JSObject().put("json", Untis.data(app)) }
}
