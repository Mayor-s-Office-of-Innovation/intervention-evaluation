// Usage and scope in validation/ACCESSIBILITY.md. Run from the repository root.
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { defaultConfig, desktopConfig, navigation, generateReport } from 'lighthouse';
import puppeteer from 'puppeteer-core';
import { evaluateLighthouse } from './a11y/lighthouse-results.mjs';
import { startServer, pages, fixture, load } from './a11y/pages.mjs';
import baseline from './a11y/lighthouse-baseline.json' with { type: 'json' };

const { values: { tool, page, rampDir } } = parseArgs({ options: {
  tool: { type: 'string' }, page: { type: 'string' }, rampDir: { type: 'string' },
} });
if (tool !== undefined && !['lighthouse', 'ramp'].includes(tool)) throw Error('Unknown tool: ' + tool);
if (page !== undefined && !Object.hasOwn(pages, page)) throw Error('Unknown page: ' + page);
const ramp = await import(rampDir ? pathToFileURL(resolve(rampDir, 'src/index.js')) : 'ramp-check');
const output = 'a11y-report';
await mkdir(output, { recursive: true });
const headers = { 'Access-Control-Allow-Origin': '*' };
const summary = [];

function save(label, data) {
  return writeFile(output + '/' + label + '.json', JSON.stringify(data, null, 2) + '\n');
}

function report(label, result, counts, status = '') {
  const rules = Object.entries(counts).map(([id, n]) => id + ' × ' + n).join(', ') || 'None';
  console.log(label, result, rules, status);
  summary.push('| ' + [label, result, rules, status].join(' | ') + ' |');
}

async function lighthousePage(browser, name, profile) {
  const [device, theme] = profile.split('-');
  const tab = await browser.newPage();
  try {
    await tab.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: theme }]);
    await tab.setRequestInterception(true);
    tab.on('request', request => {
      const reply = fixture(request, name);
      if (reply === true) return request.continue();
      if (reply === false) return request.abort();
      return request.respond({ headers, contentType: 'application/json', body: JSON.stringify(reply) });
    });
    // Use a navigation so the full category runs, even audits requiring a page load.
    const { lhr } = await navigation(tab, () => load(tab, name), {
      flags: { onlyCategories: ['accessibility'], output: 'json' },
      config: device === 'desktop' ? desktopConfig : undefined,
    });
    const label = name + '-' + profile;
    await save(label, lhr);
    const { counts, regressions, passed, manual, notApplicable } =
      evaluateLighthouse(lhr, defaultConfig.categories.accessibility.auditRefs, baseline[label]);
    const score = Math.round(lhr.categories.accessibility.score * 100);
    report(label, score + '/100 · ' + passed + ' passed · ' + notApplicable + ' N/A · ' + manual + ' manual',
      counts, regressions.length ? 'Increased ' + regressions.join(', ') : 'Within baseline');
    if (regressions.length) process.exitCode = 1;
    if (!process.env.CI) await writeFile(output + '/' + label + '.html', generateReport(lhr));
  } finally {
    await tab.close();
  }
}

function advisory(label, findings) {
  const counts = {};
  for (const { rule } of findings) counts[rule] = (counts[rule] ?? 0) + 1;
  report(label, findings.length + ' findings', counts, 'Review');
}

const snapshots = [];
async function rampPage(browser, name, colorScheme) {
  const context = await browser.newContext({ colorScheme, reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    await context.route('**/*', route => {
      const reply = fixture(route.request(), name);
      if (reply === true) return route.continue();
      if (reply === false) return route.abort();
      return route.fulfill({ headers, json: reply });
    });
    const tab = await context.newPage();
    await load(tab, name);
    const nav = tab.locator(ramp.PRIMARY_NAV_SELECTOR).first();
    snapshots.push({ path: name, cell: colorScheme, title: await tab.title(),
      nav: await nav.count() ? await nav.ariaSnapshot() : null });
    const label = name + '-' + colorScheme;
    const result = await ramp.runChecks(tab, { policy: 'wcag22-aa', bestPractice: 'warn' },
      { label, reducedMotion: true });
    await save(label, result);
    advisory(label, result.findings);

    // A hidden file input can disappear from both scanners' keyboard inventories.
    if (name === 'photos') {
      const choose = tab.getByRole('button', { name: /choose photos/i });
      const picker = tab.locator('input[type=file]').or(choose);
      const reachable = await picker.evaluateAll(nodes => nodes.some(el =>
        el.tabIndex >= 0 && el.checkVisibility() && !el.matches(':disabled')));
      report(label + '-picker', 'Choose photos', {}, reachable ? 'Focusable' : 'Review missing keyboard control');
    }

    // Check controls that are absent until a user takes action.
    if (name === 'stops' || name === 'home') {
      if (name === 'stops') {
        const search = tab.locator('#stop-search');
        await search.fill('Turk Jones');
        await search.press('ArrowDown');
        await tab.locator('#search-results [aria-selected=true]').waitFor();
      } else {
        await tab.getByRole('tab', { name: 'Mission' }).press('Enter');
        const northern = tab.getByRole('tab', { name: 'Northern' });
        await northern.press('Enter');
        const districtFocused = await northern.evaluate(el => el === document.activeElement);
        await tab.locator('.action-edit[data-id=sample]').press('Enter');
        await tab.locator('.intervention-editor wa-input:defined').first().waitFor();
        const editorFocused = await tab.locator('.intervention-editor:focus-within').count();
        const lost = [!districtFocused && 'district change', !editorFocused && 'open editor'].filter(Boolean);
        report(label + '-focus', 'Keyboard focus', {}, lost.length ? 'Review ' + lost.join(', ') : 'Preserved');
      }
      const state = label + (name === 'stops' ? '-suggestions' : '-editor');
      const { findings } = await ramp.axeScan(tab);
      await save(state, findings);
      advisory(state, findings);
    }
  } finally {
    await context.close();
  }
}

async function scan(browser, profiles, check) {
  try {
    for (const name of page ? [page] : Object.keys(pages)) for (const profile of profiles) {
      try {
        await check(browser, name, profile);
      } catch (error) {
        process.exitCode = 1;
        console.error(name, profile, error.message);
        summary.push('| ' + name + '-' + profile + ' | Incomplete | See log | Error |');
      }
    }
  } finally {
    await browser.close();
  }
}

const server = await startServer();
try {
  if (!tool || tool === 'lighthouse') {
    // Chromium cannot use its sandbox as root in the ephemeral Playwright CI container.
    const args = process.getuid?.() === 0 ? ['--no-sandbox'] : [];
    await scan(await puppeteer.launch({ executablePath: chromium.executablePath(), args }),
      ['mobile-light', 'desktop-light', 'mobile-dark', 'desktop-dark'], lighthousePage);
  }
  if (!tool || tool === 'ramp') {
    await scan(await chromium.launch(), ['light', 'dark'], rampPage);
    if (!page) {
      const findings = ramp.siteConsistency(snapshots);
      await save('consistency', findings);
      advisory('Site consistency', findings);
    }
  }
} finally {
  server.close();
  const markdown = [
    '## Accessibility review', '',
    'Lighthouse compares affected element counts with the baseline. All ramp-check findings need review.', '',
    '| Page and profile | Result | Affected elements by rule | Status |',
    '| --- | --- | --- | --- |', ...summary, '',
  ].join('\n');
  await writeFile(output + '/' + (tool ?? 'summary') + '.md', markdown);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, markdown);
}
