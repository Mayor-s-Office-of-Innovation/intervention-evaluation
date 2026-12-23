import { test, expect } from '../../tests/e2e-base.js';

test.beforeEach(async ({ page }) => {
  await page.route('**/interventions', route => route.fulfill({ json: { items: [] } }));
});

async function expectTheme(page, mode) {
  await expect(page.locator('html')).toHaveClass(new RegExp('\\bwa-' + mode + '\\b'));
  await expect(page.locator('html')).toHaveCSS('color-scheme', mode);
  await expect(page.locator('#theme-toggle')).toHaveCount(1);
}

test('system theme wins over legacy saved light and dark overrides', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('theme-override', matchMedia('(prefers-color-scheme: dark)').matches ? 'light' : 'dark');
  });
  for (const mode of ['dark', 'light']) {
    await page.emulateMedia({ colorScheme: mode });
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await expectTheme(page, mode);
    await expect(page.locator('body')).toHaveCSS('background-color',
      mode === 'dark' ? 'rgb(15, 23, 42)' : 'rgb(244, 244, 246)');
  }
});

test('a preview follows this tab and releases on reset or a system change', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  const toggle = page.locator('#theme-toggle');
  await toggle.click();
  await expectTheme(page, 'light');
  await page.goto('/drug/index.html', { waitUntil: 'domcontentloaded' });
  await expectTheme(page, 'light');
  await expect(toggle).toHaveAccessibleName('Use system theme (dark)');
  await toggle.click();
  await expectTheme(page, 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expectTheme(page, 'light');

  await toggle.click();
  await expectTheme(page, 'dark');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(toggle).toHaveAccessibleName(/following OS/);
  await page.emulateMedia({ colorScheme: 'light' });
  await expectTheme(page, 'light');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expectTheme(page, 'light');
});
