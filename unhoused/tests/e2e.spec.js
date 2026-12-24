import { test, expect } from '../../tests/e2e-base.js';
import { mapRows, columnTotal } from '../../tests/map-counts.js';
import { expectCitywideLine } from '../../tests/chart-citywide.js';
import { expectMapWindow, checkHotspotPeriods } from '../../tests/map-window.js';
import { checkDistrictLinks } from '../../tests/district-links.js';

const DISTRICTS = ['northern', 'mission', 'tenderloin', 'central'];
const url = (d) => `/unhoused/index.html#${d}`;

// Scrolling to a popup can also trigger the adjacent recent-activity request.
test.beforeEach(async ({ page }) => { await stubDataSF(page); });

function trackErrors(page) {
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message));
  return errors;
}

test('four district pages: two success cards, one chart, HSOC dispatch block, map (no console errors)', async ({ page }) => {
  const errors = trackErrors(page);
  for (const d of DISTRICTS) {
    await page.goto(url(d), { waitUntil: 'networkidle' });
    await page.waitForTimeout(500);
    await expect(page.locator('.scard')).toHaveCount(2);                 // Encampments + 911
    await expect(page.locator('.scard__num').first()).not.toBeEmpty();
    await expect(page.locator('#chart > svg')).toBeVisible();            // single focused chart (legend swatches are nested)
    await expect(page.locator('#chart .chart-legend .cl-item').first()).toBeVisible();  // overlay-line legend
    await expect(page.locator('#chart-selector .seg')).toHaveCount(3);   // Aggregate · Encampment · 911
    await expect(page.locator('#hsoc-block .rb__num')).not.toBeEmpty();
    await expect(page.locator('.legend-item')).toHaveCount(3);
  }
  expect(errors, errors.join('\n')).toEqual([]);
});

test('HSOC compares dispatch records with combined 311 reports even when the encampment category falls', async ({ page }) => {
  // Pin the opposing Northern trends independently of future data refreshes.
  const agg = await (await page.request.get('/unhoused/data/aggregates.json')).json();
  const end = agg.months.indexOf(agg.latest_complete_month);
  function setYears(series, prior, current) {
    series.fill(0, end - 23, end + 1);
    series[end - 12] = prior;
    series[end] = current;
  }
  const { hsoc, encampment, encampment_only } = agg.signals;
  setYears(hsoc.series.Northern, 3597, 2910);
  setYears(encampment.series.Northern, 10137, 12810);
  setYears(encampment_only.series.Northern, 7982, 6422);
  setYears(hsoc.series_tod.night.Northern, 0, 3);
  setYears(encampment.series_tod.night.Northern, 1200, 1200);
  setYears(encampment_only.series_tod.night.Northern, 900, 600);
  await page.route('**/unhoused/data/aggregates.json', route => route.fulfill({ json: agg }));
  await page.goto(url('northern'));
  const block = page.locator('#hsoc-block');
  await expect(block.locator('h2')).toHaveText('Dispatch records routed through HSOC');
  const comparison = block.locator('.rb__comparison');
  await expect(comparison).toContainText('Dispatch records routed through HSOC fell 19%.');
  await expect(comparison).toContainText('Combined 311 encampment and unhoused reports increased 26%.');
  await page.locator('#chart-selector [data-f="encampment"]').click();
  await page.locator('#enc-only-toggle').click();
  await page.locator('#tod-controls [data-tod="day"]').click();
  await expect(comparison).toContainText('Dispatch records routed through HSOC rose from zero.');
  await expect(comparison).toContainText('Combined 311 encampment and unhoused reports held steady.');
  await expect(block).not.toContainText(/outreach response|encampments are rising|keeping pace|real improvement/i);
});

test('accessible chart name distinguishes combined, 311 and dispatch views citywide', async ({ page }) => {
  await page.goto(url('citywide'));
  const graph = page.locator('#chart > svg');
  await expect(graph).toHaveAccessibleName(/311 requests and dispatch records by month, Citywide, all hours/);
  const measure = page.locator('#chart-selector [data-f="encampment"]');
  await measure.press('Enter');
  await expect(measure).toBeFocused();
  await expect(measure).toHaveAttribute('aria-pressed', 'true');
  await expect(graph).toHaveAccessibleName(/^311 encampment and unhoused reports by month, Citywide/);
  await page.locator('#enc-only-toggle').click();
  await expect(graph).toHaveAccessibleName(/^Encampment only .* by month, Citywide/);
  await page.locator('#chart-selector [data-f="cfs_presence"]').click();
  await page.locator('#tod-controls [data-tod="day"]').click();
  await expect(graph).toHaveAccessibleName(/^Unhoused dispatch records by month, Citywide, night only/);
  await expect(page.locator('#chart .chart-legend')).toContainText('Monthly dispatch records');
});

test('citywide line follows the combined, encampment-only and dispatch counts and selected hours', async ({ page }) => {
  await page.goto(url('mission'));
  const agg = await (await page.request.get('/unhoused/data/aggregates.json')).json();
  const latest = agg.months.indexOf(agg.latest_complete_month);
  const calls = agg.groups.cfs_presence;
  const combined = area => agg.signals.encampment.series[area].map((v, i) => v + calls.series[area][i]);
  await expectCitywideLine(page, 'Mission', { Mission: combined('Mission'), Citywide: combined('Citywide') }, latest);
  await page.locator('#chart-selector [data-f="encampment"]').click();
  await page.locator('#enc-only-toggle').click();
  await expectCitywideLine(page, 'Mission', agg.signals.encampment_only.series, latest);
  await page.locator('#chart-selector [data-f="cfs_presence"]').click();
  await page.locator('#tod-controls [data-tod="day"]').click();
  await expectCitywideLine(page, 'Mission', calls.series_tod.night, latest, 'dispatch record');
});

test('#citywide opens a first-class citywide focus (cards, whole-city map, no recent-activity)', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto(url('citywide'), { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);

  await expect(page.locator('.app-header__eyebrow')).toHaveText(/·\s*Citywide\s*·/);
  await expect(page.locator('.scard')).toHaveCount(2);
  await expect(page.locator('.scard__num').first()).not.toBeEmpty();
  await expect(page.locator('#chart > svg')).toBeVisible();
  await expect(page.locator('#map path.leaflet-interactive').first()).toBeVisible();

  // CW-1: the "Citywide · …" context card is hidden here — the focused headline card already shows
  // this exact citywide number (it stays on single-district views as the macro backdrop).
  await expect(page.locator('#citywide-card')).toBeHidden();
  await expect(page.locator('#chart .line-citywide, .chart-scale-note, .citywide-scale')).toHaveCount(0);

  // Citywide isn't district-normalized — the map note says so, and the recent-activity map is hidden.
  await expect(page.locator('#map-note')).toContainText(/its own district/i);
  await expect(page.locator('#recent-activity')).toBeHidden();

  expect(errors, errors.join('\n')).toEqual([]);
});

test('headline footnotes open the matching counts at the bottom without replacing the district', async ({ page }) => {
  await page.goto('/unhoused/?w=2026-09_2026-11&compare=previous#mission');
  await expect(page.locator('.summary-footnotes a')).toHaveCount(2);
  await expect(page.locator('#summary-cards + .coverage-notes')).toHaveCount(0);
  const calls = page.locator('[data-signal="cfs_presence"] .year-tag');
  await expect(calls).toHaveCount(3);
  const both = await calls.first().getAttribute('title');
  await page.locator('#tod-controls [data-tod="night"]').click();
  await expect(calls.first()).not.toHaveAttribute('title', both);
  const before = page.url();
  for (const source of ['311', '911']) {
    const link = page.locator(`.summary-footnotes a[href="#counts-${source}"]`);
    const note = page.locator(`#methodology #counts-${source}`);
    await expect(note).toHaveJSProperty('open', false);
    await link.press('Enter');
    await expect(note).toHaveJSProperty('open', true);
    await expect(note.locator('summary')).toBeFocused();
    await expect(note.locator('summary')).toBeInViewport();
    await expect(note.locator('summary')).toContainText('day');
    await expect(note).toContainText('Mission');
    await expect(page).toHaveURL(before);
  }
});

test('chart selector switches focus; clicking a success card focuses it', async ({ page }) => {
  trackErrors(page);
  await page.goto(url('northern'), { waitUntil: 'networkidle' });
  // default focus = aggregate (assert on the stable data-f hook, not the display label)
  await expect(page.locator('#chart-selector .seg.is-active')).toHaveAttribute('data-f', 'aggregate');
  // click the Encampments card → focuses encampment + reveals the dedicated-only toggle
  await page.locator('.scard[data-focus="encampment"]').click();
  await page.waitForTimeout(200);
  await expect(page.locator('#chart-selector .seg.is-active')).toHaveAttribute('data-f', 'encampment');
  await expect(page.locator('#enc-only-wrap')).toBeVisible();
  // selector → 911 hides the encampment-only toggle
  await page.locator('#chart-selector .seg[data-f="cfs_presence"]').click();
  await page.waitForTimeout(200);
  await expect(page.locator('#enc-only-wrap')).toBeHidden();
});

test('encampment-only toggle re-renders the focused chart', async ({ page }) => {
  trackErrors(page);
  await page.goto(url('northern'), { waitUntil: 'networkidle' });
  await page.locator('#chart-selector .seg[data-f="encampment"]').click();
  await page.waitForTimeout(150);
  const before = await page.locator('#chart-note').textContent();
  await page.locator('#enc-only-toggle').click();
  await page.waitForTimeout(250);
  await expect(page.locator('#chart-note')).not.toHaveText(before);
});

test('shared chart links restore the selected series independently of the map', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/unhoused/?tod=day&sig=cfs_presence#mission');
  const graph = page.locator('#chart > svg');
  const toggle = page.locator('#enc-only-toggle');
  const select = key => page.locator(`#chart-selector [data-f="${key}"]`).click();
  await page.locator('.scard[data-focus="encampment"]').click();
  for (const [chart, label] of [
    ['encampment', /^311 encampment and unhoused reports/],
    ['encampment_only', /^Encampment only/],
    ['cfs_presence', /^Unhoused dispatch records/],
    [null, /^All reports/],
  ]) {
    if (chart === 'encampment_only') await toggle.click();
    else if (chart !== 'encampment') await select(chart || 'aggregate');
    const shared = new URL(page.url());
    expect(shared.searchParams.get('chart')).toBe(chart);
    await page.goto('about:blank');
    await page.goto(shared.href);
    await expect(graph).toHaveAccessibleName(label);
    await expect(graph).toHaveAccessibleName(/Mission district, day only/);
    await expect(page.locator('#map-controls .is-active')).toHaveAttribute('data-s', 'cfs_presence');
    await expect(toggle).toHaveJSProperty('checked', chart === 'encampment_only');
    if (chart === 'encampment_only') {
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    await expect(page.locator('#enc-only-wrap')).toBeVisible({ visible: !!chart?.startsWith('encampment') });
  }
});

test('same-tab district links refresh the unhoused dashboard and preserve history', async ({ page }) => {
  await checkDistrictLinks(page, 'unhoused');
});

test('a shared Central link preserves Night on the cards, chart, HSOC and hotspot map', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto(url('central'));
  const day = page.locator('#tod-controls [data-tod="day"]');
  const night = page.locator('#tod-controls [data-tod="night"]');
  const tag = page.locator('[data-signal="encampment"] .year-tag').last();
  const before = await tag.getAttribute('title');
  const historyLength = await page.evaluate(() => history.length);
  await day.click();
  await expect(tag).not.toHaveAttribute('title', before);
  const shared = page.url();
  expect(new URL(shared).searchParams.get('tod')).toBe('night');
  expect(new URL(shared).hash).toBe('#central');
  expect(await page.evaluate(() => history.length)).toBe(historyLength);
  const snapshot = () => page.locator('#summary-cards, #citywide-card, #hsoc-block, #chart .chart-bar')
    .evaluateAll(nodes => nodes.map(el => el.getAttribute('height') ?? el.textContent));
  const selected = await snapshot();
  const comparison = await tag.getAttribute('title');
  await page.goto('about:blank');
  await page.goto(shared);
  await expect(day).toHaveAttribute('aria-pressed', 'false');
  await expect(night).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.tod-filter__hint')).toContainText('showing night only');
  await expect(tag).toHaveAttribute('title', comparison);
  await expect(page.locator('#counts-311 summary').first()).toContainText('night');
  await expect(page.locator('wa-card:defined #chart > svg')).toBeVisible();
  expect(await snapshot()).toEqual(selected);
  await expectMapWindow(page, { dashboard: 'unhoused', signal: 'encampment', district: 'Central', preset: 'lurie', tod: 'night' });
  await night.click(); // The sole active period cannot be deselected.
  await expect(page).toHaveURL(shared);
  await day.click();
  await expect(page).toHaveURL(url('central'));
  await expect(tag).toHaveAttribute('title', before);
  expect(errors).toEqual([]);
});

test('Day, map hours and a pinned block survive together until split view clears both filters', async ({ page }) => {
  await page.goto(url('mission'));
  const params = () => new URL(page.url()).searchParams;
  await page.locator('#tod-controls [data-tod="night"]').click();
  await page.locator('#hotspot-periods [data-preset="3mo"]').click();
  await page.locator('#hotspot-periods [data-compare="previous"]').click();
  const map = { dashboard: 'unhoused', signal: 'encampment', district: 'Mission', preset: '3mo', compare: 'previous' };
  await expectMapWindow(page, { ...map, tod: 'day' });
  for (const hour of ['night', 'morning']) {
    await page.locator(`#map-tod-filter [data-tod="${hour}"]`).click();
  }
  const counts = await page.locator('.legend-count').allTextContents();
  await page.evaluate(() => {
    const layers = [];
    window.__map.eachLayer(layer => { if (layer instanceof window.L.CircleMarker) layers.push(layer); });
    layers[0].openPopup();
  });
  const table = page.locator('#map .leaflet-popup-content .block-rates');
  const rates = await table.innerText();
  const pinned = params().get('cl');
  expect(pinned).toBeTruthy();
  expect(params().get('tod')).toBe('day');
  expect(params().get('mapTod')).toBe('morning,night');
  await page.reload();
  await expect(table).toHaveText(rates, { useInnerText: true });
  expect(params().get('cl')).toBe(pinned);
  await expect(page.locator('#tod-controls .is-active')).toHaveAttribute('data-tod', 'day');
  await expect(page.locator('#map-tod-filter [aria-pressed="true"]')).toHaveText(['Morning 6am–noon', 'Late night 10pm–6am']);
  await expect(page.locator('.legend-count')).toHaveText(counts);
  await page.evaluate(() => window.__map.closePopup());
  await expect(page).not.toHaveURL(/[?&]cl=/);
  expect(params().get('tod')).toBe('day');
  expect(params().get('mapTod')).toBe('morning,night');
  await page.locator('#map-tod-filter [data-tod-all]').click();
  expect(params().has('mapTod')).toBe(false);
  await expectMapWindow(page, { ...map, tod: 'day' });
  await page.locator('#map-tod-filter [data-tod="night"]').click();
  await page.locator('#map-view-toggle [data-v="split"]').click();
  expect(params().has('tod')).toBe(false);
  expect(params().has('mapTod')).toBe(false);
  expect(params().get('compare')).toBe('previous');
  await expect(page.locator('#tod-controls [aria-pressed="true"]')).toHaveCount(2);
  await expect(page.locator('#map-tod-filter .is-active')).toHaveText('All');
});

test('unknown time filters fall back to both periods and no map override', async ({ page }) => {
  await page.goto('/unhoused/?tod=late&mapTod=night,constructor&sig=cfs_presence&chart=constructor#citywide');
  await expect(page.locator('#chart-selector .is-active')).toHaveAttribute('data-f', 'aggregate');
  await expect(page.locator('#tod-controls [aria-pressed="true"]')).toHaveCount(2);
  await expect(page.locator('#map-tod-filter .is-active')).toHaveText('All');
  await expect(page.locator('#map-controls .is-active')).toHaveAttribute('data-s','cfs_presence');
  await expect(page.locator('.legend-count')).toHaveCount(3);
  await page.locator('#tod-controls [data-tod="day"]').click();
  expect(new URL(page.url()).searchParams.get('tod')).toBe('night');
  await page.reload();
  await expect(page.locator('#tod-controls [data-tod="day"]')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#tod-controls [data-tod="night"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#map-controls .is-active')).toHaveAttribute('data-s', 'cfs_presence');
  expect(new URL(page.url()).searchParams.has('mapTod')).toBe(false);
});

test('transition map signal toggle (encampment / 911) works', async ({ page }) => {
  trackErrors(page);
  await page.goto(url('mission'), { waitUntil: 'networkidle' });
  await page.locator('#map-controls .seg[data-s="cfs_presence"]').click();
  await page.waitForTimeout(400);
  await expect(page.locator('#map-controls .seg.is-active')).toHaveText('Unhoused dispatch records');
  await page.locator('#hotspot-periods [data-preset="3mo"]').click();
  await page.locator('[data-compare="previous"]').click();
  await page.reload();
  await expect(page.locator('#map-controls .seg.is-active')).toHaveText('Unhoused dispatch records');
  await expectMapWindow(page, { dashboard: 'unhoused', signal: 'cfs_presence', district: 'Mission', preset: '3mo', compare: 'previous' });
  await expect(page.locator('#map path.leaflet-interactive').first()).toBeVisible();
});

test('map time-of-day filter: chips reclassify the map (granular buckets), multi-select, and reset', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto(url('northern'), { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);

  // All + the 4 granular buckets render; "All" is active by default.
  await expect(page.locator('#map-tod-filter .map-tod-chip')).toHaveCount(5);
  await expect(page.locator('#map-tod-filter .map-tod-chip.is-active')).toHaveText('All');

  const counts = async () => (await page.locator('#map-legend .legend-count').allTextContents()).join('/');
  const all = await counts();

  // A single bucket re-classifies off the baked monthly_tod arrays → different legend counts.
  await page.locator('.map-tod-chip[data-tod="morning"]').click();
  await page.waitForTimeout(400);
  await expect(page.locator('#map-tod-filter .map-tod-chip.is-active')).toHaveText('Morning 6am–noon');
  expect(await counts()).not.toBe(all);

  // Multi-select: adding a second bucket keeps both active (no error, still classifies).
  await page.locator('.map-tod-chip[data-tod="night"]').click();
  await page.waitForTimeout(400);
  await expect(page.locator('#map-tod-filter .map-tod-chip.is-active')).toHaveCount(2);

  // "All" clears the filter and restores the unfiltered classification.
  await page.locator('.map-tod-chip[data-tod-all]').click();
  await page.waitForTimeout(400);
  await expect(page.locator('#map-tod-filter .map-tod-chip.is-active')).toHaveText('All');
  expect(await counts()).toBe(all);

  expect(errors, errors.join('\n')).toEqual([]);
});

test('block popup compares unequal periods and keeps its details when zoomed in', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/unhoused/?w=2026-09_2026-11#mission', { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  // click a classified block cell → sparkline popup + a report breakdown button
  await page.locator('#map path.leaflet-interactive[fill]:not([fill="none"])').first().click({ force: true });
  await page.waitForTimeout(300);
  await expect(page.locator('.leaflet-popup-content .spark')).toBeVisible();
  const plot = page.locator('#map .spark');
  await expect(plot.locator('circle.series-selected')).toHaveCount(3);
  await expect(plot.locator('circle.series-comparison')).toHaveCount(24);
  const rows = await mapRows(page, '#map .map-download');
  expect(rows).toHaveLength(27);
  const totals = await page.locator('#map .block-rates tbody td:first-of-type').allTextContents();
  expect(['Selected', 'Earlier'].map(label =>
    columnTotal(rows.filter(row => row.includes('"' + label + '"')), -3)
  )).toEqual(totals.map(s => Number(s.replaceAll(',', ''))));
  await expect(page.locator('#map .block-change')).toHaveText(
    /^The monthly average .+ at this location .+ across Mission district\.$/);
  const ends = await plot.locator('polyline').evaluateAll(lines =>
    lines.map(line => Array.from(line.points, p => p.x)));
  expect(ends[0]).toEqual(ends[1].slice(0, 3)); // same month spacing, no invented zeros
  // grab this cell's coords (so we can zoom onto it and confirm cells aren't culled/swapped)
  const cellBtn = page.locator('.cell-details-btn');
  const lat = parseFloat(await cellBtn.getAttribute('data-lat'));
  const lng = parseFloat(await cellBtn.getAttribute('data-lng'));
  // The button lazy-loads the per-report markers dataset and renders the incident-type breakdown
  await cellBtn.click();
  await expect(page.locator('.cell-details__header')).toBeVisible();
  await expect(page.locator('.cell-details .breakdown-row, .cell-details__empty').first()).toBeVisible();
  await page.keyboard.press('Escape');
  // zooming past the OLD threshold (17) onto a cell keeps the CELLS — no swap to markers, no hint/overlay
  await page.evaluate(([la, ln]) => window.__map.setView([la, ln], 18), [lat, lng]);
  await page.waitForTimeout(800);
  await expect(page.locator('#map path.leaflet-interactive[fill]:not([fill="none"])').first()).toBeVisible();
  await expect(page.locator('.map-hint')).toHaveCount(0);
  await expect(page.locator('.marker-overlay')).toHaveCount(0);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('clicking a block cell pins its popup, deep-links the URL (replaceState, no history spam), and a shared link restores it', async ({ page }) => {
  trackErrors(page);
  await page.goto(url('mission'), { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  const histBefore = await page.evaluate(() => history.length);
  // click a classified block cell (zoomed-out view) → sparkline popup + a cell id in the URL
  await page.locator('#map path.leaflet-interactive[fill]:not([fill="none"])').first().click({ force: true });
  await page.waitForTimeout(300);
  await expect(page.locator('.leaflet-popup-content .spark')).toBeVisible();
  await expect(page.locator('.leaflet-popup-content .cell-loc')).toBeVisible();   // intersection/address label
  await expect(page).toHaveURL(/[?&]cl=/);
  // replaceState, not pushState — opening cell popups must not grow the back stack
  expect(await page.evaluate(() => history.length)).toBe(histBefore);
  const shared = page.url();
  // a fresh load of the shared URL re-opens the same cell popup
  await page.goto(shared, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1400);
  await expect(page.locator('.leaflet-popup-content .spark')).toBeVisible();
  // closing the popup cleans the map params off the URL
  await page.evaluate(() => window.__map.closePopup());
  await page.waitForTimeout(300);
  await expect(page).not.toHaveURL(/[?&]cl=/);
});

test('time scrubber: presets render, default is Since Lurie, switching reclassifies the map', async ({ page }) => {
  const errors = trackErrors(page);
  const map = { dashboard: 'unhoused', signal: 'encampment', district: 'Mission' };
  await page.goto(url('mission'), { waitUntil: 'networkidle' });
  await expect(page.locator('#scrubber-presets .seg')).toHaveCount(4);
  await expect(page.locator('#scrubber-presets .seg.is-active')).toHaveText('Since Lurie');
  await expect(page.locator('#citywide-card .chip')).toHaveCount(3);
  await expect(page.locator('.scard').first().locator('.chip')).toHaveCount(3);
  await expect(page.locator('#chart svg .chart-window')).toBeVisible();
  await expectMapWindow(page, { ...map, preset: 'lurie' });
  await page.locator('#scrubber-presets button[data-preset="3mo"]').click();
  await expect(page.locator('#scrubber-presets .seg.is-active')).toHaveText('Last 3 mo');
  await expectMapWindow(page, { ...map, preset: '3mo' });
  expect(errors, errors.join('\n')).toEqual([]);
});

test('footnotes explain district assignment and label the 311, 911 and HSOC queries', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto(url('northern'), { waitUntil: 'networkidle' });
  const meth = page.locator('#methodology-body');
  await expect(meth.getByRole('heading', { name: /assigned to the 2026 police districts/ })).toBeVisible();
  await expect(meth).toContainText('outside all ten districts');
  await expect(meth).toContainText('count those records twice');
  await expect(meth).toContainText('Needles');
  await expect(meth).toContainText('human');
  const links = meth.locator('.query-links a');
  await expect(links).toHaveCount(6);
  const query = async label => new URL(await links.filter({ hasText: label }).getAttribute('href')).searchParams.get('$query');
  const enc = "service_name IN ('Encampment','Encampments')";
  const requests = "service_name='General Request' AND lower(service_subtype) LIKE '%homeless%'";
  expect(await query('both 311 categories')).toContain(`${enc} OR (${requests})`);
  expect(await query('Monthly encampment reports')).toContain(`WHERE (${enc})`);
  expect(await query('Monthly homelessness-related requests')).toContain(`WHERE (${requests})`);
  expect(await query('Homeless Complaint')).toContain("call_type_final_desc = 'HOMELESS COMPLAINT'");
  expect(await query('Sit/Lie Enforcement')).toContain("call_type_final_desc = 'SIT/LIE ENFORCEMENT'");
  expect(await query('HSOC')).toContain("onview_flag='HSOC'");

  const before = page.url();
  await page.locator('#enc-why').click();
  await page.locator('#enc-footnote a[href="#queries-311"]').press('Enter');
  await expect(meth.locator('#queries-311')).toBeFocused();
  await expect(meth.locator('#queries-311')).toBeInViewport();
  await expect(page).toHaveURL(before);
  const sizes = await page.locator('#methodology :is(p, li, a, summary), .app-footer a, #enc-footnote p')
    .evaluateAll(nodes => [...new Set(nodes.map(node => getComputedStyle(node).fontSize))]);
  expect(sizes).toHaveLength(1);
  expect(errors, errors.join('\n')).toEqual([]);
});

// Regression guard for the popup-close bug: clicking the in-popup button (and the tod
// chips) must not propagate to the map (Leaflet's closePopupOnClick would otherwise close it). Also
// asserts the popup actually WIDENS — a CSS-only max-width approach left it cramped (~230px).
test('View reports by time of day opens five filters and keeps the popup open while filtering', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto(url('mission'), { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);

  const markers = page.locator('#map path.leaflet-interactive');
  const n = Math.min(await markers.count(), 12);
  let opened = false;
  for (let i = 0; i < n && !opened; i++) {
    await markers.nth(i).click({ force: true });
    await page.waitForTimeout(250);
    if (await page.locator('.leaflet-popup .cell-details-btn').count()) { opened = true; break; }
    await page.mouse.click(3, 3);
    await page.waitForTimeout(120);
  }
  expect(opened, 'found a cell popup with a report breakdown button').toBe(true);

  await page.locator('.leaflet-popup').getByRole('button', { name: 'View reports by time of day', exact: true }).click();
  await page.waitForTimeout(400);
  await expect(page.locator('.leaflet-popup')).toBeVisible();
  await expect(page.locator('.leaflet-popup .cell-details:not([hidden])')).toBeVisible();
  await expect(page.locator('.leaflet-popup .tod-chip')).toHaveCount(5);

  const w = await page.locator('.leaflet-popup-content').first().evaluate(el => el.offsetWidth);
  expect(w, `expanded popup width ${w}px (should widen well past the ~230px default)`).toBeGreaterThan(300);

  await page.locator('.leaflet-popup .tod-chip[data-tod="morning"]').click();
  await page.waitForTimeout(250);
  await expect(page.locator('.leaflet-popup')).toBeVisible();
  await expect(page.locator('.leaflet-popup .tod-chip[data-tod="morning"]')).toHaveClass(/is-active/);

  expect(errors, errors.join('\n')).toEqual([]);
});

// ── Recent-activity section (evergreen live DataSF query) — network STUBBED (offline CI). Two
// signals: encampment (311, vw6y-z8j6, default) + Unhoused dispatch records (CFS, 2zdj-bwza). ──
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const UDIR = dirname(fileURLToPath(import.meta.url));
const RA_ENC = JSON.parse(readFileSync(join(UDIR, 'fixtures', 'recent-encampment.json'), 'utf8'));
const RA_PRES = JSON.parse(readFileSync(join(UDIR, 'fixtures', 'recent-presence.json'), 'utf8'));

async function stubDataSF(page, { fail = false } = {}) {
  await page.route('**/data.sf.gov/**', (route) => {
    if (fail) return route.abort();
    const u = decodeURIComponent(route.request().url());
    const rows = u.includes('vw6y-z8j6') ? RA_ENC : RA_PRES;    // dataset id picks the fixture
    if (u.includes('max(')) {
      const col = u.includes('vw6y-z8j6') ? 'requested_datetime' : 'received_datetime';
      const mx = rows.map(r => r[col]).sort().at(-1);
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify([{ mx }]) });
    }
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify(rows) });
  });
}
async function revealRecent(page) {
  await page.locator('#recent-activity').scrollIntoViewIfNeeded();
  await page.waitForFunction(() => document.querySelectorAll('#ra-hours .ra-bar').length > 0, null, { timeout: 15000 });
}

test('recent-activity: renders (stubbed); signal picker switches encampment ↔ Unhoused dispatch records', async ({ page }) => {
  const errors = trackErrors(page);
  await stubDataSF(page);
  await page.goto(url('tenderloin'), { waitUntil: 'networkidle' });
  await revealRecent(page);

  await expect(page.locator('#ra-body')).toBeVisible();
  await expect(page.locator('#ra-hours .ra-bar')).toHaveCount(24);
  await expect(page.locator('#ra-map path.leaflet-interactive').first()).toBeVisible();
  await expect(page.locator('#ra-signal .seg')).toHaveCount(2);
  // assert on the stable test-sig-<key> hook, not the display chip (which gets reworded)
  await expect(page.locator('#ra-signal .seg.is-active')).toHaveClass(/test-sig-encampment/);
  await expect(page.locator('#ra-note')).toContainText('encampment');
  const count = page.locator('#ra-note .ra-count');
  const source = page.getByRole('link', { name: /View source rows before district and hour filters/ });
  await expect(count).toHaveText('6 reports');
  await page.locator('#ra-hours .ra-bar[data-hour="8"]').click();
  await expect(count).toHaveText('1 of 6 reports between 8 and 9 a.m.');
  await expect(page.locator('#ra-map .ra-hex')).toHaveCount(1);
  const requestQuery = new URL(await source.getAttribute('href')).searchParams.get('$where');
  expect(requestQuery).toContain("requested_datetime >= '2026-06-16T09:05:00.000' AND requested_datetime <= '2026-07-14T09:05:00.000'");

  // switch to the dispatch signal (different dataset)
  await page.locator('#ra-signal .seg.test-sig-cfs_presence').click();
  await expect(page.locator('#ra-signal .seg.is-active')).toHaveClass(/test-sig-cfs_presence/);
  await expect(page.locator('#ra-note')).toContainText('Unhoused dispatch records');
  await expect(page.locator('#ra-hours .ra-bar')).toHaveCount(24);
  await expect(count).toHaveText('0 of 4 dispatch records between 8 and 9 a.m.');
  await expect(page.locator('#ra-map .ra-hex')).toHaveCount(0);
  const dispatchQuery = new URL(await source.getAttribute('href')).searchParams.get('$where');
  expect(dispatchQuery).toContain("received_datetime >= '2026-06-16T13:05:00.000' AND received_datetime <= '2026-07-14T13:05:00.000'");

  await page.locator('.ra-clear').click();
  await expect(count).toHaveText('4 dispatch records');
  await page.locator('#ra-hours .ra-bar[data-hour="13"]').click();
  await expect(count).toHaveText('1 of 4 dispatch records between 1 and 2 p.m.');
  await expect(page.locator('#ra-map .ra-hex')).toHaveCount(1);
  await expect(page.locator('.ra-clear')).toBeVisible();

  expect(errors, errors.join('\n')).toEqual([]);
});

test('recent-activity: DataSF failure shows a graceful message and hides the body', async ({ page }) => {
  await stubDataSF(page, { fail: true });
  await page.goto(url('mission'), { waitUntil: 'networkidle' });
  await page.locator('#recent-activity').scrollIntoViewIfNeeded();
  await expect(page.locator('#ra-status.ra-status--error')).toBeVisible();
  await expect(page.locator('#ra-body')).toBeHidden();
});

test('location breakdown tracks the selected metric, districts and map hour filters', async ({page}) => {
  await page.goto('/unhoused/index.html#tenderloin');
  const coverage = page.locator('#chart-note + .coverage-notes details');
  await page.locator('#chart-selector [data-f="encampment"]').click();
  await page.locator('#enc-only-toggle').click();
  await coverage.locator('summary').click();
  await expect(coverage).toContainText('Tenderloin');
  await expect(coverage).toContainText('encampment only');
  const query = async host => new URL(await host.locator('a').first().getAttribute('href')).searchParams.get('$query');
  expect(await query(coverage)).not.toMatch(/General Request|police_district|computed_region/);
  await page.locator('.map-tod-chip[data-tod="morning"]').click();
  const map = page.locator('#map + .coverage-notes details');
  await expect(map.locator('summary')).toContainText('morning');
  const meta = await (await page.request.get('/unhoused/data/transitions/_meta.json')).json();
  const morning = meta.signals.encampment.district_monthly_tod.morning.Tenderloin;
  const rate = (a, b) => {
    const rows = morning.slice(meta.months.indexOf(a), meta.months.indexOf(b) + 1);
    return (rows.reduce((s,n) => s + n, 0) / rows.length).toFixed(1) + '/mo';
  };
  const agg = await (await page.request.get('/unhoused/data/aggregates.json')).json();
  await expect(map.locator('.hotspot-comparison td small')).toHaveText([
    rate(...meta.pre_window), rate(meta.lurie_month, agg.latest_complete_month),
  ]);
  await expect(map.locator('li')).toHaveCount(2);
  expect(await query(map)).toMatch(/date_extract_hh.*>= 6.*< 12/);
  expect(await query(map)).toContain('General Request');
});

test('hotspot dates and comparisons update the map, chart and shared link together', async ({ page }) => {
  await page.goto(url('mission'), { waitUntil: 'networkidle' });
  await checkHotspotPeriods(page, { dashboard: 'unhoused', signal: 'encampment', district: 'Mission' });
});

test('a shared late-night map overrides the Day filter in the popup breakdown', async ({ page }) => {
  await page.goto('/unhoused/?tod=day&mapTod=night&z=14&ll=37.78227,-122.42575&sig=encampment&cl=NORTHERN%2F37.782%2F-122.426#northern');
  await page.locator('#map .cell-details-btn').click();
  await expect(page.locator('#map .cell-details__filter')).toContainText('Late night');
  await expect(page.locator('#map .cell-details__filter')).toContainText('10pm–6am');
  const reports = await page.locator('#map .leaflet-popup table tbody tr').first().locator('td').first().innerText();
  await expect(page.locator('#map .cell-details__header')).toContainText('· ' + reports.trim() + ' source-located reports');
});

test('search finds a reported intersection in the active Mission grid', async ({ page }) => {
  await page.goto('/unhoused/#mission');
  const input = page.locator('#map-search .map-search-input');
  await input.fill('16th & Mission');
  await input.press('Enter');
  await expect(page.locator('#map .leaflet-popup .cell-details-btn')).toBeVisible();
  expect(new URL(page.url()).searchParams.get('cl')).toBe('MISSION/37.765/-122.42');
});
