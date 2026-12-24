// Gate deployment on the homepage rendering dashboard links independently of intervention data.
import { test, expect } from '../../tests/e2e-base.js';
import { comparisonDates, yearChanges, yearRanges } from '../../shared/report-changes.js';
import { reconcile } from '../../shared/locations.js';

const DASHBOARDS = ['drug', 'unhoused', 'theft'];

// Stubbed saved-interventions payload (the Worker isn't running in CI). Two items in different
// districts so the per-district filter (Phase 1) is exercised hermetically.
const SAVED = [
  // Northern item carries two photos (relative serve URLs, as the Worker projects them) so the
  // thumbnail column + "+N" badge are exercised hermetically.
  { id: 'a', url: '/hypothesis/?dp=drug&date=2026-05-11&what=alpha+report', what: 'alpha report', dp: 'drug', date: '2026-05-11', district: 'Northern', created: '2026-05-12T00:00:00Z',
    photos: [
      { id: 'p1', thumb: '/photos/a/p1?v=thumb', full: '/photos/a/p1?v=full', w: 1600, h: 1200, caption: 'before', uploaded_at: '2026-05-12T00:00:00Z' },
      { id: 'p2', thumb: '/photos/a/p2?v=thumb', full: '/photos/a/p2?v=full', w: 1600, h: 1200, caption: 'after', uploaded_at: '2026-05-12T00:00:00Z' },
    ] },
  { id: 'b', url: '/hypothesis/?dp=drug&date=2026-04-01&what=beta+report', what: 'beta report', dp: 'drug', date: '2026-04-01', district: 'Central', created: '2026-04-02T00:00:00Z' },
];

// A 1x1 transparent PNG so stubbed thumbnail requests resolve without hitting the real Worker.
const PNG_1x1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M8AAAMBAQDJ/pLvAAAAAElFTkSuQmCC', 'base64');

const errors = [];
test.beforeEach(async ({ page }) => {
  errors.length = 0;
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e)));
  // Serve the saved list from a stub (+ CORS header for the cross-origin GET) — hermetic, no Worker.
  await page.route('**/interventions', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'Access-Control-Allow-Origin': '*' },
    body: JSON.stringify({ items: SAVED }),
  }));
  // Serve any photo bytes from a stub so thumbnails resolve hermetically (no Worker in CI).
  await page.route('**/photos/**', route => route.fulfill({
    status: 200, contentType: 'image/png',
    headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=31536000, immutable' },
    body: PNG_1x1,
  }));
});

test('landing page renders links to every dashboard without errors', async ({ page }) => {
  await page.goto('/index.html');

  // The district picker and cards render even when intervention data is unavailable.
  await expect(page.locator('.district-tab')).toHaveCount(11);   // Citywide + 10 SFPD districts

  // each OKR dashboard is linked from the page (cards are rendered in the tab content)
  for (const slug of DASHBOARDS) {
    // hrefs now carry the selected-district hash (e.g. ./drug/#northern), so match by prefix.
    const links = page.locator(`a.okr-card[href^="./${slug}/"]`);
    expect(await links.count(), `expected a link to ./${slug}/`).toBeGreaterThan(0);
    await expect(links.first()).toBeVisible();
  }

  // the self-serve hypothesis tool is linked; its href now carries the selected
  // district (e.g. ./hypothesis/?district=Northern) to pre-fill the form, so match by prefix.
  await expect(page.locator('a[href^="./hypothesis/"]').first()).toBeVisible();
  // the stops tool card must keep its own link (the district rewrite targets only the hypothesis card)
  await expect(page.locator('.tool-card[href="./stops/"]')).toBeVisible();
  await expect(page.locator('.tool-card[href^="./hypothesis/"]')).toHaveCount(1);

  // a broken app.js load or failed TSV fetch would surface as a console/page error
  expect(errors).toEqual([]);
});

test('all 10 districts + Citywide render as pills; Citywide routes cards to #citywide', async ({ page }) => {
  // Stub the live emerging-signal counts so the KR3 badges resolve hermetically.
  await page.route('**/wg3w-h783.json*', route => route.fulfill({
    status: 200, contentType: 'application/json',
    headers: { 'Access-Control-Allow-Origin': '*' },
    body: JSON.stringify([{ count: '7' }]),
  }));

  await page.goto('/index.html');
  await expect(page.locator('.district-tab')).toHaveCount(11);

  // The Citywide pill is first and carries a distinct class; the 6 new districts are present.
  await expect(page.locator('.district-tab--citywide')).toHaveCount(1);
  for (const d of ['Southern', 'Bayview', 'Park', 'Richmond', 'Ingleside', 'Taraval']) {
    await expect(page.locator(`.district-tab[data-district="${d}"]`)).toBeVisible();
  }

  // A new district (Bayview) resolves: clicking it points every OKR card at ./<dash>/#bayview.
  await page.locator('.district-tab[data-district="Bayview"]').click();
  await expect(page.locator('a.okr-card[href$="#bayview"]').first()).toBeVisible();

  // Citywide is a first-class scope: cards drill through to <dash>/#citywide.
  await page.locator('.district-tab[data-district="Citywide"]').click();
  const cwCards = page.locator('a.okr-card[href$="#citywide"]');
  expect(await cwCards.count()).toBeGreaterThan(0);
  await expect(cwCards.first()).toBeVisible();

  // Deep-link #citywide selects the Citywide pill on load.
  await page.goto('/index.html#citywide');
  await expect(page.locator('.district-tab[data-district="Citywide"].is-active')).toHaveCount(1);

  expect(errors).toEqual([]);
});

test('KR tickers show three YoY change chips (2wk / 1mo / 3mo) on baked cards', async ({ page }) => {
  // Stub the live emerging-signal counts (wg3w-h783) so the district KR3 badges resolve hermetically
  // and any console error left is a real baked-path fault (undefined series_weekly/weeks access).
  await page.route('**/wg3w-h783.json*', route => route.fulfill({
    status: 200, contentType: 'application/json',
    headers: { 'Access-Control-Allow-Origin': '*' },
    body: JSON.stringify([{ count: '7' }]),
  }));

  await page.goto('/index.html');
  await expect(page.locator('.district-tab')).toHaveCount(11);   // Citywide + 10 SFPD districts

  // The header row exposes exactly the three timeframe columns, in fresh→stale order.
  const cols = await page.locator('.kr-ticker--header').first().locator('.kr-ticker__col').allTextContents();
  expect(cols.map(c => c.trim())).toEqual(['2wk', '1mo', '3mo']);

  // A baked KR row (drug "Drug-related dispatch records" reads the local aggregates.json) renders three badges.
  const row = page.locator('.kr-ticker', { hasText: 'Drug-related dispatch records' }).first();
  const badges = row.locator('.kr-ticker__badge');
  await expect(badges).toHaveCount(3);
  await expect(badges.nth(0)).toHaveAttribute('title', /^(The latest two weeks compared with a year earlier|2 weeks vs last year’s|2 weeks · No records)/);
  await expect(badges.nth(1)).toHaveAttribute('title', /^1 month (vs last year|· No records)/);
  await expect(badges.nth(2)).toHaveAttribute('title', /^3 months (vs last year|· No records)/);
  const arrests = page.locator('[data-signal="dealer_arrests"] .kr-ticker__badge').first();
  await expect(arrests).toHaveAttribute('title', /^(Two weeks compared with a year earlier, allowing time for late reports|2 weeks vs last year’s|2 weeks · No records)/);
  for (const badge of await page.locator('.kr-ticker--counts').all()) {
    await expect(badge).toHaveText(/^\d+ vs \d+$/);
  }

  const fraud = page.locator('.kr-ticker[data-signal="fraud"]');
  await expect(fraud.locator('.kr-ticker__dates')).toContainText('Provisional');
  await expect(fraud.locator('.kr-ticker--counts')).toHaveCount(3);
  for (const tag of await fraud.locator('.kr-ticker__badge').all()) {
    await expect(tag).toHaveText(/^\d+ vs \d+$/);
    await expect(tag).toHaveAttribute('title', /compared with/);
  }
  expect(await page.evaluate(() => performance.getEntriesByType('resource')
    .some(r => r.name.includes('wg3w-h783.json')))).toBe(false);

  // No undefined series_weekly/weeks access anywhere during render.
  expect(errors).toEqual([]);
});

test('homepage changes match the same district and dates on each dashboard', async ({ page }) => {
  await page.goto('/index.html#northern');
  await expect(page.locator('#coverage-metrics details')).toHaveCount(7);
  // The homepage shows short tooltips. Its source disclosures carry the exact date ranges.
  const ranges = await page.locator('#coverage-metrics details').evaluateAll(notes =>
    notes.map(note => [...note.querySelectorAll('li > strong')].map(el => el.textContent)));
  const allRows = await page.locator('.kr-ticker[data-signal]').evaluateAll((rows, ranges) => rows.map((row, i) => ({
    signal: row.dataset.signal,
    path: row.closest('a').pathname,
    changes: [...row.querySelectorAll('.kr-ticker__badge')].map(b => b.textContent),
    periods: [...row.querySelectorAll('.kr-ticker__dates span')].slice(1).map(d => d.innerText.split('\n')[0]),
    ranges: ranges[i],
  })), ranges);
  expect(allRows).toHaveLength(7);
  expect(allRows.map(row => row.signal)).toContain('cfs_presence');
  for (const slug of DASHBOARDS) {
    await page.goto('/' + slug + '/#northern');
    const expected = allRows.filter(row => row.path === '/' + slug + '/');
    const data = await (await page.request.get('/' + slug + '/data/aggregates.json')).json();
    await expect(page.locator('.year-changes')).toHaveCount(expected.length);
    for (const row of expected) {
      const tags = page.locator(`.year-changes[data-signal="${row.signal}"] .year-tag`);
      await expect(tags).toHaveCount(3);
      await expect(tags.locator('strong')).toHaveText(row.changes);
      const dates = comparisonDates(data, row.signal);
      const datesOnPage = page.locator(`.year-changes[data-signal="${row.signal}"] .comparison-dates span`);
      await expect(datesOnPage).toHaveText(dates.map(d => d.full));
      expect(row.periods).toEqual(dates.map(d => d.label));
      if (row.signal === 'fraud') {
        await expect(page.locator('#district-measure .change-label')).toContainText(/Provisional counts through \w{3} \d{4}/);
        await expect(page.locator('#district-measure .year-tag--nodata')).toHaveCount(3);
        await expect(page.locator('#district-measure .year-tags')).not.toContainText('%');
      }
      expect(row.ranges).toHaveLength(6);
      const titles = await tags.evaluateAll(els => els.map(el => el.title));
      row.ranges.forEach((range, i) => expect(titles[Math.floor(i / 2)]).toContain(range));
    }
  }
});

test('Dates and counts opens the selected district and reconciles both years on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/index.html#mission');
  const link = page.getByRole('link', { name: 'Dates and counts', exact: true });
  await expect(page.locator('#coverage-metrics details')).toHaveCount(7);
  await link.press('Enter');
  await expect(page.locator('#comparison-counts')).toBeFocused();
  await expect(page.locator('#comparison-counts')).toBeInViewport();
  await expect(page.locator('#comparison-counts')).toHaveText('Dates and counts · Mission');
  await expect(page.locator('#comparison-note')).toContainText('earlier count was zero');
  await expect(page.locator('#comparison-note')).toContainText('fewer than 20 records');
  await expect(page).toHaveURL(/#mission$/);
  const section = page.locator('#coverage-metrics details').filter({ hasText: 'Dealer arrests' });
  await section.locator('summary').click();
  const table = section.locator('.comparison-counts');
  await expect(table).toBeVisible();
  const counts = await table.locator('td strong').allTextContents();
  const data = await (await page.request.get('/drug/data/aggregates.json')).json();
  const earlierAndLater = yearChanges(data, null, 'dealer_arrests', 'Mission');
  expect(counts).toEqual(earlierAndLater.flatMap(c => [c.now, c.prior]).map(n => n.toLocaleString('en-US')));
  const badges = page.locator('[data-signal="dealer_arrests"] .kr-ticker__badge');
  await expect(badges).toHaveText(earlierAndLater.map(c => c.text));
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.locator('.district-tab[data-district="Citywide"]').click();
  await expect(page.locator('#comparison-counts')).toHaveText('Dates and counts · Citywide');
});

test('shoplifting compares both years of citywide exclusions even in a single district', async ({ page }) => {
  await page.goto('/#northern');
  const data = await (await page.request.get('/theft/data/aggregates.json')).json();
  const locations = await (await page.request.get('/theft/data/locations.json')).json();
  const ranges = yearRanges(data, 'shoplifting');
  await page.getByRole('link', { name: 'Dates and counts', exact: true }).click();
  for (const district of ['Northern', 'Citywide']) {
    if (district === 'Citywide') await page.locator('.district-tab[data-district="Citywide"]').click();
    const section = page.locator('#coverage-metrics details').filter({ has: page.locator('summary', { hasText: 'Shoplifting' }) });
    await section.locator('summary').click();
    await expect(section).toContainText('“Open or Active” when filed');
    await expect(section).toContainText('A later arrest doesn’t change the status on the original report');
    const table = section.locator('.comparison-counts');
    const rows = ranges.map(span => reconcile(locations, 'shoplifting', district, span));
    await expect(table.locator('td strong')).toHaveText(rows.map(r => r.count.toLocaleString('en-US')));
    await expect(table.locator('.comparison-exclusions th')).toHaveText(Array(3).fill('Excluded citywide'));
    await expect(table.locator('.comparison-exclusions td')).toHaveText(
      rows.map(r => (r.eligible - r.included).toLocaleString('en-US')));
  }
});

test('zero, small and unavailable counts stay distinct at every duration', () => {
  const data = { latest_complete_month: '2026-12', latest_complete_week: '2026-12-28',
    signals: { sample: { series: {}, series_weekly: {} } } };
  const ranges = yearRanges(data, 'sample');
  // Supply independent monthly and weekly series with the same totals at all three lengths.
  data.months = ['2025-10','2025-11','2025-12','2026-10','2026-11','2026-12'];
  data.weeks = [ranges[1][0], '2025-12-29', ranges[0][0], '2026-12-28'];
  expect(comparisonDates(data,'sample').map(d => d.full)).toEqual(['Dec 21–Jan 3, 2026–27','Dec 2026','Oct–Dec 2026']);
  for (const [prior, now, text] of [[0,22,'22 vs 0'], [0,0,'0 vs 0'], [1,6,'6 vs 1'],
    [19,0,'0 vs 19'], [20,0,'0 vs 20'], [20,25,'↑25%'], [40,81,'↑103%'], [120,111,'↓8%'],
    [16,16,'16 vs 16'], [20,20,'→0%'], [400,399,'↓<1%'], [400,401,'↑<1%']]) {
    data.signals.sample.series.Mission = [0,0,prior,0,0,now];
    data.signals.sample.series_weekly.Mission = [prior,0,now,0];
    const tags = yearChanges(data,null,'sample','Mission');
    expect(tags.map(c => c.text)).toEqual([text,text,text]);
    expect(tags.every(c => c.low === text.includes(' vs '))).toBe(true);
    if (Math.min(prior, now) < 20) expect(tags.every(c => c.showCounts && c.tone === 'nodata')).toBe(true);
  }
  data.signals.sample.series.Mission[2] = null;
  data.signals.sample.series_weekly.Mission[1] = null;
  expect(yearChanges(data,null,'sample','Mission').map(c => c.text)).toEqual(['—','—','—']);
  expect(yearChanges(data,null,'sample','Park').map(c => c.text)).toEqual(['—','—','—']);
});

test('a revised count is marked only on the affected homepage measure and district', async ({ page }) => {
  const data = await (await page.request.get('/theft/data/aggregates.json')).json();
  data.revisions = { flags: [
    { key: 'shoplifting', district: 'Northern', period: 'count', date: data.latest_settled_month },
    { key: 'commercial', district: 'Northern', period: 'count', date: data.months[0] },
  ] };
  await page.route('**/theft/data/aggregates.json', route => route.fulfill({ json: data }));
  await page.goto('/index.html#northern');
  const notice = page.locator('.kr-ticker small', { hasText: 'Earlier figures revised' });
  await expect(notice).toHaveCount(1);
  await expect(page.locator('.kr-ticker[data-signal="shoplifting"]')).toContainText('Earlier figures revised');
  await page.goto('/index.html#mission');
  await expect(page.locator('.kr-ticker[data-signal="street_robbery"]')).toBeVisible();
  await expect(notice).toHaveCount(0);
});

test('dispatch sources match both dashboards for all three comparison periods', async ({ page }) => {
  await page.goto('/index.html#citywide');
  await page.locator('#location-coverage > summary').click();
  const measures = [
    ['cfs_presence', 'unhoused', 'Unhoused dispatch records'],
    ['cfs_drug', 'drug', 'Drug-related dispatch records'],
  ];
  const values = async panel => {
    const result = [];
    for (const i of [1, 0, 2]) {
      await panel.locator('label').nth(i).click();
      const table = panel.locator('table:visible');
      await expect(table.locator('tbody th')).toHaveText(['911 dispatch center', '311 via HSOC', 'Total']);
      const cells = await table.locator('tbody td').allTextContents();
      const num = i => Number(cells[i].replaceAll(',', ''));
      for (const j of [0, 1]) expect(num(j) + num(j+3)).toBe(num(j+6));
      result.push(cells);
    }
    return result;
  };
  const home = {};
  for (const [key, , label] of measures) {
    await expect(page.locator(`[data-signal="${key}"] .kr-ticker__label`)).toHaveText(label);
    const block = page.locator(`[data-dispatch="${key}"]`);
    await block.locator('..').locator('summary').click();
    await expect(block.locator('caption:visible')).toContainText('1 month');
    home[key] = await values(block);
  }
  for (const [key, slug, label] of measures) {
    await page.goto('/' + slug + '/#citywide');
    await expect(page.locator(`[data-focus="${key}"] .scard__label`)).toContainText(label);
    const block = page.locator(`[data-dispatch="${key}"]`);
    await block.locator('..').locator('summary').click();
    expect(await values(block)).toEqual(home[key]);
    await page.locator('#tod-controls [data-tod="night"]').click();
    await expect(block.locator('caption:visible')).toContainText('Day only · 3 months');
    const tag = page.locator(`[data-signal="${key}"] .year-tag`).last();
    const counts = (await tag.getAttribute('title')).split(' · ').slice(1).map(text => text.split(' ')[0]);
    expect((await block.locator('table:visible tbody tr').last().locator('td').allTextContents()).slice(0,2))
      .toEqual(counts.reverse());
  }
});

test('the coverage footnote opens padded footer rows and preserves the selected district', async ({ page }) => {
  await page.goto('/index.html#central');
  const link = page.locator('.section-okrs a[href="#location-coverage"]');
  const disclosure = page.locator('footer #location-coverage');
  const metrics = disclosure.locator('#coverage-metrics details');
  const title = 'How reports are counted using the 2026 police district map';
  await expect(link).toHaveText(title);
  await expect(disclosure.locator(':scope > summary')).toHaveText(title);
  await expect(page.locator('.section-okrs details')).toHaveCount(0);
  await expect(disclosure).toHaveJSProperty('open', false);
  await expect(metrics).toHaveCount(7);
  await link.focus();
  await link.press('Enter');
  await expect(disclosure).toHaveJSProperty('open', true);
  await expect(disclosure.locator(':scope > summary')).toBeFocused();
  await expect(disclosure.locator(':scope > summary')).toBeInViewport();
  await expect(page).toHaveURL(/#central$/);
  await expect(metrics.last().locator('summary')).toHaveText('Dog bites');
  expect(await metrics.evaluateAll(rows => rows.every(row => {
    const style = getComputedStyle(row.querySelector('summary'));
    return !row.open && parseFloat(style.paddingBlockStart) > 0 && parseFloat(style.paddingInlineStart) > 0;
  }))).toBe(true);
  const dealer = metrics.filter({ has: page.locator('summary', { hasText: 'Dealer arrests' }) });
  await dealer.locator('summary').click();
  await expect(dealer.getByText('Each incident counts once', { exact: true })).toBeVisible();
  await expect(dealer).toContainText('booked or taken to jail');
  await expect(disclosure.getByText('Each incident counts once', { exact: true })).toHaveCount(1);
  await metrics.last().locator('summary').click();
  await expect(metrics.last().getByText('Each police report counts once per measure.')).toBeVisible();
  await expect(metrics.last()).toContainText('regardless of their status when filed');
  await expect(metrics.last()).not.toContainText('“Open or Active”');
  await expect(metrics.last()).toContainText('supplemental report');
  await expect(dealer).not.toContainText('supplemental report');
  for (const href of await metrics.last().locator('li a').filter({ hasText: 'Citywide count before location checks' })
    .evaluateAll(links => links.map(link => link.href))) {
    expect(new URL(href).searchParams.get('$query')).toContain('count(distinct incident_id)');
  }
  await expect(metrics.last().locator('ul')).toHaveCount(3);
  await expect(metrics.last().locator('li')).toHaveCount(6);
  const firstPeriod = metrics.last().locator('li').first();
  await expect(firstPeriod).toContainText('in the Central district');
  await expect(firstPeriod).toContainText('Citywide');
  await expect(firstPeriod.getByRole('link', { name: 'Citywide count before location checks' })).toHaveAttribute('href', /data\.sf\.gov\/resource\//);
  await page.locator('.district-tab[data-district="Northern"]').click();
  await expect(metrics.last()).toContainText('Fraud reports');
  await expect(disclosure).not.toContainText('Dog bites');
  await page.locator('.district-tab[data-district="Citywide"]').click();
  await metrics.first().locator('summary').click();
  await expect(metrics.first().locator('li').first()).toContainText('Citywide');
  await expect(disclosure).not.toContainText('in the Citywide district');
});

test('the source credit has space below it before the methodology section', async ({ page }) => {
  await page.goto('/index.html');
  const credit = page.locator('.app-footer small');
  await expect(credit).toContainText('SF OpenData');
  expect(await credit.evaluate(el => parseFloat(getComputedStyle(el).paddingBottom))).toBeGreaterThan(0);
  await expect(page.locator('#home-methodology summary')).toBeVisible();
});

test('failed saved list is distinct from an empty district and keeps available rows', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 850 });
  await page.route('**/data/interventions.tsv', route => route.fulfill({
    body: 'district\tintervention\tstatus\nNorthern\tStreet lighting\tactive\nCentral\tEarlier work\tclosed',
  }));
  await page.route('**/interventions', route => route.fulfill({ status: 503, headers: { 'Access-Control-Allow-Origin': '*' } }));
  await page.goto('/#northern');
  const panel = page.locator('.section-interventions');
  const notice = panel.getByRole('status');
  await expect(notice).toHaveText('Unable to load saved interventions. This list may be incomplete.');
  await expect(panel.locator('.intervention-row')).toHaveText(/Street lighting/);
  await expect(panel.locator('.intervention-empty')).toHaveCount(0);
  await page.locator('[data-district="Central"]').click();
  await expect(notice).toHaveText('Unable to load saved interventions.');
  await expect(panel.locator('.intervention-row, .intervention-empty, button')).toHaveCount(0);
  await page.locator('[data-district="Citywide"]').click();
  await expect(notice).toContainText('This list may be incomplete.');
  await expect(panel.locator('.intervention-row')).toHaveCount(1);
  await expect(panel).not.toContainText('Earlier work');
  await expect(page.locator('a.okr-card')).toHaveCount(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
});

test('a local table failure leaves saved rows and dashboard cards available', async ({ page }) => {
  await page.route('**/data/interventions.tsv', route => route.abort());
  await page.goto('/#northern');
  const panel = page.locator('.section-interventions');
  await expect(panel.getByRole('status')).toContainText('This list may be incomplete.');
  await expect(panel.locator('.intervention-row')).toContainText('Alpha report');
  await expect(page.locator('a.okr-card')).toHaveCount(3);
  await page.locator('[data-district="Mission"]').click();
  await expect(panel.getByRole('status')).toHaveText('Unable to load the full intervention list.');
  await expect(panel.locator('.intervention-empty')).toHaveCount(0);
});

test('late local rows and report counts preserve an open intervention draft', async ({ page }) => {
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  await page.route('**/theft/data/locations.json', async route => {
    await pending;
    await route.continue();
  });
  await page.route('**/data/interventions.tsv', async route => {
    await pending;
    await route.fulfill({ body: 'district\tintervention\nNorthern\tStreet lighting' });
  });
  await page.goto('/#northern');
  const panel = page.locator('.section-interventions');
  await expect(panel.getByRole('status')).toHaveText('Loading additional interventions…');
  await expect(panel.locator('.intervention-list')).toHaveAttribute('aria-busy', 'true');
  await panel.locator('.action-edit').click();
  // Wait for the components to upgrade and the saved record to populate the form.
  await expect(panel.locator('[data-ed="start_date"]')).toHaveJSProperty('value', SAVED[0].date);
  const title = panel.locator('[data-ed="intervention"]');
  await title.locator('input').fill('Unsaved draft');
  await panel.locator('.editor-cancel').focus();
  release();
  await expect(panel.locator('.intervention-row')).toHaveCount(2);
  await expect(page.locator('.okr-footnote')).toContainText('Updated');
  await expect(panel.locator('.intervention-list')).toHaveAttribute('aria-busy', 'false');
  await expect(panel.getByRole('status')).toBeEmpty();
  await expect(title).toHaveJSProperty('value', 'Unsaved draft');
  await expect(panel.locator('.editor-cancel')).toBeFocused();
  await panel.locator('.editor-cancel').click();
  await expect(panel.locator('.intervention-editor')).toHaveCount(0);
});

test('an invalid saved response cannot produce an empty list', async ({ page }) => {
  await page.route('**/interventions', route => route.fulfill({ json: { items: null } }));
  await page.goto('/#citywide');
  const panel = page.locator('.section-interventions');
  await expect(panel.getByRole('status')).toHaveText('Unable to load saved interventions.');
  await expect(panel.locator('.intervention-empty')).toHaveCount(0);
  await expect(panel.getByRole('button')).toHaveCount(0);
});

test('archived records leave no active interventions citywide', async ({ page }) => {
  await page.route('**/interventions', route => route.fulfill({ json: {
    items: SAVED.map((row, i) => ({ ...row, status: i ? 'closed' : 'closed_completed' })),
  } }));
  await page.goto('/#citywide');
  await expect(page.locator('.intervention-empty')).toHaveText('No active interventions citywide.');
  await expect(page.locator('.intervention-row')).toHaveCount(0);
});

test('the Interventions table lists saved interventions per district', async ({ page }) => {
  await page.goto('/index.html');
  await expect(page.locator('.district-tab')).toHaveCount(11);   // Citywide + 10 SFPD districts
  // The OKRs and Interventions sections now render together (no tabs).

  // default district Northern → its saved item, with the Target KR derived from dp=drug
  const table = page.locator('.intervention-table');
  await expect(table).toContainText('Alpha report');
  await expect(table).toContainText('Drug-related complaints');

  // switch to Central → Beta replaces Alpha
  await page.locator('.district-tab[data-district="Central"]').click();
  await expect(page.locator('.intervention-table')).toContainText('Beta report');
  await expect(page.locator('.intervention-table')).not.toContainText('Alpha report');

  // a district with no saved items → per-district empty state
  await page.locator('.district-tab[data-district="Mission"]').click();
  const empty = page.locator('.intervention-empty');
  await expect(empty).toHaveText('No active interventions in this district.');
  const gap = await empty.evaluate(el =>
    el.closest('.section-interventions').getBoundingClientRect().bottom - el.getBoundingClientRect().bottom);
  expect(gap).toBeLessThan(2);
});

test('a saved intervention with photos shows a thumbnail + overflow badge', async ({ page }) => {
  await page.goto('/index.html');
  await expect(page.locator('.district-tab')).toHaveCount(11);   // Citywide + 10 SFPD districts

  // Northern's Alpha item has two photos → one thumbnail image + a "+1" overflow badge.
  const thumb = page.locator('.intervention-cell--photo .intervention-thumb');
  await expect(thumb).toHaveCount(1);
  const img = thumb.locator('img');
  await expect(img).toBeVisible();
  // The relative serve URL is joined with the API base into an absolute /photos/ URL.
  await expect(img).toHaveAttribute('src', /\/photos\/a\/p1\?v=thumb$/);
  await expect(thumb.locator('.intervention-thumb__more')).toHaveText('+1');

  // Central's item has no photos → the thumbnail column auto-hides (no cell rendered).
  await page.locator('.district-tab[data-district="Central"]').click();
  await expect(page.locator('.intervention-cell--photo')).toHaveCount(0);

  expect(errors).toEqual([]);
});

test('archiving a saved intervention (from the inline editor) removes it from the list for good', async ({ page }) => {
  // Archiving reuses the close endpoint, which returns the updated (closed) item; the row then
  // leaves the view permanently. Archive lives inside the inline editor (Edit → Archive), not as a
  // standalone row button. There is NO "view closed" toggle — archived rows can never be shown.
  await page.route('**/interventions/*/close', route => route.fulfill({
    status: 200, contentType: 'application/json',
    headers: { 'Access-Control-Allow-Origin': '*' },
    body: JSON.stringify({ item: { ...SAVED[0], status: 'closed_completed' } }),
  }));
  page.on('dialog', d => d.accept());   // accept the confirm()

  await page.goto('/index.html');
  await expect(page.locator('.intervention-table')).toContainText('Alpha report');  // Northern, open

  // Open the inline editor for the row, then Archive from within it.
  await page.locator('.action-edit').first().click();
  await expect(page.locator('.intervention-editor')).toBeVisible();
  await page.locator('.editor-archive').click();

  // archived → gone from the list, with no toggle anywhere to bring it back. Northern's only
  // row was Alpha, so the table is replaced by the per-district empty state.
  await expect(page.locator('.section-interventions')).not.toContainText('Alpha report');
  await expect(page.locator('.view-closed-toggle')).toHaveCount(0);
  await expect(page.locator('.intervention-empty')).toBeVisible();
});

test('inline editor: photo strip + "Add / manage photos" opens the widget and live-refreshes', async ({ page }) => {
  // Point the widget host at THIS origin so (a) window.open targets a same-origin URL we can assert,
  // and (b) the onPhotosUpdated origin check accepts a postMessage we dispatch from the page. Also
  // capture window.open calls (the real widget is a cross-origin, Access-gated tab we can't drive).
  await page.addInitScript(() => {
    try { localStorage.setItem('photoWidget', location.origin); } catch { /* ignore */ }
    window.__opened = [];
    window.open = url => { window.__opened.push(url); return { closed: false, focus() {} }; };
  });

  await page.goto('/index.html');
  await expect(page.locator('.intervention-table')).toContainText('Alpha report');  // Northern, has 2 photos

  // Open the inline editor for the photo-bearing row.
  await page.locator('.action-edit').first().click();
  const strip = page.locator('.editor-photos__strip[data-id="a"]');
  await expect(strip).toBeVisible();
  await expect(strip.locator('.photos-strip__item')).toHaveCount(2);
  await expect(strip.locator('.photos-strip__item img').first()).toHaveAttribute('src', /\/photos\/a\/p1\?v=thumb$/);

  // The button opens the widget in a new tab at <origin>/?intervention=a.
  await page.locator('.editor-photos-btn').click();
  const opened = await page.evaluate(() => window.__opened);
  expect(opened).toHaveLength(1);
  expect(opened[0]).toContain('/?intervention=a');

  // Simulate the widget posting back a third photo → the strip repaints in place (no full re-render).
  await page.route('**/interventions/a', route => route.fulfill({
    status: 200, contentType: 'application/json',
    headers: { 'Access-Control-Allow-Origin': '*' },
    body: JSON.stringify({ item: { ...SAVED[0], photos: [
      ...SAVED[0].photos,
      { id: 'p3', thumb: '/photos/a/p3?v=thumb', full: '/photos/a/p3?v=full', w: 1600, h: 1200, caption: 'new', uploaded_at: '2026-05-13T00:00:00Z' },
    ] } }),
  }));
  await page.evaluate(() => window.postMessage({ type: 'photos-updated', intervention: 'a' }, location.origin));
  await expect(strip.locator('.photos-strip__item')).toHaveCount(3);

  expect(errors).toEqual([]);
});

test('dashboard arrows reserve their space before the icons load', async ({ page }) => {
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  await page.route('**/components/icon/icon.js', async route => {
    await pending;
    await route.continue();
  });
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.okr-footnote')).toContainText('Updated');
  const arrow = page.locator('.okr-card__arrow').first();
  const height = () => arrow.evaluate(el => el.getBoundingClientRect().height);
  const before = await height();
  release();
  await expect(page.locator('.okr-card__arrow:defined').first()).toBeVisible();
  expect(before).toBeGreaterThan(0);
  expect(await height()).toBeCloseTo(before);
});

// Regression guard for the layout-shift fix (see docs/plan-layout-shift.md). The districts block is
// JS-rendered above the static tool cards; without a reserved height it collapsed on first paint
// and the async saved-interventions load shoved the tool cards down. We guard two things:
//   1. the skeleton is server-delivered (reserves height before any JS runs), and
//   2. the tool card doesn't move when the saved rows arrive after first render.
test('the tool cards do not shift when saved interventions load in', async ({ page }) => {
  // Skeleton must be in the shipped HTML, not injected by JS.
  const html = await (await page.request.get('/index.html')).text();
  expect(html).toContain('districts-skeleton');

  // Hold just the saved list until the rest of the first render has settled.
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  await page.route('**/interventions', async route => {
    await pending;
    await route.fallback(); // use the saved rows in beforeEach
  });

  const cardTop = () => page.locator('.tool-section .tool-card').first()
    .evaluate(el => Math.round(el.getBoundingClientRect().top + window.scrollY));

  await page.goto('/index.html');
  // Wait for the real render while the saved request is still pending.
  // (`.okr-card` alone would also match the skeleton's placeholder card, so key off the skeleton.)
  await page.waitForFunction(() => !document.querySelector('.districts-skeleton'));
  await expect(page.locator('.section-interventions')).toBeVisible();
  await expect(page.locator('.intervention-notice')).toHaveText('Loading saved interventions…');
  await expect(page.locator('.intervention-empty')).toHaveCount(0);
  await expect(page.locator('.okr-footnote')).toContainText('Updated');
  await page.evaluate(() => document.fonts.ready);
  const before = await cardTop();
  release();

  await expect(page.locator('.intervention-row')).toHaveCount(1);  // saved rows arrived (Northern)
  await expect(page.locator('.intervention-notice')).toBeEmpty();
  const after = await cardTop();

  // The reserved min-height on .section-interventions absorbs the row insertion — no shift.
  // Allow a couple px for sub-pixel rounding / web-component upgrade jitter.
  expect(Math.abs(after - before)).toBeLessThan(4);
});

test('saved measure keys use readable labels while the saved identifiers stay intact', async ({ page }) => {
  const levers = ['homeless_presence', 'commercial_burglary', 'lighting'];
  await page.route('**/interventions', route => route.fulfill({
    headers: { 'Access-Control-Allow-Origin': '*' }, json: { items: [{ ...SAVED[0], levers }] },
  }));
  await page.goto('/#northern');
  const row = page.locator('.intervention-row').filter({hasText: 'Alpha report'});
  await expect(row.locator('.kr-badge')).toHaveText(['Homelessness presence','Commercial burglary incidents','Streetlight reports']);
  await expect(row.locator('.kr-badge--default')).toHaveCount(1);
});

test('district download contains the comparison count and dispatch sources have scoped links', async ({ page }) => {
  await page.goto('/#northern');
  await page.getByRole('link', { name: 'Dates and counts', exact: true }).click();
  const section = page.locator('#coverage-metrics details').filter({has: page.locator('[data-dispatch="cfs_presence"]')});
  await section.locator('summary').click();
  const [file] = await Promise.all([page.waitForEvent('download'),
    section.locator('.district-download[data-key="cfs_presence"]').click()]);
  const { readFile } = await import('node:fs/promises');
  const [header, ...rows] = (await readFile(await file.path(), 'utf8')).trim().replaceAll('"','').split('\r\n');
  const index = header.split(',').indexOf('Northern');
  expect(index).toBeGreaterThan(0);
  const data = await (await page.request.get('/unhoused/data/aggregates.json')).json();
  const [from, to] = yearRanges(data, 'cfs_presence')[2];
  const sum = rows.map(r => r.split(',')).filter(([day]) => day >= from && day < to).reduce((a, r) => a + Number(r[index]), 0);
  await expect(section.locator('.comparison-counts strong').nth(2)).toHaveText(sum.toLocaleString('en-US'));
  const sources = section.locator('[data-period="1"] a');
  await expect(sources).toHaveCount(3);
  const sql = new URL(await sources.nth(1).getAttribute('href')).searchParams.get('$query');
  for (const value of [from, to, 'GROUP BY onview_flag', 'SIT/LIE ENFORCEMENT', 'HOMELESS COMPLAINT']) expect(sql).toContain(value);
});
