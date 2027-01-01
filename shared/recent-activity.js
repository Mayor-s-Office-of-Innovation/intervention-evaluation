// ──────────────────────────────────────────────────────────────────────
// "Where reports are appearing recently" — an EVERGREEN, district-scoped
// operational view, separate from the baked hot/cold (difference-in-differences)
// map. Shows WHERE reports are (clickable hexbin density map) and WHEN
// (hour-of-day bar strip that also brushes the map).
//
// Data: queried LIVE from DataSF (Socrata), no backend/key (same pattern as the
// hypothesis tool). Per signal, two small queries: (1) max(dateCol) → anchor, then
// (2) the trailing MAX_WEEKS window in the district's bounding box. Recency chips
// (1/2/4/8w) re-slice the fetched rows client-side. District is matched to the
// dashboard's OWN geometry by point-in-polygon against police_districts.geojson
// (native district fields are unreliable — the builds ignore them too).
//
// Generic over a `signal` config so both dashboards reuse it:
//   { key, dataset, dateCol, where, nameCol, label, unit,
//     geo: {kind:'point', col} | {kind:'latlong', latCol, lngCol} }
// Pass one or more; with ≥2 a signal picker renders into #ra-signal.
//
// A cross-street search box (#ra-search) reuses the shared, fully-offline
// intersection resolver (shared/cross-street-search.js) — scoped to THIS
// district (a corner outside it is rejected, never a silent pan away).
// ──────────────────────────────────────────────────────────────────────
import { districtLocator } from './geography.js';
import { countsDownload } from './map-counts.js';
import { wireSearch as wireSearchBox, resolveIntersection, buildLocalIndex } from './cross-street-search.js';

const MAX_WEEKS = 8;                       // widest window we ever fetch
const MAX_ROWS = 10000;                    // generous cap (a district's 8wk stays well under)
const RECENCY = [1, 2, 4, 8];              // chip options (weeks)
const DEFAULT_WEEKS = 4;
const HEXR = 13;                           // px hex radius (small = granular)
// teal sequential ramp — validated monotonic-L, distinct from the categorical
// hot/cold palette (persistent=red / emerged=amber / cooled=blue).
const RAMP = ['#d8f3ea', '#a6e3d0', '#6bcbb0', '#2ba98a', '#158066', '#0c5a48'];

const isDark = () => document.documentElement.classList.contains('wa-dark');
const TILE_LIGHT = 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png?key=cb1_345x_1_c35f447893a720bcee1599fe';
const TILE_DARK = 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png?key=cb1_345x_1_c35f447893a720bcee1599fe';
const TILE_OPTS = { subdomains: 'abcd', maxZoom: 19, attribution: '&copy; OpenStreetMap &copy; CARTO' };

// ── date helpers — floating timestamps are NAIVE Pacific local ("2026-07-14T18:14:30.000"),
// so read wall-clock fields off the string; never via new Date() (that applies browser tz). ──
const hourOf = s => parseInt(s.slice(11, 13), 10);
function isoMinusWeeks(iso, weeks) {
  const d = new Date(iso.slice(0, 10) + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - weeks * 7);
  return d.toISOString().slice(0, 10) + iso.slice(10); // keep the exact local time and precision
}
const hourLabel = h => h === 0 ? '12a' : h === 12 ? '12p' : h < 12 ? h + 'a' : (h - 12) + 'p';
const titleCase = s => s ? s[0] + s.slice(1).toLowerCase() : s;
const units = (sig, n) => sig.unit + (n === 1 ? '' : 's');
function hourRange(h) {
  if (h === 0) return 'midnight and 1 a.m.';
  if (h === 11) return '11 a.m. and noon';
  if (h === 12) return 'noon and 1 p.m.';
  if (h === 23) return '11 p.m. and midnight';
  return `${h % 12} and ${h % 12 + 1} ${h < 12 ? 'a.m.' : 'p.m.'}`;
}

export const recentActivityMethod = `
  <h3>How the recent activity map works</h3>
  <p>The source link below the hour bars covers a rectangle around the district.
    The latest matching record in that rectangle sets the end of the selected period.
    The link includes both the start and end times.</p>
  <p>To get the district total, count only rows with source coordinates inside the
    October 2026 police district boundary. The bars show that total by hour, in San Francisco time.
    Selecting hours limits the map and the first count to those hours. The second count
    still covers all hours in the same period.</p>`;

// ── per-signal Socrata shape (abstracts point-geo vs lat/long-column datasets) ──
const sodaUrl = sig => `https://data.sf.gov/resource/${sig.dataset}.json`;
function bboxClause(sig, b) {
  if (sig.geo.kind === 'point')
    return `within_box(${sig.geo.col}, ${b.maxY}, ${b.minX}, ${b.minY}, ${b.maxX})`;
  const { latCol, lngCol } = sig.geo;
  return `${latCol} >= ${b.minY} AND ${latCol} <= ${b.maxY} AND ${lngCol} >= ${b.minX} AND ${lngCol} <= ${b.maxX}`;
}
const selectClause = sig => sig.geo.kind === 'point'
  ? `${sig.nameCol}, ${sig.dateCol}, ${sig.geo.col}`
  : `${sig.nameCol}, ${sig.dateCol}, ${sig.geo.latCol}, ${sig.geo.lngCol}`;
// The eight-week fetch and the reader's selected window share the same upper bound.
function windowQuery(sig, bbox, end, weeks) {
  return {
    '$select': selectClause(sig),
    '$where': `(${sig.where}) AND ${bboxClause(sig, bbox)}` +
      ` AND ${sig.dateCol} >= '${isoMinusWeeks(end, weeks)}' AND ${sig.dateCol} <= '${end}'`,
    '$order': `${sig.dateCol} DESC`,
    '$limit': String(MAX_ROWS),
  };
}
function coordOf(sig, r) {
  if (sig.geo.kind === 'point') {
    const p = r[sig.geo.col];
    if (!p || !p.coordinates) return null;
    return { lng: +p.coordinates[0], lat: +p.coordinates[1] };
  }
  const lat = +r[sig.geo.latCol], lng = +r[sig.geo.lngCol];
  if (!isFinite(lat) || !isFinite(lng) || (lat === 0 && lng === 0)) return null;
  return { lat, lng };
}
// "50 MORRIS ST, SAN FRANCISCO, CA 94107" → "50 MORRIS ST";
// "INTERSECTION EDDY ST, HYDE ST, SAN FRANCISCO, CA 94102" → "EDDY ST, HYDE ST";
// "EDDY ST \\ HYDE ST" (CFS intersection) → "EDDY ST / HYDE ST".
const nameOf = (sig, r) => (r[sig.nameCol] || '')
  .replace(/,?\s*SAN FRANCISCO\b.*$/i, '')        // drop the city/state/zip tail (keep intersections)
  .replace(/^INTERSECTION\s+/i, '')
  .replace(/ \\ /g, ' / ').replace(/\\/g, ' / ').trim();

function bboxOf(feature) {
  let minX = 180, minY = 90, maxX = -180, maxY = -90;
  const g = feature.geometry;
  const polys = g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates];
  for (const poly of polys) for (const ring of poly) for (const [x, y] of ring) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

async function sodaJson(sig, params) {
  const qs = new URLSearchParams(params).toString();
  const res = await fetch(`${sodaUrl(sig)}?${qs}`);
  if (!res.ok) throw new Error(`DataSF request failed (HTTP ${res.status})`);
  return res.json();
}

// Read these before the map is in view so other controls can update the same link
// without losing a selection. A live window is relative to the latest source record.
export function readRecentFilters(params) {
  const weeks = RECENCY.find(w => String(w) === params?.get('recentWeeks')) ?? DEFAULT_WEEKS;
  const parts = params?.get('recentHours')?.split(',') ?? [];
  const hours = parts.every(h => /^(?:[01]?\d|2[0-3])$/.test(h)) ? [...new Set(parts.map(Number))] : [];
  return { weeks, hours };
}

export function writeRecentFilters(params, { weeks, hours }) {
  if (weeks !== DEFAULT_WEEKS) params.set('recentWeeks', weeks);
  if (hours.length) params.set('recentHours', [...hours].sort((a, b) => a - b).join(','));
}

// ── the controller ──
export function initRecentActivity({ geography, districtName, districtFeature, signals,
  filters = readRecentFilters(), onFilterChange }) {
  const el = {
    status: document.getElementById('ra-status'),
    body: document.getElementById('ra-body'),
    signal: document.getElementById('ra-signal'),
    recency: document.getElementById('ra-recency'),
    hours: document.getElementById('ra-hours'),
    map: document.getElementById('ra-map'),
    note: document.getElementById('ra-note'),
    search: document.getElementById('ra-search'),
  };
  if (!el.map || !signals || !signals.length) return;

  const locate = districtLocator(geography);
  const inFeature = (x, y) => locate(x, y).district === districtName;
  const bbox = bboxOf(districtFeature);
  let sig = signals[0];      // active signal
  let allRows = [];          // fetched window rows, PIP-filtered to the district, {lat,lng,name,hour,iso}
  let anchor = null;         // latest dateCol value (data-anchored)
  let weeks = filters.weeks;
  const brushed = new Set(filters.hours); // selected hours (0–23); empty = all hours
  const notifyFilters = () => onFilterChange?.({ weeks, hours: [...brushed] });
  let windowRows = [];       // all hours in the selected district and period
  let mappedRows = [];       // the same selection drives the count and every map redraw
  let loadId = 0;
  let map, hexLayer, searchMarker = null;

  el.note.innerHTML = `
    <div class="ra-caption">
      <strong class="ra-count" role="status"></strong>
      <button type="button" class="ra-clear" hidden>Show all hours</button>
    </div>
    <div class="ra-source"></div>`;
  const count = el.note.querySelector('.ra-count');
  const reset = el.note.querySelector('.ra-clear');
  reset.onclick = () => { brushed.clear(); commitHours(); };

  const status = (msg, kind = 'info') => {
    el.status.hidden = false;
    el.status.className = `ra-status ra-status--${kind}`;
    el.status.textContent = msg;
  };
  const clearStatus = () => { el.status.hidden = true; };

  // ── fetch: anchor (max) then the trailing MAX_WEEKS window in the district bbox ──
  async function load() {
    const id = ++loadId;
    el.body.hidden = true;
    anchor = null;
    status('Loading recent reports from DataSF…');
    clearSearchPin();   // a pin from the previous signal no longer applies
    try {
      const where = `(${sig.where}) AND ${bboxClause(sig, bbox)}`;
      const maxRow = await sodaJson(sig, { '$select': `max(${sig.dateCol}) as mx`, '$where': where });
      if (id !== loadId) return;
      const end = maxRow[0]?.mx;
      if (!end) { status('No recent reports found for this district.', 'empty'); return; }

      const rows = await sodaJson(sig, windowQuery(sig, bbox, end, MAX_WEEKS));
      if (id !== loadId) return;
      if (rows.length >= MAX_ROWS) throw Error('The map result reached its row limit. An incomplete map would undercount activity.');
      anchor = end;
      // map + PIP to the district's real polygon (matches the dashboard, not the native district field)
      allRows = [];
      for (const r of rows) {
        const c = coordOf(sig, r);
        if (!c || !inFeature(c.lng, c.lat)) continue;
        const dt = r[sig.dateCol];
        allRows.push({ lat: c.lat, lng: c.lng, hour: hourOf(dt), iso: dt, name: nameOf(sig, r) });
      }
      clearStatus();
      el.body.hidden = false;    // reveal before creating the Leaflet map so it gets a real size
      if (!map) buildMap();      // map is built once; signal/recency switches just redraw
      redraw();
    } catch (e) {
      if (id !== loadId) return;
      status(`Couldn’t reach DataSF — recent activity is unavailable right now. (${e.message})`, 'error');
      console.error('[recent-activity]', e);
    }
  }

  const rampColor = (frac) => {
    const ramp = isDark() ? [...RAMP].reverse() : RAMP;
    return ramp[Math.max(0, Math.min(5, Math.floor(frac * 5.999)))];
  };

  // ── signal picker (only with ≥2 signals) ──
  function buildSignalPicker() {
    if (!el.signal || signals.length < 2) return;
    el.signal.innerHTML = '';
    signals.forEach(s => {
      const b = document.createElement('button');
      // `test-sig-<key>` is a stable hook for e2e assertions so tests don't break when the chip/label
      // copy is reworded (the visible text is display-only).
      b.className = 'seg' + (s === sig ? ' is-active' : '') + (s.key ? ` test-sig-${s.key}` : '');
      b.textContent = s.chip || s.label;
      b.setAttribute('aria-pressed', String(s === sig));
      b.onclick = () => { if (s === sig) return; sig = s; buildSignalPicker(); load(); };
      el.signal.appendChild(b);
    });
  }

  // ── recency chips ──
  function buildRecency() {
    el.recency.innerHTML = '';
    RECENCY.forEach(w => {
      const b = document.createElement('button');
      b.className = 'seg' + (w === weeks ? ' is-active' : '');
      b.textContent = w === 1 ? 'Last 1 wk' : `Last ${w} wks`;
      b.setAttribute('aria-pressed', String(w === weeks));
      b.onclick = () => { weeks = w; buildRecency(); redraw(); notifyFilters(); };
      el.recency.appendChild(b);
    });
  }

  // ── hour-of-day bars (also the brush). Day-of-week is a weak signal at a single district's
  // volume; hour-of-day is the clean dawn-to-dusk signal, so we collapse to hours. ──
  function redraw() {
    if (!anchor) return;
    const start = isoMinusWeeks(anchor, weeks);
    windowRows = allRows.filter(r => r.iso >= start && r.iso <= anchor);
    const byHour = new Array(24).fill(0);
    windowRows.forEach(r => { byHour[r.hour]++; });

    const q = `${sodaUrl(sig)}?${new URLSearchParams(windowQuery(sig, bbox, anchor, weeks))}`;
    el.note.querySelector('.ra-source').innerHTML =
      `Live from DataSF (<a href="https://data.sf.gov/d/${sig.dataset}" target="_blank" rel="noopener">${sig.dataset}</a>) · ` +
      `${sig.label} in ${titleCase(districtName)} · ` +
      `last ${weeks} week${weeks > 1 ? 's' : ''} through <time>${anchor.slice(0, 10)}</time> · ` +
      `<a href="${q}" target="_blank" rel="noopener">View source rows before district and hour filters&nbsp;↗</a>`;

    drawHours(byHour);
    updateSelection();
  }

  function commitHours() {
    updateSelection();
    notifyFilters();
  }

  function updateSelection() {
    // A previously searched corner may have a different count in the new selection.
    const searchStatus = el.search?.querySelector('.map-search-status');
    if (searchStatus) searchStatus.textContent = '';
    mappedRows = brushed.size ? windowRows.filter(r => brushed.has(r.hour)) : windowRows;
    const total = `${windowRows.length.toLocaleString('en-US')} ${units(sig, windowRows.length)}`;
    const hours = [...brushed].sort((a, b) => a - b);
    if (hours.length) {
      const when = hours.length === 1 ? `between ${hourRange(hours[0])}`
        : `during selected hours (${hours.map(hourLabel).join(', ')})`;
      count.textContent = `${mappedRows.length.toLocaleString('en-US')} of ${total} ${when}`;
    } else {
      count.textContent = total;
    }
    reset.hidden = !hours.length;
    refreshBarsOff();
    drawHexes();
  }

  function drawHours(byHour) {
    const max = Math.max(1, ...byHour);
    const bars = ['<div class="ra-hours__bars">'];
    for (let h = 0; h < 24; h++) {
      const c = byHour[h], avg = c / weeks;
      const label = `${hourLabel(h)} — ${c} ${units(sig, c)} (avg ${avg.toFixed(1)}/wk)`;
      bars.push(
        `<button type="button" class="ra-bar" data-label="${hourLabel(h)}" data-hour="${h}" title="${label}" aria-label="${label}">` +
        (c ? `<span class="ra-bar__fill" style="height:${Math.round((c / max) * 100)}%"></span>` : '') +
        '</button>'
      );
    }
    bars.push('</div><div class="ra-hours__axis">' +
      [0, 6, 12, 18, 23].map(h => `<span>${hourLabel(h)}</span>`).join('') + '</div>');
    el.hours.innerHTML = bars.join('');
  }

  // Live-toggle the dimmed state of every bar from the current `brushed` set (no rebuild during drag).
  function refreshBarsOff() {
    const any = brushed.size > 0;
    el.hours.querySelectorAll('.ra-bar').forEach(b => {
      const selected = brushed.has(+b.dataset.hour);
      b.classList.toggle('ra-bar--off', any && !selected);
      b.setAttribute('aria-pressed', String(selected));
    });
  }

  // Click a bar to toggle that hour; press-and-drag to paint a run of hours (add or remove, decided
  // by the bar the drag starts on). Map + note recompute only on release.
  function wireHourBrush() {
    let dragging = false, mode = 'add';
    const barAt = (x, y) => { const t = document.elementFromPoint(x, y); return t && t.closest ? t.closest('.ra-bar') : null; };
    const paint = h => { if (h == null) return; mode === 'add' ? brushed.add(h) : brushed.delete(h); refreshBarsOff(); };
    el.hours.addEventListener('pointerdown', e => {
      const b = e.target.closest && e.target.closest('.ra-bar');
      if (!b) return;
      e.preventDefault(); dragging = true;
      try { el.hours.setPointerCapture(e.pointerId); } catch (_) {}
      const h = +b.dataset.hour;
      mode = brushed.has(h) ? 'del' : 'add';
      paint(h);
    });
    el.hours.addEventListener('pointermove', e => { if (dragging) { const b = barAt(e.clientX, e.clientY); if (b) paint(+b.dataset.hour); } });
    const end = () => { if (dragging) { dragging = false; commitHours(); } };
    document.addEventListener('pointerup', end);
    document.addEventListener('pointercancel', end);
    // Keyboard and assistive clicks have no pointer gesture.
    el.hours.addEventListener('click', e => {
      const b = e.target.closest('.ra-bar');
      if (!b || e.detail !== 0) return;
      const h = +b.dataset.hour;
      if (brushed.has(h)) brushed.delete(h); else brushed.add(h);
      commitHours();
    });
  }

  // ── clickable hexbin density map ──
  function buildMap() {
    map = L.map(el.map, { scrollWheelZoom: false })
      .fitBounds([[bbox.minY, bbox.minX], [bbox.maxY, bbox.maxX]]);
    L.tileLayer(isDark() ? TILE_DARK : TILE_LIGHT, TILE_OPTS).addTo(map);
    hexLayer = L.layerGroup().addTo(map);
    setTimeout(() => map.invalidateSize(), 0);   // in case the container just un-hid
    map.on('moveend zoomend', drawHexes);
    window.addEventListener('themechange', () => {
      map.eachLayer(l => { if (l.setUrl) l.setUrl(isDark() ? TILE_DARK : TILE_LIGHT); });
      redraw();
    });
  }
  function cubeRound(q, r) {
    let x = q, z = r, y = -x - z;
    let rx = Math.round(x), ry = Math.round(y), rz = Math.round(z);
    const dx = Math.abs(rx - x), dy = Math.abs(ry - y), dz = Math.abs(rz - z);
    if (dx > dy && dx > dz) rx = -ry - rz; else if (dy > dz) ry = -rx - rz; else rz = -rx - ry;
    return [rx, rz];
  }
  function drawHexes() {
    if (!hexLayer) return;
    hexLayer.clearLayers();
    const bins = new Map();
    mappedRows.forEach(n => {
      const p = map.latLngToLayerPoint([n.lat, n.lng]);
      const q = (2 / 3 * p.x) / HEXR;
      const rr = (-1 / 3 * p.x + Math.sqrt(3) / 3 * p.y) / HEXR;
      const [hq, hr] = cubeRound(q, rr);
      const key = hq + ',' + hr;
      const b = bins.get(key) || { hq, hr, count: 0, corners: new Map(), reports: [] };
      b.reports.push(n);
      b.count++;
      b.corners.set(n.name, (b.corners.get(n.name) || 0) + 1);
      bins.set(key, b);
    });
    const max = Math.max(1, ...[...bins.values()].map(b => b.count));
    bins.forEach(b => {
      const cx = HEXR * 1.5 * b.hq, cy = HEXR * Math.sqrt(3) * (b.hr + b.hq / 2);
      const verts = [];
      for (let i = 0; i < 6; i++) {
        const a = Math.PI / 180 * (60 * i);
        verts.push(map.layerPointToLatLng(L.point(cx + HEXR * Math.cos(a), cy + HEXR * Math.sin(a))));
      }
      function popup() {
        const content = document.createElement('div');
        content.className = 'ra-pop';
        content.innerHTML = `<strong>${b.count} ${units(sig, b.count)}</strong>` +
          `<span class="sub"> · ${b.corners.size} location${b.corners.size > 1 ? 's' : ''}</span>` +
          '<table><thead><tr><th>Location</th><th class="n">Count</th></tr></thead><tbody></tbody></table>';
        const body = content.querySelector('tbody');
        for (const [name, count] of [...b.corners].sort((a, c) => c[1] - a[1])) {
          const row = body.insertRow();
          row.insertCell().textContent = name || 'unnamed';
          const value = row.insertCell();
          value.className = 'n';
          value.textContent = count;
        }
        content.append(countsDownload('Download hexagon counts', `${sig.key}-${districtName}-hexagon`, () => {
          const counts = new Map();
          for (const report of b.reports) {
            const day = report.iso.slice(0, 10);
            const key = JSON.stringify([day, report.hour, report.name]);
            const row = counts.get(key) || [day, report.hour, report.name || 'unnamed', 0];
            row[3]++;
            counts.set(key, row);
          }
          return [
            ['Source', 'Measure', 'District', 'Window start', 'Window end', 'Date', 'Hour (SF)', 'Location', 'Records'],
            ...[...counts.values()].map(row => [sig.dataset, sig.label, titleCase(districtName),
              isoMinusWeeks(anchor, weeks), anchor, ...row]),
          ];
        }));
        return content;
      }
      L.polygon(verts, {
        className: 'ra-hex', color: isDark() ? '#1e293b' : '#ffffff', weight: 1,
        fillColor: rampColor(b.count / max), fillOpacity: 0.82,
      }).bindTooltip(`${b.count} ${units(sig, b.count)} — click for locations`)
        .bindPopup(popup, { maxWidth: 280 })
        .addTo(hexLayer);
    });
  }

  // ── cross-street search (fully offline; district-scoped) ──
  function dropSearchPin(lat, lng, label) {
    if (!map) return;
    clearSearchPin();
    map.setView([lat, lng], Math.max(map.getZoom(), 16));
    searchMarker = L.marker([lat, lng], {
      icon: L.divIcon({ className: 'search-marker', html: '<span class="search-marker__pin"></span>',
        iconSize: [22, 22], iconAnchor: [11, 11] }),
      keyboard: false,
    }).addTo(map);
    if (label) searchMarker.bindTooltip(label, { direction: 'top', offset: [0, -12] });
  }
  function clearSearchPin() { if (searchMarker) { searchMarker.remove(); searchMarker = null; } }

  function wireSearch() {
    if (!el.search) return;
    // Local tier = corners in the current map selection. City tier
    // = the baked SF corner index, gated to this district so a hit outside it is rejected, not panned to.
    const inDistrict = (lat, lng) => inFeature(lng, lat);
    wireSearchBox({
      container: el.search, landmark: 'Most recent activity',
      placeholder: 'e.g. 16th & Mission',
      onClear: clearSearchPin,
      onSearch: async (query, { setStatus }) => {
        if (!map) { setStatus('Map still loading — try again in a moment', true); return; }
        const selection = mappedRows;
        const r = await resolveIntersection(query, { localIndex: buildLocalIndex(selection), inDistrict });
        if (selection !== mappedRows || !anchor) return;
        switch (r.status) {
          case 'need-two':
            setStatus('Enter two cross streets (e.g. 16th & Mission)', true); break;
          case 'local':
            dropSearchPin(r.lat, r.lng, r.name);
            setStatus(`${r.count} ${units(sig, r.count)} at ${r.name} in this selection`); break;
          case 'city':
            // Block-level attribution (CFS snaps to the nearest named node) means a busy corner's
            // reports can land one node over — soften instead of implying it's clean.
            dropSearchPin(r.lat, r.lng, r.name);
            setStatus(r.nearby ? 'None logged at this exact corner — see nearby hexes'
                               : 'No reports at this corner in this selection'); break;
          case 'out-of-district':
            setStatus(`That corner is outside ${titleCase(districtName)} — this map covers only ${titleCase(districtName)}.`, true); break;
          case 'none':
            setStatus('No matching corner in SF', true); break;
          default:
            setStatus('Search failed', true);
        }
      },
    });
  }

  buildSignalPicker();
  buildRecency();
  wireHourBrush();
  wireSearch();
  load();
}
