import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { districtLocator } from '../shared/geography.js';
import { geo, referenceIndex, placement, sourcePoint, recover, distanceToBoundary, farEnough }
  from '../shared/build/recovery.mjs';
import { period, reconcile, inputUrl } from '../shared/locations.js';

const load = path => JSON.parse(readFileSync(new URL(path,import.meta.url)));
const locate = districtLocator(geo);
const previous = districtLocator(load('../shared/build/reference/previous.geojson'));
test('Market, Van Ness, Mission and Taraval controls on both maps', () => {
  const reversed = districtLocator({features:[...geo.features].reverse()});
  for (const [x,y,old,now] of [
    [-122.41925,37.7751,'SOUTHERN','NORTHERN'], [-122.407,37.784,'TENDERLOIN','SOUTHERN'],
    [-122.42,37.79,'NORTHERN','CENTRAL'], [-122.419,37.76,'MISSION','MISSION'],
    [-122.47,37.76,'TARAVAL','TARAVAL'],
  ]) {
    assert.equal(previous(x,y).district,old);
    assert.equal(locate(x,y).district,now);
    assert.deepEqual(reversed(x,y),locate(x,y));
  }
});

test('tie by ID, interior hole, overlap and outside', () => {
  const square = (a,b) => [[a,a],[a,b],[b,b],[b,a],[a,a]];
  const feature = (id,...rings) => ({properties:{id,district:String(id)},geometry:{type:'Polygon',coordinates:rings}});
  const a = feature(9,square(0,3),square(1,2)), b = feature(2,square(3,4));
  const f = districtLocator({features:[a,b]});
  assert.deepEqual(f(3,3),{edge:true,district:'2'});
  assert.equal(f(1.5,1.5).reason,'outside');
  assert.equal(f(5,5).reason,'outside');
  assert.equal(districtLocator({features:[a,feature(1,square(0,2))]})(.1,.1).reason,'overlap');
});

const x=-122.43, y=37.78;
const index = referenceIndex([['123 MAIN ST',y,x,'94109'],['4 MAIN ST',y,x],['4 MAIN ST',y+0.01,x]],
  [['MAIN ST','1ST AVE',y,x],['1ST AVE','MAIN ST',y,x]]);
test('source point wins over native Out of SF, recovery and boundary clearance', () => {
  assert.equal(placement({police_district:'Out of SF',latitude:y,longitude:x}).district,'NORTHERN');
  assert.equal(placement({address:'123 Main St',lat:34,long:-118},index).reason,'outside');
  assert.equal(placement({address:'123 Main St',lat:0,long:0},index).method,'address');
  assert.equal(placement({police_district:'Northern',lat:null,long:null}).reason,'missing');
  assert.equal(placement({address:'123 Main St'}).reason,'missing');
  assert.equal(sourcePoint({lat:0,long:0,point_geom:{coordinates:[x,y]}}).method,'alternate');
  assert.equal(sourcePoint({lat:y,long:x,point:{coordinates:[1,2]}}).reason,'conflict');
  const [lng,lat] = geo.features[0].geometry.coordinates[0][0][0];
  assert.equal(sourcePoint({latitude:lat,longitude:lng}).edge,true);
  assert.equal(recover('12 Near St',referenceIndex([['12 NEAR ST',lat,lng]],[])).reason,'nearBoundary');
});

test('only unique full street or reversible intersection with compatible ZIP and locality', () => {
  for (const s of ['INTERSECTION OF 01ST AVE AND MAIN ST','Intersection Main St, 1st Ave, San Francisco, CA'])
    assert.equal(recover(s,index).method,'intersection');
  assert.equal(recover('123 main  st, San Francisco, CA 94109',index).method,'address');
  assert.equal(recover('123 Main St, San Francisco, CA 94122',index).reason,'zipConflict');
  assert.equal(recover('4 Main St',index).reason,'ambiguous');
  for (const a of ['123 Main St, Oakland, CA','123 Main','123 Main Ave','Main St','Main St & 1st'])
    assert.equal(recover(a,index).reason,'unmatched');
});

test('distance projects onto a segment and the 50 m cutoff is inclusive', () => {
  const metresPerDegree = 6378137 * Math.PI / 180;
  for (const m of [49.999,50,50.001]) {
    const d = m / metresPerDegree;
    const measured = distanceToBoundary(0,0,[[[d,-1],[d,1]]]);
    assert(Math.abs(measured-m) < 1e-8);
    assert.equal(farEnough(m),m>=50);
  }
});

test('dispatch sources count only included records in the selected district and hours', () => {
  const metric = (part, a, b, via) => ({
    history: [[`2026-11-01 ${part}`, a,b,0,0,0,0,0,0,0,0, {}, {missing:1}, via]],
  });
  const data = { districts: ['Northern', 'Central'], metrics: {
    cfs_homeless: metric('early', 3, 4, {0:1, 1:3}),
    cfs_sitlie: metric('late', 2, 1, {0:2}),
    cfs_drug: metric('late', 1, 2, {}),
  }};
  const read = (district, filter, key='cfs_presence') => {
    const {count, hsoc} = reconcile(data, key, district, period('2026-11'), filter);
    return [count, hsoc];
  };
  assert.deepEqual(read('Citywide', 'both'), [10,6]);
  assert.deepEqual(read('Northern', 'day'), [3,1]);
  assert.deepEqual(read('Northern', 'night'), [2,2]);
  assert.deepEqual(read('Central', 'night'), [1,0]);
  assert.deepEqual(read('Citywide', 'both', 'cfs_drug'), [3,0]);
  data.metrics.cfs_drug.history[0].pop();
  assert.deepEqual(read('Citywide', 'both', 'cfs_drug'), [3,null]);
});

test('coverage reconciliation preserves early and late evening and the source population', () => {
  const data = load('../unhoused/data/locations.json'), span = period('2023-01');
  const count = filter => reconcile(data,'encampment','Tenderloin',span,filter);
  const total = count();
  for (const key of ['count','inferred','eligible','missing','outside','recovered','included']) {
    assert.equal(count('day')[key]+count('night')[key],total[key]);
    assert.equal(count(new Set(['morning','afternoon','evening','night']))[key],total[key]);
  }
  const sql = new URL(inputUrl(total.inputs[0],span,'night')).searchParams.get('$query');
  assert.match(sql,/count\(distinct service_request_id\).*2023-01-01.*2023-02-01.*date_extract_hh/);
  assert.doesNotMatch(sql,/police_district|computed_region/);
});
