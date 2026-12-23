"""Build theft series, maps and homepage indicators from shared geographic assignments."""
import datetime
import json
import os
import urllib.parse

from collections import Counter, defaultdict
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'shared/build'))
from sources import registry, pull, assign, publish_coverage, monthly_query
from signals import (SIGNALS, EXCLUDED, DATASET, DOMAIN, DISTRICTS, DATE_COL,
                     HISTORY_START, RES_REPORTED, RES_ARREST)

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(os.path.dirname(HERE), "data")
TODAY = datetime.date.today()

# Reports appear only after supervisor approval, so the latest calendar months under-report
# (../plan.md §5.4). The headline uses the latest *settled* month: this many complete months back.
#
# Per-resolution settling (plan-property-crime-expansion.md Workstream F): the two axes settle at very
# different speeds, so they get different buffers. REPORTED (victim/merchant reports) settles fast —
# ~98% within a month, p90≈9 days — so the reported headline holds back only ONE complete month.
# ARREST (Cite or Arrest Adult) carries a long enforcement tail (p90≈242 days), so it stays TWO months
# back to avoid showing an under-counted recent month as final. The reported buffer is the public
# default (`settle_lag_months`); the arrests context uses its own.
REPORTED_SETTLE_LAG = 1
ARREST_SETTLE_LAG = 2

# Settle rule v2 (plan-settle-completeness.md): instead of always holding the reported headline a fixed
# REPORTED_SETTLE_LAG months back, estimate the latest complete month's completeness from the measured
# incident→report lag CDF and its age today. Evaluate it once it clears this threshold; otherwise fall
# back one more month (always ≥31 days old ⇒ always mature). The −1 months we already trust sit ~98.7%
# complete, so 0.985 means "as solid as the months we already publish." Arrests stay at −2 regardless.
SOLID_COMPLETENESS = 0.985


def query_url(soql_query):
    """A runnable Socrata JSON link for the exact query (for dashboard footnotes)."""
    return f"https://{DOMAIN}/resource/{DATASET}.json?" + urllib.parse.urlencode({"$query": soql_query})


# All merchant-theft subcategories together — used to measure the reporting lag.
MERCHANT_WHERE = ("incident_subcategory in('Larceny Theft - Shoplifting',"
                  "'Burglary - Commercial','Robbery - Commercial')")


def first_of_month(months_back):
    total = TODAY.year * 12 + (TODAY.month - 1) - months_back
    return datetime.date(total // 12, total % 12 + 1, 1)


def reporting_lag(resolution, district="Northern"):
    """Measure incident→report-filed lag for ONE resolution axis over a fully-settled 12-mo window
    (ended ≥12mo ago), so the dashboard can show why recent months are incomplete with real, current
    numbers. Splitting by resolution matters: a mixed stat is dominated by the slow arrest tail and
    over-states how long *reported* theft takes to settle (plan-property-crime-expansion.md Workstream F)."""
    lo, hi = first_of_month(24), first_of_month(12)
    # The reference sample pools both measures. One report can qualify for both.
    seen = set()
    lags = []
    for key in ('shoplifting', 'commercial'):
        for r in records[key][district]:
            if (r['id'] not in seen and r.get('reported') and r['resolution'] == resolution
                    and lo.isoformat() <= r['date'] < hi.isoformat()):
                seen.add(r['id'])
                days = (datetime.date.fromisoformat(r['reported'][:10])
                        - datetime.date.fromisoformat(r['date'])).days
                if days >= 0:
                    lags.append(days)
    lags.sort()
    n = len(lags)
    pctile = lambda p: lags[min(n - 1, int(p / 100 * n))] if n else None
    within = lambda d: round(sum(1 for x in lags if x <= d) / n * 100) if n else None
    # Empirical CDF F(k)=P(report filed within k days of incident), k=0..CDF_MAX — the basis for the
    # month-completeness estimate (plan-settle-completeness.md). Kept in the return for the caller;
    # popped before baking (the card shows the derived missing-% scalars, not the raw curve).
    cdf = [round(sum(1 for x in lags if x <= k) / n, 6) if n else 0.0 for k in range(CDF_MAX + 1)]
    return {
        "ref_window": f"{lo:%b %Y}–{first_of_month(13):%b %Y}",
        "n": n,
        "median_days": pctile(50),
        "within_7_pct": within(7),
        "within_30_pct": within(30),
        "within_60_pct": within(60),
        "p90_days": pctile(90),
        "cdf": cdf,
        # Reader-facing verifiability: the exact raw rows (incident vs report date) these percentiles
        # are computed from — the reader can eyeball the lag themselves. The completeness % is derived
        # from this curve (no single query returns it), so we link the raw data, not a fake exact-match.
        "lag_query_url": query_url(
            f"SELECT DISTINCT incident_id, {DATE_COL}, report_datetime, latitude, longitude, point "
            f"WHERE ({MERCHANT_WHERE}) AND resolution='{resolution}' "
            f"AND {DATE_COL} >= '{lo}' AND {DATE_COL} < '{hi}' ORDER BY {DATE_COL} LIMIT 50000"),
    }


CDF_MAX = 120  # longest incident→report lag we model (days); tail beyond this is negligible for theft


def month_last_day(ym):
    y, m = int(ym[:4]), int(ym[5:7])
    return datetime.date(y + m // 12, m % 12 + 1, 1) - datetime.timedelta(days=1)


def month_len(ym):
    y, m = int(ym[:4]), int(ym[5:7])
    return (month_last_day(ym) - datetime.date(y, m, 1)).days + 1


def month_completeness(cdf, delta, days_in_month):
    """Estimated fraction of a month's reports that have arrived `delta` days after month-end.
    An incident on day d (1..D) is (delta + (D-d)) days old today, so averaging F(delta+j) over
    j=0..D-1 gives the month's expected completeness (convolving the lag CDF over the month)."""
    last = len(cdf) - 1
    return sum(cdf[min(delta + j, last)] for j in range(days_in_month)) / days_in_month


def month_axis(start_ym, end_ym):
    sy, sm = int(start_ym[:4]), int(start_ym[5:7])
    ey, em = int(end_ym[:4]), int(end_ym[5:7])
    months, y, m = [], sy, sm
    while (y, m) <= (ey, em):
        months.append(f"{y:04d}-{m:02d}")
        m += 1
        if m == 13:
            m, y = 1, y + 1
    return months


# ── weekly axis (homepage 2wk YoY chip; plan-2wk-chip) — Monday-start ISO dates. Theft reports SETTLE
# (report-approval lag), so the 2wk chip anchors to `latest_settled_week`, not the calendar-latest. ──
def week_start(iso):
    d = datetime.date.fromisoformat(iso[:10])
    return (d - datetime.timedelta(days=d.weekday())).isoformat()


def week_axis(start, end):
    w = start - datetime.timedelta(days=start.weekday())
    weeks = []
    while w <= end:
        weeks.append(w.isoformat())
        w += datetime.timedelta(days=7)
    return weeks


def settled_week(weeks, latest_settled_month):
    """Last week whose week-end (start+6d) falls strictly before the month AFTER latest_settled_month —
    anchoring the fortnight settle horizon to the same month buffer the 1mo/3mo cards trust."""
    y, m = int(latest_settled_month[:4]), int(latest_settled_month[5:7])
    cutoff = datetime.date(y + 1, 1, 1) if m == 12 else datetime.date(y, m + 1, 1)
    result = None
    for w in weeks:
        if datetime.date.fromisoformat(w) + datetime.timedelta(days=6) < cutoff:
            result = w
        else:
            break
    return result


def vehicle_detail(sig, district):
    detail = sig['detail']
    buckets = dict.fromkeys(('auto', 'truck', 'motorcycle', 'other'), 0)
    hours = [0] * 24
    corners = Counter()
    rows = records['vehicle'][district]
    for r in rows:
        kinds = {detail['types'][d] for d in r['descriptions'] if d in detail['types']}
        if len(kinds) == 1:
            buckets[kinds.pop()] += 1
        hours[r['hour']] += 1
        if r.get('intersection'):
            corners[r['intersection']] += 1
    typed = sum(buckets.values())
    return dict(start=detail['start'], hours=hours,
                type_mix=dict(buckets=buckets, typed=typed, untyped=len(rows)-typed, total=len(rows)),
                top_intersections=[dict(intersection=name, n=corners[name])
                                   for name in sorted(corners, key=lambda name: (-corners[name], name))[:7]])


LURIE_MONTH = "2025-01"


def shoplifting_map(district):
    corners = {}
    for r in records['shoplifting'][district]:
        name = r.get('intersection')
        if name and r['resolution'] == RES_REPORTED:
            corner = corners.setdefault(name, dict(i=name, lat=round(r['lat'], 5),
                                                    lng=round(r['lng'], 5), m=Counter()))
            corner['m'][r['ym']] += 1
    return sorted(corners.values(), key=lambda c: (-sum(c['m'].values()), c['i']))


def load_records(key):
    districts = defaultdict(list)
    for row in json.loads((Path(HERE)/'cache'/f'{key}_assigned.json').read_bytes()):
        if row['district']:
            districts[row['district'].title()].append(row)
    return districts


def totals(series, axis):
    return [sum(col) for col in zip(*(s[axis] for s in series.values()))]


def series(months, lookup):
    return [lookup.get(mo, 0) for mo in months]


if __name__ == "__main__":
    specs = registry('theft', SIGNALS, HISTORY_START)
    if sys.argv[1:] == ['--cached']:
        # Keep the original publication date and reporting ages on an offline rebuild.
        ends = {json.loads((Path(HERE)/'cache'/f'{key}_source.json').read_text())['end'] for key in specs}
        if len(ends) != 1:
            raise ValueError('Theft snapshots have different cutoffs')
        TODAY = datetime.date.fromisoformat(ends.pop()) - datetime.timedelta(days=1)
    else:
        pull('theft', specs)
    assign('theft', specs)
    coverage = publish_coverage('theft', specs, as_of=TODAY)
    records = {k: load_records(k) for k in SIGNALS}
    cur_ym = f"{TODAY.year:04d}-{TODAY.month:02d}"
    months = month_axis(HISTORY_START[:7], cur_ym)
    latest_complete = months[-2]                       # current month is partial

    # Reporting-lag curves (reused for both the public caveat stat and the completeness estimate).
    settling = reporting_lag(RES_REPORTED)             # reported-only — feeds the public caveat
    settling_arrests = reporting_lag(RES_ARREST)       # arrest tail — justifies the −2 arrest buffer
    rep_cdf = settling.pop("cdf")                      # keep the raw curve out of the baked JSON
    settling_arrests.pop("cdf", None)

    # Settle rule v2 (plan-settle-completeness.md): estimate the latest complete month's completeness
    # from the reported lag CDF + its age today; evaluate it once it clears SOLID_COMPLETENESS, else
    # fall back one more (always-mature) month. Arrests stay conservative at a fixed −2.
    def completeness_of(ym):
        delta = (TODAY - month_last_day(ym)).days
        return month_completeness(rep_cdf, delta, month_len(ym))

    comp_latest_complete = completeness_of(latest_complete)
    if comp_latest_complete >= SOLID_COMPLETENESS:
        latest_settled = latest_complete                       # newest complete month is already solid
    else:
        latest_settled = months[-2 - REPORTED_SETTLE_LAG]      # hold back one more (mature) month
    settled_completeness = completeness_of(latest_settled)
    eff_settle_lag = months.index(latest_complete) - months.index(latest_settled)  # 0 or 1 today
    latest_settled_arrests = months[-2 - ARREST_SETTLE_LAG]    # enforcement context — kept conservative

    weeks = week_axis(datetime.date.fromisoformat(HISTORY_START[:10]), TODAY)
    latest_settled_week = settled_week(weeks, latest_settled)
    settle_lag_weeks = (weeks.index(weeks[-2]) - weeks.index(latest_settled_week)
                        if latest_settled_week else None)

    agg = {
        "generated": TODAY.isoformat(),
        "dataset": DATASET,
        "districts": DISTRICTS,
        "months": months,
        "latest_complete_month": latest_complete,
        "latest_settled_month": latest_settled,                  # reported (the headline axis)
        "latest_settled_month_arrests": latest_settled_arrests,  # arrests context (settles slower)
        "settle_lag_months": eff_settle_lag,                     # effective reported lag today (0 or 1)
        "settle_lag_months_arrests": ARREST_SETTLE_LAG,
        # Completeness estimates (plan-settle-completeness.md) — surfaced on the reporting-note card.
        "settled_completeness_pct": round(settled_completeness * 100, 1),
        "settled_missing_pct": round((1 - settled_completeness) * 100, 1),
        "latest_complete_completeness_pct": round(comp_latest_complete * 100, 1),
        "latest_complete_missing_pct": round((1 - comp_latest_complete) * 100, 1),
        "solid_threshold_pct": round(SOLID_COMPLETENESS * 100, 1),
        "current_partial_month": cur_ym,
        "weeks": weeks,
        "latest_complete_week": weeks[-2],
        "current_partial_week": weeks[-1],
        "latest_settled_week": latest_settled_week,
        "settle_lag_weeks": settle_lag_weeks,
        "settling": settling,                             # reported-only — feeds the public caveat
        "settling_arrests": settling_arrests,             # arrest tail — justifies the −2 arrest buffer
        "signals": {},
        "excluded": [{"code": e["code"], "reason": e["reason"]} for e in EXCLUDED],
    }
    print(f"reporting lag (settled ref {agg['settling']['ref_window']}, n={agg['settling']['n']}): "
          f"median {agg['settling']['median_days']}d · {agg['settling']['within_30_pct']}% ≤30d · "
          f"p90 {agg['settling']['p90_days']}d")
    print(f"settle rule: latest complete {latest_complete} est {comp_latest_complete*100:.1f}% complete "
          f"(threshold {SOLID_COMPLETENESS*100:.1f}%) → headline={latest_settled} "
          f"(lag {eff_settle_lag}mo, est {settled_completeness*100:.1f}% complete, "
          f"~{(1-settled_completeness)*100:.1f}% still to arrive); arrests={latest_settled_arrests}")
    provenance = {
        "generated": TODAY.isoformat(),
        "dataset": DATASET, "domain": DOMAIN, "districts": DISTRICTS,
        "dataset_url": f"https://{DOMAIN}/d/{DATASET}",
        "history_start": HISTORY_START,
        "latest_settled_month": latest_settled,
        "latest_settled_month_arrests": latest_settled_arrests,
        # Methods/verifiability home for the settled-month rule — the plain-language "why" lives in the
        # #reporting-note callout; this footnote carries only the incremental detail (exact window + n,
        # the runnable raw-lag rows, the derived-completeness method, arrest p90) so the two don't restate
        # each other (dashboard-review Fix 6). Bar printed at one-decimal so it never collides with a
        # month's rounded completeness (Fix 2).
        "settle_note": (
            f"The estimate compares incident dates with filing dates for {agg['settling']['n']:,} open reports "
            f"of theft at businesses in the Northern district ({agg['settling']['ref_window']}). "
            f"The median delay was {agg['settling']['median_days']} days. "
            f"About 90% were filed within {agg['settling']['p90_days']} days. "
            f"These delays give an estimate of the percentage of reports filed for each day of the month. "
            f"The average of those daily percentages applies to every district. "
            f"For the {agg['settling_arrests']['n']:,} reports involving citations or arrests, "
            f"about 90% were filed within {agg['settling_arrests']['p90_days']} days. "
            f"A report that lists both shoplifting and a commercial burglary or robbery counts once in this estimate. "
            f"The source links include all districts. The estimate uses only locations in Northern. "
            f"<a href=\"{agg['settling']['lag_query_url']}\" target=\"_blank\" rel=\"noopener\">"
            f"Open reports ↗</a> · "
            f"<a href=\"{agg['settling_arrests']['lag_query_url']}\" target=\"_blank\" rel=\"noopener\">"
            f"Reports with citations or arrests ↗</a>. The two-week comparison on the homepage "
            f"ends with the week of {latest_settled_week}."),
        "axes": {
            "reported": {"where": f"resolution = '{RES_REPORTED}'",
                         "why": "Reports marked “Open or Active” give an estimate of how often businesses "
                                "report theft. The status alone doesn’t identify who filed the report."},
            "arrests": {"where": f"resolution = '{RES_ARREST}'",
                        "why": "Each report marked “Cite or Arrest Adult” counts once, regardless "
                               "of how many people police cited or arrested."},
        },
        "signals": {}, "excluded": [],
    }

    for key, sig in SIGNALS.items():
        print(f"Building '{key}' …")


        node = {
            "label": sig["label"], "desc": sig["desc"],
            "context_only": sig.get("context_only", False),
            "no_arrests": sig.get("no_arrests", False),
            "reported_label": sig.get("reported_label", "Open theft reports"),
            "noun": sig.get("noun", "open theft reports"),
            "series": {},
            "series_weekly": {},

        }

        for district in DISTRICTS:
            reported, arrests, weekly = Counter(), Counter(), Counter()
            for r in records[key][district]:
                if r['date'] < HISTORY_START:
                    continue
                if r.get('resolution') == RES_REPORTED:
                    reported[r['ym']] += 1
                    weekly[week_start(r['date'])] += 1
                elif r.get('resolution') == RES_ARREST:
                    arrests[r['ym']] += 1
            node['series'][district] = dict(reported=series(months, reported), arrests=series(months, arrests))
            node['series_weekly'][district] = dict(reported=series(weeks, weekly))
        node['citywide'] = {axis: totals(node['series'], axis) for axis in ('reported','arrests')}
        node['citywide_weekly'] = dict(reported=totals(node['series_weekly'], 'reported'))

        # Vehicle-theft detail section (type mix / hour / all-time top corners), per district.
        if sig.get("detail"):
            node["detail"] = {d: vehicle_detail(sig, d) for d in DISTRICTS}
            print(f"    detail baked ({sig['detail']['start']}→present) for {len(DISTRICTS)} districts")

        agg["signals"][key] = node

        metric = coverage['metrics'][key]
        provenance['signals'][key] = dict(label=sig['label'], why=sig['why'], filter=sig['where'],
            dataset_id=DATASET, citywide_query_url=monthly_query(specs[key], HISTORY_START,
                                                               metric['where'], cutoff=metric['end']))
        if sig.get('detail'):
            provenance['signals'][key]['detail_start'] = sig['detail']['start']

    for e in EXCLUDED:
        eq = (f"SELECT incident_year, count(distinct incident_id) AS n WHERE ({e['where']}) "
              f"GROUP BY incident_year ORDER BY incident_year")
        provenance["excluded"].append({**e, "query_url": query_url(eq)})

    # Shoplifting concentration map (Workstream C) — a separate, deferred-loaded artifact so the map's
    # per-corner monthly data never touches the dashboard's first paint ([[layout-shift-plan]]).
    print("Building shoplifting concentration map …")
    map_districts = {}
    for d in DISTRICTS:
        corners = shoplifting_map(d)
        map_districts[d] = corners
        print(f"  {d}: {len(corners)} placed corners "
              f"(top {corners[0]['i']}={sum(corners[0]['m'].values())})" if corners else f"  {d}: 0 corners")
    map_data = {
        "generated": TODAY.isoformat(),
        "dataset": DATASET,
        "signal": "shoplifting",
        "axis": "reported",
        "months": months,
        "lurie_month": LURIE_MONTH,
        "latest_complete_month": latest_complete,
        "latest_settled_month": latest_settled,
        "districts": map_districts,
    }
    provenance["shoplifting_map"] = {
        "note": ("Static concentration map: reported shoplifting per intersection, summed over the "
                 "selected time window. A hot corner ≈ a single store, whose loss-prevention reporting "
                 "can switch on or off — read counts as that store's reporting, not the whole block. "
                 "See ../map-hotspot-findings.md for why a 'what moved since Lurie' framing was rejected."),

    }

    os.makedirs(DATA, exist_ok=True)
    with open(os.path.join(DATA, "aggregates.json"), "w") as f:
        json.dump(agg, f, separators=(",", ":"))
    with open(os.path.join(DATA, "provenance.json"), "w") as f:
        json.dump(provenance, f, indent=2)
    with open(os.path.join(DATA, "shoplifting-map.json"), "w") as f:
        json.dump(map_data, f, separators=(",", ":"))

    size = os.path.getsize(os.path.join(DATA, "aggregates.json"))
    msize = os.path.getsize(os.path.join(DATA, "shoplifting-map.json"))
    print(f"\naggregates.json: {size/1024:.1f} KB · months {months[0]}…{months[-1]} "
          f"(latest complete {latest_complete})")
    print(f"shoplifting-map.json: {msize/1024:.1f} KB · "
          f"{sum(len(v) for v in map_districts.values())} corners across {len(DISTRICTS)} districts")
