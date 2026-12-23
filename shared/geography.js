// Coordinates are [longitude, latitude]. Use the same test in the build and live maps.
const bin = latitude => Math.floor(latitude * 1000);

function prepare(ring) {
  // For ray casting we only need edges that cross this latitude.
  const strips = new Map();
  for (let i = 1; i < ring.length; i++) {
    const [a, b] = ring[i - 1], [c, d] = ring[i];
    if (a === c && b === d) continue;
    const edge = [a, b, c, d];
    for (let k = bin(Math.min(b,d)); k <= bin(Math.max(b,d)); k++) {
      if (!strips.has(k)) strips.set(k, []);
      strips.get(k).push(edge);
    }
  }
  return strips;
}

function relation(x, y, ring) {
  let inside = false;
  for (const [a,b,c,d] of ring.get(bin(y)) || []) {
    const cross = (x-a)*(d-b) - (y-b)*(c-a);
    if (Math.abs(cross) <= 1e-12 * (Math.abs(c-a) + Math.abs(d-b)) &&
        x >= Math.min(a,c) && x <= Math.max(a,c) && y >= Math.min(b,d) && y <= Math.max(b,d))
      return 'edge';
    if ((b > y) !== (d > y) && (cross < 0) === (d > b)) inside = !inside;
  }
  return inside ? 'in' : 'out';
}

export function polygons(feature) {
  const { type, coordinates } = feature.geometry;
  if (type === 'Polygon') return [coordinates];
  if (type === 'MultiPolygon') return coordinates;
  throw Error('Unsupported district geometry: ' + type);
}

export function districtLocator(geo) {
  const districts = geo.features.map(f => ({
    name: f.properties.district,
    id: Number(f.properties.id ?? f.properties._feature_id),
    parts: polygons(f).map(p => p.map(prepare)),
  })).sort((a,b) => a.id - b.id);
  return (x, y) => {
    const hits = [];
    for (const {name, parts} of districts) {
      for (const [outer, ...holes] of parts) {
        const side = relation(x,y,outer);
        if (side === 'out' || holes.some(h => relation(x,y,h) === 'in')) continue;
        hits.push({ district:name, edge:side === 'edge' || holes.some(h => relation(x,y,h) === 'edge') });
        break;
      }
    }
    if (!hits.length) return { district:null, reason:'outside' };
    if (hits.length > 1 && !hits.every(h => h.edge)) return {district:null, reason:'overlap'};
    return hits[0]; // smallest official ID wins on a shared edge
  };
}
