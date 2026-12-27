const STOPS = [[0, [255, 59, 92]], [0.5, [255, 210, 63]], [1, [62, 240, 138]]];
const CELLS = 6, FILLED = "▰", EMPTY = "▱";
function healthColor(health) {
  const h = Math.max(0, Math.min(1, health));
  const i = h <= 0.5 ? 0 : 1;
  const [[a, from], [b, to]] = [STOPS[i], STOPS[i + 1]];
  return from.map((c, k) => Math.round(c + (to[k] - c) * (h - a) / (b - a)));
}
function bar(value, used) {
  value = Math.max(0, Math.min(100, Math.round(value)));
  let count = Math.round(value / 100 * CELLS);
  if (value > 0 && count === 0) count = 1;
  if (value < 100 && count === CELLS) count = CELLS - 1;
  return { value, filled: FILLED.repeat(count), empty: EMPTY.repeat(CELLS - count),
    rgb: healthColor(used ? 1 - value / 100 : value / 100) };
}
module.exports = { bar, FILLED, EMPTY };
