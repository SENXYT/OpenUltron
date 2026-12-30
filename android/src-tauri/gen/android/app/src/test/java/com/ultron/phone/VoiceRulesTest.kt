package com.ultron.phone

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class VoiceRulesTest {
    private fun v(name: String, lang: String, country: String, network: Boolean = false) = VoiceInfo(name, lang, country, 400, network)
    private val phone = listOf(
        v("en-in-x-ena-local", "eng", "IND"), v("en-in-x-ene-network", "eng", "IND", true), v("en-in-x-end-local", "eng", "IND"),
        v("en-gb-x-gbb-local", "eng", "GBR"), v("en-US-language", "eng", "USA"), v("hi-in-x-hia-local", "hin", "IND"), v("hi-in-x-hid-local", "hin", "IND"),
    )

    @Test fun picksTheSexYouChose() {
        assertEquals("en-in-x-end-local", VoiceRules.pick(phone, "eng", "IND", true)?.name)
        assertEquals("en-in-x-ena-local", VoiceRules.pick(phone, "eng", "IND", false)?.name)
        assertEquals("hi-in-x-hid-local", VoiceRules.pick(phone, "hin", "IND", true)?.name)
    }

    @Test fun anotherCountryBeforeTheWrongSex() =
        assertEquals("en-gb-x-gbb-local", VoiceRules.pick(phone.filter { "en-in" !in it.name }, "eng", "IND", true)?.name)

    @Test fun onlineUntilTheOfflineOneIsDownloaded() {
        val fresh = listOf(v("en-in-x-end-local", "eng", "IND").copy(installed = false), v("en-in-x-end-network", "eng", "IND", true).copy(installed = false))
        assertEquals("en-in-x-end-network", VoiceRules.pick(fresh, "eng", "IND", true)?.name)
        assertNull(VoiceRules.pick(fresh.take(1), "eng", "IND", true))
    }

    @Test fun everySpeakerOnce() {
        val german = listOf(v("de-de-x-deb-network", "deu", "DEU", true), v("de-de-x-deb-local", "deu", "DEU"), v("de-de-x-dea-network", "deu", "DEU", true), v("de-at-x-foo-local", "deu", "AUT"),
            v("de-de-x-nfh-local", "deu", "DEU").copy(installed = false))
        assertEquals(listOf("de-de-x-deb-local", "de-de-x-dea-network", "de-at-x-foo-local"), VoiceRules.choices(german + phone, "deu", "DEU").map { it.name })
    }

    @Test fun neverAnotherLanguage() = assertNull(VoiceRules.pick(phone, "por", "BRA", true))

    @Test fun namesOfOtherMakers() {
        assertEquals(true, VoiceRules.isMale("en-IN-SMTm00"))
        assertEquals(false, VoiceRules.isMale("en-IN-SMTf00"))
        assertEquals(false, VoiceRules.isMale("English Female 1"))
        assertNull(VoiceRules.isMale("en-US-language"))
    }

    @Test fun speaksGerman() {
        val german = listOf("dea", "nfh", "deb", "deg").map { v("de-de-x-$it-local", "deu", "DEU") } + v("de-DE-language", "deu", "DEU")
        assertEquals("de-de-x-deb-local", VoiceRules.pick(german, "deu", "DEU", true)?.name)
        assertEquals("de-de-x-dea-local", VoiceRules.pick(german, "deu", "DEU", false)?.name)
        assertEquals("de-de-x-deg-local", VoiceRules.pick(german.filter { "deb" !in it.name }, "deu", "DEU", true)?.name)
        assertEquals("de-de-x-nfh-local", VoiceRules.pick(german.filter { "dea" !in it.name }, "deu", "DEU", false)?.name)
        assertEquals(true, VoiceRules.isMale("de-DE-SMTm00"))
    }
}
