import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { geography, monthsEnding, pack, pull, services, sourceUrl } from '../response-times/js/data.js';
import { analyze, meters } from '../response-times/js/analysis.js';
import { categoryFor, directory, highMissingRates } from '../response-times/js/categories.js';
import { example, addressMatches } from '../response-times/js/places.js';

const data = name => readFileSync(new URL('../response-times/data/'+name,import.meta.url));
const read = name => JSON.parse(gunzipSync(data(name+'.json.gz')));
const index = JSON.parse(data('snapshot.json'));
const base = {service:'police',radius:250,priority:'A',category:'',kind:'',period:'',group:'category'};
const pin = {lat:37.75,lng:-122.4,neighborhood:'Near',district:'East'};
const lookup = lat => ({neighborhood:lat>37.75 ? 'Next' : 'Near',district:lat>37.76 ? 'West' : 'East'});
const call = (id,lat,seconds,p='A',kind='BURGLARY')=>({
  cad_number:String(id),p,kind,r:'2026-01-01T11:59:00.000',e:'2026-01-01T11:59:10.000',
  d:'2026-01-01T11:59:20.000',a:seconds===null?undefined:new Date(Date.parse('2026-01-01T11:59:00Z')+seconds*1000).toISOString().slice(0,-1),
  loc:lat ? {coordinates:[pin.lng,lat]} : undefined
});
const rows = [call(1,37.75,31),call(2,37.751,90),call(3,37.75,null),call(4,37.749,12,'B'),
  call(5,37.73,0),call(6,37.77,150,'A','NOISE NUISANCE'),call(7,null,60,'A','DEATH / CORONER')];
const month = pack('police','2026-01',rows,lookup);

test('radius can cross the reference boundary, unavailable times stay in totals',()=>{
  const stats = analyze([month],pin,base);
  assert.deepEqual(stats.areas[0],{count:3,timed:2,median:60.5,p90:90});
  assert.deepEqual(stats.areas.map(a=>a.count),[3,3,4,5]);
  assert.deepEqual(stats.areas.map(a=>a.timed),[2,1,2,3]);
  assert.equal(stats.priorities.B.median,12);
  assert.equal(stats.priorities.all.count,4);
  assert.equal(stats.priorities.C.median,null);
  assert.equal(stats.breakdown.length,2);
  assert.equal(meters(pin,pin),0);
  assert.ok(Math.abs(meters(pin,{...pin,lat:37.751})-111.195)<0.01);
  const smaller = analyze([month],pin,{...base,radius:50});
  assert.equal(smaller.areas[0].count,2);
  assert.deepEqual(smaller.areas.slice(1),stats.areas.slice(1));
});

test('category, type, time and priority combine for all four scopes and stage medians',()=>{
  const filters = {...base,priority:'all',category:categoryFor('police','BURGLARY'),period:'1'};
  const stats = analyze([month],pin,filters);
  assert.deepEqual(stats.areas.map(a=>a.count),[4,4,5,5]);
  const stages = analyze([month],pin,{...filters,group:'stages'});
  assert.deepEqual(stages.breakdown.map(s=>s.areas[0].median),[10,10,40.5]);
  assert.equal(stages.breakdown[0].areas[0].timed,2);
  for (const group of ['kind','days','month','hours','category']) {
    const res = analyze([month],pin,{...filters,group});
    assert.equal(res.breakdown.reduce((n,r)=>n+r.areas[3].count,0),5);
  }
  assert.equal(analyze([month],pin,{...filters,period:'2'}).areas[3].count,0);
  assert.equal(analyze([month],pin,{...base,kind:'NOISE NUISANCE'}).areas[3].count,1);
  assert.equal(categoryFor('medical','Alarm'),'Alarm');
  assert.equal(categoryFor('police','NEW UNKNOWN TYPE'),'Other');
});

test('unlocated calls are counted by label only and are never assigned to any area',()=>{
  const types = directory('police',[month]);
  const missing = types.find(t=>t.type==='DEATH / CORONER');
  assert.equal(missing.missing,1);
  assert.equal(missing.mapped,0);
  assert.equal(month.sourceCount,7);
  assert.equal(JSON.stringify(month).includes('cad_number'),false);
  assert.throws(()=>pack('police','2026-01',[rows[0],rows[0]],lookup),/IDs/);
});

test('missing rates use all dispatches, pool months and exclude exactly 20 percent',()=>{
  const a = pack('police','2026-01',[
    call(1,null,60), call(2,37.75,60), call(3,37.75,60,'X'), call(4,37.8,60),
    call(5,null,60,'B','ALARM'), call(6,37.75,60,'A','ALARM'), call(7,null,60,'A','DEATH / CORONER')
  ],lat=>lat===37.8 ? {} : lookup(lat));
  const b = pack('police','2026-02',[{...call(8,37.75,60),r:'2026-02-01T12:00:00.000'}],lookup);
  const types = directory('police',[a,b]);
  const burglary = types.find(t=>t.type==='BURGLARY');
  assert.deepEqual([burglary.missing,burglary.total,burglary.mapped],[1,5,2]);
  assert.deepEqual(highMissingRates(types).map(t=>t.type),['DEATH / CORONER','ALARM']);
  assert.equal(highMissingRates([{total:99999,missing:20000}]).length,1);
});

test('monthly queries use incident counts and earliest positive EMS arrival, fail on incomplete reads',async()=>{
  const query = service=>new URL(sourceUrl(service,'2025-12')).searchParams.get('$query');
  assert.match(query('medical'),/min\(case\(on_scene_dttm>received_dttm/);
  assert.match(query('medical'),/GROUP BY call_number,case_location/);
  assert.match(query('fire'),/call_type!='Medical Incident'/);
  assert.match(query('police'),/received_datetime < '2026-01-01'.*onview_flag='N'.*dup_cad_number IS NULL/);
  await assert.rejects(pull('police','2026-01',lookup,async url=>url.includes('count') ? [{n:8}] : rows),/Incomplete/);
});

test('snapshot covers full months, SF addresses, Alice Griffith and all source calls',()=>{
  assert.deepEqual(index.months,monthsEnding(index.months.at(-1),12));
  const locate = geography(JSON.parse(readFileSync(new URL('../shared/data/police_districts.geojson',import.meta.url))),read('neighborhoods'));
  const area = locate(example.lat,example.lng);
  assert.deepEqual(area,{neighborhood:'Bayview Hunters Point',district:'Bayview'});
  const [address] = addressMatches('2600 Arelious Walker Drive, San Francisco, CA',read('addresses'));
  assert.deepEqual(locate(address.lat,address.lng),area);
  assert.equal(locate(0,0).district,null);
  for (const service of Object.keys(services)) {
    for (const name of index.months) {
      const m = read(service+'-'+name);
      assert.equal(m.month,name);
      assert.equal(m.service,service);
      const mapped = m.places.reduce((n,p)=>n+p.calls.length,0);
      assert.equal(mapped+m.excluded.priority+m.excluded.outside+m.excluded.unlocated,m.sourceCount);
      assert.equal(m.missing.reduce((n,[,count])=>n+count,0),m.excluded.unlocated);
      assert.equal(m.totals.reduce((n,[,count])=>n+count,0),m.sourceCount);
      for (const t of directory(service,[m])) assert.ok(t.total>=t.missing+t.mapped);
      assert.ok(mapped>0);
      assert.ok(m.places.every(p=>p.district));
    }
  }
});
