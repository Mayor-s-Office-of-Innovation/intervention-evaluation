import assert from 'node:assert/strict';
import test from 'node:test';
import { compareSnapshots, VERSION } from '../theft/build/revisions.mjs';
import { shiftMonth } from '../shared/locations.js';
import { reportRevisions, yearChanges } from '../shared/report-changes.js';

const months = Array.from({ length: 37 }, (_, i) => shiftMonth('2023-12', i));
const keys = ['shoplifting', 'commercial', 'vehicle', 'fraud', 'dog_bites', 'street_robbery'];
function snapshot() {
  const data = { generated: '2026-12-22', months, signals: {}, latest_complete_month: '2026-11',
    latest_settled_month: '2026-11', latest_settled_week: '2026-11-23' };
  const locations = {
    districts: ['Northern', 'Central', 'Mission', 'Tenderloin', 'Southern', 'Bayview', 'Park', 'Richmond', 'Ingleside', 'Taraval'],
    reference: { files: { '../../data/police_districts.geojson': { sha256: 'map' } } },
    metrics: Object.fromEntries(keys.map(key => [key, { history: [] }])),
  };
  return { data, locations };
}

function add(s, key, day, n, excluded = {}) {
  s.locations.metrics[key].history.push([day + ' all', n, ...Array(9).fill(0), {}, excluded]);
}

function previous() {
  const s = snapshot();
  s.data.generated = '2026-12-15';
  s.data.revisions = compareSnapshots(null, s);
  return s;
}

test('a new rule, map or query starts a baseline and a repeat build keeps the previous notices', () => {
  const old = previous();
  assert.equal(old.data.revisions.status, 'baseline');
  for (const change of [
    s => { s.data.revisions.version = 'old'; },
    s => { s.locations.reference.effective = '2024-01-01'; },
    s => { s.locations.metrics.fraud.where = 'another definition'; },
  ]) {
    const different = structuredClone(old);
    change(different);
    assert.equal(compareSnapshots(different, snapshot()).status, 'method changed');
  }
  const now = snapshot();
  add(now, 'shoplifting', '2026-05-20', 12);
  const review = compareSnapshots(old, now);
  const saved = structuredClone(now);
  saved.data.revisions = review;
  assert.ok(review.flags.length);
  assert.deepEqual(compareSnapshots(saved, now), review);
  saved.data.signals.vehicle = { desc: 'Earlier wording' };
  now.data.signals.vehicle = { desc: 'Revised wording' };
  assert.deepEqual(compareSnapshots(saved, now), review);
  add(now, 'shoplifting', '2026-05-21', 7);
  assert.ok(compareSnapshots(saved, now).flags.some(f => f.before === 12 && f.after === 19));
});

test('the reconstructed June shoplifting change reverses the citywide comparison', () => {
  const old = previous(), now = snapshot();
  for (const s of [old, now]) add(s, 'shoplifting', '2025-06-01', 157);
  add(old, 'shoplifting', '2026-06-01', 128);
  add(now, 'shoplifting', '2026-06-01', 232);
  const review = compareSnapshots(old, now);
  assert.equal(review.changedCounts, 2); // Northern in this fixture, plus citywide
  const flags = reportRevisions({ revisions: review }, 'shoplifting', 'Citywide', true);
  assert.ok(flags.some(f => f.date === '2026-06' && f.before === 128 && f.after === 232));
  assert.ok(flags.some(f => f.date === '2026-06' && f.before === '128 vs 157' && f.after === '232 vs 157'));
  assert.deepEqual(reportRevisions({ revisions: review }, 'shoplifting', 'Central', true), []);
});

test('one report in the oldest rating month can change the rating even as dates advance', () => {
  const old = previous(), now = snapshot();
  old.data.latest_settled_month = '2026-10';
  for (const s of [old, now]) {
    add(s, 'commercial', '2024-11-01', 100);
    add(s, 'commercial', '2025-12-01', 105);
  }
  add(now, 'commercial', '2024-11-02', 1);
  const { flags } = compareSnapshots(old, now);
  assert.ok(flags.some(f => f.kind === '12-month rating' && f.date === '2026-10'
    && f.before === 'Worsening' && f.after === 'Little change'));
  assert.ok(!flags.some(f => f.kind === 'Monthly reports'));
  assert.deepEqual(reportRevisions({ ...now.data, revisions: { flags } }, 'commercial', 'Northern'), []);
});

test('monthly review thresholds work for large and small totals, including decreases', () => {
  const old = previous(), now = snapshot();
  for (const [month, before, after] of [['06',100,96], ['07',100,95], ['08',10,12], ['09',11,13], ['10',0,2]]) {
    add(old, 'commercial', '2026-' + month + '-01', before);
    add(now, 'commercial', '2026-' + month + '-01', after);
  }
  const revisions = compareSnapshots(old, now);
  const dates = flags => flags.filter(f => f.kind === 'Monthly reports').map(f => f.date);
  const data = { ...now.data, revisions };
  assert.deepEqual(dates(reportRevisions(data, 'commercial', 'Northern', true)), ['2026-07', '2026-08', '2026-10']);
  assert.deepEqual(dates(reportRevisions(data, 'commercial', 'Northern')), ['2026-10']);
});

test('moving dates, partial months and coverage changes do not create false revisions', () => {
  const old = previous(), now = snapshot();
  old.data.generated = '2026-11-24';
  old.data.latest_complete_month = old.data.latest_settled_month = '2026-10';
  old.data.latest_settled_week = '2026-10-19';
  add(now, 'shoplifting', '2026-11-30', 99);
  add(now, 'shoplifting', '2026-05-20', 0, { missing: 2, outside: 1 });
  const review = compareSnapshots(old, now);
  assert.equal(review.through, '2026-10');
  assert.deepEqual(review.flags, []);
  assert.deepEqual(review.coverage, [{ key: 'shoplifting', month: '2026-05', missing: [0, 2], outside: [0, 1] }]);
  assert.equal(review.version, VERSION);
});

test('two-week fraud changes can reverse with the month unchanged, and remain counts only', () => {
  const old = previous(), now = snapshot();
  for (const s of [old, now]) add(s, 'fraud', '2025-09-25', 11);
  add(old, 'fraud', '2026-09-25', 10);
  add(old, 'fraud', '2026-09-01', 2);
  add(now, 'fraud', '2026-09-25', 12);
  const revisions = compareSnapshots(old, now);
  const flags = reportRevisions({ ...now.data, revisions }, 'fraud', 'Northern');
  assert.deepEqual(flags.map(f => f.kind), ['2 weeks vs last year']);
  const tags = yearChanges(now.data, now.locations, 'fraud', 'Northern');
  assert.equal(tags[0].text, '12 vs 11');
  assert.ok(tags.every(t => t.provisional && t.tone === 'nodata' && !t.text.includes('%')));
});
