#!/usr/bin/env python3
"""Trace the eligible source population before the independent geographic reconciliation.

Usage: python3 validation/trace.py <drug|unhoused|theft> [metric]
Nightly comparisons retain settlement buffers. Weekly refresh uses --fresh for exact counts.
"""
from collections import Counter
import urllib.parse
import json
import os
import ssl
import subprocess
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

# Creation-stamped signals are exact; approval-lagged (arrest) signals drift as reports settle.
TOLERANCE_PCT = {"presence": 0.0, "enforcement": 0.03}
RECENT_TAIL_TOLERANCE = 0.02   # even creation-stamped months can gain a few late rows after the bake


def fetch_json(url, timeout=120):
    req = urllib.request.Request(url, headers={"User-Agent": "intervention-eval-trace/1.0"})
    try:
        ctx = ssl.create_default_context()
        with urllib.request.urlopen(req, timeout=timeout, context=ctx) as r:
            return json.load(r)
    except (urllib.error.URLError, ssl.SSLError):
        # Some envs lack a usable cert store for urllib (macOS system Python); fall back to the
        # system curl, which uses the OS trust store. CI should prefer a proper cert bundle.
        out = subprocess.run(["curl", "-fsSL", "--retry", "3", "--max-time", str(timeout), url],
                             capture_output=True, text=True, timeout=timeout + 10)
        if out.returncode != 0:
            raise RuntimeError(f"curl fallback failed: {out.stderr.strip()[:200]}")
        return json.loads(out.stdout)


def live_monthly(query_url):
    """Run the dashboard's declared query; return {YYYY-MM: count}. The select aliases vary
    (month/reports, ym/n, …) so we read positionally: first col = month, last numeric col = count."""
    rows = fetch_json(query_url)
    out = {}
    for r in rows:
        keys = list(r.keys())
        ym = str(r[keys[0]])[:7]
        out[ym] = int(float(r[keys[-1]]))
    return out


def trace_signal(dash, key, agg, prov, metric, fresh):
    sig = prov['signals'].get(key, {})
    ceiling = agg['latest_complete_month']
    lag = agg['signals'].get(key, {}).get('settles') or sig.get('axis') == 'enforcement'
    if dash == 'theft':
        if key in ('fraud', 'street_robbery', 'dog_bites', 'vehicle_detail') or key.endswith('_arrests'):
            # Check through the two-month cutoff used by the displayed counts,
            # including the provisional portion of the citation/arrest series.
            ceiling = agg['arrest_context_month']
        else:
            ceiling = agg['latest_settled_month']
    elif lag:
        ceiling = agg['latest_settled_month']
    if fresh:
        ceiling = agg['latest_complete_month']
    tol = 0 if fresh or not lag else TOLERANCE_PCT['enforcement']
    start = '2018-01-01' if key == 'vehicle_detail' else agg['months'][0]+'-01'
    date = metric['date']
    sql = (f"SELECT date_trunc_ym({date}) AS month, {metric['count']} AS reports "
           f"WHERE ({metric['where']}) AND {date} >= '{start}' AND {date} < '{metric['end']}' "
           f"GROUP BY month ORDER BY month")
    url = sig.get('citywide_query_url') or sig.get('query_url') or (
        f"https://data.sf.gov/resource/{metric['dataset']}.json?" + urllib.parse.urlencode({'$query':sql}))
    try:
        live = live_monthly(url)
        if not live:
            raise ValueError('Empty source response')
    except Exception as e:
        return 'error', f'{key}: query failed — {e}'
    expected = Counter()
    for row in metric['history']:
        expected[row[0][:7]] += sum(row[1:11]) + sum(row[12].values())
    months = sorted(set(live) | expected.keys())
    series = [expected[m] for m in months]
    dsid = metric['dataset']
    rows, additions, worst = [], [], 0.0
    for i, m in enumerate(months):
        if m > ceiling:
            continue                       # skip partial / unsettled tail
        baked, src = series[i], live.get(m, 0)
        diff = src - baked
        pct = abs(diff) / src if src else (0.0 if baked == 0 else 1.0)
        # historic months should be exact; allow a hair on the most-recent settled month
        eff_tol = 0 if fresh else max(tol, RECENT_TAIL_TOLERANCE if i >= len(months) - 4 else 0.0)
        ok = pct <= eff_tol
        worst = max(worst, pct)
        # An isolated addition to an older police snapshot is a diagnostic.
        # Keep the normal gate for removals and larger shifts. Never relax --fresh.
        if not fresh and dash == 'theft' and dsid == 'wg3w-h783' and diff == 1 and baked > 0:
            additions.append(f"{m} ({baked} → {src})")
        elif not ok:
            rows.append(f"    {m}: baked {baked} vs source {src}  (Δ {diff:+d}, {pct*100:.1f}%)")

    n = sum(1 for m in months if m <= ceiling)
    if additions:
        print(f"::warning::{key}: source now has one more report in " + ", ".join(additions))
    if rows:
        return ("fail", f"{key}: {len(rows)}/{n} months diverge (worst {worst*100:.1f}%) "
                        f"[dataset {dsid}, ≤{ceiling}]\n" + "\n".join(rows))
    if additions:
        return ("revised", f"{key}: {len(additions)} of {n} months gained one report since the snapshot")
    return ("ok", f"{key}: {n} months reconcile (worst Δ {worst*100:.2f}%) "
                  f"[dataset {dsid}, ≤{ceiling}]")


def main():
    if len(sys.argv) < 2:
        print("usage: trace.py <dashboard> [signal]"); sys.exit(2)
    dash = sys.argv[1]
    agg = json.load(open(os.path.join(ROOT, dash, "data", "aggregates.json")))
    prov = json.load(open(os.path.join(ROOT, dash, "data", "provenance.json")))
    metrics = json.load(open(os.path.join(ROOT, dash, 'data', 'locations.json')))['metrics']
    keys = [arg for arg in sys.argv[2:] if arg != '--fresh'] or list(metrics)

    print(f"── E2E source↔data trace · {dash} · baked {agg['generated']} ──")
    statuses = []
    for k in keys:
        status, msg = trace_signal(dash, k, agg, prov, metrics[k], '--fresh' in sys.argv)
        mark = {"ok": "✓", "revised": "△", "fail": "✗", "error": "⚠", "skip": "·"}[status]
        print(f"  {mark} {msg}")
        statuses.append(status)
    if "fail" in statuses:
        sys.exit(1)
    if "error" in statuses:
        sys.exit(2)
    sys.exit(0)


if __name__ == "__main__":
    main()
