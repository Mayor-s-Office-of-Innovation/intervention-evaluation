# Dashboard comparisons and the shoplifting map

December 24, 2026 · T5, T7 and D7 · Local branch `newdistricts` at `4441e20` with the earlier review edits · December 22 data snapshot

## December 24 follow-up

The [new comparison rule](homepage-comparisons.md#decision) applies to every period.
Both counts must reach 20 before the dashboard shows a percentage change.
Annual labels describe rising or falling counts. Below 5%, colors stay neutral.
The dated checks below describe the earlier release.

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

## Checking a map count · December 24, 2026

The source links show which records qualify before geographic checks. The
map downloads show counts after applying the location and time filters.
Live records can change after a snapshot, and a link to the first 50,000
rows may cover only part of a large query.

* **Drug Activity and Unhoused hotspots.** Select a block and download
  monthly counts from its popup or **Block map inputs**. Sum block reports
  within each period, including zero months when computing the average.
  Estimated locations are a subset of that count. The district column covers
  the block's district, even in Citywide. These rows use the same hours as
  the classification. The separate time-of-day detail uses source points.
* **Live activity.** Select a hexagon to download counts by date, San Francisco
  hour and location for the current weeks and selected hours. The file lists
  populated groups. Changing the zoom or moving the map can regroup points.
* **Shoplifting.** Select a circle or ranked intersection for a monthly
  series including zeros. The map disclosure also offers all intersections
  for the chosen dates, omitting zero rows. The total equals the mapped
  share base. Some reports lack an intersection and cannot appear here.
* **[SF311 public drug activity](public-drug-activity.md#checking-one-hexagon--december-24-2026).**
  The map disclosure offers daily counts by hexagon and district. The
  selected hexagon has live case links for each day with reports.

Browser checks compare actual CSV downloads with the displayed figures,
including unequal windows, two selected hours and grid edges. The downloads
do not alter the comparison periods, district totals or hotspot thresholds.

## Same-tab district links · December 24, 2026

Changing only the district at the end of a Drug Activity or Unhoused link
used to leave the previous district on screen. For example, opening
[Northern](../drug/index.html#northern) and then
[Mission](../drug/index.html#mission) in the same tab could show Northern’s
cards, map and homepage link under a Mission address.

Both pages now [reload when the district changes](../shared/districts.js).
This rebuilds the charts and maps with the same settings as opening the
destination link in a fresh tab. The browser may send only a history event
when Back restores both the district and a pinned block, so the pages listen
for history navigation as well as fragment changes. The reload uses the
current history entry. Footnotes and changes in capitalization leave the
dashboard in place. Clearing the district returns to Northern.

The [hotspot map](../shared/transition-map.js) restores a pinned view only
when the block is available in the new selection. An old Northern pin cannot
pull Mission’s map back to Northern. Back can still restore that pin in
Northern. The separate [311 map](public-drug-activity.md) follows the page
district unless the link explicitly sets `area311`. Settings absent from
the destination URL start at their usual defaults.

The [browser regression check](../tests/district-links.js) changes only the
district in an open tab, then checks the monthly count, hotspot comparisons,
Back and Forward, the homepage link, footnotes and Citywide routing.
District boundaries, saved counts and source queries are unchanged.

A separate 390 px browser check followed Night links across all ten
districts and Citywide on both pages. All 22 monthly headline counts
matched the selected district's Night series. An explicit Central selection
on the SF311 map stayed on Central while the page changed to Mission or
Citywide. The Unhoused hotspot hour filters also survived the switches.
