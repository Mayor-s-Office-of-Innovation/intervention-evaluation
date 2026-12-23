import { withYearRanges, yearNote, yearTags } from '../../shared/report-changes.js';
import { dispatchBreakdown } from '../../shared/dispatch.js';
import { dealerArrestsNote } from '../../shared/measure-notes.js';
import { coverage, placeCoverage, period, comparisons, method, loadLocations, wireFootnotes } from '../../shared/locations.js';
let locations;
// ──────────────────────────────────────────────────────────────────────
// Drug-activity dashboard — per-district pages (hash router) over pre-baked JSON.
// TWO co-headline cards with OPPOSITE goals (plan D9):
//   • Drug-related dispatch records (cfs_drug) — want DOWN
//   • Dealer arrests (dealer_arrests)   — supply disruption, want UP
// The hotspot map uses community reports. The offense charts below the maps
// show enforcement context without treating the overlapping groups as a total.
// ──────────────────────────────────────────────────────────────────────
import { loadAggregates, loadProvenance, loadTransitionMeta, loadTransitions, loadMarkers } from '../../shared/data.js';
import { renderChart } from '../../shared/chart.js';
import {
  monthIndex, prettyMonth, trend12, trailing12Line, priorYearLine, fmtPct, momentumN,
} from '../../shared/rollup.js';
import {
  CATEGORY, focusDistrict, renderCells, setMarkers,
  onMapState, notifyState, queueRestore, restoreMapView, setTodFilter,
  setSplitView, getSplitView,
} from '../../shared/transition-map.js';
import { classifyCells } from '../../shared/classify.js';
import { setupHotspotPeriods, hotspotMethod, hotspotNote } from '../../shared/hotspot-periods.js';
import { wireSplitToggle, refreshSplitToggle, wireSearch } from '../../shared/hotspots-panel.js';
import { initRecentActivity } from '../../shared/recent-activity.js';
import { CITYWIDE, fromHash, isCitywide } from '../../shared/districts.js';

// Evergreen recent-activity signal — mirrors drug/build/signals.py `_CFS_DRUG_WHERE` verbatim.
const RECENT_SIGNALS = [{
  key: 'cfs_drug',
  dataset: '2zdj-bwza',
  dateCol: 'received_datetime',
  where: "call_type_final_desc = 'SUSPICIOUS PERSON' AND onview_flag IN ('N','HSOC') AND (" +
    ['DRUG', 'DEALER', 'SALES', 'METH']
      .map(t => `upper(call_type_original_notes) LIKE '%${t}%' OR upper(call_type_final_notes) LIKE '%${t}%'`)
      .join(' OR ') + ')',
  geo: { kind: 'point', col: 'intersection_point' },
  nameCol: 'intersection_name',
  label: 'Drug-related dispatch records',
}];

const $ = sel => document.querySelector(sel);

const OFFENSES = [
  { key: 'dealer_arrests', label: 'Dealing or distribution' },
  { key: 'paraphernalia', label: 'Paraphernalia' },
  { key: 'other_drug_arrests', label: 'Other drug offenses' },
];

let AGG, PROV, TMETA, GEO;
let active = 'Northern';
let focus = 'cfs_drug';                 // 'cfs_drug' | 'dealer_arrests' | 'needles'
let compScope = 'district';             // 'district' | 'citywide'
let mapSignal = 'cfs_drug';
let todFilter = 'both';                  // 'both' | 'day' | 'night' — the page-level time-of-day filter
const visibleCats = new Set(['persistent', 'cooled', 'emerged']);
const transitionData = {};

let periods;

// ── deep-linkable state (query string; district stays in the hash) ──
// One writer for BOTH the analysis window (w=startYM_endYM) and the pinned-cell map view
// (z/ll/sig/cl), so the two never clobber each other's params.
let pendingRestore = null;
let lastMapState = null;
function parseUrlParams() {
  const p = new URLSearchParams(location.search);
  const out = { map: null };
  if (p.has('z') && p.has('ll')) {
    const [lat, lng] = (p.get('ll') || '').split(',').map(Number);
    const zoom = parseInt(p.get('z'), 10);
    if ([lat, lng, zoom].every(Number.isFinite))
      out.map = { center: { lat, lng }, zoom, sig: p.get('sig'), cell: p.get('cl') };
  }
  return out;
}
function syncUrl() {
  const p = new URLSearchParams();
  periods.write(p);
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

// ── series helpers ──
const sig = key => AGG.signals[key];
// Day/Night filter (plan-time-of-day.md §3): 'both' → the total series (unchanged); a single bucket →
// that day/night slice. Works for both signal and group nodes; falls back to total if no split exists.
const seriesBlock = node => (todFilter === 'both' ? node.series : (node.series_tod?.[todFilter] || node.series));
const seriesFor = (key, dist) => { const s = seriesBlock(sig(key)); return s[dist] || s.Citywide; };
// each signal evaluates at the freshest month it can trust: settling signals hold back the lag months.
const evalIdx = key =>
  monthIndex(AGG, sig(key).settles ? AGG.latest_settled_month : AGG.latest_complete_month);

// Direction-aware verdict. presence (cfs_drug, needles): down=good. enforcement goal (dealer): up=good.
function verdict(key, series, idx) {
  const t = trend12(series, idx);
  if (!t || t.pct == null) return { label: 'Not enough history', cls: 'verdict-flat', pct: null };
  const goalUp = sig(key).goal === 'up';
  const improving = goalUp ? t.pct > 0.05 : t.pct < -0.05;
  const worsening = goalUp ? t.pct < -0.05 : t.pct > 0.05;
  if (improving) return { label: goalUp ? 'Rising — good' : 'Improving', cls: 'verdict-good', pct: t.pct };
  if (worsening) return { label: goalUp ? 'Falling short' : 'Worsening', cls: 'verdict-bad', pct: t.pct };
  return { label: 'Little change', cls: 'verdict-flat', pct: t.pct };
}
// chip tone: for a goal-up metric a positive change is good; for goal-down it's bad.
function dirClass(key, x) {
  if (x == null || Math.abs(x) < 0.005) return 'delta-flat';
  const good = sig(key).goal === 'up' ? x > 0 : x < 0;
  return good ? 'delta-good' : 'delta-bad';
}

const CHART_SIGNALS = [
  ['cfs_drug', 'Drug-related dispatch records'],
  ['dealer_arrests', 'Dealer arrests'],
];

function focusInfo() {
  const s = sig(focus);
  return { key: focus, label: s.label, note: s.caveat || '', citywideOnly: s.citywide_only };
}

// ── two co-headline cards ──
// The cards are the decoupled "where things stand now" header — always the latest month, never the
// scrubber window (plan D4/D5). One authoritative verdict (12-mo trend) + a subordinate row of
// momentum chips at 1/3/12-mo horizons, each goal-colored (short ones aren't season-adjusted).
function momentumChips(key, series, idx) {
  const horizons = [['1 mo', 1], ['3 mo', 3], ['1 yr', 12]];
  return `<span class="period-changes"><span class="change-label">Compared with the previous period</span><span class="scard__chips">` + horizons.map(([lab, n]) => {
    const pct = momentumN(series, idx, n);
    const tip = n < 12 ? ' title="recent momentum — not season-adjusted"' : ' title="12-mo trend — season-neutral"';
    return `<span class="chip ${dirClass(key, pct)}"${tip}><span class="chip__h">${lab}</span> ${fmtPct(pct)}</span>`;
  }).join('') + `</span></span>`;
}
function summaryCard(key, label, accent) {
  const idx = evalIdx(key), series = seriesFor(key, active), cur = series[idx], v = verdict(key, series, idx);
  const arrow = sig(key).goal === 'up' ? '↑ want up' : '↓ want down';
  return `<button class="scard ${focus === key ? 'is-focused' : ''}" data-focus="${key}" style="--accent:${accent}">
    <span class="scard__label">${label} <small class="scard__goal">${arrow}</small></span>
    <span class="scard__num">${cur.toLocaleString()}<small>${prettyMonth(AGG.months[idx])}</small></span>
    <span class="verdict ${v.cls}">${v.label}${v.pct != null ? ` · 12-mo ${fmtPct(v.pct)}` : ''}</span>
    <span class="scard__comparisons">
      ${yearTags(AGG, locations, key, active, todFilter)}
      ${momentumChips(key, series, idx)}
    </span>
  </button>`;
}
function renderSummary() {
  const headlines = ['cfs_drug','dealer_arrests'];
  const notes = placeCoverage($('#summary-sources'), headlines.map(k => {
    const month = AGG.months[evalIdx(k)];
    const breakdown = k === 'dealer_arrests' ? dealerArrestsNote : dispatchBreakdown(AGG, locations, k, active, todFilter);
    return coverage(locations, k, active, withYearRanges(comparisons(month), AGG, k), todFilter,
      `${sig(k).label} · ${prettyMonth(month)}`, yearNote, { inMethodology: true, breakdown });
  }).join(''));
  notes.children[0].id = 'counts-dispatch';
  notes.children[1].id = 'counts-dealer';
  $('#summary-cards').innerHTML =
    summaryCard('cfs_drug', sig('cfs_drug').label, 'var(--c-orange, #e08a3c)') +
    summaryCard('dealer_arrests', 'Dealer arrests', 'var(--c-green, #2e9e6b)');
  $('#summary-cards').querySelectorAll('.scard').forEach(b => b.onclick = () => setFocus(b.dataset.focus));
}

// ── citywide context card (above the chart) ──
// Mirrors the headline-card format for the FOCUSED signal but at citywide scope — the macro picture
// the district cards drill into. Replaces the old per-district "vs last month/year/typical" strip,
// whose comparisons now live on the card pills (plan: cards decoupled, citywide gets its own slot).
function renderCitywide(key) {
  const card = $('#citywide-card');
  // On a Citywide page the focused headline card already shows this exact number, so the context
  // card would only restate it — hide it (CW-1). It still earns its place on single-district views,
  // where it's the macro backdrop the district headline drills into.
  if (isCitywide(active)) { card.hidden = true; card.innerHTML = ''; return; }
  card.hidden = false;
  const cwOnly = sig(key).citywide_only;
  const city = seriesBlock(sig(key)).Citywide;
  const idx = evalIdx(key);
  const cur = city[idx];
  let shareLine = '';
  if (!cwOnly && !isCitywide(active)) {
    const dseries = seriesFor(key, active);
    const shareNow = city[idx] ? dseries[idx] / city[idx] : null;
    let d = 0, c = 0;
    for (let i = 0; i <= idx; i++) { d += dseries[i]; c += city[i]; }
    const shareAvg = c ? d / c : null;
    shareLine = `<span class="cw__share">${active} is <strong>${shareNow != null ? Math.round(shareNow * 100) + '%' : '—'}</strong> ` +
      `of citywide <small>(typically ${shareAvg != null ? Math.round(shareAvg * 100) + '%' : '—'})</small></span>`;
  }
  card.innerHTML = `
    <span class="cw__label">Citywide · ${sig(key).label}</span>
    <span class="cw__num">${cur.toLocaleString()}<small>${prettyMonth(AGG.months[idx])}</small></span>
    ${momentumChips(key, city, idx)}
    ${shareLine}`;
}

// ── focused chart ──
function chartCoverage() {
  const key = focus;
  const { win } = periods;
  const spans = [period(...periods.selected)];
  if (win.lo >= 12) spans.push(period(AGG.months[win.lo-12], AGG.months[win.hi-12]));
  placeCoverage($('#chart-note'), coverage(locations, key, active, spans, todFilter, focusInfo().label));
}

function renderFocusChart() {
  chartCoverage();
  const fi = focusInfo();
  const series = fi.citywideOnly ? seriesBlock(sig(fi.key)).Citywide : seriesFor(fi.key, active);
  const city = seriesBlock(sig(fi.key)).Citywide;
  const months = AGG.months, partialIdx = months.indexOf(AGG.current_partial_month);
  const maxD = Math.max(1, ...series), maxC = Math.max(1, ...city);
  const unsettledFromIdx = sig(fi.key).settles ? monthIndex(AGG, AGG.latest_settled_month) + 1 : undefined;
  renderChart($('#chart'), {
    months, values: series, partialIdx, unsettledFromIdx,
    overlays: {
      trend: trailing12Line(series),
      priorYear: priorYearLine(series),
      citywideScaled: (fi.citywideOnly || isCitywide(active)) ? null : city.map(v => v * (maxD / maxC)),
    },
    noun: sig(fi.key).axis === 'enforcement' ? 'arrest' : 'report',
    ...periods.chartOptions(),
  });
  let note = fi.note || '';
  if (sig(fi.key).excluded_from_trend) note = '⚠ Excluded from the trend read. ' + note;
  $('#chart-note').textContent = note;
  renderCitywide(fi.key);
}

function buildChartSelector() {
  $('#chart-selector').innerHTML = CHART_SIGNALS.map(([k, lab]) =>
    `<button class="seg ${focus === k ? 'is-active' : ''}" data-f="${k}">${lab}</button>`).join('');
  $('#chart-selector').querySelectorAll('.seg').forEach(b => b.onclick = () => setFocus(b.dataset.f));
}
function setFocus(f) {
  focus = f;
  renderSummary();
  buildChartSelector();
  renderFocusChart();
}

// Keep chart hosts and scope buttons mounted when filters change. Each host
// owns one resize observer, and the selected button keeps its keyboard focus.
function initComposition() {
  $('#composition-chart').innerHTML = OFFENSES.map(({ key, label }) => `
    <figure class="offense-row" data-offense="${key}">
      <figcaption>
        <strong>${label}</strong>
        <span class="offense-current"></span>
        <span class="offense-prior"></span>
      </figcaption>
      <div class="chart-host"></div>
    </figure>`).join('');
  const controls = $('#composition-controls');
  controls.hidden = isCitywide(active);
  if (controls.hidden) return;
  controls.innerHTML = [['district', active], ['citywide', 'Citywide']].map(([key, label]) =>
    `<button class="seg" data-c="${key}">${label}</button>`).join('');
  controls.querySelectorAll('button').forEach(btn => {
    btn.onclick = () => { compScope = btn.dataset.c; renderComposition(); };
  });
}

function renderComposition() {
  const dist = compScope === 'citywide' ? CITYWIDE : active;
  $('#composition-controls').querySelectorAll('button').forEach(btn => {
    const selected = btn.dataset.c === compScope;
    btn.classList.toggle('is-active', selected);
    btn.setAttribute('aria-pressed', String(selected));
  });

  // The same incident can have several offenses. Never sum these series or
  // use their sum as a denominator. Keep the same dates and scale in all rows.
  const idx = monthIndex(AGG, AGG.latest_settled_month);
  const months = AGG.months.slice(0, idx + 1);
  const series = OFFENSES.map(item => ({
    ...item, values: seriesFor(item.key, dist).slice(0, idx + 1),
  }));
  const scaleMax = Math.max(...series.flatMap(s => s.values));
  const hours = todFilter === 'both' ? 'All hours' : todFilter === 'day' ? 'Day only' : 'Night only';
  const scope = `${dist} · ${hours} · ${prettyMonth(months[0])}–${prettyMonth(months[idx])}`;
  $('#composition-period').textContent = scope;
  const fmt = n => n.toLocaleString('en-US');
  for (const { key, label, values } of series) {
    const row = $(`[data-offense="${key}"]`);
    row.querySelector('.offense-current').innerHTML =
      `<b>${fmt(values[idx])}</b> in ${prettyMonth(months[idx])}`;
    row.querySelector('.offense-prior').textContent =
      idx >= 12 ? `${fmt(values[idx - 12])} in ${prettyMonth(months[idx - 12])}` : '';
    renderChart(row.querySelector('.chart-host'), {
      months, values, compact: true, scaleMax, noun: 'incident',
      chartLabel: `${label}, monthly incidents · ${scope}`,
    });
  }

  const spans = [period(months[idx])];
  if (idx >= 12) spans.push(period(months[idx - 12]));
  spans.push(period(months[0], months[idx]));
  placeCoverage($('.offense-data > summary'), series.map(({ key, label }) =>
    coverage(locations, key, dist, spans, todFilter, label, sig(key).caveat)
  ).join(''));
  $('#composition-table').innerHTML = `<table>
    <caption>Monthly incidents · ${scope}</caption>
    <thead><tr><th scope="col">Month</th>${series.map(s => `<th scope="col">${s.label}</th>`).join('')}</tr></thead>
    <tbody>${months.map((ym, i) => `<tr><th scope="row">${prettyMonth(ym)}</th>${
      series.map(s => `<td>${fmt(s.values[i])}</td>`).join('')}</tr>`).reverse().join('')}</tbody>
  </table>`;
}

// ── transition / displacement map (presence only) ──
async function renderMap() {
  if (!transitionData[mapSignal]) transitionData[mapSignal] = await loadTransitions(mapSignal);
  if (pendingRestore) queueRestore(pendingRestore.cell);
  focusDistrict($('#map'), GEO, active);

  const sigMeta = TMETA.signals[mapSignal];
  const knobs = { hot: sigMeta.hot_rate_per_month, floor: TMETA.knobs.floor, band: TMETA.knobs.tide_band };
  const { win: w, base: b } = periods;
  // Day/Night filter: classify the cells off the matching histogram + district tide (plan §3/§5).
  const monthlyKey = todFilter === 'both' ? 'monthly' : `monthly_${todFilter}`;
  const dm = (todFilter === 'both' ? sigMeta.district_monthly : sigMeta[`district_monthly_${todFilter}`])
             || sigMeta.district_monthly;
  setTodFilter(todFilter);   // cell-details breakdown honors the same filter
  const classified = classifyCells(transitionData[mapSignal], dm, w, b, knobs, monthlyKey);
  const counts = renderCells(classified, active, visibleCats, periods);
  placeCoverage($('#map'), coverage(locations, mapSignal, active,
    [period(...periods.selected), period(...periods.comparison)],
    todFilter, 'Block map inputs',
    'These are all inputs before hotspot thresholds. Estimated locations contribute to block counts only. Individual details use source coordinates.'));
  setMarkers(mapSignal, () => loadMarkers(mapSignal));   // lazy-loaded for the per-cell report breakdown
  $('#map-legend').innerHTML = Object.entries(CATEGORY).map(([k, m]) => `
    <button class="legend-item ${visibleCats.has(k) ? '' : 'is-off'}" data-cat="${k}"
            style="--cat:${m.color}" title="Click to show/hide on the map" aria-pressed="${visibleCats.has(k)}">
      <span class="legend-top"><span class="legend-dot"></span><span class="legend-label">${m.label}</span></span>
      <span class="legend-count">${counts[k] || 0}</span>
      <span class="legend-blurb">${m.blurb}</span>
    </button>`).join('');
  $('#map-legend').querySelectorAll('.legend-item').forEach(b =>
    b.onclick = () => { const c = b.dataset.cat; visibleCats.has(c) ? visibleCats.delete(c) : visibleCats.add(c); renderMap(); });
  $('#map-note').innerHTML = hotspotNote(periods, mapSignal, knobs.hot, isCitywide(active) ? null : dm[active]);

  if (pendingRestore) {
    const r = pendingRestore; pendingRestore = null;
    $('#map').scrollIntoView({ behavior: 'smooth', block: 'center' });
    restoreMapView(r.center, r.zoom);
  }
}

// ── page-level Day/Night filter (plan-time-of-day.md §5) ──
// Two independent include/exclude chips at the top of the page; ≥1 must stay on. Changing the filter
// re-renders every viz off the selected day/night slice (cards, citywide, chart, composition, map).
function applyTod() {
  const on = [...document.querySelectorAll('#tod-controls .tod-toggle')]
    .filter(b => b.classList.contains('is-active')).map(b => b.dataset.tod);
  todFilter = on.length === 2 ? 'both' : on[0];
  // Split markers are a lens on the FULL day/night mix; a day- or night-only filter would make the
  // pie contradict the (filtered) marker size, so exclude → force Combined view. (See plan §guardrails.)
  if (todFilter !== 'both' && getSplitView()) { setSplitView(false); refreshSplitToggle(); }
  const hint = $('.tod-filter__hint');
  if (hint) hint.textContent =
    `Day 6am–8pm (14h) · Night 8pm–6am (10h) · showing ${todFilter === 'both' ? 'both' : todFilter + ' only'}`;
  renderSummary();
  renderFocusChart();   // also refreshes the citywide card
  renderComposition();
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
    applyTod();     // recomputes todFilter='both', updates hint, and renderMap() draws split markers
  } else {
    renderMap();    // back to combined
  }
}

// ── district (locked from homepage selection) ──
function initDistrict() {
  active = fromHash(location.hash) || 'Northern';
  // Update header to show which district we're viewing
  const eyebrow = document.querySelector('.app-header__eyebrow');
  if (eyebrow) eyebrow.textContent = isCitywide(active)
    ? 'San Francisco · Citywide · Drug activity'
    : `San Francisco · ${active} district · Drug activity`;
  // Carry the district back to the homepage so its pill stays selected
  const back = document.querySelector('.back-home');
  if (back) back.href = `../#${active.toLowerCase()}`;
}
function renderDistrict() {
  renderSummary();
  buildChartSelector();
  renderFocusChart();
  renderComposition();
  renderMap();
  setupRecentActivity();
}

// Lazy-init the evergreen recent-activity section (live DataSF query) the first time it scrolls
// near view — keeps the ~2 network calls off the initial page load (CWV). District is fixed per page.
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

// ── methodology (D5 / D7 / D9) ──
function renderMethodology() {
  const s = PROV.signals;
  const q = url => `<a href="${url}" target="_blank" rel="noopener">eligible citywide query ↗</a>`;
  const scoped = p => p.query_url;
  const row = (key, why) => {
    const p = s[key];
    return `<li><strong>${AGG.signals[key].label}</strong> — ${why}
      <br><small>${p.dataset_name} (<code>${p.dataset_id}</code>) · ${q(scoped(p))}</small></li>`;
  };
  const scopeLead = method(locations);
  document.getElementById('methodology-body').innerHTML = `
    <p class="meth-lead">Every signal names its dataset and links a runnable Socrata query, so each number
      ties back to source data.</p>
    ${scopeLead}

    <h3>The two headline metrics</h3>
    <ul class="meth-list">
      ${row('cfs_drug', AGG.signals.cfs_drug.caveat)}
      ${row('dealer_arrests', AGG.signals.dealer_arrests.caveat)}
    </ul>

    <h3>Which arrests are excluded?</h3>
    <p class="meth-out-lead">An arrest for drug possession or use alone doesn’t establish that someone was selling drugs.</p>
    <ul class="meth-list meth-list--out">
      ${row('paraphernalia', 'possession of items such as pipes or needles.')}
      ${row('other_drug_arrests', 'other offenses, including possession, being under the influence and loitering where drugs are sold.')}
    </ul>
    <p class="meth-caveat">SFPD incident reports (<code>wg3w-h783</code>) list the offense police recorded.
      They don’t show whether the District Attorney filed charges.</p>

    <h3>Removed entirely — needle / syringe reports</h3>
    <ul class="meth-list meth-list--out">
      <li><strong>Needle / syringe 311 reports</strong> — excluded because changes in how drugs are used can affect syringe reports independently of overall drug activity.
        <br><small>SF 311 Cases (<code>vw6y-z8j6</code>)${s.needles ? ` · ${q(s.needles.query_url)}` : ''}</small></li>
    </ul>

    ${hotspotMethod(TMETA.knobs)}
    <h3>“Where reports are appearing recently” — the evergreen operational view</h3>
    <p>The recent activity map has its own dates. It is
      <strong>queried live from DataSF</strong> each time you open it (the same public dispatch dataset
      and drug-activity filter as the <strong>${AGG.signals.cfs_drug.label}</strong> metric —
      <code>${s.cfs_drug.dataset_id}</code>, ${q(s.cfs_drug.query_url)}), so it is <strong>evergreen</strong>
      and can be a day or two newer than the rest of this page (which is a fixed, validated snapshot).</p>
    <ul class="meth-list">
      <li><strong>Window</strong> — the last 1–8 weeks, anchored to the most recent report in the data
        (not your device clock), so a slow data day never silently shortens it.</li>
      <li><strong>District</strong> — scoped to this page’s district by point-in-polygon against the same
        boundary the map draws, matching the rest of the dashboard (not the dataset’s own, less reliable,
        police-district field).</li>
      <li><strong>Location.</strong> Dispatch records use the nearest named intersection.
        Several locations can share an intersection, so the map shows approximate areas.</li>
    </ul>

    <h3>The Day / Night filter — read shares and trends, not raw day-vs-night totals</h3>
    <p>The time-of-day chips split every report into <strong>Day (6am–8pm, 14 hours)</strong> and
      <strong>Night (8pm–6am, 10 hours)</strong>. These windows mark daylight vs. overnight, not two
      equal halves, so the day bucket spans four more hours and will tend to carry a higher raw count
      for that reason alone. Compare the day/night <em>share</em>, or each bucket's <em>trend</em> over
      time — don't read a larger day total as "more activity per hour." The split is a lens on the full
      mix; the hotspot map still scores each block against its own district tide within the selected
      slice, so the unequal window length doesn't distort the map's hot/cold verdict.</p>

    <p class="meth-foot">${PROV.settle_note}<br>Data current to ${PROV.generated}. History from
      ${PROV.history_start}. Seasonality-aware, observational (not causal).</p>`;
}

// ── boot ──
async function main() {
  try {
    [AGG, PROV, TMETA, locations] = await Promise.all([
      loadAggregates(), loadProvenance(), loadTransitionMeta(), loadLocations('drug')]);
    if (locations.generated !== AGG.generated) throw Error('Inconsistent build dates');
    GEO = await fetch('./data/police_districts.geojson').then(r => r.json());
    $('#data-asof').textContent =
      `Data current to ${AGG.generated} · drug reports evaluate ${prettyMonth(AGG.latest_complete_month)}, ` +
      `arrests evaluate ${prettyMonth(AGG.latest_settled_month)} (latest settled)`;
    periods = setupHotspotPeriods(AGG, TMETA, () => {
      renderFocusChart();
      renderMap();
      syncUrl();
    });
    const parsed = parseUrlParams();

    pendingRestore = parsed.map;
    if (pendingRestore && pendingRestore.sig === 'cfs_drug') mapSignal = pendingRestore.sig;
    onMapState(onMapStateChange);
    initDistrict();
    initComposition();
    wireTodToggles();
    wireSplitToggle({ onChange: enterSplitView });
    wireSearch();
    renderMethodology();
    wireFootnotes();
    renderDistrict();
  } catch (e) {
    const s = $('#status'); s.hidden = false; s.textContent = 'Failed to load data: ' + e.message;
    console.error(e);
  }
}
main();
