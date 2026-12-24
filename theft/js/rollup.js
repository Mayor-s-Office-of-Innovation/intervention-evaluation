// ──────────────────────────────────────────────────────────────────────
// Metric math — pure functions over the monthly series in aggregates.json.
//
// Primary success metric = theft REPORTED BY BUSINESSES (../plan.md §3.5).
// The headline is the latest complete month, shown against three references
// (last month, same month a year earlier, the all-time monthly average) so a
// single number can't mislead, plus a de-noised 12-month-trend badge.
// Arrests are SECONDARY CONTEXT (below the chart), not a success target (D11).
// ──────────────────────────────────────────────────────────────────────

import { trendDirection, smallComparison, MIN_COMPARISON_COUNT } from '../../shared/percent-change.js';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function prettyMonth(ym) {
  const [y, m] = ym.split('-').map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}
export const shortMonth = prettyMonth;
export const monthIndex = (agg, ym) => agg.months.indexOf(ym);

/** Sum of the 12 months ending at idx (inclusive); null if <12 months available. */
export function trailing12Sum(series, idx) {
  if (idx < 11) return null;
  let s = 0;
  for (let i = idx - 11; i <= idx; i++) s += series[i] || 0;
  return s;
}
/** A full trailing-12mo line aligned to the months axis (null before month 12). */
export function trailing12Line(series) {
  return series.map((_, i) => trailing12Sum(series, i));
}

/** De-noised yearly trend: trailing-12mo total at idx vs the trailing-12mo total a year earlier. */
export function trailingYoY(series, idx) {
  const cur = trailing12Sum(series, idx);
  const prior = trailing12Sum(series, idx - 12);
  if (cur == null || prior == null) return { cur, prior: null, pct: null };
  return { cur, prior, pct: prior ? (cur - prior) / prior : null };
}

/** A single-month value at idx compared to a reference month at refIdx. */
export function compareMonth(series, idx, refIdx) {
  const cur = series[idx];
  if (refIdx < 0 || refIdx >= series.length) return { cur, ref: null, pct: null };
  const ref = series[refIdx];
  return { cur, ref, pct: ref ? (cur - ref) / ref : null };
}

/** Latest month vs the average of every complete month from the start through idx. */
export function compareToAverage(series, idx) {
  let s = 0;
  for (let i = 0; i <= idx; i++) s += series[i] || 0;
  const avg = (idx + 1) > 0 ? s / (idx + 1) : 0;
  const cur = series[idx];
  return { cur, avg, pct: s ? (cur * (idx + 1) - s) / s : null };
}

/** Per-metric coloring: business reports are good when DOWN. 'good' | 'bad' | 'flat'. */
export function reportTone(pct) {
  const s = trendDirection(pct);
  return s === 0 ? 'flat' : s < 0 ? 'good' : 'bad';
}

/** Headline verdict, based on the de-noised 12-month trend of reports. `noun` lets a non-merchant
 *  signal (e.g. vehicle theft, reported by owners not businesses) read correctly. */
export function annualRating(trend, noun) {
  return trend.prior != null && smallComparison(trend.cur, trend.prior)
    ? { tone: 'flat', label: 'Low counts', text: `At least one year had fewer than ${MIN_COMPARISON_COUNT} reports.` }
    : trendVerdict(trend.pct, noun);
}

export function trendVerdict(pct, noun = 'open theft reports') {
  if (pct == null) return { label: 'No comparison', tone: 'flat', text: 'No percentage change is available for these two years.' };
  const s = trendDirection(pct);
  const Noun = noun.charAt(0).toUpperCase() + noun.slice(1);
  if (s < 0) return { label: 'Falling', tone: 'good', text: `Fewer ${noun} over the past year.` };
  if (s > 0) return { label: 'Rising', tone: 'bad', text: `More ${noun} over the past year.` };
  return { label: 'Little change', tone: 'flat', text: `${Noun} changed little over the past year.` };
}
