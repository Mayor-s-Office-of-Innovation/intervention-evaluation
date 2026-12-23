// Each raw snapshot stays in the ignored cache. Publish counts and reference versions only.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { DISTRICTS } from '../districts.js';
import { districtLocator } from '../geography.js';
import { manifest, sha, buildLookup, recover, placement } from './recovery.mjs';

const [dash, ...keys] = process.argv.slice(2);
const root = new URL('../../' + dash + '/', import.meta.url);
const cache = new URL('build/cache/', root);
const data = new URL('data/', root);
const previous = districtLocator(JSON.parse(readFileSync(new URL('reference/previous.geojson',import.meta.url))));
const file = name => new URL(name,cache);
const names = DISTRICTS.map(n => n.toUpperCase());
const bump = (obj,k,n=1) => { obj[k] = (obj[k] || 0) + n; };
const lookup = dash === 'unhoused' ? buildLookup() : null;
mkdirSync(data,{recursive:true});
if (dash !== 'theft') copyFileSync(new URL('../data/police_districts.geojson',import.meta.url),new URL('police_districts.geojson', data));

function assign(key) {
  const dispatch = ['cfs_homeless','cfs_sitlie','cfs_drug'].includes(key);
  const spec = JSON.parse(readFileSync(file(key+'_source.json')));
  const raw = readFileSync(file(key+'_raw.json'));
  if (spec.sha256 !== sha(raw)) throw Error('Snapshot mismatch: ' + key);
  const inputs = JSON.parse(raw);
  if (inputs.length !== spec.rows) throw Error('Row count mismatch: '+key);
  const reference = key.startsWith('encampment') ? lookup : null;
  const rows = new Map();
  const audit = {};
  for (const r of inputs) {
    const id = r[spec.id], dt = r[spec.date];
    if (!id || !dt) throw Error('Missing ID or date: '+key);
    if (dt.slice(0,10) < spec.start.slice(0,10) || dt.slice(0,10) >= spec.end)
      throw Error('Record outside extract window: '+key);
    const point = {district:null,lat:null,lng:null,...placement(r,reference)};
    const time = dash === 'theft' ? r.incident_datetime : dt;
    const hour = Number(time.slice(11,13));
    if (point.reason === 'overlap' || point.reason === 'conflict')
      throw Error('Review ' + point.reason + ' in ' + key + ' ' + id);
    if (dispatch && !['N','HSOC'].includes(r.onview_flag))
      throw Error('Missing or unknown dispatch source: '+key+' '+id);
    const prior = rows.get(id);
    if (prior) {
      if (dispatch && prior.origin !== r.onview_flag) throw Error('Conflicting dispatch sources: '+key+' '+id);
      if (!spec.distinct || prior.recorded !== (r.police_district?.toUpperCase() || null) ||
          prior.date !== dt.slice(0,10) || prior.district !== point.district ||
          prior.lat !== point.lat || prior.lng !== point.lng || prior.hour !== hour)
        throw Error('Inconsistent repeated ID: '+key+' '+id);
      if (dash === 'theft') {
        if (prior.resolution !== r.resolution || prior.reported !== r.report_datetime ||
            prior.occurred !== time || prior.intersection !== r.intersection)
          throw Error('Conflicting fields on one SFPD report: '+key+' '+id);
        // Keep all vehicle descriptions so type assignment never depends on row order.
        if (key === 'vehicle') prior.descriptions.push(r.incident_description);
      }
      continue;
    }
    const details = Object.fromEntries(spec.detail.map(c => [c,r[c]]));
    const rec = {id, date:dt.slice(0,10), ym:dt.slice(0,7), hour,
      ...point, recorded:r.police_district?.toUpperCase() || null};
    rec.recovered = rec.method === 'address' || rec.method === 'intersection';
    if (dispatch) rec.origin = r.onview_flag;
    if (spec.detail.length) rec.detail = details;
    if (dash === 'theft') {
      Object.assign(rec, {resolution:r.resolution, occurred:time,
        intersection:r.intersection, reported:r.report_datetime});
      if (key === 'vehicle') rec.descriptions = [r.incident_description];
    }
    if (!Number.isInteger(rec.hour) || rec.hour < 0 || rec.hour > 23) throw Error('Invalid hour: '+key);
    if (key === 'encampment') rec.component = r.service_name === 'General Request' ? 'unhoused_individual' : 'encampment_only';
    rows.set(id,rec);
    if (key === 'encampment' && !rec.recovered && rec.district) {
      const inferred = recover(r.address, reference);
      if (inferred.district) {
        const name = rec.date.slice(0,4) + '-' + inferred.method;
        const test = audit[name] ??= {matched:0, agreed:0};
        test.matched++;
        if (inferred.district === rec.district) test.agreed++;
      }
    }
  }
  writeFileSync(file(key+'_assigned.json'),JSON.stringify([...rows.values()]));
  const sections = {};
  // Each metric keeps its own unit, date range and resolution gate.
  function observe(metric,rec) {
    const {date,hour,district,method,reason,recorded,recovered,lat,lng} = rec;
    // 18–20 and 20–22 belong to the same map bucket but different day/night filters.
    const split = dash === 'theft' ? 'all' : hour < 6 || hour >= 22 ? 'overnight'
      : hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : hour < 20 ? 'early' : 'late';
    const name = date+' '+split;
    const s = sections[metric] ??= {daily:{},years:{}};
    const day = s.daily[name] ??= {districts:Array(10).fill(0), inferred:{}, excluded:{}};
    if (district) {
      const pos = names.indexOf(district);
      if (pos < 0) throw Error(district);
      day.districts[pos]++;
      if (rec.origin === 'HSOC') bump(day.hsoc ??= {}, pos);
      if (recovered) bump(day.inferred, pos);
    } else bump(day.excluded, reason);
    const y = s.years[date.slice(0,4)] ??= {eligible:0, native:{}, previous:{}, direct:{}, final:{},
      moves:{}, reasons:{}, conflicts:0, outOfSF:0, ties:0};
    y.eligible++;
    // Isolate the polygon change from switching off native labels or recovering a location.
    const old = recovered || !lat ? null : previous(lng,lat).district;
    const direct = recovered ? null : district;
    bump(y.native, recorded || 'UNKNOWN');
    bump(y.previous,old || 'UNKNOWN');
    bump(y.direct,direct || 'UNKNOWN');
    bump(y.final,district || 'UNKNOWN');
    if (old !== direct) bump(y.moves,(old || 'UNKNOWN')+' → '+(direct || 'UNKNOWN'));
    if (district && recorded && recorded !== district) y.conflicts++;
    if (district && recorded === 'OUT OF SF') y.outOfSF++;
    if (rec.edge) y.ties++;
    bump(y.reasons,reason || method);
  }
  for (const r of rows.values()) {
    if (dash === 'theft' && ['shoplifting','commercial','vehicle'].includes(key)) {
      if (key === 'vehicle') observe('vehicle_detail',r);
      if (r.date < '2021-01-01') continue;
      if (r.resolution === 'Open or Active') observe(key,r);
      if (r.resolution === 'Cite or Arrest Adult') observe(key+'_arrests',r);
    } else observe(key,r);
  }
  const metrics = {};
  for (const [metric, {daily,years}] of Object.entries(sections)) {
    const history = Object.keys(daily).sort().map(k => {
      const {districts,inferred,excluded} = daily[k];
      const row = [k,...districts,inferred,excluded];
      // Only these three dispatch series have exactly two possible sources.
      if (dispatch) row.push(daily[k].hsoc || {});
      return row;
    });
    metrics[metric] = {history,years};
  }
  writeFileSync(file(key+'_coverage.json'),JSON.stringify({spec,metrics,audit,reference:sha(JSON.stringify(manifest))}));
  console.log(key,rows.size,'eligible rows,', [...rows.values()].filter(r=>r.recovered).length,'recovered',audit);
}
for (const key of keys) assign(key);
