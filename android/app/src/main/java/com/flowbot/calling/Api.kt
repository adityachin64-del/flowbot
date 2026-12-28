package com.flowbot.calling

import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * The same REST API the web Calling CRM uses — nothing here is app-only.
 *
 * java.net and org.json rather than Retrofit and a JSON mapper: the app makes
 * five calls, and a dependency tree is a thing to keep updated forever.
 */
class Api(private val baseUrl: String, private var token: String? = null) {

    class HttpError(val status: Int, message: String) : Exception(message)

    fun withToken(value: String?) = Api(baseUrl, value)

    private fun request(method: String, path: String, body: JSONObject? = null): String {
        val connection = (URL(baseUrl.trimEnd('/') + path).openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = 15_000
            readTimeout = 30_000
            setRequestProperty("Accept", "application/json")
            token?.let { setRequestProperty("Authorization", "Bearer $it") }
            if (body != null) {
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
            }
        }
        try {
            if (body != null) connection.outputStream.use { it.write(body.toString().toByteArray()) }
            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val text = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
            if (status !in 200..299) {
                // The API answers with {"error": "..."}; show that rather than a code.
                val message = runCatching { JSONObject(text).optString("error") }.getOrNull()
                throw HttpError(status, message?.takeIf { it.isNotBlank() } ?: "Request failed ($status)")
            }
            return text
        } finally {
            connection.disconnect()
        }
    }

    /**
     * Trade the six-digit code from the web Calling CRM for a session.
     *
     * Deliberately not email and password: a caller should not have to be told
     * the owner's login to use a handset, and a code that dies in ten minutes
     * cannot be written on a sticky note and reused.
     */
    fun pair(code: String): String {
        val body = JSONObject().put("code", code.filter { it.isDigit() })
        val token = JSONObject(request("POST", "/api/calling-crm/pair/claim", body)).optString("token")
        if (token.isBlank()) throw HttpError(500, "The server did not return a session.")
        return token
    }

    data class Contact(
        val id: String,
        val name: String,
        val phone: String,
        val company: String,
        val city: String,
        val status: String,
        val attempts: Int,
    )

    fun contacts(): List<Contact> {
        val rows: JSONArray = JSONObject(request("GET", "/api/calling-crm/contacts")).optJSONArray("contacts")
            ?: JSONArray()
        return (0 until rows.length()).map { index ->
            val row = rows.getJSONObject(index)
            Contact(
                id = row.optString("id"),
                name = row.optString("name"),
                phone = row.optString("phone"),
                company = row.optString("company"),
                city = row.optString("city"),
                status = row.optString("status", "new"),
                attempts = row.optInt("attempts"),
            )
        }
    }

    /** Opens the attempt the outcome will be recorded against. Returns its id. */
    fun dial(contactId: String): String =
        JSONObject(request("POST", "/api/calling-crm/contacts/$contactId/dial", JSONObject()))
            .getJSONObject("call").getString("id")

    /**
     * The outcome, as the handset's own log reported it.
     *
     * detectedBy = "call-log" is how the CRM shows that this one was not a guess
     * and not a tap: the phone recorded the length and the phone is right.
     */
    fun recordOutcome(callId: String, answered: Boolean, durationSeconds: Long) {
        val body = JSONObject()
            .put("outcome", if (answered) "answered" else "no_answer")
            .put("durationSeconds", durationSeconds)
            .put("detectedBy", "call-log")
        request("POST", "/api/calling-crm/calls/$callId/outcome", body)
    }
}
