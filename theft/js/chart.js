// Hand-rolled SVG multi-line chart (no chart lib).
// Draws monthly series as lines over the full months axis, with year gridlines,
// unsettled months shaded, and a small legend.

const NS = 'http://www.w3.org/2000/svg';
const el = (name, attrs = {}) => {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
};

/**
 * @param host        container element
 * @param months      ['2018-01', …]
 * @param lines       [{ values:[…], color, label, dashTailFrom?:idx, width? }]
 * @param opts        { label, unsettledFromIdx } — first open-report month still filling in (shaded)
 */
export function drawChart(host, months, lines, opts = {}) {
  host.replaceChildren();
  const scale = Math.max(1, parseFloat(getComputedStyle(document.documentElement).fontSize) / 16);
  const W = host.clientWidth || 680, H = 240 + 44 * (scale - 1);
  const m = { t: 18 * scale, r: 12 * scale, b: 26 * scale, l: 34 * scale };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const n = months.length;

  const allVals = lines.flatMap(l => l.values.filter(v => v != null));
  // The midpoint and upper gridline must both fall on whole report counts.
  const maxV = Math.max(2, 2 * Math.ceil(Math.max(...allVals) / 2));
  const x = i => m.l + (n <= 1 ? 0 : (i / (n - 1)) * iw);
  const y = v => m.t + ih - (v / maxV) * ih;

  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', height: H, role: 'img',
    'aria-label': opts.label || lines.map(ln => ln.label).join(', ') });

  // shade months still filling in (reporting lag) so they aren't read as a real drop
  if (opts.unsettledFromIdx != null && opts.unsettledFromIdx < n) {
    const x0 = x(Math.max(0, opts.unsettledFromIdx - 0.5));
    svg.appendChild(el('rect', {
      x: x0, y: m.t, width: Math.max(0, W - m.r - x0), height: ih, class: 'chart-unsettled',
    }));
    const t = el('text', { x: W - m.r, y: m.t - 4, 'text-anchor': 'end', class: 'chart-axis chart-unsettled-label' });
    t.textContent = 'Open reports still settling';
    svg.appendChild(t);
  }

  // y gridlines + labels (0, mid, max)
  [0, maxV / 2, maxV].forEach(v => {
    const yy = y(v);
    svg.appendChild(el('line', { x1: m.l, y1: yy, x2: W - m.r, y2: yy, class: 'chart-grid' }));
    const t = el('text', { x: m.l - 6, y: yy + 3, 'text-anchor': 'end', class: 'chart-axis' });
    t.textContent = v;
    svg.appendChild(t);
  });

  // x year labels (January of each year)
  let lastLabel = -Infinity;
  months.forEach((ym, i) => {
    if (ym.endsWith('-01') && x(i) - lastLabel >= 32 * scale) {
      lastLabel = x(i);
      const t = el('text', { x: x(i), y: H - 8, 'text-anchor': 'middle', class: 'chart-axis' });
      t.textContent = ym.slice(0, 4);
      svg.appendChild(t);
    }
  });

  const path = (vals, offset) => {
    let d = '', started = false;
    vals.forEach((v, i) => {
      if (v == null) { started = false; return; }
      d += `${started ? 'L' : 'M'}${x(i + offset).toFixed(1)} ${y(v).toFixed(1)} `;
      started = true;
    });
    return d.trim();
  };

  for (const ln of lines) {
    const draw = (values, offset, dash) => svg.appendChild(el('path', {
      d: path(values, offset), fill: 'none', stroke: ln.color,
      'stroke-width': ln.width || 2, 'stroke-linejoin': 'round', 'stroke-linecap': dash ? 'butt' : 'round',
      'stroke-dasharray': dash || 'none', 'stroke-opacity': ln.opacity ?? 1,
    }));
    const split = ln.dashTailFrom ?? ln.values.length;
    if (split > 0) draw(ln.values.slice(0, split), 0, ln.dash);
    if (split < ln.values.length) {
      // Share the last solid point so the segment into the first provisional month is dashed.
      const start = Math.max(0, split - 1);
      draw(ln.values.slice(start), start, '4 3');
    }
  }

  host.appendChild(svg);
}
