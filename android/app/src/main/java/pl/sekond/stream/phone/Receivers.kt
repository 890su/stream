package pl.sekond.stream.phone

import android.app.NotificationManager
import android.app.RemoteInput
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony
import android.telephony.TelephonyManager
import java.util.UUID

/** A call ended: the call log row appears a moment later, so read it after a short pause. */
class PhoneStateReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != TelephonyManager.ACTION_PHONE_STATE_CHANGED) return
        if (intent.getStringExtra(TelephonyManager.EXTRA_STATE) == TelephonyManager.EXTRA_STATE_IDLE) Sync.soon(context, 3)
    }
}

/**
 * An SMS arrived: it is in the SMS store a moment later. Android may keep the row from this app («restricted»
 * messages, Android 17), so the announced text is remembered and sent itself when no such row shows up (SyncWorker).
 */
class SmsReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
        val parts = Telephony.Sms.Intents.getMessagesFromIntent(intent).orEmpty().filterNotNull()
        val number = parts.firstOrNull()?.originatingAddress ?: ""
        val text = parts.joinToString("") { it.messageBody ?: "" }
        val settings = Settings(context)
        settings.lastAnnouncedAt = System.currentTimeMillis()
        if (settings.codesOn && SmsCodes.looksLikeCode(text)) CodeWorker.send(context, number, text, System.currentTimeMillis())
        if (settings.smsOn && SmsFilter.accept(number, settings.exclusions) && text.isNotBlank()) {
            settings.announce(SmsEcho.Sent(number, text, System.currentTimeMillis()))
        }
        Sync.soon(context, 2)
        Sync.checkAnnounced(context)
    }
}

/** The answer typed (or dictated) in the after-call notification, or "not needed". */
class ReplyReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val notificationId = intent.getIntExtra(EXTRA_NOTIFICATION_ID, 0)
        val manager = context.getSystemService(NotificationManager::class.java)
        if (intent.action == ACTION_DISMISS) { manager.cancel(notificationId); return }
        val callId = intent.getStringExtra(EXTRA_CALL_ID) ?: return
        val text = RemoteInput.getResultsFromIntent(intent)?.getCharSequence(Notifier.KEY_NOTE)?.toString()?.trim()
        if (text.isNullOrEmpty()) { manager.cancel(notificationId); return }
        Sync.note(context, callId, UUID.randomUUID().toString(), text, System.currentTimeMillis())
        Notifier.saved(context, notificationId)
    }

    companion object {
        const val ACTION_REPLY = "pl.sekond.stream.phone.REPLY"
        const val ACTION_DISMISS = "pl.sekond.stream.phone.DISMISS"
        const val EXTRA_CALL_ID = "call_id"
        const val EXTRA_NOTIFICATION_ID = "notification_id"
    }
}
