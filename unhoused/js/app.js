import { withYearRanges, yearNote, yearTags } from '../../shared/report-changes.js';
import { dispatchBreakdown } from '../../shared/dispatch.js';
import { chartCoverage, districtShares, shareSummary } from '../../shared/district-share.js';
import { coverage, reconcile, placeCoverage, period, comparisons, method, loadLocations, wireFootnotes } from '../../shared/locations.js';
let locations;
// ──────────────────────────────────────────────────────────────────────
// Orchestration — per-district pages (hash router) over the pre-baked JSON.
// Consolidated layout (plan D15): two compact SUCCESS cards (Encampments,
// unhoused dispatch records — want DOWN), one focused chart with a selector
// (Aggregate=sum · Encampment · Dispatch), a detail strip under it, and
// dispatch records routed through HSOC for context.
// Plus the interactive transition map (D11/D12) and the methodology footnote (D7).
// ──────────────────────────────────────────────────────────────────────
import { loadAggregates, loadProvenance, loadTransitionMeta, loadTransitions, loadMarkers } from '../../shared/data.js';
import { citywideOverlay, monthlyChartLabel, renderChart, updateChartSelector } from '../../shared/chart.js';
import {
  monthIndex, prettyMonth, trailing12Line, priorYearLine, periodComparison,
} from '../../shared/rollup.js';
import { previousPeriodChips, trendBadge, ratingMethod } from '../../shared/period-comparisons.js';
import { describeChange } from '../../shared/percent-change.js';
import {
  CATEGORY, focusDistrict, renderCells, setMarkers,
  onMapState, notifyState, queueRestore, restoreMapView, setTodFilter,
  TIME_BUCKETS, setMapTodFilter, setSplitView, getSplitView,
} from '../../shared/transition-map.js';
import { classifyCells } from '../../shared/classify.js';
import { hotspotCoverage } from '../../shared/hotspot-chart.js';
import { setupHotspotPeriods, hotspotMethod, hotspotNote } from '../../shared/hotspot-periods.js';
import { wireSplitToggle, refreshSplitToggle, wireSearch } from '../../shared/hotspots-panel.js';
import { initRecentActivity, recentActivityMethod } from '../../shared/recent-activity.js';
import { DISTRICTS, CITYWIDE, initDistrictRoute, isCitywide } from '../../shared/districts.js';

// Evergreen recent-activity signals — mirror unhoused/build/signals.py filters verbatim.
// encampment = 311 (lat/long cols); cfs_presence = SFPD CFS union (sit/lie + homeless complaint).
const RECENT_SIGNALS = [
  {
    key: 'encampment', dataset: 'vw6y-z8j6', dateCol: 'requested_datetime',
    where: "(service_name IN ('Encampment','Encampments') OR (service_name='General Request' AND lower(service_subtype) LIKE '%homeless%'))",
    geo: { kind: 'latlong', latCol: 'lat', lngCol: 'long' }, nameCol: 'address',
    label: '311 encampment and unhoused reports', chip: '311 encampment & unhoused', unit: 'report',
  },
  {
    key: 'cfs_presence', dataset: '2zdj-bwza', dateCol: 'received_datetime',
    where: "call_type_final_desc IN ('SIT/LIE ENFORCEMENT','HOMELESS COMPLAINT') AND onview_flag IN ('N','HSOC') AND dup_cad_number IS NULL",
    geo: { kind: 'point', col: 'intersection_point' }, nameCol: 'intersection_name',
    label: 'Unhoused dispatch records', chip: 'Unhoused dispatch records', unit: 'dispatch record',
  },
];

const $ = sel => document.querySelector(sel);

// ── shared historical filters and map state (district stays in the hash) ──
// Written with replaceState so panning/zooming/opening cell popups never piles up Back-button history,
// but the URL is always shareable. Only the zoom and center require a pinned block.
let pendingRestore = null;   // a parsed {center,zoom,cell} to apply on first map render
let lastMapState = null;
function parseUrlParams() {
  const p = new URLSearchParams(location.search);
  const tod = p.get('tod');
  const chart = p.get('chart');
  // The map's four buckets override the page hours for hotspots only.
  // Map Night starts at 10pm, while page Night starts at 8pm.
  const buckets = p.get('mapTod')?.split(',');
  const out = {
    focus: chart === 'encampment_only' ? 'encampment'
      : ['encampment', 'cfs_presence'].includes(chart) ? chart : 'aggregate',
    encOnly: chart === 'encampment_only',
    tod: tod === 'day' || tod === 'night' ? tod : 'both',
    mapTod: buckets?.every(key => Object.hasOwn(TIME_BUCKETS, key)) ? new Set(buckets) : null,
    map: null, signal: p.get('sig'),
  };
  if (p.has('z') && p.has('ll')) {
    const [lat, lng] = (p.get('ll') || '').split(',').map(Number);
    const zoom = parseInt(p.get('z'), 10);
    if ([lat, lng, zoom].every(Number.isFinite))
      out.map = { center: { lat, lng }, zoom, cell: p.get('cl') };
  }
  return out;
}
// Keep the filters when dates, map signal or a pinned block change.
function syncUrl() {
  const p = new URLSearchParams();
  periods.write(p);
  if (focus !== 'aggregate') p.set('chart', chartKey());
  if (todFilter !== 'both') p.set('tod', todFilter);
  if (mapTodFilter) p.set('mapTod', Object.keys(TIME_BUCKETS).filter(k => mapTodFilter.has(k)).join(','));
  if (lastMapState || mapSignal !== 'encampment') p.set('sig', mapSignal);
  if (lastMapState) {
    p.set('z', String(lastMapState.zoom));
    p.set('ll', `${lastMapState.center.lat.toFixed(5)},${lastMapState.center.lng.toFixed(5)}`);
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

let periods;

// ── series helpers ──
const lastIdx = () => monthIndex(AGG, AGG.latest_complete_month);
// Day/Night filter: 'both' → total series (unchanged); a single bucket →
// that day/night slice. Falls back to total if a node has no split. Works for signal & group nodes.
const seriesBlock = node => (todFilter === 'both' ? node.series : (node.series_tod?.[todFilter] || node.series));
const seriesFor = (sigKey, dist) => seriesBlock(AGG.signals[sigKey])[dist];
const groupSeries = (gKey, dist) => seriesBlock(AGG.groups[gKey])[dist];
// This sum counts records. A 311 request and a dispatch can concern the same situation.
const aggSeries = dist => seriesFor('encampment', dist).map((v, i) => v + groupSeries('cfs_presence', dist)[i]);

function chartKey() {
  return focus === 'encampment' && encOnly ? 'encampment_only' : focus;
}

// What the focused chart shows.
function focusInfo() {
  if (focus === 'aggregate') return {
    series: aggSeries, label: 'All reports — 311 requests and dispatch records', breaks: [],
    note: 'This total adds 311 requests and dispatch records. When a request leads to a dispatch, the same situation can count twice.',
  };
  if (focus === 'cfs_presence') return {
    series: d => groupSeries('cfs_presence', d), label: AGG.groups.cfs_presence.label, breaks: [],
    note: AGG.groups.cfs_presence.note,
  };
  const k = chartKey();
  return { series: d => seriesFor(k, d), label: AGG.signals[k].label, breaks: AGG.signals[k].breaks, note: AGG.signals[k].caveat };
}

function summaryCard(focusKey, label, series, accent) {
  const idx = lastIdx(), cur = series[idx];
  return `<button class="scard ${focus === focusKey ? 'is-focused' : ''}" aria-pressed="${focus === focusKey}" data-focus="${focusKey}" style="--accent:${accent}">
    <span class="scard__label">${label}</span>
    <span class="scard__num">${cur.toLocaleString()}<small>${prettyMonth(AGG.latest_complete_month)}</small></span>
    ${trendBadge(series, AGG.months, idx)}
    <span class="scard__comparisons">
      ${yearTags(AGG, locations, focusKey, active, todFilter)}
      ${previousPeriodChips(series, AGG.months, idx)}
    </span>
  </button>`;
}
function renderSummary() {
  const headlines = ['encampment', 'cfs_presence'];
  const notes = placeCoverage($('#summary-sources'), headlines.map(k =>
    coverage(locations, k, active, withYearRanges(comparisons(AGG.months[lastIdx()]), AGG, k), todFilter,
      `${(AGG.signals[k] || AGG.groups[k]).label} · ${prettyMonth(AGG.latest_complete_month)}`, yearNote,
      { inMethodology: true, breakdown: dispatchBreakdown(AGG, locations, k, active, todFilter) })).join(''));
  notes.children[0].id = 'counts-311';
  notes.children[1].id = 'counts-911';
  $('#summary-cards').innerHTML =
    summaryCard('encampment', '311 encampment and unhoused reports', seriesFor('encampment', active), 'var(--c-red)') +
    summaryCard('cfs_presence', AGG.groups.cfs_presence.label, groupSeries('cfs_presence', active), 'var(--c-orange)');
  $('#summary-cards').querySelectorAll('.scard').forEach(b => {
    b.onclick = () => {
      setFocus(b.dataset.focus);
      $('#summary-cards .scard.is-focused')?.focus({ preventScroll: true });
    };
  });
  updateEncBreakdown();
}

// The two 311 categories are mutually exclusive, so subtraction gives the General Request count.
function updateEncBreakdown() {
  const el = $('#enc-breakdown-text');
  if (!el) return;
  const idx = lastIdx();
  const union = seriesFor('encampment', active)[idx];
  const only = seriesFor('encampment_only', active)[idx];
  const requests = Math.max(0, union - only);
  const selected = period(AGG.months[idx]);
  const part = reconcile(locations,'encampment_only',active,selected,todFilter);
  const all = reconcile(locations,'encampment',active,selected,todFilter);
  const breakdown = (total, enc) =>
    `${enc.toLocaleString()} encampment report${enc === 1 ? '' : 's'} and ` +
    `${(total - enc).toLocaleString()} homelessness-related request${total - enc === 1 ? '' : 's'}`;
  $('#enc-footnote .enc-footnote__foot').textContent =
    `The citywide total for ${prettyMonth(AGG.latest_complete_month)} excludes ` +
    `${breakdown(all.missing, part.missing)} without a reliable location. ` +
    `It also excludes ${breakdown(all.outside, part.outside)} outside all ten districts.`;
  el.innerHTML =
    `<strong>${union.toLocaleString()}</strong> = ${only.toLocaleString()} encampment report${only === 1 ? '' : 's'} ` +
    `+ ${requests.toLocaleString()} homelessness-related request${requests === 1 ? '' : 's'} ` +
    `<span class="enc-breakdown__sub">· ${prettyMonth(AGG.latest_complete_month)}, ${active}</span>`;
}

// ── citywide context card (above the chart) ──
// Mirrors the headline-card format for the FOCUSED series but at citywide scope — the macro picture the
// district cards drill into. Replaces the old per-district "vs last month/year/typical" detail strip,
// whose comparisons now live on the card pills.
function renderCitywide(fi, city, shares) {
  const card = $('#citywide-card');
  // Citywide already has the same headline count.
  if (isCitywide(active)) { card.hidden = true; card.innerHTML = ''; return; }
  card.hidden = false;
  const idx = lastIdx();
  const noun = focus === 'cfs_presence' ? 'dispatch records' : 'reports';
  card.innerHTML = `
    <span class="cw__label">Citywide · ${fi.label}</span>
    <span class="cw__num">${city[idx].toLocaleString()}<small>${prettyMonth(AGG.months[idx])}</small></span>
    ${previousPeriodChips(city, AGG.months, idx)}
    ${shares ? shareSummary(active, shares, noun) : ''}`;
  wireFootnotes('#citywide-card .cw__share a');
}

// ── focused chart ──
function renderFocusChart() {
  const fi = focusInfo();
  const series = fi.series(active), city = fi.series('Citywide');
  const months = AGG.months, partialIdx = months.indexOf(AGG.current_partial_month);
  const citywide = isCitywide(active) ? null : citywideOverlay(active, series, city);
  const shares = citywide && districtShares(months, series, city, lastIdx());
  chartCoverage($('#chart-note'), locations, chartKey(), active, periods, todFilter, fi.label, citywide, shares);
  renderChart($('#chart'), {
    table: $('#monthly-counts'),
    months, values: series, partialIdx,
    overlays: {
      trend: trailing12Line(series),
      priorYear: priorYearLine(series),
      citywide,
    },
    chartLabel: monthlyChartLabel(fi.label, active, todFilter, months),
    breaks: fi.breaks || [], noun: focus === 'cfs_presence' ? 'dispatch record' : 'report',
    ...periods.chartOptions(),
  });
  $('#chart-note').textContent = fi.note || '';
  renderCitywide(fi, city, shares);
}

function buildChartSelector() {
  const opts = [['aggregate', 'Aggregate'], ['encampment', '311 encampment & unhoused'], ['cfs_presence', AGG.groups.cfs_presence.label]];
  updateChartSelector($('#chart-selector'), opts, focus, setFocus);
}

function setFocus(f) {
  focus = f;
  $('#enc-only-wrap').hidden = (f !== 'encampment');
  renderSummary();
  buildChartSelector();
  renderFocusChart();
  syncUrl();
}

// The chart's Encampment only toggle does not change the combined 311 measure here.
function renderHSOC() {
  const idx = lastIdx(), hs = seriesFor('hsoc', active);
  const label = AGG.signals.hsoc.label;
  placeCoverage($('#hsoc-block'), coverage(locations, 'hsoc', active,
    comparisons(AGG.months[idx]), todFilter, label));
  const dispatch = periodComparison(hs, idx, 12);
  const combined = periodComparison(seriesFor('encampment', active), idx, 12);
  const span = end => `<span>${prettyMonth(AGG.months[end - 11])}–${prettyMonth(AGG.months[end])}</span>`;
  const comparison = dispatch && combined
    ? `<strong>${span(idx)} compared with ${span(idx - 12)}</strong><br>
       ${label} ${describeChange(dispatch.prior, dispatch.cur)}.
       Combined ${AGG.signals.encampment.label} ${describeChange(combined.prior, combined.cur)}.`
    : 'Two full years of data are needed for this comparison.';
  $('#hsoc-block').innerHTML = `
    <div class="rb__head">
      <h2 class="section-title">${label}</h2>
      <span class="rb__role">Healthy Streets Operations Center</span>
    </div>
    <div class="rb__num">${hs[idx].toLocaleString()}<small>${prettyMonth(AGG.latest_complete_month)} · 311 via HSOC · All dispatch types</small></div>
    <p class="rb__note rb__comparison">${comparison}</p>
    <p class="rb__note">This count includes the “311 via HSOC” records in the unhoused dispatch total.
      Adding the two totals would count those records twice.</p>`;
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
  const { win: w, base: b } = periods;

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
    if (!cell.estimated?.length) continue;
    const estimates = cell.estimatedByMonth = new Array(TMETA.months.length).fill(0);
    for (const [idx,part,bucket,count] of cell.estimated) {
      const keep = mapTodFilter ? mapTodFilter.has(bucket) : todFilter === 'both' || todFilter === part;
      if (keep) estimates[idx] += count;
    }
    const inferred = span => estimates.slice(span.lo, span.hi + 1).reduce((n, count) => n + count, 0);
    cell.recovered = [inferred(b),inferred(w)];
  }
  const measure = (AGG.groups[mapSignal] ?? AGG.signals[mapSignal]).label;
  const showComparison = hotspotCoverage($('#map'), locations, mapSignal, active, periods, mapTodFilter || todFilter, dm, measure);
  const counts = renderCells(classified, active, visibleCats, periods, showComparison);
  setMarkers(mapSignal, () => loadMarkers(mapSignal));   // lazy-loaded for the per-cell report breakdown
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
    b.onclick = () => { const c = b.dataset.cat; visibleCats.has(c) ? visibleCats.delete(c) : visibleCats.add(c); renderMap();
      $(`#map-legend [data-cat="${c}"]`).focus({ preventScroll: true });
    });
  $('#map-note').innerHTML = hotspotNote(periods, mapSignal, knobs.hot, isCitywide(active) ? null : dm[active]);

  if (pendingRestore) {
    restoreMapView(pendingRestore);
    pendingRestore = null;
  }
}

// ── map signal toggle (encampment / dispatch) ──
function buildMapControls() {
  $('#map-controls').innerHTML = `
    <button class="seg ${mapSignal === 'encampment' ? 'is-active' : ''}" data-s="encampment">311 encampment &amp; unhoused</button>
    <button class="seg ${mapSignal === 'cfs_presence' ? 'is-active' : ''}" data-s="cfs_presence">${AGG.groups.cfs_presence.label}</button>`;
  $('#map-controls').querySelectorAll('.seg').forEach(b =>
    b.onclick = async () => { mapSignal = b.dataset.s; buildMapControls(); await renderMap(); notifyState(); });
}

// ── map-level time-of-day filter (granular: morning/afternoon/evening/night) ──
function buildMapTodFilter() {
  const chips = Object.entries(TIME_BUCKETS).map(([key, { label, range }]) => {
    const active = mapTodFilter ? mapTodFilter.has(key) : false;
    return `<button class="map-tod-chip ${active ? 'is-active' : ''}" data-tod="${key}" aria-pressed="${active}">${label} <small>${range}</small></button>`;
  }).join('');

  $('#map-tod-filter').innerHTML = `
    <span class="map-tod-filter__label">Time of day</span>
    <button class="map-tod-chip ${!mapTodFilter ? 'is-active' : ''}" data-tod-all aria-pressed="${!mapTodFilter}">${todFilter === 'both' ? 'All' : 'Use page hours'}</button>
    ${chips}`;

  $('#map-tod-filter').querySelectorAll('.map-tod-chip').forEach(btn => {
    btn.onclick = () => {
      const key = btn.dataset.tod;
      const selected = new Set(mapTodFilter);
      if (!key) selected.clear();
      else if (selected.has(key)) selected.delete(key);
      else selected.add(key);
      mapTodFilter = selected.size ? selected : null;
      // A granular slice would make the day/night pie contradict marker size → force Combined.
      if (mapTodFilter && getSplitView()) { setSplitView(false); refreshSplitToggle(); }
      buildMapTodFilter();
      syncUrl();
      renderMap();
    };
  });
}

// ── page-level Day/Night filter ──
// Two independent include/exclude chips at the top of the page; ≥1 must stay on. Changing the filter
// re-renders every viz off the selected day/night slice (cards, citywide, chart, HSOC, map).
function renderTodControls() {
  document.querySelectorAll('#tod-controls .tod-toggle').forEach(btn => {
    const selected = todFilter === 'both' || todFilter === btn.dataset.tod;
    btn.classList.toggle('is-active', selected);
    btn.setAttribute('aria-pressed', String(selected));
  });
  $('.tod-filter__hint').textContent =
    `Day 6am–8pm · Night 8pm–6am · showing ${todFilter === 'both' ? 'both' : todFilter + ' only'}`;
}
function applyTod(filter) {
  todFilter = filter;
  // Split markers are a lens on the FULL day/night mix; a day- or night-only filter would make the
  // pie contradict the (filtered) marker size, so exclude → force Combined view. (See plan §guardrails.)
  if (todFilter !== 'both' && getSplitView()) { setSplitView(false); refreshSplitToggle(); }
  renderTodControls();
  buildMapTodFilter();
  syncUrl();
  renderSummary();
  renderFocusChart();   // also refreshes the citywide card
  renderHSOC();
  renderMap();
}
function wireTodToggles() {
  renderTodControls();
  document.querySelectorAll('#tod-controls .tod-toggle').forEach(btn => btn.onclick = () => {
    const bucket = btn.dataset.tod;
    if (todFilter === bucket) return; // Keep at least one selected.
    const other = bucket === 'day' ? 'night' : 'day';
    applyTod(todFilter === 'both' ? other : 'both');
  });
}

// Split-view toggle callback: split markers are a lens on the FULL day/night mix, so entering split
// resets the page Day/Night filter to both (keeps marker size and the day/night pie on the same data).
function enterSplitView(isSplit) {
  if (isSplit) {
    mapTodFilter = null;   // split is a lens on the FULL mix — also clear the granular map filter
    buildMapTodFilter();
    applyTod('both');
  } else {
    renderMap();    // back to combined
  }
}

// ── district from the homepage or a shared link ──
function initDistrict() {
  active = initDistrictRoute();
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
  const { encampment, hsoc } = PROV.signals;
  const { encampment_only, unhoused_individual } = encampment.components;
  const { cfs_homeless, cfs_sitlie } = PROV.groups.cfs_presence.members;
  const query = (source, label) => `<a href="${source.query_url}" target="_blank" rel="noopener">${label}&nbsp;↗</a>`;

  $('#methodology-body').innerHTML = `
    <h3 id="fn-geography" tabindex="-1">How reports are assigned to the 2026 police districts</h3>
    ${method(locations, { geographyOnly: true })}

    <h3 id="queries-311" tabindex="-1">Which 311 reports count?</h3>
    <p>Each request counts once. In June 2025, SF 311 began recording some reports about individuals separately from encampments.
      Combining both categories makes it easier to compare months before and after that change.</p>
    <ul class="meth-list">
      <li><strong>Encampment reports</strong> include requests filed under “Encampment” or “Encampments”.</li>
      <li><strong>Homelessness-related requests</strong> are cases filed under “General Request” with “homeless” anywhere in the service subtype.
        This includes “homelessness” in the subtype. The search skips the request description.</li>
    </ul>
    <p>The monthly links below show citywide counts from DataSF before location checks.
      DataSF may have updated these counts since the dashboard was last refreshed.
      For links to individual records, increase the query offset by 50,000 to see the next page.</p>
    <div class="query-links">
      ${query(encampment, 'Monthly totals for both 311 categories')}
      ${query(encampment_only, 'Monthly encampment reports')}
      ${query(unhoused_individual, 'Monthly homelessness-related requests')}
    </div>

    <h3>Which dispatch records count?</h3>
    <p>Each dispatch ID counts once if its final type is <strong>Homeless Complaint</strong> or
      <strong>Sit/Lie Enforcement</strong>. A Sit/Lie record alone cannot establish whether someone is unhoused.</p>
    <p>These records come from the 911 dispatch center or from 311 via the Healthy Streets Operations Center (HSOC).
      The counts exclude records marked as duplicates and incidents initiated by officers in the field.</p>
    <div class="query-links">
      ${query(cfs_homeless, 'Monthly Homeless Complaint dispatch records')}
      ${query(cfs_sitlie, 'Monthly Sit/Lie Enforcement dispatch records')}
    </div>

    <h3>Why is HSOC shown separately?</h3>
    <p>The HSOC count covers all dispatch types routed through HSOC, including both types above.
      Adding it to the unhoused dispatch total would count those records twice.
      A dispatch record alone cannot confirm that someone received outreach services.</p>
    <div class="query-links">${query(hsoc, 'Monthly dispatch records routed through HSOC')}</div>

    <h3>Which other 311 reports are excluded?</h3>
    <p>Needles and syringes alone give no indication of a person’s housing situation.
      SF 311 groups human and animal waste together, so these reports also tell little about who lives at a location.</p>

    ${ratingMethod}
    ${hotspotMethod(TMETA.knobs)}
    ${recentActivityMethod}
    <p>The map uses the same 311 and dispatch categories as the headline counts.
      The hour shows when someone filed a 311 request or when dispatch received the report.
      Each hexagon marks an approximate area. Several reports may describe the same event.</p>

    <h3>Dates and comparisons</h3>
    <p>The dashboard covers ${PROV.history_start} through ${PROV.generated}. The current month is incomplete.
      To calculate percentage change, divide the change in reports by the earlier count and multiply by 100.
      The trends alone cannot show what caused a change.</p>`;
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
    periods = setupHotspotPeriods(AGG, TMETA, () => {
      renderFocusChart();
      renderMap();
      syncUrl();
    });
    const parsed = parseUrlParams();

    // Use the shared hours for the first render, including the pinned block.
    focus = parsed.focus;
    encOnly = parsed.encOnly;
    $('#enc-only-wrap').hidden = focus !== 'encampment';
    $('#enc-only-toggle').checked = encOnly;
    todFilter = parsed.tod;
    mapTodFilter = parsed.mapTod;
    pendingRestore = parsed.map;
    if (parsed.signal === 'cfs_presence') mapSignal = parsed.signal;
    onMapState(onMapStateChange);
    initDistrict();
    wireTodToggles();
    buildMapControls();
    wireSplitToggle({ onChange: enterSplitView });
    wireSearch();
    buildMapTodFilter();
    renderMethodology();
    wireFootnotes('.summary-footnotes a, #enc-footnote a[href^="#"]');
    $('#enc-only-toggle').addEventListener('change', (e) => { encOnly = e.target.checked; renderFocusChart(); syncUrl(); });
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
