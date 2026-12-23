import { loadLocations, inputUrl, reconcile, period, shiftMonth, shiftDay } from '../shared/locations.js';
const locationData = {};
import { parseTSV, groupBy } from './tsv.js';
import { listInterventions, closeIntervention, reopenIntervention, updateIntervention, getIntervention, photoSrc, openPhotoWidget, onPhotosUpdated } from './interventions-client.js';
import { LEVERS } from '../hypothesis/js/datapoints.js';
import { DISTRICTS, PICKER, CITYWIDE, fromHash, toHash, isCitywide } from '../shared/districts.js';

// Base OKR definitions (shared across districts)
const OKR_DEFS = {
  drug: {
    id: 'drug',
    title: 'Reduce visible disorder: Drugs',
    href: './drug/',
    eyebrow: 'Drug activity',
    dataPath: './drug/data/aggregates.json',
    krs: [
      { signal: 'cfs_drug', label: '911 drug complaints', goal: 'down' },
      { signal: 'dealer_arrests', label: 'Dealer arrests', goal: 'up' },
    ]
  },
  unhoused: {
    id: 'unhoused',
    title: 'Reduce unsheltered homelessness',
    href: './unhoused/',
    eyebrow: 'Unhoused presence',
    dataPath: './unhoused/data/aggregates.json',
    krs: [
      { signal: 'encampment', label: '311 encampment & unhoused reports', goal: 'down' },
      { signal: 'cfs_homeless', label: '911 homeless complaints', goal: 'down' },
    ]
  },
  theft: {
    id: 'theft',
    title: 'Reduce property & street crime',
    href: './theft/',
    eyebrow: 'Property & street crime',
    dataPath: './theft/data/aggregates.json',
    krs: [
      { signal: 'shoplifting', label: 'Shoplifting', goal: 'down' },
      { signal: 'commercial', label: 'Commercial burglary & robbery', goal: 'down' },
    ]
  },
};

// District-specific KR #3 for property & street crime
// Each district tracks shoplifting + commercial (shared) plus one emerging local issue
const DISTRICT_KR3 = {
  Northern: { signal: 'fraud', label: 'Fraud reports', goal: 'down' },
  Central: { signal: 'dog_bites', label: 'Dog bites', goal: 'down' },
  Mission: { signal: 'street_robbery', label: 'Street robbery', goal: 'down' },
  Tenderloin: { signal: 'dog_bites', label: 'Dog bites', goal: 'down' },
};

// Build district-specific OKRs. The bespoke 3rd theft KR only exists for the
// four original districts (DISTRICT_KR3); the 6 new districts and the Citywide
// scope have none, so append it only when present — otherwise renderKRTicker
// would dereference an undefined KR and blow up the whole card.
function getOKRsForDistrict(district) {
  const extra = DISTRICT_KR3[district];
  return [
    OKR_DEFS.drug,
    OKR_DEFS.unhoused,
    {
      ...OKR_DEFS.theft,
      krs: [
        ...OKR_DEFS.theft.krs,
        ...(extra ? [extra] : []),
      ]
    },
  ];
}

const STATUS_LABELS = {
  active: 'Active',
  completed: 'Completed',
  planned: 'Planned',
  open_in_progress: 'Open · In progress',
  closed_completed: 'Closed · Completed',
  at_risk_on_hold: 'At risk · On hold',
};
const WORKING_LABELS = { yes: 'Working', no: 'Not working', inconclusive: 'Inconclusive' };

// Map KR labels to their parent OKR for color-coding
const KR_TO_OKR = {
  '911 drug complaints': 'drug',
  'Dealer arrests': 'drug',
  '311 encampment & unhoused reports': 'unhoused',
  '911 unhoused calls': 'unhoused',
  '911 homeless complaints': 'unhoused',
  'Shoplifting': 'theft',
  'Commercial burglary & robbery': 'theft',
  'Fraud reports': 'theft',
  'Dog bites': 'theft',
  'Street robbery': 'theft',
};

const EMERGING_SIGNALS = new Set(Object.values(DISTRICT_KR3).map(kr => kr.signal));

let currentDistrict = 'Northern';
let editingId = null;             // id of the row being edited inline (only one at a time)
let interventionsByDistrict = {};
let aggregatesData = {};
let savedInterventions = [];   // saved hypotheses fetched live from the Worker (see loadSaved)
let savedInterventionsLoaded = false;

function initDistrict() {
  const match = fromHash(location.hash);   // resolves #citywide too; null for unknown
  if (match) currentDistrict = match;
}

function syncUrlHash() {
  const hash = toHash(currentDistrict);
  if (location.hash !== hash) {
    history.replaceState(null, '', hash);
  }
}

function esc(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// A 2-week YoY off a tiny year-ago base is noise; we still show it (freshness) but MARK it below this floor.
const TWO_WK_MIN_BASE = 20;

function sumLast(arr, n) {
  if (!arr || arr.length < n) return null;
  return arr.slice(-n).reduce((a, b) => a + b, 0);
}

function pctChange(current, previous) {
  if (!previous || previous === 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

// Find the week index whose Monday-start date is closest to (isoWeek + dayOffset days). Used to pair a
// week with its ~52-week-prior partner via a −364-day lookup — date-based so it survives 53-week ISO
// years where a fixed idx−52 would mis-pair. −364 is a multiple of 7, so on a contiguous axis it lands
// exactly on a prior Monday.
function nearestWeekIndex(weeks, isoWeek, dayOffset) {
  if (!weeks || !weeks.length) return -1;
  const target = new Date(isoWeek + 'T00:00:00Z');
  target.setUTCDate(target.getUTCDate() + dayOffset);
  const t = target.getTime();
  let best = -1, bestDiff = Infinity;
  for (let i = 0; i < weeks.length; i++) {
    const diff = Math.abs(new Date(weeks[i] + 'T00:00:00Z').getTime() - t);
    if (diff < bestDiff) { bestDiff = diff; best = i; }
  }
  return best;
}

function getKRData(okrId, kr, district) {
  if (EMERGING_SIGNALS.has(kr.signal)) {
    if (!locationData.theft) return null;
    const [last2,prior2,last1,prior1,last3,prior3] = tickerRanges(okrId,kr.signal)
      .map(range => reconcile(locationData.theft,kr.signal,district,range).count);
    return { change1mo:pctChange(last1,prior1), change3mo:pctChange(last3,prior3),
      change2wk:pctChange(last2,prior2), lowBase2wk:prior2<TWO_WK_MIN_BASE,
      base2wk:prior2, goal:kr.goal, settles:true };
  }

  const data = aggregatesData[okrId];
  if (!data) return null;

  const signal = data.signals?.[kr.signal];
  if (!signal) return null;

  // Handle different data structures:
  // - drug/unhoused: signal.series[district] is an array
  // - theft: signal.series[district].reported is an array
  let series = signal.series?.[district] ?? (isCitywide(district) ? signal.citywide : null);
  if (series && typeof series === 'object' && !Array.isArray(series)) {
    series = series.reported;
  }
  if (!series) {
    const districtKey = district.toLowerCase();
    series = signal[districtKey]?.reported;
  }

  if (!series || series.length < 13) return null;

  // Per-signal settle: drug bakes an explicit `settles` per signal (community-911 is creation-stamped
  // even though the dashboard also carries laggy arrest signals); theft/unhoused don't, so fall back to
  // whether the dashboard has a settled-month pointer at all (theft yes, unhoused no).
  const settles = signal.settles ?? (data.latest_settled_month != null);

  // Anchor every chip to the latest SETTLED month for laggy signals (theft ~2mo, drug arrests ~1mo),
  // else the latest complete month. endIdx is the count up to & including the anchor month.
  const anchorMonth = (settles && data.latest_settled_month) || data.latest_complete_month || data.current_partial_month;
  const mi = data.months ? data.months.indexOf(anchorMonth) : -1;
  const endIdx = mi >= 0 ? mi + 1 : (data.current_partial_month != null ? series.length - 1 : series.length);

  // 1-month change: compare last settled month vs same month last year
  const last1 = series[endIdx - 1];
  const prior1 = series[endIdx - 13];
  const change1mo = pctChange(last1, prior1);

  // 3-month change: compare last 3 months vs same 3 months last year
  const last3 = sumLast(series.slice(0, endIdx), 3);
  const prior3 = sumLast(series.slice(0, endIdx - 12), 3);
  const change3mo = pctChange(last3, prior3);

  // 2-week change: latest settled fortnight vs the same fortnight ~52 weeks prior (YoY, from series_weekly).
  let change2wk = null, base2wk = null;
  let weekly = signal.series_weekly?.[district] ?? (isCitywide(district) ? signal.citywide_weekly : null);
  if (weekly && typeof weekly === 'object' && !Array.isArray(weekly)) weekly = weekly.reported;   // theft shape
  const weeks = data.weeks;
  const anchorWeek = (settles && data.latest_settled_week) || data.latest_complete_week;
  if (weekly && weeks && anchorWeek) {
    const wEnd = weeks.indexOf(anchorWeek);
    const pIdx = nearestWeekIndex(weeks, anchorWeek, -364);
    if (wEnd >= 1 && pIdx >= 1) {
      const last2 = sumLast(weekly.slice(0, wEnd + 1), 2);
      const prior2 = sumLast(weekly.slice(0, pIdx + 1), 2);
      change2wk = pctChange(last2, prior2);
      base2wk = prior2;   // year-ago fortnight base — used to flag (not hide) small-N chips
    }
  }
  const lowBase2wk = base2wk != null && base2wk < TWO_WK_MIN_BASE;

  return { change1mo, change3mo, change2wk, lowBase2wk, base2wk, goal: kr.goal, settles };
}

function renderChangeBadge(change, goal, label, opts = {}) {
  if (change === null) {
    return `<span class="kr-ticker__badge kr-ticker--nodata" title="${label}">—</span>`;
  }
  const isUp = change > 0;
  const isDown = change < 0;
  const isGood = (goal === 'down' && isDown) || (goal === 'up' && isUp);
  const arrow = isUp ? '↑' : (isDown ? '↓' : '→');
  const cls = isGood ? 'kr-ticker--good' : 'kr-ticker--bad';
  // Low-base 2wk chips are still shown (freshness) but marked ~ + dotted, with a caveat tooltip —
  // we intentionally discard the usual reliability floor here; a small fortnight base is noisy.
  const low = opts.lowBase;
  const title = low
    ? `${label}. The same two weeks last year had ${opts.base} ${opts.base === 1 ? 'report' : 'reports'}. With fewer than ${TWO_WK_MIN_BASE} reports, a small change can look large.`
    : label;
  return `<span class="kr-ticker__badge ${cls}${low ? ' kr-ticker--lowbase' : ''}" title="${title}">${low ? '~' : ''}${arrow}${Math.abs(change)}%</span>`;
}

function renderKRTicker(okr, district) {
  const items = okr.krs.map(kr => {
    const data = getKRData(okr.id, kr, district);
    if (!data) {
      return `<div class="kr-ticker"><span class="kr-ticker__label">${esc(kr.label)}</span><span class="kr-ticker__badges"><span class="kr-ticker__badge kr-ticker--nodata">—</span></span></div>`;
    }

    return `
      <div class="kr-ticker">
        <span class="kr-ticker__label">${esc(kr.label)}</span>
        <span class="kr-ticker__badges">
          ${renderChangeBadge(data.change2wk, data.goal, data.settles
            ? 'Two weeks compared with a year earlier, allowing time for late reports'
            : 'The latest two weeks compared with a year earlier', { lowBase: data.lowBase2wk, base: data.base2wk })}
          ${renderChangeBadge(data.change1mo, data.goal, '1 month vs last year')}
          ${renderChangeBadge(data.change3mo, data.goal, '3 months vs last year')}
        </span>
      </div>
    `;
  });

  const header = `
    <div class="kr-ticker kr-ticker--header" aria-hidden="true">
      <span class="kr-ticker__label"></span>
      <span class="kr-ticker__badges">
        <span class="kr-ticker__col" title="Two weeks compared with the same weekdays 52 weeks earlier">2wk</span>
        <span class="kr-ticker__col">1mo</span>
        <span class="kr-ticker__col">3mo</span>
      </span>
    </div>
  `;
  return `<div class="kr-tickers">${header}${items.join('')}</div>`;
}

function renderDistrictTabs() {
  return `
    <div class="district-tabs" role="tablist" aria-label="Select district">
      ${PICKER.map(d => `
        <button class="district-tab${isCitywide(d) ? ' district-tab--citywide' : ''}${d === currentDistrict ? ' is-active' : ''}"
                role="tab"
                aria-selected="${d === currentDistrict}"
                data-district="${d}">
          <span class="district-tab__dot"></span>
          ${esc(d)}
        </button>
      `).join('')}
    </div>
  `;
}


function renderOKRCards() {
  const okrs = getOKRsForDistrict(currentDistrict);
  return `
    <div class="okr-grid">
      ${okrs.map(o => `
        <a class="okr-card" href="${o.href}#${currentDistrict.toLowerCase()}">
          <div class="okr-card__body">
            <span class="okr-card__eyebrow">${esc(o.eyebrow)}</span>
            <h3 class="okr-card__title">${esc(o.title)}</h3>
            ${renderKRTicker(o, currentDistrict)}
          </div>
          <wa-icon class="okr-card__arrow" name="arrow-right" label="Open dashboard"></wa-icon>
        </a>
      `).join('')}
    </div>
  `;
}

function formatDate(dateStr) {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function renderImpactBadge(impact) {
  if (!impact) return '—';
  const num = parseFloat(impact);
  if (isNaN(num)) return esc(impact);
  const isGood = num < 0;
  const cls = isGood ? 'impact-badge--good' : 'impact-badge--bad';
  const arrow = isGood ? '↓' : '↑';
  const display = Math.abs(num) + '%';
  return `<span class="impact-badge ${cls}">${arrow}${display}</span>`;
}

function renderKRBadge(kr) {
  if (!kr) return '—';
  const okrId = KR_TO_OKR[kr];
  const cls = okrId ? `kr-badge--${okrId}` : '';
  return `<span class="kr-badge ${cls}">${esc(kr)}</span>`;
}

const isStaleEval = i => i.last_evaluated && (Date.now() - new Date(i.last_evaluated).getTime()) > 30 * 24 * 60 * 60 * 1000;

// Table columns in order. `always` columns always render; the rest render only when at least one row
// has a value — so columns we don't have data for yet are hidden until data fills them.
// Where a row links to see its live results. Prefer the record's own read-only
// view page (reconstructs the analysis from its fields, no editable form); fall
// back to a stored shareable link only for curated rows that have no id.
const viewHref = i => (i.id ? `./hypothesis/?view=${encodeURIComponent(i.id)}` : i.eval_link || null);

const INTERVENTION_COLUMNS = [
  { header: 'ID', cls: 'id', always: true, cell: i => `<span class="mono">${esc(i.intervention_id || i.id?.slice(0,8) || '—')}</span>` },
  { header: 'Photo', cls: 'photo', has: i => i.photos?.length, cell: renderPhotoThumb },
  { header: 'Intervention', cls: 'name', always: true, cell: i => {
      const h = viewHref(i), name = esc(i.intervention || '');
      return h ? `<a class="intervention-link" href="${esc(h)}">${name}</a>` : `<strong>${name}</strong>`;
    } },
  { header: 'Levers', cls: 'levers', has: i => i.levers?.length || i.target_kr, cell: i => renderLeverBadges(i.levers, i.target_kr) },
  { header: 'Status', cls: 'status', always: true, cell: i => renderStatusBadge(i.status) },
  { header: 'Owner', cls: 'owner', has: i => i.owner, cell: i => esc(i.owner || '') },
  { header: 'Started', cls: 'start', has: i => i.start_date, cell: i => formatDate(i.start_date) },
  { header: 'Submitted by', cls: 'submitted', always: true, cell: i => esc(i.person_submitted || '—') },
  { header: 'Last edited', cls: 'edited', always: true, cell: i => formatDate(i.last_edited) },
  { header: '', cls: 'actions', always: true, cell: renderActions },
];

function renderLeverBadges(levers, targetKr) {
  if (levers?.length) {
    return levers.map(l => {
      const okrId = KR_TO_OKR[l] || 'default';
      return `<span class="kr-badge kr-badge--${okrId}">${esc(l)}</span>`;
    }).join(' ');
  }
  if (targetKr) return renderKRBadge(targetKr);
  return '—';
}

function renderStatusBadge(status) {
  const s = status || 'open_in_progress';
  const label = STATUS_LABELS[s] || s;
  const cls = s.replace(/_/g, '-');
  return `<span class="status-badge status--${cls}">${label}</span>`;
}

function renderActions(i) {
  // Saved records edit inline (Archive/Restore live inside the editor). Curated rows
  // without an id just link out to their shared analysis.
  if (i.id) {
    return i.id === editingId
      ? `<span class="action-editing">Editing…</span>`
      : `<button class="action-edit" type="button" data-id="${esc(i.id)}">Edit</button>`;
  }
  if (i.eval_link) return `<a href="${esc(i.eval_link)}" class="eval-link">Evaluate</a>`;
  return '—';
}

// First photo as a fixed-size square thumbnail (fixed dims → no layout shift regardless of the
// image's intrinsic w/h), with a +N badge when a record has more than one. Clicking the row still
// navigates to the read-only view, where the full gallery lives.
function renderPhotoThumb(i) {
  const photos = i.photos || [];
  if (!photos.length) return '';
  const p = photos[0];
  const more = photos.length > 1 ? `<span class="intervention-thumb__more">+${photos.length - 1}</span>` : '';
  return `<span class="intervention-thumb">
    <img src="${esc(photoSrc(p.thumb))}" alt="${esc(p.caption || 'Intervention photo')}" width="44" height="44" loading="lazy">
    ${more}
  </span>`;
}

// Photo strip inside the inline editor: thumbnails link to the full-size image in a new tab. Photos
// are added/removed in the Access-gated widget, so this is display-only (empty-state prompts the button).
function renderEditorPhotoStrip(photos) {
  const list = photos || [];
  if (!list.length) return `<span class="editor-photos__empty">No photos yet.</span>`;
  return list.map(p =>
    `<a class="photos-strip__item" href="${esc(photoSrc(p.full))}" target="_blank" rel="noopener">` +
    `<img src="${esc(photoSrc(p.thumb))}" alt="${esc(p.caption || 'Intervention photo')}" loading="lazy"></a>`
  ).join('');
}

function renderInterventionRow(i, cols) {
  const isEditing = i.id && i.id === editingId;
  const h = isEditing ? null : viewHref(i);   // no click-to-view while editing this row
  const row = `<tr class="intervention-row${h ? ' is-clickable' : ''}${isEditing ? ' is-editing' : ''}"${h ? ` data-href="${esc(h)}"` : ''}>${cols.map(c =>
    `<td class="intervention-cell intervention-cell--${c.cls}${c.tdClass ? ' ' + c.tdClass(i) : ''}">${c.cell(i)}</td>`
  ).join('')}</tr>`;
  if (!isEditing) return row;
  return row + `<tr class="intervention-edit-row"><td colspan="${cols.length}">${renderEditor(i)}</td></tr>`;
}

// Inline editor for one saved record — all fields except location (pin/radius stay in the full
// tool). Fields carry data-ed keys; values are populated after render (populateEditor) so web
// components are upgraded first. Footer: Save · Cancel · Archive|Restore.
function renderEditor(i) {
  const isClosed = i.status === 'closed_completed';
  const leverOpts = LEVERS.map(l => `<wa-option value="${esc(l.key)}">${esc(l.label)}</wa-option>`).join('');
  const loc = (i.lat && i.lng)
    ? `${(+i.lat).toFixed(5)}, ${(+i.lng).toFixed(5)}${i.radius ? ` · ${i.radius} m radius` : ''}`
    : 'No pin set';

  return `<div class="intervention-editor" data-id="${esc(i.id)}">
    <div class="editor-grid">
      <wa-input data-ed="intervention" label="Intervention (title)" class="editor-full"></wa-input>
      <wa-input data-ed="owner" label="Owner"></wa-input>
      <wa-input data-ed="agencies" label="Associated agencies"></wa-input>
      <wa-select data-ed="status" label="Status"${isClosed ? ' disabled hint="Archived — use Restore to reopen"' : ''}>
        <wa-option value="open_in_progress">Open · In progress</wa-option>
        <wa-option value="at_risk_on_hold">At risk · On hold</wa-option>
      </wa-select>
      <wa-select data-ed="levers" label="Levers" multiple class="editor-full">${leverOpts}</wa-select>
      <wa-input data-ed="start_date" type="date" label="Start date"></wa-input>
      <wa-input data-ed="end_date" type="date" label="End date"></wa-input>
      <wa-textarea data-ed="description" label="Description" rows="2" class="editor-full"></wa-textarea>
      <wa-textarea data-ed="evidence" label="Evidence" rows="2" class="editor-full"></wa-textarea>
      <wa-textarea data-ed="tactics" label="Tactics" rows="2" class="editor-full"></wa-textarea>
      <wa-textarea data-ed="roadblock" label="Roadblock / flag" rows="2" class="editor-full"></wa-textarea>
      <wa-textarea data-ed="outcomes" label="Outcomes" rows="2" class="editor-full"></wa-textarea>
      <wa-textarea data-ed="notes" label="Notes" rows="2" class="editor-full"></wa-textarea>
      <wa-textarea data-ed="links" label="Related documents" rows="2" class="editor-full"
                   hint="One URL per line."></wa-textarea>
      <wa-input data-ed="edited_by" label="Edited by" placeholder="Your name" required
                hint="Recorded with your change."></wa-input>
    </div>

    <div class="editor-location">
      <span class="editor-location__label">Location</span>
      <span class="editor-location__val">${esc(loc)}</span>
    </div>
    <p class="editor-location__note">Location can't be changed here. To move it, archive this
      intervention and <a href="./hypothesis/?district=${esc(currentDistrict)}">create a new one</a>
      with the new location.</p>

    <div class="editor-photos">
      <span class="editor-photos__label">Photos</span>
      <div class="editor-photos__strip" data-id="${esc(i.id)}">${renderEditorPhotoStrip(i.photos)}</div>
      <button class="action-btn editor-photos-btn" type="button" data-id="${esc(i.id)}">Add / manage photos</button>
      <p class="editor-photos__note">Photos open in a separate, sign-in-protected tab and save immediately —
        you don't need to click “Save changes” for them.</p>
    </div>

    <p class="editor-error" role="alert" hidden></p>
    <div class="editor-actions">
      ${isClosed
        ? `<button class="action-btn editor-restore" type="button" data-id="${esc(i.id)}" data-name="${esc(i.intervention)}">Restore</button>`
        : `<button class="action-btn editor-archive" type="button" data-id="${esc(i.id)}" data-name="${esc(i.intervention)}">Archive</button>`}
      <span class="editor-actions__spacer"></span>
      <button class="action-btn editor-cancel" type="button">Cancel</button>
      <wa-button class="editor-save" size="small" variant="brand" appearance="accent" data-id="${esc(i.id)}">Save changes</wa-button>
    </div>
  </div>`;
}

// Target KR label per hypothesis datapoint — mirrors the titles in hypothesis/js/datapoints.js.
const KR_LABEL = {
  drug: 'Drug-related complaints', overflow: 'Overflowing trash cans', dumping: 'Illegal dumping',
  hazard: 'Health-hazard waste', homeless_presence: 'Homelessness presence',
};
const sentenceCase = s => { s = (s || '').trim(); return s ? s[0].toUpperCase() + s.slice(1) : s; };

// Map a saved hypothesis (KV) to an interventions-table row. Now includes all tracker fields.
function savedToRow(s) {
  return {
    id: s.id,
    intervention_id: s.intervention_id || null,
    intervention: s.intervention || sentenceCase(s.what) || 'Saved intervention',
    description: s.description || '',
    evidence: s.evidence || '',
    tactics: s.tactics || '',
    owner: s.owner || '',
    agencies: s.agencies || '',
    levers: s.levers || [],
    target_kr: KR_LABEL[s.dp] || (s.dp ? sentenceCase(s.dp) : ''),
    status: s.status || 'open_in_progress',
    start_date: s.start_date || s.date || '',
    end_date: s.end_date || '',
    roadblock: s.roadblock || '',
    outcomes: s.outcomes || '',
    notes: s.notes || '',
    person_submitted: s.person_submitted || '',
    last_edited: s.last_edited || s.created || '',
    // Location — carried through so the inline editor can show the current pin (read-only).
    lat: s.lat, lng: s.lng, radius: s.radius,
    photos: s.photos || [],
    eval_link: s.url,
  };
}

function renderInterventions() {
  // Citywide is a scope, not a district: show every district's interventions.
  const cw = isCitywide(currentDistrict);
  const curated = cw
    ? Object.values(interventionsByDistrict).flat()
    : (interventionsByDistrict[currentDistrict] || []);
  const saved = savedInterventions
    .filter(s => cw || (s.district || 'Other') === currentDistrict)
    .map(savedToRow);
  const allRows = [...curated, ...saved];

  // Archived (closed) interventions are NEVER shown here — there is no toggle to reveal them.
  // Match defensively: anything whose status begins with "closed" (incl. legacy `closed`,
  // current `closed_completed`) is treated as archived and dropped.
  const isArchived = r => /^closed/.test(r.status || '');
  const rows = allRows.filter(r => !isArchived(r));
  // Make it obvious the list is scoped to the district picked in the tabs at the top.
  const head = `<div class="interventions-scope">
    <span class="interventions-scope__dot" aria-hidden="true"></span>
    <span class="interventions-scope__text">Showing ${cw ? '<strong>all districts</strong>' : `<strong>${esc(currentDistrict)}</strong> district`}
      <span class="interventions-scope__hint">· switch with the district tabs above</span></span>
  </div>`;

  if (rows.length === 0) {
    return head + `<p class="intervention-empty">No interventions recorded ${cw ? 'yet' : 'for this district yet'}.</p>`;
  }

  // Only show columns that have data in at least one row (plus the always-on ones).
  const cols = INTERVENTION_COLUMNS.filter(c => c.always || rows.some(r => c.has(r)));

  return head + `
    <div class="intervention-table-wrap">
      <table class="intervention-table">
        <thead><tr>${cols.map(c => `<th>${c.header}</th>`).join('')}</tr></thead>
        <tbody>${rows.map(r => renderInterventionRow(r, cols)).join('')}</tbody>
      </table>
    </div>
  `;
}


// Carry the district the user is viewing into the "Add intervention" tool so the
// form's (required) District field pre-populates. The card is static in index.html.
function updateAddLink() {
  // Target the hypothesis card explicitly — other tool cards (e.g. ./stops/) must keep their own href.
  const card = document.querySelector('.tool-card[href^="./hypothesis/"]');
  if (card) card.href = `./hypothesis/?district=${encodeURIComponent(currentDistrict)}`;
}

function render(container) {
  container.innerHTML = `
    ${renderDistrictTabs()}
    <section class="section-okrs">
      <h2 class="section-label">OKRs</h2>
      ${renderOKRCards()}
      <p class="okr-footnote">
        <a href="#location-coverage">How reports are counted using the 2026 police district map</a>
        ${locationData.theft ? `<span>Updated ${reportDate.format(new Date(locationData.theft.generated))}</span>` : ''}
      </p>
    </section>
    <div class="section-divider"></div>
    <section class="section-interventions${savedInterventionsLoaded ? ' is-loaded' : ''}">
      <h2 class="section-label">Interventions</h2>
      ${renderInterventions()}
    </section>
  `;
  container.removeAttribute('aria-busy');   // real content is in; drop the skeleton's busy flag
  wireEvents(container);
  renderTickerCoverage();
  updateAddLink();
}

function wireEvents(container) {
  container.querySelector('.okr-footnote a').addEventListener('click', event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault(); // Keep the selected district in the URL.
    openCoverage();
  });

  container.querySelectorAll('.district-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      currentDistrict = btn.dataset.district;
      syncUrlHash();
      render(container);
    });
  });

  // Whole-row click opens the intervention's results — except when the click is on
  // an action link/button (Edit / Close / the name link), which handle themselves.
  container.querySelectorAll('.intervention-row.is-clickable').forEach(row => {
    row.addEventListener('click', e => {
      if (e.target.closest('a, button')) return;
      const href = row.dataset.href;
      if (href) window.location.href = href;
    });
  });


  // Enter inline edit mode for a row
  container.querySelectorAll('.action-edit').forEach(btn => {
    btn.addEventListener('click', () => { editingId = btn.dataset.id; render(container); });
  });

  // If a row is expanded into its editor, populate + wire it
  const editor = container.querySelector('.intervention-editor');
  if (editor) wireEditor(container, editor);
}

// Populate + wire the inline editor for the currently-edited row.
async function wireEditor(container, editor) {
  const id = editor.dataset.id;
  const rec = savedInterventions.find(s => s.id === id);
  if (!rec) { editingId = null; return; }

  // Wire actions first so Cancel/Archive/Restore work even before web components finish upgrading.
  editor.querySelector('.editor-cancel')?.addEventListener('click', () => { editingId = null; render(container); });
  editor.querySelector('.editor-save')?.addEventListener('click', () => saveEditor(container, editor, rec));
  editor.querySelector('.editor-archive')?.addEventListener('click', () => {
    if (!confirm(`Archive "${rec.intervention}"? It will be removed from this list.`)) return;
    mutateAndRefresh(container, id, () => closeIntervention(id), 'Could not archive — please try again.');
  });
  editor.querySelector('.editor-restore')?.addEventListener('click', () => {
    mutateAndRefresh(container, id, () => reopenIntervention(id), 'Could not restore — please try again.');
  });
  // Photos live in the Access-gated widget (opens in a new tab). The module-level onPhotosUpdated
  // listener (init) repaints this editor's strip in place when the widget posts back.
  editor.querySelector('.editor-photos-btn')?.addEventListener('click', () => openPhotoWidget(id));

  await populateEditor(editor, rec);
  editor.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

// Fill editor fields from a record. Awaits component upgrade so `.value` assignments stick.
async function populateEditor(editor, rec) {
  await Promise.all([
    customElements.whenDefined('wa-input'),
    customElements.whenDefined('wa-select'),
    customElements.whenDefined('wa-textarea'),
  ]);
  const set = (key, val) => { const el = editor.querySelector(`[data-ed="${key}"]`); if (el) el.value = val; };
  set('intervention', rec.intervention || '');
  set('owner', rec.owner || '');
  set('agencies', rec.agencies || '');
  set('status', rec.status === 'at_risk_on_hold' ? 'at_risk_on_hold' : 'open_in_progress');
  set('start_date', (rec.start_date || rec.date || '').slice(0, 10));
  set('end_date', (rec.end_date || '').slice(0, 10));
  set('description', rec.description || '');
  set('evidence', rec.evidence || '');
  set('tactics', rec.tactics || '');
  set('roadblock', rec.roadblock || '');
  set('outcomes', rec.outcomes || '');
  set('notes', rec.notes || '');
  set('links', (rec.links || []).join('\n'));
  set('edited_by', '');
  // levers is a multi-select: assign the array to the property (not an attribute).
  const lev = editor.querySelector('[data-ed="levers"]');
  if (lev) lev.value = Array.isArray(rec.levers) && rec.levers.length ? rec.levers : (rec.dp ? [rec.dp] : []);
}

// Gather editor fields → PATCH the record → update cache → collapse. Location is omitted, so the
// Worker's partial merge preserves the stored pin/radius.
async function saveEditor(container, editor, rec) {
  const id = editor.dataset.id;
  const g = key => { const el = editor.querySelector(`[data-ed="${key}"]`); return el ? el.value : undefined; };
  const errEl = editor.querySelector('.editor-error');
  const showErr = msg => { if (errEl) { errEl.textContent = msg; errEl.hidden = false; } };

  const title = (g('intervention') || '').trim();
  if (!title) { showErr('Intervention title is required.'); editor.querySelector('[data-ed="intervention"]')?.focus?.(); return; }

  const editedBy = (g('edited_by') || '').trim();
  if (!editedBy) { showErr('Please enter your name in “Edited by” to save a change.'); editor.querySelector('[data-ed="edited_by"]')?.focus?.(); return; }

  const leversEl = editor.querySelector('[data-ed="levers"]');
  const levers = leversEl ? (Array.isArray(leversEl.value) ? leversEl.value : [leversEl.value].filter(Boolean)) : [];

  const data = {
    intervention: title,
    description: (g('description') || '').trim(),
    evidence: (g('evidence') || '').trim(),
    tactics: (g('tactics') || '').trim(),
    owner: (g('owner') || '').trim(),
    agencies: (g('agencies') || '').trim(),
    levers,
    start_date: g('start_date') || '',
    end_date: g('end_date') || '',
    roadblock: (g('roadblock') || '').trim(),
    outcomes: (g('outcomes') || '').trim(),
    notes: (g('notes') || '').trim(),
    links: parseLinks(g('links')),
    edited_by: editedBy,
  };
  // Status is managed by Archive/Restore for closed records — don't reopen one on save.
  if (rec.status !== 'closed_completed') data.status = g('status') || 'open_in_progress';

  const saveBtn = editor.querySelector('.editor-save');
  saveBtn.loading = true; saveBtn.disabled = true;
  try {
    const { item } = await updateIntervention(id, data);
    const idx = savedInterventions.findIndex(s => s.id === id);
    if (idx >= 0) savedInterventions[idx] = item;
    editingId = null;
    render(container);
  } catch (e) {
    saveBtn.loading = false; saveBtn.disabled = false;
    showErr('Could not save — ' + e.message);
  }
}

// Shared close/restore flow: run the mutation, refresh the cached record, collapse the editor.
async function mutateAndRefresh(container, id, fn, errMsg) {
  try {
    const { item } = await fn();
    const idx = savedInterventions.findIndex(s => s.id === id);
    if (idx >= 0) savedInterventions[idx] = item;
    editingId = null;
    render(container);
  } catch (e) {
    alert(errMsg);
  }
}

// One URL per line (or comma-separated); bare hosts get https://; capped. Mirrors the form's parser.
function parseLinks(text) {
  return (text || '')
    .split(/[\n,]+/)
    .map(s => s.trim())
    .filter(Boolean)
    .map(u => /^https?:\/\//i.test(u) ? u : `https://${u}`)
    .slice(0, 20);
}

async function loadAggregates() {
  const allOkrs = [OKR_DEFS.drug, OKR_DEFS.unhoused, OKR_DEFS.theft];
  const results = await Promise.allSettled(
    allOkrs.map(async o => {
      const res = await fetch(o.dataPath);
      if (!res.ok) return null;
      return { id: o.id, data: await res.json() };
    })
  );

  for (const r of results) {
    if (r.status === 'fulfilled' && r.value) {
      aggregatesData[r.value.id] = r.value.data;
    }
  }
}

// The emerging indicators retain the trailing 14 days ending at the two-month settlement boundary.
function tickerRanges(id,key) {
  const data = aggregatesData[id];
  const lag = data.signals[key]?.settles ?? !!data.latest_settled_month;
  const emerging = EMERGING_SIGNALS.has(key);
  const month = emerging ? shiftMonth(data.generated.slice(0,7),-3)
    : lag ? data.latest_settled_month : data.latest_complete_month;
  const end = emerging ? shiftMonth(month,1)+'-01'
    : shiftDay(lag ? data.latest_settled_week : data.latest_complete_week,7);
  const prior = shiftMonth(month,-12);
  return [[shiftDay(end,-14),end], [shiftDay(end,-378),shiftDay(end,-364)],
    period(month),period(prior),period(shiftMonth(month,-2),month),period(shiftMonth(prior,-2),prior)];
}

function openCoverage() {
  const section = document.getElementById('location-coverage');
  section.open = true;
  section.querySelector('summary').focus({ preventScroll: true });
  section.scrollIntoView({ block: 'start' });
}

const reportDate = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
});

function renderMeasureCounts(id, { signal, label }) {
  const data = locationData[id];
  const metric = data.metrics[signal];
  const fmt = n => n.toLocaleString('en-US');
  const estimates = n => n ? `, including ${fmt(n)} located by address or intersection` : '';
  const periods = tickerRanges(id, signal).map(([start, end]) => {
    const span = [start, end < metric.end ? end : metric.end];
    const dates = reportDate.formatRange(new Date(start), new Date(shiftDay(span[1], -1)));
    const r = reconcile(data, signal, currentDistrict, span);
    const local = isCitywide(currentDistrict) ? '' :
      `${fmt(r.count)} in the ${esc(currentDistrict)} district${estimates(r.inferred)}.<br>`;
    const excluded = [
      r.missing && `${fmt(r.missing)} with no reliable location`,
      r.outside && `${fmt(r.outside)} outside all 10 districts`,
    ].filter(Boolean);
    const city = r.eligible
      ? `Citywide totals include ${fmt(r.included)} of ${fmt(r.eligible)} (${(100 * r.included / r.eligible).toFixed(1)}%)${estimates(r.recovered)}.`
      : 'There were no reports citywide for these dates.';
    return `<li><strong>${dates}</strong><br>${local}
      ${city} ${excluded.length ? 'Excluded citywide · ' + excluded.join(' and ') + '.' : ''}<br>
      <a href="${inputUrl(metric, span)}" target="_blank" rel="noopener">Total before location checks ↗</a> ·
      <a href="${inputUrl(metric, span, null, true)}" target="_blank" rel="noopener">Original records (up to 50,000) ↗</a></li>`;
  });
  return `<details class="location-coverage">
    <summary>${esc(label)}</summary>
    ${signal === 'encampment' ? `<p>For 311 reports without usable coordinates, the location can come from an
      <a href="https://data.sf.gov/d/3mea-di5p" target="_blank" rel="noopener">address</a> or
      <a href="https://data.sf.gov/d/jfxm-zeee" target="_blank" rel="noopener">intersection</a>.
      The match must be unique, exact and at least 50 meters inside a district, with no conflicting ZIP code.
      These estimated locations were most common in 2023 and 2024.
      The city changed its 311 reporting categories in June 2025.</p>` : ''}
    <p>The counts use <a href="https://data.sf.gov/d/${metric.dataset}" target="_blank" rel="noopener">DataSF records</a>
      from ${reportDate.format(new Date(metric.retrieved))}. The live records may have changed since then.</p>
    ${['2 weeks', '1 month', '3 months'].map((length, i) =>
      `<strong>${length} compared with a year earlier</strong><ul>${periods[2*i]}${periods[2*i+1]}</ul>`).join('')}
  </details>`;
}

function renderTickerCoverage() {
  const host = document.getElementById('coverage-metrics');
  // Keep expanded metrics intact when saved interventions finish loading or are edited.
  if (!locationData.theft || host.dataset.district === currentDistrict) return;
  const okrs = getOKRsForDistrict(currentDistrict);
  const rows = okrs.flatMap(o => o.krs.map(kr => renderMeasureCounts(o.id, kr)));
  const mapDate = reportDate.format(new Date(locationData.theft.reference.retrieved));
  host.innerHTML = rows.join('') + `<p><a href="./shared/data/police_districts.geojson" target="_blank" rel="noopener">Download the district map</a>.
    The map and address files were downloaded on ${mapDate}.</p>`;
  host.dataset.district = currentDistrict;
  if (location.hash === '#location-coverage') openCoverage();
}

// Saved hypotheses — always live from the Worker. Fetched independently of the main render so a Worker
// outage never blocks the homepage; the table re-renders once they arrive.
async function loadSaved(container) {
  try {
    savedInterventions = await listInterventions();
    savedInterventionsLoaded = true;
  } catch (e) {
    console.warn('saved interventions unavailable —', e.message);
    return;   // table degrades to curated (TSV) rows only
  }
  render(container);
}

function renderMethodology() {
  const host = document.getElementById('home-methodology');
  if (!host) return;
  host.innerHTML = `<details class="home-methodology__d"><summary>Sources &amp; method</summary>
    <p>Open “How reports are counted using the 2026 police district map” above to see the dates, counts and source records for each measure.
    A report on a shared boundary counts once, in the district with the lower ID number.
    Applying the same map to every year can change previously published totals.</p>
    <p>Percent change is the change in reports divided by the earlier count, expressed as a percentage.
    The 1-month and 3-month figures compare the same calendar months a year apart.
    The 2-week figures compare 14 days with the same weekdays 52 weeks earlier.
    A ~ means there were fewer than ${TWO_WK_MIN_BASE} reports in the earlier two weeks, so a small change can look large.</p>
    <p>Dates vary because some reports take longer to arrive. The weekly updates for fraud, dog bites and street robbery
    skip the two most recent full months of SFPD incident reports.
    The 2-week count ends on the last day of the month shown.</p>
    <p>On this page, 911 homeless complaints include only calls classified as “Homeless Complaint.”
    The unhoused dashboard also groups these calls with “Sit/Lie Enforcement.”</p></details>`;
}

async function init() {
  const container = document.getElementById('districts-container');
  if (!container) return;

  try {
    const [interventionsRes] = await Promise.all([
      fetch('./data/interventions.tsv'),
      loadAggregates(),
    ]);

    const text = await interventionsRes.text();
    const interventions = parseTSV(text);
    interventionsByDistrict = groupBy(interventions, 'district');

    initDistrict();
    render(container);
    renderMethodology();   // static; no data dependency

    // Fill fixed-size slots after first paint — no layout shift:
    // - emerging signals update the theft KR3 badge (already rendered as a sized "—")
    // - saved interventions append into the height-reserved table
    Promise.all(['theft','drug','unhoused'].map(async id => {
      const data = await loadLocations(id);
      if (data.generated !== aggregatesData[id]?.generated) throw Error('Mismatched snapshot for '+id);
      return [id,data];
    })).then(pairs => {
      Object.assign(locationData,Object.fromEntries(pairs));
      render(container);
    }).catch(e => {
      document.getElementById('coverage-metrics').textContent = 'Report counts are unavailable. Please reload the page to try again.';
      console.warn('Coverage unavailable',e.message);
    });
    loadSaved(container);   // fire-and-forget; re-renders the table when the saved items arrive

    window.addEventListener('popstate', () => {
      initDistrict();
      render(container);
    });

    // Esc cancels inline edit mode, wherever focus is.
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && editingId) { editingId = null; render(container); }
    });

    // Photo widget pings back after every upload/delete. Refresh the cached record, and — if that
    // record's editor is open — repaint ONLY its photo strip in place. We deliberately avoid a full
    // render() here: repopulating the editor would wipe the user's un-saved text edits. The row's
    // Photo column (auto-hidden when no row has photos) picks up the change on the next natural
    // render (Save / Cancel / Archive).
    onPhotosUpdated(async id => {
      try {
        const item = await getIntervention(id);
        const idx = savedInterventions.findIndex(s => s.id === id);
        if (idx >= 0) savedInterventions[idx] = item;
        if (editingId === id) {
          const strip = container.querySelector(`.editor-photos__strip[data-id="${CSS.escape(id)}"]`);
          if (strip) strip.innerHTML = renderEditorPhotoStrip(item.photos);
        }
      } catch { /* transient fetch error — leave the strip as-is */ }
    });
  } catch (err) {
    console.error('Failed to load data:', err);
    container.innerHTML = '<p class="error">Failed to load data.</p>';
  }
}

init();
