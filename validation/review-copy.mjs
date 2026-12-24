// Optional editorial review. Findings are prompts for a reader, not release failures.
import { chromium } from '@playwright/test';
import httpServer from 'http-server';

const pages = {
  homepage: ['/', '#coverage-metrics details'],
  drug: ['/drug/', '#summary-cards .scard'],
  unhoused: ['/unhoused/', '#summary-cards .scard'],
  theft: ['/theft/', '#fn-shoplifting'],
  stops: ['/stops/', '#citywide-table tr'],
  hypothesis: ['/hypothesis/', '#expect-desc:not(:empty)'],
};
const selected = process.argv.slice(2);
if (!selected.length) selected.push(...Object.keys(pages));
for (const name of selected) {
  if (!Object.hasOwn(pages, name)) throw Error('Choose from ' + Object.keys(pages).join(', '));
}

const sentences = new Intl.Segmenter('en', { granularity: 'sentence' });
function review(text) {
  const issues = [];
  if (/\b(we|our|ours)\b/i.test(text)) issues.push('Name the actor or describe the count directly');
  if (/\b(enforcement intensity|merchant-theft|de-noised|dark[- ]figure|co-equal|settled fortnight|enforcement[- ]driven|robust to|denominators?)\b/i.test(text))
    issues.push('Explain in everyday words');
  if (/\b(the only (one|type|category)|highest[- ]volume|barely moved|real direction|proves? that|caused by)\b/i.test(text))
    issues.push('Check the evidence and scope of this claim');
  if (text.split(/\s+/).length > 30) issues.push('Consider splitting this sentence');
  const asides = (text.match(/\([^()]*\)/g) || []).filter(s => /\s/.test(s) && /[a-z]/i.test(s));
  if (asides.length > 1) issues.push('Check whether both asides help');
  return issues;
}

const server = httpServer.createServer({ root: '.', cache: -1 });
const browser = await chromium.launch();
try {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const baseURL = 'http://127.0.0.1:' + server.server.address().port;
  for (const name of selected) {
    const [url, ready] = pages[name];
    const page = await browser.newPage({ baseURL });
    // Keep saved interventions and their authors out of the review.
    await page.route('**/interventions', route => route.fulfill({ json: { items: [] } }));
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector(ready, { state: 'attached' });
    // Render first so the scan covers text from the data build and JS templates too.
    const blocks = await page.locator('h1,h2,h3,p,li,small,summary,[title]').evaluateAll(elements =>
      elements.filter(el => !el.closest('.leaflet-container,svg,pre,code,.section-interventions'))
        .flatMap(el => {
          const copy = el.cloneNode(true);
          copy.querySelectorAll('code,pre,ul,ol,p,small,.fn-meta').forEach(node => node.remove());
          const id = el.closest('[id]')?.id;
          copy.querySelectorAll('br').forEach(node => node.replaceWith('\u2029'));
          return [...copy.textContent.split('\u2029'), el.title].filter(Boolean).map(text => ({
            part: id ? '#' + id : el.localName,
            text: text.trim().replace(/\s+/g, ' '),
          }));
        }));
    await page.close();
    const seen = new Set();
    for (const { part, text } of blocks) {
      for (const { segment } of sentences.segment(text)) {
        const line = segment.trim();
        const issues = review(line);
        if (!issues.length || seen.has(line)) continue;
        seen.add(line);
        console.log(`\n${name} ${part} · ${issues.join(' · ')}\n  ${line}`);
      }
    }
    console.log(`\n${name} · ${seen.size} passages flagged for review`);
  }
} finally {
  await browser.close();
  server.close();
}
