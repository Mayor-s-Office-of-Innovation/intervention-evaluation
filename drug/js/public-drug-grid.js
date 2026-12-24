// Fixed local grid in meters about 122.4° W, 37.78° N. Both layers and labels
// use the same origin. District assignment happens before any rounding.
import { DISTRICTS } from '../../shared/districts.js';
export const names = [...DISTRICTS].sort();
export const X = 0.8795,
  Y = 1.11195,
  S = 200,
  A = S / Math.sqrt(3);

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
  return [(i + j / 2) * S, j * 1.5 * A, i + '_' + j];
}
