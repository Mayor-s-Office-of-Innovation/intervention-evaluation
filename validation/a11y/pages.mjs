import { once } from 'node:events';
import { widgetHtml } from '../../photo-upload-worker/src/widget.js';

export const pages = {
  home: '.intervention-list[aria-busy="false"] .action-edit',
  drug: '#map-legend .legend-item',
  unhoused: '#map-legend .legend-item',
  theft: '#cards wa-card:defined .chart-host svg',
  stops: '#citywide-table tbody tr',
  hypothesis: '#picker-map.leaflet-container',
  'response-times': '#lines tr',
  photos: '#list .ph',
};

// Serve the actual upload widget with a local example, without starting either Worker.
function photos(req, res) {
  if (req.url === '/photos/?intervention=sample') {
    res.setHeader('Content-Type', 'text/html');
    return res.end(widgetHtml({ max: 6, openerOrigin: origin }));
  }
  if (req.url === '/sample') {
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify({ intervention: 'Sample intervention', photos: [
      { id: 'example', thumb: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>', caption: 'Sample' },
    ] }));
  }
  res.emit('next');
}
let origin;

export async function startServer() {
  // The deploy job also tests the request policy before installing browser dependencies.
  const { default: httpServer } = await import('http-server');
  const server = httpServer.createServer({
    root: '.', cache: -1, showDir: 'false', showDotfiles: false, before: [photos],
  });
  server.listen(0, '127.0.0.1');
  await once(server.server, 'listening');
  origin = 'http://127.0.0.1:' + server.server.address().port;
  return server;
}

// Only read the local site and static dependencies. Never read or write real interventions.
export function fixture(request, name) {
  const url = new URL(request.url());
  if (request.method() !== 'GET') return false;
  const assets = ['https://unpkg.com', 'https://ka-f.webawesome.com', 'https://ka-f.fontawesome.com'];
  if (url.origin === origin || assets.includes(url.origin)) return true;
  if (url.hostname === 'interventions-api.safestreetssf.workers.dev' && url.pathname === '/interventions') {
    return { items: [{ id: 'sample', district: 'Northern', what: 'Sample intervention', date: '2026-05-11' }] };
  }
  if (url.hostname === 'data.sf.gov' && ['drug', 'unhoused'].includes(name)) {
    // Keep the hour buttons and a hexagon populated in the default Northern district.
    const date = '2026-07-14T13:05:00.000';
    if (url.searchParams.get('$select')?.startsWith('max(')) return [{ mx: date }];
    return name === 'drug'
      ? [{ received_datetime: date, intersection_name: 'Sample', intersection_point: { coordinates: [-122.433, 37.785] } }]
      : [{ requested_datetime: date, address: 'Sample', lat: '37.785', long: '-122.433' }];
  }
  return false;
}

export async function load(tab, name) {
  const path = { home: '/', photos: '/photos/?intervention=sample' }[name] ?? '/' + name + '/';
  await tab.goto(origin + path);
  const wait = selector => tab.waitForSelector(selector, { state: 'attached', timeout: 30000 });
  await wait(pages[name]);
  if (name === 'home') await wait('#coverage-metrics[data-district]');
  if (name === 'hypothesis') await wait('#run-btn:defined');
  if (name === 'drug' || name === 'unhoused') await wait('#chart > svg');
  if (name !== 'response-times' && name !== 'photos') {
    await wait('wa-icon:defined, wa-card:defined');
    if (!await tab.evaluate(() => [...document.styleSheets].some(s => s.href?.endsWith('/webawesome.css')))) {
      throw Error('Web Awesome stylesheet failed to load');
    }
  }
  const reveal = async (section, ready) => {
    await tab.evaluate(id => document.querySelector(id).scrollIntoView({ behavior: 'instant' }), section);
    await wait(ready);
  };
  if (name === 'drug' || name === 'unhoused') await reveal('#recent-activity', '#ra-hours .ra-bar__fill');
  if (name === 'drug') await reveal('#sf311-panel', '#sf311-status[hidden]');
  if (name === 'theft') await reveal('#shoplifting-map-section', '#sm-map.leaflet-container');
  await tab.evaluate(async () => {
    window.scrollTo({ top: 0, behavior: 'instant' });
    await document.fonts.ready;
  });
}
