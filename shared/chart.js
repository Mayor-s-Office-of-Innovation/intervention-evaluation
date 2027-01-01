// ──────────────────────────────────────────────────────────────────────
// Hand-rolled SVG chart, styled to the root tool's look.
// Monthly bars for the focused series + optional overlay lines:
//   • trailing-12-month average  (the de-seasonalized "larger trend")
//   • prior-year ghost           (same-season comparison)
//   • citywide, scaled to shape  (does this district track the city?)
// Plus a dashed break marker (e.g. the 2025-06 category reroute) and a faint
// bar for the current partial month. Pure consumer of arrays aligned to `months`.
// ──────────────────────────────────────────────────────────────────────

import { isCitywide } from './districts.js';

function niceStep(rough) {
  const pow = Math.pow(10, Math.floor(Math.log10(rough)));
  const n = rough / pow;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return step * pow;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTH_ABBR = MONTHS.map(name => name.slice(0, 3));
const fmt = n => n.toLocaleString('en-US');

// The bars cover the entire chart. Only the highlighted dates apply to the map.
export function monthlyChartLabel(measure, area, hours, months) {
  const scope = isCitywide(area) ? area : `${area} district`;
  const time = hours === 'day' ? 'day only' : hours === 'night' ? 'night only' : 'all hours';
  return `${measure} by month, ${scope}, ${time}, ${labelLong(months[0], true)} to ${labelLong(months.at(-1), true)}`;
}

// Keep the fixed set of measure buttons mounted when the chart changes.
export function updateChartSelector(host, options, selected, onSelect) {
  if (!host.childElementCount) {
    for (const [key, label] of options) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'seg';
      button.dataset.f = key;
      button.textContent = label;
      button.addEventListener('click', () => onSelect(key));
      host.append(button);
    }
  }
  for (const button of host.children) {
    const active = button.dataset.f === selected;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  }
}

// Keep the source counts alongside the line. The map selection never changes the chart's scale.
export function citywideOverlay(district, values, counts) {
  const districtPeak = Math.max(...values), cityPeak = Math.max(...counts);
  const numerator = Math.max(1, districtPeak), denominator = Math.max(1, cityPeak);
  const factor = numerator / denominator;
  const zeroPeak = !districtPeak || !cityPeak;
  return {
    district, counts, scaled: counts.map(n => n * factor),
    note: zeroPeak
      ? 'The dotted line shows the citywide trend. The district has no records for the selected hours.'
      : 'The dotted citywide line is scaled to match the district’s highest monthly count so you can compare trends.',
    method: `<p class="citywide-scale"><strong>How the citywide line is drawn</strong><br>
      Across the full chart for the selected hours, the highest monthly count was ${fmt(districtPeak)} in ${district}
      and ${fmt(cityPeak)} citywide. ${zeroPeak ? 'The scale uses 1 for a peak of zero.' : ''}
      Each point on the dotted line is the citywide count for that month multiplied by
      <strong>${fmt(numerator)} ÷ ${fmt(denominator)}</strong>. Open Monthly data for the actual counts.</p>`,
  };
}

const labelFor = ym => {
  const [y, m] = ym.split('-').map(Number);
  return m === 1 ? String(y) : MONTH_ABBR[m - 1];
};

// Leave room for four-digit years and keep ticks on the same months each year.
function monthLabelStep(count, innerW) {
  const capacity = Math.max(1, Math.min(14, Math.floor(innerW / 44)));
  const step = Math.ceil(count / capacity);
  return [1, 2, 3, 4, 6, 12].find(n => n >= step) ?? 12 * Math.ceil(step / 12);
}

// Use unscaled values and the same cutoff as the plotted lines. Keep the
// disclosure and its scroll container mounted across filter and width changes.
export function monthlyTable(table, caption, months, columns, status) {
  table.replaceChildren();
  table.createCaption().textContent = caption;
  const heading = (row, label, scope) => {
    const th = document.createElement('th');
    th.scope = scope;
    th.textContent = label;
    row.append(th);
  };
  const head = table.createTHead().insertRow();
  heading(head, 'Month', 'col');
  for (const { label } of columns) heading(head, label, 'col');
  const body = table.createTBody();
  months.forEach((month, i) => {
    const row = body.insertRow();
    heading(row, labelLong(month, true) + status(i), 'row');
    for (const { values } of columns) {
      row.insertCell().textContent = values[i] == null ? 'N/A' : fmt(values[i]);
    }
  });
}

function settledEnd({ months, partialIdx, unsettledFromIdx }) {
  return Math.min(months.length, ...[partialIdx, unsettledFromIdx]
    .filter(i => Number.isInteger(i) && i >= 0));
}

export function renderChart(host, model) {
  if (host._chartRO) host._chartRO.disconnect();
  if (model.table) {
    const { months, values, overlays: { trend, priorYear, citywide }, partialIdx, chartLabel } = model;
    const end = settledEnd(model);
    const columns = [{ label: citywide?.district || 'Monthly count', values }];
    if (priorYear) columns.push({ label: 'A year earlier', values: priorYear.slice(0, end) });
    if (trend) columns.push({ label: '12-month average', values: trend.slice(0, end) });
    if (citywide) columns.push({ label: 'Citywide', values: citywide.counts });
    monthlyTable(model.table, chartLabel, months, columns,
      i => i === partialIdx ? ' (partial)' : i >= end ? ' (still settling)' : '');
  }
  // ResizeObserver fires on first observation and on height-only changes.
  // Replacing the SVG on those callbacks discards the user's active hover.
  let width = host.clientWidth;
  paint(host, model);
  const ro = new ResizeObserver(() => {
    if (width === host.clientWidth) return;
    width = host.clientWidth;
    paint(host, model);
  });
  ro.observe(host);
  host._chartRO = ro;
}

function linePath(values, x, y, band, yMax) {
  // Build path segments, breaking on nulls. x positions at band centre.
  let d = '', pen = false;
  values.forEach((v, i) => {
    if (v == null) { pen = false; return; }
    const px = x(i) + band / 2;
    const py = y(Math.min(v, yMax));
    d += `${pen ? 'L' : 'M'}${px.toFixed(1)} ${py.toFixed(1)} `;
    pen = true;
  });
  return d.trim();
}

function paint(host, model) {
  const { months, values, partialIdx, unsettledFromIdx, overlays = {}, breaks = [], noun = 'report',
          window: win, onBrush, minSel = 0, maxSel, minWin = 3 } = model;
  // Small multiples share a scale and use a caption in place of a repeated legend.
  const { compact = false, scaleMax = 0, chartLabel } = model;
  const scale = Math.max(1, parseFloat(getComputedStyle(document.documentElement).fontSize) / 16);
  const W = Math.max(compact ? 220 : 320, host.clientWidth || 900);
  const H = (compact ? 128 : 340) + 48 * (scale - 1);
  const M = compact ? { top: 9, right: 14, bottom: 24, left: 36 }
                    : { top: 18, right: 16, bottom: 42, left: 44 };
  for (const side in M) M[side] *= scale;
  const innerW = W - M.left - M.right;
  const innerH = H - M.top - M.bottom;
  if (!months.length) { host.innerHTML = ''; return; }

  // y-axis from bars + any visible overlay lines (so lines don't clip)
  const { citywide } = overlays;
  // Keep provisional counts visible as bars. All comparison lines end at
  // the same full, settled month so the last point has a comparable base.
  const end = settledEnd(model);
  const lines = [
    ['line-prioryear', overlays.priorYear],
    ['line-citywide', citywide?.scaled],
    ['line-trend', overlays.trend],
  ].filter(([, vals]) => vals).map(([cls, vals]) => [cls, vals.slice(0, end)]);
  const lineVals = lines.flatMap(([, vals]) => vals).filter(v => v != null);
  const maxN = Math.max(1, scaleMax, ...values, ...lineVals);
  const step = compact ? Math.max(1, niceStep(maxN / 5)) : niceStep(maxN / 4);
  const yMax = Math.ceil(maxN / step) * step;
  const yTicks = [];
  for (let v = 0; v <= yMax; v += step) yTicks.push(v);

  const band = innerW / months.length;
  const barW = Math.max(1, Math.min(band * 0.7, 40));
  const labelStep = monthLabelStep(months.length, innerW / scale);
  const x = i => M.left + i * band;
  const y = v => M.top + innerH - (v / yMax) * innerH;
  const idxOfMonth = ym => months.indexOf(ym);

  const parts = [];

  // active time window band (cards + map summarise this span)
  const hasWin = win && Number.isInteger(win.lo) && Number.isInteger(win.hi);
  if (hasWin) {
    const wx = x(win.lo);
    const wW = x(win.hi + 1) - wx;
    parts.push(`<rect class="chart-window" data-brush="band" x="${wx.toFixed(1)}" y="${M.top}" width="${Math.max(0, wW).toFixed(1)}" height="${innerH}"/>`);
    parts.push(`<line class="chart-window-edge" x1="${wx.toFixed(1)}" y1="${M.top}" x2="${wx.toFixed(1)}" y2="${M.top + innerH}"/>`);
    parts.push(`<line class="chart-window-edge" x1="${(wx + wW).toFixed(1)}" y1="${M.top}" x2="${(wx + wW).toFixed(1)}" y2="${M.top + innerH}"/>`);
  }

  parts.push('<g class="chart-grid">');
  for (const v of yTicks) parts.push(`<line x1="${M.left}" y1="${y(v)}" x2="${M.left + innerW}" y2="${y(v)}"/>`);
  parts.push('</g><g class="chart-axis">');
  for (const v of yTicks) parts.push(`<text x="${M.left - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`);
  months.forEach((ym, i) => {
    if (i % labelStep === 0) parts.push(`<text x="${x(i) + band / 2}" y="${M.top + innerH + 16 * scale}" text-anchor="middle">${labelFor(ym)}</text>`);
  });
  parts.push('</g>');

  // "still settling" band — recent report-approval-lag months for arrest signals (drawn behind bars)
  const hasUnsettled = Number.isInteger(unsettledFromIdx) && unsettledFromIdx < months.length;
  if (hasUnsettled) {
    const ux = x(unsettledFromIdx);
    parts.push(`<rect class="chart-unsettled" x="${ux.toFixed(1)}" y="${M.top}" width="${Math.max(0, M.left + innerW - ux).toFixed(1)}" height="${innerH}"/>`);
    parts.push(`<text class="chart-unsettled-label" x="${M.left + innerW}" y="${M.top - 5}" text-anchor="end">still settling</text>`);
  }

  // bars (current partial month faint; bars outside the active window dimmed)
  values.forEach((v, i) => {
    const bx = x(i) + (band - barW) / 2;
    const by = y(v);
    const bh = M.top + innerH - by;
    let cls = 'chart-bar';
    // D6: bars stay fully lit (the band conveys the selection); only partial/unsettled months fade.
    if (i === partialIdx || (hasUnsettled && i >= unsettledFromIdx)) cls += ' chart-bar--partial';
    parts.push(`<rect class="${cls}" x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(0, bh).toFixed(1)}" rx="1.5"/>`);
  });

  // overlay lines — each gets a white/surface "casing" underneath so it stays
  // legible over the bars (including coloured district bars). Trend drawn last (on top).
  const linePaths = lines.map(([cls, vals]) => [cls, linePath(vals, x, y, band, yMax)]);
  for (const [, d] of linePaths) parts.push(`<path class="line-casing" d="${d}"/>`);
  for (const [cls, d] of linePaths) parts.push(`<path class="${cls}" d="${d}"/>`);

  // break markers (only those within the axis)
  for (const b of breaks) {
    const bi = idxOfMonth(b.month);
    if (bi < 0) continue;
    const bx = x(bi);
    parts.push(`<line class="chart-break" x1="${bx}" y1="${M.top}" x2="${bx}" y2="${M.top + innerH}"/>`);
    const anchor = bi > months.length * 0.55 ? 'end' : 'start';
    const dx = anchor === 'end' ? -6 : 6;
    parts.push(`<text class="chart-break-label" x="${bx + dx}" y="${M.top + 12}" text-anchor="${anchor}">${b.label || 'data break'}</text>`);
  }

  // invisible hover hit areas
  months.forEach((ym, i) => {
    parts.push(`<rect data-i="${i}" x="${x(i)}" y="${M.top}" width="${band}" height="${innerH}" fill="transparent"/>`);
  });

  // brush handles — drawn LAST so they sit above the hit areas and stay grabbable (interactive only)
  if (onBrush && hasWin) {
    for (const [edge, ex] of [['lo', x(win.lo)], ['hi', x(win.hi + 1)]]) {
      parts.push(`<rect class="chart-handle" data-brush="${edge}" x="${(ex - 5).toFixed(1)}" y="${M.top}" width="10" height="${innerH}"/>`);
      parts.push(`<line class="chart-handle-grip" data-brush="${edge}" x1="${ex.toFixed(1)}" y1="${(M.top + innerH / 2 - 7).toFixed(1)}" x2="${ex.toFixed(1)}" y2="${(M.top + innerH / 2 + 7).toFixed(1)}"/>`);
    }
  }

  // legend — only the series actually drawn (bars + whichever overlay lines exist).
  // Swatches reuse the chart's stroke/fill classes so colour + dash pattern match exactly.
  const legend = [['bar', `Monthly ${noun}s`]];
  if (end < months.length) legend.push(['partial', hasUnsettled ? 'Partial or still settling' : 'Partial month']);
  if (overlays.trend) legend.push(['line-trend', '12-mo average (trend)']);
  if (overlays.priorYear) legend.push(['line-prioryear', 'A year earlier']);
  if (citywide) legend.push(['line-citywide', 'Citywide (scaled)']);
  const legendHTML = compact ? '' :
    `<div class="chart-legend">${legend.map(([k, lab]) =>
      `<span class="cl-item">${legendSwatch(k)}<span>${lab}</span></span>`).join('')}</div>`;

  host.innerHTML =
    `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img">${parts.join('')}</svg>` +
    legendHTML +
    (citywide ? `<small class="chart-scale-note repro-note">${citywide.note}</small>` : '') +
    `<div class="chart-tip" hidden></div>`;
  const svg = host.querySelector('svg');
  svg.setAttribute('aria-label', chartLabel || `Monthly ${noun}s`);
  const description = [];
  if (hasWin) description.push(`Highlighted for the map from ${labelLong(months[win.lo], true)} to ${labelLong(months[win.hi], true)}.`);
  if (hasUnsettled) description.push(`Counts from ${labelLong(months[unsettledFromIdx], true)} may still change.`);
  if (months[partialIdx]) description.push(`${labelLong(months[partialIdx], true)} is a partial month.`);
  if (description.length) svg.setAttribute('aria-description', description.join(' '));

  // At narrow widths a drag handle can cover a whole bar. Resolve its month
  // from the pointer position, using the same coordinates as the date selection.
  const monthAt = clientX => {
    const r = svg.getBoundingClientRect();
    const sx = (clientX - r.left) * (W / r.width);
    return Math.floor((sx - M.left) / band);
  };
  const tip = host.querySelector('.chart-tip');
  const bars = svg.querySelectorAll('.chart-bar');
  const count = v => `${fmt(v)} ${noun}${v === 1 ? '' : 's'}`;
  let shown;
  svg.addEventListener('mousemove', e => {
    if (e.buttons || !e.target.matches('rect[data-i], .chart-handle')) {
      tip.hidden = true;
      return;
    }
    const i = e.target.hasAttribute('data-i') ? +e.target.dataset.i : monthAt(e.clientX);
    if (i < 0 || i >= months.length) { tip.hidden = true; return; }
    if (shown === i && !tip.hidden) return;
    shown = i;
    const n = values[i], py = i < end ? overlays.priorYear?.[i] : null;
    const partial = i === partialIdx ? ' (partial)' : i >= end ? ' (still settling)' : '';
    const heading = `<strong>${labelLong(months[i], !!citywide)}${partial}</strong>`;
    tip.innerHTML = heading + (citywide
      ? `${citywide.district} · ${count(n)}` +
        (py != null ? `<br>A year earlier · ${count(py)}` : '') +
        `<br>Citywide · ${count(citywide.counts[i])}`
      : `${n} ${noun}${n === 1 ? '' : 's'}` + (py != null ? `<br>${py} a year earlier` : ''));
    tip.hidden = false;
    const bounds = host.getBoundingClientRect(), bar = bars[i].getBoundingClientRect();
    const center = bar.left - bounds.left + bar.width / 2;
    const half = tip.offsetWidth / 2;
    tip.style.left = `${Math.max(half, Math.min(bounds.width - half, center))}px`;
    tip.style.top = `${bar.top - bounds.top - 8}px`;
  });
  svg.addEventListener('mouseleave', () => { tip.hidden = true; });

  if (onBrush && hasWin)
    wireBrush(svg, { Mleft: M.left, band, monthAt, minSel,
                      maxSel: Number.isInteger(maxSel) ? maxSel : months.length - 1, minWin, onBrush, win, tip });
}

// ── chart-as-scrubber: drag across the plot to set a new window; drag an edge handle to nudge it.
// Updates the band/handles live (cheap DOM writes — no repaint); fires onBrush(lo,hi,committed).
function wireBrush(svg, geom) {
  const { Mleft, band, monthAt, minSel, maxSel, minWin, onBrush, tip } = geom;
  let win = { ...geom.win };
  const bandRect = svg.querySelector('[data-brush="band"]');
  const edges = svg.querySelectorAll('.chart-window-edge');
  const handle = e => svg.querySelector(`rect.chart-handle[data-brush="${e}"]`);
  const grip = e => svg.querySelector(`line.chart-handle-grip[data-brush="${e}"]`);
  const xOf = i => Mleft + i * band;
  const idxAt = clientX => Math.max(minSel, Math.min(maxSel, monthAt(clientX)));
  const redraw = () => {
    const wx = xOf(win.lo), ex = xOf(win.hi + 1);
    bandRect?.setAttribute('x', wx.toFixed(1));
    bandRect?.setAttribute('width', Math.max(0, ex - wx).toFixed(1));
    edges[0]?.setAttribute('x1', wx.toFixed(1)); edges[0]?.setAttribute('x2', wx.toFixed(1));
    edges[1]?.setAttribute('x1', ex.toFixed(1)); edges[1]?.setAttribute('x2', ex.toFixed(1));
    for (const [e, gx] of [['lo', wx], ['hi', ex]]) {
      handle(e)?.setAttribute('x', (gx - 5).toFixed(1));
      grip(e)?.setAttribute('x1', gx.toFixed(1)); grip(e)?.setAttribute('x2', gx.toFixed(1));
    }
  };
  let mode = null, anchor = 0;
  const onMove = e => {
    if (!mode) return;
    const i = idxAt(e.clientX);
    if (mode === 'lo') win = { lo: Math.min(i, win.hi), hi: win.hi };
    else if (mode === 'hi') win = { lo: win.lo, hi: Math.max(i, win.lo) };
    else win = { lo: Math.min(anchor, i), hi: Math.max(anchor, i) };
    if (win.hi - win.lo + 1 < minWin) {                  // enforce the min-window guard
      if (mode === 'lo' || win.lo + minWin - 1 > maxSel) {
        win.lo = Math.max(minSel, win.hi - minWin + 1);
      }
      win.hi = win.lo + minWin - 1;
    }
    redraw();
    onBrush(win.lo, win.hi, false);
  };
  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    if (mode) onBrush(win.lo, win.hi, true);             // commit → reclassify the map
    mode = null;
  };
  svg.addEventListener('pointerdown', e => {
    const t = e.target.getAttribute && e.target.getAttribute('data-brush');
    if (t === 'lo' || t === 'hi') { mode = t; anchor = t === 'lo' ? win.hi : win.lo; }
    else { mode = 'new'; anchor = idxAt(e.clientX); }
    if (tip) tip.hidden = true;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    onMove(e);
    e.preventDefault();
  });
}

// Tiny legend swatch: a bar pair for the focused series, or a mini line that
// reuses the matching stroke class (so dashes/colour stay in sync with the chart).
function legendSwatch(kind) {
  if (kind === 'partial')
    return '<svg class="cl-sw" viewBox="0 0 22 12" width="22" height="12" aria-hidden="true"><rect class="chart-bar chart-bar--partial" x="8" y="3" width="6" height="7" rx="1"/></svg>';
  if (kind === 'bar')
    return `<svg class="cl-sw" viewBox="0 0 22 12" width="22" height="12" aria-hidden="true">` +
      `<rect class="chart-bar" x="3" y="3" width="6" height="7" rx="1"/>` +
      `<rect class="chart-bar" x="13" y="5" width="6" height="5" rx="1"/></svg>`;
  return `<svg class="cl-sw" viewBox="0 0 22 12" width="22" height="12" aria-hidden="true">` +
    `<line class="${kind}" x1="1" y1="6" x2="21" y2="6"/></svg>`;
}

function labelLong(ym, full) {
  const [y, m] = ym.split('-').map(Number);
  return `${(full ? MONTHS : MONTH_ABBR)[m - 1]} ${y}`;
}
