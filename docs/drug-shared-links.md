# Sharing a Drug Activity comparison

December 23, 2026 · Review D4 · Baseline `2a9c27a` · December 22 data snapshot

## What changed

The [Drug Activity dashboard](../drug/js/app.js) used to keep the district,
hotspot dates and pinned block in the address bar. Reopening the link selected
all hours and the dispatch chart. That could change the counts or remove a
pin even with identical source data.

Shared links now restore the chosen chart and Day or Night before drawing
the headline figures, citywide comparison, chart, hotspots and offense counts.
Choosing the dealer arrests chart leaves the hotspot map on dispatch records.
Switching the map to “Day vs night” includes both time periods again.

The [live map](../shared/recent-activity.js) still has separate controls. The same
link carries its rolling week range and individual hours, including nonconsecutive
hours. The dashboard reads both sets of filters before the live panel loads.
Changing a control at the top of the page keeps the live selection intact.

## Link settings

| Setting | In the address bar | Default when omitted |
|---|---|---|
| Historical hours | `tod=day` or `tod=night` | Both |
| Historical chart | `chart=dealer_arrests` | Drug-related dispatch records |
| Live window | `recentWeeks=1`, `2`, `4` or `8` | Last four weeks |
| Live hours | `recentHours=9,13` selects 9–10 a.m. and 1–2 p.m. in San Francisco | All hours |
| SF311 area | `area311=Citywide` or a district name such as `Northern` | Page district or Citywide |
| SF311 dates | `month311=2026-11` or `all` | Latest complete month if available |
| SF311 measure | `measure311=reports`, `days` or `dots` | Reports |

The [SF311 map](public-drug-activity.md) saves these three settings together when any
one changes. The address keeps the page district in the hash. The camera angle,
zoom and selected hexagon on this map stay local to the current view.

[Changing the district in an open tab](dashboard-comparisons-and-map.md#same-tab-district-links--december-24-2026)
reloads the dashboard with the destination link’s filters. A pinned block
reopens only if it appears in the selected district and period.

For example, [this Tenderloin comparison](../drug/index.html?w=2026-09_2026-11&compare=previous&tod=night&chart=dealer_arrests&recentWeeks=1&recentHours=9%2C13#tenderloin)
uses Night for the historical views and two daytime hours for the live map.
The live hours are numbers from 0 (midnight) through 23 (11 p.m.).
The default settings need no extra parameters. Older links keep their defaults.

The [live window](recent-activity-counts.md#how-to-check-the-numbers) ends at the
latest matching record in the district’s bounding rectangle. As DataSF updates,
the dates and counts can change. The live map is available for individual districts
only. The [Unhoused dashboard](dashboard-comparisons-and-map.md#follow-up-on-unhoused-links)
also restores historical hours and has separate time filters for the hotspot map.

## Reproduction and verification

For Northern, select Day only and compare September–November 2026 with
June–August 2026. Choose Dealer arrests and open each pin separately.

| Check | Original selection | Previously on reload | Now on reload |
|---|---|---|---|
| November dispatch records | 95 | 107 | 95 |
| 12-month dispatch trend | Up 20% | Down 2% | Up 20% |
| Octavia & Page | 7 to 3, down 57% | 9 to 3, down 67% | 7 to 3, down 57% |
| Octavia & Rose | 7 to 3, cooled | No pin | 7 to 3, cooled |

The [browser tests](../drug/tests/e2e.spec.js) compare restored markers and
monthly rates against the selected hours across the district. They also open
a fresh link using a fixed DataSF response. In the one-week Tenderloin example,
9 a.m. and 1 p.m. account for two of four dispatch records in one hexagon.
Clearing those hours keeps the historical filters. No source queries, district
boundaries, counting rules or hotspot thresholds changed.

Both Northern pins also reopened on 390 px and 1280 px screens with an eight-week
live window and four selected hours, including midnight and 11 p.m. The live
map checks used the [saved dispatch records](../drug/tests/fixtures/recent-activity.json)
so incoming records could not affect the comparison.
