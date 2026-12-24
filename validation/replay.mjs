// Weekly gate. The raw files stay in the build cache. This check deliberately does
// not import placement, recovery, or the dashboard's latitude-indexed ray test.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';

const read = path => readFileSync(new URL('../'+path,import.meta.url));
const json = path => JSON.parse(read(path));
const byLongitude = new Map();
const bin = x => Math.floor(x*100);
const geo = json('shared/data/police_districts.geojson');
for (const f of geo.features) {
  const {district,id} = f.properties;
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  // Winding number after rotating the axes. Keep a bounding index for the vertical ray.
  for (const poly of polys) for (const ring of poly) {
    for (let i=1;i<ring.length;i++) {
      const [a,b] = ring[i-1], [c,d] = ring[i];
      if (a===c && b===d) continue;
      for (let k=bin(Math.min(a,c));k<=bin(Math.max(a,c));k++) {
        if (!byLongitude.has(k)) byLongitude.set(k,[]);
        byLongitude.get(k).push({a,b,c,d,district,id:Number(id)});
      }
    }
  }
}

function locate(x,y) {
  const winding = {}, edges = [];
  for (const {a,b,c,d,district,id} of byLongitude.get(bin(x)) || []) {
    const area = (c-a)*(y-b) - (d-b)*(x-a);
    if (Math.abs(area) <= 1e-12*Math.hypot(c-a,d-b) &&
        (x-a)*(x-c)<=0 && (y-b)*(y-d)<=0) edges.push({id,district});
    if ((a<=x && c>x && area>0) || (a>x && c<=x && area<0))
      winding[district] = (winding[district] || 0)+(a<=x ? 1 : -1);
  }
  if (edges.length) return edges.sort((l,r)=>l.id-r.id)[0].district;
  const hits = Object.keys(winding).filter(d => winding[d] !== 0);
  assert(hits.length<=1,'Overlapping polygons');
  return hits[0] || null;
}

// Independent short-distance check using the lengths of a degree at the candidate.
// Only inspect nearby edges. Use perpendicular height when the foot lies on the segment.
function clear(x,y,district) {
  const phi = Math.PI*y/180;
  const dx = 111412.84*Math.cos(phi)-93.5*Math.cos(3*phi)+0.118*Math.cos(5*phi);
  const dy = 111132.92-559.82*Math.cos(2*phi)+1.175*Math.cos(4*phi)-0.0023*Math.cos(6*phi);
  let min = Infinity;
  for (let j=bin(x)-1;j<=bin(x)+1;j++) {
    for (const edge of byLongitude.get(j) || []) {
      if (edge.district!==district) continue;
      const ax = dx*(edge.a-x), ay = dy*(edge.b-y), bx = dx*(edge.c-x), by = dy*(edge.d-y);
      const u = bx-ax, v = by-ay;
      if (ax*u+ay*v >= 0) min = Math.min(min,Math.hypot(ax,ay));
      else if (bx*u+by*v <= 0) min = Math.min(min,Math.hypot(bx,by));
      else min = Math.min(min,Math.abs(ax*by-ay*bx)/Math.hypot(u,v));
    }
  }
  return min>=50;
}

const clean = a => a.trim().toUpperCase().split(/\s+/).map(
  w => /^0[1-9](ST|ND|RD|TH)$/.test(w) ? w.slice(1) : w).join(' ');
const cross = streets => streets.map(clean).sort().join(' & ');
const candidates = new Map();
const valid = (x,y) => Math.abs(x)<=180 && Math.abs(y)<=90 && (x || y);
for (const kind of ['addresses','intersections']) {
  const rows = JSON.parse(gunzipSync(read('shared/build/reference/'+kind+'.json.gz')));
  for (const row of rows) {
    const [lat,lng,zip] = row.slice(-3);
    const key = kind==='addresses' ? clean(row[0] || '') : cross([row[0] || '',row[1] || '']);
    if (!valid(+lng,+lat)) continue;
    if (!candidates.has(key)) candidates.set(key,[]);
    candidates.get(key).push([+lng,+lat,zip]);
  }
}
function infer(text) {
  const [location,suffix] = clean(text || '').split(', SAN FRANCISCO, CA');
  const zip = suffix?.replace(/^,? */,'').split('-')[0];
  let key = location;
  if (location.startsWith('INTERSECTION OF ')) key = cross(location.slice(16).split(' AND '));
  else if (location.startsWith('INTERSECTION ')) key = cross(location.slice(13).split(', '));
  const list = candidates.get(key) || [];
  if (!list.length) return 'unmatched';
  const [x,y] = list[0];
  if (list.some(([a,b]) => a!==x || b!==y)) return 'ambiguous';
  if (zip && list.some(r=>r[2]) && !list.some(r=>r[2]===zip)) return 'zipConflict';
  const d = locate(x,y);
  if (!d) return 'matchOutside';
  return clear(x,y,d) ? [d,true] : 'nearBoundary';
}

function outcome(row, recover) {
  const scalar = [row.long ?? row.longitude,row.lat ?? row.latitude];
  for (const xy of [scalar,row.intersection_point?.coordinates,row.point_geom?.coordinates,
      row.point?.coordinates,[row.point?.longitude,row.point?.latitude]]) {
    if (!xy || xy.some(v => v == null || String(v).trim()==='') || !valid(+xy[0],+xy[1])) continue;
    const d = locate(+xy[0],+xy[1]);
    return d ? [d,false] : 'outside';
  }
  return recover ? infer(row.address) : 'missing';
}

function replay(dash,key,data) {
  const base = dash+'/build/cache/'+key;
  const spec = json(base+'_source.json');
  const bytes = read(base+'_raw.json');
  assert.equal(createHash('sha256').update(bytes).digest('hex'),spec.sha256);
  const ids = new Map();
  const metrics = Object.entries(data.metrics).filter(([,m])=>m.source===key);
  const counters = Object.fromEntries(metrics.map(([name,m])=>{
    assert.equal(m.snapshot,spec.sha256);
    return [name, new Map(m.history.map(r=>[r[0],structuredClone(r)]))];
  }));
  const theft = dash==='theft';
  for (const row of JSON.parse(bytes)) {
    // Check the report unit independently of the extract configuration. A case can
    // have several reports, each of which can contain several offense rows.
    const id = theft ? row.incident_id : row[spec.id], day = row[spec.date].slice(0,10);
    assert(id, key+' missing source identifier');
    const hour = Number(row[spec.date].slice(11,13));
    const bucket = theft ? 'all' : ['overnight','morning','afternoon','early','late','overnight'][
      [6,12,18,20,22,24].findIndex(h => hour<h)];
    const result = outcome(row,dash==='unhoused' && key.startsWith('encampment'));
    const stamp = day+' '+bucket;
    const tag = JSON.stringify(theft ? [stamp,result,row.incident_datetime,row.report_datetime,
      row.resolution,row.intersection] : [stamp,result]);
    if (ids.has(id)) {
      assert(spec.distinct && ids.get(id)===tag);
      continue;
    }
    ids.set(id,tag);
    for (const [metric] of metrics) {
      if (theft && ['vehicle','commercial','shoplifting'].includes(key) && metric!=='vehicle_detail') {
        if (day<'2021-01-01' || row.resolution !== (metric===key ? 'Open or Active':'Cite or Arrest Adult')) continue;
      }
      const r = counters[metric].get(stamp);
      assert(r,metric+' missing bucket '+stamp);
      if (Array.isArray(result)) {
        const i = data.districts.findIndex(d=>d.toUpperCase()===result[0]);
        assert(i>=0 && --r[i+1]>=0,metric+' '+stamp+' '+result[0]);
        if (result[1]) assert(--r[11][i]>=0,'Mismatch in inferred placements '+stamp);
      } else assert(--r[12][result]>=0,metric+' '+stamp+' '+result);
    }
  }
  for (const counts of Object.values(counters)) for (const r of counts.values())
    assert([...r.slice(1,11),...Object.values(r[11]),...Object.values(r[12])].every(n=>n===0));
  console.log(dash+'/'+key,ids.size,'units independently reconciled');
}
for (const dash of ['drug','theft','unhoused']) {
  const data = json(dash+'/data/locations.json');
  for (const source of new Set(Object.values(data.metrics).map(m=>m.source))) replay(dash,source,data);
}
