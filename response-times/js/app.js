import { sfDate } from '../../shared/sf-calendar.js';
import { services, priorities, geography, pull, monthsEnding, lastMonth, monthLabel } from './data.js';
import { hours, analyze } from './analysis.js';
import { categoryFor, directory } from './categories.js';
import { display, example, unpack, wirePlaces } from './places.js';
import { areaPicker } from './map.js';
import { selectButton, serviceLabels, sources, comparison, breakdown, exportResults, browse, locationCoverage } from './results.js';

const $ = id => document.getElementById(id);
const coverageLinks = document.querySelectorAll('a[href="#location-coverage"]');
const coverageSuffix = '&section=location-coverage';
const params = new URLSearchParams(location.hash.slice(1));
const choice = (key,values) => values.includes(params.get(key)) ? params.get(key) : values[0];
let service = choice('service',Object.keys(services));
let priority = choice('priority',[...priorities(service),'all']);
let group = choice('group',[...$('group').children].map(b=>b.value));
let kind = params.get('kind') || '', category = params.get('category') || '', types = [];
let radius = Number(params.get('radius'));
if (!Number.isInteger(radius) || radius<50 || radius>2000) radius = 250;
let snapshot, locate, pin, draw, resetSearch, request;
let months = [], result, expanded = false;
const cache = new Map();
function filters() {
  return {service,priority,category,kind,period:$('period').value,radius,group};
}

function comparisonHash() {
  return '#'+new URLSearchParams({...filters(),end:$('end').value,length:$('length').value,
    lat:pin.lat,lng:pin.lng,name:pin.name});
}

function showCoverage() {
  $('directory').close();
  $('coverage-title').focus({preventScroll:true});
  $('location-coverage').scrollIntoView();
}

function typeOptions() {
  const within = types.filter(t=>t.mapped && (!category || t.category===category)).map(t=>t.type).sort((a,b)=>a.localeCompare(b));
  if (kind && !within.includes(kind)) within.push(kind);
  $('kind').replaceChildren(new Option('All call types',''),...within.map(t=>new Option(display(t),t)));
  $('kind').value = kind;
  $('category').value = category;
  if (service==='medical' && group==='kind') group = 'category';
  selectButton('group',group);
}

function filterType(level,value) {
  kind = level==='kind' ? value : '';
  category = kind ? categoryFor(service,kind) : level==='category' ? value : category;
  if (service!=='medical' && level==='category' && ['kind','category'].includes(group))
    group = category ? 'kind' : 'category';
  typeOptions();
  expanded = false;
  render();
}

function render() {
  if (!months.length) return;
  const options = filters();
  result = analyze(months,pin,options);
  comparison(result,pin,options,types);
  breakdown(result,pin,options,expanded);
  // Keep the comparison in the link for new tabs and copied link addresses too.
  const target = comparisonHash()+coverageSuffix;
  for (const link of coverageLinks) link.hash = target;
}

function place(point) {
  const area = locate(point.lat,point.lng);
  if (area.district) {
    pin = {...point,...area};
    resetSearch(pin.name==='Map pin' ? '' : pin.name);
    $('chosen').textContent = pin.name+' · '+pin.lat.toFixed(5)+', '+pin.lng.toFixed(5);
    render();
  } else {
    $('search-message').textContent = 'Choose a point within a San Francisco police district. The previous pin is still selected.';
  }
  draw(pin,radius);
}

async function json(url,signal) {
  const res = await fetch(url,{signal});
  if (!res.ok) throw Error('Request failed ('+res.status+')');
  return res.json();
}

// Cache only the current service. Cancel superseded requests so an old set
// of dates or a different service can never overwrite a newer selection.
async function load(refresh=false) {
  request?.abort();
  request = new AbortController();
  const {signal} = request;
  const selected = service;
  const dates = monthsEnding($('end').value,Number($('length').value));
  months = [];
  expanded = false;
  $('location-coverage').hidden = true;
  $('details').hidden = $('comparison').hidden = $('retry').hidden = $('refresh').hidden = $('saved').hidden = true;
  $('category').disabled = $('kind').disabled = true;
  $('range').textContent = dates.length===1 ? monthLabel(dates[0]) : monthLabel(dates[0])+' – '+monthLabel(dates.at(-1));
  for (const id of ['queries','coverage','source','freshness']) $(id).replaceChildren();
  const live = refresh || dates.some(m=>!snapshot.months.includes(m) && !cache.has(m));
  const status = n => $('progress').textContent = (live ? 'Querying DataSF' : 'Loading dispatch records')+'… '+n+' of '+dates.length+' months';
  status(0);
  const queue = dates.slice();
  const ready = new Map();
  async function worker() {
    while (queue.length && !signal.aborted) {
      const month = queue.shift();
      let data = !refresh && cache.get(month);
      if (!data && !refresh && snapshot.months.includes(month)) {
        data = await unpack(selected+'-'+month);
        if (data.month!==month || data.service!==selected) throw Error('Unexpected snapshot');
      }
      if (!data) {
        data = await pull(selected,month,locate,url=>json(url,AbortSignal.any([signal,AbortSignal.timeout(90000)])));
        data.retrieved = sfDate();
      }
      if (signal.aborted) return;
      ready.set(month,data);
      status(ready.size);
    }
  }
  try {
    await Promise.all([worker(),worker(),worker()]);
    if (signal.aborted) return;
    months = dates.map(m=>ready.get(m));
    cache.clear();
    for (const m of months) cache.set(m.month,m);
    types = directory(service,months);
    const categories = [...new Set(types.filter(t=>t.mapped).map(t=>t.category))];
    // Keep explicit filters even in a short period with zero matching calls.
    // Dropping a filter would silently broaden all four comparisons.
    if (service==='medical') kind = '';
    if (kind) category = categoryFor(service,kind);
    if (category && !categories.includes(category)) categories.push(category);
    const any = service==='medical' ? 'All medical groups' : 'All categories';
    $('category').replaceChildren(new Option(any,''),...categories.map(c=>new Option(c,c)));
    typeOptions();
    $('category').disabled = $('kind').disabled = false;
    sources(service,months);
    locationCoverage(service,types);
    render();
    $('progress').textContent = '';
    $('details').hidden = $('comparison').hidden = $('refresh').hidden = false;
    $('location-coverage').hidden = false;
  } catch (err) {
    if (signal.aborted) return;
    request.abort();
    console.error(err);
    months = [];
    $('progress').textContent = 'Could not verify all months. No partial results are shown. Try again or select the saved period ending '+monthLabel(snapshot.months.at(-1))+'.';
    $('retry').hidden = false;
    $('retry').onclick = ()=>load(refresh);
    $('refresh').hidden = refresh;
    $('saved').hidden = !live;
  }
}

function onButton(id,fn) {
  $(id).addEventListener('click',e=>{
    const button = e.target.closest('button');
    if (button && button.getAttribute('aria-pressed')!=='true') fn(button.value);
  });
}
function controls() {
  onButton('service',value=>{
    service = value;
    priority = priorities(service)[0];
    kind = category = '';
    cache.clear();
    serviceLabels(service);
    load();
  });
  onButton('priorities',value=>{
    priority = value;
    expanded = false;
    render();
  });
  onButton('group',value=>{
    group = value;
    selectButton('group',group);
    expanded = false;
    render();
  });
  $('more').onclick = ()=>{
    expanded = !expanded;
    breakdown(result,pin,filters(),expanded);
  };
  $('length').onchange = $('end').onchange = ()=>load();
  $('category').onchange = ()=>filterType('category',$('category').value);
  $('kind').onchange = ()=>filterType('kind',$('kind').value);
  $('period').onchange = render;
  $('browse').onclick = ()=>browse(service,types,filterType);
  $('missing').onclick = ()=>browse(service,types,filterType,types.some(t=>!t.mapped));
  for (const link of coverageLinks) link.onclick = event=>{
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const view = comparisonHash();
    const target = view+coverageSuffix;
    if (location.hash!==target) {
      // Back returns to the selection just used, even if the original link
      // had different filters. A footnote jump needs no new DataSF request.
      history.replaceState(null,'',view);
      history.pushState(null,'',target);
    }
    showCoverage();
  };
  $('refresh').onclick = ()=>load(true);
  $('saved').onclick = ()=>{
    cache.clear();
    $('end').value = snapshot.months.at(-1);
    load();
  };
  $('csv').onclick = ()=>exportResults(result,pin,months,filters());
  $('example').onclick = ()=>place(example);
  let timer;
  function setRadius(n) {
    radius = n;
    $('radius').value = $('meters').value = radius;
    $('radius').setAttribute('aria-valuetext',radius+' meters');
    draw(pin,radius);
    clearTimeout(timer);
    timer = setTimeout(render,100);
  }
  $('radius').oninput = e=>setRadius(e.target.valueAsNumber);
  $('meters').oninput = e=>{
    if (e.target.value && e.target.validity.valid) setRadius(e.target.valueAsNumber);
  };
  $('meters').onchange = e=>{
    const n = Math.round(e.target.valueAsNumber);
    setRadius(Number.isFinite(n) ? Math.min(2000,Math.max(50,n)) : radius);
  };
  setRadius(radius);
  $('share').onclick = async ()=>{
    const url = new URL(location.href);
    url.hash = comparisonHash();
    try {
      await navigator.clipboard.writeText(url.href);
      const label = $('share').querySelector('span');
      label.textContent = 'Copied';
      setTimeout(()=>label.textContent='Copy link',2000);
    } catch {
      window.prompt('Copy this link to the search area and filters',url.href);
    }
  };
}

async function start() {
  const [index,districts,neighborhoods] = await Promise.all([
    json(new URL('../data/snapshot.json',import.meta.url)),
    json(new URL('../../shared/data/police_districts.geojson',import.meta.url)),unpack('neighborhoods')
  ]);
  snapshot = index;
  locate = geography(districts,neighborhoods);
  const ends = [...new Set([...monthsEnding(lastMonth(),24),...snapshot.months])].sort().reverse();
  for (const m of ends) $('end').add(new Option(monthLabel(m),m));
  $('end').value = ends.includes(params.get('end')) ? params.get('end') : snapshot.months.at(-1);
  $('length').value = choice('length',['12','6','3','1']);
  hours.forEach((h,i)=>$('period').add(new Option(h,String(i))));
  $('period').value = choice('period',['','0','1','2','3']);
  selectButton('group',group);
  serviceLabels(service);
  const lat = Number(params.get('lat')), lng = Number(params.get('lng'));
  const shared = locate(lat,lng).district;
  const initial = shared ? {lat,lng,name:params.get('name')?.slice(0,90)||'Map pin'} : example;
  resetSearch = wirePlaces(place);
  draw = areaPicker($('map'),initial,place);
  place(initial);
  controls();
  await load();
  if (months.length && location.hash==='#missing') $('missing').click();
  if (months.length && (location.hash==='#location-coverage' || params.get('section')==='location-coverage')) showCoverage();
  window.addEventListener('hashchange',()=>{
    const view = comparisonHash();
    if (location.hash==='#missing' && months.length) $('missing').click();
    else if (months.length && (location.hash==='#location-coverage' || location.hash===view+coverageSuffix)) showCoverage();
    else if (location.hash.includes('=') && location.hash!==view) location.reload();
  });
}
document.addEventListener('DOMContentLoaded',()=>{
  $('actions').append($('theme-toggle'));
  start().catch(err=>{
    console.error(err);
    $('progress').textContent = 'Unable to load the map boundaries and data index.';
    $('retry').hidden = false;
    $('retry').onclick = ()=>location.reload();
  });
});
