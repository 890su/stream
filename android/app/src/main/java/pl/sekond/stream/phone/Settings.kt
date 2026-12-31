package pl.sekond.stream.phone

import android.content.Context
import androidx.core.content.edit

/** Everything the companion remembers, app-private (allowBackup=false keeps the token off cloud backups). */
class Settings(context: Context) {
    private val prefs = context.getSharedPreferences("stream_phone", Context.MODE_PRIVATE)

    var server: String
        get() = prefs.getString("server", DEFAULT_SERVER)!!
        set(value) = prefs.edit { putString("server", value.trim().trimEnd('/').ifEmpty { DEFAULT_SERVER }) }
    var token: String
        get() = prefs.getString("token", "")!!
        set(value) = prefs.edit { putString("token", value.trim()) }
    var callsOn: Boolean
        get() = prefs.getBoolean("calls_on", true)
        set(value) = prefs.edit { putBoolean("calls_on", value) }
    var smsOn: Boolean
        get() = prefs.getBoolean("sms_on", true)
        set(value) = prefs.edit { putBoolean("sms_on", value) }
    var exclusionsText: String
        get() = prefs.getString("sms_exclusions", "")!!
        set(value) = prefs.edit { putString("sms_exclusions", value) }
    val exclusions: Set<String> get() = SmsFilter.parseExclusions(exclusionsText)

    /** Last call log / SMS row already in the journal; -1 until the first sync sets the starting point. */
    var lastCallRow: Long
        get() = prefs.getLong("last_call_row", -1)
        set(value) = prefs.edit { putLong("last_call_row", value) }
    var lastSmsRow: Long
        get() = prefs.getLong("last_sms_row", -1)
        set(value) = prefs.edit { putLong("last_sms_row", value) }

    /** Dates of the newest call and SMS handled: they find the place again when row ids start over (RowPointer). */
    var lastCallAt: Long
        get() = prefs.getLong("last_call_at", 0)
        set(value) = prefs.edit { putLong("last_call_at", value) }
    var lastSmsAt: Long
        get() = prefs.getLong("last_sms_at", 0)
        set(value) = prefs.edit { putLong("last_sms_at", value) }
    /** SMS rows Android had not sent yet when they were read; looked at again on every sync. */
    var waitingSms: Set<Long>
        get() = prefs.getStringSet("waiting_sms", emptySet())!!.mapNotNull(String::toLongOrNull).toSet()
        set(value) = prefs.edit { putStringSet("waiting_sms", value.map(Long::toString).toSet()) }
    /** When an SMS last reached Stream, apart from calls. */
    var lastSmsSentAt: Long
        get() = prefs.getLong("last_sms_sent_at", 0)
        set(value) = prefs.edit { putLong("last_sms_sent_at", value) }

    /** One-time codes from SMS to Stream for 15 minutes (SmsCodes, CodeWorker). */
    var codesOn: Boolean
        get() = prefs.getBoolean("codes_on", true)
        set(value) = prefs.edit { putBoolean("codes_on", value) }

    /** Send the SMS Stream asks for (replies written in Stream to an «SMS» tile). */
    var sendSmsOn: Boolean
        get() = prefs.getBoolean("send_sms_on", true)
        set(value) = prefs.edit { putBoolean("send_sms_on", value) }

    /** SMS sent for Stream, so the sync does not upload them a second time (SmsEcho). */
    val sentSms: List<SmsEcho.Sent> get() = SmsEcho.parse(prefs.getString("sent_sms", "")!!)
    @Synchronized fun rememberSent(item: SmsEcho.Sent) = prefs.edit(commit = true) { putString("sent_sms", SmsEcho.format(SmsEcho.add(sentSms, item))) }

    /** Incoming SMS Android announced whose rows were not seen in the store yet, and those uploaded without a row. */
    val announcedSms: List<SmsEcho.Sent> get() = SmsEcho.parse(prefs.getString("announced_sms", "")!!)
    val uploadedSms: List<SmsEcho.Sent> get() = SmsEcho.parse(prefs.getString("uploaded_sms", "")!!)
    fun announce(item: SmsEcho.Sent) = synchronized(LOCK) { putList("announced_sms", SmsEcho.add(announcedSms, item)) }
    fun forgetAnnounced(number: String, text: String, at: Long) = synchronized(LOCK) {
        val left = announcedSms.filterNot { SmsEcho.matches(listOf(it), number, text, at) }
        if (left.size != announcedSms.size) putList("announced_sms", left)
    }
    fun rememberUploaded(item: SmsEcho.Sent) = putList("uploaded_sms", SmsEcho.add(uploadedSms, item))
    private fun putList(key: String, list: List<SmsEcho.Sent>) = prefs.edit(commit = true) { putString(key, SmsEcho.format(list)) }

    /** When Android last announced an incoming SMS, from anyone. */
    var lastAnnouncedAt: Long
        get() = prefs.getLong("last_announced_at", 0)
        set(value) = prefs.edit { putLong("last_announced_at", value) }

    /** The last answer from the server to the waiting request: the companion is on the line. */
    var lastPollAt: Long
        get() = prefs.getLong("last_poll_at", 0)
        set(value) = prefs.edit { putLong("last_poll_at", value) }

    var lastSentAt: Long
        get() = prefs.getLong("last_sent_at", 0)
        set(value) = prefs.edit { putLong("last_sent_at", value) }
    var lastError: String
        get() = prefs.getString("last_error", "")!!
        set(value) = prefs.edit { putString("last_error", value) }

    companion object {
        private val LOCK = Any()
        const val DEFAULT_SERVER = "https://stream.sekond.pl"
    }
}
