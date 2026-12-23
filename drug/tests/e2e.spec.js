import { test, expect } from '../../tests/e2e-base.js';
import { expectMapWindow, checkHotspotPeriods } from '../../tests/map-window.js';
import { yearRanges } from '../../shared/report-changes.js';
import { shiftDay } from '../../shared/locations.js';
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
  await expect(page.locator('#recent-activity-intro')).toBeHidden();
  await expect(page.locator('#recent-activity')).toBeHidden();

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

test('a shared comparison restores the hours, chart and pinned dispatch block together', async ({ page }) => {
  await page.goto(url('northern'));
  const map = { dashboard: 'drug', signal: 'cfs_drug', district: 'Northern', preset: '3mo', compare: 'previous', tod: 'day' };
  await page.locator('#tod-controls [data-tod="night"]').click();
  await page.locator('#hotspot-periods [data-preset="3mo"]').click();
  await page.locator('#hotspot-periods [data-compare="previous"]').click();
  await expectMapWindow(page, map);
  await page.evaluate(() => {
    const layers = [];
    window.__map.eachLayer(layer => { if (layer instanceof window.L.CircleMarker) layers.push(layer); });
    layers[0].openPopup();
  });
  const popup = page.locator('#map .leaflet-popup-content');
  const comparison = await popup.locator('table').innerText();
  const pinned = new URL(page.url()).searchParams.get('cl');
  expect(pinned).toBeTruthy();
  await page.locator('#chart-selector [data-f="dealer_arrests"]').click();
  const params = new URL(page.url()).searchParams;
  expect(params.get('chart')).toBe('dealer_arrests');
  expect(params.get('tod')).toBe('day');
  expect(params.get('sig')).toBe('cfs_drug');
  expect(params.get('cl')).toBe(pinned);

  await page.reload();
  await expectMapWindow(page, map);
  await expect(popup.locator('table')).toHaveText(comparison, { useInnerText: true });
  expect(new URL(page.url()).searchParams.get('cl')).toBe(pinned);
  await expect(page.locator('#chart-selector .is-active')).toHaveText('Dealer arrests');
  await expect(page.locator('.scard.is-focused')).toHaveAttribute('data-focus', 'dealer_arrests');
  await expect(page.locator('#tod-controls [data-tod="night"]')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.tod-filter__hint')).toContainText('showing day only');
  await expect(page.locator('#composition-period')).toContainText('Northern · Day only');
  await expect(page.locator('#counts-dealer summary').first()).toContainText('day');
  const idx = AGG.months.indexOf(AGG.latest_complete_month);
  const n = AGG.signals.cfs_drug.series_tod.day.Northern[idx];
  await expect(page.locator('[data-focus="cfs_drug"] .scard__num')).toContainText(n.toLocaleString('en-US'));

  await page.locator('#map-view-toggle [data-v="split"]').click();
  await expect(page.locator('#tod-controls [aria-pressed="true"]')).toHaveCount(2);
  expect(new URL(page.url()).searchParams.has('tod')).toBe(false);
  await page.locator('#tod-controls [data-tod="day"]').click();
  await expect(page.locator('#map-view-toggle .is-active')).toHaveText('Combined');
  expect(new URL(page.url()).searchParams.get('tod')).toBe('night');
});

test('headline footnotes open the matching sources and preserve the district and hours', async ({ page }) => {
  await page.goto(url('mission'));
  const links = page.locator('#summary-cards + .summary-footnotes a');
  await expect(links).toHaveText(['How drug-related dispatch records are counted', 'How dealer arrests are counted']);
  await expect(page.locator('#summary-cards + .coverage-notes')).toHaveCount(0);
  await page.locator('#tod-controls [data-tod="day"]').click();
  const before = page.url();
  for (const [i, id] of ['counts-dispatch', 'counts-dealer'].entries()) {
    const note = page.locator(`#methodology #${id}`);
    await expect(note).toHaveJSProperty('open', false);
    await links.nth(i).press('Enter');
    await expect(note).toHaveJSProperty('open', true);
    await expect(note.locator('summary')).toBeFocused();
    await expect(note.locator('summary')).toBeInViewport();
    await expect(note.locator('summary')).toContainText('night');
    await expect(note).toContainText('Mission');
    await expect(note.locator('a').first()).toHaveAttribute('href', /date_extract_hh/);
    await expect(page).toHaveURL(before);
  }
  await expect(page.locator('#counts-dispatch')).toContainText('311 via HSOC');
  const dealer = page.locator('#counts-dealer');
  await expect(dealer).toContainText(AGG.latest_settled_month + '-01');
  await expect(dealer.getByText('Each incident counts once', { exact: true })).toBeVisible();
  await expect(dealer).toContainText('Possession of drugs or paraphernalia alone doesn’t count');
  await expect(dealer).toContainText('SFPD groups citations and arrests together');
  await expect(dealer).toContainText('booked or taken to jail');
  const [start, end] = yearRanges(AGG, 'dealer_arrests')[0];
  const date = day => new Date(day).toLocaleDateString('en-US', {
    month: 'short', day: '2-digit', year: 'numeric', timeZone: 'UTC',
  });
  await expect(page.locator('#methodology-body .meth-foot'))
    .toContainText(`${date(start)} through ${date(shiftDay(end, -1))}`);
});

test('offense histories stay below both maps and use separate counts on a common scale', async ({ page }) => {
  await page.goto(url('northern'));
  const panel = page.locator('#offense-history');
  const keys = ['dealer_arrests', 'paraphernalia', 'other_drug_arrests'];
  const idx = AGG.months.indexOf(AGG.latest_settled_month);
  await expect(panel.locator('figure')).toHaveCount(3);
  expect(await page.locator('#map, #recent-activity, #offense-history').evaluateAll(els => els.map(el => el.id)))
    .toEqual(['map', 'recent-activity', 'offense-history']);
  await expect(panel.locator('.chart-stack, .verdict, .chip, .scard__goal')).toHaveCount(0);
  await expect(panel.locator('#composition-chart')).not.toContainText('%');
  expect(AGG.groups?.arrest_mix).toBeUndefined();
  await expect(page.locator('#methodology-body a')).not.toHaveCount(0);

  async function check(area, time) {
    const series = keys.map(k => {
      const s = AGG.signals[k];
      return (time ? s.series_tod[time] : s.series)[area];
    });
    const counts = i => series.map(s => s[i].toLocaleString('en-US'));
    await expect(panel.locator('.offense-current b')).toHaveText(counts(idx));
    await expect(panel.locator('tbody tr')).toHaveCount(idx + 1);
    await expect(panel.locator('tbody tr').first().locator('td')).toHaveText(counts(idx));
    await expect(panel.locator('tbody tr').nth(12).locator('td')).toHaveText(counts(idx - 12));
    const axes = await panel.locator('.chart-axis').allTextContents();
    expect(axes).toHaveLength(3);
    expect(new Set(axes).size).toBe(1);
    for (const [i, key] of keys.entries()) {
      const row = panel.locator(`[data-offense="${key}"]`);
      await expect(row.locator('.chart-bar')).toHaveCount(idx + 1);
      await row.locator('rect[data-i]').last().hover();
      const n = series[i][idx];
      await expect(row.locator('.chart-tip')).toHaveText(new RegExp(`${n} incident${n === 1 ? '' : 's'}$`));
    }
  }
  await check('Northern');
  await panel.locator('[data-c="citywide"]').click();
  await check('Citywide');
  await page.locator('[data-tod="night"]').click();
  await check('Citywide', 'day');
  await panel.locator('.offense-data > summary').click();
  const headings = panel.locator('.location-coverage > summary');
  await expect(headings).toHaveCount(3);
  expect(await headings.evaluateAll(nodes => nodes.every(node => {
    const style = getComputedStyle(node);
    return [style.paddingTop, style.paddingBottom, style.paddingLeft, style.paddingRight]
      .every(padding => parseFloat(padding) >= 12);
  }))).toBe(true);
  await headings.first().click();
  await page.locator('[data-tod="night"]').click();
  await page.locator('[data-tod="day"]').click();
  await panel.locator('[data-c="district"]').click();
  await check('Northern', 'night');
  await expect(panel.locator('.location-coverage[open]')).toContainText('Northern');
  await expect(panel.locator('.location-coverage[open] a').first()).toHaveAttribute('href', /date_extract_hh/);
});

test('additional paraphernalia incidents cannot improve homepage or dashboard results', async ({ page }) => {
  const idx = AGG.months.indexOf(AGG.latest_settled_month);
  const data = structuredClone(AGG);
  await page.route('**/interventions', route => route.fulfill({ json: { items: [] } }));
  await page.route('**/drug/data/aggregates.json', route => route.fulfill({ json: data }));
  async function results() {
    await page.goto('/index.html#citywide');
    const home = page.locator('a.okr-card[href="./drug/#citywide"]');
    await expect(home.locator('.kr-ticker__badge')).toHaveCount(6);
    // The separate navigation icon upgrades asynchronously after page load.
    const badges = await home.locator('.okr-card__body').innerHTML();
    await page.goto(url('citywide'));
    const count = page.locator('[data-offense="paraphernalia"] .offense-current b');
    await expect(count).toHaveText(data.signals.paraphernalia.series.Citywide[idx].toLocaleString('en-US'));
    return { badges, cards: await page.locator('#summary-cards').innerHTML() };
  }
  const before = await results();
  // Both a new paraphernalia-only incident and a newly recorded paraphernalia
  // offense on an existing dealing incident add one only to the context series.
  for (let i = 0; i < 2; i++) {
    data.signals.paraphernalia.series.Citywide[idx]++;
    expect(await results()).toEqual(before);
  }
});

test('Eddy and Gough stays persistently hot when its monthly average rises more slowly than Northern', async ({ page }) => {
  await page.goto('/drug/?w=2025-01_2026-11&z=15&ll=37.782,-122.424&sig=cfs_drug&cl=NORTHERN%2F37.782%2F-122.424#northern');
  const popup = page.locator('#map .leaflet-popup-content');
  await expect(popup).toContainText('EDDY ST / GOUGH ST');
  await expect(popup).toContainText('Persistently hot');
  await expect(popup.locator('.block-change')).toHaveText(
    'The monthly average increased 15% at this location and increased 117% across Northern district.');
  await expect(page.locator('#map-legend [data-cat="cooled"] .legend-label')).toHaveText('Cooled');
  await expect(page.locator('#map-note')).toContainText('Dots stop growing at 36 reports');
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

async function stubDataSF(page, { fail = false, rows = RA_ROWS } = {}) {
  await page.route('**/data.sf.gov/**', (route) => {
    if (fail) return route.abort();
    const u = decodeURIComponent(route.request().url());
    if (u.includes('max(received_datetime)')) {
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify([{ mx: '2026-07-14T18:14:30.000' }]) });
    }
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify(rows) });
  });
}

async function revealRecent(page) {
  await page.locator('#recent-activity').scrollIntoViewIfNeeded();
  await page.waitForFunction(() => document.querySelectorAll('#ra-hours .ra-bar').length > 0, null, { timeout: 15000 });
}

test('live weeks and separate hours survive a shared link and historical filter changes', async ({ page }) => {
  await page.goto(url('tenderloin'));
  await page.locator('#tod-controls [data-tod="day"]').click();
  await page.locator('.scard[data-focus="dealer_arrests"]').click();
  await revealRecent(page);
  await expect(page.locator('#recent-activity-intro')).toContainText('its own dates and hours');
  const hour = h => page.locator(`#ra-hours [data-hour="${h}"]`);
  await page.locator('#ra-recency .seg', { hasText: 'Last 1 wk' }).click();
  await hour(13).click();
  await hour(9).press('Enter');
  const link = new URL(page.url());
  expect(link.searchParams.get('recentWeeks')).toBe('1');
  expect(link.searchParams.get('recentHours')).toBe('9,13');
  expect(link.searchParams.get('tod')).toBe('night');
  expect(link.searchParams.get('chart')).toBe('dealer_arrests');

  // Open at the top of a new document, before the live map has been initialized.
  await page.goto('about:blank');
  await page.goto(link.href);
  await expect(page.locator('.tod-filter__hint')).toContainText('showing night only');
  await expect(page.locator('#chart-selector .is-active')).toHaveText('Dealer arrests');
  await page.locator('#scrubber-presets [data-preset="6mo"]').click();
  await page.locator('.scard[data-focus="cfs_drug"]').click();
  expect(new URL(page.url()).searchParams.get('recentHours')).toBe('9,13');
  await revealRecent(page);
  await expect(page.locator('#ra-recency .is-active')).toHaveText('Last 1 wk');
  await expect(page.locator('#ra-hours [aria-pressed="true"]')).toHaveCount(2);
  await expect(page.locator('.ra-count')).toHaveText('2 of 4 dispatch records during selected hours (9a, 1p)');
  await expect(page.locator('#ra-map .ra-hex')).toHaveCount(1);
  await page.locator('.ra-clear').click();
  await page.locator('#ra-recency .seg', { hasText: 'Last 4 wks' }).click();
  const params = new URL(page.url()).searchParams;
  expect(params.has('recentWeeks')).toBe(false);
  expect(params.has('recentHours')).toBe(false);
  expect(params.has('chart')).toBe(false);
  expect(params.has('w')).toBe(true);
  expect(params.get('tod')).toBe('night');
});

test('phone layout keeps the recency buttons and chart dates readable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url('northern'));
  await revealRecent(page);
  const buttons = page.locator('#ra-recency .seg');
  await expect(buttons).toHaveCount(4);
  expect(await buttons.evaluateAll(items => items.every(btn =>
    btn.getBoundingClientRect().right <= btn.closest('.panel__header').getBoundingClientRect().right + 1
  ))).toBe(true);

  const charts = page.locator('#chart, #composition-chart .chart-host');
  await expect(charts).toHaveCount(4);
  for (const chart of await charts.all()) {
    const ticks = chart.locator('.chart-axis [text-anchor="middle"]');
    await expect(ticks.first()).toBeVisible();
    const gaps = await ticks.evaluateAll(labels => labels.slice(1).map((label, i) =>
      label.getBoundingClientRect().left - labels[i].getBoundingClientRect().right));
    expect(gaps.length).toBeGreaterThan(0);
    expect(Math.min(...gaps)).toBeGreaterThan(0);
  }
});

test('recent-activity: the caption and mapped counts follow the selected hours and weeks', async ({ page }) => {
  const errors = trackErrors(page);
  const queries = [];
  page.on('request', request => {
    const u = new URL(request.url());
    if (u.hostname === 'data.sf.gov' && u.searchParams.has('$order')) queries.push(u);
  });
  await stubDataSF(page, { rows: [
    ...RA_ROWS,
    // Inside the query rectangle but across the district line in Northern.
    { ...RA_ROWS[0], intersection_point: { coordinates: [-122.419, 37.779] } },
    // A newer record must not slip into the window after the anchor query.
    { ...RA_ROWS[0], received_datetime: '2026-07-14T18:14:30.001' },
  ] });
  await page.goto(url('tenderloin'), { waitUntil: 'networkidle' });
  await revealRecent(page);

  await expect(page.locator('#ra-body')).toBeVisible();
  await expect(page.locator('#ra-hours .ra-bar')).toHaveCount(24);                      // 24 hour bars
  await expect(page.locator('#ra-map path.leaflet-interactive').first()).toBeVisible(); // hexes drawn
  await expect(page.locator('#ra-note')).toContainText('Live from DataSF');
  await expect(page.locator('#ra-note')).toContainText('Tenderloin');
  await expect(page.locator('#ra-recency .seg')).toHaveCount(4);
  await expect(page.locator('#ra-recency .seg.is-active')).toHaveText('Last 4 wks');
  const count = page.locator('#ra-note .ra-count');
  const source = page.getByRole('link', { name: /View source rows before district and hour filters/ });
  const hexes = page.locator('#ra-map .ra-hex');
  const hour = h => page.locator(`#ra-hours .ra-bar[data-hour="${h}"]`);
  await expect(count).toHaveText('8 dispatch records');
  const link = new URL(await source.getAttribute('href'));
  expect(link.searchParams.get('$where')).toContain("received_datetime >= '2026-06-16T18:14:30.000' AND received_datetime <= '2026-07-14T18:14:30.000'");

  // At eight weeks the displayed source link and the actual row request must agree.
  await page.locator('#ra-recency .seg', { hasText: 'Last 8 wks' }).click();
  await expect(page.locator('#ra-note')).toContainText('last 8 weeks');
  expect(queries).toHaveLength(1);
  expect(queries[0].searchParams.get('$where')).toContain("received_datetime >= '2026-05-19T18:14:30.000' AND received_datetime <= '2026-07-14T18:14:30.000'");
  await expect(source).toHaveAttribute('href', queries[0].href);

  const allBars = await page.locator('#ra-hours .ra-bar').evaluateAll(bars => bars.map(b => b.title));
  await hour(13).click();
  await expect(count).toHaveText('1 of 8 dispatch records between 1 and 2 p.m.');
  await expect(hexes).toHaveCount(1);
  await expect(hour(13)).toHaveAttribute('aria-pressed', 'true');
  await hour(9).press('Enter');
  await expect(count).toHaveText('2 of 8 dispatch records during selected hours (9a, 1p)');
  // Both reports are at one corner. Count records, not hexagons.
  await expect(hexes).toHaveCount(1);
  await hexes.first().click({ force: true });
  await expect(page.locator('#ra-map .ra-pop strong')).toHaveText('2 dispatch records');
  expect(await page.locator('#ra-hours .ra-bar').evaluateAll(bars => bars.map(b => b.title))).toEqual(allBars);
  await expect(source).toHaveAttribute('href', queries[0].href);

  await page.locator('#ra-recency .seg', { hasText: 'Last 1 wk' }).click();
  await expect(count).toHaveText('2 of 4 dispatch records during selected hours (9a, 1p)');
  await page.locator('.ra-clear').click();
  await expect(count).toHaveText('4 dispatch records');
  await hour(0).click();
  await expect(count).toHaveText('0 of 4 dispatch records between midnight and 1 a.m.');
  await expect(hexes).toHaveCount(0);
  await page.locator('.ra-clear').click();
  await expect(count).toHaveText('4 dispatch records');
  await expect(hexes.first()).toBeVisible();
  await expect(page.locator('.ra-clear')).toBeHidden();
  await expect(page.locator('.ra-bar--off')).toHaveCount(0);

  // Drag over noon and 1 p.m. The two morning/evening records stay in the bars.
  await hour(12).dragTo(hour(13));
  expect(new URL(page.url()).searchParams.get('recentHours')).toBe('12,13');
  await expect(count).toHaveText('2 of 4 dispatch records during selected hours (12p, 1p)');
  await expect(hour(9)).toHaveAttribute('title', /1 dispatch record /);
  await expect(hour(18)).toHaveAttribute('title', /1 dispatch record /);
  await page.locator('#ra-search input').fill('Ellis & Leavenworth');
  await page.locator('#ra-search input').press('Enter');
  await expect(page.locator('#ra-search .map-search-status')).toContainText('1 dispatch record at ELLIS ST');
  await page.locator('.ra-clear').click();
  await expect(page.locator('#ra-search .map-search-status')).toBeEmpty();
  expect(queries).toHaveLength(1);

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
