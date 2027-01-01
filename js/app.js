import { citywideCountLabel, loadLocations, districtDownload, inputUrl, metricInputs, reconcile, shiftDay } from '../shared/locations.js';
import { dispatchBreakdown } from '../shared/dispatch.js';
import { dealerArrestsNote, localReportNote, theftReportNote } from '../shared/measure-notes.js';
import { DISTRICT_KR3, allowsForLateReports, comparisonDates, comparisonNote, provisionalNote,
  periodLabel, reportRevisions, yearChanges, yearRanges } from '../shared/report-changes.js';
const locationData = {};
import { parseTSV, groupBy } from './tsv.js';
import { listInterventions, closeIntervention, reopenIntervention, updateIntervention, getIntervention, photoSrc, openPhotoWidget, onPhotosUpdated } from './interventions-client.js';
import { LEVERS } from '../hypothesis/js/datapoints.js';
import { interventionDate as formatDate } from '../shared/sf-calendar.js';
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
      { signal: 'cfs_drug', label: 'Drug-related dispatch records' },
      { signal: 'dealer_arrests', label: 'Dealer arrests' },
    ]
  },
  unhoused: {
    id: 'unhoused',
    title: 'Reduce unsheltered homelessness',
    href: './unhoused/',
    eyebrow: 'Unhoused presence',
    dataPath: './unhoused/data/aggregates.json',
    krs: [
      { signal: 'encampment', label: '311 encampment & unhoused reports' },
      { signal: 'cfs_presence', label: 'Unhoused dispatch records' },
    ]
  },
  theft: {
    id: 'theft',
    title: 'Reduce property & street crime',
    href: './theft/',
    eyebrow: 'Property & street crime',
    dataPath: './theft/data/aggregates.json',
    krs: [
      { signal: 'shoplifting', label: 'Shoplifting' },
      { signal: 'commercial', label: 'Commercial burglary & robbery' },
    ]
  },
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
  drug: 'drug', homeless_presence: 'unhoused', encampments: 'unhoused',
  shoplifting: 'theft', commercial_burglary: 'theft', street_robbery: 'theft',
  'Drug-related dispatch records': 'drug',
  'Unhoused dispatch records': 'unhoused',
  // Keep historical intervention labels working.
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

let currentDistrict = 'Northern';
let editingId = null;             // id of the row being edited inline (only one at a time)
let interventionsByDistrict = {};
let aggregatesData = {};
let savedInterventions = [];
const interventionStatus = { saved: 'loading', curated: 'loading' };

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

function badgeTitle({ length, low, now, prior, provisional, title }, data, signal) {
  if (provisional) return title;
  const period = { '2 wk': '2 weeks', '1 mo': '1 month', '3 mo': '3 months' }[length];
  if (now == null || prior == null) return `${period} · Count unavailable`;
  if (prior === 0) return `${period} · No records a year earlier`;
  if (low) return `${period} vs last year’s ${prior} ${prior === 1 ? 'record' : 'records'}`;
  if (length !== '2 wk') return `${period} vs last year`;
  return allowsForLateReports(data, signal)
    ? 'Two weeks compared with a year earlier, allowing time for late reports'
    : 'The latest two weeks compared with a year earlier';
}

function renderKRTicker(okr, district) {
  const data = aggregatesData[okr.id];
  const items = okr.krs.map(kr => {
    const changes = yearChanges(data, locationData[okr.id], kr.signal, district);
    const dates = data ? comparisonDates(data, kr.signal) : [];
    const commonYear = dates.length && dates.every(d => d.year === dates[0].year) ? dates[0].year : '';
    const dateLabel = [commonYear, changes?.[0].provisional ? 'Provisional' : ''].filter(Boolean).join(' · ');
    const badges = changes?.map(change => {
      const title = badgeTitle(change, data, kr.signal);
      const cls = change.showCounts ? 'kr-ticker--counts'
        : `kr-ticker--${change.tone}`;
      const value = change.showCounts ? `${change.now} <span>vs ${change.prior}</span>` : change.text;
      return `<span class="kr-ticker__badge ${cls}" title="${title}">${value}</span>`;
    }).join('') ?? '<span class="kr-ticker__badge kr-ticker--nodata">—</span>';
    return `<div class="kr-ticker" data-signal="${kr.signal}">
      <span class="kr-ticker__label">${esc(kr.label)}
        ${reportRevisions(data, kr.signal, district).length ? '<small>Earlier figures revised</small>' : ''}</span>
      <span class="kr-ticker__badges">${badges}</span>
      ${data ? `<small class="kr-ticker__dates">
        <span>${dateLabel || 'Dates'}</span>
        ${dates.map(d => `<span>${d.label}${commonYear ? '' : '<br>' + d.year}</span>`).join('')}
      </small>` : ''}
    </div>`;
  });

  const header = `
    <div class="kr-ticker kr-ticker--header" aria-hidden="true">
      <span class="kr-ticker__label">vs last year</span>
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
                role="tab" id="district-${d}" aria-controls="district-panel"
                tabindex="${d === currentDistrict ? 0 : -1}"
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
  { header: 'Actions', cls: 'actions', always: true, cell: renderActions },
];

function renderLeverBadges(levers, targetKr) {
  if (levers?.length) {
    return levers.map(l => {
      const okrId = Object.hasOwn(KR_TO_OKR, l) ? KR_TO_OKR[l] : 'default';
      return `<span class="kr-badge kr-badge--${okrId}">${esc(leverLabel(l))}</span>`;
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

const KR_LABEL = new Map(LEVERS.map(l => [l.key, l.title || l.label]));
const leverLabel = key => KR_LABEL.get(key) || sentenceCase(key.replaceAll('_', ' '));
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
    target_kr: s.dp ? leverLabel(s.dp) : '',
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

function activeInterventions() {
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
  return allRows.filter(r => !isArchived(r));
}

function interventionScope() {
  return `<div class="interventions-scope">
    <span class="interventions-scope__dot" aria-hidden="true"></span>
    <span class="interventions-scope__text">Showing ${isCitywide(currentDistrict) ? '<strong>all districts</strong>' : `<strong>${esc(currentDistrict)}</strong> district`}
      <span class="interventions-scope__hint">· switch with the district tabs above</span></span>
  </div>`;
}

function renderInterventions(container) {
  const section = container.querySelector('.section-interventions');
  const notice = section.querySelector('.intervention-notice');
  const list = section.querySelector('.intervention-list');
  const rows = activeInterventions();
  const { saved, curated } = interventionStatus;
  const loading = saved === 'loading' || curated === 'loading';
  const failed = saved === 'failed' || curated === 'failed';
  const empty = !loading && !failed && !rows.length;
  let message = '';
  if (loading) {
    message = saved === 'loading' ? 'Loading saved interventions…' : 'Loading additional interventions…';
  } else if (failed) {
    message = saved === 'failed' && curated === 'ready'
      ? 'Unable to load saved interventions.' : 'Unable to load the full intervention list.';
    if (rows.length) message += ' This list may be incomplete.';
  } else if (empty) {
    message = isCitywide(currentDistrict) ? 'No active interventions citywide.' : 'No active interventions in this district.';
  }
  section.classList.toggle('is-loaded', !loading);
  list.setAttribute('aria-busy', String(loading));
  notice.classList.toggle('intervention-empty', empty);
  notice.textContent = message;
  if (!rows.length) {
    list.replaceChildren();
    return;
  }

  // Only show columns that have data in at least one row (plus the always-on ones).
  const cols = INTERVENTION_COLUMNS.filter(c => c.always || rows.some(r => c.has(r)));

  // A second source may arrive while a saved row is being edited. Keep the draft and its listeners.
  const draft = editingId && list.querySelector(`.intervention-editor[data-id="${CSS.escape(editingId)}"]`);
  const focused = draft?.contains(document.activeElement) ? document.activeElement : null;
  list.innerHTML = `
    <div class="intervention-table-wrap">
      <table class="intervention-table">
        <thead><tr>${cols.map(c => `<th>${c.header}</th>`).join('')}</tr></thead>
        <tbody>${rows.map(r => renderInterventionRow(r, cols)).join('')}</tbody>
      </table>
    </div>
  `;
  if (draft) list.querySelector('.intervention-editor')?.replaceWith(draft);
  focused?.focus({ preventScroll: true });
  wireInterventions(container, list, draft);
}


// Carry the district the user is viewing into the "Add intervention" tool so the
// form's (required) District field pre-populates. The card is static in index.html.
function updateAddLink() {
  // Target the hypothesis card explicitly — other tool cards (e.g. ./stops/) must keep their own href.
  const card = document.querySelector('.tool-card[href^="./hypothesis/"]');
  if (card) card.href = `./hypothesis/?district=${encodeURIComponent(currentDistrict)}`;
}

// Late report counts can update the cards without replacing an open intervention editor.
function renderOKRs(container) {
  container.querySelector('.section-okrs').innerHTML = `
    <h2 class="section-label">OKRs</h2>
    ${renderOKRCards()}
    <p class="okr-footnote">
      <a href="#comparison-counts">Dates and counts</a>
      <a href="#location-coverage">How reports are counted using the 2026 police district map</a>
      ${locationData.theft ? `<span>Updated ${reportDate.format(new Date(locationData.theft.generated))}</span>` : ''}
    </p>
  `;
  container.querySelectorAll('.okr-footnote a').forEach(link => link.addEventListener('click', event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault(); // Keep the selected district in the URL.
    openCoverage(link.hash);
  }));
  renderTickerCoverage();
}

function render(container) {
  container.innerHTML = `
    ${renderDistrictTabs()}
    <div id="district-panel" role="tabpanel" aria-labelledby="district-${currentDistrict}">
      <section class="section-okrs"></section>
      <div class="section-divider"></div>
      <section class="section-interventions">
        <h2 class="section-label">Interventions</h2>
        ${interventionScope()}
        <p class="intervention-notice" role="status"></p>
        <div class="intervention-list"></div>
      </section>
    </div>
  `;
  renderOKRs(container);
  renderInterventions(container);
  container.removeAttribute('aria-busy');   // real content is in; drop the skeleton's busy flag
  updateAddLink();

  const tabs = container.querySelectorAll('.district-tab');
  tabs.forEach((btn, i) => {
    btn.addEventListener('keydown', e => {
      const index = { ArrowLeft: (i + tabs.length - 1) % tabs.length, ArrowRight: (i + 1) % tabs.length,
        Home: 0, End: tabs.length - 1 }[e.key];
      if (index == null || e.altKey || e.metaKey || e.ctrlKey) return;
      e.preventDefault();
      tabs[index].click();
    });
    btn.addEventListener('click', () => {
      if (btn.dataset.district === currentDistrict) return;
      currentDistrict = btn.dataset.district;
      syncUrlHash();
      render(container);
      container.querySelector('.district-tab.is-active').focus();
    });
  });
}

function wireInterventions(container, list, draft) {
  // Whole-row click opens the intervention's results — except when the click is on
  // an action link/button (Edit / Close / the name link), which handle themselves.
  list.querySelectorAll('.intervention-row.is-clickable').forEach(row => {
    row.addEventListener('click', e => {
      if (e.target.closest('a, button')) return;
      const href = row.dataset.href;
      if (href) window.location.href = href;
    });
  });


  // Enter inline edit mode for a row
  list.querySelectorAll('.action-edit').forEach(btn => {
    btn.addEventListener('click', () => {
      editingId = btn.dataset.id;
      renderInterventions(container);
    });
  });

  // If a row is expanded into its editor, populate + wire it
  const editor = list.querySelector('.intervention-editor');
  if (editor && editor !== draft) wireEditor(container, editor);
}

function closeEditor(container, id) {
  editingId = null;
  renderInterventions(container);
  const trigger = container.querySelector(`.action-edit[data-id="${CSS.escape(id)}"]`);
  (trigger || container.querySelector('.district-tab.is-active')).focus();
}

// Populate + wire the inline editor for the currently-edited row.
async function wireEditor(container, editor) {
  const id = editor.dataset.id;
  const rec = savedInterventions.find(s => s.id === id);
  if (!rec) { editingId = null; return; }

  // Wire actions first so Cancel/Archive/Restore work even before web components finish upgrading.
  editor.querySelector('.editor-cancel')?.addEventListener('click', () => closeEditor(container, id));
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
  const title = editor.querySelector('[data-ed="intervention"]');
  await title.updateComplete;
  if (editor.isConnected && document.activeElement === document.body) title.focus();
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
    closeEditor(container, id);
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
    closeEditor(container, id);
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

function openCoverage(hash) {
  const section = document.getElementById('location-coverage');
  section.open = true;
  const target = hash === '#comparison-counts' ? document.getElementById('comparison-counts') : section.querySelector('summary');
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: 'start' });
}

const reportDate = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
});

function renderMeasureCounts(id, { signal, label }) {
  const data = locationData[id];
  const inputs = metricInputs(data, signal);
  const cutoff = inputs.map(m => m.end).sort()[0];
  const sources = [...new Set(inputs.map(m =>
    `<a href="https://data.sf.gov/d/${m.dataset}" target="_blank" rel="noopener">DataSF records</a> from ${reportDate.format(new Date(m.retrieved))}`))];
  const fmt = n => n.toLocaleString('en-US');
  const estimates = n => n ? `, including ${fmt(n)} located by address or intersection` : '';
  const ranges = yearRanges(aggregatesData[id], signal);
  const periods = ranges.map(([start, end], i) => {
    const span = [start, end < cutoff ? end : cutoff];
    const dates = reportDate.formatRange(new Date(start), new Date(shiftDay(span[1], -1)));
    const r = reconcile(data, signal, currentDistrict, span);
    const shortDate = end > cutoff ? dates : periodLabel(span, i < 2).full;
    const local = isCitywide(currentDistrict) ? '' :
      `${fmt(r.count)} in the ${esc(currentDistrict)} district${estimates(r.inferred)}.<br>`;
    const excluded = [
      r.missing && `${fmt(r.missing)} with no reliable location`,
      r.outside && `${fmt(r.outside)} outside all 10 districts`,
    ].filter(Boolean);
    const city = r.eligible
      ? `Citywide totals include ${fmt(r.included)} of ${fmt(r.eligible)} (${(100 * r.included / r.eligible).toFixed(1)}%)${estimates(r.recovered)}.`
      : 'There were no reports citywide for these dates.';
    const links = inputs.map(metric => `
      ${inputs.length > 1 ? esc(aggregatesData[id].signals[metric.source].label) + ' · ' : ''}
      <a href="${inputUrl(metric, span)}" target="_blank" rel="noopener">${citywideCountLabel} ↗</a> ·
      <a href="${inputUrl(metric, span, null, true)}" target="_blank" rel="noopener">Original records (up to 50,000) ↗</a>`).join('<br>');
    return {
      cell: `<td><strong>${fmt(r.count)}</strong><br>${shortDate}</td>`,
      excluded: fmt(r.missing + r.outside),
      detail: `<li><strong>${dates}</strong><br>${local}
        ${city} ${excluded.length ? 'Excluded citywide · ' + excluded.join(' and ') + '.' : ''}<br>${links}</li>`,
    };
  });
  const comparisons = ['2 weeks', '1 month', '3 months'].map((length, i) =>
    ({ length, latest: periods[2*i], prior: periods[2*i+1] }));
  const reportNote = DISTRICT_KR3[currentDistrict]?.signal === signal ? localReportNote : theftReportNote;
  return `<details class="location-coverage">
    <summary>${esc(label)}</summary>
    <table class="comparison-counts">
      <caption>${esc(label)} · ${esc(currentDistrict)}</caption>
      <thead><tr><th scope="col">Period</th><th scope="col">Latest</th><th scope="col">A year earlier</th></tr></thead>
      ${comparisons.map(({ length, latest, prior }) => `<tbody>
        <tr><th scope="row">${length}</th>${latest.cell}${prior.cell}</tr>
        <tr class="comparison-exclusions">
          <th scope="row" aria-label="Excluded citywide, ${length}">Excluded citywide</th>
          <td>${latest.excluded}</td><td>${prior.excluded}</td>
        </tr>
      </tbody>`).join('')}
    </table>
    ${districtDownload(data, signal)}
    ${id === 'theft' ? reportNote : ''}
    ${DISTRICT_KR3[currentDistrict]?.signal === signal ? `<p>${provisionalNote}</p>` : ''}
    ${signal === 'dealer_arrests' ? dealerArrestsNote : dispatchBreakdown(aggregatesData[id], data, signal, currentDistrict)}
    ${signal === 'encampment' ? `<p>For 311 reports without usable coordinates, the location can come from an
      <a href="https://data.sf.gov/d/3mea-di5p" target="_blank" rel="noopener">address</a> or
      <a href="https://data.sf.gov/d/jfxm-zeee" target="_blank" rel="noopener">intersection</a>.
      The match must be unique, exact and at least 50 meters inside a district, with no conflicting ZIP code.
      These estimated locations were most common in 2023 and 2024.
      The city changed its 311 reporting categories in June 2025.</p>` : ''}
    <p>The counts use ${sources.join(' and ')}. The live records may have changed since then.</p>
    ${comparisons.map(({ length, latest, prior }) =>
      `<strong>${length} compared with a year earlier</strong><ul>${latest.detail}${prior.detail}</ul>`).join('')}
  </details>`;
}

function renderTickerCoverage() {
  const host = document.getElementById('coverage-metrics');
  // Keep expanded metrics intact when saved interventions finish loading or are edited.
  if (!locationData.theft || host.dataset.district === currentDistrict) return;
  const okrs = getOKRsForDistrict(currentDistrict);
  const rows = okrs.flatMap(o => o.krs.map(kr => renderMeasureCounts(o.id, kr)));
  document.getElementById('comparison-counts').textContent = `Dates and counts · ${currentDistrict}`;
  document.getElementById('comparison-note').textContent = comparisonNote;
  const mapDate = reportDate.format(new Date(locationData.theft.reference.retrieved));
  host.innerHTML = rows.join('') + `<p><a href="./shared/data/police_districts.geojson" target="_blank" rel="noopener">Download the district map</a>.
    The map and address files were downloaded on ${mapDate}.</p>`;
  host.dataset.district = currentDistrict;
  if (['#location-coverage', '#comparison-counts'].includes(location.hash)) openCoverage(location.hash);
}

// Either source can provide rows while the other is pending or unavailable.
async function loadInterventions(container, source) {
  try {
    const signal = AbortSignal.timeout?.(15000);
    if (source === 'saved') {
      savedInterventions = await listInterventions(signal);
    } else {
      const res = await fetch('./data/interventions.tsv', { signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const columns = text.split('\n', 1)[0].trim().split('\t');
      if (!columns.includes('district') || !columns.includes('intervention')) {
        throw new Error('Invalid intervention table');
      }
      interventionsByDistrict = groupBy(parseTSV(text), 'district');
    }
    interventionStatus[source] = 'ready';
  } catch (e) {
    interventionStatus[source] = 'failed';
    console.warn(`${source} interventions unavailable —`, e.message);
  }
  renderInterventions(container);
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
    ${comparisonNote}</p>
    <p>Dates vary because some reports take longer to arrive. The weekly updates for fraud, dog bites and street robbery
    skip the two most recent full months of SFPD incident reports.
    For those three measures, the 2-week count ends on the last day of the month shown. Other measures use two full Monday–Sunday weeks.</p>
    <p>Police reports can appear in the public data months after filing. Each report counts in the month of the incident.
    ${provisionalNote}</p>
    <p>Both dispatch measures include records from the 911 dispatch center and 311 requests routed through
    the Healthy Streets Operations Center (HSOC). Open the dispatch counts above to compare the two sources.
    A 311 request can also lead to a dispatch, so adding the two unhoused measures can count the same situation twice.</p></details>`;
}

async function init() {
  const container = document.getElementById('districts-container');
  if (!container) return;

  try {
    await loadAggregates();

    initDistrict();
    render(container);
    renderMethodology();   // static; no data dependency

    // Load report counts and the two intervention sources independently after first paint.
    Promise.all(['theft','drug','unhoused'].map(async id => {
      const data = await loadLocations(id);
      if (data.generated !== aggregatesData[id]?.generated) throw Error('Mismatched snapshot for '+id);
      return [id,data];
    })).then(pairs => {
      Object.assign(locationData,Object.fromEntries(pairs));
      renderOKRs(container);
    }).catch(e => {
      document.getElementById('coverage-metrics').textContent = 'Report counts are unavailable. Please reload the page to try again.';
      console.warn('Coverage unavailable',e.message);
    });
    loadInterventions(container, 'curated');
    loadInterventions(container, 'saved');

    window.addEventListener('popstate', () => {
      initDistrict();
      render(container);
    });

    // Esc cancels inline edit mode, wherever focus is.
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && editingId && !e.defaultPrevented) closeEditor(container, editingId);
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
