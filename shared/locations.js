// Day and date limits are local calendar dates, with exclusive upper bounds.
// Rows are [date+time bucket, ten included counts, inferred subset by index, exclusions].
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

export async function loadLocations(dash) {
  const r = await fetch(new URL('../' + dash + '/data/locations.json', import.meta.url));
  if (!r.ok) throw Error('Location coverage unavailable for ' + dash);
  return r.json();
}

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

export function reconcile(data, key, district, [start,end], filter) {
  const pos = data.districts.indexOf(district);
  if (pos < 0 && district !== 'Citywide') throw Error('Unknown district ' + district);
  let included = 0, recovered = 0, outside = 0, missing = 0, local = 0, inferred = 0;
  const inputs = (groups[key] || [key]).map(k => data.metrics[k]);
  for (const metric of inputs) {
    for (const row of metric.history) {
      const date = row[0].slice(0,10);
      if (date < start || date >= end || !selected(row[0].slice(11),filter)) continue;
      const subset = row[11];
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
    count: pos < 0 ? included : local, inferred: pos < 0 ? recovered : inferred };
}

const link = (url,label) => `<a target="_blank" rel="noopener" href="${url}">${label} ↗</a>`;
export function inputUrl(metric, [start,end], filter, rows=false) {
  const { date, dataset, count, where } = metric;
  const hh = `date_extract_hh(${date})`;
  const time = Object.entries(hours).filter(([k]) => selected(k,filter)).map(([, [lo,hi]]) =>
    `(${hh} >= ${lo} ${lo < hi ? 'AND' : 'OR'} ${hh} < ${hi})`);
  const pred = time.length === 5 ? '' : ' AND (' + time.join(' OR ') + ')';
  const sql = `SELECT ${rows ? '*' : count + ' AS eligible'} WHERE (${where}) AND ${date} >= '${start}' AND ${date} < '${end}'${pred}`
    + (rows ? ' ORDER BY :id LIMIT 50000' : '');
  return `https://data.sf.gov/resource/${dataset}.json?${new URLSearchParams({ '$query': sql })}`;
}

export function method(data) {
  const ref = data.reference;
  const source = (id,label) => link('https://data.sf.gov/d/'+id,label + ' ' + id);
  return `<p>All periods use the ${source('d4vc-q76h','October 2026 police districts')}.
    A report’s coordinates determine its district, even when the report says “Out of SF”.
    A point on a shared boundary counts once, in the district with the lower ID number.
    The citywide total adds up all ten districts. Applying the same map to earlier years can change past totals.</p>
    ${data.metrics.encampment ? `<p>For 311 unhoused reports without usable coordinates, an
    ${source('3mea-di5p','address')} or ${source('jfxm-zeee','intersection')} can provide an estimated location.
    It must match exactly one location at least 50 meters inside a district, with no conflicting ZIP code.
    These estimates carry uncertainty, especially in 2023–24.
    The 311 reporting categories also changed in June 2025.</p>` : ''}
    <p>Reference files pinned ${ref.retrieved.slice(0,10)}.
    ${link(new URL('data/police_districts.geojson',import.meta.url),'Download the map')}.
    Queries count eligible records citywide before location checks. Live data can change.
    For additional raw pages, increase the query offset in steps of 50,000.
    Percent change uses the difference divided by the earlier count. Shares use the indicated total for the same period.</p>`;
}

const fmt = n => n.toLocaleString('en-US');
export function coverage(data,key,district,ranges,filter,label='',note='') {
  const cutoff = data.metrics[(groups[key] || [key])[0]].end;
  ranges = ranges.map(([a,b]) => [a,b < cutoff ? b : cutoff]);
  const results = ranges.map(span => reconcile(data,key,district,span,filter));
  const time = filter instanceof Set ? [...filter].join(', ') + ' (map)' : filter && filter !== 'both' ? filter : '';
  const lines = results.map((r,i) => {
    const [start,end] = ranges[i];
    const last = shiftDay(end,-1);
    const verify = r.inputs.map(m => `${m.source.replaceAll('_',' ')} · snapshot ${m.retrieved.slice(0,10)} · ${link(inputUrl(m,ranges[i],filter),m.dataset+' eligible')}
      · ${link(inputUrl(m,ranges[i],filter,true),'source rows (first 50,000)')}`).join('<br>');
    const city = r.eligible ? ` (${(100*r.included/r.eligible).toFixed(1)}%)` : '';
    return `<li><strong>${start} – ${last}</strong> · ${district} ${fmt(r.count-r.inferred)} from source coordinates
      + ${fmt(r.inferred)} estimated = ${fmt(r.count)}.
      The citywide total includes ${fmt(r.included)} of ${fmt(r.eligible)}${city}, including ${fmt(r.recovered)} estimated.
      Excluded citywide · ${fmt(r.missing)} without a reliable location and ${fmt(r.outside)} outside the map.<br>${verify}</li>`;
  }).join('');
  const first = results[0];
  return `<details class="location-coverage">
    <summary>${[label,time].filter(Boolean).join(' · ')} · Excluded citywide (${ranges[0][0]} – ${shiftDay(ranges[0][1],-1)}) · ${fmt(first.missing)} without a reliable location, ${fmt(first.outside)} outside the map · How this figure is calculated</summary>
    <p>Derived · ${district} · refreshed ${data.generated}. ${note}</p>
    <ul>${lines}</ul>${method(data)}</details>`;
}

export function placeCoverage(after,html) {
  let host = after.nextElementSibling;
  if (!host?.classList.contains('coverage-notes')) {
    host = document.createElement('div');
    host.className = 'coverage-notes';
    after.after(host);
  }
  const open = [...host.children].map(el => el.open);
  host.innerHTML = html;
  [...host.children].forEach((el,i) => { el.open = !!open[i]; });
}
