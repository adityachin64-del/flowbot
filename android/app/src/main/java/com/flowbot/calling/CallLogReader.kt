package com.flowbot.calling

import android.content.Context
import android.database.Cursor
import android.provider.CallLog

/**
 * Whether the person picked up — read from Android's own call log.
 *
 * This is the reason the app exists. A web page can only time how long the agent
 * was away from the browser, which is a guess that a long ring-out and a short
 * real conversation both fit. Android writes the truth down: for an outgoing call
 * the log's duration is the time the two phones were actually connected, so a
 * duration of zero is nobody answering, and anything above it is a conversation.
 *
 * The entry is not there the instant the call ends — the system writes it a beat
 * later — so the caller polls rather than reading once and believing the silence.
 */
object CallLogReader {

    data class Outcome(
        val answered: Boolean,
        val durationSeconds: Long,
        /** OUTGOING_TYPE, MISSED_TYPE and so on, kept for the record. */
        val type: Int,
    )

    /** Compare on the last nine digits: the log may store what was dialled, with or
     *  without the country code, spaces or a leading zero. */
    private fun tail(number: String): String =
        number.filter { it.isDigit() }.takeLast(9)

    /**
     * The newest outgoing call to this number placed at or after [dialedAtMillis].
     *
     * The timestamp matters: without it, a call placed yesterday to the same lead
     * would be read back as the result of the one just made.
     */
    fun read(context: Context, number: String, dialedAtMillis: Long): Outcome? {
        val wanted = tail(number)
        if (wanted.isEmpty()) return null

        val cursor: Cursor = context.contentResolver.query(
            CallLog.Calls.CONTENT_URI,
            arrayOf(CallLog.Calls.NUMBER, CallLog.Calls.DURATION, CallLog.Calls.TYPE, CallLog.Calls.DATE),
            // A minute of slack before the dial: handset clocks and the log's own
            // timestamp do not always agree to the second.
            "${CallLog.Calls.DATE} >= ?",
            arrayOf((dialedAtMillis - 60_000).toString()),
            "${CallLog.Calls.DATE} DESC",
        ) ?: return null

        cursor.use {
            val numberIndex = it.getColumnIndex(CallLog.Calls.NUMBER)
            val durationIndex = it.getColumnIndex(CallLog.Calls.DURATION)
            val typeIndex = it.getColumnIndex(CallLog.Calls.TYPE)
            if (numberIndex < 0 || durationIndex < 0 || typeIndex < 0) return null

            while (it.moveToNext()) {
                val logged = tail(it.getString(numberIndex) ?: "")
                if (logged.isEmpty() || logged != wanted) continue
                val type = it.getInt(typeIndex)
                // Only a call we placed answers the question we are asking.
                if (type != CallLog.Calls.OUTGOING_TYPE) continue
                val duration = it.getLong(durationIndex)
                return Outcome(answered = duration > 0, durationSeconds = duration, type = type)
            }
        }
        return null
    }
}
