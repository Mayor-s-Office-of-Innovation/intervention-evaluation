# Dashboard comparisons and the shoplifting map

December 24, 2026 · T5, T7 and D7 · Local branch `newdistricts` at `4441e20` with the earlier review edits · December 22 data snapshot

## T5 Rounding and ratings

The 12-month rating compares the total for the 12 months ending in the month
shown on the card with the total for the previous 12 months. Each period
uses the same measure, district and hours. For a positive earlier count,
divide the difference by the earlier count. A change of **at least 5%** in
either direction crosses the rating threshold. The direction of each goal
is unchanged. For example, a drop in shoplifting reports and a rise in
dealer arrests both move toward their respective goals.

Theft already included exactly 5%. Drug Activity and Unhoused used a strict
comparison and first divided each annual count by 12. Both dashboards now
compare the integer totals directly. The chart lines still show monthly
averages. The annual comparison tag uses the same threshold and color as
the rating. The shorter periods keep their direction cues.

The [shared formatter](../shared/percent-change.js) uses whole percentages
and rounds exact halves away from zero. A rated change that would round to
5% shows two decimal places when it differs from the threshold. A value so
close that two decimals would still hide the difference uses <5% or >5%.
An exact 5% stays 5%. Equal positive counts use a neutral arrow. A nonzero
change that would round to 0% keeps its direction and displays <1%.

Across 165 annual comparisons, six previously displayed a whole 5% despite
being above or below the cutoff. None was exactly 5%. All existing ratings
with a positive earlier count stayed the same.

| Measure and scope | Earlier year | Recent year | Revised display |
|---|---:|---:|---:|
| Shoplifting, Richmond | 102 | 107 | ▲ 4.90% |
| Shoplifting, Mission | 279 | 265 | ▼ 5.02% |
| Commercial burglary and robbery, Taraval | 38 | 40 | ▲ 5.26% |
| Dealer arrests, Citywide, Day | 350 | 367 | ▲ 4.86% |
| 311 encampment and unhoused reports, Southern, Day | 13,256 | 13,870 | ▲ 4.63% |
| 311 encampment and unhoused reports, Park, Night | 276 | 290 | ▲ 5.07% |

Dealer arrests compare November 2025–October 2026 with November 2024–October
2025. The other rows compare December 2025–November 2026 with December
2024–November 2025. Tenderloin commercial burglary and robbery held at 16
reports in both years. Its arrow changed from ▲ 0% to → 0%.

Two of the 474 year-over-year comparisons changed their displayed percentage.
The check covered the 210 homepage comparisons plus 264 Day and Night
comparisons on Drug Activity and Unhoused.

| Comparison | Earlier | Recent | Exact | Before | After |
|---|---:|---:|---:|---:|---:|
| Citywide dealer arrests, October 2025 and 2026 | 40 | 81 | +102.5% | ↑102% | ↑103% |
| Central 311 encampment and unhoused reports, Night, September–November 2025 and 2026 | 120 | 111 | −7.5% | ↓7% | ↓8% |

The homepage and detail pages use the same [year-over-year comparisons](../shared/report-changes.js).
Dispatch source tables and hotspot change descriptions follow the same
rounding rule. Hotspot classification still uses unrounded monthly rates.
The two business theft cards keep the one-month percentage in the row
shared with the homepage. The second comparison shows both counts, the
month and the two years. Vehicle theft retains its single percentage.

## T7 Shoplifting map

The [month strip](../theft/js/shoplifting-map.js) used to give every month
at least 4% of the maximum height. Now zero reports draw no bar. Positive
values use their share of the tallest month, with a one-pixel minimum.
A separate background shows the selected dates. Each month has a full-height
pointer target. The arrow keys select a month and Shift with an arrow
extends or shortens the range.

Checked all 710 district-months from January 2021 through November 2026.
All 35 months with no mapped reports had zero-height bars. Dragging across
May–September 2026 in Tenderloin selected five blank months and showed no
mapped reports. A test also selects an empty month and extends the range to
include a single report.

Circle sizes remain approximate. The radius in pixels is
`4 + 20 × √(intersection count / highest intersection count)`.
The maximum applies to the selected area and dates. The map explains that sizes adjust with
the view. The [rankings and mapped totals](checking-dashboard-counts.md#shoplifting-rankings-and-sources)
remain the place to check exact counts.

## D7 Zero counts and dates

The [comparison cards](../shared/period-comparisons.js) distinguish a
complete earlier period with zero records from missing history. A zero
earlier count has no percentage change. Hovering over the annual rating or
a previous-period comparison shows both counts and date ranges. The
year-over-year tags retain their small-count marks and provisional counts.

Six of the 165 annual comparisons had a zero earlier count. All six involved
dealer arrests. Taraval shows **0 in both years** for all hours, Day and
Night. Park, Richmond and Ingleside each show **1 vs 0** at night. Missing
history still displays “Not enough history.” The headline definition and
[separate offense histories](drug-enforcement-breakdown.md) are unchanged.

Drug Activity names the last month used for each monthly comparison and
the data retrieval date. The live map already shows its own end date, set
by the latest matching record in the source search area. The notes retain
the warning that a keyword match alone cannot confirm drug activity.

## Verification

No source queries, saved views, reporting periods, geographic assignments,
record counts or downloads changed. The checks used the existing snapshot.
The changes are local and have not been deployed.

All 82 browser tests for the homepage and three dashboards and all 16 Node
tests passed. Location checks and both hotspot classification checks passed.
The wording check flagged one existing Theft description that gives the
official categories in parentheses. Those labels were retained.

The first browser run exposed a separate homepage layout shift. Delaying
the dashboard arrow icon moved the tool cards by 22 pixels. Reserving one
em for the icon in [the homepage styles](../styles.css) reduced the measured
movement to zero. The homepage suite now tests delayed icon loading.

```sh
npm run test:e2e -- --project=homepage --project=drug --project=unhoused --project=theft
node --test validation/*.test.mjs
node validation/locations.mjs
node validation/parity.mjs drug
node validation/parity.mjs unhoused
npm run review:copy -- homepage drug unhoused theft
```

## Follow-up on Unhoused links

Corrected locally on December 24, 2026, after the T5 review. Selecting
Night alone used to leave the address at `/unhoused/#central`. Opening that
link included daytime reports again. The Central 311 comparison for
September–November 2026 against the same months in 2025 changed direction.

| Central 311 reports | 2026 | 2025 | Three-month change |
|---|---:|---:|---:|
| Night before sharing | 111 | 120 | ↓8% |
| Old link reopened with both periods | 1,562 | 1,432 | ↑9% |
| [Night link reopened after the fix](../unhoused/index.html?tod=night#central) | 111 | 120 | ↓8% |
| [Day link reopened after the fix](../unhoused/index.html?tod=day#central) | 1,451 | 1,312 | ↑11% |

The [Unhoused page](../unhoused/js/app.js) reads the hours before drawing
the cards, historical chart, HSOC counts and hotspots. Like [Drug Activity](drug-shared-links.md),
it uses `tod=day` for 6 a.m.–8 p.m. and `tod=night` for 8 p.m.–6 a.m.
Links without a valid `tod` show both. Older links cannot recover a choice
that was never saved. Select the hours and copy the updated address.

The hotspot map can override those hours with Morning, Afternoon, Evening
or Night. The map’s Night starts at 10 p.m. A separate `mapTod` parameter
stores the selected buckets, for example `mapTod=morning,night`. Choosing
**All** on the map clears this override. Choosing **Day vs night** clears
both filters so each marker can show the full day. The recent activity
map keeps its own controls. No counts, queries or classification rules changed.

The [Unhoused browser suite](../unhoused/tests/e2e.spec.js) passed all 20 tests.
A separate browser check opened Day and Night links for the ten districts
and Citywide. The monthly counts and three-month comparison counts on all
44 cards matched their source series after reopening. A Mission link also
reopened the same block, dates and monthly rates with Day on the page
and Morning plus Night on the map. Location and hotspot checks passed.

```sh
npm run test:e2e -- --project=unhoused
node validation/locations.mjs
node validation/parity.mjs unhoused
```
