// Independent SF311 map. The regular refresh only needs case records.
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { geo, placement } from '../../shared/build/recovery.mjs';
import { X, Y, cell, names } from '../js/public-drug-grid.js';

const data = new URL('../data/', import.meta.url);
const save = (file, value) => writeFileSync(new URL(file, data), JSON.stringify(value) + '\n');
function query(id, sql) {
  const url = 'https://data.sf.gov/resource/' + id + '.json?' + new URLSearchParams({ $query: sql });
  const result = JSON.parse(
    execFileSync(
      'curl',
      [
        '--fail',
        '--silent',
        '--show-error',
        '--location',
        '--compressed',
        '--retry',
        '3',
        '--max-time',
        '90',
        url,
      ],
      { maxBuffer: 64e6 },
    ),
  );
  if (!Array.isArray(result)) throw Error('Unexpected response from ' + id);
  return result;
}
const tidy = (s) =>
  s
    .toLowerCase()
    .replace(/\b0(\d)(th|nd|st|rd)\b/g, '$1$2')
    .replace(/\b[a-z]/g, (l) => l.toUpperCase())
    .replace('Mcallister', 'McAllister')
    .replace('Mccoppin', 'McCoppin')
    .replace('Jfk ', 'JFK ');

// Reference layers change infrequently. Simplify the display copy only.
function buildBasemap() {
  const streets = query(
    '3psu-pn9h',
    'SELECT line, streetname, classcode, layer WHERE active=true AND line IS NOT NULL LIMIT 45000',
  );
  const parks = query('gtr9-ntp6', 'SELECT shape, property_name WHERE shape IS NOT NULL LIMIT 500');
  if (!streets.length || !parks.length || streets.length === 45000 || parks.length === 500)
    throw Error('Missing or truncated map reference data');
  const project = ([x, y]) => [Math.round((x + 122.4) * 1e5 * X), Math.round((37.78 - y) * 1e5 * Y)];
  function thin(line, tol) {
    const a = line[0],
      b = line.at(-1),
      dx = b[0] - a[0],
      dy = b[1] - a[1],
      den = dx * dx + dy * dy || 1;
    let at = -1,
      max = tol ** 2;
    for (let i = 1; i < line.length - 1; i++) {
      const x = line[i][0] - a[0],
        y = line[i][1] - a[1],
        k = Math.max(0, Math.min(1, (x * dx + y * dy) / den)),
        d = (x - dx * k) ** 2 + (y - dy * k) ** 2;
      if (d > max) {
        at = i;
        max = d;
      }
    }
    return at < 0
      ? [a, b]
      : thin(line.slice(0, at + 1), tol)
          .slice(0, -1)
          .concat(thin(line.slice(at), tol));
  }
  const poly = (geometry, tol) =>
    (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates)
      .map((p) => p.map((r) => thin(r.map(project), tol)).filter((r) => r.length >= 4))
      .filter((p) => p.length);
  const land = names.map((n) =>
    poly(geo.features.find((f) => f.properties.district === n.toUpperCase()).geometry, 1.8),
  );
  // Some parks, including Golden Gate Park, span multiple named sections.
  // Reference the drawn polygons so search can fit the whole park at any angle.
  const green = [], parkIndex = new Map();
  for (const park of parks) {
    const name = park.property_name?.replace(/ - Section \d+$/i, '').trim();
    for (const polygon of poly(park.shape, 3.2)) {
      if (!polygon[0].some(([x, y]) => x > -10100 && x < 4000 && y > -6000 && y < 8060)) continue;
      if (name) {
        if (!parkIndex.has(name)) parkIndex.set(name, []);
        parkIndex.get(name).push(green.length);
      }
      green.push(polygon);
    }
  }
  const roads = [[], [], []],
    streetText = [];
  for (const r of streets) {
    if (/PAPER|PSEUDO|PARKING/.test(r.layer) || r.line.type !== 'LineString') continue;
    const c = +r.classcode;
    const lines = thin(r.line.coordinates.map(project), 1.9);
    const [x1, y1] = lines[0],
      [x2, y2] = lines.at(-1);
    if (x1 < -10500 || x1 > 3900 || y1 < -6000 || y1 > 8100) continue;
    const kind = c >= 1 && c <= 3 ? 2 : c === 4 ? 1 : 0;
    roads[kind].push(lines.flat());
    if (c === 1 || !r.streetname || /HWY|UNNAMED|RAMP|ALLE[Y]|FREEWAY|SERVICE ROAD|\bI-\d/.test(r.streetname))
      continue;
    const length = Math.round(Math.hypot(x2 - x1, y2 - y1));
    if (length < 66 || (!kind && length < 110)) continue;
    const theta = Math.round((Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI);
    streetText.push([
      Math.round((x1 + x2) / 2),
      Math.round((y1 + y2) / 2),
      theta > 90 ? theta - 180 : theta < -90 ? theta + 180 : theta,
      tidy(r.streetname),
      length,
      kind,
    ]);
  }
  streetText.sort((a, b) => b[5] - a[5] || b[4] - a[4]);

  save('public-drug-basemap.json', { land, green, roads, streetText, parks: Object.fromEntries(parkIndex) });
}

function nearbyStreets(reports) {
  const index = JSON.parse(readFileSync(new URL('../../shared/data/sf-intersections.json', import.meta.url)));
  if (index.coordScale !== 1e5) throw Error('Unexpected intersection coordinates');
  const near = {};
  for (const [lng, lat] of reports) {
    const [x, y, k] = cell(lng * X, -lat * Y);
    if (k in near) continue;
    let min = Infinity,
      win = null;
    for (const [ny, nx, aa, bb] of index.pts) {
      const d = Math.hypot((nx + 12240000) * X - x, -(ny - 3778000) * Y - y);
      if (d >= min) continue;
      const a = index.streets[aa],
        b = index.streets[bb];
      if (!a || !b || a === b || /UNNAMED|END \(|ON RAMP|OFF RAMP|FREEWAY|HWY/.test(a + b)) continue;
      min = d;
      win = tidy(a) + ' & ' + tidy(b);
    }
    near[k] = min <= 245 ? win : '';
  }

  return near;
}

function buildReports() {
  const end = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Los_Angeles' }).format(new Date());
  const where = "service_details = 'public_drug_activity' AND requested_datetime < '" + end + "'";
  const [check] = query(
    'vw6y-z8j6',
    'SELECT min(requested_datetime) AS first, count(distinct service_request_id) AS cases WHERE ' + where,
  );
  if (!check?.first || !Number(check.cases)) throw Error('Missing SF311 activity data');
  const first = check.first.slice(0, 10);
  const ids = new Set(),
    reports = [],
    excluded = [];
  const limit = 10000;
  for (let offset = 0; ; offset += limit) {
    const rows = query(
      'vw6y-z8j6',
      'SELECT service_request_id, requested_datetime, lat, long, point, point_geom WHERE ' +
        where +
        ' ORDER BY requested_datetime, service_request_id LIMIT ' +
        limit +
        ' OFFSET ' +
        offset,
    );
    for (const row of rows) {
      const id = row.service_request_id;
      if (!id || ids.has(id)) throw Error('Missing or repeated SF311 request ID');
      ids.add(id);
      const date = row.requested_datetime.slice(0, 10);
      const t = (Date.parse(date) - Date.parse(first)) / 86400000;
      if (!Number.isInteger(t) || t < 0 || date >= end) throw Error('Unexpected request date');
      const p = placement(row);
      if (!p.district) {
        if (!['outside', 'missing', 'conflict'].includes(p.reason))
          throw Error('Unresolved geography: ' + p.reason);
        excluded.push([t, p.reason]);
        continue;
      }
      const district = names.findIndex((n) => n.toUpperCase() === p.district);
      if (district < 0) throw Error('Unknown district');
      reports.push([Math.round((p.lng + 122.4) * 1e5), Math.round((p.lat - 37.78) * 1e5), t, district]);
    }
    if (rows.length < limit) break;
  }
  if (ids.size !== Number(check.cases) || !reports.length)
    throw Error('SF311 count mismatch or no mapped cases');
  save('public-drug-activity.json', { first, end, reports, excluded, near: nearbyStreets(reports) });
  console.log({ first, end, total: ids.size, mapped: reports.length, excluded: excluded.length });
}

if (process.argv.includes('--basemap')) buildBasemap();
else buildReports();
