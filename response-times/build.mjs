// Run from the repo root with Node 24. Only this script needs network access
// to rebuild a snapshot. Each month can also be refreshed in the browser.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { checked, geo } from '../shared/build/recovery.mjs';
import { services, geography, lastMonth, monthsEnding, pull } from './js/data.js';
import { sfDate } from '../shared/sf-calendar.js';

const data = new URL('./data/',import.meta.url);
mkdirSync(data,{recursive:true});
async function get(url) {
  const {stdout} = await promisify(execFile)('curl',['-fsSL','--compressed','--retry','2','--max-time','90',url],
    {maxBuffer:64*1024*1024});
  return JSON.parse(stdout);
}
const file = name => new URL(name+'.json.gz',data);
const save = (name,value) => writeFileSync(file(name),gzipSync(JSON.stringify(value),{level:9}));
const resume = process.argv.includes('--resume');
const read = name => JSON.parse(gunzipSync(readFileSync(file(name))));

const addresses = JSON.parse(gunzipSync(checked('addresses.json.gz')));
const streets = {};
for (const [address,lat,lng] of addresses) {
  const i = address.indexOf(' ');
  if (i<1 || !Number(lat) || !Number(lng)) continue;
  const street = address.slice(i+1).replace(/^0([1-9](ST|ND|RD|TH) )/,'$1');
  (streets[street] ??= []).push([address.slice(0,i), Math.round(lat*1e6),Math.round(lng*1e6)]);
}
save('addresses',streets);
const neighborhoods = resume && existsSync(file('neighborhoods')) ? read('neighborhoods')
  : await get('https://data.sf.gov/resource/j2bu-swwd.geojson?$order=nhood');
if (new Set(neighborhoods.features.map(f=>f.properties.nhood)).size!==41) throw Error('Unexpected neighborhood map');
save('neighborhoods',neighborhoods);
const locate = geography(geo,neighborhoods);
const months = monthsEnding(lastMonth(),12);
const jobs = Object.keys(services).flatMap(service=>months.map(month=>({service,month})));
const failures = [];
async function work() {
  while (jobs.length) {
    const {service,month} = jobs.shift();
    const key = service+'-'+month;
    if (resume && existsSync(file(key))) {
      const previous = read(key);
      if (previous.month===month && previous.missing && previous.totals) continue;
    }
    try {
      const result = await pull(service,month,locate,get);
      save(key,{...result,retrieved:sfDate()});
      console.log(key,result.sourceCount,result.excluded);
    } catch (err) {
      console.error(key,err.message.slice(0,280));
      failures.push(key);
    }
  }
}
await Promise.all([work(),work(),work()]);
if (failures.length) throw Error('Failed to build '+failures.join(', '));
writeFileSync(new URL('snapshot.json',data),JSON.stringify({months,generated:sfDate()})+'\n');
