// ──────────────────────────────────────────────────────────────────────
// Single source of truth for SF police districts across the whole site.
// The homepage picker and every dashboard's hash router import from here so
// the list can't drift. `validate_build.py` asserts this list matches each
// dashboard's baked `aggregates.json.districts`.
// ──────────────────────────────────────────────────────────────────────

// Canonical, ordered 10 SFPD districts. First four preserve the original
// homepage order; the six added in the all-districts expansion follow.
export const DISTRICTS = [
  'Northern', 'Central', 'Mission', 'Tenderloin', 'Southern',
  'Bayview', 'Park', 'Richmond', 'Ingleside', 'Taraval',
];

// Citywide is the sum of the ten mapped districts for these dashboards.
export const CITYWIDE = 'Citywide';

// Homepage picker order: the Citywide scope first, then the 10 districts.
export const PICKER = [CITYWIDE, ...DISTRICTS];

export const isCitywide = name => name === CITYWIDE;

// #northern → 'Northern', #citywide → 'Citywide', unknown/empty → null.
// Returning null (not a default) lets each caller keep its own default via
// `fromHash(location.hash) || 'Northern'` while #citywide resolves cleanly.
export function fromHash(hash) {
  const h = (hash || '').replace(/^#/, '').toLowerCase();
  if (h === CITYWIDE.toLowerCase()) return CITYWIDE;
  return DISTRICTS.find(d => d.toLowerCase() === h) || null;
}

export const toHash = name => '#' + name.toLowerCase();

// Drug Activity and Unhoused bind their maps and live queries to one district
// at startup. A fragment-only navigation otherwise leaves that document alive.
export function initDistrictRoute() {
  const district = fromHash(location.hash) || 'Northern';
  let reloading = false;
  function checkDistrict() {
    // Clearing the district restores the default. Leave footnote anchors alone.
    const next = location.hash ? fromHash(location.hash) : 'Northern';
    if (!next || next === district || reloading) return;
    reloading = true;
    location.reload();
  }
  // Back can restore both the old query (including a pin) and the district
  // with only popstate. A direct fragment change can fire both events.
  window.addEventListener('popstate', checkDistrict);
  window.addEventListener('hashchange', checkDistrict);
  return district;
}
