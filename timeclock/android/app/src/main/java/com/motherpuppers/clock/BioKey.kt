package com.motherpuppers.clock

import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.appcompat.app.AppCompatActivity
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_STRONG
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.Signature
import java.security.spec.ECGenParameterSpec

/**
 * Face or fingerprint check for the clock. The private key never leaves the phone's secure hardware and only
 * signs after a check; the site keeps the public key. The page asks and sends the answer (public/keys.js).
 */
class BioKey(private val act: AppCompatActivity, private val answer: (JSONObject) -> Unit) {
    private val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    private var prompting = false

    fun status(): String = JSONObject().apply {
        val c = BiometricManager.from(act).canAuthenticate(BIOMETRIC_STRONG)
        put("available", c == BiometricManager.BIOMETRIC_SUCCESS)
        put("enabled", store.containsAlias(KEY))
        if (c == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED) put("reason", "Add a fingerprint or face in your phone's settings first, then come back.")
    }.toString()

    fun forget() { try { store.deleteEntry(KEY) } catch (_: Exception) { } }

    fun make(code: String) {
        val pub: ByteArray
        val sig: Signature
        try {
            val spec = KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_SIGN)
                .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
                .setDigests(KeyProperties.DIGEST_SHA256)
                .setUserAuthenticationRequired(true)
                .setInvalidatedByBiometricEnrollment(true)
                .apply { if (Build.VERSION.SDK_INT >= 30) setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG) }
                .build()
            pub = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore").run { initialize(spec); generateKeyPair() }.public.encoded
            sig = signer()
        } catch (_: Exception) {
            forget()
            return no("This phone couldn't set up a secure key.")
        }
        ask("Turn on face or fingerprint", "register", code, sig, b64(pub))
    }

    fun sign(code: String) {
        val sig = try { signer() } catch (_: KeyPermanentlyInvalidatedException) {
            forget()
            return no("The fingerprints or face on this phone changed. Use your password, then turn this off and on again.", true)
        } catch (_: Exception) {
            forget()
            return no("Use your password, then turn face or fingerprint off and on again.", true)
        }
        ask("Unlock the timeclock", "unlock", code, sig, null)
    }

    private fun signer() = Signature.getInstance("SHA256withECDSA").apply { initSign(store.getKey(KEY, null) as PrivateKey) }

    private fun ask(title: String, purpose: String, code: String, sig: Signature, pub: String?) {
        if (prompting) return
        prompting = true
        val cb = object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationError(errorCode: Int, text: CharSequence) {
                prompting = false
                if (pub != null) forget()
                val quiet = errorCode == BiometricPrompt.ERROR_NEGATIVE_BUTTON || errorCode == BiometricPrompt.ERROR_USER_CANCELED || errorCode == BiometricPrompt.ERROR_CANCELED
                no(if (quiet) "" else text.toString())
            }

            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                prompting = false
                try {
                    val s = result.cryptoObject!!.signature!!
                    s.update("clock-$purpose:$code".toByteArray())
                    answer(JSONObject().put("ok", true).put("signature", b64(s.sign())).apply { if (pub != null) put("publicKey", pub) })
                } catch (_: Exception) {
                    if (pub != null) forget()
                    no("That didn't work. Try again.")
                }
            }
        }
        val info = BiometricPrompt.PromptInfo.Builder().setTitle(title).setNegativeButtonText("Cancel")
            .setAllowedAuthenticators(BIOMETRIC_STRONG).setConfirmationRequired(false).build()
        BiometricPrompt(act, ContextCompat.getMainExecutor(act), cb).authenticate(info, BiometricPrompt.CryptoObject(sig))
    }

    private fun no(msg: String, gone: Boolean = false) = answer(JSONObject().put("ok", false).put("msg", msg).put("gone", gone))
    private fun b64(b: ByteArray) = Base64.encodeToString(b, Base64.NO_WRAP)

    private companion object { const val KEY = "clock-unlock" }
}
