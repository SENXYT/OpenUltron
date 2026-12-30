package com.ultron.phone

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Encrypts what must stay secret with a key of the Android Keystore: it never leaves this device. Both throw when that key is gone. */
object Vault {
    private const val ALIAS = "com.ultron.phone.vault"
    class Sealed(val iv: String, val data: String) // Base64

    @Synchronized
    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        gen.init(
            KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        )
        return gen.generateKey()
    }

    fun seal(text: String): Sealed {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
        val data = cipher.doFinal(text.toByteArray(Charsets.UTF_8))
        return Sealed(Base64.encodeToString(cipher.iv, Base64.NO_WRAP), Base64.encodeToString(data, Base64.NO_WRAP))
    }

    fun open(s: Sealed): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, Base64.decode(s.iv, Base64.NO_WRAP))) }
        return String(cipher.doFinal(Base64.decode(s.data, Base64.NO_WRAP)), Charsets.UTF_8)
    }
}
