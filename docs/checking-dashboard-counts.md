# Checking district shares and map comparisons

December 23, 2026 · Reviews H5 and T6 · Baseline `4441e20` · December 22 data snapshot

## District shares

Previously, Drug Activity and Unhoused described a historical share as
“typically” without giving its dates. Theft showed a 12-month share next
to a monthly headline. Its historical comparison extended into the partial
month after the report cutoff.

On Drug Activity and Unhoused, **See counts** opens the chart calculation
below the citywide summary. On Theft, select the district share beside
the citywide trend. The tables show both date ranges, the district and
citywide counts and the resulting percentages. The links keep the selected
district and filters.

For each period, divide the district count by the citywide count after
[location checks](../README.md#how-reports-are-assigned-to-police-districts).
Each report carries the same weight. A month with twice as many reports
contributes twice as much to the historical share. A dash means there is
no citywide count to divide by.

| Northern district, all hours | Dates | District | Citywide | Share |
|---|---|---:|---:|---:|
| Drug-related dispatch records | Nov 2026 | 107 | 728 | 15% |
| Drug-related dispatch records | Jan 2023–Nov 2026 | 3,543 | 28,041 | 13% |
| Open shoplifting reports | Dec 2025–Nov 2026 | 206 | 2,778 | 7% |
| Open shoplifting reports | Jan 2021–Nov 2026 | 1,431 | 12,989 | 11% |

Drug Activity and Unhoused use the latest month evaluated for the selected
measure and hours. For example, dealer arrests stop in October 2026 in this
snapshot. The hotspot date controls leave these shares unchanged. The
[dotted citywide trend line](citywide-chart-scale.md) has its own scale.

### Theft cutoff

The recent share still covers 12 months. Both shares now end at the same
evaluated month as the open-report headline. For Northern shoplifting, the
old historical share included part of December 2026 and used 1,435 of 13,072
reports. Ending in November removes 4 district and 83 citywide reports from
that comparison. The historical share rounds to 11% with either cutoff.

| Measure | Largest absolute shift across 10 districts, percentage points | Displayed historical shares changed | Arrows changed |
|---|---:|---:|---:|
| Shoplifting | 0.0394 | 0 | 0 |
| Commercial burglary and robbery | 0.0488 | 0 | 0 |
| Motor vehicle theft | 0.0276 | 0 | 0 |

This cutoff is the only change to the underlying calculations. The charts
still show later months where available. Counts, reporting dates, source
filters, and saved views are unchanged.

## Hotspot comparisons

Open the calculation below the historical map. With a block selected, the
table compares that block with its district over the same dates and hours.
With no selection it shows the district, or all ten districts in Citywide.
The table uses the same monthly series as the [hotspot classification](hotspot-cooling.md).
The change compares unrounded monthly averages, so it also works for periods
of unequal length. The popup and classification thresholds remain unchanged.

| Drug-related dispatch records | Jun–Aug 2026 | Sep–Nov 2026 | Change |
|---|---:|---:|---:|
| Fillmore St and Oak St | 6 | 2 | −67% |
| Northern district | 306 | 335 | +9% |

## Shoplifting rankings and sources

The heading shows how many reports are mapped for the selected area and
period. Each intersection’s share uses all those reports, including those
at intersections outside the top twelve. For Northern from January 2025
through November 2026, Bush St and Fillmore St had 107 of 413 mapped reports
(26%). The [vehicle breakdown](theft-report-scope.md) keeps its separate
period and counting rules.

Generic count links now say **Citywide count before location checks**.
Monthly and yearly queries identify their grouping. The separate Unhoused
queries retain their category names. Individual source rows and the live
map’s rectangular search have different labels. Public records may have
changed since the snapshot. No new downloads were added.

Earlier corrections covered the other figures in H5. The homepage links
to [both counts for each comparison](homepage-comparisons.md). The live
map shows the [total for the selected hours](recent-activity-counts.md).
Separate offense charts replaced the [overlapping drug total](drug-enforcement-breakdown.md).
The [filing estimate](theft-report-revisions.md) moved to the Theft methodology.

## Verification

The [location checks](../validation/locations.mjs) compare both rows of each
[share table](../shared/district-share.js) against the daily counts on each
refresh. All 420 rows matched, including 120 on Drug Activity, 240 on Unhoused
and 60 on Theft. The five shoplifting date presets were checked across ten
districts and Citywide. All 55 mapped totals matched the assigned counts in
this snapshot. All 78 browser tests for the homepage and three dashboards
passed locally.

```sh
node validation/locations.mjs
npm run test:e2e -- --project=homepage --project=drug --project=unhoused --project=theft
```
