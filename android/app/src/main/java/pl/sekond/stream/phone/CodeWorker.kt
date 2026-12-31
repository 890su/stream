package pl.sekond.stream.phone

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.Data
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import java.io.IOException
import java.util.concurrent.TimeUnit
import org.json.JSONObject

/** Sends a one-time code SMS to Stream at once (SmsCodes); a code older than 15 minutes is not worth sending any more. */
class CodeWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        val settings = Settings(applicationContext)
        val at = inputData.getLong(AT, 0)
        if (settings.token.isBlank() || System.currentTimeMillis() - at >= SmsCodes.TTL_MS) return Result.success()
        val body = JSONObject().put("from", inputData.getString(FROM) ?: "").put("text", inputData.getString(TEXT) ?: "").put("received_at", at)
        return try {
            val response = Api(settings).postCode(body)
            when {
                response.ok -> { settings.lastSentAt = System.currentTimeMillis(); Result.success() }
                response.retryable -> Result.retry()
                else -> Result.failure()
            }
        } catch (error: IOException) {
            Result.retry()
        }
    }

    companion object {
        private const val FROM = "from"
        private const val TEXT = "text"
        private const val AT = "at"

        fun input(from: String, text: String, at: Long): Data = workDataOf(FROM to from, TEXT to text, AT to at)

        fun send(context: Context, from: String, text: String, at: Long) {
            val request = OneTimeWorkRequestBuilder<CodeWorker>()
                .setInputData(input(from, text, at))
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setBackoffCriteria(BackoffPolicy.LINEAR, 10, TimeUnit.SECONDS)
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork("code|$from|$at", ExistingWorkPolicy.KEEP, request)
        }
    }
}
