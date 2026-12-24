import test from 'node:test';
import assert from 'node:assert/strict';
import { fmtPct, trendDirection, rateChangeMagnitude } from '../shared/percent-change.js';
import { trendBadge, previousPeriodChips } from '../shared/period-comparisons.js';
import { periodComparison } from '../shared/rollup.js';
import { trendVerdict, compareToAverage } from '../theft/js/rollup.js';

const months = Array.from({ length: 24 }, (_, i) =>
  `${2025 + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`);
function annual(prior, current) {
  const series = Array(24).fill(0);
  series[11] = prior;
  series[23] = current;
  return series;
}

test('ratings use integer totals and include both boundaries', () => {
  for (const [prior, current, direction, label, display] of [
    [102, 107, 0, 'Little change', '▲ 4.90%'],
    [279, 265, -1, 'Falling', '▼ 5.02%'],
    [20, 21, 1, 'Rising', '▲ 5%'],
    [40, 38, -1, 'Falling', '▼ 5%'],
    [20, 20, 0, 'Little change', '→ 0%'],
    [100000, 104999, 0, 'Little change', '▲ <5%'],
    [100000, 105001, 1, 'Rising', '▲ >5%'],
  ]) {
    const series = annual(prior, current);
    const { pct } = periodComparison(series, 23, 12);
    assert.equal(trendDirection(pct), direction);
    assert.equal(trendVerdict(pct).label, label);
    assert.equal(fmtPct(pct), display);
    assert.ok(trendBadge(series, months, 23).includes(label + ' · 12-mo ' + display));
    assert.ok(previousPeriodChips(series, months, 23).includes('1 yr</span> ' + display));
  }
  assert.equal(trendDirection(compareToAverage([19, 21], 1).pct), 1);
});

test('half percentages round away from zero and small changes keep their direction', () => {
  assert.equal(fmtPct(41 / 40), '▲ 103%');
  assert.equal(fmtPct(-9 / 120), '▼ 8%');
  assert.equal(rateChangeMagnitude(111 / 120), '8%');
  assert.equal(fmtPct(-1 / 400), '▼ <1%');
  assert.equal(fmtPct(1 / 400), '▲ <1%');
});

test('a zero earlier count and missing history are distinct', () => {
  assert.match(trendBadge(annual(20, 19), months, 23), /verdict-flat.*12-mo · 19 vs 20/);
  assert.match(previousPeriodChips(annual(19, 55), months, 23), /delta-flat[^>]*>\s*<span class="chip__h">1 yr<\/span> 55 vs 19/);
  assert.match(trendBadge(annual(0, 0), months, 23), />0 in both years</);
  assert.match(trendBadge(annual(0, 1), months, 23), />12-mo · 1 vs 0</);
  assert.match(trendBadge(annual(0, 1), months, 22), /Not enough history/);
  assert.match(trendBadge(annual(null, 1), months, 23), /Not enough history/);
  assert.equal(fmtPct(null), '—');
  assert.equal(trendVerdict(null).label, 'No comparison');
});
