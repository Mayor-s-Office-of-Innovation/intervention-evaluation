# Late reports on the Theft dashboard

December 23, 2026 · Review T2 · Baseline `3904d4c` · December 22 data snapshot

## Decision

Keep both district lines on the month of the theft. A supplemental report filed
in February about a September theft can raise September’s count. The incident
and filing dates alone cannot establish when police cited or arrested someone.
The [report counting rules](theft-report-counts.md) still apply.

The blue line covers reports marked “Cite or Arrest Adult” for shoplifting
and commercial burglary or robbery. It ends at the last complete calendar month.
Months with less than a year of follow-up appear dashed. The card keeps the
recent count and drops the year-over-year percentage because the earlier month
has had another year to receive follow-ups.

The [build](../theft/build/build.py) counts full calendar months from the end of
the incident month. The two dates serve different purposes.

| December 22 snapshot | Rule | Result |
|---|---|---|
| Count below the chart (`arrest_context_month`) | Two full months of follow-up | September 2026, after October and November |
| Last solid blue point (`latest_settled_month_arrests`) | Twelve full months of follow-up | November 2025 |
| Dashed blue points | Every month after the last solid point | December 2025 through the partial December 2026 |

Northern’s September counts are six shoplifting reports and two commercial
burglary or robbery reports. The previous shoplifting comparison showed a 200%
increase from two reports. One of those two was filed in February 2026 about a
September 2025 theft. The newer September has had much less time for such reports.

## Why allow a year

The [SFPD data guide](https://sfdigitalservices.gitbook.io/dataset-explainers/sfpd-incident-report-2018-to-present)
describes supplemental reports and the difference between the incident date
and filing date. For the [district analysis](theft-reporting-delays-2026-12-23.csv),
use assigned reports from the saved snapshot, restrict to “Cite or Arrest Adult”
and count distinct `incident_id` values. The combined rows (`both`) count a report
that qualifies for both measures once. Report types were matched by ID against
[SFPD incident reports](https://data.sf.gov/d/wg3w-h783) on December 23, checking
the incident date, filing timestamp and resolution against the snapshot.

For each incident month, compare `report_datetime` with the last day of the
twelfth month that follows. The denominator includes only reports visible in the
snapshot. The CSV labels the first sample below as `earlier`.

| Incident months | Citywide reports | Filed by the end of month 12 | Share |
|---|---:|---:|---:|
| January 2021–November 2024 | 4,452 | 4,434 | 99.60% |
| December 2024–November 2025 | 1,390 | 1,388 | 99.86% |

In the second sample, 23 of Northern’s 80 reports were filed more than 112 days
after the theft. All 23 were supplements. September 1 was 112 days before the
December 22 snapshot, so even the oldest theft in the displayed month had less
follow-up than those reports needed. Older counts can still change.

## Effect on comparisons

For each month from December 2024 through November 2025, compare filings through
the 22nd after two full intervening months with filings for the same incident
month a year earlier through that same cutoff date. Then repeat with the full
snapshot. Across ten districts and two measures, 52 of 240 newer counts increased
after the cutoff. Two comparisons reversed direction, both for commercial
burglary or robbery.

| District and incident month | Filing cutoff | Newer vs. earlier at cutoff | Newer vs. earlier in snapshot |
|---|---|---:|---:|
| Central, December 2024 | March 22, 2025 | 2 vs. 3 | 4 vs. 3 |
| Mission, January 2025 | April 22, 2025 | 6 vs. 7 | 8 vs. 7 |

This reconstruction uses filing dates. Public release can happen later.
Recheck the 12-month rule as additional years become available.

## Verification

- Rebuilt from the December 22 cache. Only the timing fields changed in
  aggregates and provenance. Report counts, open-report comparisons, map data
  and location exclusions stayed the same.
- The [source check](../validation/trace.py) matched DataSF exactly for both
  measures across all 69 months through September 2026, before location checks.
  The district totals also reconciled against the saved location records.
- All 28 homepage and Theft browser tests passed. The [Theft tests](../theft/tests/e2e.spec.js)
  cover the dashed line, month labels, absence of a provisional percentage and
  keyboard navigation to the explanation without changing districts.
