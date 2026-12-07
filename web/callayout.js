// Where the timed things of a day stand in the hour grid (calendar design 2026-12-07): things that overlap in time
// share the width side by side. Pure — tested in node (test/callayout.test.ts); calday.js turns minutes into pixels.
//
// Contract: `layoutTimed(items: CalItem[]) → Placed[]`, in the items' order by start;
/** @typedef {{ item: object, top: number, height: number, col: number, cols: number }} Placed */
// `top` and `height` in minutes from 00:00; `col` — the column (0 = left), `cols` — how many columns its overlap group
// has (each thing takes 1 / cols of the width).

export const MIN_HEIGHT = 20; // a short thing still has room for its title

// Greedy columns: things sorted by start join the first column whose last thing has ended; a group lasts while any
// of its things overlaps the next one, and all things of a group get the group's column count.
export function layoutTimed(items) {
  const sorted = [...items].filter((item) => item.start !== null).sort((a, b) => a.start - b.start || b.end - a.end);
  const placed = [];
  let group = [];
  let groupEnd = -1;
  let columns = []; // the end (in minutes, with the minimum height) of the last thing in each column of the group
  const close = () => { for (const entry of group) entry.cols = columns.length; group = []; columns = []; };
  for (const item of sorted) {
    const top = item.start;
    const bottom = Math.max(item.end ?? top, top + MIN_HEIGHT);
    if (group.length && top >= groupEnd) close();
    let col = columns.findIndex((end) => end <= top);
    if (col === -1) { col = columns.length; columns.push(bottom); } else columns[col] = bottom;
    const entry = { item, top, height: bottom - top, col, cols: 1 };
    group.push(entry);
    placed.push(entry);
    groupEnd = Math.max(group.length > 1 ? groupEnd : -1, bottom);
  }
  close();
  return placed;
}
