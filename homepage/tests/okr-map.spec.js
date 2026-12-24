import { test, expect } from '../../tests/e2e-base.js';

test('OKR diagram traces keyboard focus in both directions and describes the connections', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/okr-map/');
  expect(await page.locator('.node').evaluateAll(nodes =>
    nodes.every(n => n.scrollWidth <= n.clientWidth && n.getBoundingClientRect().right <= innerWidth))).toBe(true);
  const home = page.getByRole('link', { name: 'All dashboards' });
  await expect(home).toHaveAttribute('href', '../');
  await page.keyboard.press('Tab');
  await expect(home).toBeFocused();
  const drafts = page.locator('#draft-col .node');
  await expect(drafts).toHaveCount(5);
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('Tab');
    const goal = drafts.nth(i);
    await expect(goal).toBeFocused();
    await expect(goal).toHaveAccessibleName(/Reduce|Restore/);
    await expect(goal).toHaveCSS('outline-style', 'solid');
    await expect(page.locator('.wire.is-on')).toHaveCount(i === 2 ? 2 : 1);
    if (i === 2) {
      await expect(goal).toHaveAccessibleDescription(/Maps to .*Reduce drug disorder.*Reduce unsheltered homelessness/);
      await expect(page.locator('#n-merchant')).toHaveClass(/is-dim/);
      await drafts.last().hover();
      await expect(page.locator('.wire.is-on')).toHaveAttribute('data-to', 'merchant');
      await page.mouse.move(1, 1);
      await expect(page.locator('.wire.is-on')).toHaveCount(2);
    }
  }
  const drug = page.locator('#n-drug');
  await page.keyboard.press('Tab');
  await expect(drug).toBeFocused();
  await expect(drug).toHaveAccessibleDescription(/Includes .*Hayes Hotspots.*priority locations.*visible disorder/);
  await expect(page.locator('.wire.is-on')).toHaveCount(3);
  await page.keyboard.press('Shift+Tab');
  await expect(drafts.last()).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(drafts.nth(3)).toBeFocused();
  await page.locator('.app-footer a').first().focus();
  await expect(page.locator('.wire.is-on, .node.is-dim')).toHaveCount(0);
});
