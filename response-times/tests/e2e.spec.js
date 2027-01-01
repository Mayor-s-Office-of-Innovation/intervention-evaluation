import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

test.beforeEach(async ({ page })=>{
  // Exercise local records even when the optional map CDN is unavailable.
  await page.route('https://**/*',route=>route.abort());
  await page.goto('/response-times/');
  await expect(page.locator('#details')).toBeVisible();
});

test('change address and radius, compare with the full areas, and search by keyboard',async ({page})=>{
  const place = page.locator('#place'), areas = page.locator('#areas tr');
  await expect(areas).toHaveCount(4);
  await expect(areas.nth(1)).toContainText('Bayview Hunters Point');
  await expect(areas.nth(2)).toContainText('Bayview');
  const city = await areas.last().innerText();
  await place.fill('2600 Arelious Walker Drive');
  await expect(page.locator('#suggestions')).toBeVisible();
  await place.press('ArrowDown');
  await place.press('Enter');
  await expect(page.locator('#chosen')).toContainText('2600 Arelious Walker Dr');
  await place.fill('16th & Mission');
  await place.press('Enter');
  await expect(areas.nth(1)).toContainText('Mission');
  const neighborhood = await areas.nth(1).innerText();
  await page.fill('#meters','750');
  await expect(areas.first()).toContainText('750 m radius');
  await expect(page.locator('#radius')).toHaveValue('750');
  expect(await areas.nth(1).innerText()).toBe(neighborhood);
  expect(await areas.last().innerText()).toBe(city);
  await place.fill('0000 Does Not Exist St');
  await place.press('Enter');
  await expect(page.locator('#search-message')).toContainText('No match');
  await expect(areas.nth(1)).toContainText('Mission');
  await page.click('#example');
  await expect(areas.nth(1)).toContainText('Bayview Hunters Point');
});

test('category and priority work together, and the share link and CSV preserve filters',async ({page,context})=>{
  await context.grantPermissions(['clipboard-write','clipboard-read']);
  await page.selectOption('#category','Traffic & parking');
  await expect(page.locator('#kind option[value=BURGLARY]')).toHaveCount(0);
  await page.selectOption('#kind','TRAFFIC HAZARD');
  await page.selectOption('#period','0');
  await page.click('#priorities [value=B]');
  await expect(page.locator('#breakdown-title')).toContainText('Priority B');
  await page.click('#group [value=days]');
  await expect(page.locator('#lines tr')).toHaveCount(7);
  await page.click('#share');
  await expect(page.locator('#share')).toContainText('Copied');
  const url = await page.evaluate(()=>navigator.clipboard.readText());
  const next = await context.newPage();
  await next.route('https://**/*',route=>route.abort());
  await next.goto(url);
  await expect(next.locator('#kind')).toHaveValue('TRAFFIC HAZARD');
  await expect(next.locator('#category')).toHaveValue('Traffic & parking');
  await expect(next.locator('#period')).toHaveValue('0');
  await expect(next.locator('#areas')).toHaveText(await page.locator('#areas').textContent());
  const pending = next.waitForEvent('download');
  await next.click('#csv');
  const csv = readFileSync(await (await pending).path(),'utf8');
  expect(csv).toContain('"Police","B","Traffic & parking","TRAFFIC HAZARD"');
  expect(csv.trim().split('\n')).toHaveLength(1+4+7*4);
});

test('both location notes preserve a shared comparison through reload and history',async ({page,context})=>{
  await context.grantPermissions(['clipboard-write','clipboard-read']);
  await page.selectOption('#kind','SUSPICIOUS PERSON');
  await page.click('#priorities [value=all]');
  await page.click('#group [value=month]');
  await page.click('#share');
  await expect(page.locator('#share')).toContainText('Copied');
  const shared = await page.evaluate(()=>navigator.clipboard.readText());
  const areas = page.locator('#areas');
  const heading = page.locator('#coverage-title');
  const original = await areas.innerText();
  await page.goto('about:blank');
  await page.goto(shared);
  await expect(page.locator('#kind')).toHaveValue('SUSPICIOUS PERSON');
  const note = page.getByRole('link',{name:'See types with over 20% missing',exact:true});
  const destination = await note.evaluate(link=>link.href);
  await note.click();
  await expect(heading).toBeFocused();
  await expect(page).toHaveURL(destination);
  await page.reload();
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport();
  expect(await areas.innerText()).toBe(original);
  await expect(page.locator('#group [value=month]')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#priorities [value=all]')).toHaveAttribute('aria-pressed','true');
  await page.goBack();
  await expect(page).toHaveURL(shared);
  expect(await areas.innerText()).toBe(original);
  await page.goForward();
  await expect(heading).toBeFocused();

  // The second link must use the current selection, even after edits.
  await page.selectOption('#length','3');
  await expect(page.locator('#lines tr')).toHaveCount(3);
  await page.selectOption('#period','1');
  await page.fill('#meters','500');
  await expect(areas).toContainText('500 m radius');
  const changed = await areas.innerText();
  await page.click('#browse');
  await page.locator('#directory-coverage').press('Enter');
  await expect(page.locator('#directory')).toBeHidden();
  await expect(heading).toBeFocused();
  await page.reload();
  await expect(heading).toBeFocused();
  await expect(page.locator('#period')).toHaveValue('1');
  await expect(page.locator('#length')).toHaveValue('3');
  await expect(page.locator('#meters')).toHaveValue('500');
  expect(await areas.innerText()).toBe(changed);
});

test('legacy location links still reach the coverage section and directory',async ({page})=>{
  await page.goto('/response-times/#location-coverage');
  await expect(page.locator('#coverage-title')).toBeFocused();
  await page.goto('/response-times/#missing');
  await expect(page.locator('#directory')).toBeVisible();
});

test('the prototype is labeled and the citywide coverage list stays independent of local filters',async ({page})=>{
  await expect(page.getByRole('note')).toContainText('Experimental prototype in user testing');
  await page.getByRole('link',{name:'See types with over 20% missing',exact:true}).click();
  const range = await page.locator('#range').innerText();
  await expect(page.locator('#coverage-period')).toHaveText('Police dispatches · '+range);
  await expect(page.locator('#coverage-table tbody')).toHaveCount(1);
  await expect(page.locator('#coverage-table [scope=rowgroup]')).toHaveCount(0);
  const entries = page.locator('#coverage-table tbody tr');
  await expect(entries.first()).toBeInViewport();
  const counts = await entries.evaluateAll(rows=>rows.map(row=>row.cells[1].textContent.replaceAll(',','').split(' / ').map(Number)));
  expect(counts.length).toBeGreaterThan(0);
  await expect(page.locator('#coverage-summary')).toHaveText(
    new RegExp('^'+counts.length+' of [0-9]+ call types have more than 20% of calls with no location information$'));
  const rates = counts.map(([missing,total])=>missing/total);
  expect(rates.at(-1)).toBeGreaterThan(0.2);
  expect(rates).toEqual([...rates].sort((a,b)=>b-a));
  const before = await entries.allTextContents();
  await page.selectOption('#category','Traffic & parking');
  await page.click('#priorities [value=B]');
  expect(await entries.allTextContents()).toEqual(before);
  await page.click('#service [value=medical]');
  await expect(page.locator('#coverage-period')).toHaveText('Medical dispatches · '+range);
  await expect(page.locator('#coverage-summary')).toContainText('medical groups');
});

test('browse unlocated labels without exposing them as map filters',async ({page})=>{
  await page.click('#missing');
  await expect(page.locator('#unmapped')).toBeChecked();
  await page.fill('#type-search','death');
  await expect(page.locator('#directory-rows')).toContainText('DEATH / CORONER');
  await expect(page.locator('#directory-rows')).toContainText('100%');
  await expect(page.locator('#directory-rows button')).toHaveCount(0);
  await page.uncheck('#unmapped');
  await page.fill('#type-search','burglary');
  await page.getByRole('button',{name:'BURGLARY',exact:true}).click();
  await expect(page.locator('#category')).toHaveValue('Theft, burglary & fraud');
  await expect(page.locator('#kind')).toHaveValue('BURGLARY');
  await page.click('#priorities [value=all]');
  await expect(page.locator('#breakdown-title')).toContainText('All priorities');
});

test('change services, time range and stages on a phone',async ({page})=>{
  await page.setViewportSize({width:375,height:800});
  await page.click('#service [value=medical]');
  await expect(page.locator('#category option')).toContainText(['All medical groups']);
  await expect(page.locator('#kind')).toBeHidden();
  await page.click('#priorities [value="2"]');
  await page.click('#group [value=stages]');
  await expect(page.locator('#lines tr')).toHaveCount(3);
  await page.selectOption('#length','3');
  await page.click('#service [value=fire]');
  await expect(page.locator('#breakdown-title')).toContainText('Other fire / EMS · Priority 3');
  await expect(page.locator('#coverage-period')).toHaveText('Other fire / EMS dispatches · '+await page.locator('#range').innerText());
  await page.click('#group [value=month]');
  await expect(page.locator('#lines tr')).toHaveCount(3);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('do not show partial or stale results when a live refresh fails',async ({page})=>{
  await page.route('https://data.sf.gov/**',route=>route.fulfill({status:503,body:'unavailable'}));
  await page.click('#refresh');
  await expect(page.locator('#retry')).toBeVisible();
  await expect(page.locator('#comparison')).toBeHidden();
  await expect(page.locator('#details')).toBeHidden();
  await expect(page.locator('#location-coverage')).toBeHidden();
  await page.click('#saved');
  await expect(page.locator('#comparison')).toBeVisible();
});
