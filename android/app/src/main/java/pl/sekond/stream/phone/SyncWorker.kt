package pl.sekond.stream.phone

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.database.Cursor
import android.provider.CallLog
import android.provider.Telephony
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.io.IOException
import org.json.JSONArray
import org.json.JSONObject

/**
 * Reads the call log and SMS rows newer than the last one sent and posts them in order. The row pointer moves
 * only after the server accepted a row (or the row is skipped on purpose), so nothing is lost when offline.
 * The first run only sets the pointer: history from before the companion is not uploaded. One row never holds up the
 * ones after it: an SMS still being sent is set aside and looked at again (waitingSms).
 */
class SyncWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    private val settings = Settings(context)
    private val api = Api(settings)
    private val installedAt = context.packageManager.getPackageInfo(context.packageName, 0).firstInstallTime
    private var rejected = ""

    /** The server refused for good (wrong token): stop this run, keep the rows for later. */
    private class Refused(message: String) : Exception(message)
    /** Worth another try later: server trouble. */
    private class Later : Exception()

    override fun doWork(): Result {
        if (settings.token.isBlank()) return Result.success()
        return try {
            if (settings.callsOn && granted(Manifest.permission.READ_CALL_LOG)) syncCalls()
            if (settings.smsOn && granted(Manifest.permission.READ_SMS)) { syncSms(); syncReadSms() }
            settings.lastError = rejected
            Result.success()
        } catch (error: IOException) {
            settings.lastError = "Нет связи с сервером"
            Result.retry()
        } catch (error: Later) {
            Result.retry()
        } catch (error: Refused) {
            settings.lastError = error.message ?: "Сервер отказал"
            Result.success()
        }
    }

    private fun granted(permission: String) =
        applicationContext.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

    private fun latestRow(uri: android.net.Uri): Long =
        applicationContext.contentResolver.query(uri, arrayOf("_id"), null, null, "_id DESC")?.use { cursor ->
            if (cursor.moveToFirst()) cursor.getLong(0) else 0L
        } ?: 0L

    /** Posts a row; true = accepted, false = skipped for good (bad data). */
    private fun accept(response: Api.Response): Boolean {
        when {
            response.ok -> { settings.lastSentAt = System.currentTimeMillis(); return true }
            response.status == 401 -> throw Refused("Сервер не принял токен телефона")
            response.retryable -> throw Later()
            else -> { rejected = "Сервер отклонил запись (${response.status})"; return false }
        }
    }

    private fun syncCalls() {
        if (settings.lastCallRow < 0) { settings.lastCallRow = latestRow(CallLog.Calls.CONTENT_URI); return }
        val columns = arrayOf(
            CallLog.Calls._ID, CallLog.Calls.TYPE, CallLog.Calls.NUMBER, CallLog.Calls.CACHED_NAME,
            CallLog.Calls.DATE, CallLog.Calls.DURATION, CallLog.Calls.PHONE_ACCOUNT_ID,
        )
        val newest = latestRow(CallLog.Calls.CONTENT_URI)
        val start = RowPointer.start(settings.lastCallRow, newest, settings.lastCallAt, installedAt)
        var handled: Long? = null
        applicationContext.contentResolver.query(
            CallLog.Calls.CONTENT_URI, columns, "${CallLog.Calls._ID} > ? AND ${CallLog.Calls.DATE} >= ?",
            arrayOf(start.row.toString(), start.since.toString()), "${CallLog.Calls._ID} ASC",
        )?.use { cursor ->
            while (cursor.moveToNext()) {
                val row = cursor.getLong(0)
                val direction = CallMapping.direction(cursor.getInt(1))
                val number = cursor.getString(2) ?: ""
                val name = cursor.getString(3)
                val started = cursor.getLong(4)
                val duration = cursor.getLong(5)
                accept(api.postCall(Payloads.call(direction, number, name, started, duration, cursor.getString(6))))
                settings.lastCallRow = row
                handled = row
                settings.lastCallAt = RowPointer.seen(settings.lastCallAt, started, System.currentTimeMillis())
                if (CallMapping.shouldNotify(direction, duration, started + duration * 1000, System.currentTimeMillis())) {
                    Notifier.afterCall(applicationContext, row.toInt(), PhoneIds.fromKey(PhoneIds.callKey(number, started)), direction, duration, name, number)
                }
            }
        } ?: return
        if (newest > 0) settings.lastCallRow = RowPointer.end(start, handled, newest)
    }

    private val smsColumns = arrayOf(
        Telephony.Sms._ID, Telephony.Sms.TYPE, Telephony.Sms.ADDRESS, Telephony.Sms.DATE, Telephony.Sms.BODY, Telephony.Sms.SUBSCRIPTION_ID,
    )

    /** A non-default SMS app may observe READ, never change the provider's read flag. */
    private fun syncReadSms() {
        val response = api.smsReadConfig()
        if (response.status == 404) return // older server
        if (!accept(response)) return
        val config = JSONObject(response.body)
        val since = config.getLong("since_ms")
        val size = config.getInt("batch_size").coerceAtLeast(1)
        val ids = mutableListOf<String>()
        fun flush() {
            if (ids.isNotEmpty()) { accept(api.postSmsRead(JSONObject().put("ids", JSONArray(ids)))); ids.clear() }
        }
        applicationContext.contentResolver.query(Telephony.Sms.Inbox.CONTENT_URI,
            arrayOf(Telephony.Sms.ADDRESS, Telephony.Sms.DATE, Telephony.Sms.BODY),
            "${Telephony.Sms.READ} = 1 AND ${Telephony.Sms.DATE} >= ?", arrayOf(since.toString()), null)?.use { cursor ->
            while (cursor.moveToNext()) {
                val address = cursor.getString(0) ?: ""
                val body = cursor.getString(2) ?: ""
                if (body.isBlank() || !SmsFilter.accept(address, settings.exclusions)) continue
                ids += PhoneIds.fromKey(PhoneIds.smsKey("in", address, cursor.getLong(1), body))
                if (ids.size >= size) flush()
            }
        }
        flush()
    }

    private fun syncSms() {
        if (settings.lastSmsRow < 0) { settings.lastSmsRow = latestRow(Telephony.Sms.CONTENT_URI); return }
        val newest = latestRow(Telephony.Sms.CONTENT_URI)
        val start = RowPointer.start(settings.lastSmsRow, newest, settings.lastSmsAt, installedAt)
        var handled: Long? = null
        applicationContext.contentResolver.query(
            Telephony.Sms.CONTENT_URI, smsColumns, "${Telephony.Sms._ID} > ? AND ${Telephony.Sms.DATE} >= ?",
            arrayOf(start.row.toString(), start.since.toString()), "${Telephony.Sms._ID} ASC",
        )?.use { cursor ->
            while (cursor.moveToNext()) {
                val row = cursor.getLong(0)
                if (beingSent(cursor)) settings.waitingSms += row else postSms(cursor)
                settings.lastSmsRow = row
                handled = row
                settings.lastSmsAt = RowPointer.seen(settings.lastSmsAt, cursor.getLong(3), System.currentTimeMillis())
            }
            // An empty store may be one Android hides: keep the place for when it is back.
            if (newest > 0) settings.lastSmsRow = RowPointer.end(start, handled, newest)
        }
        for (row in settings.waitingSms) syncWaiting(row)
        syncAnnounced()
    }

    /** Incoming SMS Android announced but keeps out of the store for this app: sent from the announcement. */
    private fun syncAnnounced() {
        for (sms in settings.announcedSms) {
            if (System.currentTimeMillis() - sms.at < APPEAR_MS) continue
            if (accept(api.postSms(Payloads.sms("in", sms.number, sms.at, sms.text, null)))) {
                settings.lastSmsSentAt = System.currentTimeMillis()
                settings.rememberUploaded(sms) // before forgetting: the row may still show up later
            }
            settings.forgetAnnounced(sms.number, sms.text, sms.at)
        }
    }

    /** An SMS set aside earlier: posted once Android marks it sent, forgotten when it is gone or stuck for a day. */
    private fun syncWaiting(row: Long) {
        applicationContext.contentResolver.query(
            Telephony.Sms.CONTENT_URI, smsColumns, "${Telephony.Sms._ID} = ?", arrayOf(row.toString()), null,
        )?.use { cursor ->
            if (cursor.moveToFirst()) {
                if (beingSent(cursor)) { if (RowPointer.stillWaiting(cursor.getLong(3), System.currentTimeMillis())) return }
                else postSms(cursor)
            }
        }
        settings.waitingSms -= row
    }

    private fun beingSent(cursor: Cursor): Boolean =
        cursor.getInt(1).let { it == Telephony.Sms.MESSAGE_TYPE_OUTBOX || it == Telephony.Sms.MESSAGE_TYPE_QUEUED }

    private fun postSms(cursor: Cursor) {
        val direction = when (cursor.getInt(1)) {
            Telephony.Sms.MESSAGE_TYPE_INBOX -> "in"
            Telephony.Sms.MESSAGE_TYPE_SENT -> "out"
            else -> return // drafts and failed messages never left the phone
        }
        val address = cursor.getString(2) ?: ""
        val date = cursor.getLong(3)
        val text = cursor.getString(4) ?: ""
        // An SMS this companion sent for Stream is in the journal already, as the reply (SmsEcho).
        if (direction == "out" && SmsEcho.matches(settings.sentSms, address, text, date)) return
        if (direction == "in" && SmsEcho.matches(settings.uploadedSms, address, text, date)) return
        if (text.isBlank() || !SmsFilter.accept(address, settings.exclusions)) return
        if (accept(api.postSms(Payloads.sms(direction, address, date, text, cursor.getString(5))))) settings.lastSmsSentAt = System.currentTimeMillis()
        if (direction == "in") settings.forgetAnnounced(address, text, date)
    }

    companion object {
        /** How long an announced SMS may take to appear in the store before it is sent without its row. */
        const val APPEAR_MS = 25_000L
    }
}
