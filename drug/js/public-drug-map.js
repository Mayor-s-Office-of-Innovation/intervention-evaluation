import { X, Y, A, names, reportCell } from './public-drug-grid.js';
import { setupPlaceSearch } from './public-drug-search.js';
import { recordLinks } from './public-drug-sources.js';
import { districtLocator } from '../../shared/geography.js';
import { countsDownload } from '../../shared/map-counts.js';

// SF311 supplies local calendar dates. Use UTC day arithmetic so DST never
// shifts a request across a day or changes the length of a month.
const DAY = 86400000;
export function mapPeriods(first, end) {
  const start = Date.parse(first),
    stop = Date.parse(end);
  if (!(stop > start)) throw Error('Invalid SF311 dates');
  const intervals = [];
  for (let t = start; t < stop;) {
    const d = new Date(t),
      key = d.toISOString().slice(0, 7);
    const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
    const last = Math.min(next, stop);
    const full = d.getUTCDate() === 1 && last === next;
    const month = d.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
    const days = full ? '' : ' ' + d.getUTCDate() + (last - t > DAY ? '–' + new Date(last - DAY).getUTCDate() : '') + ',';
    intervals.unshift({
      key,
      label: month + days + ' ' + d.getUTCFullYear(),
      full,
      range: [(t - start) / DAY, (last - start) / DAY],
    });
    t = next;
  }
  if (intervals.length > 1)
    intervals.push({ key: 'all', label: 'All dates', range: [0, (stop - start) / DAY] });
  return intervals;
}

async function load(file) {
  const response = await fetch(new URL('../data/public-drug-' + file + '.json', import.meta.url));
  if (!response.ok) throw Error('SF311 ' + file + ' unavailable');
  return response.json();
}

export async function initPublicMap(active, filters, syncUrl, geography) {
  const [{ reports, near, first, end, excluded }, { land, green, roads, streetText, parks = {} }] = await Promise.all([
    load('activity'),
    load('basemap'),
  ]);
  const root = document.getElementById('sf311-map'),
    el = (id) => document.getElementById('sf311-' + id);
  const fmt = (n) => n.toLocaleString('en-US'),
    count = (n, w) => fmt(n) + ' ' + w + (n === 1 ? '' : 's');
  const district = el('district'),
    period = el('period'),
    view = el('geo'),
    pin = el('pin'),
    callout = el('callout'),
    layer = el('data');
  const modes = [...root.querySelectorAll('[data-mapmode]')];
  names.forEach((s, i) => district.add(new Option(s, i)));
  const area = filters.get('area311');
  district.value = String(area === 'Citywide' ? -1 : names.indexOf(names.includes(area) ? area : active));
  const periods = mapPeriods(first, end);
  for (const { key, label } of periods) period.add(new Option(label, key));
  const defaultPeriod = (periods.find((p) => p.full) || periods[0]).key;
  period.value = periods.find((p) => p.key === filters.get('month311'))?.key || defaultPeriod;
  const at = (t) => new Date(Date.parse(first) + DAY * t);
  const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const date = (t) => shortDate.format(at(t));
  const longDate = (t) =>
    at(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const iso = (t) => at(t).toISOString().slice(0, 10);
  const lastDay = (Date.parse(end) - Date.parse(first)) / DAY - 1;
  root.hidden = false;
  function saveFilters() {
    filters.set('area311', names[+district.value] || 'Citywide');
    filters.set('month311', period.value);
    filters.set('measure311', mode === 'n' ? 'reports' : mode);
    syncUrl();
  }
  function explainScope() {
    const missing = excluded.filter(([t]) => t >= start && t < stop);
    const outside = missing.filter(([, reason]) => reason === 'outside').length;
    el('coverage').textContent =
      'The first matching case in this snapshot is from ' +
      longDate(0) +
      '. Data through ' +
      longDate(lastDay) +
      '. The map assigns each case to a 2026 police district using its coordinates. The district label in SF311 does not affect the count.';
    el('foot').textContent =
      'Excluded citywide (' +
      longDate(start) +
      ' – ' +
      longDate(stop - 1) +
      ') · ' +
      fmt(missing.length - outside) +
      ' without a reliable location, ' +
      fmt(outside) +
      ' outside the map.';
    const filter = "WHERE service_details='public_drug_activity' " +
      `AND requested_datetime >= '${iso(start)}' AND requested_datetime < '${iso(stop)}'`;
    const link = query => 'https://data.sf.gov/resource/vw6y-z8j6.json?' + new URLSearchParams({ $query: query });
    el('source').href = link('SELECT date_trunc_ymd(requested_datetime) AS day, count(distinct service_request_id) AS cases ' +
      filter + ' GROUP BY day ORDER BY day');
    el('sharing').href = link("SELECT count(*) AS requests, count(*) FILTER " +
      "(WHERE lower(status_notes) LIKE '%shared with sfpd to help plan future enforcement%') AS with_sharing_note " + filter);
    const scope = names[+district.value] || 'Citywide';
    el('download').replaceChildren();
    if (list.length) el('download').append(countsDownload('Download daily counts by hexagon and district',
      `sf311-${scope}-${iso(start)}-${iso(stop - 1)}`, () => {
        const rows = new Map();
        for (const p of list) {
          const key = [p.id, p.d, p.t].join('/');
          const row = rows.get(key) || [iso(lastDay), 'Hex ' + p.id, near[p.id], names[p.d], iso(p.t), 0];
          row[5]++;
          rows.set(key, row);
        }
        return [['Data through', 'Hexagon', 'Near', 'District', 'Date', 'Reports'], ...rows.values()];
      }));
  }
  const pts = reports.map((report) => {
    const [lon, lat, t, d] = report;
    const x = lon * X,
      y = -lat * Y,
      [u, v, id] = reportCell(report);
    return { x, y, lon, lat, t, d, u, v, id };
  });
  const polygon = (polys) => {
    const p = new Path2D();
    for (const poly of polys)
      for (const ring of poly) {
        ring.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y)));
        p.closePath();
      }
    return p;
  };
  const borders = land.map(polygon),
    gardens = polygon(green),
    ways = roads.map((lines) => {
      const p = new Path2D();
      for (const l of lines) {
        p.moveTo(l[0], l[1]);
        for (let i = 2; i < l.length; i += 2) p.lineTo(l[i], l[i + 1]);
      }
      return p;
    });
  const anchors = [
    [-122.3854, 37.7308],
    [-122.409, 37.8014],
    [-122.434, 37.723],
    [-122.4218, 37.7504],
    [-122.435, 37.793],
    [-122.4475, 37.7632],
    [-122.482, 37.78],
    [-122.395, 37.7734],
    [-122.482, 37.744],
    [-122.414, 37.784],
  ];
  const labels = anchors.map(([lon, lat], i) => [(lon + 122.4) * 1e5 * X, (37.78 - lat) * 1e5 * Y, names[i]]);
  let mode = 'n',
    list = [],
    bins = [],
    hot,
    binMap,
    start,
    stop,
    w,
    h,
    scale,
    cx,
    cy,
    zoom = 1,
    initialScale = 1,
    origin = [0, 0],
    drag = null,
    destination = null;
  let heading = 18,
    tilt = 46,
    co,
    si,
    foreshorten,
    rise,
    cyScreen,
    facets = [],
    domain = 1,
    dismissed = false,
    hover = null;
  const rad = Math.PI / 180;
  const sx = (x, y) => w / 2 + ((x - cx) * co - (y - cy) * si) * scale;
  const sy = (x, y) => cyScreen + ((x - cx) * si + (y - cy) * co) * scale * foreshorten;
  const groundDelta = (dx, dy) => [
    (dx * co + (dy * si) / foreshorten) / scale,
    (-dx * si + (dy * co) / foreshorten) / scale,
  ];
  const heightOf = (b) => (mode === 'dots' ? 0 : (rise * b[mode]) / domain);
  const project = (x, y, z = 0) => [sx(x, y), sy(x, y) - z];
  const shown = (b) => within(sx(b.x, b.y), sy(b.x, b.y));
  function columnLabel(b) {
    const value = mode === 'days' ? count(b.days, 'day') + ' with reports' : count(b.n, 'report');
    if (!near[b.id]) return value;
    // Keep numbered streets distinct from avenues. The readout uses the full street names.
    const corner = near[b.id].split(' & ').map(s => /^\d/.test(s) ? s : s.replace(/ St$/, '')).join(' & ');
    return value + ' near ' + corner;
  }
  const colors = {};
  let groundCache;
  const probe = document.createElement('span');
  probe.hidden = true;
  root.append(probe);
  function setPalette() {
    groundCache = null;
    for (const k of [
      'ocean',
      'park',
      'land',
      'streets',
      'artery',
      'cross',
      'bound',
      'label',
      'labelbg',
      'pin',
      'pinbg',
      'dot',
      'c0',
      'c1',
      'c2',
      'c3',
      'c4',
      'c5',
    ]) {
      probe.style.color = 'var(--' + k + ')';
      colors[k] = getComputedStyle(probe).color;
    }
  }
  function size(recenter = fitted()) {
    w = view.clientWidth;
    h = view.clientHeight;
    co = Math.cos(heading * rad);
    si = Math.sin(heading * rad);
    foreshorten = Math.cos(tilt * rad);
    rise = mode === 'dots' ? 0 : Math.min(h * 0.375, w * 0.39) * Math.sin(tilt * rad);
    cyScreen = h / 2 + rise * 0.46;
    // Southern includes offshore islands. Fit the view to its reports.
    const d = +district.value,
      coords = d < 0 || names[d] === 'Southern' ? bins.map((b) => [b.x, b.y]) : land[d].flat(2);
    const frame = fitBounds(coords);
    origin = [frame.x, frame.y];
    initialScale = frame.scale;
    scale = initialScale * zoom;
    if (recenter) [cx, cy] = origin;
  }
  function fitBounds(coords) {
    const xs = coords.map(([x, y]) => x * co - y * si),
      ys = coords.map(([x, y]) => x * si + y * co);
    const x0 = Math.min(...xs),
      x1 = Math.max(...xs),
      y0 = Math.min(...ys),
      y1 = Math.max(...ys);
    const mx = (x0 + x1) / 2,
      my = (y0 + y1) / 2;
    return {
      x: mx * co + my * si, y: -mx * si + my * co,
      scale: Math.min((w - 36) / (x1 - x0 + 480), (h - rise - 70) / foreshorten / (y1 - y0 + 480), 0.52),
    };
  }
  function update(preserve = false) {
    groundCache = null;
    const prior = hot?.id;
    [start, stop] = periods.find((p) => p.key === period.value).range;
    const d = +district.value;
    list = pts.filter((p) => p.t >= start && p.t < stop && (d === -1 || p.d === d));
    binMap = new Map();
    for (const r of list) {
      if (!binMap.has(r.id))
        binMap.set(r.id, {
          x: r.u,
          y: r.v,
          id: r.id,
          n: 0,
          days: 0,
          v: Array(stop - start).fill(0),
          districts: new Set(),
        });
      const b = binMap.get(r.id);
      b.n++;
      b.districts.add(r.d);
      if (b.v[r.t - start]++ === 0) b.days++;
    }
    bins = [...binMap.values()];
    hover = null;
    explainScope();
    el('empty').hidden = !!bins.length;
    el('display').hidden = !bins.length;
    if (!bins.length) {
      el('total').textContent = '0 mapped reports';
      hot = null;
      zoom = 1;
      return;
    }
    sortBins();
    hot = (preserve && binMap.get(prior)) || (destination || dismissed ? null : bins[0]);
    if (!preserve) zoom = 1;
    size(!preserve || fitted());
    if (!preserve && d === -1) downtown();
    else draw();
  }
  // Keep the same height scale when switching districts within a period.
  function sortBins() {
    bins.sort((a, b) => (mode === 'days' ? b.days - a.days || b.n - a.n : b.n - a.n || b.days - a.days));
    const globalBins = new Map();
    for (const p of pts)
      if (p.t >= start && p.t < stop) {
        if (!globalBins.has(p.id)) globalBins.set(p.id, { dates: new Set(), n: 0 });
        const b = globalBins.get(p.id);
        b.n++;
        b.dates.add(p.t);
      }
    domain = Math.max(1, ...Array.from(globalBins.values(), (b) => (mode === 'days' ? b.dates.size : b.n)));
  }
  const steps = () => (mode === 'days' ? [1, 2, 5, 10, 15, 20] : [1, 2, 5, 10, 20, 40]);
  function tint(b) {
    const val = mode === 'days' ? b.days : b.n;
    return colors['c' + (steps().filter((a) => a <= val).length - 1)];
  }
  function makeKey() {
    const key = el('key');
    key.replaceChildren();
    const k = document.createElement('span');
    k.className = 'sf-em';
    k.textContent =
      mode === 'dots'
        ? 'One point per report · Points can overlap'
        : (mode === 'days' ? 'Days with reports' : 'Reports') + ' per hexagon';
    key.append(k);

    if (mode === 'dots') return;
    const limits = steps();
    limits.forEach((v, i) => {
      const item = document.createElement('span');
      item.className = 'sf-band';
      const mark = document.createElement('span');
      mark.className = 'sf-swatch';
      mark.style.background = 'var(--c' + i + ')';
      const last = limits[i + 1];
      item.append(mark, last ? (last === v + 1 ? String(v) : v + '–' + (last - 1)) : v + '+');
      key.append(item);
    });
  }

  function ctx(canvas) {
    const ratio = Math.min(2, devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
    }
    const g = canvas.getContext('2d');
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.clearRect(0, 0, w, h);
    return g;
  }
  function paintGround(g) {
    g.fillStyle = colors.land;
    for (const p of borders) g.fill(p, 'evenodd');
    g.fillStyle = colors.park;
    g.fill(gardens);
    const level = scale > 0.11;
    ['streets', 'cross', 'artery'].forEach((k, i) => {
      g.strokeStyle = colors[k];
      g.lineWidth = [level ? 1 : 0.48, level ? 1.3 : 0.72, level ? 2.1 : 1][i] / scale;
      g.stroke(ways[i]);
    });
    const d = +district.value;
    if (d !== -1) {
      g.fillStyle = colors.ocean;
      g.globalAlpha = 0.63;
      borders.forEach((p, i) => {
        if (i !== d) g.fill(p, 'evenodd');
      });
      g.globalAlpha = 1;
    }
    g.setLineDash([4 / scale, 3 / scale]);
    g.strokeStyle = colors.bound;
    g.lineWidth = 0.95 / scale;
    for (const p of borders) g.stroke(p);
    if (d !== -1) {
      g.setLineDash([]);
      g.strokeStyle = colors.label;
      g.lineWidth = 1.8 / scale;
      g.stroke(borders[d]);
    }
  }

  // Streets, parks and district boundaries share one plane. During a gesture
  // transform a single raster of that plane, with room to pan past the edges.
  // Repaint from the vector paths at full resolution when the gesture ends.
  function movingGround(g) {
    const reach = Math.hypot(w / 2, cyScreen / foreshorten) / scale;
    const cache = groundCache;
    if (!cache || reach + Math.hypot(cx - cache.x, cy - cache.y) > cache.radius ||
        scale > cache.scale * 1.5 || scale < cache.scale / 1.5) {
      const radius = reach * 1.35;
      const side = Math.min(2048, Math.ceil(2 * radius * scale * Math.min(1.5, devicePixelRatio)));
      const canvas = cache?.canvas || document.createElement('canvas');
      canvas.width = canvas.height = side;
      const flat = canvas.getContext('2d');
      flat.translate(side / 2, side / 2);
      flat.scale(side / (2 * radius), side / (2 * radius));
      flat.translate(-cx, -cy);
      paintGround(flat);
      groundCache = { canvas, x: cx, y: cy, radius, scale };
    }
    const { canvas, x, y, radius } = groundCache;
    g.drawImage(canvas, x - radius, y - radius, 2 * radius, 2 * radius);
  }

  function base(moving) {
    const g = ctx(el('base'));
    g.save();
    g.translate(w / 2, cyScreen);
    g.scale(scale, scale * foreshorten);
    g.rotate(heading * rad);
    g.translate(-cx, -cy);
    if (moving) movingGround(g);
    else paintGround(g);
    g.restore();
    const distance = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000].filter((v) => v * scale <= 90).at(-1) || 10;
    el('scale').textContent = distance >= 1000 ? distance / 1000 + ' km' : distance + ' m';
    el('scale').style.width = distance * scale + 'px';
  }
  function points(b) {
    const r = A * (tilt ? 0.885 : 0.955);
    return Array.from({ length: 7 }, (_, j) =>
      project(b.x + Math.sin((j * Math.PI) / 3) * r, b.y - Math.cos((j * Math.PI) / 3) * r),
    );
  }
  function within(x, y, p = 0) {
    return x >= -p && x <= w + p && y >= -p && y <= h + p;
  }
  function visible(b) {
    const x = sx(b.x, b.y),
      y = sy(b.x, b.y),
      r = A * scale;
    return x >= -r && x <= w + r && y >= -r && y - heightOf(b) <= h + r;
  }

  function drawReports(moving) {
    facets = [];
    const g = ctx(layer);
    if (mode === 'dots') {
      const r = Math.min(4, Math.max(1.45, Math.sqrt(scale) * 6));
      g.save();
      g.fillStyle = colors.dot;
      g.globalAlpha = 0.65;
      for (const p of list)
        if (shown(p)) {
          g.beginPath();
          g.arc(sx(p.x, p.y), sy(p.x, p.y), r, 0, Math.PI * 2);
          g.fill();
        }
      g.restore();
    } else if (tilt) {
      drawPrisms(g, moving);
    } else {
      for (const b of bins) if (visible(b)) {
        const cap = points(b);
        face(g, cap, tint(b));
        facets.push({ b, faces: [cap] });
      }
    }
  }
  function face(g, p, fill) {
    g.beginPath();
    p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.fillStyle = fill;
    g.fill();
  }

  // Back-to-front drawing order also defines the hit test, in reverse.
  function drawPrisms(g, moving) {
    const dark = document.documentElement.classList.contains('wa-dark');
    const columns = bins
      .filter(visible)
      .map((b) => {
        const foot = points(b),
          z = heightOf(b),
          cap = foot.map(([x, y]) => [x, y - z]);
        return { b, foot, cap, z, y: sy(b.x, b.y), color: tint(b) };
      })
      .sort((a, b) => a.y - b.y);
    const mix = (a, b, t) => 'color-mix(in srgb, ' + a + ' ' + Math.round(t * 100) + '%, ' + b + ')';
    const shadow = dark ? 'rgba(0,7,18,.29)' : 'rgba(18,46,67,.13)';
    if (!moving)
      for (const { foot, z } of columns) {
        const offset = Math.min(z * 0.32, A * scale * 1.6);
        const floor = foot.slice(0, 6);
        const far = floor.map(([x, y]) => [x + offset, y + offset * 0.44]);
        const p = floor.concat(far).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        function half(arr) {
          const side = [];
          for (const v of arr) {
            while (side.length >= 2) {
              const a = side.at(-2),
                b = side.at(-1);
              if ((b[0] - a[0]) * (v[1] - a[1]) > (b[1] - a[1]) * (v[0] - a[0])) break;
              side.pop();
            }
            side.push(v);
          }
          return side.slice(0, -1);
        }
        face(g, half(p).concat(half(p.reverse())), shadow);
      }
    for (const { b, foot, cap, z, y, color } of columns) {
      const faces = [];
      for (let i = 0; i < 6; i++) {
        const a = foot[i],
          c = foot[i + 1],
          dx = c[0] - a[0];
        if (dx >= -0.0001) continue;
        const dy = (c[1] - a[1]) / foreshorten;
        const light = 0.5 + (0.5 * dy) / Math.hypot(dx, dy);
        const wall = [cap[i], cap[i + 1], c, a],
          right = dark ? '#061328' : '#081d37';
        const side = mix(color, right, 0.51 + 0.43 * light);
        const top = mix(side, dark ? '#cefff8' : '#c4f6ea', 1 - light * 0.13);
        if (moving) {
          face(g, wall, side);
          continue;
        }
        const gradient = g.createLinearGradient(0, y - z, 0, y);
        gradient.addColorStop(0, top);
        gradient.addColorStop(1, mix(side, right, 0.77));
        face(g, wall, gradient);
        faces.push(wall);
      }
      face(g, cap, color);
      faces.push(cap);
      facets.push({ b, faces });
    }
  }
  function inside(pt, x, y) {
    let hit = false;
    for (let i = 0, j = pt.length - 1; i < pt.length; j = i++) {
      const a = pt[i],
        b = pt[j];
      if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
    }
    return hit;
  }
  function hitAt(x, y, touch = false) {
    if (facets.length) {
      for (let i = facets.length - 1; i >= 0; i--) {
        const { b, faces } = facets[i];
        if (faces.some((p) => inside(p, x, y))) return b;
      }
    }
    // Gaps between columns are empty space. Keep a small target for taps and points.
    if (mode !== 'dots' && !touch) return null;
    let min = Infinity,
      best;
    for (const r of mode === 'dots' ? list : bins) {
      const dist = Math.hypot(sx(r.x, r.y) - x, sy(r.x, r.y) - heightOf(r) - y);
      if (dist < min) {
        best = r;
        min = dist;
      }
    }
    return min <= 10 ? binMap.get(best.id) : null;
  }
  // Only measure the label when its text or available width changes. During
  // a drag the leader and label can move together without a layout read.
  let labelWidth, labelHeight, measuredAt;
  function drawCallout(g, choice, x, y, edge, occupied) {
    const text = columnLabel(choice);
    if (callout.hidden || callout.textContent !== text || measuredAt !== w) {
      callout.hidden = false;
      callout.textContent = text;
      labelWidth = callout.offsetWidth;
      labelHeight = callout.offsetHeight;
      measuredAt = w;
    }
    const left = Math.max(8, Math.min(w - labelWidth - 8, x - labelWidth / 2));
    const right = left + labelWidth;
    let top = y - edge - labelHeight - 12;
    // If the space above the cap is occupied by controls, place it below.
    const above = top >= 6 && !occupied.some(([l, t, r, b]) =>
      l < right && r > left && t < top + labelHeight && b > top);
    if (!above) top = Math.min(h - 60 - labelHeight, Math.max(left < 59 ? 105 : 60, y + edge + 12));
    callout.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    g.strokeStyle = colors.pin;
    g.lineWidth = 1.3;
    g.beginPath();
    g.moveTo(x, y + (above ? -edge : edge));
    g.lineTo(left + labelWidth / 2, top + labelHeight / 2);
    g.stroke();
    occupied.push([left, top, right, top + labelHeight]);
  }
  function drawCover(moving = false) {
    const g = ctx(el('cover')),
      occupied = [
        [0, 0, 59, 105],
        [0, h - 32, 105, h],
        [w - 154, 0, w, 59],
        [w - 184, h - 58, w, h],
      ],
      r = scale * A;
    const d = +district.value;
    const choice = hover || hot;
    pin.hidden = dismissed || !destination || !shown(destination) || !!choice;
    if (!pin.hidden) {
      const x = sx(destination.x, destination.y), y = sy(destination.x, destination.y);
      pin.style.left = x + 'px';
      pin.style.top = y + 'px';
      occupied.push([x - 92, y - 46, x + 92, y + 10]);
    }
    if (choice && visible(choice)) {
      const x = sx(choice.x, choice.y),
        y = sy(choice.x, choice.y) - heightOf(choice);
      g.beginPath();
      if (r < 12) g.arc(x, y, 10, 0, 2 * Math.PI);
      else
        points(choice).forEach(([x, y], i) =>
          i ? g.lineTo(x, y - heightOf(choice)) : g.moveTo(x, y - heightOf(choice)),
        );
      g.closePath();
      g.strokeStyle = colors.pinbg;
      g.lineWidth = 3.5;
      g.stroke();
      g.strokeStyle = colors.pin;
      g.lineWidth = 1.6;
      g.stroke();
      const edge = Math.max(r * foreshorten, 10);
      occupied.push([x - r - 7, y - edge - 7, x + r + 7, y + edge + 7]);
      if (mode !== 'dots' && within(x, y)) drawCallout(g, choice, x, y, edge, occupied);
      else callout.hidden = true;
    } else callout.hidden = true;
    if (moving) return;
    const blocks = bins
      .filter(visible)
      .map((b) => [sx(b.x, b.y), sy(b.x, b.y), mode === 'dots' ? 4 : r * 0.85, heightOf(b)]);
    const addText = (x, y, txt, angle, kind) => {
      if (!within(x, y)) return false;
      g.font =
        kind === 0
          ? '500 11px -apple-system,system-ui,sans-serif'
          : kind === 1
            ? '600 12px -apple-system,system-ui,sans-serif'
            : 'italic 12px Georgia,serif';
      const len = g.measureText(txt).width + 5,
        dx = (Math.abs(Math.cos(angle)) * len + Math.abs(Math.sin(angle)) * 14) / 2,
        dy = (Math.abs(Math.cos(angle)) * 14 + Math.abs(Math.sin(angle)) * len) / 2;
      const l = x - dx,
        t = y - dy,
        b = y + dy,
        a = x + dx;
      if (
        l < 4 ||
        t < 6 ||
        b > h - 6 ||
        a > w - 4 ||
        occupied.some(([x0, y0, x1, y1]) => x1 > l - 6 && x0 < a + 6 && y1 > t - 6 && y0 < b + 6)
      )
        return false;
      if (blocks.some(([u, v, p, lift]) => u > l - p && u < a + p && v > t - p && v - lift < b + p))
        return false;
      occupied.push([l, t, a, b]);
      g.save();
      g.translate(x, y);
      g.rotate(angle);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = colors.label;
      g.lineJoin = 'round';
      g.lineWidth = 3;
      g.strokeStyle = kind === 2 ? colors.ocean : colors.labelbg;
      g.strokeText(txt, 0, 0);
      g.fillText(txt, 0, 0);
      g.restore();
      return true;
    };
    if (scale < 0.14) {
      const missing = [];
      for (const [i, [x, y, name]] of labels.entries()) {
        if (d !== -1 && d !== i) continue;
        const a = sx(x, y),
          b = sy(x, y);
        const placed = [
          [0, 0],
          [0, 12],
          [0, -12],
          [8, 8],
          [-10, -8],
        ].some(([dx, dy]) => addText(a + dx, b + dy, name, 0, 1));
        if (!placed && d === -1 && zoom === 1 && within(a, b)) missing.push([i, a, b, name]);
      }
      const targets = { 1: [86, -62], 3: [-72, 45], 4: [-55, -73], 7: [105, 24], 9: [110, -50] };
      for (const [i, x, y, name] of missing) {
        if (!targets[i]) continue;
        const [fx, fy] = targets[i];
        g.font = '600 12px -apple-system,system-ui,sans-serif';
        const half = g.measureText(name).width / 2 + 4;
        const tx = Math.max(half + 8, Math.min(w - half - 8, x + fx * co - fy * si));
        for (const off of [0, -18, 18, -34, 34]) {
          const ty = y + (fx * si + fy * co) * foreshorten + off;
          if (!addText(tx, ty, name, 0, 1)) continue;
          const span = Math.max(1, Math.hypot(tx - x, ty - y)),
            gap = Math.min((half + 1) / Math.max(1, Math.abs(tx - x)), 10 / Math.max(1, Math.abs(ty - y)));
          if (span > 32 && gap < 0.87) {
            const frac = Math.min(0.35, (r + 3) / span);
            g.save();
            g.strokeStyle = colors.label;
            g.lineWidth = 0.9;
            g.globalAlpha = 0.75;
            g.beginPath();
            g.moveTo(x + (tx - x) * frac, y + (ty - y) * frac);
            g.lineTo(tx + (x - tx) * gap, ty + (y - ty) * gap);
            g.stroke();
            g.restore();
          }
          break;
        }
      }
      if (scale < 0.07) {
        addText(sx(-12250, 1070), sy(-12250, 1070), 'Pacific Ocean', -Math.PI / 2, 2);
        addText(sx(3870, 300), sy(3870, 300), 'San Francisco Bay', -0.95, 2);
      }
    }
    if (scale > 0.064) {
      const used = new Set();
      for (let [x, y, angle, text, len, kind] of streetText) {
        if (
          used.has(text) ||
          !within(sx(x, y), sy(x, y)) ||
          (kind === 0 && scale < 0.4) ||
          (kind === 1 && scale < 0.17)
        )
          continue;
        const a = (angle + heading) * rad,
          dx = Math.cos(a),
          dy = Math.sin(a) * foreshorten;
        if (len * scale * Math.hypot(dx, dy) < text.length * 3.25) continue;
        if (
          addText(sx(x, y), sy(x, y), text, Math.atan2(dy, dx) - (dx < 0 ? Math.sign(dy || 1) * Math.PI : 0), 0)
        )
          used.add(text);
      }
    }
  }
  const check = el('check');
  function showDates(area) {
    if (!check.open || !area) return;
    const days = new Map();
    for (const p of list) {
      if (p.id !== area.id) continue;
      if (!days.has(p.t)) days.set(p.t, []);
      days.get(p.t).push(p);
    }
    const body = el('dates');
    body.replaceChildren();
    for (const [t, points] of [...days].sort(([a], [b]) => a - b)) {
      const row = body.insertRow();
      const heading = document.createElement('th');
      heading.scope = 'row';
      heading.textContent = longDate(t);
      row.append(heading);
      row.insertCell().textContent = fmt(points.length);
      const source = row.insertCell();
      const links = recordLinks(iso(t), iso(t + 1), points);
      links.forEach((href, i) => {
        const link = document.createElement('a');
        link.href = href;
        link.target = '_blank';
        link.rel = 'noopener';
        const part = links.length > 1 ? ` ${i + 1} of ${links.length}` : '';
        link.textContent = `SF311${part} ↗`;
        link.setAttribute('aria-label', `SF311 records for ${longDate(t)}${part} (opens in a new tab)`);
        if (i) source.append(' ');
        source.append(link);
      });
    }
    el('days').textContent = 'Total · ' + count(area.days, 'day');
    el('cell').textContent = 'Hex ' + area.id + ' · The busiest day had ' + count(Math.max(...area.v), 'report') + '.';
    el('sum').textContent = fmt(area.n);
    body.closest('.sf-daily').scrollTop = 0;
  }
  check.ontoggle = () => showDates(hover || hot);
  let previousArea, previousMode;
  function detail() {
    const a = hover || hot;
    root.querySelector('.sf-readout').classList.toggle('is-empty', !a);
    if (!a) {
      previousArea = null;
      el('where').textContent = mode === 'dots' ? 'Select a point to see daily counts.' : 'Select a hexagon to see daily counts.';
      el('when').textContent = '';
      el('rank').textContent = count(bins.length, 'area') + ' by ' + (mode === 'days' ? 'days' : 'reports');
      el('prev').disabled = el('next').disabled = false;
      return;
    }
    // A camera change leaves the selection and its daily breakdown intact.
    // Each area/period change creates new bin objects, even for the same ID.
    if (a === previousArea && mode === previousMode) return;
    previousArea = a;
    previousMode = mode;
    el('where').textContent = near[a.id]
      ? 'Near ' + near[a.id]
      : [...a.districts].map((i) => names[i]).join(' / ') + ' area';
    el('when').textContent = count(a.n, 'report') + ' on ' + count(a.days, 'day');
    showDates(a);
    el('rank').textContent =
      'Area ' + (bins.indexOf(a) + 1) + ' of ' + bins.length + ' by ' + (mode === 'days' ? 'days' : 'reports');
    el('prev').disabled = el('next').disabled = bins.length < 2;
    const bars = el('bars'),
      max = Math.max(...a.v);
    bars.replaceChildren();
    bars.style.setProperty('--days', a.v.length);
    const descriptions = a.v.map((v, i) => date(i + start) + ' · ' + count(v, 'report'));
    bars.setAttribute('aria-label', descriptions.join(', '));
    for (const [i, n] of a.v.entries()) {
      const mark = document.createElement('i');
      mark.style.height = (n / max) * 32 + 'px';
      mark.title = descriptions[i];
      bars.append(mark);
    }
    el('from').textContent = date(start);
    el('to').textContent = date(stop - 1);
  }
  let motionFrame = 0;
  function queueMotion() {
    if (motionFrame) return;
    motionFrame = requestAnimationFrame(() => {
      motionFrame = 0;
      refreshPose(true);
    });
  }
  function draw(moving = false) {
    if (motionFrame) {
      cancelAnimationFrame(motionFrame);
      motionFrame = 0;
    }
    if (!w || !bins.length) return;
    scale = initialScale * zoom;
    el('tilt').value = String(tilt);
    el('angle').textContent = tilt ? 'Tilt ' + tilt + '°' : 'Flat · 0°';
    el('compass').style.transform = 'rotate(' + Math.atan2(si, co * foreshorten) + 'rad)';
    base(moving);
    drawReports(moving);
    drawCover(moving);
    if (moving) return;
    const seen = mode === 'dots' ? list.filter(shown).length :
      bins.reduce((total, bin) => total + (shown(bin) ? bin.n : 0), 0);
    el('total').textContent =
      count(list.length, 'mapped report') +
      ' · ' +
      (+district.value < 0 ? 'Citywide' : names[+district.value] + ' district') +
      (seen < list.length ? ' · ' + fmt(seen) + ' in map view' : '');
    el('total').title = 'The map view includes nearby streets, even when you search for a park.';
    el('fit').textContent = fitted() && +district.value === -1 ? 'Downtown' : 'Show all';
    el('fit').disabled = fitted() && +district.value !== -1;
    detail();
    el('out').disabled = zoom <= minZoom;
    el('in').disabled = zoom >= maxZoom();
    view.setAttribute(
      'aria-label',
      el('total').textContent +
        '. ' +
        bins.length +
        ' areas of 200 meters. ' +
        (mode === 'days'
          ? 'Days with reports'
          : mode === 'dots'
            ? 'Individual report points'
            : 'Reports per area') +
        '.',
    );
  }
  function fitted() {
    return zoom === 1 && cx === origin[0] && cy === origin[1];
  }
  function maxZoom() {
    return Math.max(2, 1.25 / initialScale);
  }
  function pick(b, center = false) {
    // An empty click keeps the view clear until the next deliberate selection.
    dismissed = !b;
    hover = null;
    hot = b;
    if (b && center && !fitted()) {
      cx = b.x;
      cy = b.y;
      draw();
    } else {
      drawCover();
      detail();
    }
  }
  const minZoom = 0.5, zoomStep = 1.2;
  function moveCenter(x, y) {
    cx = Math.min(3800, Math.max(-10100, x));
    cy = Math.min(8000, Math.max(-5650, y));
  }
  // Preserve the ground point under the cursor or between two fingers.
  // Buttons zoom around the current camera center, independent of the selected bin.
  function zoomBy(factor, x = w / 2, y = cyScreen, nextX = x, nextY = y, moving = false) {
    hover = null;
    const [u, v] = groundDelta(x - w / 2, y - cyScreen);
    zoom = Math.max(minZoom, Math.min(maxZoom(), zoom * factor));
    scale = initialScale * zoom;
    const [du, dv] = groundDelta(nextX - w / 2, nextY - cyScreen);
    moveCenter(cx + u - du, cy + v - dv);
    if (moving) queueMotion();
    else draw();
  }
  function previous(dir) {
    const index = hot ? bins.indexOf(hot) : dir > 0 ? -1 : 0;
    pick(bins[(index + dir + bins.length) % bins.length], true);
  }
  el('prev').onclick = () => previous(-1);
  el('next').onclick = () => previous(1);
  el('in').onclick = () => zoomBy(zoomStep);
  el('out').onclick = () => zoomBy(1 / zoomStep);
  function downtown() {
    hover = null;
    cx = -1110;
    cy = -200;
    zoom = Math.min(maxZoom(), Math.max(1.1, Math.min(w / 3330, h / 2180) / initialScale));
    draw();
  }
  let locate;
  function goTo(name, points) {
    const place = points ? fitBounds(points) : { x: -1110, y: -200 };
    const d = +district.value;
    let switched = false;
    if (d >= 0) {
      locate ??= districtLocator(geography);
      const hit = locate(place.x / (1e5 * X) - 122.4, 37.78 - place.y / (1e5 * Y));
      if (hit.district !== names[d].toUpperCase()) {
        district.value = '-1';
        update();
        saveFilters();
        switched = true;
      }
    }
    hover = hot = null;
    dismissed = false;
    destination = place;
    pin.textContent = name;
    if (points) {
      cx = place.x;
      cy = place.y;
      zoom = Math.max(minZoom, Math.min(maxZoom(), place.scale / initialScale));
      draw();
    } else downtown();
    return switched;
  }
  const clearDestination = setupPlaceSearch(el('search'), parks, green, goTo, () => {
    destination = null;
    pin.hidden = true;
  });
  function refreshPose(moving = false) {
    hover = null;
    const old = scale, fit = fitted();
    size(fit);
    if (!fit) zoom = Math.min(maxZoom(), Math.max(minZoom, old / initialScale));
    draw(moving);
  }
  const turn = (angle) => ((angle % 360) + 360) % 360;
  function rotateBy(deg) {
    heading = turn(heading + deg);
    refreshPose();
  }
  el('tilt').oninput = () => {
    tilt = Number(el('tilt').value);
    queueMotion();
  };
  el('tilt').onchange = () => refreshPose();
  el('left').onclick = () => rotateBy(-30);
  el('right').onclick = () => rotateBy(30);
  el('fit').onclick = () => {
    hover = null;
    clearDestination();
    if (!dismissed) hot ??= bins[0];
    if (fitted() && +district.value === -1) downtown();
    else {
      zoom = 1;
      [cx, cy] = origin;
      draw();
    }
  };
  district.onchange = () => {
    clearDestination();
    update();
    saveFilters();
  };
  period.onchange = () => {
    update(!!hot || !!destination || dismissed);
    saveFilters();
  };
  function setMode(value) {
    mode = value;
    makeKey();
    modes.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mapmode === mode)));
  }
  for (const button of modes) {
    button.onclick = () => {
      setMode(button.dataset.mapmode);
      sortBins();
      refreshPose();
      saveFilters();
    };
  }

  // Pinching over the map works before focus in either drag mode. A normal
  // scroll still moves the page until the map has focus.
  const touches = new Map();
  let wheelEnd, gestureScale = null;
  function zoomAtPointer(e, factor) {
    const rect = view.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    if (within(x, y)) zoomBy(factor, x, y, x, y, true);
    else zoomBy(factor, w / 2, cyScreen, w / 2, cyScreen, true);
  }
  view.addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey && (!e.deltaY || !view.matches(':focus-within'))) return;
    e.preventDefault();
    if (!e.deltaY || drag || touches.size || gestureScale !== null) return;
    const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? h : 1);
    const rate = e.ctrlKey ? 0.009 : 0.002;
    zoomAtPointer(e, Math.exp(-Math.max(-0.25, Math.min(0.25, delta * rate))));
    clearTimeout(wheelEnd);
    wheelEnd = setTimeout(() => draw(), 110);
  }, { passive: false });

  // Safari supplies a cumulative scale from the start of the gesture.
  // Touchscreen pinches already use the two pointer positions below.
  view.addEventListener('gesturestart', (e) => {
    e.preventDefault();
    clearTimeout(wheelEnd);
    gestureScale = 1;
  }, { passive: false });
  view.addEventListener('gesturechange', (e) => {
    e.preventDefault();
    if (gestureScale === null || !Number.isFinite(e.scale) || e.scale <= 0) return;
    const factor = e.scale / gestureScale;
    gestureScale = e.scale;
    if (!drag && !touches.size && factor !== 1) zoomAtPointer(e, factor);
  }, { passive: false });
  view.addEventListener('gestureend', (e) => {
    e.preventDefault();
    gestureScale = null;
    draw();
  }, { passive: false });

  view.onkeydown = (e) => {
    if (e.key === 'Escape') {
      pick(null);
      return e.target.blur();
    }
    if (e.target !== view || e.ctrlKey || e.metaKey || e.altKey) return;
    const steps = { ArrowLeft: [-60,0], ArrowRight: [60,0], ArrowUp: [0,-60], ArrowDown: [0,60] };
    if (e.key === '+' || e.key === '=') zoomBy(zoomStep);
    else if (e.key === '-') zoomBy(1 / zoomStep);
    else if (Object.hasOwn(steps, e.key)) {
      const [u, v] = groundDelta(...steps[e.key]);
      moveCenter(cx + u, cy + v);
      hover = null;
      draw();
    } else return;
    e.preventDefault();
  };
  const pan = el('pan');
  function panMode(on) {
    pan.setAttribute('aria-pressed', String(on));
    view.classList.toggle('is-panning', on);
    el('hint').textContent = (on
      ? 'Drag to move. Select Pan again to rotate.'
      : 'Drag to rotate. To move, select Pan or drag with Shift or the right mouse button held down.') +
      ' Pinch to zoom, or click the map and scroll.';
  }
  panMode(false);
  pan.onclick = () => panMode(!view.classList.contains('is-panning'));
  function touchPair() {
    const [a, b] = touches.values();
    const rect = view.getBoundingClientRect();
    return {
      x: (a.clientX + b.clientX) / 2 - rect.left,
      y: (a.clientY + b.clientY) / 2 - rect.top,
      distance: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)),
    };
  }
  // A secondary drag pans for this gesture only. Some browsers dispatch
  // contextmenu on press, before the pointer has had a chance to move.
  const secondaryClick = e => e.button === 2 || (e.button === 0 && e.ctrlKey);
  view.oncontextmenu = e => {
    if (secondaryClick(e) && !e.target.closest('button')) e.preventDefault();
  };
  view.onpointerdown = (e) => {
    if (e.target.closest('button') || (e.button !== 0 && e.button !== 2)) return;
    if (e.pointerType === 'touch' && touches.size === 1) {
      touches.set(e.pointerId, e);
      view.setPointerCapture(e.pointerId);
      drag = null;
      return;
    }
    if (drag || !e.isPrimary) return;
    if (e.pointerType === 'touch') touches.set(e.pointerId, e);
    const secondary = secondaryClick(e);
    drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      heading, cx, cy,
      secondary,
      pan: secondary || e.shiftKey || view.classList.contains('is-panning'),
      moved: false,
    };
    if (secondary) pan.setAttribute('aria-pressed', 'true');
    view.setPointerCapture(e.pointerId);
  };
  function dragTo(e) {
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) <= 5) return;
    hover = null;
    drag.moved = true;
    if (drag.pan) {
      const [u, v] = groundDelta(dx, dy);
      moveCenter(drag.cx - u, drag.cy - v);
    } else {
      heading = turn(drag.heading + (dx * 180) / Math.min(600, w));
    }
    queueMotion();
  }
  view.onpointermove = (e) => {
    if (touches.has(e.pointerId)) {
      const before = touches.size === 2 ? touchPair() : null;
      touches.set(e.pointerId, e);
      if (before) {
        const after = touchPair();
        zoomBy(after.distance / before.distance, before.x, before.y, after.x, after.y, true);
        return;
      }
    }
    if (drag) {
      if (e.pointerId === drag.id) dragTo(e);
    } else if (!dismissed && e.pointerType === 'mouse') {
      const box = view.getBoundingClientRect();
      const newHover = e.target.closest('button') ? null : hitAt(e.clientX - box.left, e.clientY - box.top);
      if (newHover !== hover) {
        hover = newHover;
        drawCover();
        detail();
      }
    }
  };
  view.onpointerleave = () => {
    if (hover && !drag) {
      hover = null;
      drawCover();
      detail();
    }
  };
  function finish(e) {
    if (touches.delete(e.pointerId) && !drag) {
      // Lifting the last finger of a pinch must not select a column.
      if (!touches.size) refreshPose();
      return;
    }
    if (!drag || drag.id !== e.pointerId) return;
    const released = e.type === 'pointerup';
    if (released) dragTo(e);
    const gesture = drag;
    drag = null;
    if (gesture.secondary) pan.setAttribute('aria-pressed', String(view.classList.contains('is-panning')));
    if (gesture.moved) refreshPose();
    else if (released && !gesture.secondary) {
      const box = view.getBoundingClientRect();
      pick(hitAt(e.clientX - box.left, e.clientY - box.top, e.pointerType === 'touch'));
    }
  }
  view.onpointerup = view.onpointercancel = view.onlostpointercapture = finish;
  view.ondblclick = (e) => {
    if (!e.target.closest('button')) {
      const rect = view.getBoundingClientRect(),
        x = e.clientX - rect.left,
        y = e.clientY - rect.top;
      zoomBy(zoomStep ** 2, x, y);
    }
  };
  window.addEventListener('themechange', () => {
    setPalette();
    draw();
  });
  const measure = filters.get('measure311');
  setMode(['days', 'dots'].includes(measure) ? measure : 'n');
  setPalette();
  update();
  new ResizeObserver(() => {
    if (bins.length && view.clientWidth && (view.clientWidth !== w || view.clientHeight !== h)) {
      size();
      draw();
    }
  }).observe(view);
}
