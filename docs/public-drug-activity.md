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
  Column labels show the selected measure and the nearest eligible intersection
  within 245 meters of the hexagon center. “15 reports near Bush & Leavenworth”
  means 15 reports in that hexagon. The reports may come from different blocks.
  The full street names appear below the map. If no qualifying intersection is
  available, the label shows just the count.

## Reading the map

The map starts on the page's district and latest complete calendar month.
Citywide starts zoomed in on downtown. **Show all** fits all mapped areas.
The time of day, hotspot and live dispatch controls have no effect here.
Partial months show the available dates. The first matching request in the
initial snapshot was October 22, 2026. Earlier dates have no established coverage.
November is the first complete calendar month in that snapshot.

The introduction uses the request date. An [aggregate check of DataSF timestamps](https://data.sf.gov/resource/vw6y-z8j6.json?%24query=SELECT%20%3Acreated_at%20AS%20added%2C%20min%28requested_datetime%29%20AS%20first%2C%20max%28requested_datetime%29%20AS%20last%2C%20count%28*%29%20AS%20n%20WHERE%20service_details%3D%27public_drug_activity%27%20AND%20requested_datetime%20%3E%3D%20%272026-10-22%27%20AND%20requested_datetime%20%3C%20%272026-12-24%27%20GROUP%20BY%20added%20ORDER%20BY%20added%20LIMIT%203)
found 2,112 cases requested from October 22 through December 4 with the same
December 5 [row creation timestamp](https://dev.socrata.com/docs/system-fields).
That includes all 440 October requests. Neither field establishes when a
request was first publicly visible. The map's source note links to a
[count of cases with the sharing notice](https://data.sf.gov/resource/vw6y-z8j6.json?%24query=SELECT%20count%28*%29%20AS%20requests%2C%20count%28*%29%20FILTER%20%28WHERE%20lower%28status_notes%29%20LIKE%20%27%25shared%20with%20sfpd%20to%20help%20plan%20future%20enforcement%25%27%29%20AS%20with_sharing_note%20WHERE%20service_details%3D%27public_drug_activity%27%20AND%20requested_datetime%20%3E%3D%20%272026-10-22%27%20AND%20requested_datetime%20%3C%20%272026-12-24%27).
On December 24, 3,664 of 3,668 cases carried SF311's standard message about
sharing reports with SFPD for enforcement planning. This describes the stated
process. Individual referrals and police responses cannot be verified here.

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

Pinch over the map to zoom in either drag mode. Trackpad zoom works without
selecting **Pan** or clicking the map first. For ordinary scrolling, click the
map first to zoom at the pointer. Press Escape to return scrolling to the page.
Use **+** and **−** for small steps around the current center.

Drag to rotate. To move the map temporarily, drag with the right mouse button
or hold Shift while dragging. On a Mac, Control-drag also works. Release to
return to the previous mode. Select **Pan** to keep moving the map with the
primary button. With the map focused, the arrow keys also move the view.

Click or tap empty space, or press Escape with the map focused, to clear the
label and outline. Moving the pointer over columns leaves the view clear.
Select a column or use the arrows below the map to bring the label back.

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

## Checking one hexagon · December 24, 2026

The citywide source query cannot verify an individual column. Select a hexagon
or a point and open **Check this hexagon** under the daily bars. Each row
represents one San Francisco date with reports. The number of rows gives
**Days with reports**. Adding the counts gives **Reports**. The table follows
the selected area, district and dates, including when a hexagon straddles a
district line. The location label is a nearby intersection.

Each SF311 link opens the [public dataset](https://data.sf.gov/d/vw6y-z8j6)
for one day and the locations included in that row. Repeated reports at a
location share one filter. If there are more than ten distinct locations on
one date, open all numbered links for that date. The query returns the public
request ID, date, category and coordinates. The snapshot still omits IDs.

The [source links](../drug/js/public-drug-sources.js) use the coordinate
intervals that round to each stored point. The endpoints follow the build's
JavaScript rounding rule. They verify the records at the displayed locations.
They cannot independently establish district or cell membership, and later
source revisions can change a result. Two original points on opposite sides
of an edge can round to the same coordinates.

For the saved counts, open **How to read this map, sources and exclusions**
and download the daily CSV. It covers the whole selected area and period,
including places outside the camera view. Match the hexagon ID in **Check
this hexagon**. Sum reports by date across the selected districts, then
count distinct dates for **Days with reports**. One date can appear in
two district rows when the hexagon crosses a boundary.

### Grid correction

The build now assigns both district and hexagon at source precision. Only
the display coordinates are rounded. Previously the map assigned a hexagon
from the rounded coordinates. An independent search for the nearest grid
center matched all 3,667 assigned cases through December 23. Eleven changed
hexagons. Every district total and the citywide total stayed the same.
November near Gough and Hayes changed from 15 reports on six days to 16
on seven. Checks of all 4,800 nonempty combinations of area, date and
hexagon matched the source filters on this extract. Live spot checks
included the seven Gough and Hayes dates and a day with two source links.

## Map rendering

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
day offsets from `first`, alphabetically indexed districts and the assigned
hexagon ID as the fifth field. Older cached files with four fields use the
previous display-coordinate lookup until refreshed. The `end` date is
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
