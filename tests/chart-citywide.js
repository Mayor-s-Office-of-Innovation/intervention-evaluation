import { expect } from './e2e-base.js';

const fmt = n => n.toLocaleString('en-US');

export async function expectShares(table, district, city, end, length = 1) {
  const sum = (series, start) => series.slice(start, end + 1).reduce((a, n) => a + n, 0);
  const expected = [end - length + 1, 0].flatMap(start => {
    const count = sum(district, start), total = sum(city, start);
    return [fmt(count), fmt(total), total ? count && count / total < .005 ? '<1%' : Math.round(count / total * 100) + '%' : '—'];
  });
  await expect(table).toBeVisible();
  await expect(table.locator('tbody td')).toHaveText(expected);
}

// Derive the expected labels independently from the original monthly series.
export async function expectCitywideLine(page, district, series, index, noun = 'report') {
  const local = series[district], city = series.Citywide;
  const count = n => `${fmt(n)} ${noun}${n === 1 ? '' : 's'}`;
  const chart = page.locator('wa-card:defined #chart');
  await expect(chart.locator('.chart-scale-note')).toContainText('highest monthly count');
  const data = page.locator('.monthly-data summary');
  await data.press('Enter');
  const rows = page.locator('#monthly-counts tbody tr');
  await expect(rows).toHaveCount(local.length);
  const cells = rows.nth(index).locator('td');
  await expect(cells.first()).toHaveText(fmt(local[index]));
  await expect(cells.nth(1)).toHaveText(fmt(local[index - 12]));
  await expect(cells.last()).toHaveText(fmt(city[index]));
  await data.press('Space');
  const ends = await chart.evaluate((node, idx) => {
    const bar = node.querySelector(`rect[data-i="${idx}"]`);
    const lastX = Number(bar.getAttribute('x')) + Number(bar.getAttribute('width')) / 2;
    return [...node.querySelectorAll('path.line-citywide, path.line-trend, path.line-prioryear')]
      .map(p => Math.abs(lastX - p.getPointAtLength(p.getTotalLength()).x));
  }, index);
  expect(ends).toHaveLength(3);
  for (const difference of ends) expect(difference).toBeLessThan(0.2);
  await expect(chart.locator('.chart-legend')).toContainText('Partial');
  const details = page.locator('#chart-note + .coverage-notes details');
  const before = page.url();
  await page.locator('.cw__share a').press('Enter');
  await expect(page).toHaveURL(before);
  await expect(details.locator('summary')).toBeFocused();
  await expectShares(details.locator('.district-share'), local, city, index);
  await expect(details.getByRole('link', { name: /Citywide count before location checks/ }).first()).toBeVisible();
  const method = details.locator('.citywide-scale');
  await expect(method).toBeVisible();
  await expect(method).toContainText(`${fmt(Math.max(1, ...local))} ÷ ${fmt(Math.max(1, ...city))}`);

  // The disclosure link scrolls below the plot. Settle the chart in view before hovering.
  await chart.scrollIntoViewIfNeeded();
  await chart.locator(`rect[data-i="${index}"]`).hover();
  const tip = chart.locator('.chart-tip');
  await expect(tip).toBeVisible();
  expect((await tip.innerText()).split('\n').slice(1)).toEqual([
    `${district} · ${count(local[index])}`,
    `A year earlier · ${count(local[index - 12])}`,
    `Citywide · ${count(city[index])}`,
  ]);
  const bounds = await chart.boundingBox(), box = await tip.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(bounds.x - 1);
  expect(box.x + box.width).toBeLessThanOrEqual(bounds.x + bounds.width + 1);
}
