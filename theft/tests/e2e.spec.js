import { test, expect } from '../../tests/e2e-base.js';
import { mapRows, columnTotal } from '../../tests/map-counts.js';
import { expectShares } from '../../tests/chart-citywide.js';

// Structural smoke tests for the v1 theft dashboard: it loads the baked JSON,
// renders the reported-vs-enforced scorecards (two KR signals + a context signal)
// with charts, shows a verdict per card and the exclusion footnote, and logs no
// console errors.

test('renders the scorecards: primary reports stat, three comparisons, chart, verdict', async ({ page }) => {
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));

  await page.goto('/theft/index.html', { waitUntil: 'domcontentloaded' });

  await expect(page.locator('.scorecard')).toHaveCount(3);
  await expect(page.locator('.scorecard__title')).toHaveText([
    'Shoplifting', 'Commercial burglary & robbery', 'Motor vehicle theft reports by recorded location',
  ]);

  // the two committed KRs render up top; vehicle (context) is demoted below the concentration map
  await expect(page.locator('#cards .scorecard__title')).toHaveText([
    'Shoplifting', 'Commercial burglary & robbery',
  ]);
  await expect(page.locator('#vehicle-cards .scorecard__title')).toHaveText(['Motor vehicle theft reports by recorded location']);
  const shoplifting = page.locator('#cards .scorecard').first();
  await expect(shoplifting.locator('.scorecard__desc')).toHaveText('Theft of goods from a store (Larceny Theft – Shoplifting)');
  await expect(page.locator('#cards .primary__eyebrow')).toHaveText(['Reports open at filing', 'Reports open at filing']);
  const mapY = await page.locator('#shoplifting-map-section').boundingBox();
  const vehY = await page.locator('#vehicle-context').boundingBox();
  expect(vehY.y).toBeGreaterThan(mapY.y);   // context sits after the KR map, not beside the KRs

  // primary reports figure per card + a chart
  await expect(page.locator('.primary__num')).toHaveCount(3);
  await expect(page.locator('.chart-host svg')).toHaveCount(3);

  // three reference comparisons per card (last month / a year ago / typical month)
  await expect(page.locator('.chip')).toHaveCount(9);
  await expect(page.locator('.chip__label')).toContainText([
    'vs last month', /^[A-Z][a-z]+ reports$/, 'vs typical month',
    'vs last month', /^[A-Z][a-z]+ reports$/, 'vs typical month',
    'vs last month', 'vs a year ago', 'vs typical month',
  ]);

  // each card carries a plain-language verdict
  await expect(page.locator('.verdict')).toHaveCount(3);
  for (const v of await page.locator('.verdict').allTextContents()) {
    expect(v.trim().length).toBeGreaterThan(0);
  }

  // the context signal (vehicle) is badged and suppresses the arrests axis
  const vehicle = page.locator('.scorecard').nth(2);
  await expect(vehicle.locator('.scorecard__desc')).toContainText('“Open or Active” when filed');
  await expect(vehicle.locator('.scorecard__desc')).toContainText('attempted thefts and recovered vehicles');
  await expect(vehicle.locator('.scorecard__desc')).toContainText('stolen outside San Francisco');
  await expect(vehicle.locator('.badge--context')).toContainText('Context');
  await expect(vehicle.locator('.context')).toHaveCount(0);

  expect(errors, `console errors: ${errors.join(' | ')}`).toEqual([]);
});

test('scorecards line up side by side and fit a narrow phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/theft/index.html#northern');
  await expect(page.locator('#cards wa-card:defined .chart-host svg')).toHaveCount(2);
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  const labels = page.locator('.chart-unsettled-label');
  const data = await (await page.request.get('/theft/data/aggregates.json')).json();
  await expect(labels).toHaveCount(data.latest_complete_month === data.latest_settled_month ? 0 : 3);
  expect(await labels.evaluateAll(els => els.every(el =>
    el.getBoundingClientRect().right <= el.ownerSVGElement.getBoundingClientRect().right
  ))).toBe(true);
  for (const width of [1366, 768]) {
    await page.setViewportSize({ width, height: 900 });
    for (const selector of ['.primary__num', '.chips', '.chart-host']) {
      const [left, right] = await page.locator(`#cards ${selector}`).evaluateAll(els =>
        els.map(el => el.getBoundingClientRect().top));
      expect(Math.abs(left - right), `${selector} at ${width}px`).toBeLessThan(1);
    }
  }
});

test('shows the SF-context strip: citywide trend + Northern share over time', async ({ page }) => {
  await page.goto('/theft/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.sf-context')).toHaveCount(3);
  const first = page.locator('.sf-context').first();
  await expect(first).toContainText('Citywide 12-mo trend');
  await expect(first).toContainText('Northern share of SF');
  await expect(first).toContainText('Last 12 months');
  await expect(first).toContainText(/vs \d+% since 2021/);
});

test('share counts stop at the evaluated month on all three Theft cards', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 850 });
  const data = await (await page.request.get('/theft/data/aggregates.json')).json();
  // Leave a full month as well as the partial month beyond the cutoff.
  const end = data.months.indexOf(data.latest_complete_month) - 1;
  data.latest_settled_month = data.months[end];
  await page.route('**/theft/data/aggregates.json', route => route.fulfill({ json: data }));
  await page.goto('/theft/#northern');
  for (const [key, signal] of Object.entries(data.signals)) {
    const details = page.locator('#share-' + key);
    await page.locator(`a[href="#share-${key}"]`).click();
    await expect(page).toHaveURL(/#northern$/);
    await expect(details.locator('summary')).toBeFocused();
    await expectShares(details.locator('.district-share'), signal.series.Northern.reported,
      signal.citywide.reported, end, 12);
    expect(await details.evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true);
  }
});

test('#citywide opens a first-class citywide focus (cards, no share/arrests context, citywide query links)', async ({ page }) => {
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));

  await page.goto('/theft/index.html#citywide', { waitUntil: 'domcontentloaded' });

  // Header reads Citywide, not "Citywide district".
  await expect(page.locator('.app-header__eyebrow')).toHaveText(/·\s*Citywide\s*·/);
  await expect(page.locator('#data-asof')).toContainText('Citywide');

  // All three cards still render off the baked citywide series.
  await expect(page.locator('.scorecard')).toHaveCount(3);
  await expect(page.locator('.primary__num')).toHaveCount(3);

  // Self-referential blocks are suppressed citywide: no "share of SF" strip, no arrests context.
  await expect(page.locator('.sf-context')).toHaveCount(0);
  await expect(page.locator('.district-share')).toHaveCount(0);
  await expect(page.locator('.context')).toHaveCount(0);
  await expect(page.locator('.legend__enforcement')).toHaveCount(0);
  await expect(page.locator('#fn-enforcement')).toBeHidden();
  await expect(page.locator('.chart-host path:not([stroke-dasharray="none"])')).toHaveCount(0);

  // Footnote query links point at the unfiltered citywide query (not an invalid police_district='Citywide').
  await expect(page.locator('#footnotes')).toContainText('Citywide count before location checks');
  await expect(page.locator('#footnotes')).not.toContainText("police_district='Citywide'");

  // The shoplifting concentration map lazy-loads on scroll and spans the whole city.
  await page.locator('#shoplifting-map-section').scrollIntoViewIfNeeded();
  await page.waitForTimeout(800);
  await expect(page.locator('#sm-map path.leaflet-interactive').first()).toBeVisible();

  expect(errors, `console errors: ${errors.join(' | ')}`).toEqual([]);
});

test('arrests appear as context below the chart, not as a headline', async ({ page }) => {
  await page.goto('/theft/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.context__head').first()).toContainText('citation or arrest');
  await expect(page.locator('.context__note').first()).toContainText('excluded from the open report total');
  // the enforcement-context block comes after the chart in the DOM
  const firstCard = page.locator('.scorecard').first();
  const chartY = await firstCard.locator('.chart-host').boundingBox();
  const ctxY = await firstCard.locator('.context').boundingBox();
  expect(ctxY.y).toBeGreaterThan(chartY.y);
});

test('only the blue line is dashed for the last 12 full months, excluding the partial month', async ({ page }) => {
  await page.goto('/theft/#northern');
  const data = await (await page.request.get('/theft/data/aggregates.json')).json();
  const complete = data.months.indexOf(data.latest_complete_month);
  const lastSolid = complete - 12;
  const recent = complete - 2;
  const month = (i, style) => new Date(data.months[i] + '-01T00:00:00')
    .toLocaleDateString('en-US', { month: style, year: 'numeric' });
  expect(data.latest_settled_month_arrests).toBe(data.months[lastSolid]);
  expect(data.arrest_context_month).toBe(data.months[recent]);
  await expect(page.locator('.chart-host path:not([stroke-dasharray="none"])')).toHaveCount(2);
  await expect(page.locator('#vehicle-cards .legend__enforcement')).toHaveCount(0);
  for (const key of ['shoplifting', 'commercial']) {
    const card = page.locator('#cards .scorecard').filter({ has: page.locator('#chart-' + key) });
    const series = data.signals[key].series.Northern;
    const count = series.arrests[recent];
    await expect(card.locator('.primary__num')).toHaveText(series.reported[data.months.indexOf(data.latest_settled_month)].toLocaleString('en-US'));
    await expect(card.locator('.context__row')).toHaveText(`${count} ${count === 1 ? 'report' : 'reports'} so far for ${month(recent, 'long')}`);
    await expect(card.locator('.context')).not.toContainText('%');
    await expect(card.locator('.legend__enforcement')).toContainText('Provisional from ' + month(lastSolid + 1, 'short'));
    await expect(card.locator('.location-coverage').last().locator('summary')).toContainText(data.arrest_context_month + '-01');

    // The dashed path connects to the last solid point and stops at the final full month.
    const paths = await card.locator('.chart-host svg').evaluate(svg => {
      const blue = getComputedStyle(svg).getPropertyValue('--chart-arrests').trim();
      return [...svg.querySelectorAll('path')].filter(p => p.getAttribute('stroke') === blue)
        .map(p => ({ dash: getComputedStyle(p).strokeDasharray, points: p.getAttribute('d').trim().split(/[ML]/).slice(1) }));
    });
    expect(paths).toHaveLength(2);
    expect(paths[0].dash).toBe('none');
    expect(paths[1].dash).not.toBe('none');
    expect(paths[0].points).toHaveLength(lastSolid + 1);
    expect(paths[1].points).toHaveLength(complete + 1 - lastSolid);
    expect(paths[1].points[0].trim()).toBe(paths[0].points.at(-1).trim());
  }
});

test('the filing delay footnote explains the date and preserves the selected district', async ({ page }) => {
  await page.goto('/theft/#citywide');
  await expect(page.locator('#fn-enforcement')).toBeHidden();
  await page.goto('/theft/#mission');
  const links = page.getByRole('link', { name: 'Why the blue line is dashed' });
  await expect(links).toHaveCount(2);
  await links.last().press('Enter');
  const note = page.locator('#fn-enforcement');
  await expect(note.locator('summary')).toBeFocused();
  await expect(note.locator('summary')).toBeInViewport();
  await expect(note).toContainText('month of the theft');
  await expect(note).toContainText('12 full months');
  await expect(note).toContainText('two full months');
  await expect(page).toHaveURL(/#mission$/);
  await page.getByRole('link', { name: 'How reporting delays are estimated' }).click();
  await expect(page.locator('#fn-settled summary')).toBeFocused();
  await expect(page.locator('#settle-method')).toBeVisible();
  await expect(page).toHaveURL(/#mission$/);
});

test('shows a prominent reporting-lag note and the evaluated month on each card', async ({ page }) => {
  await page.goto('/theft/index.html', { waitUntil: 'domcontentloaded' });

  // the note explains the lag and names the evaluated (settled) month
  const note = page.locator('#reporting-note');
  const data = await (await page.request.get('/theft/data/aggregates.json')).json();
  await expect(page.locator('#data-asof')).toContainText('Open report comparisons through');
  await expect(page.locator('#data-asof')).toContainText('Data retrieved');
  await expect(page.locator('.field-hint').first()).toContainText('months after filing');
  await expect(note).toContainText('Filing delays for business theft reports in Northern');
  await expect(note).toContainText('12-month trend');
  await expect(note).not.toContainText(data.solid_threshold_pct + '%');
  await expect(page.locator('body')).not.toContainText(/% complete/i);
  const method = page.locator('#settle-method');
  await expect(method).toBeHidden();
  await page.locator('#fn-settled summary').click();
  await expect(method).toContainText(data.settling.n.toLocaleString('en-US') + ' open reports');
  await expect(method).toContainText(data.settling.ref_window);
  await expect(method).toContainText(data.solid_threshold_pct + '% before rounding');
  await expect(method).toContainText('would have been filed');
  await expect(method).toContainText('additional time to appear on DataSF');

  // each card prominently labels the month being evaluated
  await expect(page.locator('.evaluating')).toHaveCount(3);
  await expect(page.locator('.evaluating__tag').first()).toContainText('Latest month compared');

  // A positive count for a newer full month can appear as a preview.
  const peeks = page.locator('.primary__peek');
  if (data.latest_complete_month !== data.latest_settled_month) {
    await expect(note).toContainText('are provisional');
    const n = await peeks.count();
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThanOrEqual(3);
    await expect(peeks.first()).toContainText(/so far/);
    await expect(peeks.first()).not.toContainText('%');
    // every rendered peek shows a real (non-zero) count — the zero-suppression guard
    for (const strong of await peeks.locator('strong').allTextContents()) {
      expect(Number(strong.replace(/[^\d]/g, ''))).toBeGreaterThan(0);
    }
  } else {
    await expect(note).not.toContainText('are provisional');
    await expect(peeks).toHaveCount(0);
  }

  // the note appears above the footnotes in the DOM
  const noteY = await note.boundingBox();
  const fnY = await page.locator('#footnotes').boundingBox();
  expect(fnY.y).toBeGreaterThan(noteY.y);
});

test('a newer month shows counts only and revisions stay with the affected card', async ({ page }) => {
  const data = await (await page.request.get('/theft/data/aggregates.json')).json();
  data.latest_settled_month = data.months[data.months.indexOf(data.latest_complete_month) - 1];
  data.revisions = { from: '2026-10-14', flags: [
    { key: 'shoplifting', district: 'Citywide', date: '2026-06', kind: 'Monthly reports', before: 128, after: 232 },
  ] };
  await page.route('**/theft/data/aggregates.json', route => route.fulfill({ json: data }));
  await page.goto('/theft/index.html#citywide');
  await expect(page.locator('.primary__peek').first()).toContainText('so far');
  await expect(page.locator('.primary__peek').first()).not.toContainText('%');
  await expect(page.locator('#reporting-note')).toContainText('are provisional');
  await expect(page.locator('.report-revisions')).toHaveCount(1);
  const note = page.locator('#cards .scorecard').first().locator('.report-revisions');
  await note.locator('summary').click();
  await expect(note).toContainText('Jun 2026 · 128 → 232');
  await page.goto('/theft/index.html#northern');
  await expect(page.locator('#data-asof')).toContainText('Northern');
  await expect(page.locator('.report-revisions')).toHaveCount(0);
});

test('renders the vehicle-theft detail section: type mix, reported-hour histogram, top corners', async ({ page }) => {
  await page.goto('/theft/index.html', { waitUntil: 'domcontentloaded' });
  const detail = page.locator('#detail-sections .detail');
  await expect(detail).toHaveCount(1);
  await expect(detail.locator('.detail__head')).toHaveText('Motor vehicle theft reports in depth · Northern');
  await expect(detail.locator('.detail__note')).toContainText('from 2018 onward, regardless of their status when filed');
  await expect(detail.locator('.detail__note')).toContainText('starts in 2021 and includes only reports marked “Open or Active” when filed');

  // vehicle-type mix bars (auto/truck/motorcycle/other) + a reported-hour histogram of 24 bars
  await expect(detail.locator('.tbar')).toHaveCount(4);
  await expect(detail.locator('.hours .hour-bar')).toHaveCount(24);
  // exactly one peak hour is highlighted
  await expect(detail.locator('.hour-bar--peak')).toHaveCount(1);
  // the histogram is explicitly labelled as reported (not occurrence) hour
  await expect(detail).toContainText(/incident hour/i);
  // top corners render as ranked bars
  expect(await detail.locator('.cbar').count()).toBeGreaterThanOrEqual(1);
});

test('renders the shoplifting concentration map + scrubber (C/E)', async ({ page }) => {
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));

  await page.goto('/theft/index.html', { waitUntil: 'domcontentloaded' });

  // the section exists with its mandatory single-store reporting caveat
  const section = page.locator('#shoplifting-map-section');
  await expect(section).toBeVisible();
  await expect(section.locator('#sm-heading')).toHaveText('Shoplifting reports by intersection');
  await expect(section.locator('.sm-lead')).toContainText('reports marked “Open or Active” when filed');
  await expect(section.locator('.sm-caveat')).toContainText(/one store/i);

  // the map is deferred (IntersectionObserver) — scroll it in, then it initializes
  await section.scrollIntoViewIfNeeded();
  await page.waitForSelector('#sm-map path.leaflet-interactive');

  // scrubber: five presets, a brushable strip, only shade the newest complete month while it is settling
  await expect(page.locator('#sm-presets .sm-seg[data-preset]')).toHaveCount(5);
  expect(await page.locator('#sm-strip .sm-bar').count()).toBeGreaterThan(12);
  const data = await (await page.request.get('/theft/data/aggregates.json')).json();
  await expect(page.locator('#sm-strip .sm-bar.is-settling'))
    .toHaveCount(Number(data.latest_complete_month !== data.latest_settled_month));

  // count-sized markers + a ranked side list + the cross-street search box
  expect(await page.locator('#sm-map path.leaflet-interactive').count()).toBeGreaterThan(0);
  expect(await page.locator('#sm-list .sm-rank').count()).toBeGreaterThan(0);
  const mapData = await (await page.request.get('/theft/data/shoplifting-map.json')).json();
  async function checkShares(start) {
    const counts = mapData.districts.Northern.map(c => Object.entries(c.m)
      .reduce((sum, [m,n]) => sum + (m >= start && m <= mapData.latest_complete_month ? n : 0), 0));
    const total = counts.reduce((a, n) => a + n, 0);
    await expect(page.locator('#sm-share-base')).toContainText(total.toLocaleString('en-US') + ' mapped reports');
    const first = Math.max(...counts);
    await expect(page.locator('.sm-rank__val').first()).toHaveText(`${first} · ${Math.round(first / total * 100)}%`);
  }
  await checkShares(mapData.lurie_month);
  const firstRank = page.locator('#sm-list .sm-rank').first();
  const firstCount = Number(await firstRank.getAttribute('data-n'));
  await firstRank.click();
  const rows = await mapRows(page, '#sm-map .map-download');
  expect(columnTotal(rows)).toBe(firstCount);
  const notes = '#shoplifting-map-section + .coverage-notes';
  await page.locator(notes + ' summary').first().click();
  const all = await mapRows(page, notes + ' .map-download');
  await expect(page.locator('#sm-share-base')).toContainText(columnTotal(all).toLocaleString('en-US') + ' mapped reports');
  await expect(page.locator('#sm-search .map-search-input')).toHaveCount(1);

  // switching the window preset re-labels and re-aggregates
  const label = page.locator('#sm-window-label');
  await expect(label).toContainText('mo)');
  const before = await label.textContent();
  await page.locator('#sm-presets .sm-seg', { hasText: 'All time' }).click();
  await expect(label).not.toHaveText(before);
  await expect(label).toContainText('Jan 2021');   // history starts 2021 (2020 excluded) — stable anchor
  await checkShares(mapData.months[0]);

  expect(errors, `console errors: ${errors.join(' | ')}`).toEqual([]);
});

test('shows the excluded-category footnote (D9)', async ({ page }) => {
  await page.goto('/theft/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#exclusion-note')).toContainText('Theft from Merchant or Library');
});

test('counting footnote opens without losing the district and explains separate follow-ups', async ({ page }) => {
  await page.goto('/theft/#mission');
  const note = page.locator('#fn-counting');
  await expect(note).toHaveJSProperty('open', false);
  await page.getByRole('link', { name: 'How police reports are counted' }).press('Enter');
  await expect(note.locator('summary')).toBeFocused();
  await expect(note.locator('summary')).toBeInViewport();
  await expect(note.getByText('Each police report counts once per measure.')).toBeVisible();
  await expect(note).toContainText('A later arrest doesn’t change the status on the original report');
  await expect(note).toContainText('whether the case is still open or who filed the report');
  await expect(note).toContainText('supplemental report');
  await expect(note).toContainText('counts separately');
  await expect(page).toHaveURL(/#mission$/);
  await expect(page.locator('#district-measure')).toContainText('Street robbery');
  await expect(page.locator('#district-measure')).toContainText('regardless of their status when filed');
  for (const id of ['shoplifting', 'commercial', 'vehicle', 'excluded']) {
    const href = await page.locator(`#fn-${id} a`).getAttribute('href');
    expect(new URL(href).searchParams.get('$query')).toContain('count(distinct incident_id)');
  }
});

test('source footnotes render with rationale and runnable query links', async ({ page }) => {
  await page.goto('/theft/index.html', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#footnotes li');

  await expect(page.getByText(/A report’s coordinates determine its district/)).toHaveCount(1);
  const before = page.url();
  const note = page.locator('#cards .location-coverage:has(.district-method-link)').first();
  await note.locator('summary').click();
  await note.locator('.district-method-link').press('Enter');
  await expect(page.locator('#fn-geography')).toBeFocused();
  await expect(page).toHaveURL(before);

  // a footnote per tracked signal + the exclusion + the axes note
  await expect(page.locator('#fn-shoplifting')).toContainText('Shoplifting');
  await expect(page.locator('#fn-commercial')).toContainText('Commercial');
  await expect(page.locator('#fn-excluded')).toContainText('Theft from Merchant or Library');
  await expect(page.locator('#fn-axes')).toContainText('who filed the report');
  await expect(page.locator('#fn-axes')).toContainText('Cite or Arrest Adult');
  await expect(page.locator('#fn-vehicle')).toContainText('context'); // vehicle shown as context

  // each footnote ref in the source text jumps to a real footnote
  const refs = await page.locator('.fnref').evaluateAll(a => a.map(x => x.getAttribute('href')));
  expect(refs).toEqual(expect.arrayContaining(['#fn-shoplifting', '#fn-commercial', '#fn-excluded', '#fn-axes', '#fn-settled', '#fn-geography']));
  for (const href of refs) {
    await expect(page.locator(href)).toHaveCount(1);
  }

  // exact queries are runnable Socrata links
  const links = await page.locator('#footnotes a[href*="data.sf.gov/resource"]').count();
  expect(links).toBeGreaterThanOrEqual(3);
});

test('business cards show counts for the repeated month and keep the standalone vehicle percentage', async ({ page }) => {
  await page.goto('/theft/index.html', { waitUntil: 'domcontentloaded' });
  const data = await (await page.request.get('/theft/data/aggregates.json')).json();
  const i = data.months.indexOf(data.latest_settled_month);
  const counts = ['shoplifting', 'commercial'].map(key => {
    const s = data.signals[key].series.Northern.reported;
    return `${s[i].toLocaleString('en-US')} vs ${s[i - 12].toLocaleString('en-US')}`;
  });
  await expect(page.locator('#cards .chip__counts')).toHaveText(counts);
  await expect(page.locator('#cards .year-tags .year-tag:nth-child(2)')).toHaveCount(2);
  await expect(page.locator('#vehicle-cards .chip__delta')).toHaveCount(3);
  await expect(page.locator('.chip__delta')).toHaveCount(7);
  for (const d of await page.locator('.chip__delta').allTextContents()) {
    expect(d).toMatch(/^(?:[▲▼] [<>]?\d+(?:\.\d+)?%|→ 0%|[\d,]+ vs (?:<1|[\d,.]+)|—)$/);
  }
});

test('ratings retain the difference between 4.90%, 5.02% and no change', async ({ page }) => {
  const data = await (await page.request.get('/theft/data/aggregates.json')).json();
  const end = data.months.indexOf(data.latest_settled_month);
  for (const [key, prior, cur] of [['shoplifting',102,107], ['commercial',279,265], ['vehicle',16,16]]) {
    const series = data.signals[key].series.Northern.reported;
    series.fill(0, end - 23, end + 1);
    series[end - 12] = prior;
    series[end] = cur;
  }
  await page.route('**/theft/data/aggregates.json', route => route.fulfill({ json: data }));
  await page.goto('/theft/#northern');
  await expect(page.locator('#cards .badge')).toHaveText(['Little change', 'Falling']);
  await expect(page.locator('.primary__trend')).toHaveText([
    '12-mo trend ▲ 4.90%', '12-mo trend ▼ 5.02%', '12-mo trend 16 vs 16',
  ]);
});

test('empty months have no shoplifting bar and remain selectable by pointer and keyboard', async ({ page }) => {
  const data = await (await page.request.get('/theft/data/shoplifting-map.json')).json();
  const end = data.months.indexOf(data.latest_complete_month);
  const corner = data.districts.Tenderloin[0];
  data.districts.Tenderloin = [{ ...corner, m: { [data.months[0]]: 500, [data.months[end]]: 1 } }];
  await page.route('**/theft/data/shoplifting-map.json', route => route.fulfill({ json: data }));
  await page.goto('/theft/#tenderloin');
  await page.locator('#shoplifting-map-section').scrollIntoViewIfNeeded();
  const strip = page.locator('#sm-strip');
  const empty = strip.locator('.sm-month').nth(end - 1);
  await expect(page.locator('.sm-lead')).toContainText('Circle sizes are approximate');
  await expect(empty).toHaveAttribute('title', /0 reports/);
  await expect(empty.locator('.sm-bar')).toHaveCSS('height', '0px');
  await expect(strip.locator('.sm-bar').last()).toBeVisible();
  expect((await empty.boundingBox()).height).toBeGreaterThan(35);
  await empty.click({ position: { x: 2, y: 3 } });
  await expect(strip.locator('.is-in')).toHaveCount(1);
  await expect(empty).toHaveClass(/is-in/);
  await expect(empty).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(page.locator('#sm-share-base')).toHaveText('No mapped reports for these dates');
  await expect(page.locator('#sm-map path.leaflet-interactive')).toHaveCount(0);
  await strip.press('Shift+ArrowRight');
  await expect(strip.locator('.is-in')).toHaveCount(2);
  await expect(page.locator('#sm-share-base')).toHaveText('Share of 1 mapped report');
  await strip.press('ArrowLeft');
  await expect(empty).toHaveClass(/is-in/);
  await expect(strip.locator('.is-in')).toHaveCount(1);
});

test('low counts have integer gridlines and zero references show both counts', async ({ page }) => {
  const data = await (await page.request.get('/theft/data/aggregates.json')).json();
  const series = data.signals.vehicle.series.Northern.reported;
  data.signals.commercial.series.Northern.reported.fill(0);
  series.fill(0);
  series[data.months.indexOf(data.latest_settled_month)] = 1;
  series[data.months.indexOf(data.latest_complete_month) + 1] = 100;
  await page.route('**/theft/data/aggregates.json', route => route.fulfill({ json: data }));
  await page.goto('/theft/#northern');
  const card = page.locator('#vehicle-cards');
  await expect(card.locator('.chip__delta').first()).toHaveText('1 vs 0');
  await expect(card.locator('.chip__delta').nth(1)).toHaveText('1 vs 0');
  await expect(card.locator('.primary__trend')).toContainText('1 vs 0');
  await expect(card.locator('.chip__detail').last()).toContainText('avg <1/mo');
  await expect(page.locator('#cards .scorecard').filter({ has: page.locator('#chart-commercial') })
    .locator('.chip__delta')).toHaveText(['0 vs 0', '0 vs 0']);
  await expect(card.locator('.chart-axis[text-anchor="end"]:not(.chart-unsettled-label)')).toHaveText(['0', '1', '2']);
});

test('shoplifting context uses the district map, complete periods and citywide exclusions', async ({page}) => {
  const data = await (await page.request.get('/theft/data/aggregates.json')).json();
  const map = await (await page.request.get('/theft/data/shoplifting-map.json')).json();
  await page.goto('/theft/#northern');
  const ctx = page.locator('#cards .shoplifting-context');
  await ctx.locator('summary').click();
  const end = data.months.indexOf(data.latest_settled_month)+1;
  for (const n of [12,3]) {
    const dates = data.months.slice(end-n,end);
    const top = Math.max(...map.districts.Northern.map(c => dates.reduce((a,m) => a+(c.m[m] || 0),0)));
    const total = data.signals.shoplifting.series.Northern.reported.slice(end-n,end).reduce((a,b) => a+b,0);
    await expect(ctx).toContainText(`${top} of ${total} reports`);
  }
  await expect(ctx).toContainText('Citywide exclusions');
  await expect(page.locator('#fn-axes a')).toHaveCount(2);
  for (const href of await page.locator('#fn-axes a').evaluateAll(links => links.map(l=>l.href))) {
    const sql = new URL(href).searchParams.get('$query');
    expect(sql).toContain('GROUP BY date_trunc_ym(incident_date)');
    expect(sql).toContain('Cite or Arrest Adult');
  }
  for (const name of ['vehicle-counts', 'filing-delays']) {
    const link = page.locator(`a[download][href$="${name}.csv"]`);
    const res = await page.request.get('/theft/' + await link.getAttribute('href'));
    expect(res.ok()).toBe(true);
    expect((await res.text()).split('\n').length).toBeGreaterThan(20);
  }
});
