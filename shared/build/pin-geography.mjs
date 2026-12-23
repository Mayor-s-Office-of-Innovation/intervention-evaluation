// Run manually when reviewing a new reference snapshot. Weekly refreshes use the committed files.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { DISTRICTS } from '../districts.js';

const ref = new URL('./reference/', import.meta.url);
const manifest = { effective: '2026-10-01', retrieved: new Date().toISOString(), files: {} };
function get(id, params, format = 'json') {
  const url = 'https://data.sf.gov/resource/' + id + '.' + format + '?' + new URLSearchParams(params);
  return JSON.parse(execFileSync('curl', ['-fsSL', '--retry', '3', '--compressed', url], {maxBuffer: 64000000}));
}
function save(name, id, data, n) {
  manifest.files[name] = { id, rows: n, sha256: createHash('sha256').update(data).digest('hex') };
  writeFileSync(new URL(name, ref), data);
  console.log(id, n, name);
}
const geo = get('d4vc-q76h', {}, 'geojson');
if (geo.features.length !== 10 || !DISTRICTS.every(d => geo.features.some(f =>
  f.properties.district === d.toUpperCase() && f.properties.data_as_of?.startsWith(manifest.effective))))
  throw Error('Review district names and effective date before upgrading');
for (const [id, name, columns] of [
  ['3mea-di5p', 'addresses.json.gz', ['address','latitude','longitude','zip_code']],
  ['jfxm-zeee', 'intersections.json.gz', ['street_name_1','street_name_2','latitude','longitude','zip_code']],
]) {
  const rows = get(id, {$select:columns.join(','), $limit:300000, $order:':id'});
  if (rows.length !== Number(get(id, {$select:'count(*) AS n'})[0].n)) throw Error('Incomplete ' + name);
  const encoded = rows.map(r => columns.map(c => r[c]));
  save(name, id, gzipSync(JSON.stringify(encoded), {level:9}), rows.length);
}
save('../../data/police_districts.geojson','d4vc-q76h',JSON.stringify(geo),geo.features.length);
writeFileSync(new URL('manifest.json',ref), JSON.stringify(manifest,null,2) + '\n');
