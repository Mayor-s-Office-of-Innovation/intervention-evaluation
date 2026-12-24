// Compare fixed incident dates with the last committed refresh. The dated daily
// counts in locations.json are the archive, including measures without charts.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { period, reconcile, shiftDay } from '../../shared/locations.js';
import { DISTRICT_KR3, yearRanges } from '../../shared/report-changes.js';
import { compareToAverage, trailingYoY, annualRating } from '../js/rollup.js';

// Bump for changes to counting, assignment or comparison logic not encoded in the inputs.
export const VERSION = 'incident-id-v1';
const localKeys = new Set(Object.values(DISTRICT_KR3).map(m => m.signal));
const measures = ['shoplifting', 'commercial', 'vehicle', ...localKeys];

function definition({ data, locations }) {
  const { reference, districts, metrics } = locations;
  return [districts, reference.effective, reference.files['../../data/police_districts.geojson'].sha256,
    data.months[0], measures.map(key => {
      const { dataset, date, where, count } = metrics[key];
      return [key, dataset, date, where, count];
    })];
}

function material(before, after) {
  const delta = Math.abs(after - before);
  return delta >= 5 || (delta >= 2 && delta >= 0.2 * before);
}

const direction = ([n, ref]) => Math.sign(n - ref);
const pair = ([n, ref]) => `${n} vs ${ref}`;
const percent = n => n == null ? 'No comparison' : (100 * n).toFixed(1) + '%';

// Editing a card's wording must not clear notices from the last data refresh.
function withoutCardCopy({ signals, ...data }) {
  return { ...data, signals: Object.fromEntries(Object.entries(signals).map(
    ([key, { label, desc, reported_label, noun, ...values }]) => [key, values])) };
}

export function compareSnapshots(previous, current) {
  const result = { version: VERSION, status: 'baseline', flags: [], coverage: [] };
  if (!previous?.data.revisions) return result;
  const { revisions, ...old } = previous.data;
  result.from = old.generated;
  if (revisions.version !== VERSION || !isDeepStrictEqual(definition(previous), definition(current))) {
    result.status = 'method changed';
    return result;
  }
  const { data, locations } = current;
  if (isDeepStrictEqual(withoutCardCopy(old), withoutCardCopy(data)) && isDeepStrictEqual(previous.locations, locations)) {
    return revisions; // An offline rebuild of the same release keeps its notices.
  }
  if (data.generated < old.generated) throw Error('Theft inputs predate the committed snapshot');
  result.status = 'compared';
  const months = old.months.filter(m => m <= old.latest_complete_month);
  if (months.length < 24 || !months.every((m, i) => data.months[i] === m && m <= data.latest_complete_month)) {
    throw Error('Theft comparison needs a common monthly history covering both rating years');
  }
  result.through = months.at(-1);
  result.changedCounts = 0;
  const areas = ['Citywide', ...locations.districts];
  for (const key of measures) {
    const local = localKeys.has(key);
    for (const district of areas) {
      const flag = (date, kind, before, after, period = 'history') =>
        result.flags.push({ key, district, date, kind, before, after, period });
      const count = (snapshot, range) => reconcile(snapshot.locations, key, district, range);
      const a = [], b = [];
      for (const [i, month] of months.entries()) {
        const range = period(month);
        const was = count(previous, range), now = count(current, range);
        if (district === 'Citywide' && (was.missing !== now.missing || was.outside !== now.outside)) {
          result.coverage.push({ key, month, missing: [was.missing, now.missing], outside: [was.outside, now.outside] });
        }
        a.push(was.count);
        b.push(now.count);
        if (a[i] !== b[i]) result.changedCounts++;
        if (material(a[i], b[i])) flag(month, 'Monthly reports', a[i], b[i], 'count');
        if (i >= 12 && Math.sign(a[i] - a[i-12]) !== Math.sign(b[i] - b[i-12])) {
          flag(month, 'Compared with a year earlier', pair([a[i], a[i-12]]), pair([b[i], b[i-12]]), 'month');
        }
      }

      if (local && DISTRICT_KR3[district]?.signal !== key) continue;
      if (!local) {
        // Check the rating as published, even if the headline moves during this refresh.
        const i = months.indexOf(old.latest_settled_month);
        if (i < 23) throw Error('Missing months for the published theft rating');
        const month = months[i];
        if (Math.sign(a[i] - a[i-1]) !== Math.sign(b[i] - b[i-1])) {
          flag(month, 'Previous month', pair([a[i], a[i-1]]), pair([b[i], b[i-1]]));
        }
        const typicalA = compareToAverage(a, i).pct, typicalB = compareToAverage(b, i).pct;
        if (Math.sign(typicalA) !== Math.sign(typicalB)) {
          flag(month, 'Compared with monthly average', percent(typicalA), percent(typicalB));
        }
        const oldYear = trailingYoY(a, i), newYear = trailingYoY(b, i);
        const before = annualRating(oldYear).label, after = annualRating(newYear).label;
        const display = trend => annualRating(trend).label === 'Low counts'
          ? pair([trend.cur, trend.prior]) : percent(trend.pct);
        if (key !== 'vehicle' && before !== after) {
          flag(month, '12-month rating', before, after);
        } else if (before !== after || Math.sign(oldYear.pct) !== Math.sign(newYear.pct)
            || Math.abs(oldYear.pct - newYear.pct) >= 0.05) {
          flag(month, '12-month change', display(oldYear), display(newYear));
        }
      }
      // Use the previous release's exact tag dates, including the 52-week offset.
      if (key === 'vehicle') continue;
      const ranges = yearRanges(old, key);
      for (const [index, kind, span] of [[0, '2 weeks vs last year', 'fortnight'], [4, '3 months vs last year', 'quarter']]) {
        const totals = snapshot => ranges.slice(index, index + 2).map(range => count(snapshot, range).count);
        const x = totals(previous), y = totals(current);
        if (direction(x) !== direction(y) || x.some((n, i) => material(n, y[i]))) {
          flag(shiftDay(ranges[index][1], -1), kind, pair(x), pair(y), span);
        }
      }
    }
  }
  return result;
}

if (import.meta.main) {
  const root = resolve(import.meta.dirname, '../..');
  const read = name => JSON.parse(execFileSync('git', ['show', 'HEAD:theft/data/' + name + '.json'],
    { cwd: root, maxBuffer: 16 * 1024 * 1024 }));
  const previous = existsSync(resolve(root, '.git'))
    ? { data: read('aggregates'), locations: read('locations') } : null;
  const data = JSON.parse(readFileSync(0));
  const locations = JSON.parse(readFileSync(resolve(root, 'theft/data/locations.json')));
  process.stdout.write(JSON.stringify(compareSnapshots(previous, { data, locations })));
}
