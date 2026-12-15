// Checks the side columns' widths by dragging (owner, 2026-12-15): within their limits, the centre keeps its room.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Buildless client module.
import { clampWidths, LIMITS } from '../web/panelsize.js';

test('a width stays within its limits; none set — the usual width', () => {
  assert.deepEqual(clampWidths({ left: 100, right: 2000 }, 2560), { left: LIMITS.left[0], right: LIMITS.right[1] });
  assert.deepEqual(clampWidths({}, 1440), { left: null, right: null });
  assert.deepEqual(clampWidths({ left: 333.4 }, 1440), { left: 333, right: null });
});

test('the centre keeps at least 420 px: the right panel gives way first', () => {
  const { left, right } = clampWidths({ left: 500, right: 700 }, 1280);
  assert.equal(left, 500);
  assert.equal(right, 360);
  assert.ok(1280 - left - right >= 420);
});
