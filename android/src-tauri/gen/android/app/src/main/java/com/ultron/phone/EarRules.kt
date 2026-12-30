package com.ultron.phone

import android.speech.SpeechRecognizer

/** What to do when Android's speech recognition fails or falls silent, without Android: tested in EarRulesTest. */
object EarRules {
    const val READY = 4_000L // it never said that it listens
    const val NOBODY = 9_000L // it listens, you say nothing
    const val SETTLED = 2_000L // no new word for this long: you are done
    const val RESULT = 2_500L // you are done, but no result comes: take what it understood on the way
    const val NOISE = 15_000L // something is there, but no word of it

    enum class Next { ANSWER, AGAIN, FAIL }

    /**
     * [heard]: what it understood so far. [after]: ms since it began. [tries]: how often it was started for this sentence.
     * Words are never thrown away, and a recognizer that is only busy or gone gets a second chance.
     */
    fun next(error: Int, heard: String, after: Long, tries: Int): Next = when {
        heard.isNotBlank() -> Next.ANSWER
        error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT ->
            if (after < 1_200 && tries < 2) Next.AGAIN else Next.ANSWER // gave up before you could speak
        error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS || error in LANGUAGE -> Next.FAIL
        tries < 4 -> Next.AGAIN
        else -> Next.FAIL
    }

    fun pause(error: Int, tries: Int): Long = if (error == SpeechRecognizer.ERROR_SERVER_DISCONNECTED) 700L * tries else 250L * tries

    val LANGUAGE = setOf(12, 13) // ERROR_LANGUAGE_NOT_SUPPORTED, ERROR_LANGUAGE_UNAVAILABLE

    fun words(error: Int): String = when (error) {
        SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT, SpeechRecognizer.ERROR_SERVER -> "Die Spracherkennung erreicht das Internet nicht."
        in LANGUAGE -> "Das Sprachpaket fehlt noch auf dem Tablet. Ich habe Android gebeten, es zu laden. Versuch es in ein paar Minuten noch einmal, oder schalte „Nur auf dem Tablet zuhören“ aus."
        SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "Ich darf das Mikrofon nicht benutzen. Erlaube es in den Android-Einstellungen."
        else -> "Die Spracherkennung antwortet nicht. Tippe auf die Kugel und versuch es noch einmal."
    }
}
