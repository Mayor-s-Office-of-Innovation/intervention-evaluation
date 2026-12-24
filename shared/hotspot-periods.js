import { prettyMonth } from './rollup.js';
import { rateChangeMagnitude } from './percent-change.js';
import { districtTide, ymRange } from './classify.js';

const MIN_MONTHS = 3;
export const DOT_SIZE_CAP = 36; // Reports in the selected period.
const length = r => r.hi - r.lo + 1;
const same = (a, b) => a.lo === b.lo && a.hi === b.hi;
export const formatSpan = span => span.map(prettyMonth).join('–');

// The chart can include a partial month. Both map periods must use complete
// months on the transition axis, and a report can belong to only one period.
export function periodModel(agg, meta) {
  const months = meta.months;
  const last = months.indexOf(agg.latest_complete_month);
  if (last < 0 || months.some((ym, i) => ym !== agg.months[i])) {
    throw Error('The chart and hotspot map have different months.');
  }
  const fixed = ymRange(months, meta.pre_window);
  const presets = [
    { id: 'lurie', label: 'Since Lurie', lo: months.indexOf(meta.lurie_month), hi: last },
    ...[12, 6, 3].map(n => ({ id: `${n}mo`, label: `Last ${n} mo`, lo: last - n + 1, hi: last })),
  ];
  const span = range => [months[range.lo], months[range.hi]];
  const valid = (r, first, end) => r && r.lo >= first && r.hi <= end && length(r) >= MIN_MONTHS;
  const parse = text => {
    const parts = text?.split('_');
    return parts?.length === 2 ? ymRange(months, parts) : null;
  };

  function choices(win) {
    return [
      { id: 'fixed', label: `${months[fixed.lo].slice(0,4)}–${months[fixed.hi].slice(0,4)}`, ...fixed },
      { id: 'previous', label: 'Previous period', lo: win.lo - length(win), hi: win.lo - 1 },
      { id: 'year', label: 'Same months last year', lo: win.lo - 12, hi: win.hi - 12 },
    ].map(r => ({ ...r, disabled: !valid(r, 0, win.lo - 1) }));
  }

  function resolve(win, mode, custom) {
    const options = choices(win);
    const pick = mode === 'custom' && valid(custom, 0, win.lo - 1)
      ? { ...custom, id: 'custom' }
      : options.find(r => r.id === mode && !r.disabled);
    // Changing the chart can invalidate the comparison. Never shorten a
    // relative period. Show the fallback and its dates in both controls.
    const base = pick || options.find(r => !r.disabled) || { id: 'custom', lo: 0, hi: win.lo - 1 };
    const notice = pick ? '' : `That comparison is unavailable for these dates. Comparing with ${formatSpan(span(base))} instead.`;
    return { win, base, notice };
  }

  function read(params) {
    const win = params.has('w') ? parse(params.get('w')) : presets[0];
    if (!valid(win, MIN_MONTHS, last)) {
      return { ...resolve(presets[0], 'fixed'), notice: 'The linked dates are unavailable. Showing the default periods.' };
    }
    const value = params.get('compare') || 'fixed';
    return resolve(win, value.includes('_') ? 'custom' : value, parse(value));
  }

  function write(params, { win, base }) {
    // Pin the analysis dates for non-default comparisons even if the
    // selected months happen to match the current Since Lurie preset.
    if (!same(win, presets[0]) || base.id !== 'fixed') params.set('w', span(win).join('_'));
    if (base.id !== 'fixed') params.set('compare', base.id === 'custom' ? span(base).join('_') : base.id);
  }
  return { months, last, presets, choices, read, write, resolve, span };
}

export function setupHotspotPeriods(agg, meta, onChange) {
  const model = periodModel(agg, meta);
  const { months, last, presets, choices, resolve, span } = model;
  let state = model.read(new URLSearchParams(location.search));
  const chart = document.getElementById('scrubber-presets');
  const host = document.getElementById('hotspot-periods');
  const buttons = (list, attr) => list.map(p =>
    `<button type="button" class="seg" data-${attr}="${p.id}">${p.label}</button>`).join('');
  const row = (id, label, items) => `
    <div class="period-row" role="group" aria-label="${label}">
      <span class="period-label">${label}</span>
      <div class="period-options">
        ${buttons(items, id)}
        <button type="button" class="seg" data-${id}="custom" aria-controls="period-editor" aria-expanded="false">Custom</button>
      </div>
      <span class="period-dates" id="${id}-dates"></span>
    </div>`;
  chart.innerHTML = buttons(presets, 'preset');
  host.innerHTML = `
    ${row('preset', 'Time period', presets)}
    ${row('compare', 'Compare with', choices(state.win))}
    <form id="period-editor" hidden>
      <strong class="period-label"></strong>
      <label>From <select name="from"></select></label>
      <label>Through <select name="through"></select></label>
      <button class="seg is-active" type="submit">Apply</button>
      <button class="seg" type="button" data-cancel>Cancel</button>
      <span class="period-error" role="alert"></span>
    </form>
    <div class="period-hint" role="status"></div>`;

  const form = host.querySelector('form');
  const { from, through } = form.elements;
  const error = form.querySelector('.period-error');
  let trigger;

  function closeEditor() {
    trigger?.setAttribute('aria-expanded', 'false');
    if (form.contains(document.activeElement)) trigger.focus();
    form.hidden = true;
    trigger = null;
  }

  function edit(button) {
    const toggle = button === trigger;
    closeEditor();
    if (toggle) return;
    trigger = button;
    const compare = !!button.dataset.compare;
    const selected = compare ? state.base : state.win;
    const start = compare ? 0 : MIN_MONTHS;
    const end = compare ? state.win.lo - 1 : last;
    form.querySelector('strong').textContent = compare ? 'Comparison period' : 'Time period';
    const options = months.slice(start, end + 1).map(ym =>
      `<option value="${ym}">${prettyMonth(ym)}</option>`).join('');
    from.innerHTML = through.innerHTML = options;
    [from.value, through.value] = span(selected);
    error.textContent = '';
    button.setAttribute('aria-expanded', 'true');
    form.hidden = false;
    from.focus();
  }

  function draw({ win, base, notice }) {
    const match = presets.find(p => same(p, win))?.id || 'custom';
    const options = choices(win);
    const mark = (button, active) => {
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    };
    for (const root of [chart, host]) {
      root.querySelectorAll('[data-preset]').forEach(btn => mark(btn, btn.dataset.preset === match));
    }
    host.querySelectorAll('[data-compare]').forEach(btn => {
      const option = options.find(r => r.id === btn.dataset.compare);
      btn.disabled = !!option?.disabled;
      mark(btn, btn.dataset.compare === base.id);
    });
    const period = formatSpan(span(win)), comparison = formatSpan(span(base));
    host.querySelector('#preset-dates').textContent = period;
    host.querySelector('#compare-dates').textContent = comparison;
    document.getElementById('scrubber-label').textContent = `Map compares ${period} with ${comparison}`;
    const hints = [notice];
    if (options.some(p => p.disabled && p.id !== 'year') || win.lo < 12) {
      hints.push(`Data starts in ${prettyMonth(months[0])}. The comparison needs at least three months before the selected period.`);
    }
    if (length(win) > 12) hints.push('For the same months last year, choose 12 months or fewer.');
    host.querySelector('.period-hint').textContent = hints.filter(Boolean).join(' ');
  }

  function commit(next) {
    closeEditor();
    state = next;
    draw(state);
    onChange();
  }

  function handleClick(event) {
    const btn = event.target.closest('button[data-preset], button[data-compare]');
    if (!btn) return;
    const { preset, compare } = btn.dataset;
    if (preset === 'custom' || compare === 'custom') return edit(btn);
    if (preset) commit(resolve(presets.find(p => p.id === preset), state.base.id, state.base));
    else commit(resolve(state.win, compare));
  }
  host.addEventListener('click', handleClick);
  chart.addEventListener('click', handleClick);
  form.querySelector('[data-cancel]').onclick = closeEditor;
  form.onkeydown = e => { if (e.key === 'Escape') closeEditor(); };
  form.onsubmit = e => {
    e.preventDefault();
    const range = ymRange(months, [from.value, through.value]);
    if (length(range) < MIN_MONTHS) {
      error.textContent = 'Choose at least three complete months, with the start before the end.';
      return;
    }
    commit(trigger.dataset.compare
      ? resolve(state.win, 'custom', range)
      : resolve(range, state.base.id, state.base));
  };

  draw(state);
  return {
    months,
    get win() { return state.win; },
    get base() { return state.base; },
    get selected() { return span(state.win); },
    get comparison() { return span(state.base); },
    write: params => model.write(params, state),
    chartOptions() {
      return {
        window: state.win, minSel: MIN_MONTHS, maxSel: last, minWin: MIN_MONTHS,
        onBrush(lo, hi, committed) {
          const next = resolve({ lo, hi }, state.base.id, state.base);
          if (committed) commit(next);
          else draw(next);
        },
      };
    },
  };
}

export function hotspotNote(periods, signal, hot, monthly) {
  const source = {
    cfs_drug: 'This map uses drug-related dispatch records. Arrests are excluded.',
    encampment: 'The 311 total combines encampment and unhoused reports across the mid-2025 category change.',
    cfs_presence: 'The dispatch total includes Homeless Complaint and Sit/Lie Enforcement records.',
  }[signal];
  let district = 'Each block is compared with the change in its own district.';
  const ratio = monthly && districtTide(monthly, periods.win, periods.base);
  if (monthly && ratio === null) {
    district = 'The district had no reports in the earlier period, so there is no percentage change to show.';
  } else if (ratio === 1) {
    district = 'The district averaged the same number of reports per month in both periods.';
  } else if (monthly) {
    const percent = rateChangeMagnitude(ratio);
    const amount = percent === '<1%' ? 'less than 1%'
      : percent === '100%' && ratio > 0 && ratio < 1 ? 'more than 99%' : percent;
    district = `The district averaged ${amount} ${ratio > 1 ? 'more' : 'fewer'} reports per month than in the earlier period.`;
  }
  return `<strong>${formatSpan(periods.selected)}</strong> compared with <strong>${formatSpan(periods.comparison)}</strong>.
    ${source} A block reaches the hotspot threshold at ${hot} reports per month. ${district}
    Larger dots mean more reports in the selected period. Dots stop growing at ${DOT_SIZE_CAP} reports.
    Select a block to see its monthly counts and report types.`;
}

export function hotspotMethod({ floor, tide_band }) {
  const percent = Math.round(tide_band * 100);
  return `<h3>How the hotspot map compares periods</h3>
    <p>The default compares January 2025 through the last complete month with 2023–24.
      “Previous period” uses the same number of months immediately before the selected dates.
      “Same months last year” shifts both dates back one year.
      Each period needs at least three full months and the two periods cannot overlap.</p>
    <p>Each block covers about 110 meters. It needs at least ${floor} reports across both periods.
      The map uses monthly averages so periods can differ in length. If the district average rose by 20%,
      the expected rate for each block is its earlier average increased by 20%.</p>
    <ul class="meth-list">
      <li><strong>Persistently hot</strong> means the block reached the threshold in both periods and did not qualify as cooled.</li>
      <li><strong>Newly emerged</strong> means the block reached the threshold only in the selected period
        and its rate was more than ${percent}% above the expected rate.</li>
      <li><strong>Cooled</strong> means the block reached the threshold in the earlier period.
        Its monthly average fell and was more than ${percent}% below the rate expected from the district trend.
        A cooled block can still meet the hotspot threshold.</li>
    </ul>
    <p>“Newly emerged” describes the difference between these two periods.
      A block may have become a hotspot before the selected period began.</p>`;
}
