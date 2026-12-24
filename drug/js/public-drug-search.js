import { resolveIntersection, wireSearch } from '../../shared/cross-street-search.js';
import { X, Y } from './public-drug-grid.js';

// Use the same SF street index as the other maps. Parks refer to the outlines
// already on the map, including parks made up of several separate polygons.
export function setupPlaceSearch(container, parks, green, goTo, clearPin) {
  const names = Object.keys(parks).sort();
  let request = 0;
  const normalize = s => s.trim().toLowerCase().replace(/\s+/g, ' ');
  wireSearch({
    container,
    label: 'Find a park or cross streets',
    placeholder: 'Park or cross streets',
    onClear: clear,
    async onSearch(query, { setStatus }) {
      const id = ++request;
      const key = normalize(query);
      const exact = names.find(name => normalize(name) === key);
      const matches = names.filter(name => normalize(name).includes(key));
      let name = exact || (matches.length === 1 && key.length >= 3 ? matches[0] : null);
      let points;
      if (key === 'downtown') {
        name = 'Downtown';
      } else if (name) {
        points = parks[name].flatMap(index => green[index][0]);
      } else {
        const corner = await resolveIntersection(query);
        if (request !== id) return;
        if (corner.status === 'error') return setStatus('Cross streets could not load.', true);
        if (corner.status !== 'city') {
          return setStatus(matches.length > 1 ? 'Choose a park from the list.' :
            'Try a park name or two streets, like 16th & Mission.', true);
        }
        name = corner.name;
        points = [[(corner.lng + 122.4) * 1e5 * X, (37.78 - corner.lat) * 1e5 * Y]];
      }
      input.value = name;
      const switched = goTo(name, points);
      setStatus(switched ? 'Outside the district. This map switched to Citywide.' : '');
    },
  });

  const input = container.querySelector('input');
  const status = container.querySelector('.map-search-status');
  const list = document.createElement('datalist');
  list.id = 'sf311-places';
  for (const name of ['Downtown', ...names]) list.append(new Option(name, name));
  input.setAttribute('list', list.id);
  container.append(list);
  input.addEventListener('input', () => {
    request++;
    status.textContent = '';
  });
  function clear() {
    request++;
    input.value = '';
    status.textContent = '';
    clearPin();
  }
  return clear;
}
