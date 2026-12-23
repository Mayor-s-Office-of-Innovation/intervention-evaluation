import { coverage, reconcile, placeCoverage, period, comparisons, method, loadLocations } from '../../shared/locations.js';
let locations;
// ──────────────────────────────────────────────────────────────────────
// Orchestration — per-district pages (hash router) over the pre-baked JSON.
// Consolidated layout (plan D15): two compact SUCCESS cards (Encampments,
// 911 unhoused calls — want DOWN), one focused chart with a selector
// (Aggregate=sum · Encampment · 911), a detail strip under it, and HSOC as a
// RESPONSE signal below (the theft-arrests analog — not a success target, D8).
// Plus the fixed-Lurie transition map (D11/D12) and the methodology footnote (D7).
// ──────────────────────────────────────────────────────────────────────
import { loadAggregates, loadProvenance, loadTransitionMeta, loadTransitions, loadMarkers } from '../../shared/data.js';
import { renderChart } from '../../shared/chart.js';
import {
  monthIndex, prettyMonth, trend12, trailing12Line, priorYearLine, fmtPct, momentumN,
} from '../../shared/rollup.js';
import {
  CATEGORY, focusDistrict, renderCells, setSparkMeta, setMarkers,
  onMapState, notifyState, queueRestore, restoreMapView, setTodFilter,
  TIME_BUCKETS, setMapTodFilter, setSplitView, getSplitView,
} from '../../shared/transition-map.js';
import { classifyCells, ymRange, districtTide } from '../../shared/classify.js';
import { wireSplitToggle, refreshSplitToggle, wireSearch } from '../../shared/hotspots-panel.js';
import { initRecentActivity } from '../../shared/recent-activity.js';
import { DISTRICTS, CITYWIDE, fromHash, isCitywide } from '../../shared/districts.js';

// Evergreen recent-activity signals — mirror unhoused/build/signals.py filters verbatim.
// encampment = 311 (lat/long cols); cfs_presence = SFPD CFS union (sit/lie + homeless complaint).
const RECENT_SIGNALS = [
  {
    key: 'encampment', dataset: 'vw6y-z8j6', dateCol: 'requested_datetime',
    where: "(service_name IN ('Encampment','Encampments') OR (service_name='General Request' AND lower(service_subtype) LIKE '%homeless%'))",
    geo: { kind: 'latlong', latCol: 'lat', lngCol: 'long' }, nameCol: 'address',
    label: '311 encampment and unhoused reports', chip: '311 encampment & unhoused',
  },
  {
    key: 'cfs_presence', dataset: '2zdj-bwza', dateCol: 'received_datetime',
    where: "call_type_final_desc IN ('SIT/LIE ENFORCEMENT','HOMELESS COMPLAINT') AND onview_flag IN ('N','HSOC') AND dup_cad_number IS NULL",
    geo: { kind: 'point', col: 'intersection_point' }, nameCol: 'intersection_name',
    label: '911 presence calls (sit/lie + homeless)', chip: '911 presence',
  },
];

const $ = sel => document.querySelector(sel);

// ── deep-linkable map state (query string; the district stays in the hash) ──
// Written with replaceState so panning/zooming/opening cell popups never piles up Back-button history,
// but the URL is always shareable. Only populated while a block/intersection cell is pinned (emitState).
let pendingRestore = null;   // a parsed {center,zoom,sig,cell} to apply on first map render
let lastMapState = null;
function parseUrlParams() {
  const p = new URLSearchParams(location.search);
  const out = { win: null, map: null };
  const w = p.get('w');
  if (w && w.includes('_')) {
    const [a, b] = w.split('_');
    const lo = AGG.months.indexOf(a), hi = AGG.months.indexOf(b);
    if (lo >= 0 && hi >= lo) out.win = { lo, hi };
  }
  if (p.has('z') && p.has('ll')) {
    const [lat, lng] = (p.get('ll') || '').split(',').map(Number);
    const zoom = parseInt(p.get('z'), 10);
    if ([lat, lng, zoom].every(Number.isFinite))
      out.map = { center: { lat, lng }, zoom, sig: p.get('sig'), cell: p.get('cl') };
  }
  return out;
}
// One writer for both the analysis window (w=startYM_endYM) and the pinned-cell map view (z/ll/sig/cl).
function syncUrl() {
  const p = new URLSearchParams();
  if (win && !(win.lo === lurieIdx && win.hi === latestCompleteIdx))
    p.set('w', `${AGG.months[win.lo]}_${AGG.months[win.hi]}`);
  if (lastMapState) {
    p.set('z', String(lastMapState.zoom));
    p.set('ll', `${lastMapState.center.lat.toFixed(5)},${lastMapState.center.lng.toFixed(5)}`);
    p.set('sig', mapSignal);
    if (lastMapState.cell) p.set('cl', lastMapState.cell);
  }
  const qs = p.toString();
  history.replaceState(null, '', qs ? `${location.pathname}?${qs}${location.hash}` : location.pathname + location.hash);
}
function onMapStateChange(state) { lastMapState = state; syncUrl(); }

let AGG, PROV, TMETA, GEO;
let active = 'Northern';
let focus = 'aggregate';          // 'aggregate' | 'encampment' | 'cfs_presence'
let encOnly = false;              // dedicated-category sub-view (only when focus === 'encampment')
let mapSignal = 'encampment';
let todFilter = 'both';            // 'both' | 'day' | 'night' — the page-level time-of-day filter
const visibleCats = new Set(['persistent', 'cooled', 'emerged']);
const transitionData = {};

// ── map-level time-of-day filter (granular: morning/afternoon/evening/night) ──
let mapTodFilter = null;           // null = all, or Set of bucket names

// Element-wise sum of N equal-length arrays (for combining selected time-of-day buckets).
const sumArrays = arrays =>
  arrays.reduce((acc, a) => acc.map((v, i) => v + (a[i] || 0)), new Array(TMETA.months.length).fill(0));

// ── global time window (the scrubber) — indices into AGG.months. Drives ONLY the map; the chart hosts
// it (band); the cards ignore it. Baseline is the FIXED pre-Lurie normal (TMETA.pre_window). ──
let win = null;
let lurieIdx = 0, latestCompleteIdx = 0; const MIN_WIN = 3;
let PRESETS = [];
const clampToAxis = r => ({
  lo: Math.max(0, r.lo),
  hi: r.hi < 0 ? TMETA.months.length - 1 : Math.min(TMETA.months.length - 1, r.hi),
});

// ── series helpers ──
const lastIdx = () => monthIndex(AGG, AGG.latest_complete_month);
// Day/Night filter (plan-time-of-day.md §3): 'both' → total series (unchanged); a single bucket →
// that day/night slice. Falls back to total if a node has no split. Works for signal & group nodes.
const seriesBlock = node => (todFilter === 'both' ? node.series : (node.series_tod?.[todFilter] || node.series));
const seriesFor = (sigKey, dist) => seriesBlock(AGG.signals[sigKey])[dist];
const groupSeries = (gKey, dist) => seriesBlock(AGG.groups[gKey])[dist];
// Aggregate = summed total: encampment union (311) + 911 group. Distinct channels, no overlap (D15).
const aggSeries = dist => seriesFor('encampment', dist).map((v, i) => v + groupSeries('cfs_presence', dist)[i]);

// verdict: lower is better for presence signals
function verdict(series, idx) {
  const t = trend12(series, idx);
  if (!t || t.pct == null) return { label: 'Not enough history', cls: 'verdict-flat', pct: null };
  if (t.pct > 0.05) return { label: 'Worsening', cls: 'verdict-bad', pct: t.pct };
  if (t.pct < -0.05) return { label: 'Improving', cls: 'verdict-good', pct: t.pct };
  return { label: 'Little change', cls: 'verdict-flat', pct: t.pct };
}
const dirClass = x => (x == null ? 'delta-flat' : x < -0.005 ? 'delta-good' : x > 0.005 ? 'delta-bad' : 'delta-flat');

// What the focused chart shows.
function focusInfo() {
  if (focus === 'aggregate') return {
    series: aggSeries, label: 'All reports — 311 + 911 combined', breaks: [],
    note: 'This total adds 311 requests and 911 calls. If someone contacts both services about the same situation, it counts twice.',
  };
  if (focus === 'cfs_presence') return {
    series: d => groupSeries('cfs_presence', d), label: '911 unhoused calls', breaks: [],
    note: AGG.groups.cfs_presence.note,
  };
  const k = encOnly ? 'encampment_only' : 'encampment';
  return { series: d => seriesFor(k, d), label: AGG.signals[k].label, breaks: AGG.signals[k].breaks, note: AGG.signals[k].caveat };
}

// ── top: two compact success cards ──
// Decoupled "where things stand now" header — always the latest month, never the scrubber window.
// One verdict (12-mo trend) + a subordinate row of 1/3/12-mo momentum chips (presence: down = good).
function momentumChips(series, idx) {
  const horizons = [['month', 1], ['3-mo', 3], ['yr', 12]];
  return `<span class="scard__chips">` + horizons.map(([lab, n]) => {
    const pct = momentumN(series, idx, n);
    const tip = n < 12 ? ' title="recent momentum — not season-adjusted"' : ' title="12-mo trend — season-neutral"';
    return `<span class="chip ${dirClass(pct)}"${tip}><span class="chip__h">${lab}</span> ${fmtPct(pct)}</span>`;
  }).join('') + `</span>`;
}
function summaryCard(focusKey, label, series, accent) {
  const idx = lastIdx(), cur = series[idx], v = verdict(series, idx);
  return `<button class="scard ${focus === focusKey ? 'is-focused' : ''}" data-focus="${focusKey}" style="--accent:${accent}">
    <span class="scard__label">${label}</span>
    <span class="scard__num">${cur.toLocaleString()}<small>${prettyMonth(AGG.latest_complete_month)}</small></span>
    <span class="verdict ${v.cls}">${v.label}${v.pct != null ? ` · 12-mo ${fmtPct(v.pct)}` : ''}</span>
    ${momentumChips(series, idx)}
  </button>`;
}
function renderSummary() {
  const headlines = ['encampment','cfs_presence'];
  placeCoverage($('#summary-cards'), headlines.map(k =>
    coverage(locations, k, active, comparisons(AGG.months[lastIdx()]), todFilter,
      (AGG.signals[k] || AGG.groups[k]).label)).join(''));
  $('#summary-cards').innerHTML =
    summaryCard('encampment', '311 encampment and unhoused reports', seriesFor('encampment', active), 'var(--c-red)') +
    summaryCard('cfs_presence', '911 unhoused calls', groupSeries('cfs_presence', active), 'var(--c-orange)');
  $('#summary-cards').querySelectorAll('.scard').forEach(b =>
    b.onclick = () => setFocus(b.dataset.focus));
  updateEncBreakdown();
}

// D7 — decompose the combined headline in place so viewers see it's a union of two 311 report
// types (the mid-2025 encampment/unhoused split), not just "encampments". Individuals = union −
// encampment-only (the two filters are mutually exclusive, so no overlap to subtract).
function updateEncBreakdown() {
  const el = $('#enc-breakdown-text');
  if (!el) return;
  const idx = lastIdx();
  const union = seriesFor('encampment', active)[idx];
  const only = seriesFor('encampment_only', active)[idx];
  const indiv = Math.max(0, union - only);
  const selected = period(AGG.months[idx]);
  const part = reconcile(locations,'encampment_only',active,selected,todFilter);
  const all = reconcile(locations,'encampment',active,selected,todFilter);
  $('#enc-footnote .enc-footnote__foot').textContent =
    `Citywide exclusions in this selection · encampments (${part.missing} unresolved, ${part.outside} outside the map), ` +
    `individual concerns (${all.missing-part.missing} unresolved, ${all.outside-part.outside} outside). ` +
    'Individual concerns equal the combined total minus encampments. Source queries are in the methodology.';
  el.innerHTML =
    `<strong>${union.toLocaleString()}</strong> = ${only.toLocaleString()} encampment ` +
    `<span class="enc-breakdown__sub">(tents/structures)</span> + ${indiv.toLocaleString()} unhoused individual ` +
    `<span class="enc-breakdown__sub">· ${prettyMonth(AGG.latest_complete_month)}, ${active}</span>`;
}

// ── citywide context card (above the chart) ──
// Mirrors the headline-card format for the FOCUSED series but at citywide scope — the macro picture the
// district cards drill into. Replaces the old per-district "vs last month/year/typical" detail strip,
// whose comparisons now live on the card pills.
function renderCitywide(fi) {
  const card = $('#citywide-card');
  // On a Citywide page the focused headline card already shows this exact number, so the context
  // card would only restate it — hide it (CW-1). It still earns its place on single-district views.
  if (isCitywide(active)) { card.hidden = true; card.innerHTML = ''; return; }
  card.hidden = false;
  const idx = lastIdx(), city = fi.series('Citywide'), dseries = fi.series(active);
  const cur = city[idx];
  const shareNow = city[idx] ? dseries[idx] / city[idx] : null;
  let d = 0, c = 0;
  for (let i = 0; i <= idx; i++) { d += dseries[i]; c += city[i]; }
  const shareAvg = c ? d / c : null;
  // The share line compares the focused district to citywide; under a Citywide focus that's 100% of
  // itself, so drop it.
  const shareLine = isCitywide(active) ? '' :
    `<span class="cw__share">${active} is <strong>${shareNow != null ? Math.round(shareNow * 100) + '%' : '—'}</strong> ` +
    `of citywide <small>(typically ${shareAvg != null ? Math.round(shareAvg * 100) + '%' : '—'})</small></span>`;
  card.innerHTML = `
    <span class="cw__label">Citywide · ${fi.label}</span>
    <span class="cw__num">${cur.toLocaleString()}<small>${prettyMonth(AGG.latest_complete_month)}</small></span>
    ${momentumChips(city, idx)}
    ${shareLine}`;
}

// ── the focused chart ──
function chartCoverage() {
  const key = focus === 'encampment' && encOnly ? 'encampment_only' : focus;
  const spans = [period(AGG.months[win.lo], AGG.months[win.hi])];
  if (win.lo >= 12) spans.push(period(AGG.months[win.lo-12], AGG.months[win.hi-12]));
  placeCoverage($('#chart-note'), coverage(locations, key, active, spans, todFilter, focusInfo().label));
}

function renderFocusChart() {
  chartCoverage();
  const fi = focusInfo();
  const series = fi.series(active), city = fi.series('Citywide');
  const months = AGG.months, partialIdx = months.indexOf(AGG.current_partial_month);
  const maxD = Math.max(1, ...series), maxC = Math.max(1, ...city);
  renderChart($('#chart'), {
    months, values: series, partialIdx,
    overlays: {
      trend: trailing12Line(series),
      priorYear: priorYearLine(series),
      // Under a Citywide focus the main series IS the citywide series — no scaled overlay of itself.
      citywideScaled: isCitywide(active) ? null : city.map(v => v * (maxD / maxC)),
    },
    breaks: fi.breaks || [], noun: 'report',
    window: win, onBrush: onChartBrush, maxSel: latestCompleteIdx, minWin: MIN_WIN,
  });
  $('#chart-note').textContent = fi.note || '';
  renderCitywide(fi);
}

// ── the time scrubber ───────────────────────────────────────────────────
const clampWin = (lo, hi) => {
  lo = Math.max(0, Math.min(lo, latestCompleteIdx));
  hi = Math.max(lo, Math.min(hi, latestCompleteIdx));
  if (hi - lo + 1 < MIN_WIN) hi = Math.min(latestCompleteIdx, lo + MIN_WIN - 1);
  return { lo, hi };
};
function buildPresets() {
  const L = latestCompleteIdx;
  PRESETS = [
    { id: 'lurie', label: 'Since Lurie', lo: lurieIdx, hi: L },
    { id: '12mo', label: 'Last 12 mo', lo: Math.max(0, L - 11), hi: L },
    { id: '3mo', label: 'Last 3 mo', lo: Math.max(0, L - 2), hi: L },
    { id: 'all', label: 'All time', lo: 0, hi: L },
  ];
}
function renderScrubber() {
  const activePreset = PRESETS.find(p => p.lo === win.lo && p.hi === win.hi);
  $('#scrubber-presets').innerHTML = PRESETS.map(p =>
    `<button class="seg ${activePreset && activePreset.id === p.id ? 'is-active' : ''}" data-preset="${p.id}">${p.label}</button>`
    ).join('') + (activePreset ? '' : '<span class="seg is-custom" aria-disabled="true">Custom</span>');
  $('#scrubber-presets').querySelectorAll('button[data-preset]').forEach(b =>
    b.onclick = () => { const p = PRESETS.find(x => x.id === b.dataset.preset); setWindow(p.lo, p.hi); });
  const span = `${prettyMonth(AGG.months[win.lo])} – ${prettyMonth(AGG.months[win.hi])}`;
  const n = win.hi - win.lo + 1;
  $('#scrubber-label').innerHTML =
    `<strong>Analyzing ${span}</strong> <small>(${n} mo)</small> · map compares this to the ` +
    `<strong>pre-Lurie 2023–24 baseline</strong>`;
}
function setWindow(lo, hi) {
  win = clampWin(lo, hi);
  renderScrubber();
  renderFocusChart();
  renderMap();
  syncUrl();
}
function onChartBrush(lo, hi, committed) {
  win = clampWin(lo, hi);
  renderScrubber();
  if (committed) { chartCoverage(); renderMap(); syncUrl(); }
}

function buildChartSelector() {
  const opts = [['aggregate', 'Aggregate'], ['encampment', '311 encampment & unhoused'], ['cfs_presence', '911 unhoused calls']];
  $('#chart-selector').innerHTML = opts.map(([k, lab]) =>
    `<button class="seg ${focus === k ? 'is-active' : ''}" data-f="${k}">${lab}</button>`).join('');
  $('#chart-selector').querySelectorAll('.seg').forEach(b => b.onclick = () => setFocus(b.dataset.f));
}

function setFocus(f) {
  focus = f;
  $('#enc-only-wrap').hidden = (f !== 'encampment');
  renderSummary();
  buildChartSelector();
  renderFocusChart();
}

// ── response signal (HSOC) — below the success metrics, like theft's arrests ──
function renderHSOC() {
  placeCoverage($('#hsoc-block'), coverage(locations,'hsoc',active,
    comparisons(AGG.months[lastIdx()]),todFilter,'HSOC response'));
  const idx = lastIdx(), hs = seriesFor('hsoc', active);
  const cur = hs[idx], t = trend12(hs, idx);
  const encT = trend12(seriesFor('encampment', active), idx);
  const hsUp = t && t.pct > 0.05, hsDown = t && t.pct < -0.05;
  const encUp = encT && encT.pct > 0.05, encDown = encT && encT.pct < -0.05;
  let read = 'Response effort to track alongside presence: it’s appropriate for HSOC to rise while encampments are high, but the goal is for both response and presence to fall together over time.';
  if (encUp && (hsUp || !hsDown)) read = 'Encampments are rising and outreach response is keeping pace — the city responding to higher presence. Success would be both falling together over time, not response alone.';
  else if (encDown && hsDown) read = 'Both presence and outreach response are easing — the direction real improvement looks like.';
  else if (encDown && hsUp) read = 'Presence is easing while response keeps climbing — watch whether response can taper as the problem improves.';
  else if (encUp && hsDown) read = 'Encampments are rising while outreach response falls — worth watching: response isn’t tracking presence.';
  $('#hsoc-block').innerHTML = `
    <div class="rb__head">
      <h2 class="section-title">HSOC outreach response</h2>
      <span class="rb__role">City response effort · not a success metric</span>
    </div>
    <div class="rb__body">
      <div class="rb__num">${cur.toLocaleString()}<small>HSOC-routed calls · ${prettyMonth(AGG.latest_complete_month)}</small></div>
      <span class="verdict verdict-context">12-mo ${t ? fmtPct(t.pct) : '—'}</span>
    </div>
    <p class="rb__note">${read}</p>`;
}

// ── render the district ──
function renderDistrict() {
  renderSummary();
  buildChartSelector();
  renderFocusChart();
  renderHSOC();
  renderMap();
  setupRecentActivity();
}

// Lazy-init the evergreen recent-activity section (live DataSF query) the first time it scrolls near
// view — keeps the network calls off the initial page load (CWV). District is fixed per page load.
let raStarted = false;
function setupRecentActivity() {
  if (raStarted) return;
  const panel = document.getElementById('recent-activity');
  // Citywide has no single district polygon to seed the recent-activity map — hide the section.
  if (panel && isCitywide(active)) { panel.hidden = true; return; }
  const feature = GEO && GEO.features.find(f => (f.properties.district || '').toUpperCase() === active.toUpperCase());
  if (!panel || !feature) return;
  const start = () => {
    if (raStarted) return;
    raStarted = true;
    initRecentActivity({ geography: GEO, districtName: active.toUpperCase(), districtFeature: feature, signals: RECENT_SIGNALS });
  };
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      if (entries.some(e => e.isIntersecting)) { io.disconnect(); start(); }
    }, { rootMargin: '300px' });
    io.observe(panel);
  } else { start(); }
}

// ── transition map ──
async function renderMap() {
  if (!transitionData[mapSignal]) transitionData[mapSignal] = await loadTransitions(mapSignal);
  if (pendingRestore) queueRestore(pendingRestore.cell);   // so renderCells re-opens the shared cell
  focusDistrict($('#map'), GEO, active);

  const sigMeta = TMETA.signals[mapSignal];
  const knobs = { hot: sigMeta.hot_rate_per_month, floor: TMETA.knobs.floor, band: TMETA.knobs.tide_band };
  const winSpan = [AGG.months[win.lo], AGG.months[win.hi]];
  const w = clampToAxis(ymRange(TMETA.months, winSpan));
  const b = ymRange(TMETA.months, TMETA.pre_window);

  setTodFilter(todFilter);        // marker layer + cell-details honor the page-level filter…
  setMapTodFilter(mapTodFilter);  // …unless the granular map filter overrides it (transition-map.js)

  // Pick the time slice to classify off. The granular map filter (morning/afternoon/evening/night) is a
  // complete re-partition of the day, so when active it OVERRIDES the page-level Day/Night filter for the
  // map: sum the selected buckets for BOTH the cell histograms and the district tide so the
  // difference-in-differences numerator and denominator come from the same slice (no denominator skew).
  let cells, dm, monthlyKey;
  if (mapTodFilter) {
    const buckets = [...mapTodFilter];
    cells = transitionData[mapSignal].map(c => ({ ...c, monthly_sel: sumArrays(buckets.map(bk => c.monthly_tod[bk])) }));
    dm = Object.fromEntries(Object.entries(sigMeta.district_monthly_tod[buckets[0]]).map(([d]) =>
      [d, sumArrays(buckets.map(bk => sigMeta.district_monthly_tod[bk][d]))]));
    monthlyKey = 'monthly_sel';
  } else {
    // Day/Night filter: classify off the matching histogram + district tide (plan §3/§5).
    monthlyKey = todFilter === 'both' ? 'monthly' : `monthly_${todFilter}`;
    dm = (todFilter === 'both' ? sigMeta.district_monthly : sigMeta[`district_monthly_${todFilter}`])
         || sigMeta.district_monthly;
    cells = transitionData[mapSignal];
  }

  const classified = classifyCells(cells, dm, w, b, knobs, monthlyKey);
  for (const cell of classified) {
    const inferred = span => cell.estimated?.reduce((n, [idx,part,bucket,count]) => {
      const keep = mapTodFilter ? mapTodFilter.has(bucket) : todFilter === 'both' || todFilter === part;
      return keep && span.lo <= idx && idx <= span.hi ? n+count : n;
    },0) || 0;
    cell.recovered = [inferred(b),inferred(w)];
  }
  const counts = renderCells(classified, active, visibleCats, winSpan);
  placeCoverage($('#map'), coverage(locations, mapSignal, active,
    [period(TMETA.months[w.lo], TMETA.months[w.hi]), period(...TMETA.pre_window)],
    mapTodFilter || todFilter, 'Block map inputs',
    'These are all inputs before hotspot thresholds. Estimated locations contribute to block counts only. Individual details use source coordinates.'));
  setMarkers(mapSignal, () => loadMarkers(mapSignal));   // lazy-loaded for the per-cell "See details" breakdown
  $('#map-legend').innerHTML = Object.entries(CATEGORY).map(([k, m]) => `
    <button class="legend-item ${visibleCats.has(k) ? '' : 'is-off'}" data-cat="${k}"
            style="--cat:${m.color}" title="Click to show/hide on the map" aria-pressed="${visibleCats.has(k)}">
      <span class="legend-top">
        <span class="legend-dot"></span>
        <span class="legend-label">${m.label}</span>
      </span>
      <span class="legend-count">${counts[k] || 0}</span>
      <span class="legend-blurb">${m.blurb}</span>
    </button>`).join('');
  $('#map-legend').querySelectorAll('.legend-item').forEach(b =>
    b.onclick = () => { const c = b.dataset.cat; visibleCats.has(c) ? visibleCats.delete(c) : visibleCats.add(c); renderMap(); });
  const cw = isCitywide(active);
  const tide = cw ? null : +districtTide(dm[active], w, b).toFixed(2);
  const hot = sigMeta.hot_rate_per_month;
  const span = `${prettyMonth(AGG.months[win.lo])}–${prettyMonth(AGG.months[win.hi])}`;
  const normNote = cw
    ? `each block <strong>normalized against its own district’s overall change</strong> (baseline→window) so the mid-2025 ` +
      `311 encampment/unhoused category split and citywide growth don’t read as local change. `
    : `<strong>normalized against ${active}’s overall change</strong> (×${tide} baseline→window) so the mid-2025 ` +
      `311 encampment/unhoused category split and citywide growth don’t read as local change. `;
  $('#map-note').innerHTML =
    `Each dot is a ~block (≈110 m) that reaches at least <strong>${hot} ${mapSignal === 'encampment' ? 'reports' : 'calls'}/month</strong>, ` +
    `classified by how its rate over <strong>${span}</strong> compares to its <strong>pre-Lurie (2023–24) baseline</strong>, ` +
    normNote +
    `Built on presence reports only (not HSOC). ` +
    (mapSignal === 'encampment'
      ? 'This 311 signal spans the mid-2025 category split — the split-free “911 calls” view corroborates the pattern. '
      : 'The 911 calls signal has no reporting change (a clean pre/post comparison), and uses a lower hotspot threshold because it is lower-volume. ') +
    '<strong>Drag the chart above</strong> to change the window; <strong>click a block</strong> for its monthly trend, a breakdown of report types, and a shareable link.';

  // Deep-link restore (once): scroll to the map, then re-center/zoom (the queued cell opens as cells draw).
  if (pendingRestore) {
    const r = pendingRestore; pendingRestore = null;
    $('#map').scrollIntoView({ behavior: 'smooth', block: 'center' });
    restoreMapView(r.center, r.zoom);
  }
}

// ── map signal toggle (encampment / 911) ──
function buildMapControls() {
  $('#map-controls').innerHTML = `
    <button class="seg ${mapSignal === 'encampment' ? 'is-active' : ''}" data-s="encampment">311 encampment &amp; unhoused</button>
    <button class="seg ${mapSignal === 'cfs_presence' ? 'is-active' : ''}" data-s="cfs_presence">911 unhoused calls</button>`;
  $('#map-controls').querySelectorAll('.seg').forEach(b =>
    b.onclick = async () => { mapSignal = b.dataset.s; buildMapControls(); await renderMap(); notifyState(); });
}

// ── map-level time-of-day filter (granular: morning/afternoon/evening/night) ──
function buildMapTodFilter() {
  const chips = Object.entries(TIME_BUCKETS).map(([key, { label }]) => {
    const active = mapTodFilter ? mapTodFilter.has(key) : false;
    return `<button class="map-tod-chip ${active ? 'is-active' : ''}" data-tod="${key}">${label}</button>`;
  }).join('');

  $('#map-tod-filter').innerHTML = `
    <span class="map-tod-filter__label">Time of day</span>
    <button class="map-tod-chip ${!mapTodFilter ? 'is-active' : ''}" data-tod-all>All</button>
    ${chips}`;

  $('#map-tod-filter').querySelector('[data-tod-all]').onclick = async () => {
    mapTodFilter = null;
    buildMapTodFilter();
    await renderMap();
  };

  $('#map-tod-filter').querySelectorAll('[data-tod]').forEach(btn => {
    btn.onclick = async () => {
      const key = btn.dataset.tod;
      if (!mapTodFilter) {
        mapTodFilter = new Set([key]);
      } else if (mapTodFilter.has(key)) {
        mapTodFilter.delete(key);
        if (!mapTodFilter.size) mapTodFilter = null;
      } else {
        mapTodFilter.add(key);
      }
      // A granular slice would make the day/night pie contradict marker size → force Combined.
      if (mapTodFilter && getSplitView()) { setSplitView(false); refreshSplitToggle(); }
      buildMapTodFilter();
      await renderMap();
    };
  });
}

// ── page-level Day/Night filter (plan-time-of-day.md §5) ──
// Two independent include/exclude chips at the top of the page; ≥1 must stay on. Changing the filter
// re-renders every viz off the selected day/night slice (cards, citywide, chart, HSOC, map).
function applyTod() {
  const on = [...document.querySelectorAll('#tod-controls .tod-toggle')]
    .filter(b => b.classList.contains('is-active')).map(b => b.dataset.tod);
  todFilter = on.length === 2 ? 'both' : on[0];
  // Split markers are a lens on the FULL day/night mix; a day- or night-only filter would make the
  // pie contradict the (filtered) marker size, so exclude → force Combined view. (See plan §guardrails.)
  if (todFilter !== 'both' && getSplitView()) { setSplitView(false); refreshSplitToggle(); }
  const hint = $('.tod-filter__hint');
  if (hint) hint.textContent =
    `Day 6am–8pm · Night 8pm–6am · showing ${todFilter === 'both' ? 'both' : todFilter + ' only'}`;
  renderSummary();
  renderFocusChart();   // also refreshes the citywide card
  renderHSOC();
  renderMap();
}
function wireTodToggles() {
  const btns = [...document.querySelectorAll('#tod-controls .tod-toggle')];
  btns.forEach(btn => btn.onclick = () => {
    const active = btns.filter(b => b.classList.contains('is-active'));
    if (btn.classList.contains('is-active') && active.length === 1) return;   // keep ≥1 selected
    btn.classList.toggle('is-active');
    btn.setAttribute('aria-pressed', btn.classList.contains('is-active'));
    applyTod();
  });
}

// Split-view toggle callback: split markers are a lens on the FULL day/night mix, so entering split
// resets the page Day/Night filter to both (keeps marker size and the day/night pie on the same data).
function enterSplitView(isSplit) {
  if (isSplit) {
    document.querySelectorAll('#tod-controls .tod-toggle').forEach(b => {
      b.classList.add('is-active'); b.setAttribute('aria-pressed', 'true');
    });
    mapTodFilter = null;   // split is a lens on the FULL mix — also clear the granular map filter
    buildMapTodFilter();
    applyTod();     // recomputes todFilter='both', updates hint, and renderMap() draws split markers
  } else {
    renderMap();    // back to combined
  }
}

// ── district (locked from homepage selection) ──
function initDistrict() {
  active = fromHash(location.hash) || 'Northern';   // resolves #citywide to the Citywide scope
  const eyebrow = document.querySelector('.app-header__eyebrow');
  if (eyebrow) eyebrow.textContent = isCitywide(active)
    ? `San Francisco · Citywide · Unhoused presence`
    : `San Francisco · ${active} district · Unhoused presence`;
  // Carry the scope back to the homepage so its pill stays selected
  const back = document.querySelector('.back-home');
  if (back) back.href = `../#${active.toLowerCase()}`;
}

// ── methodology (D7) — what's in/out, why, and the runnable queries ──
function renderMethodology() {
  const s = PROV.signals, g = PROV.groups;
  const q = url => `<a href="${url}" target="_blank" rel="noopener">eligible citywide query ↗</a>`;
  const scoped = p => p.query_url;
  const sigRow = (key, why) => {
    const p = s[key];
    let parts = '';
    if (p.components) {
      parts = '<ul class="meth-parts">' + Object.entries(p.components).map(([n, c]) =>
        `<li><code>${n}</code>: ${q(scoped(c))}</li>`).join('') + '</ul>';
    }
    return `<li><strong>${AGG.signals[key].label}</strong> — ${why}
      <br><small>${p.dataset_name} (<code>${p.dataset_id}</code>) · ${q(scoped(p))}${p.dedup_note ? ' · ' + p.dedup_note : ''}</small>${parts}</li>`;
  };
  const grp = g.cfs_presence;
  const grpRow = `<li><strong>${grp.label}</strong> — two distinct, non-overlapping SFPD call types, summed.
    <br><small>${grp.note}</small>
    <ul class="meth-parts">${Object.values(grp.members).map(m =>
      `<li>${m.label}: ${m.dataset_name} (<code>${m.dataset_id}</code>) · ${q(scoped(m))}</li>`).join('')}</ul></li>`;

  document.getElementById('methodology-body').innerHTML = `
    ${method(locations)}
    <h3>Which reports count toward the two goals?</h3>
    <ul class="meth-list">
      ${sigRow('encampment', '311 began separating reports about encampments from concerns about individuals in mid-2025. The total includes both categories so earlier and later months are comparable.')}
      ${grpRow}
    </ul>
    <h3>Response signal — shown below, not a success target</h3>
    <ul class="meth-list">
      <li><strong>${AGG.signals.hsoc.label}</strong> — calls routed to the city’s outreach team. Some already appear in the 911 count, so adding the two totals would count those calls twice.
        <br><small>${s.hsoc.dataset_name} (<code>${s.hsoc.dataset_id}</code>) · ${q(scoped(s.hsoc))}</small></li>
    </ul>
    <h3>Which reports are excluded?</h3>
    <ul class="meth-list meth-list--out">
      <li><strong>Needles / syringes</strong> — a drug-use signal that co-locates with homelessness but isn’t a measure of it. Covered in a dedicated drug-use project.</li>
      <li><strong>Waste reports</strong> — 311 groups human and animal waste together. A waste report alone doesn’t indicate whether anyone is living at that location.</li>
    </ul>
    <h3>“Where reports are appearing recently” — the evergreen operational view</h3>
    <p>A different question from the hot/cold map above: not <em>what changed since Lurie</em> but
      <em>where and when are reports showing up right now</em>, for resource planning. It is
      <strong>queried live from DataSF</strong> each time you open it, so it is <strong>evergreen</strong>
      and can be a day or two newer than the rest of this page (a fixed snapshot). Two report types,
      switchable: <strong>311 encampment and unhoused reports</strong> (SF 311, <code>vw6y-z8j6</code>) and
      <strong>911 presence calls</strong> (SFPD CFS sit/lie + homeless complaint, <code>2zdj-bwza</code>) —
      the same filters as the metrics above.</p>
    <ul class="meth-list">
      <li><strong>Window</strong> — the last 1–8 weeks, anchored to the most recent report in the data
        (not your device clock).</li>
      <li><strong>District</strong> — scoped by point-in-polygon against the same boundary the map draws.</li>
      <li><strong>Hours, not verified counts.</strong> These are community <em>reports</em> (demand for
        service); a busy hex marks a reported <em>area</em>, approximately, not a confirmed count at one address.</li>
    </ul>

    <p class="meth-foot">Data current to ${PROV.generated}. History from ${PROV.history_start}. Seasonality-aware,
      observational (not causal). Recent complete months are reliable — these datasets are creation-stamped,
      so unlike police incident reports there is no approval-lag backfill (only the in-progress month is partial).</p>`;
}

// ── boot ──
async function main() {
  try {
    [AGG, PROV, TMETA, locations] = await Promise.all([
      loadAggregates(), loadProvenance(), loadTransitionMeta(), loadLocations('unhoused')]);
    if (locations.generated !== AGG.generated) throw Error('Inconsistent build dates');
    GEO = await fetch('./data/police_districts.geojson').then(r => r.json());
    $('#data-asof').textContent =
      `Data current to ${AGG.generated} · evaluating ${prettyMonth(AGG.latest_complete_month)} (latest complete month)`;
    setSparkMeta(TMETA.months, TMETA.lurie_month);

    // window setup: indices into AGG.months; default = full Lurie era (since-Lurie preset)
    lurieIdx = Math.max(0, AGG.months.indexOf(TMETA.lurie_month));
    latestCompleteIdx = AGG.months.indexOf(AGG.latest_complete_month);
    buildPresets();
    const parsed = parseUrlParams();
    win = parsed.win ? clampWin(parsed.win.lo, parsed.win.hi) : { lo: lurieIdx, hi: latestCompleteIdx };

    // Adopt any deep-linked map state before the first render (signal must be set before the map builds).
    pendingRestore = parsed.map;
    if (pendingRestore && (pendingRestore.sig === 'encampment' || pendingRestore.sig === 'cfs_presence')) {
      mapSignal = pendingRestore.sig;
    }
    onMapState(onMapStateChange);
    initDistrict();
    wireTodToggles();
    buildMapControls();
    wireSplitToggle({ onChange: enterSplitView });
    wireSearch();
    buildMapTodFilter();
    renderScrubber();
    renderMethodology();
    $('#enc-only-toggle').addEventListener('change', (e) => { encOnly = e.target.checked; renderFocusChart(); });
    $('#enc-why').addEventListener('click', () => {
      const fn = $('#enc-footnote'), btn = $('#enc-why'), open = fn.hidden;
      fn.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
    });
    renderDistrict();
  } catch (e) {
    const s = $('#status'); s.hidden = false; s.textContent = 'Failed to load data: ' + e.message;
    console.error(e);
  }
}
main();
