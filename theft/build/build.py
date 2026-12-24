"""Build theft series, maps and homepage indicators from shared geographic assignments."""
import csv
import datetime
import json
import os
import subprocess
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

# Hold back one month when the latest full month misses the open-report threshold.
REPORTED_SETTLE_LAG = 1

# Qualifying supplements can arrive months after the theft. Keep the recent count
# on the card, but flag the blue line until a full year of follow-up has passed.
# See ../../docs/theft-reporting-delays.md.
ARREST_CONTEXT_LAG = 2
ARREST_SETTLE_LAG = 12

# Use filing delays only to select a comparison month. Filing and publication
# can be months apart. See ../../docs/theft-report-revisions.md.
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
    """Measure filing lag by resolution for a reference year ending at least 12 months ago."""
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
    filing_delays[resolution] = Counter(lags)
    n = len(lags)
    pctile = lambda p: lags[min(n - 1, int(p / 100 * n))] if n else None
    within = lambda d: round(sum(1 for x in lags if x <= d) / n * 100) if n else None
    # Empirical CDF F(k) = fraction filed within k days of the incident.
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
        # are computed from — the reader can eyeball the lag themselves. The share filed is derived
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
    """Estimated fraction of a month's reports filed `delta` days after month-end.
    An incident on day d (1..D) is (delta + (D-d)) days old today, so averaging F(delta+j) over
    j=0..D-1 gives the estimated share filed (convolving the lag CDF over the month)."""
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


def top_intersection(corners, months, end, length):
    # The denominator on the card includes reports without an intersection.
    idx = months.index(end) + 1
    counts = defaultdict(Counter)
    for corner in corners:
        counts[corner["i"]].update(corner["m"])
    def total(name, stop):
        return sum(counts[name][m] for m in months[stop-length:stop])
    if idx < length + 12 or not counts:
        return None
    top = min(counts, key=lambda n: (-total(n, idx), n))
    if not total(top, idx):
        return None
    return {"intersection": top, "current": total(top, idx), "prior": total(top, idx-12)}


def write_checks():
    # Publish only grouped counts for the sample and the vehicle detail charts.
    with open(os.path.join(DATA, "filing-delays.csv"), "w", newline="") as f:
        writer = csv.writer(f, lineterminator="\n")
        writer.writerow(["district", "sample", "status", "days_to_file", "reports"])
        for status, delays in filing_delays.items():
            for days, n in sorted(delays.items()):
                writer.writerow(["Northern", settling["ref_window"], status, days, n])
    with open(os.path.join(DATA, "vehicle-counts.csv"), "w", newline="") as f:
        writer = csv.writer(f, lineterminator="\n")
        writer.writerow(["district", "breakdown", "category", "reports"])
        for district, detail in agg["signals"]["vehicle"]["detail"].items():
            mix = detail["type_mix"]
            for name, n in {**mix["buckets"], "untyped": mix["untyped"]}.items():
                writer.writerow([district, "type", name, n])
            for hour, n in enumerate(detail["hours"]):
                writer.writerow([district, "hour", hour, n])
            corners = Counter(r.get("intersection") or "" for r in records["vehicle"][district])
            for name, n in sorted(corners.items()):
                safe = "'" + name if name.lstrip().startswith(("=", "-", "+", "@")) else name
                writer.writerow([district, "intersection", safe, n])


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

    filing_delays = {}
    settling = reporting_lag(RES_REPORTED)
    settling_arrests = reporting_lag(RES_ARREST)
    rep_cdf = settling.pop("cdf")                      # keep the raw curve out of the baked JSON
    settling_arrests.pop("cdf", None)

    # Test the unrounded estimate once. The fallback month is never retested.
    def completeness_of(ym):
        delta = (TODAY - month_last_day(ym)).days
        return month_completeness(rep_cdf, delta, month_len(ym))

    comp_latest_complete = completeness_of(latest_complete)
    if comp_latest_complete >= SOLID_COMPLETENESS:
        latest_settled = latest_complete
    else:
        latest_settled = months[-2 - REPORTED_SETTLE_LAG]
    settled_completeness = completeness_of(latest_settled)
    eff_settle_lag = months.index(latest_complete) - months.index(latest_settled)  # 0 or 1 today
    arrest_context_month = months[-2 - ARREST_CONTEXT_LAG]
    latest_settled_arrests = months[-2 - ARREST_SETTLE_LAG]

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
        "arrest_context_month": arrest_context_month,            # provisional count on district cards
        "latest_settled_month_arrests": latest_settled_arrests,  # last solid point on the blue line
        "settle_lag_months": eff_settle_lag,                     # effective reported lag today (0 or 1)
        "settle_lag_months_arrests": ARREST_SETTLE_LAG,
        # Historical field names retained for the filing estimates.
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
        "settling": settling,                             # open reports only
        "settling_arrests": settling_arrests,
        "signals": {},
        "excluded": [{"code": e["code"], "reason": e["reason"]} for e in EXCLUDED],
    }
    print(f"filing lag (reference {agg['settling']['ref_window']}, n={agg['settling']['n']}): "
          f"median {agg['settling']['median_days']}d · {agg['settling']['within_30_pct']}% ≤30d · "
          f"p90 {agg['settling']['p90_days']}d")
    print(f"estimated filed for {latest_complete}: {comp_latest_complete*100:.1f}% "
          f"(threshold {SOLID_COMPLETENESS*100:.1f}%) → headline={latest_settled} "
          f"(lag {eff_settle_lag}mo), arrests={arrest_context_month} "
          f"(solid through {latest_settled_arrests})")
    provenance = {
        "generated": TODAY.isoformat(),
        "dataset": DATASET, "domain": DOMAIN, "districts": DISTRICTS,
        "dataset_url": f"https://{DOMAIN}/d/{DATASET}",
        "history_start": HISTORY_START,
        "latest_settled_month": latest_settled,
        "arrest_context_month": arrest_context_month,
        "latest_settled_month_arrests": latest_settled_arrests,
        "settle_note": (
            f"<p>The comparison month depends on how long it took to file {settling['n']:,} open reports "
            f"of shoplifting, commercial burglary or commercial robbery in Northern ({settling['ref_window']}). "
            f"Each report counts once in this sample. About 90% were filed within {settling['p90_days']} days.</p>"
            f"<p>Based on those delays, about {comp_latest_complete * 100:.1f}% of reports for "
            f"{month_last_day(latest_complete):%B %Y} would have been filed by {TODAY:%B} {TODAY.day}, {TODAY.year}. "
            f"Reports can take additional time to appear on DataSF. This estimate cannot tell how many "
            f"reports are already public.</p>"
            f"<p>The estimate gives each day of the month equal weight. For each day, it uses the share of "
            f"the sample filed within the number of days since then. If the average falls below "
            f"{SOLID_COMPLETENESS * 100:.1f}% before rounding, comparisons move back one month without "
            f"testing that month again. All districts and vehicle theft use the same month. "
            f"The two-week comparison for open reports ends with the week of {latest_settled_week}.</p>"
            f"<p>For the {agg['settling_arrests']['n']:,} reports involving citations or arrests, "
            f"about 90% were filed within {agg['settling_arrests']['p90_days']} days. "
            f"The source links include all districts. The estimate uses only locations in Northern. "
            f"<a href=\"{agg['settling']['lag_query_url']}\" target=\"_blank\" rel=\"noopener\">"
            f"Open reports ↗</a> · "
            f"<a href=\"{agg['settling_arrests']['lag_query_url']}\" target=\"_blank\" rel=\"noopener\">"
            f"Reports with citations or arrests ↗</a>.</p>"),
        "axes": {
            "reported": {"where": f"resolution = '{RES_REPORTED}'",
                         "why": "The goals count reports marked “Open or Active” when filed. "
                                "That status doesn’t identify who filed the report."},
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
            "reported_label": sig.get("reported_label", "Reports open at filing"),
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
              f"AND {DATE_COL} < '{coverage['metrics']['shoplifting']['end']}' GROUP BY incident_year ORDER BY incident_year")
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
        "note": "Several businesses can share one intersection. Changes can reflect reporting practices.",
        "leaders": {d: {length: top_intersection(corners, months, latest_settled, length)
                        for length in (3, 12)}
                    for d, corners in {**map_districts, "Citywide": sum(map_districts.values(), [])}.items()},
    }

    os.makedirs(DATA, exist_ok=True)
    write_checks()
    agg["revisions"] = json.loads(subprocess.check_output(
        ["node", os.path.join(HERE, "revisions.mjs")], input=json.dumps(agg), text=True))
    print(f"revision check: {agg['revisions']['status']} · {len(agg['revisions']['flags'])} flags")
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
