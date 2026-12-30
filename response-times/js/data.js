import { sfDate } from '../../shared/sf-calendar.js';
import { districtLocator } from '../../shared/geography.js';
import { pinDistrictLookup } from '../../shared/intervention-district.js';

export const services = {
  police: { name: 'Police', dataset: '2zdj-bwza', priorities: { A:'High', B:'Medium', C:'Low' } },
  medical: { name: 'Medical', dataset: 'nuek-vuh3', priorities: { 3:'Emergency', 2:'Non-emergency' } },
  fire: { name: 'Other fire / EMS', dataset: 'nuek-vuh3', priorities: { 3:'Emergency', 2:'Non-emergency' } },
};
export const priorities = service => service === 'police' ? ['A','B','C'] : ['3','2'];
export const shift = (month,n) => {
  const [y,m] = month.split('-').map(Number);
  return new Date(Date.UTC(y,m-1+n,1)).toISOString().slice(0,7);
};
export const lastMonth = () => shift(sfDate().slice(0,7),-1);
export const monthLabel = month => new Date(month+'-01').toLocaleDateString('en-US', {month:'short',year:'numeric',timeZone:'UTC'});
export const monthsEnding = (end,length) => Array.from({length},(_,i)=>shift(end, i-length+1));

// Get the same call universe for all four scopes. One row per CAD number for
// police. Fire/EMS has a row per unit, so take the first valid arrival across
// units. Keep undated arrivals in the denominator. Never request notes or IDs
// in the published extracts. Queries are bounded to a single calendar month.
const LIMIT = 50000;
export function sourceUrl(service,month,offset=0,count=false) {
  const police = service === 'police';
  const date = police ? 'received_datetime' : 'received_dttm';
  const id = police ? 'cad_number' : 'call_number';
  const filter = police ? "agency='Police' AND onview_flag='N' AND dup_cad_number IS NULL"
    : service === 'medical' ? "call_type='Medical Incident'" : "call_type!='Medical Incident'";
  const where = `${date} >= '${month}-01' AND ${date} < '${shift(month,1)}-01' AND ${filter}`;
  const fields = police
    ? 'cad_number,received_datetime as r,entry_datetime as e,dispatch_datetime as d,onscene_datetime as a,priority_final as p,call_type_final_desc as kind,intersection_point as loc'
    : 'call_number,min(received_dttm) as r,min(entry_dttm) as e,min(dispatch_dttm) as d,' +
      'min(case(on_scene_dttm>received_dttm,on_scene_dttm)) as a,min(final_priority) as p,' +
      (service==='medical' ? 'min(call_type_group)' : 'min(call_type)') + ' as kind,case_location as loc';
  const group = police ? '' : ' GROUP BY call_number,case_location';
  const query = count ? `SELECT count(distinct ${id}) as n WHERE ${where}`
    : `SELECT ${fields} WHERE ${where}${group} ORDER BY ${id} LIMIT ${LIMIT} OFFSET ${offset}`;
  return 'https://data.sf.gov/resource/' + services[service].dataset + '.json?' + new URLSearchParams({$query:query});
}

export function geography(districts,neighborhoods) {
  const district = pinDistrictLookup(districts);
  const hood = districtLocator({features:neighborhoods.features.map((f,id)=>({
    geometry:f.geometry,properties:{district:f.properties.nhood,id}
  }))});
  return (lat,lng) => ({district:district(lat,lng), neighborhood:hood(lng,lat).district});
}

// DataSF uses SF wall time without offsets. Treat both ends as calendar
// values even in other browser time zones. Exclude backwards stage pairs.
function interval(start,end) {
  if (!start || !end) return null;
  const s = (Date.parse(end+'Z')-Date.parse(start+'Z'))/1000;
  return s>=0 ? s : null;
}
export function pack(service,month,rows,locate) {
  const ids = new Set(), locations = new Map(), types = [], places = [];
  const excluded = {unlocated:0, outside:0, priority:0};
  // Keep only counts for records without a public point. These types
  // must remain visible in the directory even if none can be mapped.
  const missing = new Map(), totals = new Map();
  for (const row of rows) {
    const id = row.cad_number ?? row.call_number;
    if (!id || ids.has(id) || row.r?.slice(0,7)!==month) throw Error('Check call IDs and dates for '+month);
    ids.add(id);
    const type = row.kind || 'Unspecified';
    // A point outside our districts or a nonstandard priority still counts
    // as located. Use every dispatch of the type as the denominator.
    totals.set(type,(totals.get(type) || 0)+1);
    const [lng,lat] = row.loc?.coordinates ?? [];
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
      excluded.unlocated++;
      missing.set(type,(missing.get(type) || 0)+1);
      continue;
    }
    if (!priorities(service).includes(row.p)) { excluded.priority++; continue; }
    const key = lng+','+lat;
    if (!locations.has(key)) {
      const {district,neighborhood} = locate(lat,lng);
      const place = district && {lng,lat,district,neighborhood,calls:[]};
      if (place) places.push(place);
      locations.set(key,place);
    }
    const place = locations.get(key);
    if (!place) { excluded.outside++; continue; }
    if (!types.includes(type)) types.push(type);
    const total = interval(row.r,row.a) || null;
    // No record identifiers, exact times, or dates in the map files.
    place.calls.push([row.p, types.indexOf(type), Math.floor(Number(row.r.slice(11,13))/6),
      new Date(row.r.slice(0,10)).getUTCDay(), total,
      interval(row.r,row.e), interval(row.e,row.d), interval(row.d,row.a)]);
  }
  return {service,month,sourceCount:ids.size,excluded,missing:[...missing],totals:[...totals],types,places};
}

export async function pull(service,month,locate,read) {
  const rows = [];
  for (;;) {
    const page = await read(sourceUrl(service,month,rows.length));
    if (!Array.isArray(page)) throw Error('Unexpected DataSF result');
    rows.push(...page);
    if (page.length < LIMIT) break;
  }
  const [check] = await read(sourceUrl(service,month,0,true));
  if (!rows.length || rows.length !== Number(check.n)) throw Error('Incomplete or inconsistent DataSF results for '+month);
  return pack(service,month,rows,locate);
}
