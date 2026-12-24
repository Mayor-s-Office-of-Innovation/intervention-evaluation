# Counts by hour on the recent activity maps

December 23, 2026 · Drug Activity D3 and Unhoused finding 4 · Baseline `8cdd20f`

## Correction

Selecting an hour used to change the hexagons while the caption kept the
district total for all hours. For example, the Northern drug map showed
“78 reports · filtered to 8a” even though only nine records matched that hour.
It now reads **“9 of 78 dispatch records between 8 and 9 a.m.”**

The [shared map](../shared/recent-activity.js) uses the same records for the
first count, hexagons, location popups and counts at a searched intersection.
The second count includes all hours for the same source, district and period.
Each bar still shows its hour’s count across the whole period. Selecting more
hours combines their records. An hour with zero records leaves the map empty
and the full-period total visible. **Show all hours** restores the full map.

This applies to the live district panels on [Drug Activity](../drug/index.html)
and [Unhoused](../unhoused/index.html). The historical charts, saved data,
hotspot classifications and homepage comparisons are unchanged.

## How to check the numbers

1. Use **View source rows before district and hour filters** below the bars.
   The source query selects the report category and a rectangle around the
   district. Its latest matching timestamp sets the end of the period, even
   when that record falls outside the district. The eight-week download and
   the selected 1, 2, 4 or 8 week query now use the same inclusive end time.
   Previously the query had only a lower bound, so reopening it could add newer
   records. DataSF can still revise records within the interval.
2. Apply the [October 2026 district boundaries](../shared/geography.js) to
   source coordinates. Count each row assigned to the selected district once.
   The live map uses no estimated locations. Several rows can share a location
   or describe the same event.
3. Use the San Francisco hour of `received_datetime` for dispatch records
   and `requested_datetime` for 311 reports. For the 8 a.m. bar, include
   timestamps from 8 a.m. up to 9 a.m., excluding 9 a.m. Repeat for each
   selected hour and add the results. All 24 bars sum to the district total.

## Northern verification

Each link uses the same four-week window as its map during the December 23
check. All three periods ended on December 22 at different times. The earlier
review recorded the same district totals and single-hour counts for drug
dispatch and 311. The correction changes how those totals are labeled.

| Source rows | End time in SF | Rectangle | District | Selected hour | First count | With next hour added |
|---|---|---:|---:|---|---:|---:|
| [Drug-related dispatch](https://data.sf.gov/resource/2zdj-bwza.json?%24select=intersection_name%2C+received_datetime%2C+intersection_point&%24where=%28call_type_final_desc+%3D+%27SUSPICIOUS+PERSON%27+AND+onview_flag+IN+%28%27N%27%2C%27HSOC%27%29+AND+%28upper%28call_type_original_notes%29+LIKE+%27%25DRUG%25%27+OR+upper%28call_type_final_notes%29+LIKE+%27%25DRUG%25%27+OR+upper%28call_type_original_notes%29+LIKE+%27%25DEALER%25%27+OR+upper%28call_type_final_notes%29+LIKE+%27%25DEALER%25%27+OR+upper%28call_type_original_notes%29+LIKE+%27%25SALES%25%27+OR+upper%28call_type_final_notes%29+LIKE+%27%25SALES%25%27+OR+upper%28call_type_original_notes%29+LIKE+%27%25METH%25%27+OR+upper%28call_type_final_notes%29+LIKE+%27%25METH%25%27%29%29+AND+within_box%28intersection_point%2C+37.808833%2C+-122.44985741%2C+37.76973927%2C+-122.416488463%29+AND+received_datetime+%3E%3D+%272026-11-24T22%3A50%3A32.000%27+AND+received_datetime+%3C%3D+%272026-12-22T22%3A50%3A32.000%27&%24order=received_datetime+DESC&%24limit=10000) | 22:50:32 | 132 | 78 | 8–9 a.m. | 9 | 14 |
| [311 encampment and unhoused](https://data.sf.gov/resource/vw6y-z8j6.json?%24select=address%2C+requested_datetime%2C+lat%2C+long&%24where=%28%28service_name+IN+%28%27Encampment%27%2C%27Encampments%27%29+OR+%28service_name%3D%27General+Request%27+AND+lower%28service_subtype%29+LIKE+%27%25homeless%25%27%29%29%29+AND+lat+%3E%3D+37.76973927+AND+lat+%3C%3D+37.808833+AND+long+%3E%3D+-122.44985741+AND+long+%3C%3D+-122.416488463+AND+requested_datetime+%3E%3D+%272026-11-24T23%3A19%3A09.000%27+AND+requested_datetime+%3C%3D+%272026-12-22T23%3A19%3A09.000%27&%24order=requested_datetime+DESC&%24limit=10000) | 23:19:09 | 1,597 | 1,129 | Midnight–1 a.m. | 9 | 12 |
| [Unhoused dispatch](https://data.sf.gov/resource/2zdj-bwza.json?%24select=intersection_name%2C+received_datetime%2C+intersection_point&%24where=%28call_type_final_desc+IN+%28%27SIT%2FLIE+ENFORCEMENT%27%2C%27HOMELESS+COMPLAINT%27%29+AND+onview_flag+IN+%28%27N%27%2C%27HSOC%27%29+AND+dup_cad_number+IS+NULL%29+AND+within_box%28intersection_point%2C+37.808833%2C+-122.44985741%2C+37.76973927%2C+-122.416488463%29+AND+received_datetime+%3E%3D+%272026-11-24T14%3A39%3A16.000%27+AND+received_datetime+%3C%3D+%272026-12-22T14%3A39%3A16.000%27&%24order=received_datetime+DESC&%24limit=10000) | 14:39:16 | 190 | 141 | 8–9 a.m. | 28 | 38 |

All 72 hourly bar counts matched a separate tally of the linked source rows
after district assignment. The [Drug Activity tests](../drug/tests/e2e.spec.js)
and [Unhoused tests](../unhoused/tests/e2e.spec.js) use fixed samples to check
the counts, source timestamps and hour filters when the period or source changes.
