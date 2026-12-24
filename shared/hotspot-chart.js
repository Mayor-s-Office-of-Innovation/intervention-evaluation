import { prettyMonth } from './rollup.js';
import { describeChange } from './percent-change.js';
import { DISTRICTS, isCitywide } from './districts.js';
import { coverage, period, placeCoverage } from './locations.js';
import { countsDownload } from './map-counts.js';

function dates(months, { lo, hi }) {
  const start = prettyMonth(months[lo]), end = prettyMonth(months[hi]);
  return (start.slice(4) === end.slice(4) ? start.slice(0, 3) : start) + '–' + end;
}

export function periodSummary(cell, { months, win, base }) {
  function row(key, range, rate) {
    const count = cell.displaySeries.slice(range.lo, range.hi + 1).reduce((sum, n) => sum + n, 0);
    return `<tr class="series-${key}">
      <th scope="row"><i aria-hidden="true"></i>${dates(months, range)}</th>
      <td>${count.toLocaleString('en-US')}</td>
      <td><strong class="${key}-rate">${rate.toFixed(1)}/mo</strong></td>
    </tr>`;
  }
  return `<table class="block-rates" aria-label="Reports in the selected and earlier periods">
    <thead><tr><th scope="col">Period</th><th scope="col">Reports</th><th scope="col">Average</th></tr></thead>
    <tbody>${row('selected', win, cell.nowRate)}${row('comparison', base, cell.preRate)}</tbody>
  </table>`;
}

// Use the same filtered monthly arrays as the classifier, including on a
// citywide map where each block is compared with its own district.
export function hotspotCoverage(map, locations, signal, district, periods, hours, districtMonthly, measure) {
  const { months, win, base } = periods;
  const notes = placeCoverage(map, coverage(locations, signal, district,
    [period(...periods.selected), period(...periods.comparison)], hours, 'Block map inputs',
    'These counts include all reports before applying the hotspot thresholds. Individual details use source coordinates.',
    { breakdown: '<div class="hotspot-comparison"></div>' }));
  const host = notes.querySelector('.hotspot-comparison');
  const areas = isCitywide(district) ? DISTRICTS : [district];
  const summarize = (series, range) => {
    const { lo, hi } = range;
    const total = series.slice(lo, hi + 1).reduce((sum, n) => sum + n, 0);
    const rate = total / (hi - lo + 1);
    return { rate, cell: `<td data-label="${dates(months, range)}"><span>${total.toLocaleString('en-US')}<small>${rate.toFixed(1)}/mo</small></span></td>` };
  };
  function row(label, series) {
    const earlier = summarize(series, base), selected = summarize(series, win);
    const change = describeChange(earlier.rate, selected.rate);
    return `<tr><th scope="row">${label}</th>${earlier.cell}${selected.cell}
      <td data-label="Change">${change[0].toUpperCase() + change.slice(1)}</td></tr>`;
  }
  function show(cell, popup) {
    const districts = cell ? [cell.district] : areas;
    host.innerHTML = `<div class="figure-wrap"><table class="figure-counts">
      <caption>Reports and monthly averages</caption>
      <thead><tr><th scope="col">Location</th><th scope="col">${dates(months, base)}</th>
        <th scope="col">${dates(months, win)}</th><th scope="col">Change</th></tr></thead>
      <tbody>${cell ? row('', cell.displaySeries) : ''}
        ${districts.map(d => row(d, districtMonthly[d])).join('')}</tbody></table></div>
      <p>Change compares monthly averages before rounding.
        ${cell ? 'The second row covers the entire district, including this block.' : 'Select a dot to compare that block with its district.'}</p>`;
    if (!cell) return;
    host.querySelector('tbody th').textContent = cell.name || 'Selected block';
    const filter = hours instanceof Set ? [...hours].join(' + ') : hours === 'both' ? 'All hours' : hours;
    const rows = () => {
      const result = [['Snapshot', 'Measure', 'District', 'Block ID', 'Near', 'Hours', 'Period', 'Month',
        'Block reports', 'Of which estimated', 'District reports']];
      for (const [label, range] of [['Earlier', base], ['Selected', win]]) {
        for (let i = range.lo; i <= range.hi; i++) {
          result.push([locations.generated, measure, cell.district, cell.grid, cell.name, filter, label, months[i],
            cell.displaySeries[i], cell.estimatedByMonth?.[i] ?? 0, districtMonthly[cell.district][i]]);
        }
      }
      return result;
    };
    const download = () => countsDownload('Download monthly counts',
      `${signal}-${cell.district}-${months[win.lo]}-${months[win.hi]}`, rows);
    host.append(download());
    popup.querySelector('.block-download').replaceChildren(download());
  }
  show();
  return show;
}

export function blockChange(cell, { win, base }, district) {
  const { preRate, nowRate, districtPreRate, districtNowRate } = cell;
  const local = describeChange(preRate, nowRate);
  const districtChange = describeChange(districtPreRate, districtNowRate);
  const join = Math.sign(nowRate - preRate) === Math.sign(districtNowRate - districtPreRate) ? 'and' : 'while';
  if (win.hi - win.lo !== base.hi - base.lo) {
    return `The monthly average ${local} at this location ${join} ${districtChange} across ${district} district.`;
  }
  return `Reports ${local} at this location ${join} reports across ${district} district ${districtChange}.`;
}

// Align by month within each period. Both lines use the same spacing and
// count scale. A shorter series stops at its last observed month.
export function monthlyChart(series, { months, win, base }, width) {
  const selected = series.slice(win.lo, win.hi + 1);
  const earlier = series.slice(base.lo, base.hi + 1);
  const n = Math.max(selected.length, earlier.length);
  const maximum = Math.max(1, ...selected, ...earlier);
  const ticks = [...new Set([0, Math.round(maximum / 2), maximum])];
  const start = maximum >= 100 ? 33 : 25;
  const end = width - (n > 12 ? 23 : 17);
  const step = (end - start) / (n - 1);
  const x = i => +(start + i * step).toFixed(2);
  const y = v => +(77 - 66 * v / maximum).toFixed(2);
  const grid = ticks.map(v =>
    `<line x1="${start - 5}" x2="${end + 5}" y1="${y(v)}" y2="${y(v)}"/>
     <text x="${start - 9}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('');
  const line = (values, key) => {
    const points = values.map((v,i) => `${x(i)},${y(v)}`).join(' ');
    return `<polyline class="series-${key}" points="${points}"/>`;
  };
  // The open ring stays visible when the selected point has the same value.
  function dots(values, key, radius) {
    return values.map((v,i) =>
      `<circle class="series-${key}" cx="${x(i)}" cy="${y(v)}" r="${radius}"/>`).join('');
  }
  const ring = Math.min(4.3, step * .3);
  const stride = Math.ceil((n > 12 ? 48 : 30) / step);
  const rows = [[selected, win, 'selected', 95], [earlier, base, 'comparison', 110]];
  const columns = Array.from({ length: n }, (_, i) => {
    const names = [], axis = [];
    for (const [values, range, key, row] of rows) {
      if (i >= values.length) continue;
      const date = prettyMonth(months[range.lo + i]);
      names.push(`${date} · ${values[i]}`);
      // Prefer the last month of each line over a nearby intermediate tick.
      const last = values.length - 1;
      if (!i || (i === last && last >= stride) || (i % stride === 0 && last - i >= stride)) {
        const caption = n > 12 ? `${date.slice(0, 3)} ’${date.slice(-2)}` : date.slice(0, 3);
        axis.push(`<text class="series-${key}" x="${x(i)}" y="${row}">${caption}</text>`);
      }
    }
    return axis.join('') + `<rect x="${x(i) - step/2}" width="${step}" y="0" height="114" fill="transparent">
      <title>${names.join(' / ')}</title></rect>`;
  }).join('');
  const describe = (range, values) => `${dates(months, range)}, ${values.join(', ')}`;
  return `<svg class="spark" viewBox="0 0 ${width} 116" role="img" aria-label="Monthly reports in order. ${describe(win, selected)}. ${describe(base, earlier)}.">
    <g class="spark-grid">${grid}</g>
    ${line(selected, 'selected')}${line(earlier, 'comparison')}
    ${dots(earlier, 'comparison', ring)}${dots(selected, 'selected', ring * .6)}
    <g text-anchor="middle">${columns}</g>
  </svg>`;
}
