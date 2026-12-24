import { periodComparison, prettyMonth } from './rollup.js';
import { fmtPct, trendDirection, TREND_THRESHOLD, smallComparison, MIN_COMPARISON_COUNT } from './percent-change.js';

const count = n => n.toLocaleString('en-US');

function comparisonTitle(months, end, length, comparison) {
  if (!comparison) return 'A count is unavailable for these dates.';
  const span = i => length === 1 ? prettyMonth(months[i])
    : prettyMonth(months[i - length + 1]) + '–' + prettyMonth(months[i]);
  const { cur, prior } = comparison;
  return `${span(end)} · ${count(cur)} compared with ${span(end - length)} · ${count(prior)}`
    + (prior ? '' : '. The earlier count was zero, so there is no percentage change to calculate.');
}

function displayChange(comparison) {
  if (!comparison) return '—';
  if (smallComparison(comparison.cur, comparison.prior)) return `${count(comparison.cur)} vs ${count(comparison.prior)}`;
  return fmtPct(comparison.pct);
}

export function trendBadge(series, months, end, goalUp = false) {
  const comparison = periodComparison(series, end, 12);
  const title = comparisonTitle(months, end, 12, comparison);
  let tone = 'flat', text = 'Not enough history';
  if (comparison && smallComparison(comparison.prior, comparison.cur)) {
    text = comparison.cur || comparison.prior ? `12-mo · ${displayChange(comparison)}` : '0 in both years';
  } else if (comparison) {
    const direction = trendDirection(comparison.pct);
    let label = 'Little change';
    if (direction) {
      const good = (direction > 0) === goalUp;
      tone = good ? 'good' : 'bad';
      label = direction > 0 ? 'Rising' : 'Falling';
    }
    text = `${label} · 12-mo ${fmtPct(comparison.pct)}`;
  }
  return `<span class="verdict verdict-${tone}" title="${title}">${text}</span>`;
}

export function previousPeriodChips(series, months, end, goalUp = false) {
  const horizons = [['1 mo', 1], ['3 mo', 3], ['1 yr', 12]];
  const chips = horizons.map(([label, n]) => {
    const comparison = periodComparison(series, end, n);
    const pct = comparison?.pct;
    const direction = smallComparison(comparison?.cur, comparison?.prior) ? 0 : trendDirection(pct);
    const tone = !direction ? 'flat' : (direction > 0) === goalUp ? 'good' : 'bad';
    return `<span class="chip delta-${tone}" title="${comparisonTitle(months, end, n, comparison)}">
      <span class="chip__h">${label}</span> ${displayChange(comparison)}</span>`;
  });
  return `<span class="period-changes"><span class="change-label">Compared with the previous period</span>
    <span class="scard__chips">${chips.join('')}</span></span>`;
}

export const ratingMethod = `<h3>How the 12-month rating works</h3>
  <p>The rating compares the 12 months ending in the month on the card with the previous 12 months.
    A change of less than ${TREND_THRESHOLD * 100}% in either direction counts as “Little change.”
    The rating uses the counts before rounding. If either year has fewer than ${MIN_COMPARISON_COUNT} records, the card shows both counts without a rating.</p>`;
