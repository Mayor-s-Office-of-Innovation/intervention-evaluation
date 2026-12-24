import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { interventionDate, sfDate } from '../shared/sf-calendar.js';
import { DISTRICTS } from '../shared/districts.js';
import { analyzeWindow, bucketSeries } from '../hypothesis/js/analyze.js';
import { DATAPOINTS } from '../hypothesis/js/datapoints.js';
import { fetchEvents, PAGE_SIZE } from '../hypothesis/js/soda.js';

test('date-only fields retain their day and instants use San Francisco time', () => {
  assert.equal(interventionDate('2026-05-11'), 'May 11, 2026');
  assert.equal(interventionDate('2026-05-11T06:59:59Z'), 'May 10, 2026');
  assert.equal(sfDate(new Date('2026-05-11T07:00:00Z')), '2026-05-11');
  assert.equal(sfDate(new Date('2026-12-24T07:59:59Z')), '2026-12-23');
  assert.equal(sfDate(new Date('2026-12-24T08:00:00Z')), '2026-12-24');
});

test('partial weeks and months split on the actual intervention day', () => {
  const events = ['2026-05-09', '2026-05-12', '2026-05-13', '2026-05-14', '2026-05-17'].map(day => ({ day }));
  const from = '2026-05-12', to = '2026-05-16', date = '2026-05-13';
  const w = analyzeWindow(events, date, from, to);
  for (const granularity of ['week', 'month']) {
    const bars = bucketSeries(events, from, to, granularity, date);
    assert.deepEqual(bars.map(b => [b.start, b.end, b.n, b.partial]), [
      [from, from, w.pre, true], [date, to, w.post, true],
    ]);
  }
  const [leapMonth] = bucketSeries([], '2024-02-01', '2024-02-29', 'month', '2024-03-01');
  assert.equal(leapMonth.partial, false);
  assert.equal(leapMonth.end, '2024-02-29');
});

const drug = DATAPOINTS.find(d => d.key === 'drug');
const opts = { lat: 37.78227, lng: -122.42575, radiusM: 500, endISO: '2026-12-24' };
const row = id => ({ cad_number: String(id), received_datetime: '2026-05-11T08:14:00' });
const batch = Array.from({ length: PAGE_SIZE }, (_, i) => row(i));
const ok = rows => ({ ok: true, json: async () => rows });

test('fetch every source page with stable ordering, deduplicating within each source', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async url => {
    const { pathname, searchParams: q } = new URL(url);
    const offset = Number(q.get('$offset'));
    calls.push(offset);
    assert.equal(q.get('$order'), 'received_datetime DESC, :id');
    assert.match(q.get('$select'), /cad_number/);
    assert.match(q.get('$where'), /received_datetime < '2026-12-24T00:00:00'/);
    if (pathname.includes('other')) return ok([row(1)]);
    return ok(offset ? [row(1), row(PAGE_SIZE)] : batch);
  });
  const result = await fetchEvents({ sources: [drug, { ...drug, dataset: 'other' }] }, opts);
  assert.deepEqual(calls, [0, 0, PAGE_SIZE]);
  assert.equal(result.events.length, PAGE_SIZE + 2);
  assert.deepEqual(result.queries.map(q => q.urls.length), [2, 1]);
});

test('a full final page is verified with an empty page', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async url =>
    ok(Number(new URL(url).searchParams.get('$offset')) ? [] : batch));
  const result = await fetchEvents(drug, opts);
  assert.equal(mock.mock.callCount(), 2);
  assert.equal(result.events.length, PAGE_SIZE);
  assert.equal(result.queries[0].urls.length, 1);
});

test('failed, repeated or unidentifiable rows cannot produce a partial evaluation', async t => {
  let secondPage;
  t.mock.method(globalThis, 'fetch', async url =>
    Number(new URL(url).searchParams.get('$offset')) ? secondPage : ok(batch));
  secondPage = { ok: false, status: 503 };
  await assert.rejects(fetchEvents(drug, opts), /503/);
  secondPage = ok(batch);
  await assert.rejects(fetchEvents(drug, opts), /repeated page/);
  secondPage = ok([{ received_datetime: '2026-05-11' }]);
  await assert.rejects(fetchEvents(drug, opts), /identifier/);
});

test('the Worker accepts all ten mapped pins and preserves saved district values', async () => {
  // Mirror the Wrangler Text rule locally. The Worker only sees in-memory KV.
  const hook = registerHooks({ load(url, context, next) {
    if (!url.endsWith('.geojson')) return next(url, context);
    const geo = readFileSync(new URL(url), 'utf8');
    return { format: 'module', shortCircuit: true, source: 'export default ' + JSON.stringify(geo) };
  } });
  const { default: worker, districtFor } = await import('../interventions-api/src/index.js')
    .finally(() => hook.deregister());
  const pins = {
    Northern: [37.77460, -122.42589], Central: [37.78983, -122.41884],
    Mission: [37.75858, -122.41984], Tenderloin: [37.78207, -122.41222],
    Southern: [37.78230, -122.40593], Bayview: [37.72468, -122.37951],
    Park: [37.78390, -122.44299], Richmond: [37.77524, -122.45844],
    Ingleside: [37.73816, -122.41088], Taraval: [37.74089, -122.46583],
  };
  const store = new Map();
  const env = { INTERVENTIONS: {
    get: async (k, type) => type === 'json' ? JSON.parse(store.get(k) ?? null) : store.get(k) ?? null,
    put: async (k, v) => store.set(k, v),
  } };
  const base = 'https://local.invalid/interventions/';
  const save = (district, [lat, lng]) => worker.fetch(new Request(base + 'full', {
    method: 'POST', body: JSON.stringify({ district, lat, lng, intervention: 'Test', person_submitted: 'Test' }),
  }), env);
  for (const district of DISTRICTS) {
    assert.equal(districtFor(...pins[district]), district);
    const res = await save(district, pins[district]);
    assert.equal(res.status, 201);
    const { item } = await res.json();
    assert.equal(item.district, district);
    assert.equal(item.intervention_id, district.slice(0, 3).toUpperCase() + '001');
  }
  assert.equal((await save('Northern', pins.Mission)).status, 400);
  assert.equal((await save('Citywide', pins.Mission)).status, 400);
  assert.equal((await save('Southern', [0, 0])).status, 400);
  store.set('intervention:old', JSON.stringify({ district: 'Other', url: 'https://local.invalid/?lat=37.78230&lng=-122.40593' }));
  const previous = await worker.fetch(new Request(base + 'old'), env);
  assert.equal((await previous.json()).item.district, 'Other');
});
