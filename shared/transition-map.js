import { blockChange, monthlyChart, periodSummary } from './hotspot-chart.js';
import { DOT_SIZE_CAP, formatSpan } from './hotspot-periods.js';
import { districtLocator } from './geography.js';
let locate, lastGeo;
// ──────────────────────────────────────────────────────────────────────
// Hotspot map compares two periods using the change in each block’s district.
// Classified ~block cells (persistent/cooled/emerged) at every zoom level; the
// popup compares monthly counts and offers a breakdown of report
// types for that block (which lazy-loads the per-report markers dataset).
// Built on presence signals only (D8). CARTO light/dark tiles follow the OS.
//
// The cross-street search primitives (tokenizer, matcher, baked SF corner index)
// now live in shared/cross-street-search.js so the recent-activity hexbins and
// the hypothesis picker can reuse them; this module keeps only the hotspot-cell-
// aware tiering (searchIntersections) + the Leaflet actions on its own map.
// ──────────────────────────────────────────────────────────────────────
import { streetTokens, matchIndex, distMeters, NEARBY_M, ensureCityIntersections } from './cross-street-search.js';
import { CITYWIDE, isCitywide } from './districts.js';

// Light uses CARTO Voyager for noticeably clearer street labels than Positron; dark stays Dark Matter
// (Voyager has no dark variant). Street names are part of the basemap, drawn under the data dots.
const TILE_LIGHT = 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png?key=cb1_345x_1_c35f447893a720bcee1599fe';
const TILE_DARK = 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png?key=cb1_345x_1_c35f447893a720bcee1599fe';
const TILE_OPTS = {
  subdomains: 'abcd', maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
};
export const CATEGORY = {
  persistent: { label: 'Persistently hot', color: '#dc2626', blurb: 'Hot in both periods and did not qualify as cooled.' },
  emerged: { label: 'Newly emerged', color: '#f59e0b', blurb: 'Crossed the hotspot threshold and rose faster than the district.' },
  cooled: { label: 'Cooled', color: '#2563eb', blurb: 'Hot in the earlier period. Reports per month fell here, even after accounting for the district trend.' },
};

const isDark = () => document.documentElement.classList.contains('wa-dark');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const titleCase = s => s.charAt(0) + s.slice(1).toLowerCase();

export const TIME_BUCKETS = {
  morning: { label: 'Morning', range: '6am–noon', hours: [6, 7, 8, 9, 10, 11] },
  afternoon: { label: 'Afternoon', range: 'noon–6pm', hours: [12, 13, 14, 15, 16, 17] },
  evening: { label: 'Evening', range: '6pm–10pm', hours: [18, 19, 20, 21] },
  night: { label: 'Late night', range: '10pm–6am', hours: [22, 23, 0, 1, 2, 3, 4, 5] },
};

export function getTimeBucket(hour) {
  if (hour < 0) return null;
  for (const [key, { hours }] of Object.entries(TIME_BUCKETS)) {
    if (hours.includes(hour)) return key;
  }
  return null;
}

// ── global Day/Night filter — mirrors build/tod.py exactly ──
// DAY = 06:00–19:59, NIGHT = 20:00–05:59. Drives the marker layer + cell-details; the cell
// classification is filtered upstream by the orchestrator (via classify.js monthlyKey).
const DAY_START = 6, NIGHT_START = 20;
export function todBucket(hour) {
  if (hour == null || hour < 0) return 'night';   // never happens (0 nulls verified); safety net
  return hour >= DAY_START && hour < NIGHT_START ? 'day' : 'night';
}
let todFilter = 'both';   // 'both' | 'day' | 'night'
/** Set the global day/night filter. Cell classification is filtered upstream (classify.js); the
 *  per-cell report breakdown recomputes when its popup is (re)opened. */
export function setTodFilter(f) {
  todFilter = f === 'day' || f === 'night' ? f : 'both';
}
const passesTod = hour => mapTodFilter
  ? mapTodFilter.has(getTimeBucket(hour))
  : todFilter === 'both' || todBucket(hour) === todFilter;

// ── Day/Night split view (marker coloring) ──────────────────────────────
// Combined (default) = classification circles. Split = each cell drawn as a day/night pie:
// SIZED by window volume (same radius as combined) and SPLIT by the cell's day-vs-night share.
// The share comes from the baked monthly_day/monthly_night arrays summed over the active window,
// surfaced on each cell as `nightPct` by the orchestrator (see app.js renderMap). A cell with no
// day/night volume has nightPct == null and falls back to its classification circle — never a
// fabricated 50/50. Amber = day, indigo = night (own legend; distinct from the category colors).
const DAY_COLOR = '#e08a1e', NIGHT_COLOR = '#4f46e5';
let splitView = false;
/** Set day/night split-marker mode. The caller re-renders the map afterwards (renderMap), so the
 *  split share and marker size always reflect the SAME classification pass — no stale flash. */
export function setSplitView(on) { splitView = !!on; }
export function getSplitView() { return splitView; }

let map = null, tile = null, boundary = null, cellLayer = null;
let lastCells = [], lastDistrict = '', lastVisible = null;
// Markers dataset — lazy-loaded for the per-cell report breakdown (no longer a map layer).
let markerKey = null, markerData = null, markerLoader = null, markerLoading = false;
// Deep-link state: which intersection/block CELL is "expanded" (its popup pinned open), the one
// queued to re-open on a shared-link load, and the callback that mirrors map state into the URL.
let selectedCellId = null, pendingCellId = null, onState = null;
// Cross-street search: cellId→marker registry (to open a rendered hotspot's popup), the temporary
// result pin, and a cached intersection index (rebuilt when the signal/cells change).
const cellMarkers = new Map();
let searchMarker = null, intersectionIndex = null, intersectionIndexKey = null;

// ── Map-level time-of-day filter (granular: morning/afternoon/evening/night) ──
// Drives the cell classification in app.js (which sums the baked `monthly_tod` arrays); this setter is
// kept so app.js can mirror its state here without other modules needing to know the internals.
let mapTodFilter = null;  // null = all, or Set of bucket names

/** Set the map-level granular time-of-day filter (state mirror for app.js). */
export function setMapTodFilter(filter) {
  mapTodFilter = filter;
}

function ensureMap(el) {
  if (map) return;
  map = L.map(el, { scrollWheelZoom: true }).setView([37.785, -122.42], 13);
  tile = L.tileLayer(isDark() ? TILE_DARK : TILE_LIGHT, TILE_OPTS).addTo(map);
  cellLayer = L.layerGroup().addTo(map);
  const picker = document.getElementById('hotspot-list');
  const open = document.getElementById('open-hotspot');
  open.addEventListener('click', () => {
    if (!focusCellById(picker.value)) return;
    const marker = cellMarkers.get(picker.value);
    const popup = marker.getPopup().getElement();
    const content = popup.querySelector('.leaflet-popup-content');
    content.tabIndex = -1;
    content.setAttribute('role', 'region');
    content.setAttribute('aria-label', picker.selectedOptions[0].text);
    content.focus();
    popup.onkeydown = event => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      marker.closePopup();
    };
    marker.once('popupclose', () => {
      if (popup.contains(document.activeElement) || document.activeElement === document.body) open.focus();
    });
  });
  map.on('moveend', emitState);   // while a cell is pinned, keep its zoom/center fresh in the URL
  window.__map = map;   // exposed for e2e tests to drive zoom/center deterministically
  window.addEventListener('themechange', () => {
    if (tile) tile.setUrl(isDark() ? TILE_DARK : TILE_LIGHT);
  });
  // Web Awesome adds card padding when it upgrades. Leaflet can otherwise
  // keep the wider pre-upgrade size, even after the map is visible.
  new ResizeObserver(() => map.invalidateSize()).observe(el);
}

// ── URL state sync ──────────────────────────────────────────────────────
// State is tied to a PINNED CELL: while a block/intersection cell's popup is open we persist its id
// plus the current zoom/center; with nothing pinned we emit `null` so the orchestrator cleans the URL.
// So a plain load or a district switch leaves a clean URL.
function emitState() {
  if (!onState || !map) return;
  if (selectedCellId) {
    const c = map.getCenter();
    onState({ zoom: map.getZoom(), center: { lat: c.lat, lng: c.lng }, cell: selectedCellId });
  } else {
    onState(null);
  }
}

/** Register a callback that receives map state ({zoom,center,cell}) — or null to clear — for the URL. */
export function onMapState(fn) { onState = fn; }

/** Force a state emit (e.g. after a signal toggle re-rendered the cells without moving the map). */
export function notifyState() { emitState(); }

/** Queue a cell id to re-open on the next renderCells (call BEFORE renderCells, e.g. on deep-link load). */
export function queueRestore(cellId) { pendingCellId = cellId || null; }

/** A pin from another district must not move the new map back to the old district. */
export function restoreMapView({ center, zoom, cell }) {
  // renderCells opens matching pins (including legacy IDs) before this runs.
  if (!map || (cell && !selectedCellId)) return;
  map.getContainer().scrollIntoView({ block: 'center' });
  map.setView([center.lat, center.lng], zoom);
}

/** Draw (or redraw) the boundary for the active district and zoom to it.
 *  Citywide draws every district boundary and fits the whole city. */
export function focusDistrict(el, geojson, districtName) {
  ensureMap(el);
  if (boundary && lastDistrict === districtName && lastGeo === geojson) return;
  if (boundary) boundary.remove();
  const upper = districtName.toUpperCase();
  if (lastGeo !== geojson) { lastGeo = geojson; locate = districtLocator(geojson); }
  const feats = isCitywide(districtName)
    ? geojson.features
    : geojson.features.filter(f => f.properties.district === upper);
  boundary = L.geoJSON({ type: 'FeatureCollection', features: feats }, {
    style: { color: '#64748b', weight: 2, fill: false, opacity: 0.7, dashArray: '4 3' },
  }).addTo(map);
  if (feats.length) map.fitBounds(boundary.getBounds(), { padding: [16, 16], animate: false });
}

/** Tell the map which marker dataset to lazy-load for the per-cell report breakdown. */
export function setMarkers(key, loaderFn) {
  if (key !== markerKey) { markerKey = key; markerData = null; markerLoader = loaderFn; }
}

function popupWidth(expanded = false) {
  return Math.min(expanded ? 340 : 280, map.getSize().x - 60);
}

/**
 * Render the transition cells for the active district (zoomed-out view).
 * @returns counts per category (for the active district)
 */
export function renderCells(cells, districtName, visible, periods, showComparison) {
  if (!map) return {};
  const span = periods.selected;
  const width = popupWidth();
  const restore = pendingCellId || selectedCellId;
  pendingCellId = null;
  intersectionIndex = null;
  lastCells = cells; lastDistrict = districtName; lastVisible = visible;
  cellLayer.clearLayers();
  cellMarkers.clear();
  clearSearchResult();   // drop any stale search pin on district/window change (fixes lingering marker)
  const counts = { persistent: 0, cooled: 0, emerged: 0 };
  const options = [];
  const cw = isCitywide(districtName);   // Citywide renders every cell, not just one district's
  for (const c of cells) {
    if (!cw && c.district !== districtName) continue;
    counts[c.category] = (counts[c.category] || 0) + 1;
    if (!visible.has(c.category)) continue;
    const meta = CATEGORY[c.category];
    const r = 5 + Math.sqrt(Math.min(DOT_SIZE_CAP, c.total));
    // The grid key includes the district. Honor old centroid links too.
    const cellId = c.grid;
    const location = c.name || `${c.lat.toFixed(4)}, ${c.lng.toFixed(4)}`;
    const label = `${location} · ${titleCase(c.district)} · ${meta.label} · ${c.total} ${c.total === 1 ? 'report' : 'reports'}`;
    options.push(new Option(label, cellId));
    let cm;
    if (splitView && c.nightPct != null) {
      // Day/Night pie via a divIcon conic-gradient: sized by volume, split by real day/night share.
      const size = Math.round(r * 2);
      const nightPct = Math.round(c.nightPct);
      cm = L.marker([c.lat, c.lng], {
        title: label,
        icon: L.divIcon({
          className: 'split-marker',
          html: `<span class="split-marker__pie" style="width:${size}px;height:${size}px;` +
            `background:conic-gradient(${NIGHT_COLOR} 0 ${nightPct}%, ${DAY_COLOR} ${nightPct}% 100%)"></span>`,
          iconSize: [size, size], iconAnchor: [size / 2, size / 2],
        }),
      });
    } else {
      cm = L.circleMarker([c.lat, c.lng], {
        radius: r, color: meta.color, weight: 1.5, fillColor: meta.color, fillOpacity: 0.55,
      });
    }
    const district = titleCase(c.district);
    cm.bindPopup(
      (c.name ? `<div class="cell-loc">${esc(c.name)}</div>` : '') +
      `<strong>${meta.label}</strong> · ${esc(district)}` +
      periodSummary(c, periods) +
      '<div class="block-chart"></div>' +
      `<div class="block-change">${esc(blockChange(c, periods, district))}</div>` +
      (c.recovered?.some(Boolean) ? `<small>Estimated locations included · ${c.recovered[1]} selected, ${c.recovered[0]} earlier</small>` : '') +
      '<div class="block-download"></div>' +
      `<button class="cell-details-btn" data-lat="${c.lat}" data-lng="${c.lng}">View reports by time of day</button>` +
      `<div class="cell-details" hidden></div>`, {
        maxWidth: width, minWidth: width, maxHeight: map.getSize().y - 150,
        autoPanPaddingTopLeft: L.point(6, 80), // keep clear of the zoom buttons
      }
    );
    cm.on('popupopen', () => {
      selectedCellId = cellId; emitState();   // click → pin + shareable URL
      const popupEl = cm.getPopup().getElement();
      showComparison(c, popupEl);
      // Only build the chart for the open block, even on a citywide map.
      const draw = () => fitPopup(cm.getPopup(), c, periods);
      draw();
      map.on('resize', draw);
      cm.once('popupclose', () => map.off('resize', draw));
      // Keep clicks on the popup's own controls (the breakdown button and the time filters injected by
      // showCellDetails) from bubbling to the map — otherwise Leaflet's closePopupOnClick treats them
      // as a map click and closes the popup instead of running the handler. Leaflet's own
      // disableClickPropagation doesn't cover these (it checks its skip-flag on the direct target
      // only), so guard the content node once per popup element.
      const content = popupEl?.querySelector('.leaflet-popup-content');
      if (content && !content._detailsClickGuard) {
        content._detailsClickGuard = true;
        L.DomEvent.on(content, 'click', L.DomEvent.stopPropagation);
      }
      const btn = popupEl?.querySelector('.cell-details-btn');
      btn?.addEventListener('click', () => showCellDetails(c.grid, span, popupEl, draw));
    });
    cm.on('popupclose', () => {
      if (selectedCellId !== cellId) return;
      selectedCellId = null;
      showComparison(null);
      emitState();
    });
    cm.addTo(cellLayer);
    cellMarkers.set(cellId, cm);   // registry for cross-street search to open this hotspot
    if (cellId === restore || `${c.lat.toFixed(4)}_${c.lng.toFixed(4)}` === restore) cm.openPopup();   // deep-link target
  }
  const picker = document.getElementById('hotspot-list');
  const previous = selectedCellId || picker.value;
  picker.replaceChildren(...options.sort((a, b) => a.text.localeCompare(b.text)));
  if (cellMarkers.has(previous)) picker.value = previous;
  if (!options.length) picker.add(new Option('No matching hotspots', ''));
  picker.disabled = document.getElementById('open-hotspot').disabled = !options.length;
  return counts;
}

// ── cell details panel — incident-type breakdown with time-of-day filtering ──
function getMarkersForCell(grid, span, data) {
  // Python buckets the original full precision point before any display rounding.
  const epoch = Date.parse(data.epoch);
  const first = (Date.parse(span[0]+'-01') - epoch) / 86400000;
  const [year,month] = span[1].split('-').map(Number);
  const end = (Date.UTC(year,month,1) - epoch) / 86400000;
  return data.pts.filter(pt => pt.at(-1) === grid && pt[2] >= first && pt[2] < end && passesTod(pt[3]));
}

function computeBreakdown(markers, fields, hourFilter = null) {
  const typeFieldIdx = fields.findIndex(f =>
    ['Reported as', 'Type', 'Call type', 'call_type_original_desc'].includes(f.label)
  );
  if (typeFieldIdx < 0 || !markers.length) return [];

  const field = fields[typeFieldIdx];
  const counts = {};
  const fieldOffset = 4; // pts layout: [lat, lng, day, hour, ...fields]

  markers.forEach(pt => {
    const hour = pt[3];
    if (hourFilter && !hourFilter.includes(getTimeBucket(hour))) return;
    const rawVal = pt[fieldOffset + typeFieldIdx];
    const val = field.coded ? (field.values[rawVal] || '') : (rawVal || '');
    counts[val] = (counts[val] || 0) + 1;
  });

  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);
}

function renderBreakdownTable(breakdown) {
  if (!breakdown.length) return '<em class="cell-details__empty">No reports at this location</em>';
  const total = breakdown.reduce((s, [, c]) => s + c, 0);
  const rows = breakdown.map(([type, count]) => {
    const pct = Math.round((count / total) * 100);
    return `
      <tr class="breakdown-row">
        <th scope="row">${esc(type.replaceAll('_', ' ') || '(blank)')}</th>
        <td><span class="breakdown-bar" aria-hidden="true" style="--pct:${pct}%"></span><span class="breakdown-count">${count}</span></td>
      </tr>`;
  }).join('');
  return `<table class="breakdown-table" aria-label="Reports by type">
    <thead><tr><th scope="col">Report type</th><th scope="col">Reports</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
}

async function showCellDetails(grid, span, popupEl, draw) {
  if (!markerData && markerLoader && !markerLoading) {
    markerLoading = true;
    try { markerData = await markerLoader(); } finally { markerLoading = false; }
  }
  if (!markerData) return;

  const detailsEl = popupEl?.querySelector('.cell-details');
  if (!detailsEl) return;

  const cellMarkers = getMarkersForCell(grid, span, markerData);

  const choices = Object.entries(TIME_BUCKETS).flatMap(([key, { label, range, hours }]) => {
    if (!hours.some(passesTod)) return [];
    // The page Day/Night boundary divides Evening at 8pm.
    const time = hours.every(passesTod) ? range : (todFilter === 'day' ? '6pm–8pm' : '8pm–10pm');
    return [{ key, label, time }];
  });
  const controls = choices.length === 1
    ? `<span>${choices[0].label} · ${choices[0].time}</span>`
    : [{ key: 'all', label: 'All' }, ...choices].map(({ key, label, time }) =>
      `<button type="button" class="tod-chip${key === 'all' ? ' is-active' : ''}" data-tod="${key}"
        aria-pressed="${key === 'all'}">${label}${time ? ' <small>' + time + '</small>' : ''}</button>`
    ).join('');

  detailsEl.innerHTML = `
    <div class="cell-details__header">${formatSpan(span)} · ${cellMarkers.length} source-located report${cellMarkers.length !== 1 ? 's' : ''}</div>
    <div class="cell-details__filter" role="group" aria-label="Time of day">
      ${controls}
    </div>
    <div class="cell-details__breakdown"></div>`;
  detailsEl.hidden = false;

  const filterBtns = detailsEl.querySelectorAll('.tod-chip');
  const breakdownEl = detailsEl.querySelector('.cell-details__breakdown');

  const renderBd = (filter) => {
    const breakdown = computeBreakdown(cellMarkers, markerData.fields, filter);
    breakdownEl.innerHTML = renderBreakdownTable(breakdown);
  };
  // Keep the filters and results in view when the table grows, including after an empty filter.
  const revealRows = () => {
    const content = popupEl.querySelector('.leaflet-popup-content');
    content.scrollTop = content.scrollHeight - Math.max(content.clientHeight, detailsEl.offsetHeight);
  };

  filterBtns.forEach(btn => {
    btn.onclick = () => {
      filterBtns.forEach(b => {
        b.classList.toggle('is-active', b === btn);
        b.setAttribute('aria-pressed', String(b === btn));
      });
      const tod = btn.dataset.tod;
      renderBd(tod === 'all' ? null : [tod]);
      revealRows();
    };
  });

  renderBd(null);
  popupEl.querySelector('.cell-details-btn')?.remove();
  draw();
  revealRows();
}

function fitPopup(popup, cell, periods) {
  // Leave room for Leaflet's outer margins on narrow maps. Reflow the live DOM
  // because popup.update() would restore the original HTML and erase the details.
  if (!popup.isOpen()) return;
  const el = popup.getElement();
  const width = popupWidth(!!el.querySelector('.cell-details:not([hidden])'));
  popup.options.minWidth = popup.options.maxWidth = width;
  // Use the full expanded width without stretching the chart vertically over the report rows.
  el.querySelector('.block-chart').innerHTML = monthlyChart(cell.displaySeries, periods, width);
  popup._updateLayout?.();
  popup._updatePosition?.();
  popup._adjustPan?.();
}

// ── Cross-street search (local activity data first, then the baked authoritative SF corner index) ──
// Tokenizer / matcher / baked-index loader now live in shared/cross-street-search.js (imported above);
// this file keeps only the hotspot-cell-aware index + tiering + the Leaflet actions on its own map.

async function ensureMarkerData() {
  if (!markerData && markerLoader && !markerLoading) {
    markerLoading = true;
    try { markerData = await markerLoader(); } finally { markerLoading = false; }
  }
  return markerData;
}

/** Build (and cache) the intersection index for the active signal: hotspot cells + all reported
 *  marker intersections, deduped by normalized key (hotspot entries win). */
async function buildIntersectionIndex() {
  const key = markerKey || '';
  if (intersectionIndex && intersectionIndexKey === key) return intersectionIndex;
  const seen = new Map();   // normKey → entry
  const hotspots = new Set();
  for (const c of lastCells) {
    if (!isCitywide(lastDistrict) && c.district !== lastDistrict) continue;
    if (!c.category) continue;
    hotspots.add(c.grid);
    if (!c.name) continue;
    const tokens = streetTokens(c.name);
    const nk = [...tokens].sort().join(' ');
    seen.set(nk, { key: nk, tokens, name: c.name, lat: c.lat, lng: c.lng,
      isHotspot: true, cellId: c.grid });
  }
  const md = await ensureMarkerData();
  if (md?.pts) {
    const { coordScale, pts } = md;
    for (const pt of pts) {
      if (!isCitywide(lastDistrict) && !pt.at(-1).startsWith(lastDistrict.toUpperCase() + '/')) continue;
      const name = md.fields[0]?.coded ? md.fields[0].values[pt[4]] : pt[4];
      if (!name) continue;
      const tokens = streetTokens(name);
      const nk = [...tokens].sort().join(' ');
      // An address can be the primary label of a block with several intersections.
      const cellId = pt.at(-1), isHotspot = hotspots.has(cellId);
      if (seen.has(nk) && (seen.get(nk).isHotspot || !isHotspot)) continue;
      seen.set(nk, { key: nk, tokens, name, lat: pt[0] / coordScale, lng: pt[1] / coordScale, isHotspot, cellId });
    }
  }
  intersectionIndex = [...seen.values()];
  intersectionIndexKey = key;
  return intersectionIndex;
}

/**
 * Search for an intersection. Purely local/offline — no external geocoder. Returns a tiered result:
 *   { status:'need-two' }                              — need two cross streets
 *   { status:'local', isHotspot, cellId?, lat,lng,name } — matched our data (hotspot or reported corner)
 *   { status:'city', lat,lng,name, nearby, nearName? }  — a real SF corner (baked DataSF index); no
 *        activity logged AT it, but `nearby` is true when tracked activity sits within NEARBY_M
 *        (nearName = that nearest tracked corner) — softens the "no activity" note honestly.
 *   { status:'none' }                                  — not a matchable SF corner (gibberish/typo)
 *   { status:'error' }                                 — city index failed to load
 */
export async function searchIntersections(query) {
  const qTokens = streetTokens(query);
  if (qTokens.size < 2) return { status: 'need-two' };
  const qkey = [...qTokens].sort().join(' ');
  const q = [...qTokens];

  // Tiers 1–2: our own activity data (tracked hotspot / reported corner).
  const idx = await buildIntersectionIndex();
  const local = matchIndex(idx, qkey, q, true);
  if (local) return { status: 'local', ...local };

  // Tier 3: authoritative baked SF corner index (every real corner, incl. zero-activity ones).
  let city;
  try { city = await ensureCityIntersections(); }
  catch { return { status: 'error' }; }
  const hit = matchIndex(city, qkey, q, false);
  if (!hit) return {status:'none'};
  const mapped = locate(hit.lng,hit.lat).district;
  if (!mapped || (!isCitywide(lastDistrict) && mapped !== lastDistrict.toUpperCase()))
    return {status:'out-of-district'};

  // Match the exact grid square before falling back to a nearby-corner hint.
  const grid = [mapped, +hit.lat.toFixed(3), +hit.lng.toFixed(3)].join('/');
  if (lastCells.some(c => c.grid === grid && c.category))
    return { status:'local', isHotspot:true, cellId:grid, lat:hit.lat, lng:hit.lng, name:hit.name };

  // Is tracked activity logged just off this corner (block-level attribution)? Find the nearest.
  let near = null;
  for (const e of idx) {
    const d = distMeters(hit.lat, hit.lng, e.lat, e.lng);
    if (d <= NEARBY_M && (!near || d < near.d)) near = { d, name: e.name };
  }
  return { status: 'city', lat: hit.lat, lng: hit.lng, name: hit.name,
    nearby: !!near, nearName: near?.name };
}

/** Open a rendered hotspot's popup (reuses the click/pin/shareable-URL path). Returns false if the
 *  cell isn't currently on the map (e.g. its category is filtered off). */
export function focusCellById(cellId) {
  clearSearchResult();
  const cm = cellMarkers.get(cellId);
  if (!cm || !map) return false;
  map.setView(cm.getLatLng(), Math.max(map.getZoom(), 15));
  cm.openPopup();
  return true;
}

/** Drop/replace a single temporary result pin for a searched location. */
export function showSearchResult(lat, lng, label) {
  if (!map) return;
  clearSearchResult();
  map.setView([lat, lng], Math.max(map.getZoom(), 16));
  searchMarker = L.marker([lat, lng], {
    icon: L.divIcon({ className: 'search-marker', html: '<span class="search-marker__pin"></span>',
      iconSize: [22, 22], iconAnchor: [11, 11] }),
    keyboard: false,
  }).addTo(map);
  if (label) searchMarker.bindTooltip(esc(label), { direction: 'top', offset: [0, -12] });
}

/** Remove the temporary search result pin (on Escape, new search, or district/window change). */
export function clearSearchResult() {
  if (searchMarker) { searchMarker.remove(); searchMarker = null; }
}
