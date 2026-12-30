import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateLighthouse } from './a11y/lighthouse-results.mjs';
import { fixture } from './a11y/pages.mjs';

test('scanners only get synthetic Worker data and cannot forward writes', () => {
  const list = 'https://interventions-api.safestreetssf.workers.dev/interventions';
  const request = (url, method = 'GET') => fixture({ url: () => url, method: () => method }, 'home');
  assert.equal(request(list).items[0].id, 'sample');
  assert.equal(request(list + '/sample'), false);
  assert.equal(request('https://photos.sfinterventionassets.org/'), false);
  assert.equal(request('https://unpkg.com/leaflet.js'), true);
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    assert.equal(request(list, method), false);
    assert.equal(request('https://unpkg.com/', method), false);
  }
});

test('Lighthouse compares unscored rules and failing elements even at a score of 100', () => {
  const audits = {
    label: { score: 0, details: { items: [{}, {}] } },
    name: { score: 0 },
    lang: { score: 1 },
    focus: { scoreDisplayMode: 'manual', score: null },
    video: { scoreDisplayMode: 'notApplicable', score: null },
  };
  const refs = Object.keys(audits).map(id => ({ id, weight: 0 }));
  const lhr = { audits, categories: { accessibility: { score: 1 } } };
  assert.deepEqual(evaluateLighthouse(lhr, refs, { label: 1 }), {
    counts: { label: 2, name: 1 },
    regressions: ['label (1 → 2)', 'name (0 → 1)'],
    passed: 1, manual: 1, notApplicable: 1,
  });
  assert.deepEqual(evaluateLighthouse(lhr, refs, { label: 2, name: 1 }).regressions, []);
});

test('incomplete reports cannot pass as clean', () => {
  const refs = [{ id: 'label' }];
  assert.throws(() => evaluateLighthouse({ audits: {} }, refs), /label/);
  assert.throws(() => evaluateLighthouse({ audits: { label: { scoreDisplayMode: 'error' } } }, refs), /label/);
  assert.throws(() => evaluateLighthouse({ runtimeError: { message: 'Navigation failed' } }, refs), /Navigation failed/);
});
