import { readFileSync } from 'node:fs';
import { expect } from './e2e-base.js';
import { classifyCells, ymRange } from '../shared/classify.js';
import { prettyMonth } from '../shared/rollup.js';
import { CATEGORY } from '../shared/transition-map.js';

// Check the scrubber → classifier → rendered-map integration against the current baked data.
// Category totals need not change when the window changes: cells can swap categories, or their
// rates can change without crossing a category threshold. Classifier math has its own parity gate.
export async function expectMapWindow(page, { dashboard, signal, district, preset }) {
  const load = file => JSON.parse(readFileSync(new URL(`../${dashboard}/data/${file}`, import.meta.url), 'utf8'));
  const agg = load('aggregates.json');
  const meta = load('transitions/_meta.json');
  const latest = agg.months.indexOf(agg.latest_complete_month);
  const start = preset === '3mo' ? agg.months[latest - 2] : agg.lurie_inauguration.slice(0, 7);
  const span = [start, agg.latest_complete_month];
  const sig = meta.signals[signal];
  const cells = classifyCells(
    load(`transitions/${signal}.json`), sig.district_monthly,
    ymRange(meta.months, span), ymRange(meta.months, meta.pre_window),
    { hot: sig.hot_rate_per_month, floor: meta.knobs.floor, band: meta.knobs.tide_band },
  ).filter(c => c.district === district && c.category);
  expect(cells.length, 'the selected district has classified map cells').toBeGreaterThan(0);
  const expected = Object.fromEntries(cells.map(c => [`${c.lat},${c.lng}`, {
    color: CATEGORY[c.category].color,
    nowRate: c.nowRate.toFixed(1),
  }]));

  await expect.poll(() => page.evaluate(() => {
    const markers = {};
    // __map is the existing e2e handle; use Leaflet's public API to associate each rendered SVG
    // circle and its bound popup with the block's coordinates (district boundaries are polygons).
    window.__map?.eachLayer(layer => {
      if (!(layer instanceof window.L.CircleMarker)) return;
      const { lat, lng } = layer.getLatLng();
      const popup = document.createElement('div');
      popup.innerHTML = layer.getPopup()?.getContent() || '';
      markers[`${lat},${lng}`] = {
        color: layer.getElement()?.getAttribute('fill'),
        nowRate: popup.textContent.match(/Now: ([\d.]+)\/mo/)?.[1],
      };
    });
    return markers;
  }), { message: `${dashboard}/${district}: map cells match the ${preset} window` }).toEqual(expected);

  for (const category of Object.keys(CATEGORY)) {
    await expect(page.locator(`#map-legend [data-cat="${category}"] .legend-count`))
      .toHaveText(String(cells.filter(c => c.category === category).length));
  }
  await expect(page.locator('#map-note')).toContainText(`${prettyMonth(span[0])}–${prettyMonth(span[1])}`);
  await expect.poll(() => new URL(page.url()).searchParams.get('w'))
    .toBe(preset === '3mo' ? span.join('_') : null);
}
