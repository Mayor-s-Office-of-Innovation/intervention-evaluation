import { test, expect } from '../../tests/e2e-base.js';
import { expectCitywideLine } from '../../tests/chart-citywide.js';
import { expectMapWindow, checkHotspotPeriods } from '../../tests/map-window.js';
import { checkDistrictLinks } from '../../tests/district-links.js';
import { yearRanges } from '../../shared/report-changes.js';
import { shiftDay } from '../../shared/locations.js';
import { mapPeriods } from '../js/public-drug-map.js';
import { recordLinks } from '../js/public-drug-sources.js';
import { names as mapDistricts, encodeReport, reportCell, X } from '../js/public-drug-grid.js';
import { mapRows, columnTotal } from '../../tests/map-counts.js';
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

test('accessible chart name tracks the measure, district and hours separately from the map dates', async ({ page }) => {
  await page.goto(url('northern'));
  const graph = page.locator('#chart > svg');
  const month = ym => new Date(ym + '-01T00:00Z').toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const span = `${month(AGG.months[0])} to ${month(AGG.months.at(-1))}`;
  const dispatch = `Drug-related dispatch records by month, Northern district, all hours, ${span}`;
  await expect(graph).toHaveAccessibleName(dispatch);
  await page.locator('#scrubber-presets [data-preset="3mo"]').click();
  const end = AGG.months.indexOf(AGG.latest_complete_month);
  await expect(graph).toHaveAccessibleDescription(new RegExp(
    `Highlighted for the map from ${month(AGG.months[end-2])} to ${month(AGG.months[end])}.*partial month`));
  await expect(graph).toHaveAccessibleName(dispatch);
  const measure = page.locator('#chart-selector [data-f="dealer_arrests"]');
  await measure.press('Enter');
  await expect(measure).toBeFocused();
  await expect(measure).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#tod-controls [data-tod="night"]').click();
  await expect(graph).toHaveAccessibleName(`Dealer arrests (SFPD) by month, Northern district, day only, ${span}`);
  await expect(graph).toHaveAccessibleDescription(/may still change/);
});

test('citywide line shows actual monthly counts and uses the full chart for scaling', async ({ page }) => {
  await page.goto(url('northern'));
  const chart = page.locator('#chart');
  const latest = AGG.months.indexOf(AGG.latest_complete_month);
  await expectCitywideLine(page, 'Northern', AGG.signals.cfs_drug.series, latest, 'dispatch record');
  const path = await chart.locator('path.line-citywide').getAttribute('d');
  await page.locator('#scrubber-presets [data-preset="3mo"]').click();
  await expect(chart.locator('path.line-citywide')).toHaveAttribute('d', path);
  await chart.locator('rect[data-i="0"]').hover();
  await expect(chart.locator('.chart-tip')).not.toContainText('A year earlier');
  await expect(chart.locator('.chart-tip')).toContainText('Citywide ·');

  await page.locator('#chart-selector [data-f="dealer_arrests"]').click();
  await page.locator('#tod-controls [data-tod="night"]').click();
  await expectCitywideLine(page, 'Northern', AGG.signals.dealer_arrests.series_tod.day,
    AGG.months.indexOf(AGG.latest_settled_month), 'arrest');
  await expect(page.locator('#composition-chart .chart-scale-note')).toHaveCount(0);
});

test('the date handle still allows hover over the latest month on a narrow chart', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto(url('northern'));
  // The card adds padding on upgrade, changing the bar and handle coordinates.
  const chart = page.locator('wa-card:defined #chart');
  const i = AGG.months.indexOf(AGG.latest_complete_month);
  const month = chart.locator(`rect[data-i="${i}"]`);
  await expect(month).toBeVisible();
  await chart.scrollIntoViewIfNeeded();
  const box = await month.boundingBox();
  // The handle and the month can overlap. Move to the actual month, regardless of the top element.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const tip = chart.locator('.chart-tip');
  const city = AGG.signals.cfs_drug.series.Citywide[i];
  await expect(tip).toBeVisible();
  await expect(tip).toContainText(`Citywide · ${city.toLocaleString('en-US')} dispatch records`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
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
  await expect(page.locator('.district-share')).toHaveCount(0);
  await expect(page.locator('.hotspot-comparison tbody tr')).toHaveCount(10);
  await expect(page.locator('#chart .line-citywide, .chart-scale-note, .citywide-scale')).toHaveCount(0);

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

test('same-tab district links refresh the drug dashboard and preserve history', async ({ page }) => {
  await checkDistrictLinks(page, 'drug');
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

test('annual comparisons show the counts for zero baselines and use 5% for both goals', async ({ page }) => {
  const data = structuredClone(AGG);
  const end = data.months.indexOf(data.latest_settled_month);
  const d = data.signals.dealer_arrests;
  for (const [s, before, now] of [[d.series.Northern,20,21], [d.series_tod.day.Northern,20,20],
      [d.series_tod.night.Northern,0,1], [d.series.Taraval,0,0]]) {
    s.fill(0, end - 23, end + 1);
    s[end - 12] = before;
    s[end] = now;
  }
  const dispatch = data.signals.cfs_drug.series.Northern;
  const month = data.months.indexOf(data.latest_complete_month);
  dispatch.fill(0, month - 23, month + 1);
  dispatch[month - 12] = 20;
  dispatch[month] = 19;
  await page.route('**/drug/data/aggregates.json', route => route.fulfill({ json: data }));
  await page.goto(url('northern'));
  const dealer = page.locator('.scard[data-focus="dealer_arrests"]');
  const badge = dealer.locator('.verdict');
  const yearly = dealer.locator('.chip').last();
  await expect(page.locator('.scard .verdict')).toHaveText(['12-mo · 19 vs 20', 'Rising · 12-mo ▲ 5%']);
  await expect(yearly).toHaveAttribute('title', / · 21 compared with .* · 20$/);
  await page.locator('#tod-controls [data-tod="day"]').click();
  await expect(badge).toHaveText('12-mo · 1 vs 0');
  await expect(yearly).toHaveText('1 yr 1 vs 0');
  await expect(yearly).toHaveAttribute('title', / · 1 compared with .* · 0\. The earlier count was zero/);
  await page.goto(url('taraval'));
  await expect(badge).toHaveText('0 in both years');
  await expect(yearly).toHaveText('1 yr 0 vs 0');
  await expect(dealer.locator('.chip.delta-flat')).toHaveCount(3);
});

test('offense histories stay below all three maps and use separate counts on a common scale', async ({ page }) => {
  await page.goto(url('northern'));
  const panel = page.locator('#offense-history');
  const keys = ['dealer_arrests', 'paraphernalia', 'other_drug_arrests'];
  const idx = AGG.months.indexOf(AGG.latest_settled_month);
  await expect(panel.locator('figure')).toHaveCount(3);
  expect(await page.locator('#map, #recent-activity, #sf311-panel, #offense-history').evaluateAll(els => els.map(el => el.id)))
    .toEqual(['map', 'recent-activity', 'sf311-panel', 'offense-history']);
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
  // Let the map above the charts finish laying out before aiming at the last bar.
  await page.locator('#sf311-panel').scrollIntoViewIfNeeded();
  await expect(page.locator('#sf311-status')).toBeHidden();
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
  const rows = await mapRows(page, '#map .map-download');
  expect(rows).toHaveLength(6);
  for (const [label, block, district] of [['Earlier', 6, 306], ['Selected', 2, 335]]) {
    const months = rows.filter(row => row.includes('"' + label + '"'));
    expect(columnTotal(months, -3)).toBe(block);
    expect(columnTotal(months)).toBe(district);
  }
  await expect(popup.locator('.block-change')).toHaveText(
    'Reports fell 67% at this location while reports across Northern district increased 9%.');
  const detail = page.locator('#map + .coverage-notes details');
  await detail.locator('summary').click();
  const tableRows = detail.locator('.hotspot-comparison tbody tr');
  await expect(tableRows.locator('th')).toHaveText(['FILLMORE ST / OAK ST', 'Northern']);
  await expect(tableRows.locator('td:last-child')).toHaveText(['Fell 67%', 'Increased 9%']);
  await expect(tableRows.locator('td small')).toHaveText(['2.0/mo', '0.7/mo', '102.0/mo', '111.7/mo']);
  await expect(tableRows.nth(1).locator('td')).toContainText(['306', '335']);
  await detail.locator('summary').click();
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

async function reveal311(page) {
  await page.locator('#sf311-panel').scrollIntoViewIfNeeded();
  await expect(page.locator('#sf311-map')).toBeVisible();
}

test('311 counts follow district and dates independently, including after sharing the link', async ({ page }) => {
  const data = JSON.parse(readFileSync(join(DRUG, 'data', 'public-drug-activity.json')));
  const loaded = [];
  page.on('request', r => { if (r.url().endsWith('public-drug-basemap.json')) loaded.push(r.url()); });
  await page.goto('/drug/?tod=day#northern');
  await expect(page.locator('.scard')).toHaveCount(2);
  const headlines = await page.locator('.scard').allTextContents();
  expect(loaded).toHaveLength(0);
  await reveal311(page);
  expect(loaded).toHaveLength(1);
  await expect(page.locator('#sf311-panel .location-coverage')).toHaveCount(0);
  await expect(page.locator('#sf311-source')).toHaveAttribute('href', /public_drug_activity/);
  const district = page.locator('#sf311-district'), month = page.locator('#sf311-period');
  await expect(district.locator(':checked')).toHaveText('Northern');
  const complete = mapPeriods(data.first, data.end).find(p => p.full);
  await expect(month).toHaveValue(complete.key);
  const [from, to] = complete.range;
  const n = data.reports.filter(([, , t, d]) => t >= from && t < to && mapDistricts[d] === 'Northern').length;
  await expect(page.locator('#sf311-total')).toContainText(n.toLocaleString('en-US') + ' mapped');
  await district.selectOption({ label: 'Citywide' });
  await month.selectOption('all');
  await expect(page.locator('#sf311-total')).toContainText(data.reports.length.toLocaleString('en-US') + ' mapped');
  const outside = data.excluded.filter(([, reason]) => reason === 'outside').length;
  await expect(page.locator('#sf311-foot')).toContainText(outside.toLocaleString('en-US') + ' outside');
  await page.locator('[data-mapmode="days"]').click();
  expect(await page.locator('.scard').allTextContents()).toEqual(headlines);
  expect(new URL(page.url()).searchParams.get('tod')).toBe('day');
  await page.reload();
  await reveal311(page);
  await expect(month).toHaveValue('all');
  await expect(district.locator(':checked')).toHaveText('Citywide');
  await expect(page.locator('[data-mapmode="days"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#sf311-key')).toContainText('Days with reports per hexagon');
});

test('311 map keeps separate areas on either side of an edge even when the displayed points coincide', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const d = mapDistricts.indexOf('Northern');
  const point = (x, day) => encodeReport(-122.4 + x / (1e5 * X), 37.78, day, d);
  const west = point(99.99, 0), east = point(100.01, 0);
  expect(west.slice(0, 2)).toEqual(east.slice(0, 2));
  expect([reportCell(west)[2], reportCell(east)[2]]).toEqual(['0_0', '1_0']);
  await page.route('**/public-drug-activity.json', route => route.fulfill({ json: {
    first: '2026-11-01', end: '2026-12-01', excluded: [], near: { '0_0': 'West', '1_0': 'East' },
    reports: [west, west, west, east, point(100.01, 1)],
  } }));
  await page.goto(url('northern'));
  await reveal311(page);
  await expect(page.locator('#sf311-total')).toContainText('5 mapped');
  await expect(page.locator('#sf311-when')).toHaveText('3 reports on 1 day');
  await page.locator('[data-mapmode="days"]').click();
  await expect(page.locator('#sf311-rank')).toHaveText('Area 2 of 2 by days');
  await page.locator('#sf311-prev').click();
  await expect(page.locator('#sf311-where')).toHaveText('Near East');
  await expect(page.locator('#sf311-when')).toHaveText('2 reports on 2 days');
  await page.locator('.sf-sources summary').click();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  const rows = await mapRows(page, '#sf311-download .map-download');
  expect(rows).toHaveLength(3);
  expect(columnTotal(rows)).toBe(5);
  expect(columnTotal(rows.filter(row => row.includes('"Hex 1_0"')))).toBe(2);
});

test('311 hexagon check follows the selected area, district and dates, including repeat locations', async ({ page }) => {
  const northern = mapDistricts.indexOf('Northern'), other = mapDistricts.indexOf('Central');
  await page.route('**/public-drug-activity.json', route => route.fulfill({ json: {
    first: '2026-10-22', end: '2026-12-24', excluded: [], near: {},
    reports: [
      [-1364, 0, 39, northern], [-1364, 0, 10, northern], [-1364, 0, 10, northern],
      [-1365, 0, 10, other], [-1137, 0, 11, northern], [-1364, 0, 40, northern],
    ],
  } }));
  await page.goto(url('northern'));
  await reveal311(page);
  const check = page.locator('#sf311-check');
  await expect(check).toHaveJSProperty('open', false);
  await check.locator('summary').press('Enter');
  await expect(check.locator('tbody th')).toHaveText(['Nov 1, 2026', 'Nov 30, 2026']);
  await expect(check.locator('tbody td:nth-child(2)')).toHaveText(['2', '1']);
  await expect(check.locator('tfoot')).toContainText('Total · 2 days');
  await expect(check.locator('#sf311-sum')).toHaveText('3');
  const source = check.locator('tbody a').first();
  const query = async () => new URL(await source.getAttribute('href')).searchParams.get('$query');
  await expect(source).toHaveAttribute('target', '_blank');
  await expect(source).toHaveAttribute('rel', 'noopener');
  expect(await query()).toContain("service_details='public_drug_activity'");
  expect(await query()).toContain("requested_datetime >= '2026-11-01' AND requested_datetime < '2026-11-02'");
  expect((await query()).match(/long >/g)).toHaveLength(1);
  await page.locator('#sf311-next').click();
  await expect(check.locator('tbody th')).toHaveText(['Nov 2, 2026']);
  await page.locator('#sf311-district').selectOption({ label: 'Citywide' });
  await expect(check.locator('#sf311-sum')).toHaveText('4');
  expect((await query()).match(/long >/g)).toHaveLength(2);
  await page.locator('[data-mapmode="days"]').click();
  await expect(check.locator('#sf311-days')).toHaveText('Total · 2 days');
  await page.locator('#sf311-period').selectOption('2026-12');
  await expect(check.locator('tbody th')).toHaveText(['Dec 1, 2026']);
  await expect(check.locator('#sf311-sum')).toHaveText('1');
  await page.locator('#sf311-period').selectOption('2026-10');
  await expect(check).toBeHidden();
});

test('311 record links handle half-step coordinates and split long lists without repeating locations', () => {
  const points = Array.from({ length: 11 }, (_, lat) => ({ lon: -1364, lat }));
  const links = recordLinks('2026-11-30', '2026-12-01', [...points, points[0]]);
  expect(links).toHaveLength(2);
  expect(links.every(url => url.length < 2000)).toBe(true);
  const sql = links.map(url => new URL(url).searchParams.get('$query')).join(' ');
  expect(sql.match(/long >/g)).toHaveLength(11);
  // The build assigns this exact decimal boundary to just one of the two offsets.
  const edge = 37.780005;
  const offset = Math.round((edge - 37.78) * 1e5);
  const [match] = recordLinks('2026-11-30', '2026-12-01', [points[offset]]);
  expect(new URL(match).searchParams.get('$query')).toContain(`lat ${offset ? '>=' : '<='} ${edge}`);
});

test('311 columns label the selected measure near the center intersection and wrap on phones', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  const west = [-1364, 0, 0, 9], east = [-1137, 0, 0, 7];
  const near = {
    [reportCell(west)[2]]: 'Bush St & Leavenworth St',
    [reportCell(east)[2]]: 'Mission Bay Blvd North & Mission Bay Blvd South',
  };
  await page.route('**/public-drug-activity.json', route => route.fulfill({ json: {
    first: '2026-11-01', end: '2026-12-01', excluded: [], near,
    reports: [...Array(15).fill(west), east],
  } }));
  await page.goto(url('citywide'));
  await reveal311(page);
  await page.locator('#sf311-fit').click();
  const label = page.locator('#sf311-callout');
  await expect(label).toBeVisible();
  await expect(label).toHaveText('15 reports near Bush & Leavenworth');
  await expect(page.locator('#sf311-where')).toHaveText('Near Bush St & Leavenworth St');
  await page.locator('[data-mapmode="days"]').click();
  await expect(label).toHaveText('1 day with reports near Bush & Leavenworth');
  await page.locator('#sf311-next').click();
  await page.locator('[data-mapmode="n"]').click();
  await expect(label).toHaveText('1 report near Mission Bay Blvd North & Mission Bay Blvd South');
  const box = await label.boundingBox(), map = await page.locator('#sf311-geo').boundingBox();
  expect(box.height).toBeGreaterThan(30);
  expect(box.x).toBeGreaterThan(map.x);
  expect(box.x + box.width).toBeLessThan(map.x + map.width);
  await page.locator('[data-mapmode="dots"]').click();
  await expect(label).toBeHidden();
});

test('311 map rotates on drag, pans separately, and keeps the selected hexagon', async ({ page }) => {
  const errors = trackErrors(page);
  // Repeated reports on the same date are distinct cases, but one day.
  await page.route('**/public-drug-activity.json', route => route.fulfill({ json: {
    first: '2026-10-22', end: '2026-12-24', excluded: [[10,'outside']], near: {},
    reports: [[-1364,0,10,9],[-1364,0,10,9],[-1364,0,11,9],[-1137,0,39,7]],
  } }));
  await page.goto(url('citywide'));
  await reveal311(page);
  await expect(page.locator('#sf311-period')).toHaveValue('2026-11');
  await expect(page.locator('#sf311-when')).toHaveText('3 reports on 2 days');
  await expect(page.locator('#sf311-bars i')).toHaveCount(30);
  await expect(page.locator('#sf311-bars i').last()).toHaveCSS('height', '0px');
  const view = page.locator('#sf311-geo');
  await page.locator('#sf311-fit').click();
  await view.scrollIntoViewIfNeeded();
  // The two adjacent test hexagons straddle the center. Select the
  // shorter one by its wall, then move away to distinguish a pin from hover.
  const { width, height } = await view.boundingBox();
  const position = { x: width / 2 + 49, y: height / 2 + 54 };
  await view.click({ position, button: 'right' });
  await page.mouse.move(0, 0);
  await expect(page.locator('#sf311-callout')).toHaveText('3 reports');
  await view.click({ position: { x: 80, y: height / 2 } });
  await expect(page.locator('#sf311-callout')).toBeHidden();
  await expect(page.locator('#sf311-when')).toBeEmpty();
  await expect(page.locator('#sf311-check')).toBeHidden();
  // Crossing a column on the way out of the map doesn't revive the label.
  await view.hover({ position });
  await expect(page.locator('#sf311-callout')).toBeHidden();
  await view.click({ position });
  await page.mouse.move(0, 0);
  await expect(page.locator('#sf311-when')).toHaveText('1 report on 1 day');
  await expect(page.locator('#sf311-callout')).toBeVisible();
  await expect(page.locator('#sf311-callout')).toHaveText('1 report');
  await page.locator('#sf311-in').click();
  const angle = () => page.locator('#sf311-compass').evaluate(el => el.style.transform);
  const drag = async () => {
    const { x, y, width, height } = await view.boundingBox();
    await page.mouse.move(x + width * .35, y + height / 2);
    await page.mouse.down();
    await page.mouse.move(x + width * .65, y + height / 2, { steps: 8 });
    await page.mouse.up();
    await page.mouse.move(0, 0);
  };
  const initial = await angle();
  const pan = page.locator('#sf311-pan'), label = page.locator('#sf311-callout');
  const before = await label.boundingBox(), box = await view.boundingBox();
  await page.mouse.move(box.x + 80, box.y + 160);
  await page.mouse.down({ button: 'right' });
  await expect(pan).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(box.x + 140, box.y + 180, { steps: 8 });
  await page.mouse.up({ button: 'right' });
  await page.mouse.move(0, 0);
  await expect(pan).toHaveAttribute('aria-pressed', 'false');
  expect(await angle()).toBe(initial);
  const after = await label.boundingBox();
  expect(after.x - before.x).toBeCloseTo(60, 0);
  expect(after.y - before.y).toBeCloseTo(20, 0);
  await drag();
  const turned = await angle();
  expect(turned).not.toBe(initial);
  await expect(page.locator('#sf311-when')).toHaveText('1 report on 1 day');
  await page.locator('#sf311-pan').click();
  await expect(page.locator('#sf311-pan')).toHaveAttribute('aria-pressed', 'true');
  await drag();
  expect(await angle()).toBe(turned);
  // Turning and tilting should leave the selected area's chart in place.
  const firstBar = await page.locator('#sf311-bars i').first().elementHandle();
  await page.locator('#sf311-left').click();
  expect(await angle()).not.toBe(turned);
  await page.locator('#sf311-right').click();
  expect(await angle()).toBe(turned);
  await page.locator('#sf311-tilt').press('Home');
  await expect(page.locator('#sf311-angle')).toContainText('Flat');
  expect(await firstBar.evaluate(bar => bar.isConnected)).toBe(true);
  await expect(page.locator('#sf311-when')).toHaveText('1 report on 1 day');
  await page.locator('[data-mapmode="dots"]').click();
  await expect(page.locator('#sf311-key')).toContainText('One point per report');
  await page.locator('#sf311-period').selectOption('2026-12');
  await expect(page.locator('#sf311-empty')).toBeVisible();
  await expect(view).toBeHidden();
  await page.locator('#sf311-period').selectOption('2026-11');
  await expect(view).toBeVisible();
  await expect(page.locator('#sf311-when')).toHaveText('3 reports on 2 days');
  await expect(page.locator('#sf311-bars i').first()).toHaveAttribute('title', /Nov 1 · 2 reports/);
  expect(errors).toEqual([]);
});

test.describe('311 map touch selection', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test('tapping empty space clears the label until a new selection', async ({ page }) => {
    await page.goto('/drug/?month311=2026-11#northern');
    await reveal311(page);
    const view = page.locator('#sf311-geo'), callout = page.locator('#sf311-callout');
    await expect(callout).toBeVisible();
    await view.tap({ position: { x: 20, y: 160 } });
    await expect(callout).toBeHidden();
    await page.locator('#sf311-left').tap();
    await expect(callout).toBeHidden();
    await page.locator('#sf311-next').tap();
    await expect(callout).toBeVisible();
    await view.press('Escape');
    await expect(callout).toBeHidden();
  });
});

const mapResolution = page => page.locator('#sf311-scale').evaluate(el =>
  parseFloat(el.style.width) / (parseFloat(el.textContent) * (el.textContent.includes('km') ? 1000 : 1)));

test('311 trackpad zoom stays local before focus in either drag mode', async ({ page }) => {
  await page.goto('/drug/?month311=2026-11#northern');
  await reveal311(page);
  const view = page.locator('#sf311-geo'), pan = page.locator('#sf311-pan');
  const original = await mapResolution(page);
  // Exercise WebKit's cumulative gesture scales and browsers that send
  // Ctrl-wheel for a trackpad pinch, including a duplicate during a gesture.
  const send = (target, type, data = {}) => target.evaluate((el, { type, data }) => {
    const { left, top, width, height } = el.getBoundingClientRect();
    const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
      clientX: left + width * .4, clientY: top + height * .6, deltaMode: 0, ...data,
    });
    el.dispatchEvent(event);
    return event.defaultPrevented;
  }, { type, data });
  for (const enabled of [false, true]) {
    if (enabled) await pan.click();
    await page.locator('#sf311-search input').focus();
    expect(await send(view, 'wheel', { deltaY: 40 })).toBe(false);
    expect(await send(view, 'gesturestart', { scale: 1 })).toBe(true);
    expect(await send(view, 'gesturechange', { scale: 1.1 })).toBe(true);
    expect(await send(view, 'wheel', { ctrlKey: true, deltaY: -20 })).toBe(true);
    expect(await send(view, 'gesturechange', { scale: 1.25 })).toBe(true);
    expect(await send(view, 'gestureend', { scale: 1.25 })).toBe(true);
    expect((await mapResolution(page)) / original).toBeCloseTo(1.25, 3);
    await expect(pan).toHaveAttribute('aria-pressed', String(enabled));
    expect(await send(view, 'wheel', { ctrlKey: true, deltaY: Math.log(1.25) / .009 })).toBe(true);
    await expect.poll(() => mapResolution(page)).toBeCloseTo(original, 4);
  }
  const outside = page.locator('#sf311-title');
  expect(await send(outside, 'gesturestart', { scale: 1 })).toBe(false);
  expect(await send(outside, 'wheel', { ctrlKey: true, deltaY: -20 })).toBe(false);
});

test('311 park search and small zoom steps keep the intended location in focus', async ({ page, browserName }) => {
  await page.goto('/drug/?month311=2026-11#northern');
  await reveal311(page);
  const search = page.locator('#sf311-search input'), view = page.locator('#sf311-geo');
  const pin = page.locator('#sf311-pin');
  const pinPosition = () => pin.evaluate(p => [parseFloat(p.style.left), parseFloat(p.style.top)]);
  const resolution = () => mapResolution(page);

  await search.fill('Golden Gate Park');
  await search.press('Enter');
  // WebKit can use the first Enter to accept the native park suggestion.
  if (browserName === 'webkit' && !await pin.isVisible()) await search.press('Enter');
  await expect(pin).toBeVisible();
  await expect(pin).toHaveText('Golden Gate Park');
  await expect(page.locator('#sf311-district :checked')).toHaveText('Citywide');
  await expect(page.locator('#sf311-search [role="status"]')).toContainText('Citywide');
  await expect(page.locator('#sf311-period')).toHaveValue('2026-11');
  expect(new URL(page.url()).hash).toBe('#northern');
  await expect(page.locator('#sf311-when')).toBeEmpty();
  const start = await pinPosition(), original = await resolution();
  expect(start[0]).toBeCloseTo((await view.boundingBox()).width / 2, 0);
  await page.locator('#sf311-in').click();
  expect((await resolution()) / original).toBeCloseTo(1.2, 3);
  expect(await pinPosition()).toEqual(start);
  await page.locator('#sf311-out').click();
  expect(await resolution()).toBeCloseTo(original, 4);
  expect(await pinPosition()).toEqual(start);

  await view.press('ArrowRight');
  const shifted = await pinPosition();
  expect(shifted[0]).toBeCloseTo(start[0] - 60, 0);
  await view.press('+');
  const enlarged = await pinPosition();
  // Zooming about the new center magnifies the park's offset by 20%.
  expect(enlarged[0]).toBeCloseTo(start[0] - 60 * 1.2, 0);
  expect(enlarged[1]).toEqual(shifted[1]);
  // The point under the cursor stays still as the rest of the map grows.
  const box = await view.boundingBox();
  await page.mouse.move(box.x + enlarged[0], box.y + enlarged[1]);
  await page.mouse.wheel(0, -45);
  await expect.poll(resolution).toBeGreaterThan(original * 1.25);
  expect((await pinPosition())[0]).toBeCloseTo(enlarged[0], 0);
  await search.fill('16th & Mission');
  await search.press('Enter');
  await expect(pin).toHaveText(/MISSION.*16TH|16TH.*MISSION/i);
  await page.locator('#sf311-fit').click();
  await expect(pin).toBeHidden();
  await expect(search).toHaveValue('');
});

test('311 map failure leaves the arrest history available', async ({ page }) => {
  await page.route('**/public-drug-activity.json', route => route.abort());
  await page.goto(url('citywide'));
  await page.locator('#sf311-panel').scrollIntoViewIfNeeded();
  await expect(page.locator('#sf311-status')).toContainText('could not load');
  await expect(page.locator('#sf311-map')).toBeHidden();
  await expect(page.locator('#offense-history .offense-current b').first()).toBeVisible();
});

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
  const rows = await mapRows(page, '#ra-map .map-download');
  expect(columnTotal(rows)).toBe(2);
  expect(rows.map(row => row.split(',').at(-3)).sort()).toEqual(['13', '9']);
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
