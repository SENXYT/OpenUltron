package com.ultron.phone

/** Rules for writing where you ask (PilotService.type and notes): plain functions with no Android in them, for WriteRulesTest. */
object WriteRules {
    const val NOTES = "com.samsung.android.app.notes"
    const val NONE = -1
    const val SECRET = -2

    /** A box you can write in. */
    class Field(val label: String, val code: String, val focused: Boolean = false, val secret: Boolean = false)

    /**
     * Which box you mean: the one you are in, else the only sensible one. NONE: better ask you to tap it. SECRET: you are in a password box.
     * here: you said "hier", so a search box you are in is meant too. asked: Ultron already asked you to tap, so only that counts.
     */
    fun choose(fields: List<Field>, here: Boolean, asked: Boolean): Int {
        val at = fields.indexOfFirst { it.focused }
        if (at >= 0) {
            if (fields[at].secret) return SECRET
            // An app may put you into its search box or "An:" by itself.
            if (!aside(fields[at]) || (here && !asked)) return at
        }
        if (asked || fields.any { it.secret }) return NONE // a sign-in page: no guessing
        return fields.indices.filterNot { aside(fields[it]) }.singleOrNull() ?: NONE
    }

    private val ADDRESSEE = Regex("""^(?:an|to|cc|bcc|cc/bcc|von|from|empfaenger|recipients?|betreff|subject):?$""")
    private val ADDRESSEE_CODE = Regex("""^(?:to|cc|bcc|subject|recipients?)(?: (?:field|view|text|edit ?text|input))?$""")

    /** Search, web address, who a mail goes to, its subject: never where a text belongs unless you say so. */
    private fun aside(f: Field) = PilotRules.enterIsSafe(f.label, f.code) || PilotRules.addressBar(f.code) ||
        ADDRESSEE.matches(PilotRules.fold(f.label)) || ADDRESSEE_CODE.matches(PilotRules.words(f.code).lowercase().trim())

    /** EditorInfo's password kinds: a password you made visible no longer calls itself one. */
    fun passwordType(inputType: Int): Boolean = when (inputType and 0xf) {
        1 -> (inputType and 0xff0) in setOf(0x80, 0x90, 0xe0)
        2 -> (inputType and 0xff0) == 0x10
        else -> false
    }

    /** add: what goes in at the caret, with a gap where words would touch. all: the whole box then. at: the caret after it. */
    class Joined(val add: String, val all: String, val at: Int)

    fun join(old: String, caret: Int, text: String): Joined {
        val c = if (caret in 0..old.length) caret else old.length
        val gap = if ('\n' in text) "\n" else " "
        val before = if (c > 0 && !old[c - 1].isWhitespace()) gap else ""
        val after = if (c < old.length && old[c].isLetterOrDigit()) gap else ""
        val add = before + text + after
        return Joined(add, old.substring(0, c) + add + old.substring(c), c + before.length + text.length)
    }

    class Place(val left: Int, val top: Int, val right: Int, val bottom: Int)

    /**
     * Is this the chat with [to]? Its name stands in the title: at the top of the window and above the box. On a tablet the list of all
     * chats is beside it, so a name far to the side is another chat.
     */
    fun inChat(to: String, seen: List<Pair<String, Place>>, box: Place, window: Place): Boolean {
        val name = Regex("(?<![\\p{L}\\p{N}])${Regex.escape(PilotRules.fold(to))}(?![\\p{L}\\p{N}])")
        val slack = (window.right - window.left) / 8
        return seen.any { (text, p) ->
            text.length < 80 && p.bottom <= window.top + (window.bottom - window.top) * 0.16 && p.bottom <= box.top &&
                (p.left + p.right) / 2 in box.left - slack..box.right + slack && p.left >= box.left - slack && name.containsMatchIn(PilotRules.fold(text))
        }
    }

    enum class Now { THERE, SAME, OTHER }

    /** Did it go in? now: what the box says afterwards. */
    fun look(old: String, now: String, want: Joined): Now = when {
        now == old -> Now.SAME
        plain(now) == plain(want.all) -> Now.THERE
        else -> Now.OTHER
    }

    // Apps turn "- " into their own bullets and line ends into spaces.
    private val BULLET = Regex("""(?m)^\s*[-•*‣◦–]\s*""")
    private val GAPS = Regex("""[\s\p{Z}\u200B-\u200D]+""")
    private fun plain(s: String) = s.replace(BULLET, "").replace(GAPS, " ").trim()

    /**
     * Is the note there? shown: the texts on the screen, true for one in a box. asks: Notes still wants to know where to put it,
     * or shows your notes, so a text beside that may be an old note or a preview.
     */
    fun arrived(shown: List<Pair<String, Boolean>>, want: String, asks: Boolean): Boolean {
        val whole = plain(want)
        val texts = shown.map { (t, box) -> plain(t) to box }
        // A short one ("Milch") is easily part of an old note.
        if (texts.any { (t, box) -> box && if (whole.length < 25) t == whole else whole in t }) return true
        if (asks || (whole.length < 25 && texts.any { (t, box) -> box && t.isNotEmpty() })) return false
        return texts.any { (t, _) -> whole in t } || want.lines().map(::plain).filter { it.isNotEmpty() }.all { l -> texts.any { (t, _) -> l in t } }
    }

    private val NEW = Regex("""^(?:neue notiz(?: (?:erstellen|hinzufuegen|anlegen|schreiben))?|(?:eine )?notiz (?:erstellen|hinzufuegen|anlegen|schreiben)|new note|(?:create|add|write)(?: a)?(?: new)? note)$""")
    private val NEW_CODE = Regex("""^(?:fab|floating action button|(?:add|new|create|write)(?: new)?(?: (?:note|memo))(?: (?:button|btn|fab))?)$""")

    /** The button of Samsung Notes that starts a new note. */
    fun newNote(label: String, code: String): Boolean = NEW.matches(PilotRules.fold(label)) || NEW_CODE.matches(PilotRules.words(code).lowercase().trim())

    private val KEYS = Regex("""\b(?:bildschirm)?(?:tastatur|tastaturmodus|tastatureingabe|keyboard|textmodus|texteingabe|text ?mode|text ?input)\b|^text$|^(?:zu|auf) text (?:wechseln|umschalten)$""")
    private val NO_KEYS = Regex("""ausblenden|schliessen|hide|close|einstellung|settings?\b|kurzbefehl|tastenkombi|shortcut|konvert|umwandel|convert|format|groesse|size""")

    /** The button of Samsung Notes that changes from the pen to the keyboard. */
    fun toKeys(label: String, code: String): Boolean {
        val said = PilotRules.fold(label)
        val id = PilotRules.words(code).lowercase().trim()
        return !NO_KEYS.containsMatchIn("$said $id") && (KEYS.containsMatchIn(said) || (said.isEmpty() || said.length < 25) && Regex("""\b(?:keyboard|text mode|mode text|keypad)\b""").containsMatchIn(id))
    }

    /** Does the text before the cursor now end with what was typed? */
    fun typed(before: String, add: String): Boolean = plain(add).let { it.isNotEmpty() && plain(before).endsWith(it) }

    fun cancels(label: String): Boolean = PilotRules.fold(label) in setOf("abbrechen", "cancel")

    /** The box for a note's title: the text belongs below it. */
    fun title(label: String, code: String): Boolean = Regex("""\b(?:titel|title)\b""").containsMatchIn("${PilotRules.fold(label)} ${PilotRules.words(code).lowercase()}")

    private val MAKER = Regex("""^(?:google|samsung|microsoft) """)
    private val ALIAS = mapOf("keep" to listOf("Google Notizen", "Keep Notizen", "Google Keep"), "sms" to listOf("Nachrichten", "Messages"))

    /** The app you named. "Google Docs" is only called "Docs" on the tablet, and "Word" may be "Microsoft Word". */
    fun app(name: String, apps: List<String>): String? {
        val said = PilotRules.fold(name)
        val bare = said.replace(MAKER, "")
        return (listOf(said, bare) + ALIAS[bare].orEmpty() + listOf("google $bare", "microsoft $bare", "samsung $bare")).firstNotNullOfOrNull { PilotRules.appNamed(it, apps) }
    }
}
