import { downloadCSV } from '../../shared/map-counts.js';
import { interventionDate } from '../../shared/sf-calendar.js';
import { services, priorities, sourceUrl, monthLabel } from './data.js';
import { hours } from './analysis.js';
import { display } from './places.js';
import { highMissingRates } from './categories.js';

const $ = id => document.getElementById(id);
const number = n => n.toLocaleString('en-US');
function el(tag, ...children) {
  const item = document.createElement(tag);
  item.append(...children);
  return item;
}
function link(text,href) {
  const a = el('a',text);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener';
  return a;
}
function duration(value) {
  if (value==null) return '—';
  const s = Math.round(value);
  return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');
}
export function selectButton(id,value) {
  for (const button of $(id).querySelectorAll('button'))
    button.setAttribute('aria-pressed',String(button.value===value));
}
export function serviceLabels(service) {
  selectButton('service',service);
  const medical = service==='medical';
  $('filters').classList.toggle('medical',medical);
  $('category-label').textContent = $('group').firstElementChild.textContent = medical ? 'Medical group' : 'Category';
  $('kind-label').hidden = $('group').querySelector('[value=kind]').hidden = medical;
  $('browse').textContent = medical ? 'Browse medical groups' : 'Browse call types';
  $('priorities').replaceChildren(...[...priorities(service),'all'].map(p=>{
    const label = p==='all' ? 'All' : p+' · '+services[service].priorities[p];
    const button = el('button',label,el('strong'),el('small'));
    button.value = p;
    return button;
  }));
  $('method').textContent = service==='police'
    ? 'Police includes closed, non-duplicate Police agency calls excluding officer-initiated activity. The data uses final call type and priority. It cannot separate 911 calls from other incoming calls or measure how long it took to answer the phone.'
    : 'Fire and EMS records count one call across all responding units, using the first valid arrival and final priority. ' +
      (service==='medical' ? 'Medical includes calls classified as Medical Incident, grouped by the published call type group.'
        : 'Other fire / EMS includes all call types except Medical Incident. It can include rescues, alarms and traffic collisions.');
}
export function sources(service,months) {
  const sum = f => months.reduce((n,m)=>n+f(m),0);
  const excluded = k => number(sum(m=>m.excluded[k]));
  const dates = months.map(m=>m.retrieved).sort();
  $('freshness').textContent = 'DataSF · Retrieved '+interventionDate(dates[0])+
    (dates[0]===dates.at(-1) ? '' : ' – '+interventionDate(dates.at(-1)));
  $('coverage').textContent = 'Before filtering by priority, type or time of day, DataSF returned '+
    number(sum(m=>m.sourceCount))+' calls. Excluded from all areas were '+excluded('priority')+
    ' with other or missing priorities, '+excluded('unlocated')+' without a public location and '+
    excluded('outside')+' outside the mapped districts.';
  $('source').replaceChildren(link(service==='police' ? 'Law enforcement calls for service' : 'Fire and EMS calls for service',
    'https://data.sf.gov/d/'+services[service].dataset),'. Open a monthly citywide query below. Area and time filters are applied in your browser.');
  $('queries').replaceChildren(...months.map(m=>link(monthLabel(m.month),sourceUrl(service,m.month))));
}

function scopes(pin,radius) {
  return [
    [radius+' m radius','Search area'],
    [pin.neighborhood,'Neighborhood'],
    [pin.district,'Police district'],
    ['San Francisco','Citywide']
  ];
}

const heading = (service,priority) => services[service].name+' · '+
  (priority==='all' ? 'All priorities' : 'Priority '+priority);

export function comparison(result,pin,{service,radius,priority,category,kind},types) {
  const labels = scopes(pin,radius);
  const title = heading(service,priority);
  $('comparison-title').textContent = title+' time to first arrival in minutes and seconds';
  selectButton('priorities',priority);
  for (const button of $('priorities').children) {
    const stats = result.priorities[button.value];
    button.querySelector('strong').textContent = duration(stats.median);
    button.querySelector('small').textContent = number(stats.timed)+' timed';
  }
  const max = Math.max(...result.areas.map(a=>a.median),1);
  $('areas').replaceChildren(...result.areas.map(({count,timed,median,p90},i)=>{
    const [name,scope] = labels[i];
    const label = el('th',name || 'Unavailable',el('small',scope));
    label.scope = 'row';
    const cell = el('td',duration(median));
    if (timed) {
      const bar = el('span');
      bar.style.width = (100*median/max)+'%';
      const track = el('span',bar);
      track.className = 'track';
      cell.append(track);
    }
    return el('tr',label,cell,el('td',duration(p90)),el('td',name ? number(timed)+' / '+number(count) : '—'));
  }));
  const local = result.areas[0];
  const caution = !local.count ? 'No matching calls in the circle. Try a larger radius or a broader filter.'
    : !local.timed ? 'No matching calls in the circle have a usable arrival time.'
    : local.timed<20 ? 'Fewer than 20 timed calls in this circle. A few calls can shift the results.' : '';
  const missing = types.filter(t=>kind ? kind===t.type : category===t.category).reduce((n,t)=>n+t.missing,0);
  $('caution').textContent = [caution, missing ? number(missing)+(missing===1?' call':' calls')+' for this selection lacked public coordinates across all priorities and hours citywide.' : ''].filter(Boolean).join(' ');
  $('announcer').textContent = title+' near '+pin.name+', '+radius+' meters. '+local.timed+' timed calls. '+
    (local.timed ? 'Median '+duration(local.median)+'.' : $('caution').textContent);
}

export function breakdown(result,pin,filters,all) {
  const {service,priority,radius,group} = filters;
  const labels = scopes(pin,radius);
  const title = heading(service,priority);
  const canSelect = (group==='kind' || group==='category') && !filters[group];
  const first = $('group').querySelector('[aria-pressed=true]').textContent;
  $('breakdown-title').textContent = title+' breakdown';
  $('table-note').textContent = 'Median (min:sec) and number of timed calls. '+
    (group==='stages' ? 'Only calls with all stages in order qualify. Intake ends at entry. Stage medians may not add up to the overall median.'
      : canSelect ? 'Select a row label to filter. '+(group==='category' && service!=='medical' ? 'We grouped DataSF labels by topic.' : '') : '')+
    ' Interpret small samples with care.';
  $('breakdown-caption').textContent = title+' by '+first.toLowerCase();
  $('columns').replaceChildren(el('th',first),...labels.map(([name,scope])=>el('th',el('span',name||'Unavailable'),el('small',scope))));
  for (const th of $('columns').children) th.scope = 'col';
  const rows = result.breakdown;
  const limit = group==='kind' && !all ? 8 : rows.length;
  $('lines').replaceChildren(...rows.slice(0,limit).map(({name,areas})=>{
    const text = group==='kind' ? display(name) : name;
    const head = el('th',text);
    head.scope = 'row';
    if (canSelect) {
      const button = el('button',text);
      button.className = 'text';
      button.onclick = ()=>{
        $(group).value = name;
        $(group).dispatchEvent(new Event('change'));
        $(group).focus();
      };
      head.replaceChildren(button);
    }
    return el('tr',head,...areas.map(({median,timed},i)=>el('td',duration(median),
      el('small',labels[i][0] ? number(timed)+' timed' : 'Unavailable'))));
  }));
  if (!rows.length) {
    const cell = el('td','No matching calls.');
    cell.colSpan = 5;
    $('lines').append(el('tr',cell));
  }
  $('more').hidden = group!=='kind' || rows.length<=8;
  $('more').textContent = all ? 'Show fewer' : 'Show all '+rows.length+' categories';
}

export function exportResults(result,pin,months,filters) {
  const {service,priority,radius,category,kind,period,group} = filters;
  const labels = scopes(pin,radius);
  const rows = [['Service','Final priority','Category or medical group','Call type','Time of day','From month','Through month',
    'Latitude','Longitude','Radius (m)','Scope','Area','Breakdown','Category','Calls','Timed','Median (s)','90th pct (s)']];
  function add(group,name,areas) {
    areas.forEach((a,i)=>{
      if (!labels[i][0]) return;
      rows.push([services[service].name,priority,category||'All',kind||'All',hours[period]||'All',months[0].month,months.at(-1).month,
        pin.lat,pin.lng,radius,labels[i][1],labels[i][0],group,name,a.count,a.timed,a.median,a.p90]);
    });
  }
  add('Summary','All matching calls',result.areas);
  for (const row of result.breakdown) add(group,row.name,row.areas);
  downloadCSV('response-times-'+service+'-'+priority+'-'+months.at(-1).month,rows);
}

const percent = new Intl.NumberFormat('en-US',{style:'percent',maximumFractionDigits:2});
function missingPercent({missing,total}) {
  const text = percent.format(missing/total);
  if (missing<total && text==='100%') return '>99.99%';
  if (missing>0 && text==='0%') return '<0.01%';
  if (5*missing>total && text==='20%') return '>20%';
  return text;
}

export function locationCoverage(service,types) {
  const rows = highMissingRates(types);
  const medical = service==='medical';
  const noun = medical ? 'medical groups' : 'call types';
  $('coverage-title').textContent = (medical?'Medical groups':'Call types')+' with over 20% missing locations';
  $('coverage-type').textContent = medical ? 'Medical group' : service==='police' ? 'Final call type' : 'Call type';
  $('coverage-period').textContent = services[service].name+' · '+$('range').textContent;
  $('coverage-summary').textContent = rows.length
    ? rows.length+' of '+types.length+' '+noun+' exceed the threshold.'
    : 'No '+noun+' exceeded 20% in this period.';
  $('coverage-table').hidden = !rows.length;
  function fill(id,title,items) {
    const body = $(id);
    body.replaceChildren();
    if (!items.length) return;
    const section = el('th',title+' ('+items.length+')');
    section.scope = 'rowgroup';
    section.colSpan = 3;
    body.append(el('tr',section));
    for (const t of items) {
      const label = el('th',t.type);
      label.scope = 'row';
      body.append(el('tr',label,el('td',number(t.missing)+' / '+number(t.total)),el('td',missingPercent(t))));
    }
  }
  fill('partial-locations','Some calls have a public location',rows.filter(t=>t.missing<t.total));
  fill('no-locations','No calls have a public location',rows.filter(t=>t.missing===t.total));
}

export function browse(service,types,select,missingOnly=false) {
  const dialog = $('directory'), search = $('type-search');
  const medical = service==='medical';
  const ps = priorities(service);
  $('directory-title').textContent = services[service].name+(medical ? ' groups' : ' call types');
  $('directory-note').textContent = $('range').textContent+' · Citywide, all hours. Priority columns count mapped calls. '+
    'The last column shows the count and percentage of all calls of each type without public coordinates. Only mapped types can be selected. '+
    (medical ? 'Groups come from DataSF.' : 'Categories are our own groupings of DataSF labels.');
  $('codebook').hidden = service!=='police';
  $('directory-columns').replaceChildren(...[medical?'Group':'Type / category',...ps,'No location'].map(label=>el('th',label)));
  search.value = '';
  $('unmapped').checked = missingOnly;
  $('unmapped').disabled = !types.some(t=>!t.mapped);
  function list() {
    const words = search.value.toLowerCase().trim().split(/\s+/);
    const rows = types.filter(t=>(!$('unmapped').checked || !t.mapped) &&
      words.every(w=>(t.type+' '+t.category).toLowerCase().includes(w)));
    if (missingOnly) rows.sort((a,b)=>b.missing-a.missing);
    $('matches').textContent = rows.length+' of '+types.length+' labels · '+rows.filter(t=>!t.mapped).length+' without mapped calls';
    $('directory-rows').replaceChildren(...rows.map(t=>{
      const label = el('th',t.type);
      label.scope = 'row';
      if (t.mapped) {
        const button = el('button',t.type);
        button.className = 'text';
        button.onclick = ()=>{
          dialog.close();
          select(medical?'category':'kind',t.type);
          $('category').focus();
        };
        label.replaceChildren(button);
      }
      if (!medical) label.append(el('small',t.category));
      return el('tr',label,...ps.map(p=>el('td',number(t.counts[p]||0))),el('td',number(t.missing),el('small',missingPercent(t))));
    }));
    $('directory-rows').closest('.table-scroll').scrollTop = 0;
  }
  search.oninput = list;
  $('unmapped').onchange = list;
  list();
  dialog.showModal();
}
