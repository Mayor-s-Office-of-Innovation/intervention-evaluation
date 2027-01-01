import { test, expect } from '../../tests/e2e-base.js';

// The stop card embeds a Mapillary iframe when data/mapillary.json has an image for the stop. The live
// viewer streams tiles indefinitely (networkidle never settles) and logs permissions warnings, so every
// test serves an empty page in its place — the tests are about our page, not theirs.
async function stubMapillary(page) {
  await page.route('**/*.mapillary.com/**', r => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>stub</title>' }));
}

function trackErrors(page) {
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message));
  return errors;
}

test('missing boardings stay distinct from a reported zero and annotated counts', async ({ page }) => {
  await stubMapillary(page);
  const fact = page.locator('#stop-card .fact').filter({ hasText: 'Boardings / day' });
  await page.goto('/stops/?stop=5535');
  await expect(fact.locator('.fact__v')).toHaveText('not available');
  await expect(fact).toHaveClass(/fact--na/);
  await expect(fact.locator('.fact__s')).toContainText('no boarding count');
  await page.goto('/stops/?stop=5694');
  await expect(fact.locator('.fact__v')).toHaveText('5 (non-acc. stop)');
  await page.route('**/data/concern.json', async route => {
    const data = await (await route.fetch()).json();
    data.rows.find(row => row.id === '5535').boardings = 0;
    await route.fulfill({ json: data });
  });
  await page.goto('/stops/?stop=5535');
  await expect(fact.locator('.fact__v')).toHaveText('0');
  await expect(fact).not.toHaveClass(/fact--na/);
});

test('a missing accessibility flag is distinct from both Yes and No', async ({ page }) => {
  await stubMapillary(page);
  const fact = page.locator('#stop-card .fact').filter({ hasText: 'Accessible' });
  // Exercise each state even when the next stop inventory has no missing flags.
  const flags = new Map([['8165', null], ['3522', false], ['7301', true]]);
  await page.route('**/data/stops.json', async route => {
    const data = await (await route.fetch()).json();
    for (const stop of data.stops) if (flags.has(stop.id)) stop.accessible = flags.get(stop.id);
    await route.fulfill({ json: data });
  });
  for (const [id, label] of [['8165', 'Not available'], ['3522', 'No'], ['7301', 'Yes']]) {
    await page.goto('/stops/?stop=' + id);
    await expect(fact.locator('.fact__v')).toHaveText(label);
    expect(await fact.evaluate(el => el.classList.contains('fact--na'))).toBe(flags.get(id) == null);
  }
});

test('landing: map, concern table, citywide table render (no console errors)', async ({ page }) => {
  const errors = trackErrors(page);
  await stubMapillary(page);
  await page.goto('/stops/index.html', { waitUntil: 'networkidle' });
  await expect(page.locator('#data-asof')).toContainText('Data through');
  await expect(page.locator('#map .leaflet-container, #map.leaflet-container')).toHaveCount(1);
  // Concern-list table: hidden in the default public build, shown only for a --full build.
  const detail = (await (await page.request.get('/stops/data/concern.json')).json()).detail === true;
  await expect(page.locator('#concern-block')).toBeVisible({ visible: detail });
  if (detail) expect(await page.locator('#concern-table tbody tr').count()).toBeGreaterThan(20);
  await expect(page.locator('#citywide-table tbody tr').first()).toBeVisible();
  await expect(page.locator('#stop-card')).toBeHidden();
  await expect(page.locator('#colour-by input[type=checkbox]')).toHaveCount(4);
  await expect(page.locator('#colour-by input[type=checkbox]:checked')).toHaveCount(4);
  // Wedge glyphs: zoomed in, a dot carries one wedge per present signal (fixed quadrant), so stops with
  // several elevated signals are visibly different from single-signal stops; zoomed out, plain dots.
  const wedgeCounts = (minWedges, quadrant) => page.evaluate(([n, q]) => {
    let hits = 0;
    window.__stopsMap.eachLayer(l => {
      const w = l.options.wedges; if (!w) return;
      if (q != null ? w[q] > 0 : w.filter(x => x > 0).length >= n) hits++;
    });
    return hits;
  }, [minWedges, quadrant]);
  await page.evaluate(() => { window.__stopsMap.setView([37.783, -122.415], 15, { animate: false }); });
  expect(await wedgeCounts(2)).toBeGreaterThan(0);          // some multi-issue stops render ≥2 wedges
  expect(await wedgeCounts(0, 0)).toBeGreaterThan(0);       // encampment quadrant in use
  await expect(page.locator('#glyph-key')).toContainText('one fixed quadrant');
  await page.locator('#colour-by input[value=encampment]').uncheck();
  await expect(page.locator('#colour-by input[type=checkbox]:checked')).toHaveCount(3);
  expect(await wedgeCounts(0, 0)).toBe(0);                  // unchecking a signal empties its quadrant
  await page.evaluate(() => { window.__stopsMap.setZoom(12, { animate: false }); });
  expect(await wedgeCounts(1)).toBe(0);                     // below the glyph zoom, no wedges at all
  await expect(page.locator('#show-concern')).toBeChecked();
  await page.locator('#show-concern').uncheck();
  await expect(page.locator('#show-concern')).not.toBeChecked();
  await page.locator('#streets-first').check();
  await expect(page.locator('#map .osm-tiles')).toBeAttached();          // OSM base swapped in
  await page.locator('#streets-first').uncheck();
  await expect(page.locator('#map .osm-tiles')).toHaveCount(0);

  // Citywide concentration toggle: defaults to encampment only, recomputes curve + table on change.
  await expect(page.locator('#citywide-signals input[type=checkbox]')).toHaveCount(4);
  await expect(page.locator('#citywide-signals input[type=checkbox]:checked')).toHaveCount(1);
  await expect(page.locator('#citywide-signals input[value=encampment]')).toBeChecked();
  await expect(page.locator('#citywide-meta')).toContainText('Each 311 case goes to one stop');
  await expect(page.locator('#citywide-curve')).toContainText('of selected reports');
  const encBody = await page.locator('#citywide-table tbody').textContent();
  // Adding dispatch leaves the 311 ranking intact.
  await page.locator('#citywide-signals input[value=cfs_drug]').check();
  await expect(page.locator('#citywide-signals input[type=checkbox]:checked')).toHaveCount(2);
  await expect(page.locator('#citywide-meta')).toContainText('intersection');
  await expect(page.locator('#citywide-table tbody')).toHaveText(encBody);
  const { stops } = await (await page.request.get('/stops/data/stops.json')).json();
  const corners = new Map(stops.filter(s => s.shelter && s.intersection).map(s => [s.intersection, s.t12.cfs_drug]));
  const total = [...corners.values()].reduce((a,b) => a+b, 0);
  await expect(page.locator('#citywide-results')).toContainText(total.toLocaleString('en-US') + ' dispatch records');
  const names = await page.locator('#dispatch-table tbody td:nth-child(2)').allTextContents();
  expect(new Set(names).size).toBe(25);
  await expect(page.locator('#methodology a[href*="data.sf.gov/resource"]')).toHaveCount(4);
  // Unchecking everything shows the prompt and empties the curve.
  await page.locator('#citywide-signals input[value=encampment]').uncheck();
  await page.locator('#citywide-signals input[value=cfs_drug]').uncheck();
  await expect(page.locator('#citywide-meta')).toContainText('No signal selected');
  await page.locator('#citywide-signals input[value=encampment]').check();
  expect(errors.filter(e => !/webawesome|favicon/i.test(e)), errors.join('\n')).toEqual([]);
});

test('?stop=<id> deep link opens the card with four signals, alternatives, and the basis block for a listed stop', async ({ page }) => {
  const errors = trackErrors(page);
  await stubMapillary(page);
  await page.goto('/stops/index.html?stop=7301', { waitUntil: 'domcontentloaded' });   // O'Farrell & Taylor — on the list
  const card = page.locator('#stop-card');
  await expect(card).toBeVisible();
  await expect(card.locator('h2')).toContainText("O'Farrell");
  await expect(card.locator('.sig')).toHaveCount(4);
  await expect(card.locator('.sig .spark')).toHaveCount(4);
  // The overlay ships in PUBLIC form by default (stop identities only); the basis block / removal flag
  // appear only when data/concern.json was built with --full. Assert whichever mode the data is in.
  const detail = (await (await page.request.get('/stops/data/concern.json')).json()).detail === true;
  await expect(card.locator('.basis')).toHaveCount(detail ? 1 : 0);
  await expect(card.locator('.pill--pin')).toContainText('On the concern list');
  if (!detail) await expect(card.locator('.pill--pin')).not.toContainText('removal requested');
  await expect(card.locator('.alts li').first()).toContainText('38');
  await expect(page.locator('#concern-block')).toBeVisible({ visible: detail });
  // The 311 radius check is separate from the assigned count.
  await expect(card.locator('a[href*="data.sf.gov/resource"]')).toHaveCount(8);
  await expect(card.locator('.sig a.sig__n')).toHaveCount(2);
  await expect(card.getByText(/All cases within 25 m/)).toHaveCount(2);
  const totalHref = await card.locator('.sig a.sig__n').first().getAttribute('href');
  expect(decodeURIComponent(totalHref)).toContain('SELECT count(*) AS reports');
  expect(decodeURIComponent(totalHref)).not.toContain('GROUP BY');
  await expect(card.locator('.photo__frame')).toHaveCount(1);          // Mapillary embed present for a resolved stop (stubbed)
  await expect(page.locator('#map .halo-label')).toContainText("O'Farrell");   // selection halo + name label on the map
  expect(errors.filter(e => !/webawesome|favicon/i.test(e)), errors.join('\n')).toEqual([]);
});

test('search by 5-digit public id and by street words opens a card; unlisted stop has no basis block', async ({ page }) => {
  await stubMapillary(page);
  await page.goto('/stops/index.html', { waitUntil: 'networkidle' });
  await page.fill('#stop-search', '15667');           // Market & Castro EB (1 + 5667)
  await page.keyboard.press('Enter');
  await expect(page.locator('#stop-card h2')).toContainText('Castro');
  await expect(page.locator('#stop-card .basis')).toHaveCount(0);
  await page.fill('#stop-search', 'turk jones');
  await expect(page.locator('#search-results li').first()).toBeVisible();
  await page.locator('#search-results li').first().click();
  await expect(page.locator('#stop-card h2')).toContainText('Turk');
  expect(page.url()).toMatch(/\?stop=\d+/);
});

test('an unmatched dispatch intersection has no fake zero or empty source link', async ({ page }) => {
  await stubMapillary(page);
  const { stops } = await (await page.request.get('/stops/data/stops.json')).json();
  const stop = stops.find(s => s.intersection === null);
  await page.goto('/stops/?stop=' + stop.id);
  const signals = page.locator('#stop-card .sig');
  await expect(signals.locator('.sig__na')).toHaveCount(2);
  await expect(signals.locator('a[href*="2zdj-bwza"]')).toHaveCount(0);
  await expect(signals.locator('svg')).toHaveCount(2);
});

test('Muni rankings sort by keyboard with persistent focus, correct arrows and an announced direction', async ({ page }) => {
  await stubMapillary(page);
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/stops/');
  await page.locator('#citywide-signals [value=cfs_presence]').check();
  for (const id of ['citywide', 'dispatch']) {
    const table = page.locator(`#${id}-table`);
    await expect(table).toHaveAccessibleName(/\S/);
    const active = table.locator('th[aria-sort]');
    const months = table.getByRole('button', { name: 'Sort by count in the last 12 months' });
    await expect(active).toHaveAttribute('aria-sort', 'descending');
    await expect(active).toContainText('▾');
    const counts = async () => (await table.locator('tbody td:nth-child(4)').allTextContents())
      .map(n => Number(n.replaceAll(',', '')));
    const initial = await counts();
    expect(initial[0]).toBeGreaterThan(initial.at(-1));
    await months.press('Enter');
    await expect(months).toBeFocused();
    await expect(active).toHaveAttribute('aria-sort', 'ascending');
    await expect(active).toContainText('▴');
    await expect(page.getByRole('status')).toHaveText('Sorted by count in the last 12 months, ascending.');
    expect(await counts()).toEqual([...initial].reverse());
    await page.keyboard.press('Space');
    await expect(months).toBeFocused();
    await expect(active).toHaveAttribute('aria-sort', 'descending');
    expect(await counts()).toEqual(initial);
    await page.keyboard.press('Tab');
    const next = table.getByRole('button', { name: 'Sort by count since 2023' });
    await expect(next).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(active).toHaveCount(1);
    await expect(active).toContainText('Since 2023');
    await expect(months).not.toContainText('▾');
    await next.click();
    await expect(active).toHaveAttribute('aria-sort', 'ascending');
    await page.keyboard.press('Tab');
    const last = table.getByRole('button', { name: 'Sort by Months active' });
    await expect(last).toBeFocused();
    // Scroll offsets round to whole pixels. Button widths can be fractional.
    await expect(last).toBeInViewport({ ratio: .995 });
    await page.keyboard.press('Enter');
    await expect(last).toBeInViewport({ ratio: .995 });
  }
});
