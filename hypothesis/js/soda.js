// ──────────────────────────────────────────────────────────────────────
// Data layer — talks to the SF OpenData (Socrata SoDA) API directly from
// the browser. No backend, no key. Generic over any data point defined in
// datapoints.js. A data point is either single-source (dataset/geoCol/…
// directly on the object) or multi-source (a `sources` array). Each source
// is fetched, deduped within itself by record id, then concatenated.
// ──────────────────────────────────────────────────────────────────────

const SODA_BASE = 'https://data.sf.gov/resource';

import { sfDate } from '../../shared/sf-calendar.js';
export const PAGE_SIZE = 5000;

const DATASET_LABEL = { '2zdj-bwza': 'Dispatch', 'vw6y-z8j6': '311', 'wg3w-h783': 'SFPD incidents', 'nuek-vuh3': 'Fire/EMS' };
export const datasetLabel = id => DATASET_LABEL[id] || 'data.sf.gov';

/** Build the live Socrata query URL for one source at a pin + radius. */
export function buildQueryUrl(src, { lat, lng, radiusM = 250, startISO = '2023-01-01T00:00:00', endISO = sfDate() }, offset = 0) {
  const where = [
    `within_circle(${src.geoCol}, ${lat}, ${lng}, ${radiusM})`,
    `${src.dateCol} >= '${startISO}'`,
    `${src.dateCol} < '${endISO}T00:00:00'`,
    src.signalWhere,
  ].join(' AND ');

  const params = new URLSearchParams({
    '$select': src.select,
    '$where': where,
    '$order': `${src.dateCol} DESC, :id`,
    '$limit': String(PAGE_SIZE),
    '$offset': String(offset),
  });
  return `${SODA_BASE}/${src.dataset}.json?${params.toString()}`;
}

// Reuse the exact radius and source criteria from the completed request.
const identifiers = { '2zdj-bwza': 'cad_number', 'vw6y-z8j6': 'service_request_id',
  'wg3w-h783': 'incident_id', 'nuek-vuh3': 'call_number' };
export function countQuery(src, opts, start, end) {
  const url = new URL(buildQueryUrl(src, { ...opts, startISO: start + 'T00:00:00', endISO: end }));
  const id = identifiers[src.dataset];
  if (!id) throw new Error('No count identifier for ' + src.dataset);
  url.searchParams.set('$select', `count(distinct ${id}) AS records`);
  for (const key of ['$order', '$offset', '$limit']) url.searchParams.delete(key);
  return url.href;
}

async function fetchSource(src, opts) {
  // A full page always requires another request. Keep one ID set per source
  // across page boundaries, including when an incident has multiple offenses.
  const seen = new Set();
  const events = [], urls = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const url = buildQueryUrl(src, opts, offset);
    const res = await fetch(url, { signal: opts.signal });
    if (!res.ok) throw new Error(`${datasetLabel(src.dataset)} request failed (HTTP ${res.status})`);
    const rows = await res.json();
    if (!Array.isArray(rows)) throw new Error('Unexpected response from DataSF.');
    if (rows.length || !offset) urls.push(url);
    const before = seen.size;
    for (const r of rows) {
      const e = src.mapRow(r);
      if (!e.day || e.id == null || e.id === '') throw new Error('A report lacks a date or identifier.');
      if (seen.has(e.id)) continue;
      seen.add(e.id);
      events.push(e);
    }
    if (rows.length < PAGE_SIZE) break;
    if (seen.size === before) throw new Error('DataSF returned a repeated page.');
  }
  return { dataset: src.dataset, urls, events };
}

/**
 * Fetch + normalize events for a data point (single- or multi-source).
 * Returns { events, queries:[{dataset,urls}] } only once every page has loaded.
 * Note: dedup is within each source only — cross-source records (e.g. a
 * 311 case and a 911 call about the same situation) have no shared key and
 * are kept as the distinct reports they are.
 */
export async function fetchEvents(dp, opts) {
  const sources = dp.sources || [dp];
  const results = await Promise.all(sources.map(s => fetchSource(s, opts)));
  return {
    events: results.flatMap(r => r.events),
    queries: results.map(({dataset, urls}) => ({dataset, urls})),
  };
}
