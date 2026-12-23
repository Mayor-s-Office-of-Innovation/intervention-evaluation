import { readFileSync } from 'node:fs';
import { expect } from './e2e-base.js';
import { classifyCells, ymRange } from '../shared/classify.js';
import { shiftMonth } from '../shared/locations.js';
import { prettyMonth } from '../shared/rollup.js';
import { CATEGORY } from '../shared/transition-map.js';

// Check the scrubber → classifier → rendered-map integration against the current baked data.
// Category totals need not change when the window changes: cells can swap categories, or their
// rates can change without crossing a category threshold. Classifier math has its own parity gate.
export async function expectMapWindow(page, { dashboard, signal, district, preset, selected, compare = null, tod }) {
  const load = file => JSON.parse(readFileSync(new URL(`../${dashboard}/data/${file}`, import.meta.url), 'utf8'));
  const agg = load('aggregates.json');
  const meta = load('transitions/_meta.json');
  const end = agg.latest_complete_month;
  const span = selected || [preset === 'lurie' ? meta.lurie_month : shiftMonth(end, 1 - parseInt(preset, 10)), end];
  let earlier = meta.pre_window;
  if (compare === 'previous') earlier = [shiftMonth(span[0], -parseInt(preset, 10)), shiftMonth(span[0], -1)];
  else if (compare === 'year') earlier = span.map(m => shiftMonth(m, -12));
  else if (compare) earlier = compare.split('_');
  const sig = meta.signals[signal];
  const monthly = tod ? `monthly_${tod}` : 'monthly';
  const cells = classifyCells(
    load(`transitions/${signal}.json`), sig[`district_${monthly}`],
    ymRange(meta.months, span), ymRange(meta.months, earlier),
    { hot: sig.hot_rate_per_month, floor: meta.knobs.floor, band: meta.knobs.tide_band }, monthly,
  ).filter(c => c.district === district && c.category);
  expect(cells.length, 'the selected district has classified map cells').toBeGreaterThan(0);
  const expected = Object.fromEntries(cells.map(c => [`${c.lat},${c.lng}`, {
    color: CATEGORY[c.category].color,
    nowRate: c.nowRate.toFixed(1),
    preRate: c.preRate.toFixed(1),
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
        nowRate: popup.querySelector('.selected-rate')?.textContent.split('/')[0],
        preRate: popup.querySelector('.comparison-rate')?.textContent.split('/')[0],
      };
    });
    return markers;
  }), { message: `${dashboard}/${district}: map cells match the ${preset} window` }).toEqual(expected);

  for (const category of Object.keys(CATEGORY)) {
    await expect(page.locator(`#map-legend [data-cat="${category}"] .legend-count`))
      .toHaveText(String(cells.filter(c => c.category === category).length));
  }
  await expect(page.locator('#map-note')).toContainText(`${prettyMonth(span[0])}–${prettyMonth(span[1])}`);
  await expect(page.locator('#map-note')).toContainText(`${prettyMonth(earlier[0])}–${prettyMonth(earlier[1])}`);
  await expect(page.locator('#map + .coverage-notes')).toContainText(earlier[0] + '-01');
  expect(new URL(page.url()).searchParams.get('compare')).toBe(compare);
  await expect.poll(() => new URL(page.url()).searchParams.get('w'))
    .toBe(preset === 'lurie' && !compare ? null : span.join('_'));
}

// Exercise the same controls on both dashboards against each signal's monthly data.
export async function checkHotspotPeriods(page, map) {
  const panel = page.locator('#hotspot-periods');
  const comparison = id => panel.locator(`[data-compare="${id}"]`);
  const preset = id => panel.locator(`[data-preset="${id}"]`);
  const headlines = await page.locator('.scard__num').allTextContents();
  const band = page.locator('#chart .chart-window');
  const before = await band.getAttribute('width');
  await preset('6mo').click();
  await expect(page.locator('#scrubber-presets .is-active')).toHaveText('Last 6 mo');
  await expect(band).not.toHaveAttribute('width', before);
  for (const compare of ['previous', 'year']) {
    await comparison(compare).click();
    await expectMapWindow(page, { ...map, preset: '6mo', compare });
  }

  const editor = panel.locator('form');
  const apply = async (start, end) => {
    await editor.locator('[name=from]').selectOption(start);
    await editor.locator('[name=through]').selectOption(end);
    await editor.locator('[type=submit]').click();
  };
  await preset('custom').click();
  const url = page.url();
  await apply('2025-03', '2025-04');
  await expect(editor.getByRole('alert')).toContainText('three complete months');
  expect(page.url()).toBe(url);
  await apply('2025-03', '2025-06');
  await comparison('custom').click();
  await expect(editor.locator('option[value="2025-03"]')).toHaveCount(0);
  await apply('2023-08', '2024-01');
  const custom = { ...map, preset: 'custom', selected: ['2025-03', '2025-06'], compare: '2023-08_2024-01' };
  await expectMapWindow(page, custom);
  await expect(page.locator('#scrubber-label')).toContainText('Mar 2025–Jun 2025');
  await expect(page.locator('.scard__num')).toHaveText(headlines);
  await page.reload();
  await expectMapWindow(page, custom);
  await expect(comparison('custom')).toHaveAttribute('aria-pressed', 'true');
  await expect(preset('custom')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#scrubber-presets [data-preset="3mo"]').click();
  await expect(preset('3mo')).toHaveAttribute('aria-pressed', 'true');
  await expectMapWindow(page, { ...map, preset: '3mo', compare: custom.compare });
}
