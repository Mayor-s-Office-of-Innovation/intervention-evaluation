import { ensureCityIntersections, streetTokens } from '../../shared/cross-street-search.js';

// Mean of the 4 active parcel centroids on Arelious Walker Drive, for a
// starting point that includes all four properties with a 250 m radius.
export const example = {lat:37.718747, lng:-122.385641, name:'Alice Griffith'};
const aliases = {STREET:'ST',AVENUE:'AVE',BOULEVARD:'BLVD',ROAD:'RD',DRIVE:'DR',WAY:'WAY',
  LANE:'LN',PLACE:'PL',CIRCLE:'CIR',COURT:'CT',HIGHWAY:'HWY',TERRACE:'TER',PARKWAY:'PKWY'};
export function display(s) {
  return s.replace(/[A-Z]{2,}/g,w=>w[0]+w.slice(1).toLowerCase())
    .replace(/(\d)(St|Nd|Rd|Th)\b/g,(_,n,suffix)=>n+suffix.toLowerCase());
}
function normalize(text) {
  return text.trim().toUpperCase().replace(/[.]/g,'')
    .replace(/,?\s+(SAN FRANCISCO|SF)(,?\s+CA)?(\s+\d{5})?$/,'')
    .replace(/\s+\d{5}$/,'').replace(/\s+/g,' ')
    .replace(/\b0(\d(?:ST|ND|RD|TH))\b/g,'$1')
    .replace(/[A-Z]+$/,s=>aliases[s]||s);
}

export function addressMatches(text,streets) {
  const q = normalize(text);
  const split = q.indexOf(' ');
  if (split<1 || !/^\d/.test(q)) return [];
  const street = q.slice(split+1), number = q.slice(0,split);
  const matches = [];
  for (const s of Object.keys(streets)) {
    if (!s.startsWith(street)) continue;
    for (const [n,y,x] of streets[s]) {
      if (n===number) matches.push({lat:y/1e6,lng:x/1e6,name:display(n+' '+s)});
    }
  }
  return matches.sort((a,b)=>a.name.length-b.name.length || a.name.localeCompare(b.name));
}

export async function unpack(name) {
  const res = await fetch(new URL('../data/'+name+'.json.gz',import.meta.url));
  if (!res.ok) throw Error('Unavailable local file: '+name);
  const bytes = await res.arrayBuffer();
  // Also handle a host that already supplied Content-Encoding: gzip.
  if (new Uint8Array(bytes)[0]!==31) return JSON.parse(new TextDecoder().decode(bytes));
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
}

let addressData;
async function matches(text) {
  if (/^(alice|double)/i.test(text) && ['ALICE GRIFFITHS','DOUBLE ROCK'].some(s=>s.startsWith(normalize(text)))) return [example];
  if (/^\d+\S* /.test(text) && !/\s(&|and|\/|@|at)\s/i.test(text) && !/^\d+(st|nd|rd|th)\b/i.test(text)) {
    addressData ??= unpack('addresses').catch(err=>{ addressData=null; throw err; });
    return addressMatches(text,await addressData);
  }
  const tokens = [...streetTokens(normalize(text).replace(/\s+at\s+/i,' '))];
  if (tokens.length<2) return [];
  const corners = await ensureCityIntersections();
  return corners.filter(c=>tokens.every(t=>c.tokens.has(t)))
    .sort((a,b)=>a.tokens.size-b.tokens.size)
    .map(c=>({lat:c.lat,lng:c.lng,name:display(c.name.replace(' / ',' & ').replace(/\b0(\d)/g,'$1'))}));
}

export function wirePlaces(onPick) {
  const form = document.querySelector('#search'), input = form.querySelector('input');
  const list = document.querySelector('#suggestions'), status = document.querySelector('#search-message');
  let choices = [], active = -1, request = 0;
  function close() {
    request++;
    list.hidden = true;
    active = -1;
    input.setAttribute('aria-expanded','false');
    input.removeAttribute('aria-activedescendant');
  }
  function show(places) {
    choices = places.slice(0,6);
    active = -1;
    input.removeAttribute('aria-activedescendant');
    list.replaceChildren(...choices.map((p,i)=>{
      const li = document.createElement('li');
      li.id = 'place-'+i;
      li.setAttribute('role','option');
      li.textContent = p.name;
      li.addEventListener('mousedown',e=>e.preventDefault());
      li.onclick = ()=>pick(p);
      return li;
    }));
    list.hidden = !choices.length;
    input.setAttribute('aria-expanded',String(!list.hidden));
  }
  function reset(name) {
    close();
    input.value = name;
    status.textContent = '';
  }
  function pick(p) {
    reset(p.name);
    onPick(p);
  }
  async function lookup(submit) {
    const text = input.value.trim();
    close();
    status.textContent = '';
    if (text.length<2 && !submit) return;
    const id = request;
    try {
      const places = text ? await matches(text) : [];
      if (id!==request) return;
      if (submit && places.length) {
        const exact = places.filter(p=>normalize(p.name)===normalize(text));
        if (places.length===1 || exact.length===1) return pick(exact[0]||places[0]);
        status.textContent = 'Choose a match or enter the full street name.';
      } else if (submit) status.textContent = 'No match. Try an SF street address or two cross streets.';
      show(places);
    } catch {
      if (id===request) status.textContent = 'Address index unavailable. Try again or place the pin on the map.';
    }
  }
  input.addEventListener('input',()=>lookup(false));
  input.addEventListener('keydown',e=>{
    if (e.key==='Escape') { close(); return; }
    if (!list.hidden && ['ArrowUp','ArrowDown'].includes(e.key)) {
      e.preventDefault();
      active = (active+(e.key==='ArrowDown' ? 1 : active===-1 ? 0 : -1)+choices.length)%choices.length;
      for (const [i,li] of [...list.children].entries()) li.setAttribute('aria-selected',String(i===active));
      input.setAttribute('aria-activedescendant',list.children[active].id);
    }
  });
  form.addEventListener('submit',e=>{
    e.preventDefault();
    if (active>=0) pick(choices[active]);
    else lookup(true);
  });
  form.addEventListener('focusout',e=>{if(!form.contains(e.relatedTarget)) close();});
  return reset;
}
