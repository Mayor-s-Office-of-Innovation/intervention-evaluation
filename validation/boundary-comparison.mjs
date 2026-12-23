// Produce the one-time migration review from the exact dashboard snapshots.
// Run after validation/replay.mjs. Only aggregate tables leave the build cache.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { DISTRICTS } from '../shared/districts.js';
import { geo, buildLookup, recover, distanceToBoundary } from '../shared/build/recovery.mjs';
import { polygons } from '../shared/geography.js';

const read = path => JSON.parse(readFileSync(new URL('../'+path,import.meta.url)));
const out = new URL('../docs/district-boundaries/',import.meta.url);
mkdirSync(out,{recursive:true});
function table(file,header) {
  const rows = [header];
  return {
    add(...fields) { rows.push(fields.join(',')); },
    save() { writeFileSync(new URL(file+'.csv',out),rows.join('\n')+'\n'); },
  };
}
const counts = table('comparison','dashboard,metric,year,scope,old_method,old_count,recorded_label,old_map_source,new_map_source,new_map_recovered,new_total,delta,old_change,new_change,trend_reversal');
const coverage = table('coverage','dashboard,metric,year,eligible,direct,address,intersection,unresolved,outside,included,label_disagreements,out_of_sf_included,shared_edge_decisions,changed_map_assignments');
const moves = table('movements','dashboard,metric,year,old_map,new_map,units');
const agreement = table('controls','year,match_type,matched_known,agreed,disagreed,agreement_pct');
const hotspots = table('hotspots','district,grid_lat,grid_lon,source_only,including_estimates');

// Add the displayed groups, using the same per-component counting units as the UI.
function combine(members) {
  const result = {};
  for (const {years} of members) for (const [year,stats] of Object.entries(years)) {
    const item = result[year] ??= {};
    for (const [field,v] of Object.entries(stats)) {
      if (typeof v === 'number') item[field]=(item[field] || 0)+v;
      else {
        const map = item[field] ??= {};
        for (const [key,n] of Object.entries(v)) map[key]=(map[key] || 0)+n;
      }
    }
  }
  return {years:result};
}

for (const dash of ['drug','unhoused','theft']) {
  const {metrics,generated} = read(dash+'/data/locations.json');
  if (dash==='unhoused') {
    metrics.cfs_presence = combine([metrics.cfs_homeless,metrics.cfs_sitlie]);
    metrics.aggregate = combine([metrics.cfs_presence,metrics.encampment]);
  } else if (dash==='drug') {
    metrics.arrest_mix = combine([metrics.dealer_arrests,metrics.paraphernalia,metrics.other_drug_arrests]);
  }
  for (const [key,m] of Object.entries(metrics)) {
    const oldMap = dash==='unhoused' || key==='cfs_drug';
    for (const [yr,s] of Object.entries(m.years)) {
      const r = s.reasons, estimated = (r.address || 0)+(r.intersection || 0);
      const missing = (s.final.UNKNOWN || 0)-(r.outside || 0);
      const changes = Object.values(s.moves).reduce((a,b)=>a+b,0);
      coverage.add(dash,key,yr,s.eligible,(r.source || 0)+(r.alternate || 0),r.address || 0,
        r.intersection || 0,missing,r.outside || 0,s.eligible-(s.final.UNKNOWN || 0),s.conflicts,s.outOfSF,s.ties,changes);
      for (const [pair,n] of Object.entries(s.moves).sort())
        moves.add(dash,key,yr,...pair.split(' → '),n);
      for (const scope of [...DISTRICTS,'Citywide']) {
        const city = scope==='Citywide';
        const value = (x,k) => city ? x.eligible-(x[k].UNKNOWN || 0) : x[k][scope.toUpperCase()] || 0;
        const old = x => city ? x.eligible : value(x,oldMap?'previous':'native');
        const total = value(s,'final');
        const prior = m.years[Number(yr)-1];
        const comparable = prior && yr < generated.slice(0,4);
        const a = comparable ? old(s)-old(prior) : '';
        const b = comparable ? total-value(prior,'final') : '';
        const legacy = key==='needles' && !city ? 'unpublished' : city ? 'all_eligible' : oldMap ? 'old_map':'recorded';
        counts.add(dash,key,yr,scope,legacy,legacy==='unpublished'?'':old(s),city?'':value(s,'native'),
          value(s,'previous'),value(s,'direct'),total-value(s,'direct'),total,legacy==='unpublished'?'':total-old(s),
          legacy==='unpublished'?'':a,b,legacy!=='unpublished' && comparable && a*b<0 ? 'yes':'');
      }
    }
    for (const [group,{matched,agreed}] of Object.entries(m.agreement || {}).sort())
      agreement.add(...group.split('-'),matched,agreed,matched-agreed,(100*agreed/matched).toFixed(3));
  }
}
const meta = read('unhoused/data/transitions/_meta.json').signals.encampment;
for (const [grid,before,after] of meta.changed_cells) hotspots.add(...grid.split('/'),before,after);
for (const t of [counts,coverage,moves,agreement,hotspots]) t.save();

// Approximate screening only. SFPD Station Finder addresses expressed in the city's
// address inventory spelling, including the Ingleside station's Young Street entry.
// https://www.sanfranciscopolice.org/your-sfpd/sfpd-stations/station-finder
const index = buildLookup();
const stations = ['201 WILLIAMS AVE','766 VALLEJO ST','2345 24TH AVE','1899 WALLER ST',
  '1 SERGEANT JOHN V YOUNG ST','1125 FILLMORE ST','630 VALENCIA ST','461 6TH AVE',
  '301 EDDY ST','1251 3RD ST'].map(address => index.get(address));
const rings = new Map(geo.features.map(f => [f.properties.district,polygons(f).flat()]));
const near = (x,y) => stations.some(p=>Math.hypot((p.x-x)*88100,(p.y-y)*111000)<100);
const totals = {disagreements:0, sourceWithin100mOfEdge:0, matchWithin100mOfEdge:0, eitherNearStation:0,
  recoveredNearStation:0, recoveredWithin100mOfEdge:0};
const clusters = new Map();
for (const r of read('unhoused/build/cache/encampment_assigned.json')) {
  if (!r.district) continue;
  if (r.recovered) {
    if (near(r.lng,r.lat)) totals.recoveredNearStation++;
    if (r.distance<100) totals.recoveredWithin100mOfEdge++;
    continue;
  }
  const match = recover(r.detail.address,index);
  if (!match.district || match.district===r.district) continue;
  totals.disagreements++;
  if (distanceToBoundary(r.lng,r.lat,rings.get(r.district))<100) totals.sourceWithin100mOfEdge++;
  if (match.distance<100) totals.matchWithin100mOfEdge++;
  if (near(r.lng,r.lat)||near(match.lng,match.lat)) totals.eitherNearStation++;
  const cell = match.lng.toFixed(3)+' '+match.lat.toFixed(3);
  clusters.set(cell,(clusters.get(cell)||0)+1);
}
console.log({...totals,distinctBlocks:clusters.size,mostDisagreementsInOneBlock:Math.max(0,...clusters.values())});
