# SF311 reports of public drug activity

December 24, 2026 · [Drug Activity](../drug/index.html#citywide)

This map appears immediately above **Behind the arrest count**. It shows where
people reported public drug activity. One person can submit multiple
requests, and several people can report the same activity. These records alone
cannot establish that drug activity occurred, that an officer responded or that
an arrest followed. The dashboard keeps SF311 counts separate from dispatch,
hotspot and arrest measures. Do not add them together.

## Which requests count

- The [SF311 Cases dataset](https://data.sf.gov/d/vw6y-z8j6) stores
  `public_drug_activity` in **`service_details`**. The request type in
  `service_subtype` can be the broader `sfpd`. Filtering on that alone would
  include unrelated requests.
- Count one distinct `service_request_id` by the San Francisco calendar date
  of `requested_datetime`, regardless of how or when the case was closed.
  The [build](../drug/build/06_public_drug_activity.mjs) checks the source's
  distinct count against the paged download. Missing or repeated IDs,
  unresolved district overlaps and mismatches stop the refresh.
- Use [shared source coordinate checks](../shared/build/recovery.mjs) and the
  [2026 district boundaries](district-boundaries/README.md) before rounding.
  The district field on the request does not override the coordinates.
  The map uses source points only. There is no address recovery for this layer.
  Cases with missing or conflicting coordinates and those outside the districts
  have separate citywide exclusion counts for the selected dates.
- A case contributes to one district. Citywide includes all ten. A hexagon can
  straddle a district line, so filtering happens by case before counting hexagons.
  The label names a nearby intersection based on the center of the hexagon.
  It is not the address of every request.

## Reading the map

The map starts on the page's district and latest complete calendar month.
Citywide starts zoomed in on downtown. **Show all** fits all mapped areas.
The time of day, hotspot and live dispatch controls have no effect here.
Partial months show the available dates. The first matching request in the
initial snapshot was October 22, 2026. Earlier dates have no established coverage.

The [fixed grid](../drug/js/public-drug-grid.js) is about 200 meters across
opposite sides. **Reports** counts requests. **Days with reports** counts
distinct local dates per hexagon. Three cases in the same hexagon on one date
contribute three reports and one day. **Points** shows each mapped request,
including points that overlap. Selecting a point shows its area's daily totals.

At the same tilt and viewport size, column height is proportional to the count.
The tallest citywide column for the chosen period and measure sets the scale
for every district. Scale can change between periods. Color groups counts
into ranges, so two columns in the same range can have different heights.
The arrows below the map step through areas in descending order of the
selected measure. The small bars always show reports by day.

## Map interaction

Use **+** and **−** for small steps around the current center. Click the map
and scroll to zoom at the pointer, or pinch on a touchscreen. Press Escape
to return scrolling to the page. Select **Pan** or hold Shift while dragging
to move. With the map focused, the arrow keys also move the view.

Search for a park, **Downtown** or cross streets such as **16th & Mission**.
The map uses the local [intersection index](../shared/data/sf-intersections.json)
and the named parks in the [SF park layer](https://data.sf.gov/d/gtr9-ntp6).
The seven Golden Gate Park sections form one search result. The pin marks
the center of the view and carries no report count. A destination outside
the selected district switches just this map to Citywide and shows a notice.
The dates and measure stay the same. **Show all** clears the search pin.

The count in map view includes surrounding streets. Hexagon views count
reports in cells whose centers fall inside the viewport. Points uses each
report's location. Neither measure counts reports within a park boundary.
The [shared link](drug-shared-links.md) saves the filters. Search and camera
position stay local.

The map uses Canvas. During rotation, panning and tilt changes, it reuses a
picture of the streets, parks and district boundaries. It redraws the columns
from their counts and positions on each frame. When movement stops, the map
draws the full street detail, labels and shadows. Zooming, panning and rotating
keep the selected area's daily chart in place. A new search clears that selection.

To check the interaction, select a column, drag to turn, then select **Pan**
and drag across the map. The highlighted column should stay at the same street
location and keep the same counts. Check the edges while dragging and again
on release. The map should fill the newly visible area without a jump.

## Refresh and audit

The weekly workflow runs `node 06_public_drug_activity.mjs` from `drug/build`.
It omits the current San Francisco day. The [map data](../drug/data/public-drug-activity.json)
contains coordinate offsets from 122.4° W, 37.78° N in hundred-thousandths of a degree,
day offsets from `first`, and alphabetically indexed districts. The `end` date is
exclusive. No case identifiers, free text, media or times of day are published in this file.
The reference layer rebuild uses `--basemap` and simplifies streets, parks and
district outlines for drawing only.

To check the counts, open the map's source note and follow **SF311 citywide
counts before exclusions**. Sum the daily counts and subtract both listed
exclusions. Compare the result to the full Citywide total. The in-view count
changes with the camera. A later DataSF revision can change the query result.

| Initial build through December 23, 2026 | Cases | Without reliable coordinates | Outside map | Mapped |
|---|---:|---:|---:|---:|
| November 2026 | 1,286 | 0 | 1 | 1,285 |
| All available dates | 3,668 | 0 | 1 | 3,667 |

For a visual check, select November 2026 and Citywide. The three hexagons
in the 40+ range initially had 104, 58 and 55 reports. Rotate the map and
check that their height order and the selected area's daily counts stay intact.
The [browser tests](../drug/tests/e2e.spec.js) also cover the separate filters,
shared links, an empty period and a failed map load.
