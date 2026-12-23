import { prettyMonth } from './rollup.js';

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

function describeChange(before, after) {
  if (before === after) return 'held steady';
  if (before === 0) return 'rose from zero';
  const verb = after > before ? 'increased' : 'fell';
  const percent = Math.abs(Math.round((after / before - 1) * 100));
  if (!percent) return `${verb} by less than 1%`;
  if (percent === 100 && after > 0 && after < before) return 'fell by more than 99%';
  return `${verb} ${percent}%`;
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
