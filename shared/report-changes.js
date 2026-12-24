import { period, shiftDay, shiftMonth, reconcile } from './locations.js';
import { changeMagnitude } from './percent-change.js';

// These four districts track an additional local measure on the property crime card.
export const DISTRICT_KR3 = {
  Northern: { signal: 'fraud', label: 'Fraud reports' },
  Central: { signal: 'dog_bites', label: 'Dog bites' },
  Mission: { signal: 'street_robbery', label: 'Street robbery' },
  Tenderloin: { signal: 'dog_bites', label: 'Dog bites' },
};

const EMERGING_SIGNALS = new Set(Object.values(DISTRICT_KR3).map(kr => kr.signal));
export const MIN_COMPARISON_COUNT = 20;
export const comparisonNote = `A ~ marks a percentage based on fewer than ${MIN_COMPARISON_COUNT} records a year earlier. A small change can look large. When the earlier count was zero, the two counts appear instead of a percentage. A dash means a count is unavailable.`;
export const fraudNote = 'Fraud reports can appear months after the incident. Both counts can change, so the comparison shows the counts without a percentage.';
const lengths = ['2 wk', '1 mo', '3 mo'];
export const yearNote = `The 2-week figure compares the same weekdays 52 weeks apart. The 1-month and 3-month figures compare the same months a year apart. ${comparisonNote}`;
const dates = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
});
const monthName = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' });
const spanLabel = ([start, end]) => dates.formatRange(new Date(start), new Date(shiftDay(end, -1)));

export function allowsForLateReports(data, key) {
  return data.signals[key]?.settles ?? !!data.latest_settled_month;
}

// The emerging indicators retain the trailing 14 days ending at the two-month settlement boundary.
export function yearRanges(data, key) {
  const lag = allowsForLateReports(data, key);
  const emerging = EMERGING_SIGNALS.has(key);
  const month = emerging ? shiftMonth(data.generated.slice(0, 7), -3)
    : lag ? data.latest_settled_month : data.latest_complete_month;
  const end = emerging ? shiftMonth(month, 1) + '-01'
    : shiftDay(lag ? data.latest_settled_week : data.latest_complete_week, 7);
  const prior = shiftMonth(month, -12);
  return [
    [shiftDay(end, -14), end], [shiftDay(end, -378), shiftDay(end, -364)],
    period(month), period(prior),
    period(shiftMonth(month, -2), month), period(shiftMonth(prior, -2), prior),
  ];
}

// The weekly cutoff can be weeks away from the end of the calendar comparisons.
// Use the same exclusive endpoints as the counts, including over New Year's.
export function periodLabel([start, end], weekly) {
  const first = new Date(start), last = new Date(shiftDay(end, -1));
  const y = first.getUTCFullYear(), z = last.getUTCFullYear();
  const year = y === z ? String(y) : `${y}–${String(z).slice(-2)}`;
  const a = monthName.format(first), b = monthName.format(last);
  const label = weekly ? `${a} ${first.getUTCDate()}–${a === b ? '' : b + ' '}${last.getUTCDate()}`
    : a === b ? a : `${a}–${b}`;
  return { label, year, full: `${label}${weekly ? ',' : ''} ${year}` };
}

export function comparisonDates(data, key) {
  const [weeks, , month, , quarter] = yearRanges(data, key);
  return [periodLabel(weeks, true), periodLabel(month), periodLabel(quarter)];
}

export function isSmallCount(prior) {
  return prior > 0 && prior < MIN_COMPARISON_COUNT;
}

// The homepage and local measures show just the comparison periods. The full
// time series on a theft scorecard can also have revisions to older months.
export function reportRevisions(data, key, district, fullHistory = false) {
  const flags = data?.revisions?.flags;
  if (!flags?.length) return [];
  const matching = flags.filter(f => f.key === key && f.district === district);
  if (fullHistory || !matching.length) return matching;
  const ranges = yearRanges(data, key);
  const ends = {
    fortnight: shiftDay(ranges[0][1], -1),
    month: ranges[2][0].slice(0, 7),
    quarter: shiftDay(ranges[4][1], -1),
  };
  return matching.filter(f => f.period === 'count'
    ? ranges.slice(4).some(([start, end]) => f.date + '-01' >= start && f.date + '-01' < end)
    : ends[f.period] === f.date);
}

function seriesFor(signal, district, weekly) {
  const series = weekly ? signal.series_weekly : signal.series;
  const city = weekly ? signal.citywide_weekly : signal.citywide;
  const row = series?.[district] ?? (district === 'Citywide' ? city : null);
  return row?.reported ?? row;
}

function total(series, start, size) {
  if (!series || start < 0 || start + size > series.length) return null;
  const values = series.slice(start, start + size);
  return values.every(Number.isFinite) ? values.reduce((sum, n) => sum + n, 0) : null;
}

export function yearChanges(data, locations, key, district, filter = 'both') {
  if (!data) return null;
  const signal = data.groups?.[key] ?? data.signals[key];
  const daily = EMERGING_SIGNALS.has(key) || filter !== 'both';
  if (daily ? !locations : !signal) return null;
  const ranges = yearRanges(data, key);
  const counts = ranges.map((range, i) => {
    // Weekly aggregates have no day/night split. The daily location counts retain that detail.
    if (daily) return reconcile(locations, key, district, range, filter).count;
    if (i < 2) {
      // The dashboard stores grouped monthly totals, but weekly counts live on the call types.
      const start = data.weeks.indexOf(range[0]);
      const parts = (signal.members ?? [key]).map(k =>
        total(seriesFor(data.signals[k], district, true), start, 2));
      return parts.includes(null) ? null : parts.reduce((sum, n) => sum + n, 0);
    }
    const start = data.months.indexOf(range[0].slice(0, 7));
    return total(seriesFor(signal, district, false), start, i < 4 ? 1 : 3);
  });

  return lengths.map((length, i) => {
    const now = counts[2 * i], prior = counts[2 * i + 1];
    const count = (n, range) => `${spanLabel(range)} · ${n?.toLocaleString('en-US') ?? '—'}`;
    const pair = `${count(now, ranges[2 * i])} compared with ${count(prior, ranges[2 * i + 1])}`;
    const base = { length, now, prior, low: false, tone: 'nodata' };
    if (now == null || prior == null) {
      return { ...base, text: '—', title: pair + '. A count is unavailable.' };
    }
    if (key === 'fraud' || prior === 0) {
      const title = pair + (prior === 0 ? '. The earlier count was zero, so there is no percentage change to calculate.' : '');
      return { ...base, text: `${now} vs ${prior}`, title, showCounts: true, provisional: key === 'fraud' };
    }
    const pct = (now - prior) / prior;
    const low = isSmallCount(prior);
    const arrow = pct > 0 ? '↑' : pct < 0 ? '↓' : '→';
    const text = `${low ? '~' : ''}${arrow}${changeMagnitude(pct)}`;
    const title = pair
      + (low ? `. Fewer than ${MIN_COMPARISON_COUNT} records a year ago, so a small change can look large.` : '');
    const goalUp = signal?.goal === 'up';
    const tone = !pct ? 'nodata' : (pct > 0) === goalUp ? 'good' : 'bad';
    return { length, text, title, tone, low, now, prior };
  });
}

export function yearTags(data, locations, key, district, filter) {
  const changes = yearChanges(data, locations, key, district, filter);
  const periods = comparisonDates(data, key);
  const heading = key === 'fraud'
    ? `Provisional counts through ${periods[1].full} compared with last year`
    : 'Compared with last year';
  const tags = changes.map(({ length, text, title, tone, low }) =>
    `<span class="year-tag year-tag--${tone}${low ? ' year-tag--low' : ''}" title="${title}">
      ${length} <strong>${text}</strong></span>`).join('');
  return `<span class="year-changes" data-signal="${key}">
    <span class="change-label">${heading}</span>
    <span class="year-tags">${tags}</span>
    <span class="comparison-dates">${periods.map(({ full }) => `<span>${full}</span>`).join('')}</span>
  </span>`;
}

// Include the dates behind the tags in each card's source disclosure without repeating periods.
export function withYearRanges(ranges, data, key) {
  return [...new Map([...ranges, ...yearRanges(data, key)].map(span => [span.join('/'), span])).values()];
}
