package pl.sekond.stream.phone

/**
 * Where to go on reading the SMS store or the call log. Row ids are not forever: a new phone, a restored backup or a
 * deleted last row starts them lower than the row already sent, and "newer than that row" would then never match.
 * Reading starts again from the beginning in that case, and the date keeps out what is already sent. Rows older than
 * the companion on this phone are history moved from the old one and are never uploaded.
 */
object RowPointer {
    /** Rows with an id above [row] and a date of [since] or later are read. */
    data class Start(val row: Long, val since: Long)

    /** [lastAt] — the date of the newest row handled, 0 when unknown (before 0.3.0); the server drops repeats by id. */
    fun start(lastRow: Long, newestRow: Long, lastAt: Long, installedAt: Long): Start =
        if (newestRow >= lastRow) Start(lastRow, installedAt)
        else Start(0, if (lastAt > 0) maxOf(installedAt, lastAt + 1) else installedAt)

    /**
     * The row to remember after a finished pass. Rows left out by date count as handled: without this a pass that
     * started over and found nothing new would start over again, with everything since the installation.
     */
    fun end(start: Start, lastHandled: Long?, newestRow: Long): Long = maxOf(lastHandled ?: start.row, newestRow)

    /** The date to remember; a row dated in the future must not hide the ones after it. */
    fun seen(lastAt: Long, date: Long, now: Long): Long = maxOf(lastAt, minOf(date, now))

    /** An SMS Android has not sent yet is looked at again, but not for ever: a stuck one is given up after a day. */
    fun stillWaiting(date: Long, now: Long): Boolean = now - date < WAIT_MS

    private const val WAIT_MS = 24 * 60 * 60_000L
}
