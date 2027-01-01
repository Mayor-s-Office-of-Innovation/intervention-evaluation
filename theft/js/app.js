import { DISTRICT_KR3, provisionalNote, reportRevisions, withYearRanges, yearNote, yearRanges, yearTags } from '../../shared/report-changes.js';
import { citywideCountLabel, loadLocations, coverage, comparisons, period, method, inputUrl, reconcile, wireFootnotes } from '../../shared/locations.js';
import { districtShares, sharePercent, shareTable } from '../../shared/district-share.js';
import { theftReportNote } from '../../shared/measure-notes.js';
import { fmtPct, TREND_THRESHOLD, smallComparison, MIN_COMPARISON_COUNT } from '../../shared/percent-change.js';
let locations;
// Orchestration: render a per-signal card for reports open at filing
// (latest full month + three reference comparisons + a 12-mo-trend badge),
// then the chart, then arrests as secondary context.
// Now supports multiple districts via hash routing (e.g., #central, #mission).
import { loadAggregates, loadProvenance } from './data.js';
import {
  prettyMonth, shortMonth, monthIndex, trailingYoY, trailing12Line,
  compareMonth, compareToAverage, reportTone, annualRating,
} from './rollup.js';
import { drawChart } from './chart.js';
import { monthlyTable } from '../../shared/chart.js';
import { initShopliftingMap, setShopliftingDistrict } from './shoplifting-map.js';
import { CITYWIDE, fromHash, isCitywide } from '../../shared/districts.js';

let active = 'Northern';
let AGG, PROV;

const fmtNum = n => (n == null ? '—' : n.toLocaleString('en-US'));
const chartColor = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

const cardsHost = document.getElementById('cards');
const vehicleCardsHost = document.getElementById('vehicle-cards');   // context signals render here (below the map)
const asOf = document.getElementById('data-asof');
const exclHost = document.getElementById('exclusion-note');
let charts = [];

function initDistrict() {
  active = fromHash(location.hash) || 'Northern';

  // Update header to show which district
  const eyebrow = document.querySelector('.app-header__eyebrow');
  if (eyebrow) {
    eyebrow.textContent = isCitywide(active)
      ? 'San Francisco · Citywide · Property & street crime'
      : `San Francisco · ${active} district · Property & street crime`;
  }
  // Carry the district back to the homepage so its pill stays selected
  const back = document.querySelector('.back-home');
  if (back) back.href = `../#${active.toLowerCase()}`;
}

function revisionNote(key) {
  const flags = reportRevisions(AGG, key, active, !!AGG.signals[key]);
  if (!flags.length) return '';
  const items = flags.map(({ date, kind, before, after }) => {
    const when = date.length === 7 ? prettyMonth(date) : `ending ${date}`;
    return `<li>${kind} · ${when} · ${before} → <strong>${after}</strong></li>`;
  }).join('');
  return `<details class="location-coverage report-revisions">
    <summary>Earlier figures revised</summary>
    <p>These figures changed since the ${AGG.revisions.from} update.
      Both versions cover the same incident dates.</p><ul>${items}</ul></details>`;
}

function renderDistrict() {
  cardsHost.innerHTML = '';
  if (vehicleCardsHost) vehicleCardsHost.innerHTML = '';
  charts = [];

  const idx = monthIndex(AGG, AGG.latest_settled_month);
  const retrieved = new Date(locations.metrics.shoplifting.retrieved).toLocaleDateString('en-US', {
    month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/Los_Angeles',
  });
  asOf.textContent = `${isCitywide(active) ? 'Citywide' : active + ' district'} · Open report comparisons through ${prettyMonth(AGG.latest_settled_month)} · Data retrieved ${retrieved}`;

  for (const [key, sig] of Object.entries(AGG.signals)) {
    // Committed KRs render up top; context signals (vehicle) render below the map.
    const host = (sig.context_only && vehicleCardsHost) ? vehicleCardsHost : cardsHost;
    renderCard(key, sig, AGG, idx, host);
  }

  const extra = DISTRICT_KR3[active];
  const local = document.getElementById('district-measure');
  local.hidden = !extra;
  local.innerHTML = extra ? `<h2>${extra.label} · ${active} district</h2>
    ${yearTags(AGG, locations, extra.signal, active)}
    ${revisionNote(extra.signal)}
    ${coverage(locations, extra.signal, active, yearRanges(AGG, extra.signal), null, extra.label,
      'These counts include reports regardless of their status when filed and allow two full months for late reports. ' + provisionalNote + ' ' + yearNote)}` : '';

  renderDetailSections(AGG);
  renderExclusion(AGG);
  renderReportingNote(AGG);
  renderFootnotes(PROV);
  document.getElementById('fn-enforcement').hidden = isCitywide(active);
  wireFootnotes('#cards .fnref, #vehicle-cards .fnref, #reporting-note .fnref, #theft-timing .fnref');

  const draw = () => charts.forEach(fn => fn());
  draw();
}

function averageLabel(avg) {
  return avg > 0 && avg < 1 ? '&lt;1' : avg.toLocaleString('en-US', {maximumFractionDigits: 1});
}

function comparisonText({ cur, ref, avg, prior, pct }) {
  const earlier = ref ?? avg ?? prior;
  if (earlier == null) return '—';
  if (smallComparison(cur, earlier)) {
    const value = avg == null ? fmtNum(earlier) : averageLabel(avg);
    return `${fmtNum(cur)} vs ${value}`;
  }
  return fmtPct(pct);
}

function chip(label, detail, comparison) {
  const t = smallComparison(comparison.cur, comparison.avg ?? comparison.ref) ? 'flat' : reportTone(comparison.pct);
  return `
    <div class="chip chip--${t}">
      <span class="chip__delta">${comparisonText(comparison)}</span>
      <span class="chip__label">${label}</span>
      <span class="chip__detail">${detail}</span>
    </div>`;
}

// Intersection counts come from the same build as the map. The denominator
// includes reports assigned to a district even when the corner is missing.
function shopliftingContext(agg, reported, idx) {
  const leaders = PROV.shoplifting_map?.leaders?.[active];
  if (!leaders || PROV.latest_settled_month !== agg.months[idx]) return '';
  const total = (n, end) => reported.slice(end - n + 1, end + 1).reduce((a,b) => a + b, 0);
  const lines = [12, 3].map(n => {
    const corner = leaders[n];
    if (!corner) return '';
    return `<p><strong>${prettyMonth(agg.months[idx-n+1])}–${prettyMonth(agg.months[idx])}</strong> ·
      ${prettyCorner(corner.intersection)} accounted for ${fmtNum(corner.current)} of ${fmtNum(total(n,idx))} reports,
      compared with ${fmtNum(corner.prior)} of ${fmtNum(total(n,idx-12))} in the same months a year earlier.</p>`;
  }).join('');
  const monthly = [idx, idx-12].map(i => {
    const r = reconcile(locations, 'shoplifting', 'Citywide', period(agg.months[i]));
    return `${fmtNum(r.eligible-r.included)} of ${fmtNum(r.eligible)} in ${prettyMonth(agg.months[i])}`;
  });
  const year = leaders[12];
  return `<details class="location-coverage shoplifting-context">
    <summary><span>${year ? `${prettyCorner(year.intersection)} · ${fmtNum(year.current)} of ${fmtNum(total(12,idx))} reports in 12 months` : 'Shoplifting comparison details'}<br>Citywide exclusions · ${monthly.join(' and ')}</span></summary>
    ${lines}<p>These are the intersections with the most reports for each period. An intersection can include several stores.
      Changes in filing practices can raise or lower the count.</p>
    <p>Reports with no reliable location or a location outside the district map are excluded.
      Different exclusion rates can affect comparisons.</p>
    <p>Reports can appear months after filing. Earlier monthly totals can change substantially.</p>
    <a href="./data/shoplifting-map.json" download>Intersection counts by district and month (JSON)</a>
  </details>`;
}

function renderCard(key, sig, agg, idx, host = cardsHost) {
  // Get district-specific data from new structure. Citywide has no per-district `series` entry —
  // its reported series lives at sig.citywide.reported (no arrests axis citywide).
  const cw = isCitywide(active);
  const districtData = cw
    ? (sig.citywide ? { reported: sig.citywide.reported } : null)
    : sig.series?.[active];
  if (!districtData) {
    console.warn(`No data for ${active} in signal ${key}`);
    return;
  }

  const reported = districtData.reported;
  const arrests = districtData.arrests;

  const month = agg.months[idx];
  const trend = trailingYoY(reported, idx);
  const v = annualRating(trend, sig.noun);
  // Keep the enforcement block district-only.
  const noArrests = !!sig.no_arrests || cw || !arrests;   // vehicle theft: MVT arrests are near-zero, so we suppress the block

  const vsLast = compareMonth(reported, idx, idx - 1);
  const vsYear = compareMonth(reported, idx, idx - 12);
  const vsAvg = compareToAverage(reported, idx);
  const avgLabel = averageLabel(vsAvg.avg);
  const startYear = agg.months[0].slice(0, 4);

  // Preview a positive count for a newer full month without using it for the rating.
  const completeIdx = monthIndex(agg, agg.latest_complete_month);
  const showPeek = agg.latest_complete_month !== agg.latest_settled_month
    && reported[completeIdx] > 0;

  // The recent count is provisional. The chart marks a longer window for late follow-ups.
  let arrMonth, arrMonthLabel, provisionalIdx, provisionalLabel;
  if (!noArrests) {
    arrMonth = arrests[monthIndex(agg, agg.arrest_context_month)];
    arrMonthLabel = new Date(agg.arrest_context_month + '-01T00:00:00')
      .toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    provisionalIdx = monthIndex(agg, agg.latest_settled_month_arrests) + 1;
    provisionalLabel = prettyMonth(agg.months[provisionalIdx]);
  }

  // "In SF context" compares this district against all of SF — self-referential citywide, so suppressed.
  let cityTrend, shares, shareArrow = '';
  if (!cw) {
    cityTrend = trailingYoY(sig.citywide.reported, idx);
    shares = districtShares(agg.months, reported, sig.citywide.reported, idx, 12);
    // Equal displayed shares always get a neutral arrow.
    const now = shares.recent?.percent, baseline = shares.history.percent;
    shareArrow = now == null || baseline == null ? '' : now > baseline ? '▲' : now < baseline ? '▼' : '▬';
  }

  const card = document.createElement('wa-card');
  // Context signals (vehicle) render below the KR map as a full-width editorial "context band":
  // flat, tinted, left-rail — deliberately NOT the bordered scorecard chrome, so it reads as an
  // aside rather than a co-equal OKR. KR cards keep the compact small-multiple scorecard.
  const wide = !!sig.context_only;
  card.className = `scorecard${wide ? ' scorecard--wide' : ''}`;

  // KR cards: title + verdict badge in the wa-card header slot. Context band: no header slot —
  // the title becomes a quiet in-band kicker (below) and the loud verdict tone-badge is dropped.
  const header = `
    <div slot="header" class="scorecard__header">
      <h2 class="scorecard__title">${sig.label}</h2>
      <span class="scorecard__badges">
        <span class="badge badge--${v.tone}">${v.label}</span>
      </span>
    </div>`;
  const kicker = `
    <div class="ctx-band__kicker">
      <span class="scorecard__title">${sig.label}</span>
      <span class="badge badge--context" title="Vehicle theft is separate from the two goals for businesses.">Context</span>
    </div>`;
  const desc = `<p class="scorecard__desc">${sig.desc}</p>`;
  const primary = `
    <div class="primary">
      <div class="primary__eyebrow">${sig.reported_label}</div>
      <div class="evaluating"><strong>${prettyMonth(month)}</strong>
        <span class="evaluating__tag" title="Comparisons allow time for late reports.">Latest month compared</span>
      </div>
      <div class="primary__figure">
        <span class="primary__num">${fmtNum(reported[idx])}</span>
        <span class="primary__unit">${reported[idx] === 1 ? 'report' : 'reports'}</span>
        <span class="primary__trend trend--${v.tone}">12-mo trend ${comparisonText(trend)}</span>
      </div>
      ${showPeek ? `<div class="primary__peek" title="Reports are still arriving for this month. Comparisons use an earlier month.">
        ${shortMonth(agg.latest_complete_month)} so far <strong>${fmtNum(reported[completeIdx])}</strong>
      </div>` : ''}
      <p class="verdict verdict--${v.tone}">${v.text}</p>
      ${revisionNote(key)}
      ${key === 'shoplifting' ? shopliftingContext(agg, reported, idx) : ''}
    </div>`;
  // The two business goals already show the percentage in the 1 mo tag.
  // The vehicle card has no row of year-over-year tags.
  const yearComparison = wide
    ? chip('vs a year ago', `${shortMonth(agg.months[idx - 12])}: ${fmtNum(vsYear.ref)}`, vsYear)
    : `<div class="chip chip--flat">
        <span class="chip__counts">${fmtNum(vsYear.cur)} vs ${fmtNum(vsYear.ref)}</span>
        <span class="chip__label">${new Date(month + '-01T00:00:00').toLocaleDateString('en-US', { month: 'long' })} reports</span>
        <span class="chip__detail">${month.slice(0, 4)} and ${agg.months[idx - 12].slice(0, 4)}</span>
      </div>`;
  const chipsBlock = `
    <div class="chips">
      ${chip('vs last month', `${shortMonth(agg.months[idx - 1])}: ${fmtNum(vsLast.ref)}`, vsLast)}
      ${yearComparison}
      ${chip('vs typical month', `avg ${avgLabel}/mo since ${startYear}`, vsAvg)}
    </div>`;
  const chartBlock = `
    <div class="chart-host" id="chart-${key}"></div>
    <div class="legend">
      <span class="legend__item"><i style="background:var(--chart-monthly)"></i>Reports open at filing</span>
      <span class="legend__item"><i style="background:var(--chart-trend);height:3px"></i>12-month average</span>
      ${noArrests ? '' : `<span class="legend__enforcement">
        <span class="legend__item"><i style="background:var(--chart-arrests)"></i>Reports with a citation or arrest</span>
        <span class="legend__item"><i class="legend__dashed"></i>Provisional from ${provisionalLabel}</span>
      </span>`}
    </div>
    <details class="monthly-data">
      <summary>Monthly data</summary>
      <div class="monthly-scroll" role="region" aria-label="${sig.label} monthly counts" tabindex="0">
        <table></table>
      </div>
    </details>`;
  const sfContext = cw ? '' : `
    <div class="sf-context">
      <div class="sf-context__head">Across San Francisco</div>
      <div class="sf-context__row">
        <span class="sf-context__label">Citywide 12-mo trend</span>
        <span class="sf-context__val delta--${smallComparison(cityTrend.cur, cityTrend.prior) ? 'flat' : reportTone(cityTrend.pct)}">${comparisonText(cityTrend)}</span>
      </div>
      <div class="sf-context__row">
        <a class="sf-context__label fnref" href="#share-${key}">${active} share of SF</a>
        <span class="sf-context__val">${sharePercent(shares.recent)}</span>
      </div>
      <div class="sf-context__row sf-context__sub">
        <span>Last 12 months</span>
        <span>${shareArrow} vs ${sharePercent(shares.history)} since ${startYear}</span>
      </div>
    </div>`;
  const contextBlock = noArrests ? '' : `
    <div class="context">
      <div class="context__head">Reports involving a citation or arrest</div>
      <div class="context__row"><strong>${fmtNum(arrMonth)}</strong> ${arrMonth === 1 ? 'report' : 'reports'} so far for ${arrMonthLabel}</div>
      <p class="context__note">
        Police can file a follow-up months after a theft. It counts in the month the theft happened.
        Reports on the blue line are excluded from the open report total above.
        <a class="fnref" href="#fn-enforcement">Why the blue line is dashed</a>
      </p>
    </div>`;
  const foot = `
    <small class="scorecard__foot">
      The 12-month trend compares open reports in the 12 months through ${prettyMonth(month)} with the previous 12 months.
    </small>`;

  const spans = comparisons(month,true);
  spans.push(period(agg.months[0],month), period(agg.months[0],agg.months.at(-1)));
  if (showPeek) spans.push(period(agg.latest_complete_month));
  const notes = coverage(locations,key,active,wide ? spans : withYearRanges(spans, agg, key),null,'Reports',
    'The monthly average runs through the month shown on the card. ' + (wide ? '' : yearNote),
    shares ? { id: 'share-' + key, breakdown: shareTable(active, shares) } : {}) +
    (noArrests ? '' : coverage(locations,key+'_arrests',active,
      [period(agg.arrest_context_month), period(agg.months[0], agg.months.at(-1))],null,'Citations or arrests'));
  // Keep everything from the chart down in the last shared row of the two KR cards.
  const body = wide
    ? `<div class="ctx-band__grid">
         <div class="ctx-band__lede">${kicker}${desc}${primary}</div>
         <div class="ctx-band__chart">${chartBlock}</div>
       </div>
       <div class="ctx-band__meta">${chipsBlock}${sfContext}</div>
       ${foot}${notes}`
    : `${desc}${primary}<div class="scorecard__comparisons">${yearTags(agg, locations, key, active)}${chipsBlock}</div><div>${chartBlock}${sfContext}${contextBlock}${foot}${notes}</div>`;
  card.innerHTML = wide ? body : `${header}${body}`;
  host.appendChild(card);

  // The average uses the same settled months as the scorecard. Raw counts
  // can include a still-settling month once the calendar month has ended.
  const avg = trailing12Line(reported.slice(0, idx + 1)).map(x => (x == null ? null : x / 12));
  const fullMonths = agg.months.slice(0, completeIdx + 1);
  const lines = [
    { values: avg, color: chartColor('--chart-trend'), width: 2.5, label: '12-month average' },
    { values: reported.slice(0, fullMonths.length), color: chartColor('--chart-monthly'), width: 2.25, label: 'Reported monthly' },
  ];
  // Arrests line only where an arrests axis is meaningful (not vehicle theft).
  if (!noArrests) lines.splice(1, 0,
    { values: arrests.slice(0, fullMonths.length), color: chartColor('--chart-arrests'), width: 1.5, opacity: 0.85,
      dashTailFrom: provisionalIdx, label: 'Reports involving a citation or arrest' });
  monthlyTable(card.querySelector('.monthly-data table'), `${sig.label} · ${active}`, fullMonths, lines,
    i => (i > idx ? ' (still settling)' : '') + (!noArrests && i >= provisionalIdx ? ' (provisional citations and arrests)' : ''));
  charts.push(() => drawChart(
    card.querySelector(`#chart-${key}`), fullMonths, lines,
    { unsettledFromIdx: idx + 1,
      label: `${sig.label}. Monthly counts of reports open at filing and 12-month average.` +
        (noArrests ? '' : ` Reports involving a citation or arrest are provisional from ${provisionalLabel} onward.`) },
  ));
}

// ── Vehicle-theft DETAIL section (Workstream B). Renders once per signal carrying a baked `detail`
// node (currently only vehicle). All numbers are pre-baked over the signal's own window (2018→present)
// for stable percentages; the hour histogram is the honest home for "when" after the Day/Night toggle
// was dropped. ──
const TYPE_ORDER = [['auto', 'Auto'], ['truck', 'Truck'], ['motorcycle', 'Motorcycle'], ['other', 'Other']];
const prettyCorner = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replace(/\s*\\\s*/g, ' & ').toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
const hourLabel = i => ({ 0: '12a', 6: '6a', 12: '12p', 18: '6p' }[i] || '');

function renderDetailSections(agg) {
  const host = document.getElementById('detail-sections');
  if (!host) return;
  const html = [];
  for (const sig of Object.values(agg.signals)) {
    const d = sig.detail?.[active];
    if (d) html.push(detailSection(sig, d, agg.months[0].slice(0, 4)));
  }
  host.innerHTML = html.join('');
}

function detailSection(sig, d, chartStartYear) {
  const startYear = (d.start || '2018').slice(0, 4);
  const tm = d.type_mix;
  const untypedPct = tm.total ? Math.round((tm.untyped / tm.total) * 100) : 0;

  // Bars descending by count so length reads top-to-bottom (review Fix 7); the "Other" catch-all is
  // pinned last regardless of size since it's a residual bucket, not a vehicle class.
  const typeBars = TYPE_ORDER
    .map(([k, label]) => ({ k, label, n: tm.buckets[k] || 0 }))
    .sort((a, b) => (a.k === 'other') - (b.k === 'other') || b.n - a.n)
    .map(({ k, label, n }) => {
      const pct = tm.typed ? (n / tm.typed) * 100 : 0;
      return `<div class="tbar">
      <span class="tbar__label">${label}</span>
      <span class="tbar__track"><span class="tbar__fill" style="width:${pct.toFixed(1)}%"></span></span>
      <span class="tbar__val">${Math.round(pct)}% <small>(${fmtNum(n)})</small></span>
    </div>`;
    }).join('');

  const maxHour = Math.max(1, ...d.hours);
  const peak = d.hours.indexOf(Math.max(...d.hours));
  const hourBars = d.hours.map((n, i) => {
    const h = n ? Math.max(2, Math.round((n / maxHour) * 100)) : 0;
    const hr = i % 12 === 0 ? 12 : i % 12;
    const ampm = i < 12 ? 'am' : 'pm';
    return `<span class="hour-bar${i === peak ? ' hour-bar--peak' : ''}" style="height:${h}%"
      title="${hr}${ampm} — ${fmtNum(n)} reports"></span>`;
  }).join('');
  const hourAxis = d.hours.map((_, i) => `<span class="hours-axis__t">${hourLabel(i)}</span>`).join('');

  const maxCorner = Math.max(1, ...d.top_intersections.map(t => t.n));
  const cornerBars = d.top_intersections.map(t => `<div class="cbar">
      <span class="cbar__label" title="${prettyCorner(t.intersection)}">${prettyCorner(t.intersection)}</span>
      <span class="cbar__track"><span class="cbar__fill" style="width:${((t.n / maxCorner) * 100).toFixed(1)}%"></span></span>
      <span class="cbar__val">${fmtNum(t.n)}</span>
    </div>`).join('');

  const queries = coverage(locations,'vehicle_detail',active,[[d.start,locations.metrics.vehicle_detail.end]],
    null,'Vehicle detail','Type comes from the incident description. Hour uses the recorded incident time. Top intersections omit blank names. <a href="./data/vehicle-counts.csv" download>District totals by type, hour and intersection (CSV)</a>. Each breakdown counts the same reports.');
  return `<section class="detail" aria-labelledby="vehicle-detail-heading">
    <h2 id="vehicle-detail-heading" class="detail__head">${sig.reported_label} in depth · ${active}</h2>
    <p class="detail__note">This breakdown includes reports from ${startYear} onward, regardless of their status when filed.
      The chart above starts in ${chartStartYear} and includes only reports marked “Open or Active” when filed.</p>

    <div class="detail-grid">
      <div class="dt-panel">
        <div class="dt-panel__title">What kind of vehicle</div>
        ${typeBars}
        <p class="dt-panel__foot">Percentages use reports that name a single vehicle type.
          The other ${fmtNum(tm.untyped)} of ${fmtNum(tm.total)} reports (${untypedPct}%) list no type or more than one.</p>
      </div>

      <div class="dt-panel">
        <div class="dt-panel__title">Recorded incident time <span class="dt-panel__tag">incident hour</span></div>
        <div class="hours">${hourBars}</div>
        <div class="hours-axis">${hourAxis}</div>
        <p class="dt-panel__foot">Hour from the incident date and time. This can reflect an attempt or a recovery.</p>
      </div>
    </div>

    <div class="dt-panel dt-panel--wide">
      <div class="dt-panel__title">Intersections with the most reports since ${startYear}</div>
      ${cornerBars}
      <p class="dt-panel__foot">The intersection may be where someone found the vehicle.
        Reports without an intersection are excluded from this list.</p>${queries}
    </div>
  </section>`;
}

function renderExclusion(agg) {
  if (!agg.excluded || !agg.excluded.length) return;
  exclHost.innerHTML = agg.excluded.map(e =>
    `<strong>The “${e.code}” code alone doesn’t count.</strong> ${e.reason}`).join('<br>');
}

function renderReportingNote(agg) {
  const host = document.getElementById('reporting-note');
  if (!host) return;
  const settled = prettyMonth(agg.latest_settled_month);
  const complete = prettyMonth(agg.latest_complete_month);
  const preview = agg.latest_complete_month === agg.latest_settled_month ? '' :
    ` Counts for ${complete} are provisional.`;
  host.innerHTML = `
    <div class="callout__title">Why open report comparisons end in ${settled}</div>
    <p>Filing delays for business theft reports in Northern determine the comparison month.
      All districts use that month for open reports, including vehicle theft.
      Delays can differ by district and type of theft.${preview}
      <a class="fnref" href="#fn-settled">How reporting delays are estimated</a></p>
    <p>The <strong>12-month trend</strong> compares annual report totals.
      A change of at least ${TREND_THRESHOLD * 100}% counts as “Rising” or “Falling.” Smaller changes count as “Little change.”
      If either count is below ${MIN_COMPARISON_COUNT}, the comparison shows counts without a rating. Calendar months vary in length.</p>`;
}

function renderFootnotes(prov) {
  const host = document.getElementById('footnotes');
  if (!host || !prov) return;
  const link = url => `<a href="${url}" target="_blank" rel="noopener">${citywideCountLabel} ↗</a>`;
  const code = s => `<code class="fn-filter">${s}</code>`;
  const cw = isCitywide(active);
  const items = [];
  const scopedMeta = s => code(s.filter) + ' · ' + link(s.citywide_query_url) + ' (by month)';

  for (const key of ['shoplifting', 'commercial']) {
    const s = prov.signals[key];
    if (!s) continue;
    items.push({ id: `fn-${key}`, title: s.label,
      body: `${s.why} <span class="fn-meta">${scopedMeta(s)}</span>` });
  }
  if (!cw) items.push({ id: 'fn-sf-context', title: 'District share of citywide reports',
    body: `The district share compares open reports in ${active} with open reports citywide.
      The first share covers 12 months. The second starts in ${prettyMonth(AGG.months[0])}.
      Both periods end in ${prettyMonth(AGG.latest_settled_month)}.` });
  for (const e of prov.excluded || []) {
    items.push({ id: 'fn-excluded', title: `Excluded — ${e.code}`,
      body: `${e.why} <span class="fn-meta">Filter: ${code(e.where)} · ${link(e.query_url)} (by year)</span>` });
  }
  if (prov.axes) {
    items.push({ id: 'fn-axes', title: 'Reports by outcome',
      body: `${prov.axes.reported.why} `
          + `${code(prov.axes.reported.where)}<br>`
          + `${prov.axes.arrests.why} `
          + `${code(prov.axes.arrests.where)}<p>Citations or arrests by month, citywide before location checks · `
          + ['shoplifting', 'commercial'].map(key => {
            const m = locations.metrics[key + '_arrests'];
            const url = inputUrl(m, [AGG.months[0]+'-01', m.end], null, false, `date_trunc_ym(${m.date})`);
            return `<a href="${url}" target="_blank" rel="noopener">${prov.signals[key].label} ↗</a>`;
          }).join(' · ') + '</p>' });
  }
  document.getElementById('settle-method').innerHTML = prov.settle_note +
    '<p><a href="./data/filing-delays.csv" download>Northern filing samples by days to file (CSV)</a>. Each row gives the number of reports with that delay.</p>';
  const veh = prov.signals.vehicle;
  if (veh) {
    items.push({ id: 'fn-vehicle', title: veh.label,
      body: `${veh.why} <span class="fn-meta">${scopedMeta(veh)}</span>` });
  }

  items.push({id:'fn-geography', title:'Location and coverage', body:method(locations)});
  host.innerHTML = items.map(it =>
    `<li id="${it.id}" tabindex="-1"><strong>${it.title}.</strong> ${it.body}</li>`).join('');
}

(async function main() {
  try {
    [AGG, PROV, locations] = await Promise.all([loadAggregates(), loadProvenance(), loadLocations('theft')]);
    if (locations.generated !== AGG.generated) throw Error('Inconsistent build dates');

    document.getElementById('report-count-note').innerHTML = theftReportNote;
    wireFootnotes('.report-count-link, .methodology__list .fnref');
    initDistrict();
    renderDistrict();
    initShopliftingMap(active, locations);   // deferred: loads + inits only when scrolled into view

    let t;
    window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => charts.forEach(fn => fn()), 150); });
    window.addEventListener('themechange', () => setTimeout(() => charts.forEach(fn => fn()), 0));
    window.addEventListener('hashchange', () => {
      initDistrict();
      renderDistrict();
      setShopliftingDistrict(active);   // no-op until the map has loaded
    });
  } catch (err) {
    document.getElementById('cards').innerHTML =
      `<p class="error">Could not load data: ${err.message}</p>`;
    console.error(err);
  }
})();
