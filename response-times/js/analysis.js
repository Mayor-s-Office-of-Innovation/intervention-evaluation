import { priorities, monthLabel } from './data.js';
import { categoryFor } from './categories.js';

export const hours = ['Midnight – 6 am', '6 am – noon', 'Noon – 6 pm', '6 pm – midnight'];
const days = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const stages = ['Call intake', 'Waiting for dispatch', 'Dispatch to arrival'];
const rad = Math.PI/180;
export function meters(a,b) {
  const x = Math.sin((a.lat-b.lat)*rad/2)**2 +
    Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((a.lng-b.lng)*rad/2)**2;
  return 12742000*Math.asin(Math.sqrt(x));
}

function bucket() { return {count:0, times:[]}; }
function add(group, t) {
  group.count++;
  if (Number.isFinite(t)) group.times.push(t);
}
function stats({count,times}) {
  times.sort((a,b)=>a-b);
  const timed = times.length, mid = Math.floor(timed/2);
  return {count,timed,median:!timed ? null : timed%2 ? times[mid] : (times[mid-1]+times[mid])/2,
    p90:timed ? times[Math.ceil(timed*0.9)-1] : null};
}
const scopes = () => Array.from({length:4},bucket);

// A circle can cross boundaries. Compare with the entire neighborhood and
// district containing its center, and all ten districts, with identical filters.
export function analyze(months, pin, {service,priority,radius,category,kind,period,group}) {
  const byPriority = Object.fromEntries(['all',...priorities(service)].map(p=>[p,bucket()]));
  const areas = scopes();
  const labels = {hours,days,stages,month:months.map(m=>monthLabel(m.month)),kind:[],category:[]}[group];
  const rows = new Map(labels.map(name=>[name,scopes()]));
  for (const m of months) {
    const month = monthLabel(m.month);
    const categories = m.types.map(type=>categoryFor(service,type));
    for (const place of m.places) {
      const local = meters(place,pin)<=radius;
      const inHood = !!pin.neighborhood && place.neighborhood===pin.neighborhood;
      const inDistrict = place.district===pin.district;
      for (const call of place.calls) {
        const [p,k,h,day,total] = call;
        const type = m.types[k];
        if ((category && categories[k]!==category) || (kind && type!==kind) || (period!=='' && h!==Number(period))) continue;
        if (local) {
          add(byPriority[p],total);
          add(byPriority.all,total);
        }
        if (priority!=='all' && p!==priority) continue;
        let line;
        if (group !== 'stages') {
          const label = group==='category' ? categories[k] : group==='kind' ? type :
            group==='hours' ? hours[h] : group==='days' ? days[day] : month;
          if (!rows.has(label)) rows.set(label,scopes());
          line = rows.get(label);
        }
        for (let i=0;i<4;i++) {
          if ((i===0 && !local) || (i===1 && !inHood) || (i===2 && !inDistrict)) continue;
          add(areas[i],total);
          if (line) add(line[i],total);
          else if (total!=null && call[5]!=null && call[6]!=null && call[7]!=null) {
            for (let j=0;j<3;j++) add(rows.get(stages[j])[i],call[5+j]);
          }
        }
      }
    }
  }
  const breakdown = Array.from(rows,([name,items])=>({name,areas:items.map(stats)}));
  if (group==='kind' || group==='category') breakdown.sort((a,b)=>b.areas[0].count-a.areas[0].count ||
    b.areas[3].count-a.areas[3].count || a.name.localeCompare(b.name));
  return {
    areas:areas.map(stats),
    priorities:Object.fromEntries(Object.entries(byPriority).map(([p,b])=>[p,stats(b)])),
    breakdown
  };
}
