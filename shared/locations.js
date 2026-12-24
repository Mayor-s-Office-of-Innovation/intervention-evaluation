import { downloadCSV } from './map-counts.js';

// Day and date limits are local calendar dates, with exclusive upper bounds.
// Rows are [date+time bucket, ten included counts, inferred subset, exclusions,
// optional HSOC subset]. Both subsets use sparse district indexes.
const groups = {
  cfs_presence: ['cfs_sitlie', 'cfs_homeless'],
  aggregate: ['encampment', 'cfs_sitlie', 'cfs_homeless'],
};
const hours = { morning: [6,12], afternoon: [12,18], early: [18,20], late: [20,22], overnight: [22,6] };
function selected(bucket, filter) {
  if (!filter || filter === 'both') return true;
  if (filter instanceof Set) {
    const name = { early:'evening', late:'evening', overnight:'night' }[bucket] || bucket;
    return filter.has(name);
  }
  return (filter === 'day') === ['morning','afternoon','early'].includes(bucket);
}

// Disclosures are rebuilt on every district or time change. Compute the CSV
// on request from the same snapshot, without putting large data URLs in the DOM.
const snapshots = new Map();
export async function loadLocations(dash) {
  const r = await fetch(new URL('../' + dash + '/data/locations.json', import.meta.url));
  if (!r.ok) throw Error('Location coverage unavailable for ' + dash);
  const data = await r.json();
  snapshots.set(dash, data);
  return data;
}

export function dailyCounts(data, key, filter) {
  const inputs = metricInputs(data, key);
  const channels = inputs.every(m => m.history[0]?.[13]);
  const districts = data.districts;
  const days = new Map();
  for (const metric of inputs) {
    for (const [stamp, ...values] of metric.history) {
      const day = stamp.slice(0, 10);
      if (!days.has(day)) days.set(day, Array(13 + (channels ? 10 : 0)).fill(0));
      if (!selected(stamp.slice(11), filter)) continue;
      const row = days.get(day);
      for (let i = 0; i < 10; i++) {
        row[i] += values[i];
        row[10] += values[i];
        if (channels) row[13+i] += values[12]?.[i] || 0;
      }
      for (const [reason, n] of Object.entries(values[11])) row[reason === 'outside' ? 12 : 11] += n;
    }
  }
  const end = inputs.map(m => m.end).sort()[0];
  const rows = [['SF date', ...districts, 'Citywide', 'No reliable location', 'Outside map',
    ...(channels ? districts.map(d => d + ' via HSOC (included)') : [])]];
  for (let day = Array.from(days.keys()).sort()[0]; day && day < end; day = shiftDay(day, 1)) {
    rows.push([day, ...(days.get(day) || Array(rows[0].length - 1).fill(0))]);
  }
  return rows;
}

export function districtDownload(data, key, filter) {
  const dash = [...snapshots].find(([, snapshot]) => snapshot === data)?.[0];
  const hours = filter instanceof Set ? 'map-' + [...filter].join(',') : filter || 'both';
  return `<button type="button" class="district-download" data-dash="${dash}" data-key="${key}" data-hours="${hours}">Daily counts by 2026 police district (CSV)</button>`;
}
if (typeof document !== 'undefined') document.addEventListener('click', event => {
  const button = event.target.closest('.district-download');
  if (!button) return;
  const { dash, key, hours } = button.dataset;
  const data = snapshots.get(dash);
  const filter = hours.startsWith('map-') ? new Set(hours.slice(4).split(',')) : hours;
  downloadCSV(`${key}-${hours}-${data.generated}`, dailyCounts(data, key, filter));
});

export function shiftMonth(ym, n) {
  const [y,m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y,m-1+n,1)).toISOString().slice(0,7);
}
export function shiftDay(day, n) {
  return new Date(Date.parse(day) + n*86400000).toISOString().slice(0,10);
}
export function period(first, last = first) {
  return [first + '-01', shiftMonth(last,1) + '-01'];
}
export function comparisons(month, theft = false) {
  const spans = [period(month), period(shiftMonth(month,-1))];
  if (theft) spans.push(period(shiftMonth(month,-12)));
  else spans.push(period(shiftMonth(month,-2),month),period(shiftMonth(month,-5),shiftMonth(month,-3)));
  return [...spans, period(shiftMonth(month,-11),month), period(shiftMonth(month,-23),shiftMonth(month,-12))];
}

export function metricInputs(data, key) {
  return (groups[key] || [key]).map(k => data.metrics[k]);
}

export function reconcile(data, key, district, [start,end], filter) {
  const pos = data.districts.indexOf(district);
  if (pos < 0 && district !== 'Citywide') throw Error('Unknown district ' + district);
  let included = 0, recovered = 0, outside = 0, missing = 0, local = 0, inferred = 0;
  let hsoc = 0;
  const inputs = metricInputs(data, key);
  for (const metric of inputs) {
    for (const row of metric.history) {
      const date = row[0].slice(0,10);
      if (date < start || date >= end || !selected(row[0].slice(11),filter)) continue;
      const subset = row[11];
      if (row[13]) {
        hsoc += pos < 0 ? Object.values(row[13]).reduce((a,b) => a+b, 0) : row[13][pos] || 0;
      }
      for (let i=0; i<10; i++) {
        included += row[i+1];
        recovered += subset[i] || 0;
      }
      if (pos >= 0) {
        local += row[pos+1];
        inferred += subset[pos] || 0;
      }
      for (const [reason,n] of Object.entries(row[12])) {
        if (reason === 'outside') outside += n;
        else missing += n;
      }
    }
  }
  return { inputs, included, recovered, missing, outside, eligible: included+missing+outside,
    count: pos < 0 ? included : local, inferred: pos < 0 ? recovered : inferred,
    hsoc: inputs.every(m => m.history[0]?.[13]) ? hsoc : null };
}

export const citywideCountLabel = 'Citywide count before location checks';
const link = (url,label) => `<a target="_blank" rel="noopener" href="${url}">${label}&nbsp;↗</a>`;
export function inputUrl(metric, [start,end], filter, rows=false, group='') {
  const { date, dataset, count, where } = metric;
  const hh = `date_extract_hh(${date})`;
  const time = Object.entries(hours).filter(([k]) => selected(k,filter)).map(([, [lo,hi]]) =>
    `(${hh} >= ${lo} ${lo < hi ? 'AND' : 'OR'} ${hh} < ${hi})`);
  const pred = time.length === 5 ? '' : ' AND (' + time.join(' OR ') + ')';
  const select = group ? `${group}, ${count} AS records` : rows ? '*' : count + ' AS eligible';
  const sql = `SELECT ${select} WHERE (${where}) AND ${date} >= '${start}' AND ${date} < '${end}'${pred}`
    + (group ? ` GROUP BY ${group} ORDER BY ${group} LIMIT 50000` : rows ? ' ORDER BY :id LIMIT 50000' : '');
  return `https://data.sf.gov/resource/${dataset}.json?${new URLSearchParams({ '$query': sql })}`;
}

export function method(data, { geographyOnly = false } = {}) {
  const source = (id,label) => link('https://data.sf.gov/d/'+id, geographyOnly ? label : label + ' ' + id);
  const map = link(new URL('data/police_districts.geojson',import.meta.url),'Download the map');
  const saved = data.reference.retrieved.slice(0,10);
  const districts = `<p>All periods use the ${source('d4vc-q76h','October 2026 police districts')}.
    A report’s coordinates determine its district, even when the report says “Out of SF”.
    A point on a shared boundary counts once, in the district with the lower ID number.
    The citywide total adds up all ten districts. Applying the same map to earlier years can change past totals.</p>
    ${data.metrics.encampment ? `<p>For 311 unhoused reports without usable coordinates, an
    ${source('3mea-di5p','address')} or ${source('jfxm-zeee','intersection')} can provide an estimated location.
    It must match exactly one location at least 50 meters inside a district, with no conflicting ZIP code.
    Estimated locations are less certain, especially in 2023–24.</p>` : ''}`;
  if (geographyOnly) return `${districts}
    <p>District and citywide totals exclude reports outside all ten districts and reports without a reliable location.
      Open the 311 or dispatch counts above to see how many reports were excluded in each period.</p>
    <p>${map}. Reference files saved on ${saved}.</p>`;
  return `${districts}
    <p>Reference files pinned ${saved}.
    ${map}.
    Queries count eligible records citywide before location checks. Live data can change.
    For additional raw pages, increase the query offset in steps of 50,000.
    Percent change uses the difference divided by the earlier count. Shares use the indicated total for the same period.</p>`;
}

const fmt = n => n.toLocaleString('en-US');
const callTypes = { cfs_drug: 'Drug-related dispatch', hsoc: 'Dispatch via HSOC', cfs_homeless: 'Homeless Complaint', cfs_sitlie: 'Sit/Lie Enforcement' };
function exclusionText({ missing, outside }) {
  const reasons = [];
  if (missing) reasons.push(`${fmt(missing)} without a reliable location`);
  if (outside) reasons.push(`${fmt(outside)} outside the map`);
  return reasons.length ? `Excluded citywide · ${reasons.join(' and ')}` : 'None excluded citywide';
}

export function coverage(data,key,district,ranges,filter,label='',note='',{ inMethodology = false, breakdown = '', id = '' } = {}) {
  const cutoff = metricInputs(data, key)[0].end;
  ranges = ranges.map(([a,b]) => [a,b < cutoff ? b : cutoff]);
  ranges = ranges.filter(([start,end], i) => ranges.findIndex(([a,b]) => a === start && b === end) === i);
  const results = ranges.map(span => reconcile(data,key,district,span,filter));
  const time = filter instanceof Set ? [...filter].join(', ') + ' (map)' : filter && filter !== 'both' ? filter : '';
  const lines = results.map((r,i) => {
    const [start,end] = ranges[i];
    const last = shiftDay(end,-1);
    const verify = r.inputs.map(m => {
      const name = inMethodology && m.source === 'encampment'
        ? 'Both 311 categories' : callTypes[m.source] ?? m.source.replaceAll('_',' ');
      const count = link(inputUrl(m,ranges[i],filter),citywideCountLabel);
      const records = link(inputUrl(m,ranges[i],filter,true),inMethodology ? 'View up to 50,000 records' : 'source rows (first 50,000)');
      return `${name}${inMethodology ? '' : ' · ' + m.dataset} · snapshot ${m.retrieved.slice(0,10)} · ${count} · ${records}`;
    }).join('<br>');
    const city = r.eligible ? ` (${r.included < r.eligible && r.included / r.eligible >= .9995 ? '&gt;99.9' : (100*r.included/r.eligible).toFixed(1)}%)` : '';
    const estimated = r.inferred ? ` + ${fmt(r.inferred)} estimated = ${fmt(r.count)}` : '';
    // The summary already gives the first period's exclusions. Equal totals show zero exclusions.
    const excluded = i > 0 && (r.missing || r.outside) ? ` ${exclusionText(r)}.` : '';
    return `<li><strong>${start} – ${last}</strong> · ${district} ${fmt(r.count-r.inferred)} from source coordinates${estimated}.
      The citywide total includes ${fmt(r.included)} of ${fmt(r.eligible)}${city}${r.recovered ? `, including ${fmt(r.recovered)} estimated` : ''}.
      ${excluded}<br>${verify}</li>`;
  }).join('');
  const first = results[0];
  const title = [label,time].filter(Boolean).join(' · ');
  const excluded = exclusionText(first);
  const summary = inMethodology
    ? `<span><strong>${title}</strong><br>${excluded}</span>`
    : `${title} · ${ranges[0][0]} – ${shiftDay(ranges[0][1],-1)} · ${excluded} · How this figure is calculated`;
  return `<details class="location-coverage"${id ? ` id="${id}"` : ''}>
    <summary>${summary}</summary>
    ${breakdown}
    <p>${inMethodology ? 'Report counts' : 'Derived'} · ${district} · refreshed ${data.generated}. ${note}</p>
    ${districtDownload(data, key, filter)}
    <ul>${lines}</ul>
    ${inMethodology ? '' : '<a class="district-method-link" href="#fn-geography">How reports are assigned to districts</a>'}</details>`;
}

// The hash holds the selected district. Resolve the current target on each
// activation because changing the time filter rebuilds the disclosures.
function followFootnote(event, link) {
  event.preventDefault();
  const note = document.getElementById(link.hash.slice(1));
  if (!note) return;
  if (note.matches('details')) note.open = true;
  const target = note.querySelector('summary') || note;
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: 'start', behavior: 'instant' });
}

export function wireFootnotes(selector = '.summary-footnotes a') {
  for (const link of document.querySelectorAll(selector)) {
    link.addEventListener('click', event => followFootnote(event, link));
  }
}

// Chart and map disclosures can be replaced after the page's initial wiring.
if (typeof document !== 'undefined') document.addEventListener('click', event => {
  const link = event.target.closest('.district-method-link');
  if (link) followFootnote(event, link);
});

export function placeCoverage(after,html) {
  let host = after.nextElementSibling;
  if (!host?.classList.contains('coverage-notes')) {
    host = document.createElement('div');
    host.className = 'coverage-notes';
    after.after(host);
  }
  const open = [...host.children].map(el => el.open);
  const selected = host.querySelector('.dispatch-sources input:checked')?.value;
  host.innerHTML = html;
  [...host.children].forEach((el,i) => { el.open = !!open[i]; });
  if (selected) {
    const radio = host.querySelector(`.dispatch-sources input[value="${selected}"]`);
    if (radio) radio.checked = true;
  }
  return host;
}
