import { expect } from './e2e-base.js';
import { expectMapWindow } from './map-window.js';

// Keep the path and query identical so the browser delivers a fragment-only
// navigation. A fresh page load would hide stale cards and district maps.
export async function checkDistrictLinks(page, dashboard) {
  const drug = dashboard === 'drug';
  const signal = drug ? 'cfs_drug' : 'encampment';
  const agg = await (await page.request.get(`/${dashboard}/data/aggregates.json`)).json();
  const idx = agg.months.indexOf(agg.latest_complete_month);
  const map = { dashboard, signal, preset: '3mo', compare: 'previous', tod: 'day' };
  const popup = page.locator('#map .leaflet-popup-content');
  const districtLink = hash => new URL('#' + hash, page.url()).href;
  async function expectDistrict(name) {
    await expect(page.locator('.app-header__eyebrow')).toContainText(name);
    await expect(page.locator('.back-home')).toHaveAttribute('href', '../#' + name.toLowerCase());
    const total = agg.signals[signal].series_tod.day[name][idx];
    await expect(page.locator('.scard__num').first()).toHaveText(
      new RegExp('^' + total.toLocaleString('en-US') + '(?![0-9,])'));
    await expect(page.locator('#tod-controls [data-tod="night"]')).toHaveAttribute('aria-pressed', 'false');
    if (drug) await expect(page.locator('#chart-selector [data-f="dealer_arrests"]')).toHaveAttribute('aria-pressed', 'true');
    if (name !== 'Citywide') await expectMapWindow(page, { ...map, district: name });
  }

  await page.goto(`/${dashboard}/?tod=day${drug ? '&chart=dealer_arrests' : ''}#northern`);
  await page.locator('#hotspot-periods [data-preset="3mo"]').click();
  await page.locator('#hotspot-periods [data-compare="previous"]').click();
  await expectDistrict('Northern');
  await page.evaluate(() => {
    let marker;
    window.__map.eachLayer(layer => { if (layer instanceof window.L.CircleMarker) marker ??= layer; });
    marker.openPopup();
  });
  await expect(popup).toBeVisible();
  const pin = new URL(page.url()).searchParams.get('cl');
  expect(pin).toBeTruthy();

  await page.goto(districtLink('mission'));
  await expectDistrict('Mission');
  await expect(popup).toHaveCount(0);
  const missionParams = new URL(page.url()).searchParams;
  for (const key of ['cl', 'll', 'z']) expect(missionParams.has(key)).toBe(false);
  if (drug) {
    await page.locator('#sf311-panel').scrollIntoViewIfNeeded();
    await expect(page.locator('#sf311-district :checked')).toHaveText('Mission');
  }
  await page.goBack();
  await expectDistrict('Northern');
  await expect(popup).toBeVisible();
  expect(new URL(page.url()).searchParams.get('cl')).toBe(pin);
  await page.goForward();
  await expectDistrict('Mission');

  const mission = page.url();
  await page.locator('.summary-footnotes a').first().press('Enter');
  await expect(page.locator('.location-coverage[open] summary').first()).toBeFocused();
  await expect(page).toHaveURL(mission);
  await expect(page.getByText(/A report’s coordinates determine its district/)).toHaveCount(1);
  const chart = page.locator('#chart-calculation');
  await chart.locator('summary').click();
  await chart.locator('.district-method-link').press('Enter');
  await expect(page.locator('#fn-geography')).toBeFocused();
  await expect(page).toHaveURL(mission);
  await page.goto(districtLink('citywide'));
  await expectDistrict('Citywide');
  await expect(page.locator('#recent-activity')).toBeHidden();
  await page.goto(districtLink('central'));
  await expectDistrict('Central');
  await expect(page.locator('#recent-activity')).toBeVisible();
  await page.goto(districtLink(''));
  await expectDistrict('Northern');
}
