// Fixed local grid in meters about 122.4° W, 37.78° N. Both layers and labels
// use the same origin. Assign the district and hexagon before rounding.
import { DISTRICTS } from '../../shared/districts.js';
export const names = [...DISTRICTS].sort();
export const X = 0.8795,
  Y = 1.11195,
  S = 200,
  A = S / Math.sqrt(3);

function center(i, j) {
  return [(i + j / 2) * S, j * 1.5 * A, i + '_' + j];
}

// Round the axial coordinates to the nearest hexagon, retaining its center and ID.
export function cell(x, y) {
  const b = y / (1.5 * A),
    a = x / S - b / 2,
    c = -a - b;
  let i = Math.round(a),
    j = Math.round(b),
    k = Math.round(c);
  const da = Math.abs(i - a),
    db = Math.abs(j - b),
    dc = Math.abs(k - c);
  if (da > db && da > dc) i = -j - k;
  else if (db > dc) j = -i - k;
  return center(i, j);
}

export function encodeReport(lng, lat, day, district) {
  const x = (lng + 122.4) * 1e5, y = (lat - 37.78) * 1e5;
  const [, , id] = cell(x * X, -y * Y);
  return [Math.round(x), Math.round(y), day, district, id];
}

// Older cached snapshots only contain the four point fields.
export function reportCell([lon, lat, , , id]) {
  if (id == null) return cell(lon * X, -lat * Y);
  const [i, j] = id.split('_').map(Number);
  return center(i, j);
}
