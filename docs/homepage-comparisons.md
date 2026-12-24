# Dates and counts for year-over-year comparisons

Updated December 24, 2026 · Reviews H2 and X2 · December 22 data snapshot

## Decision

Keep the reporting periods and count definitions. Compare counts before rounding.
If either period is below 20, show the latest count first and the earlier count second.
Otherwise, keep the percentage and use a neutral color below 5% in either direction.
Show the dates under each comparison on the homepage and the corresponding
Drug Activity, Unhoused and Theft cards. The date next to “Updated” tells
readers when the data was refreshed. Each comparison has its own cutoff.

The homepage’s **Dates and counts** link opens the existing footer, focuses
the selected district’s heading and preserves the district in the URL. Choose
a measure to see both years in a table. Each pair of counts has a row for
[citywide exclusions](theft-report-scope.md#citywide-location-exclusions).
The details below give the reasons, full dates and source links for each period.
Short hover titles remain available.
The full card still opens its dashboard.

| Earlier count | Latest count | Display | Reason |
|---:|---:|---|---|
| 0 | 22 | 22 vs 0 | Percentage change from zero is undefined. |
| 0 | 0 | 0 vs 0 | Both periods have known zero counts. |
| 1 | 6 | 6 vs 1 | Five more reports can produce a large percentage. |
| 19 | 0 | 0 vs 19 | Both counts are below 20. |
| 20 | 0 | 0 vs 20 | The latest count is below 20. |
| 100 | 101 | ↑1% | Both counts qualify. The color stays neutral. |
| Unavailable | 22 | — | A required count is missing. |

The threshold is a reading aid. It does not establish statistical significance.
Fraud, street robbery and dog bites always show provisional count pairs.
The [dispatch source tables](../shared/dispatch.js) apply the same small-count
rule to each source and to the total for the selected hours. On the drill-down
pages, previous periods and annual comparisons use the same display rules.
Calendar months can have different numbers of days. The comparisons use totals.

## Why the dates matter

In the December 22 snapshot the most recent two weeks for drug-related
dispatch records ended eight weeks after the two weeks for dealer arrests.
The Drug Activity methodology previously gave only October 19, the Monday
starting the second week of the arrest comparison. The [build](../drug/build/03_rollup.py)
now gives the full two-week range.

| Measure | 2 weeks in 2026 | 1 month | 3 months |
|---|---|---|---|
| Drug-related dispatch records, unhoused dispatch records and 311 encampment and unhoused reports | Dec 7–20 | Nov | Sep–Nov |
| Dealer arrests | Oct 12–25 | Oct | Aug–Oct |
| Shoplifting and commercial burglary and robbery | Nov 16–29 | Nov | Sep–Nov |
| Fraud, dog bites and street robbery | Sep 17–30 | Sep | Jul–Sep |

The [shared comparison code](../shared/report-changes.js) uses the same
weekdays 52 weeks earlier. Monthly comparisons use the same calendar months
one year earlier. The date labels use the final included day of each period.
For example, Mission dealer arrests compare October 12–25, 2026 with
October 13–26, 2025. The monthly comparison is October in both years.

## Homepage tagline (H4)

December 23, 2026 · Reviewed and retained the original tagline.

The introduction describes the purpose of the site, including intervention
analysis. Opening a [saved intervention](../hypothesis/js/app.js) runs a
[fresh SF OpenData query](../hypothesis/js/soda.js) for each selected measure
using the saved pin and radius. “Live” refers to querying the records available
at that time. Agencies can publish or revise records later.

The [homepage cards](../js/app.js) use a dated snapshot. Keep the update date
and the comparison periods visible. Changes in these counts alone cannot
establish that an intervention caused them. No wording or calculations changed.

## December 24 verification

Across the ten districts and citywide, 210 comparisons cover three durations.
The classifications below are mutually exclusive. Provisional counts take precedence.

| Period | Provisional pairs | Other count pairs | Neutral percentages | Colored percentages |
|---|---:|---:|---:|---:|
| Two weeks | 4 | 43 | 3 | 20 |
| One month | 4 | 35 | 7 | 24 |
| Three months | 4 | 23 | 3 | 40 |
| Total | 12 | 101 | 13 | 84 |

## Verification of the December 23 release

Checked the rendered homepage for all ten districts and citywide against
the corresponding dashboard pages at their default settings. All 210 badges
agreed. The 420 counts and date ranges in the new tables matched the saved
daily records and the full dates in the source disclosures.

| Period | Comparisons | Earlier count 0 | Earlier count 1–19 | Newly marked with ~ |
|---|---:|---:|---:|---:|
| 2 weeks | 70 | 10 | 32 | 0 |
| 1 month | 70 | 8 | 27 | 27 |
| 3 months | 70 | 2 | 19 | 19 |
| Total | 210 | 20 | 78 | 46 |

The table records the earlier design. The December 24 change replaces the
tilde with counts whenever either period is below the cutoff.

The [location checks](../validation/locations.mjs) verify the totals and display
rules at each refresh. The [homepage tests](../homepage/tests/e2e.spec.js) cover
the district link, keyboard access, mobile layout, missing counts, the 19–20
boundary, year-end dates and agreement with the drill-down pages.

```sh
python3 validation/validate_build.py
npm run test:e2e -- --project=homepage --project=drug --project=unhoused --project=theft
```
