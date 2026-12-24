import { reconcile, shiftDay, inputUrl, districtDownload } from './locations.js';
import { changeMagnitude, smallComparison, MIN_COMPARISON_COUNT } from './percent-change.js';
import { yearRanges } from './report-changes.js';

const format = n => n.toLocaleString('en-US');
const month = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const date = new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const windows = ['2 weeks', '1 month', '3 months'];

function dates([start, end], index) {
  const formatter = index === 0 ? date : month;
  return formatter.formatRange(new Date(start), new Date(shiftDay(end, -1)));
}

function change(prior, current) {
  if (smallComparison(prior, current)) return `${format(current)} vs ${format(prior)}`;
  const pct = (current - prior) / prior;
  return `${pct > 0 ? '+' : pct < 0 ? '−' : ''}${changeMagnitude(pct, true)}`;
}

function delta(n, label) {
  if (!n) return `${label} stayed the same.`;
  return `${label} ${n > 0 ? 'rose' : 'fell'} by ${format(Math.abs(n))}.`;
}

function comparison(data, key, district, filter, ranges, index) {
  const [current, previous] = ranges;
  const now = reconcile(data, key, district, current, filter);
  const prior = reconcile(data, key, district, previous, filter);
  if (now.hsoc == null || prior.hsoc == null) {
    return `<p class="dispatch-period" data-period="${index}">Dispatch sources are unavailable for these dates.</p>`;
  }
  const center = now.count - now.hsoc;
  const earlierCenter = prior.count - prior.hsoc;
  const row = (name, before, after) => `<tr><th scope="row">${name}</th>
    <td>${format(before)}</td><td>${format(after)}</td><td>${change(before, after)}</td></tr>`;
  const area = district === 'Citywide' ? district : district + ' district';
  const hours = filter === 'both' ? '' : filter === 'day' ? ' · Day only' : ' · Night only';
  let overlap = '';
  if (key === 'cfs_presence' && now.hsoc) {
    const total = reconcile(data, 'hsoc', district, current, filter).count;
    overlap = `<p>Of the ${format(total)} dispatch records routed through HSOC for ${dates(current, index)},
      ${format(now.hsoc)} also appear in the unhoused dispatch count. Adding the two totals would count them twice.</p>`;
  }
  const explanation = !prior.hsoc && !now.hsoc
    ? `${delta(center - earlierCenter, 'Records from the 911 dispatch center')} Neither period had referrals from 311 via HSOC.`
    : `${delta(now.hsoc - prior.hsoc, 'Referrals from 311 via HSOC')} ${delta(center - earlierCenter, 'Records from the 911 dispatch center')}`;
  const channelMetric = { ...now.inputs[0], where: now.inputs.map(m => '(' + m.where + ')').join(' OR ') };
  const links = [previous, current].map(span =>
    `<a href="${inputUrl(channelMetric, span, filter, false, 'onview_flag')}" target="_blank" rel="noopener">${dates(span,index)} ↗</a>`);
  if (key === 'cfs_presence') links.push(`<a href="${inputUrl(data.metrics.hsoc, current, filter)}" target="_blank" rel="noopener">All HSOC dispatches · ${dates(current,index)} ↗</a>`);
  return `<div class="dispatch-period" data-period="${index}">
    <table>
      <caption>${area}${hours} · ${windows[index]} compared with last year</caption>
      <thead><tr><th scope="col">Dispatch source</th><th scope="col">${dates(previous,index)}</th>
        <th scope="col">${dates(current,index)}</th><th scope="col">Change</th></tr></thead>
      <tbody>${row('911 dispatch center', earlierCenter, center)}${row('311 via HSOC', prior.hsoc, now.hsoc)}
        ${row('Total', prior.count, now.count)}</tbody>
    </table>
    <p><strong>${explanation}</strong></p>${overlap}
    <p>Citywide before location checks · N means dispatch center, HSOC means 311 via HSOC.<br>${links.join(' · ')}</p>
    ${[prior.hsoc, earlierCenter, prior.count, now.hsoc, center, now.count].some(n => smallComparison(n))
      ? `<p>For counts below ${MIN_COMPARISON_COUNT}, the change column shows both counts, latest first.</p>` : ''}
  </div>`;
}

// Each comparison uses the exact dates behind the homepage badges and dashboard tags.
export function dispatchBreakdown(agg, data, key, district, filter = 'both') {
  if (!['cfs_presence', 'cfs_drug'].includes(key)) return '';
  const ranges = yearRanges(agg, key);
  const definition = key === 'cfs_presence'
    ? 'Each dispatch record classified as “Homeless Complaint” or “Sit/Lie Enforcement” counts once. Records marked as duplicates are excluded. A single 311 request can appear in both the 311 and dispatch counts.'
    : 'Each “Suspicious Person” dispatch record with a matching drug-related term in the notes counts once. A keyword match alone doesn’t confirm drug activity.';
  return `<section class="dispatch-sources" data-dispatch="${key}">
    <p>${definition}</p>
    <fieldset>
      <legend>Compare with last year</legend>
      ${windows.map((label, i) => `<label><input type="radio" name="period-${key}" value="${i}" ${i === 1 ? 'checked' : ''}> ${label}</label>`).join('')}
      ${windows.map((_, i) => comparison(data, key, district, filter, ranges.slice(2*i, 2*i+2), i)).join('')}
    </fieldset>
    ${key === 'cfs_presence' ? `<p>All dispatch types routed through HSOC${districtDownload(data, 'hsoc', filter)}</p>` : ''}
    <div class="dispatch-guide">
      <p><strong>911 dispatch center</strong>The center handles emergency and non-emergency calls. The records don’t show which number someone dialed.</p>
      <p><strong>311 via HSOC</strong>These 311 requests reached dispatch through the Healthy Streets Operations Center (HSOC). People can submit requests by phone, on the web or through the SF311 app.</p>
    </div>
  </section>`;
}
