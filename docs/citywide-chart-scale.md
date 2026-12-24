# Reading the dotted citywide line

December 23, 2026 · Review D6 · Baseline `4441e20` · December 22 data snapshot

## Decision

Keep the dotted line on the [Drug Activity](../drug/index.html#northern) and
[Unhoused](../unhoused/index.html#northern) district charts. Its height shows
how the citywide trend compares with the district trend. A crossing can occur
even when the citywide count is many times the district count.

Previously, the legend said “Citywide (scaled)” and hovering over a month
showed only the district count and the count a year earlier. Now the tooltip
names the district and adds the actual citywide count for that month. The
earlier figure is for the same district and appears when available.

The footnote under the legend explains the scale. Open **How this figure is
calculated** below the chart to see the two monthly peaks and the exact
factor used for the selected district, measure and hours. The Citywide view
already shows the actual city totals as bars, so it has no scaled line.

## Calculation and example

The [shared chart](../shared/chart.js) multiplies each monthly citywide count
by the district peak divided by the citywide peak. The peaks can occur in
different months. Both come from the full chart history, including any
partial or still-settling months. Changing the hotspot dates leaves the
factor unchanged. As before, a zero peak contributes 1 to the scale calculation.
The actual counts keep their original values, including zeros.

For Northern drug-related dispatch records across all hours, the district’s
highest count was 136 in September 2025. The citywide peak was 986 in June
2026. The scale factor is **136 ÷ 986**.

| November 2026 comparison | Actual count | Height on the chart |
|---|---:|---:|
| Northern | 107 | 107 |
| Northern a year earlier | 64 | 64 |
| Citywide | 728 | 100.4 |

The citywide point sits below the Northern bar. Hovering shows 728 citywide
records. The count is independent of the rounding used here for the height.

The other part of D6 concerned the [offense history charts](drug-enforcement-breakdown.md).
Those already stop at the latest settled month. They have no citywide overlay.

## Verification

Compared the new line with the previous calculation for all ten districts,
across all hours, Day and Night. All 8,640 monthly values matched exactly.

| Dashboard | Measures or views | Lines | Monthly values |
|---|---|---:|---:|
| Drug Activity | Drug-related dispatch records and dealer arrests | 60 | 2,880 |
| Unhoused | Aggregate, both 311 categories combined, encampment only and dispatch records | 120 | 5,760 |

All 39 Drug Activity and Unhoused browser tests passed locally on December 23.
The [browser checks](../tests/chart-citywide.js) compare tooltip counts and
scale factors with the saved monthly series. The dashboard tests also cover
the first year without a prior count, the Citywide view, changing hours and
measures, hovering over a date handle on a narrow chart, and selecting dates
by dragging. No changes to stored data, district assignments or saved links
are required.

```sh
npm run test:e2e -- --project=drug --project=unhoused
```
