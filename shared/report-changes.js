import { period, shiftDay, shiftMonth, reconcile } from './locations.js';

// These four districts track an additional local measure on the property crime card.
export const DISTRICT_KR3 = {
  Northern: { signal: 'fraud', label: 'Fraud reports' },
  Central: { signal: 'dog_bites', label: 'Dog bites' },
  Mission: { signal: 'street_robbery', label: 'Street robbery' },
  Tenderloin: { signal: 'dog_bites', label: 'Dog bites' },
};

const EMERGING_SIGNALS = new Set(Object.values(DISTRICT_KR3).map(kr => kr.signal));
export const TWO_WK_MIN_BASE = 20;
const lengths = ['2 wk', '1 mo', '3 mo'];
export const yearNote = `The 2-week figure compares the same weekdays 52 weeks apart. A ~ marks fewer than ${TWO_WK_MIN_BASE} reports in the earlier two weeks. The 1-month and 3-month figures compare the same months a year apart.`;
const dates = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
});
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

function seriesFor(signal, district, weekly) {
  const series = weekly ? signal.series_weekly : signal.series;
  const city = weekly ? signal.citywide_weekly : signal.citywide;
  const row = series?.[district] ?? (district === 'Citywide' ? city : null);
  return row?.reported ?? row;
}

function total(series, start, size) {
  if (!series || start < 0 || start + size > series.length) return null;
  return series.slice(start, start + size).reduce((sum, n) => sum + n, 0);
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
    const pct = prior && now != null ? Math.round(((now - prior) / prior) * 100) : null;
    const low = i === 0 && pct != null && prior < TWO_WK_MIN_BASE;
    const arrow = pct > 0 ? '↑' : pct < 0 ? '↓' : '→';
    const text = pct == null ? '—' : `${low ? '~' : ''}${arrow}${Math.abs(pct)}%`;
    const count = (n, range) => `${spanLabel(range)} · ${n?.toLocaleString('en-US') ?? '—'}`;
    const title = `${count(now, ranges[2 * i])} compared with ${count(prior, ranges[2 * i + 1])}`
      + (low ? `. Fewer than ${TWO_WK_MIN_BASE} reports a year ago, so a small change can look large.` : '')
      + (prior === 0 ? '. No percentage change is available because the earlier count was zero.' : '');
    const goalUp = signal?.goal === 'up';
    const tone = !pct ? 'nodata' : (pct > 0) === goalUp ? 'good' : 'bad';
    return { length, text, title, tone, low, now, prior };
  });
}

export function yearTags(data, locations, key, district, filter) {
  const changes = yearChanges(data, locations, key, district, filter);
  const tags = changes.map(({ length, text, title, tone, low }) =>
    `<span class="year-tag year-tag--${tone}${low ? ' year-tag--low' : ''}" title="${title}">
      ${length} <strong>${text}</strong></span>`).join('');
  return `<span class="year-changes" data-signal="${key}">
    <span class="change-label">Compared with last year</span>
    <span class="year-tags">${tags}</span>
  </span>`;
}

// Include the dates behind the tags in each card's source disclosure without repeating periods.
export function withYearRanges(ranges, data, key) {
  return [...new Map([...ranges, ...yearRanges(data, key)].map(span => [span.join('/'), span])).values()];
}
