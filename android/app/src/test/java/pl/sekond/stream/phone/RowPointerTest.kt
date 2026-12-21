package pl.sekond.stream.phone

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class RowPointerTest {
    private val installed = 1_000L

    @Test
    fun goesOnFromTheLastRow() {
        assertEquals(RowPointer.Start(40, installed), RowPointer.start(40, 42, 5_000, installed))
        assertEquals(RowPointer.Start(40, installed), RowPointer.start(40, 40, 5_000, installed))
    }

    @Test
    fun startsAgainWhenRowIdsWentBack() {
        // The new phone's store counts from 1 while the last row sent was 900.
        assertEquals(RowPointer.Start(0, 5_001), RowPointer.start(900, 3, 5_000, installed))
        // Updated from 0.2.0: no date remembered, everything since the installation; the server drops repeats.
        assertEquals(RowPointer.Start(0, installed), RowPointer.start(900, 3, 0, installed))
        // A date from the old phone never opens the history moved to the new one.
        assertEquals(RowPointer.Start(0, installed), RowPointer.start(900, 3, 500, installed))
    }

    @Test
    fun startsOverOnlyOnce() {
        // The newest SMS was deleted: nothing new after the date, and the next pass goes on from the row left.
        val first = RowPointer.start(30, 29, 5_000, installed)
        val row = RowPointer.end(first, null, 29)
        assertEquals(29, row)
        assertEquals(RowPointer.Start(29, installed), RowPointer.start(row, 29, 5_000, installed))
        assertEquals(31, RowPointer.end(RowPointer.Start(29, installed), 31, 30))
    }

    @Test
    fun aFutureDateDoesNotHideLaterRows() {
        assertEquals(7_000, RowPointer.seen(5_000, 7_000, 8_000))
        assertEquals(5_000, RowPointer.seen(5_000, 4_000, 8_000))
        assertEquals(8_000, RowPointer.seen(5_000, 99_000, 8_000))
    }

    @Test
    fun aStuckSmsIsGivenUpAfterADay() {
        assertTrue(RowPointer.stillWaiting(0, 60_000))
        assertFalse(RowPointer.stillWaiting(0, 25 * 60 * 60_000L))
    }
}
