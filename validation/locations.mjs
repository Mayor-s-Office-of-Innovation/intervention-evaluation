// Offline release gate. Reconcile the published coverage buckets with every series
// independently, including the resolutions and clock partitions that have different axes.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { DISTRICTS } from '../shared/districts.js';
import { manifest, checked, sha } from '../shared/build/recovery.mjs';
import { shiftDay, reconcile, period, dailyCounts } from '../shared/locations.js';
import { DISTRICT_KR3, yearChanges, yearRanges } from '../shared/report-changes.js';
import { districtShares } from '../shared/district-share.js';

for (const file of Object.keys(manifest.files)) checked(file);
const scopes = [...DISTRICTS, 'Citywide'];
const sum = ns => ns.reduce((a,b) => a+b,0);
const monday = day => shiftDay(day,-((new Date(day).getUTCDay()+6)%7));
const expected = {
  theft: ['shoplifting','commercial','vehicle','vehicle_detail','fraud','street_robbery','dog_bites',
    'shoplifting_arrests','commercial_arrests','vehicle_arrests'],
  drug: ['dealer_arrests','paraphernalia','other_drug_arrests','cfs_drug','needles'],
  unhoused: ['encampment','encampment_only','cfs_sitlie','cfs_homeless','hsoc'],
};
const dayParts = ['morning','afternoon','early'];

function check(dash) {
  const bytes = name => readFileSync(new URL('../'+dash+'/data/'+name,import.meta.url));
  const load = name => JSON.parse(bytes(name+'.json'));
  const data = load('locations'), agg = load('aggregates'), prov = load('provenance');
  const theft = dash === 'theft';
  assert.deepEqual(data.reference,manifest);
  assert.deepEqual(data.districts,DISTRICTS);
  assert.equal(data.generated,agg.generated);
  assert.equal(data.generated,prov.generated);
  assert.deepEqual(Object.keys(data.metrics).sort(),expected[dash].sort());
  assert.doesNotMatch(JSON.stringify(prov),/qgnn[_-]b9vv|police_district(?:%3D|=)/i);
  if (dash === 'unhoused') {
    const split = prov.signals.encampment.break_audit;
    for (const [i,m] of agg.months.entries()) {
      assert.equal(split.encampment_only[m],agg.signals.encampment_only.series.Citywide[i]);
      assert.equal(split.encampment_only[m]+split.unhoused_individual[m],agg.signals.encampment.series.Citywide[i]);
    }
  }
  const meta = theft ? null : load('transitions/_meta');
  if (meta) assert.equal(sha(bytes('police_districts.geojson')),manifest.files['../../data/police_districts.geojson'].sha256);
  const { months, weeks } = agg;
  const bySignal = {};
  for (const [key,metric] of Object.entries(data.metrics)) {
    const {history,years} = metric;
    if (theft) {
      assert.equal(metric.count, 'count(distinct incident_id)', key+' report unit');
      const url = prov.signals[key]?.citywide_query_url;
      if (url) assert.match(new URL(url).searchParams.get('$query'), /count\(distinct incident_id\)/i);
    }
    const dispatch = ['cfs_sitlie','cfs_homeless','cfs_drug'].includes(key);
    assert.ok(history.length && metric.snapshot && metric.retrieved && metric.where);
    const annual = {}, buckets = new Map();
    const add = (k,col,v) => {
      if (!buckets.has(k)) buckets.set(k,Array(11).fill(0));
      const a = buckets.get(k);
      a[col] += v;
      a[10] += v;
    };
    const unique = new Set();
    for (const row of history) {
      const [day,part] = row[0].split(' '), ym = day.slice(0,7), y = day.slice(0,4);
      assert(!unique.has(row[0]) && day < metric.end && row.length === (dispatch ? 14 : 13));
      if (dispatch) {
        assert.match(metric.where, /onview_flag IN \('N','HSOC'\)/);
        for (const [pos, n] of Object.entries(row[13])) {
          assert(/^\d$/.test(pos) && Number.isInteger(n) && n > 0 && n <= row[+pos+1]);
        }
      }
      unique.add(row[0]);
      assert(theft ? part === 'all' : [...dayParts,'late','overnight'].includes(part));
      const week = monday(day);
      const year = annual[y] ??= {included:0, inferred:0, excluded:{}, districts:{}};
      for (let i=0;i<10;i++) {
        const n = row[i+1], recovered = row[11][i] || 0;
        assert(Number.isInteger(n) && n >= recovered && recovered >= 0);
        year.included += n;
        year.inferred += recovered;
        const d = DISTRICTS[i].toUpperCase();
        year.districts[d] = (year.districts[d] || 0) + n;
        if (n) {
          add(ym,i,n);
          add(week,i,n);
          add(ym + (dayParts.includes(part) ? 'day':'night'),i,n);
          add(ym + ({early:'evening',late:'evening',overnight:'overnight'}[part] || part),i,n);
        }
      }
      for (const [reason,n] of Object.entries(row[12])) {
        assert(n>0 && Number.isInteger(n));
        year.excluded[reason] = (year.excluded[reason] || 0) + n;
      }
    }
    for (const [year,a] of Object.entries(annual)) {
      const stats = years[year], excluded = sum(Object.values(a.excluded));
      assert.equal(a.included+excluded,stats.eligible,key+year);
      assert.equal(a.inferred,(stats.reasons.address || 0)+(stats.reasons.intersection || 0));
      assert.equal(a.included-a.inferred,(stats.reasons.source || 0)+(stats.reasons.alternate || 0));
      assert.equal(excluded,stats.final.UNKNOWN || 0);
      for (const [reason,n] of Object.entries(a.excluded)) assert.equal(n,stats.reasons[reason]);
      for (const [d,n] of Object.entries(a.districts)) assert.equal(n,stats.final[d] || 0);
    }
    bySignal[key] = (axis,i,part='') => axis.map(t => buckets.get(t+part)?.[i] || 0);
    const arrests = theft && key.endsWith('_arrests');
    const node = agg.signals[arrests ? key.slice(0,-8) : key];
    for (const [i,d] of scopes.entries()) {
      if (key === 'vehicle_detail' && i<10) {
        const detail = agg.signals.vehicle.detail[d];
        const total = reconcile(data,key,d,['2018-01-01',metric.end]).count;
        assert.equal(total,detail.type_mix.total);
        assert.equal(total,detail.type_mix.untyped + sum(Object.values(detail.type_mix.buckets)));
        assert.equal(total,sum(detail.hours));
      }
      if (!node) continue;
      const cw = i === 10;
      const axis = arrests ? 'arrests':'reported';
      const monthly = theft ? (cw ? node.citywide : node.series[d])[axis] : node.series[d];
      assert.deepEqual(monthly,bySignal[key](months,i),key+' monthly '+d);
      if (!arrests) {
        const weekly = theft ? (cw ? node.citywide_weekly : node.series_weekly[d]).reported : node.series_weekly[d];
        assert.deepEqual(weekly,bySignal[key](weeks,i),key+' weekly '+d);
      }
      if (!theft) for (const part of ['day','night'])
        assert.deepEqual(node.series_tod[part][d],bySignal[key](months,i,part),key+' '+part+' '+d);
    }
  }
  for (const [key,g] of Object.entries(agg.groups || {})) {
    bySignal[key] = (axis,i,part) => {
      const arrays = g.members.map(k => bySignal[k](axis,i,part));
      return axis.map((_,j) => sum(arrays.map(a => a[j])));
    };
    for (const [i,d] of scopes.entries()) {
      assert.deepEqual(g.series[d],bySignal[key](months,i));
      for (const p of ['day','night']) assert.deepEqual(g.series_tod[p][d],bySignal[key](months,i,p));
    }
  }
  // Homepage and dashboard comparisons must agree with the location counts for those dates.
  const headlines = {
    drug: ['cfs_drug', 'dealer_arrests'],
    unhoused: ['encampment', 'cfs_presence'],
    theft: ['shoplifting', 'commercial'],
  };
  // Check both share rows against the daily counts. The reference period
  // starts at the beginning of the chart, never at the selected map dates.
  const shareKeys = [...headlines[dash]];
  if (theft) shareKeys.push('vehicle');
  if (dash === 'unhoused') shareKeys.push('aggregate', 'encampment_only');
  for (const key of shareKeys) {
    const end = theft || key === 'dealer_arrests' ? agg.latest_settled_month : agg.latest_complete_month;
    const idx = months.indexOf(end);
    for (const part of theft ? ['both'] : ['both', 'day', 'night']) {
      const series = (node, d) => (part === 'both' ? node.series : node.series_tod[part])[d];
      const monthly = d => {
        const node = agg.signals[key] || agg.groups?.[key];
        if (theft) return (d === 'Citywide' ? node.citywide : node.series[d]).reported;
        if (key !== 'aggregate') return series(node, d);
        const calls = series(agg.groups.cfs_presence, d);
        return series(agg.signals.encampment, d).map((n, i) => n + calls[i]);
      };
      for (const district of DISTRICTS) {
        const shares = districtShares(months, monthly(district), monthly('Citywide'), idx, theft ? 12 : 1);
        for (const [row, start] of [[shares.recent, theft ? months[idx - 11] : end], [shares.history, months[0]]]) {
          const r = reconcile(data, key, district, period(start, end), part);
          const percent = r.included ? Math.round(r.count / r.included * 100) : null;
          assert.deepEqual(row, { from: start, to: end, count: r.count, total: r.included, percent },
            `${key} share · ${district} · ${part} · ${start}–${end}`);
        }
      }
    }
  }
  // Check the downloadable rows, including excluded cases and the HSOC subset.
  for (const key of new Set([...Object.keys(data.metrics), ...headlines[dash]])) {
    for (const filter of theft ? ['both'] : ['both', 'day', 'night']) {
      const [header, ...days] = dailyCounts(data, key, filter);
      assert.deepEqual(header.slice(1,11), DISTRICTS);
      for (const row of days) assert.equal(row[11], sum(row.slice(1,11)));
      const span = [days[0][0], shiftDay(days.at(-1)[0], 1)];
      const total = i => sum(days.map(row => row[i]));
      for (const [i, district] of DISTRICTS.entries()) {
        const r = reconcile(data, key, district, span, filter);
        assert.equal(total(i+1), r.count);
        if (r.hsoc != null) assert.equal(total(i+14), r.hsoc);
        if (!i) assert.deepEqual([total(12), total(13)], [r.missing, r.outside]);
      }
    }
  }
  for (const district of scopes) {
    const keys = [...headlines[dash]];
    if (theft && DISTRICT_KR3[district]) keys.push(DISTRICT_KR3[district].signal);
    for (const key of keys) {
      const counts = yearRanges(agg, key).map(range => reconcile(data, key, district, range).count);
      const changes = yearChanges(agg, data, key, district);
      assert.deepEqual(changes.flatMap(c => [c.now, c.prior]), counts, key + ' comparisons ' + district);
      for (const { now, prior, text, low, tone } of changes) {
        assert.equal(low, Math.min(now, prior) < 20);
        if (DISTRICT_KR3[district]?.signal === key || low) {
          assert.equal(text, `${now} vs ${prior}`);
          assert.equal(tone, 'nodata');
        } else {
          assert.equal(tone === 'nodata', Math.abs(now - prior) / prior < 0.05);
          assert.ok(text.endsWith('%'));
        }
      }
      if (key === 'cfs_presence' || key === 'cfs_drug') {
        for (const span of yearRanges(agg, key)) {
          const read = filter => reconcile(data, key, district, span, filter);
          const all = read('both'), day = read('day'), night = read('night');
          assert.equal(day.hsoc + night.hsoc, all.hsoc);
          assert.equal(day.count + night.count, all.count);
          for (const r of [all, day, night]) assert(Number.isInteger(r.hsoc) && r.hsoc <= r.count);
          if (key === 'cfs_presence') {
            assert(all.hsoc <= reconcile(data, 'hsoc', district, span).count);
          }
        }
      }
    }
  }
  for (const [key,s] of Object.entries(meta?.signals || {})) {
    const grids = new Set();
    for (const c of load('transitions/'+key)) {
      assert(c.grid.startsWith(c.district.toUpperCase()+'/') && !grids.has(c.grid));
      grids.add(c.grid);
    }
    const pts = load('markers/'+key).pts;
    for (const [i,d] of DISTRICTS.entries()) {
      const axis = meta.months;
      assert.deepEqual(s.district_monthly[d],bySignal[key](axis,i));
      for (const p of ['day','night']) assert.deepEqual(s['district_monthly_'+p][d],bySignal[key](axis,i,p));
      for (const [p,series] of Object.entries(s.district_monthly_tod || {}))
        assert.deepEqual(series[d],bySignal[key](axis,i,p==='night'?'overnight':p));
      const r = reconcile(data,key,d,period(months[0],months.at(-1)));
      assert.equal(pts.filter(p=>p.at(-1).startsWith(d.toUpperCase()+'/')).length,r.count-r.inferred,key+' markers '+d);
    }
  }
  if (theft) {
    const map = load('shoplifting-map');
    assert.equal(map.generated,agg.generated);
    for (const d of DISTRICTS) {
      const counts = months.map(m => sum(map.districts[d].map(c => c.m[m] || 0)));
      assert.deepEqual(counts,agg.signals.shoplifting.series[d].reported,'shoplifting corners '+d);
    }
  }
  console.log(dash+' · location coverage and series reconcile');
}
for (const dash of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(expected)) check(dash);
