package com.adamabdelrahhman.studydesk

import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.NoCredentialException
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * Native Google sign-in for the StudyDesk app.
 *
 * The site runs inside a Capacitor WebView, where Google refuses to run its
 * OAuth popup, so "Continue with Google" could never finish there. This plugin
 * hands the sign-in to Android's Credential Manager and returns the Google ID
 * token. The page then exchanges that token for a Firebase credential with
 * signInWithCredential, which lands the user in the same Firebase account the
 * website uses.
 *
 * The token is requested for the project's Web client ID (serverClientId), so
 * its audience is the one Firebase Auth verifies. The Android OAuth client
 * that authorises this package must be registered in the same Google Cloud
 * project for this app's signing certificate SHA-1.
 */
@CapacitorPlugin(name = "GoogleSignInNative")
class GoogleSignInNativePlugin : Plugin() {

    private val scope = CoroutineScope(Dispatchers.Main.immediate)

    @PluginMethod
    fun signIn(call: PluginCall) {
        val act = activity
        if (act == null) {
            call.reject("no-activity")
            return
        }

        val webClientId = act.getString(R.string.studydesk_web_client_id)
        if (webClientId.isNullOrBlank() || webClientId.startsWith("REPLACE_WITH")) {
            call.reject("no-web-client-id")
            return
        }

        val googleIdOption = GetGoogleIdOption.Builder()
            .setFilterByAuthorizedAccounts(false)
            .setAutoSelectEnabled(false)
            .setServerClientId(webClientId)
            .build()

        val request = GetCredentialRequest.Builder()
            .addCredentialOption(googleIdOption)
            .build()

        scope.launch {
            try {
                val response = CredentialManager.create(act).getCredential(act, request)
                val credential = response.credential
                if (
                    credential is CustomCredential &&
                    credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
                ) {
                    val googleIdToken = GoogleIdTokenCredential.createFrom(credential.data)
                    val idToken = googleIdToken.idToken
                    if (idToken.isNullOrBlank()) {
                        call.reject("empty-id-token")
                        return@launch
                    }
                    val result = JSObject()
                    result.put("idToken", idToken)
                    call.resolve(result)
                } else {
                    call.reject("unexpected-credential-type:" + credential.type)
                }
            } catch (e: GetCredentialCancellationException) {
                call.reject("cancelled")
            } catch (e: NoCredentialException) {
                call.reject("no-google-account-on-device")
            } catch (e: GetCredentialException) {
                call.reject(e.type + ": " + (e.message ?: ""))
            } catch (e: Exception) {
                call.reject("failed: " + (e.message ?: e.javaClass.simpleName))
            }
        }
    }
}
