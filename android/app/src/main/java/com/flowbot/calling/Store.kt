package com.flowbot.calling

import android.content.Context

/**
 * What survives a restart: where the server is, who is signed in, and the one
 * call that may still be in flight.
 *
 * That last one matters more than it looks. The call ends outside this app — the
 * dialler has the screen, and Android may stop the activity while it does. When
 * the app comes back it has to know which attempt it was waiting on, or the
 * result it then reads from the log belongs to nothing.
 *
 * App-private preferences, which the sandbox keeps to this app on any device
 * that has not been rooted. The token is a session, not a password, and the
 * server can end it.
 */
class Store(context: Context) {
    private val prefs = context.getSharedPreferences("flowbot-calling", Context.MODE_PRIVATE)

    var baseUrl: String
        get() = prefs.getString("baseUrl", "https://flochatbot.com") ?: "https://flochatbot.com"
        set(value) = prefs.edit().putString("baseUrl", value.trim().trimEnd('/')).apply()

    var token: String?
        get() = prefs.getString("token", null)
        set(value) = prefs.edit().apply { if (value == null) remove("token") else putString("token", value) }.apply()

    data class Pending(val callId: String, val contactId: String, val number: String, val dialedAt: Long)

    var pending: Pending?
        get() {
            val callId = prefs.getString("pendingCallId", null) ?: return null
            return Pending(
                callId = callId,
                contactId = prefs.getString("pendingContactId", "") ?: "",
                number = prefs.getString("pendingNumber", "") ?: "",
                dialedAt = prefs.getLong("pendingDialedAt", 0L),
            )
        }
        set(value) = prefs.edit().apply {
            if (value == null) {
                remove("pendingCallId"); remove("pendingContactId"); remove("pendingNumber"); remove("pendingDialedAt")
            } else {
                putString("pendingCallId", value.callId)
                putString("pendingContactId", value.contactId)
                putString("pendingNumber", value.number)
                putLong("pendingDialedAt", value.dialedAt)
            }
        }.apply()
}
