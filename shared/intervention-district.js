import { DISTRICTS } from './districts.js';
import { districtLocator } from './geography.js';

// The pin determines where the intervention is filed. Its radius can cross
// district boundaries and remains independent of this lookup.
export function pinDistrictLookup(geo) {
  const locate = districtLocator(geo);
  const names = new Map(DISTRICTS.map(name => [name.toUpperCase(), name]));
  return (lat, lng) => {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    return names.get(locate(lng, lat).district) ?? null;
  };
}
