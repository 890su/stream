package pl.sekond.stream.phone

/**
 * Which SMS carry a one-time code (owner 2026-12-31: «нужны только коды»): a word of a code and 4–8 digits. Such an SMS, from
 * anyone, also goes to Stream as a code (CodeWorker): the server keeps it 15 minutes in memory, never in the journal
 * (src/phonecodes.ts decides the code itself; this only spares the server the other SMS).
 */
object SmsCodes {
    private val WORD = Regex("(kod|code|код|hasł|hasl|passw|парол|pin\\b|otp|blik|weryfik|verif|autoryz|authori[sz]|jednoraz|подтвер|потвер|одноразов)", RegexOption.IGNORE_CASE)
    private val CODE = Regex("(?<![\\d.,:/\\-+])(\\d{3}[- ]\\d{3}|\\d{4,8})(?![\\d:/]|[.,]\\d|-\\d)")

    /** How long a code is worth sending: the server drops older ones too. */
    const val TTL_MS = 15 * 60_000L

    fun looksLikeCode(text: String): Boolean = WORD.containsMatchIn(text) && CODE.containsMatchIn(text)
}
