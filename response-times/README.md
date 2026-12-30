# Response times

Run `npm run dev` at the repository root. This unlisted page is served at the `response-times/` path.

## Scope

The default pin averages the four Alice Griffith housing parcel centroids. Its 250 m radius is a starting point. It can include nearby streets and cross district lines. The lookup uses the repository’s SF addresses and cross streets in the browser. Copy link includes the pin coordinates, label, date range and filters.

Every comparison uses the same mapped records, final priority, category, type, hours and dates. A call can contribute to several comparison areas. A neighborhood or district covers the whole polygon containing the pin. The [41 analysis neighborhoods](https://data.sf.gov/d/j2bu-swwd) and [October 2026 police districts](https://data.sf.gov/d/d4vc-q76h) apply to all dates. Citywide includes calls mapped to one of the ten districts. Police points are masked to intersections. Small circles are approximate. Never interpret missing records as zero incidents.

- [Police](https://data.sf.gov/d/2zdj-bwza) uses closed Police agency dispatches with `onview_flag='N'` and no duplicate CAD reference. The public data covers emergency and non-emergency requests. One dispatched incident can combine several phone calls. [DataSF explains](https://sfdigitalservices.gitbook.io/dataset-explainers/law-enforcement-dispatched-calls-for-service) sensitive calls, changing classifications and timing fields.
- [Fire/EMS](https://data.sf.gov/d/nuek-vuh3) groups units by call number and public location and takes the first valid arrival. A distinct-call count check rejects months that would count the same incident twice. Medical uses the published groups for Medical Incident. Other fire / EMS includes all remaining types. The medical groups cannot identify overdoses.
- Police and other fire categories are browsing aids in `js/categories.js`. Exact final labels remain available and unknown labels go under Other. Browse call types shows mapped counts by priority and counts missing coordinates before geographic filtering, across the selected dates and all hours. Labels with no mapped calls cannot be used to draw geographic conclusions.

Timing runs from receipt to first recorded arrival. Time spent waiting for someone to answer the phone is unavailable. Keep missing or non-positive intervals out of timing statistics and in total counts. Stage comparisons require receipt, entry, dispatch and arrival in order. Values use local wall time as published. Clock transitions may affect intervals. The display rounds to seconds. CSV keeps unrounded medians.

The missing-location section lists every label with more than 20% of its dispatches missing coordinates. The calculation pools all dispatches for the selected service and months before dividing. Points outside the districts and nonstandard priorities count toward the denominator. A point outside the map is still a known location. The threshold uses unrounded counts.

## Refresh and verify

From the repository root, run with Node 24 and curl available.

```sh
node response-times/build.mjs
node --test validation/response-times.test.mjs
npx playwright test --project=response-times
```

The builder fetches twelve complete SF calendar months, verifies each against a separate distinct-ID count, and writes gzip JSON per service and month. Use `--resume` to complete an interrupted run with the same inputs. Rebuild fully when boundaries or query logic change. Inspect the file changes for old months outside the new index before publishing. Snapshot updates are manual. The page opens on the latest saved period. Other months and **Refresh from DataSF** query the public API without changing the saved files.

The query builder in `js/data.js` is used for both snapshot builds and live refreshes. The comparison is computed locally so changing radius or pin does not download the same data again. Aggregate exclusions are separate from mapped calls. Extracts omit call identifiers, exact event dates and times, and free-text notes. A failed query or count mismatch hides incomplete results.

To audit missing police coordinates independently, use the following SoQL against the closed calls dataset. Change both references to `call_type_original_desc` to check intake labels instead.

```sql
SELECT call_type_final_desc, sensitive_call, count(*) AS calls,
       count(intersection_point) AS with_point
WHERE agency = 'Police' AND onview_flag = 'N' AND dup_cad_number IS NULL
  AND received_datetime >= '2025-12-01' AND received_datetime < '2026-12-01'
GROUP BY call_type_final_desc, sensitive_call
```

Combine all sensitivity flags for each label before comparing counts. A label with zero points in a period may have a different result in another period.
