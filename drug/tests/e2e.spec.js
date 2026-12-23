import { test, expect } from '../../tests/e2e-base.js';
import { expectMapWindow, checkHotspotPeriods } from '../../tests/map-window.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const DRUG = join(dirname(fileURLToPath(import.meta.url)), '..');
const AGG = JSON.parse(readFileSync(join(DRUG, 'data', 'aggregates.json'), 'utf8'));
const url = (d) => `/drug/index.html#${d}`;

// Scrolling to a popup can also trigger the adjacent recent-activity request.
test.beforeEach(async ({ page }) => { await stubDataSF(page); });

function trackErrors(page) {
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message));
  return errors;
}

// Guard: this suite must run against the DRUG dashboard. A mis-pointed config (the old bug — it
// pointed at /unhoused) now fails loudly here instead of silently testing the wrong page.
test('is the drug dashboard (guard against a mis-pointed config)', async ({ page }) => {
  await page.goto(url('northern'), { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveTitle(/Drug/i);
  await expect(page.locator('#chart-selector')).toContainText('Dealer arrests');
});

test('headline cards, citywide card, scrubber, chart, map render (no console errors)', async ({ page }) => {
  const errors = trackErrors(page);
  for (const d of ['northern', 'mission', 'central', 'tenderloin']) {
    await page.goto(url(d), { waitUntil: 'networkidle' });
    await page.waitForTimeout(400);
    await expect(page.locator('.scard')).toHaveCount(2);                       // reports + dealer arrests
    await expect(page.locator('.scard').first().locator('.chip')).toHaveCount(3);  // 1/3/12 momentum chips
    await expect(page.locator('#citywide-card .chip')).toHaveCount(3);
    await expect(page.locator('#scrubber-presets .seg')).toHaveCount(4);       // Since Lurie · 12mo · 6mo · 3mo
    await expect(page.locator('#scrubber-presets .seg.is-active')).toHaveText('Since Lurie');  // default
    await expect(page.locator('#chart > svg')).toBeVisible();
    await expect(page.locator('#chart svg .chart-window')).toBeVisible();      // the selection band
    await expect(page.locator('#map path.leaflet-interactive').first()).toBeVisible();
    await expect(page.locator('.legend-item')).toHaveCount(3);
  }
  expect(errors, errors.join('\n')).toEqual([]);
});

test('#citywide opens a first-class citywide focus (cards, map, no district-normalized toggle)', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto(url('citywide'), { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);

  // Header reads Citywide (not "Citywide district").
  await expect(page.locator('.app-header__eyebrow')).toHaveText(/·\s*Citywide\s*·/);

  // Headline cards render off the baked .Citywide series.
  await expect(page.locator('.scard')).toHaveCount(2);
  // CW-1: the "Citywide · …" context card is hidden here — the focused headline card already shows
  // this exact citywide number, so the context card would only duplicate it (it stays on district views).
  await expect(page.locator('#citywide-card')).toBeHidden();

  // Map renders (all district polygons + cells); the composition scope toggle is redundant → hidden.
  await expect(page.locator('#map path.leaflet-interactive').first()).toBeVisible();
  await expect(page.locator('#composition-controls .seg')).toHaveCount(0);

  // The rendered citywide headline equals the baked .Citywide series.
  const idx = AGG.months.indexOf(AGG.latest_complete_month);
  const expected = AGG.signals.cfs_drug.series.Citywide[idx].toLocaleString('en-US');
  await expect(page.locator('.scard[data-focus="cfs_drug"] .scard__num')).toContainText(expected);

  expect(errors, errors.join('\n')).toEqual([]);
});

test('V7 · the rendered headline number equals aggregates.json (data↔UI)', async ({ page }) => {
  await page.goto(url('mission'), { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  // cfs_drug evaluates the latest complete month; the card shows that district's value, comma-formatted.
  const idx = AGG.months.indexOf(AGG.latest_complete_month);
  const expected = AGG.signals.cfs_drug.series.Mission[idx].toLocaleString('en-US');
  await expect(page.locator('.scard[data-focus="cfs_drug"] .scard__num')).toContainText(expected);
});

test('scrubbing the window reclassifies the map', async ({ page }) => {
  const errors = trackErrors(page);
  const map = { dashboard: 'drug', signal: 'cfs_drug', district: 'Tenderloin' };
  await page.goto(url('tenderloin'), { waitUntil: 'networkidle' });
  await expect(page.locator('#scrubber-presets .seg.is-active')).toHaveText('Since Lurie');
  await expectMapWindow(page, { ...map, preset: 'lurie' });
  await page.locator('#scrubber-presets button[data-preset="3mo"]').click();
  await expect(page.locator('#scrubber-presets .seg.is-active')).toHaveText('Last 3 mo');
  await expectMapWindow(page, { ...map, preset: '3mo' });
  expect(errors, errors.join('\n')).toEqual([]);
});

test('composition panel sits BELOW the map; methodology has runnable queries', async ({ page }) => {
  await page.goto(url('northern'), { waitUntil: 'networkidle' });
  const order = await page.evaluate(() => {
    const m = document.querySelector('#map'), c = document.querySelector('#composition-chart');
    return (m.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING) ? 'map-first' : 'composition-first';
  });
  expect(order).toBe('map-first');
  await expect(page.locator('#methodology-body a')).not.toHaveCount(0);
});

test('Fillmore and Oak shows the November rebound alongside the lower three-month average', async ({ page }) => {
  const url = '/drug/?w=2026-09_2026-11&compare=previous&z=13&ll=37.78930,-122.43319&sig=cfs_drug&cl=NORTHERN%2F37.774%2F-122.431#northern';
  await page.goto(url);
  const popup = page.locator('#map .leaflet-popup-content');
  await expect(popup).toContainText('FILLMORE ST / OAK ST');
  await expect(popup).toContainText('Cooled');
  await expect(popup.locator('.block-rates tbody td')).toHaveText(['2', '0.7/mo', '6', '2.0/mo']);
  await expect(popup.locator('.block-change')).toHaveText(
    'Reports fell 67% at this location while reports across Northern district increased 9%.');
  await expect(popup.locator('.spark polyline')).toHaveCount(2);
  await expect(popup.locator('.spark title')).toHaveText([
    'Sep 2026 · 0 / Jun 2026 · 2',
    'Oct 2026 · 0 / Jul 2026 · 2',
    'Nov 2026 · 2 / Aug 2026 · 2',
  ]);
  const [selected, earlier] = await popup.locator('.spark polyline').evaluateAll(lines =>
    lines.map(line => Array.from(line.points, p => [p.x, p.y])));
  expect(selected).toHaveLength(3);
  expect(earlier).toHaveLength(3);
  expect(selected[0][1]).toBeGreaterThan(earlier[0][1]);
  expect(selected[2]).toEqual(earlier[2]); // both end at 2 on the same scale
  await page.locator('#map').evaluate(map => map.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await popup.locator('.cell-details-btn').click();
  await expect(popup.locator('.cell-details__header')).toContainText('2 source-located reports');
  const table = popup.getByRole('table', { name: 'Reports by type' });
  await expect(table.getByRole('columnheader')).toHaveText(['Report type', 'Reports']);
  await expect(table.getByRole('rowheader')).toHaveText('SUSPICIOUS PERSON');
  await expect(table.getByRole('cell')).toHaveText('2');
  await expect(table).toBeInViewport({ ratio: 1 });
  await popup.getByRole('button', { name: 'Morning' }).click();
  await expect(table).toHaveCount(0);
  await expect(popup.locator('.cell-details__empty')).toBeVisible();
  await popup.getByRole('button', { name: 'Afternoon' }).click();
  await expect(table.getByRole('cell')).toHaveText('1');
  await expect(table).toBeInViewport({ ratio: 1 });
  await expect(popup.locator('.spark polyline')).toHaveCount(2);
});

// Regression guard for the popup-close bug: clicking the in-popup button (and the tod
// chips) must not propagate to the map (Leaflet's closePopupOnClick would otherwise close it). Also
// asserts the popup actually WIDENS — a CSS-only max-width approach left it cramped (~230px).
test('View reports by time of day opens five filters and keeps the popup open while filtering', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto(url('mission'), { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);

  // open a hotspot cell (find one whose popup carries the report breakdown button)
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

// ── Recent-activity section (evergreen live DataSF query) — network STUBBED for a deterministic,
// offline CI run (hop-② convention: no live network on the PR path). ──
const RA_ROWS = JSON.parse(readFileSync(join(DRUG, 'tests', 'fixtures', 'recent-activity.json'), 'utf8'));

async function stubDataSF(page, { fail = false } = {}) {
  await page.route('**/data.sf.gov/**', (route) => {
    if (fail) return route.abort();
    const u = decodeURIComponent(route.request().url());
    if (u.includes('max(received_datetime)')) {
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify([{ mx: '2026-07-14T18:14:30.000' }]) });
    }
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify(RA_ROWS) });
  });
}

async function revealRecent(page) {
  await page.locator('#recent-activity').scrollIntoViewIfNeeded();
  await page.waitForFunction(() => document.querySelectorAll('#ra-hours .ra-bar').length > 0, null, { timeout: 15000 });
}

test('phone layout keeps the recency buttons and chart dates readable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url('northern'));
  await revealRecent(page);
  const buttons = page.locator('#ra-recency .seg');
  await expect(buttons).toHaveCount(4);
  expect(await buttons.evaluateAll(items => items.every(btn =>
    btn.getBoundingClientRect().right <= btn.closest('.panel__header').getBoundingClientRect().right + 1
  ))).toBe(true);

  for (const id of ['chart', 'composition-chart']) {
    const ticks = page.locator(`#${id} .chart-axis [text-anchor="middle"]`);
    await expect(ticks.first()).toBeVisible();
    const gaps = await ticks.evaluateAll(labels => labels.slice(1).map((label, i) =>
      label.getBoundingClientRect().left - labels[i].getBoundingClientRect().right));
    expect(gaps.length).toBeGreaterThan(0);
    expect(Math.min(...gaps)).toBeGreaterThan(0);
  }
});

test('recent-activity: heatmap + hex map render from the live query (stubbed); chips + brush work', async ({ page }) => {
  const errors = trackErrors(page);
  await stubDataSF(page);
  await page.goto(url('tenderloin'), { waitUntil: 'networkidle' });
  await revealRecent(page);

  await expect(page.locator('#ra-body')).toBeVisible();
  await expect(page.locator('#ra-hours .ra-bar')).toHaveCount(24);                      // 24 hour bars
  await expect(page.locator('#ra-map path.leaflet-interactive').first()).toBeVisible(); // hexes drawn
  await expect(page.locator('#ra-note')).toContainText('Live from DataSF');
  await expect(page.locator('#ra-note')).toContainText('Tenderloin');
  await expect(page.locator('#ra-recency .seg')).toHaveCount(4);
  await expect(page.locator('#ra-recency .seg.is-active')).toHaveText('Last 4 wks');

  // recency chip switches the window
  await page.locator('#ra-recency .seg', { hasText: 'Last 8 wks' }).click();
  await expect(page.locator('#ra-note')).toContainText('last 8 weeks');

  // brushing an hour bar filters the map to that hour
  const litBefore = await page.locator('#ra-map path.leaflet-interactive').count();
  await page.locator('#ra-hours .ra-bar[data-hour="13"]').click();                      // 13:00 has fixture reports
  await expect(page.locator('#ra-note')).toContainText('filtered to');
  await expect(page.locator('.ra-clear')).toBeVisible();                                // "Show all hours" reset
  const litAfter = await page.locator('#ra-map path.leaflet-interactive').count();
  expect(litAfter).toBeLessThanOrEqual(litBefore);

  expect(errors, errors.join('\n')).toEqual([]);
});

test('recent-activity: clicking a hex shows the corner drill-down popup', async ({ page }) => {
  await stubDataSF(page);
  await page.goto(url('tenderloin'), { waitUntil: 'networkidle' });
  await revealRecent(page);
  const hex = page.locator('#ra-map path.leaflet-interactive').first();
  await hex.click({ force: true });
  await expect(page.locator('.leaflet-popup .ra-pop')).toBeVisible();
  await expect(page.locator('.leaflet-popup .ra-pop thead')).toContainText(/Location/i);
});

test('recent-activity: DataSF failure shows a graceful message and hides the body', async ({ page }) => {
  await stubDataSF(page, { fail: true });
  await page.goto(url('mission'), { waitUntil: 'networkidle' });
  await page.locator('#recent-activity').scrollIntoViewIfNeeded();
  await expect(page.locator('#ra-status.ra-status--error')).toBeVisible();
  await expect(page.locator('#ra-status')).toContainText(/Couldn.t reach DataSF/i);
  await expect(page.locator('#ra-body')).toBeHidden();
});

test('hotspot dates and comparisons update the map, chart and shared link together', async ({ page }) => {
  await page.goto(url('tenderloin'), { waitUntil: 'networkidle' });
  await checkHotspotPeriods(page, { dashboard: 'drug', signal: 'cfs_drug', district: 'Tenderloin' });
});

test('dragging the chart keeps complete, separate hotspot periods at the edges', async ({ page }) => {
  await page.goto(url('tenderloin'), { waitUntil: 'networkidle' });
  const chart = page.locator('#chart');
  const panel = page.locator('#hotspot-periods');
  await panel.locator('[data-preset="6mo"]').click();
  await panel.locator('[data-compare="year"]').click();
  await chart.scrollIntoViewIfNeeded();
  const month = i => chart.locator(`rect[data-i="${i}"]`);
  const latest = AGG.months.indexOf(AGG.latest_complete_month);
  await month(latest - 10).dragTo(month(latest - 7));
  let params = new URL(page.url()).searchParams;
  expect(params.get('w')).toBe([AGG.months[latest - 10], AGG.months[latest - 7]].join('_'));
  expect(params.get('compare')).toBe('year');
  await expect(panel.locator('[data-preset="custom"]')).toHaveAttribute('aria-pressed', 'true');
  await month(latest).click();
  await expectMapWindow(page, { dashboard: 'drug', signal: 'cfs_drug', district: 'Tenderloin', preset: '3mo', compare: 'year' });
  await month(0).dragTo(month(17));
  params = new URL(page.url()).searchParams;
  expect(params.get('w')).toBe([AGG.months[3], AGG.months[17]].join('_'));
  expect(params.get('compare')).toBe([AGG.months[0], AGG.months[2]].join('_'));
  await expect(panel.locator('[data-compare="year"]')).toBeDisabled();
  await expect(panel.locator('[data-compare="previous"]')).toBeDisabled();
  await expect(panel.locator('.period-hint')).toContainText('unavailable');
});

test('phone users can edit dates and read the full block popup', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto(url('mission'), { waitUntil: 'networkidle' });
  const panel = page.locator('#hotspot-periods');
  await panel.locator('[data-compare="custom"]').click();
  await expect(panel.locator('form')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.keyboard.press('Escape');
  await expect(panel.locator('form')).toBeHidden();
  await page.locator('#map').scrollIntoViewIfNeeded();
  await page.evaluate(() => {
    const map = window.__map;
    let cell;
    map.eachLayer(layer => { if (layer instanceof window.L.CircleMarker) cell ??= layer; });
    cell.openPopup();
  });
  await page.locator('#map .cell-details-btn').click();
  await expect(page.locator('#map .cell-details__header')).toBeVisible();
  await expect.poll(() => page.locator('#map').evaluate(el => {
    const map = el.getBoundingClientRect();
    const popup = el.querySelector('.leaflet-popup').getBoundingClientRect();
    return popup.left >= map.left && popup.right <= map.right && popup.top >= map.top;
  })).toBe(true);
});
