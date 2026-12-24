// Compare the original proportions. Rounding belongs only in the displayed text.
export const MIN_COMPARISON_COUNT = 20;
export const smallComparison = (a, b) => [a, b].some(n => Number.isFinite(n) && n < MIN_COMPARISON_COUNT);

export const TREND_THRESHOLD = 0.05;
export function trendDirection(change) {
  if (change == null || Math.abs(change) < TREND_THRESHOLD) return 0;
  return Math.sign(change);
}

// Percent formatting rounds exact halves away from zero. Scaling first in JS
// would turn 41 / 40 into 102.49999999999999 instead of 102.5 percent.
const percent = digits => new Intl.NumberFormat('en-US', {
  style: 'percent', useGrouping: false, minimumFractionDigits: digits, maximumFractionDigits: digits,
});
const whole = percent(0), precise = percent(2);

export function changeMagnitude(change, rated = false) {
  const amount = Math.abs(change);
  const text = whole.format(amount);
  if (amount && text === '0%') return '<1%';
  if (rated && amount !== TREND_THRESHOLD && text === whole.format(TREND_THRESHOLD)) {
    const detail = precise.format(amount);
    if (detail !== precise.format(TREND_THRESHOLD)) return detail;
    return (amount < TREND_THRESHOLD ? '<' : '>') + text;
  }
  return text;
}

export function fmtPct(change, rated = true) {
  if (change == null) return '—';
  const arrow = change > 0 ? '▲' : change < 0 ? '▼' : '→';
  return `${arrow} ${changeMagnitude(change, rated)}`;
}

// A ratio of two monthly averages can lose precision again when subtracting
// one (e.g. 0.925 - 1). Discard that noise only for whole-percent map copy.
export function rateChangeMagnitude(ratio) {
  return changeMagnitude(Number((ratio - 1).toPrecision(12)));
}

export function describeChange(before, after) {
  if (before === after) return 'held steady';
  if (before === 0) return 'rose from zero';
  const verb = after > before ? 'increased' : 'fell';
  const percent = rateChangeMagnitude(after / before);
  if (percent === '<1%') return `${verb} by less than 1%`;
  if (percent === '100%' && after > 0 && after < before) return 'fell by more than 99%';
  return `${verb} ${percent}`;
}
