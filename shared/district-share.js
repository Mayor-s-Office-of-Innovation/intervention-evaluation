import { smallComparison } from './percent-change.js';
import { prettyMonth } from './rollup.js';
import { coverage, period, placeCoverage } from './locations.js';

// Both shares stop at the evaluated month. Pool the counts first so each report
// has the same weight even when citywide volume varies from month to month.
export function districtShares(months, local, city, end, length = 1) {
  function row(start) {
    const sum = series => series.slice(start, end + 1).reduce((a, b) => a + b, 0);
    const count = sum(local), total = sum(city);
    return { from: months[start], to: months[end], count, total,
      percent: total ? Math.round(count / total * 100) : null };
  }
  return { recent: end >= length - 1 ? row(end - length + 1) : null, history: row(0) };
}

export const sharePercent = row => row?.percent == null ? '—' : row.count > 0 && !row.percent ? '<1%' : row.percent + '%';

const fmt = n => n.toLocaleString('en-US');
export function shareTable(district, { recent, history }) {
  const rows = [recent, history].filter(Boolean).map(row => {
    const dates = (row.from === row.to ? '' : prettyMonth(row.from) + '–') + prettyMonth(row.to);
    return `<tr><th scope="row">${dates}</th><td data-label="District">${fmt(row.count)}</td>
      <td data-label="Citywide">${fmt(row.total)}</td><td data-label="Share">${sharePercent(row)}</td></tr>`;
  });
  return `<div class="figure-wrap"><table class="figure-counts district-share">
    <caption>${district} district’s share of the citywide total</caption>
    <thead><tr><th scope="col">Period</th><th scope="col">District</th>
      <th scope="col">Citywide</th><th scope="col">Share</th></tr></thead>
    <tbody>${rows.join('')}</tbody></table></div>
    <p>Divide the district count by the citywide count for the same dates. Both counts include only reports assigned to a district.</p>`;
}

const longMonth = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
export function shareSummary(district, { recent, history }, noun) {
  const month = longMonth.format(new Date(recent.to + '-01'));
  const start = longMonth.format(new Date(history.from + '-01'));
  const portion = smallComparison(recent.count, recent.total)
    ? `${fmt(recent.count)} of ${fmt(recent.total)}` : `${sharePercent(recent)} of`;
  const sentence = recent.total
    ? `${district} accounted for <strong>${portion}</strong> citywide ${noun} in ${month},
       compared with <strong>${sharePercent(history)}</strong> since ${start}.`
    : `There were no ${noun} citywide in ${month}.`;
  return `<span class="cw__share">${sentence} <a href="#chart-calculation">See counts</a></span>`;
}

// Keep the chart's selected window first. Include source links for the share
// periods even when the map is set to a different window.
export function chartCoverage(host, locations, key, district, periods, hours, label, overlay, shares) {
  const { win, months } = periods;
  const spans = [period(...periods.selected)];
  if (win.lo >= 12) spans.push(period(months[win.lo - 12], months[win.hi - 12]));
  if (shares) {
    for (const row of [shares.recent, shares.history]) {
      const span = period(row.from, row.to);
      if (!spans.some(([a,b]) => a === span[0] && b === span[1])) spans.push(span);
    }
  }
  const breakdown = shares ? shareTable(district, shares) + overlay.method : '';
  placeCoverage(host, coverage(locations, key, district, spans, hours, label, '',
    { id: 'chart-calculation', breakdown }));
}
