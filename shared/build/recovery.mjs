import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { polygons, districtLocator } from '../geography.js';
import { DISTRICTS } from '../districts.js';

const ref = new URL('./reference/', import.meta.url);
export const manifest = JSON.parse(readFileSync(new URL('manifest.json', ref)));
export const sha = data => createHash('sha256').update(data).digest('hex');
export function checked(name) {
  const bytes = readFileSync(new URL(name,ref));
  if (manifest.files[name].sha256 !== sha(bytes)) throw Error('Reference checksum mismatch: ' + name);
  return bytes;
}
export const geo = JSON.parse(checked('../../data/police_districts.geojson'));
if (geo.features.length !== 10 || !DISTRICTS.every(name =>
  geo.features.some(f => f.properties.district === name.toUpperCase())))
  throw Error('Unexpected district names');
const locate = districtLocator(geo);
const rings = new Map(geo.features.map(f => [f.properties.district, polygons(f).flat()]));

export function valid(x,y) {
  return Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) <= 180 && Math.abs(y) <= 90 && (x !== 0 || y !== 0);
}

// Local east/north scales on WGS84 at the candidate. Project onto each segment,
// including polygon holes. Test the unrounded distance, never display precision.
export function distanceToBoundary(x,y,edges) {
  const rad = Math.PI/180, cos = Math.cos(y*rad), e2 = 0.00669437999014;
  const w = Math.sqrt(1-e2*Math.sin(y*rad)**2);
  const east = rad*6378137*cos/w, north = rad*6378137*(1-e2)/w**3;
  let min = Infinity;
  for (const ring of edges) {
    for (let i=1; i<ring.length; i++) {
      const [a,b] = ring[i-1], [c,d] = ring[i];
      const u = (a-x)*east, v = (b-y)*north, dx = (c-a)*east, dy = (d-b)*north;
      const t = Math.max(0, Math.min(1,-(u*dx+v*dy)/(dx*dx+dy*dy || 1)));
      min = Math.min(min, (u+t*dx)**2 + (v+t*dy)**2);
    }
  }
  return Math.sqrt(min);
}

const norm = s => s.trim().toUpperCase().replace(/\s+/g,' ').replace(/\b0([1-9](?:ST|ND|RD|TH))\b/g,'$1');
const pair = (a,b) => [norm(a),norm(b)].sort().join('|');

export function addressKey(address) {
  const text = norm(address || '');
  const m = text.match(/^(.+?), SAN FRANCISCO, CA(?:,? (\d{5})(?:-\d{4})?)?$/);
  const body = m ? m[1] : text;
  const cross = body.match(/^INTERSECTION OF (.+) AND (.+)$/) || body.match(/^INTERSECTION ([^,]+), ([^,]+)$/);
  if (cross && !cross[2].includes(',')) return {key:pair(cross[1],cross[2]), zip:m?.[2], method:'intersection'};
  if (/^\d+\S* [^,]+$/.test(body)) return {key:body,zip:m?.[2],method:'address'};
  return null;
}

export function referenceIndex(addresses, intersections) {
  const index = new Map();
  function add(key,lat,lng,zip) {
    const x = parseFloat(lng), y = parseFloat(lat);
    if (!valid(x,y)) return;
    const found = index.get(key);
    if (!found) index.set(key,{x,y,zips:zip ? [zip] : []});
    else if (found.x !== x || found.y !== y) found.ambiguous = true;
    else if (zip && !found.zips.includes(zip)) found.zips.push(zip);
  }
  for (const [a,y,x,z] of addresses) if (a) add(norm(a),y,x,z);
  for (const [a,b,y,x,z] of intersections) if (a && b) add(pair(a,b),y,x,z);
  return index;
}

export function buildLookup() {
  const load = name => JSON.parse(gunzipSync(checked(name+'.json.gz')));
  return referenceIndex(load('addresses'),load('intersections'));
}

export const farEnough = meters => meters >= 50;

export function recover(address,index) {
  const parsed = addressKey(address);
  const candidate = parsed && index.get(parsed.key);
  if (!candidate) return {reason:'unmatched'};
  const {x,y,zips,ambiguous} = candidate;
  if (ambiguous) return {reason:'ambiguous'};
  if (parsed.zip && zips.length && !zips.includes(parsed.zip)) return {reason:'zipConflict'};
  const {district,reason} = locate(x,y);
  if (!district) return {reason:'matchOutside'};
  const distance = candidate.distance ??= distanceToBoundary(x,y,rings.get(district));
  if (!farEnough(distance)) return {reason:'nearBoundary',distance};
  return {district,method:parsed.method,distance,lat:y,lng:x};
}

function number(value) {
  return value == null || String(value).trim() === '' ? NaN : Number(value);
}

export function sourcePoint(row) {
  const xy = [row.long ?? row.longitude, row.lat ?? row.latitude];
  const p = row.point;
  const options = [xy, row.intersection_point?.coordinates, row.point_geom?.coordinates,
    p?.coordinates ?? [p?.longitude,p?.latitude]];
  let result;
  for (const [i,point] of options.entries()) {
    if (!point) continue;
    const [x,y] = point.map(number);
    if (!valid(x,y)) continue;
    if (!result) {
      result = {lng:x,lat:y,method:i<2 ? 'source':'alternate',...locate(x,y)};
    } else if (Math.max(Math.abs(result.lng-x), Math.abs(result.lat-y)) > 0.00001 ||
               result.district !== locate(x,y).district) {
      return {reason:'conflict'};
    }
  }
  return result;
}

export function placement(row, index) {
  return sourcePoint(row) ?? (index ? recover(row.address,index) : {reason:'missing'});
}
