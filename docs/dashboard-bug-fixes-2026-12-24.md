# Dashboard corrections, December 24, 2026

The [release handoff](dashboard-handoff-2026-12-24.md) distinguishes the deployed changes from the local follow-up and decisions still on hold. This log tracks corrections since `8b94211`. The finding numbers refer to the December 24 dashboard reviews. The examples below use the December 22 dashboard snapshot or the live source check dated December 24, as indicated.

## Report loading after deployment

**Local follow-up after the Pages release at `5a72dc5`.** The 24th Street BART lighting evaluation showed “Comparison unavailable. A report lacks a date or identifier.” The saved record loaded. In clean browser sessions, production and local copies issued the same ten DataSF queries and displayed nine charts.

Serving the prior [query definitions](../hypothesis/js/datapoints.js) from `2db475c` alongside the new loader reproduced the exact error. The old drug query omitted `cad_number`, the identifier required to deduplicate dispatch records. This demonstrates a plausible cache mismatch. The original browser cache was unavailable for inspection.

The [report page](../hypothesis/index.html) and [module imports](../hypothesis/js/app.js) now request matching versions. The same replay bypassed the stale file and displayed all nine charts and 36 statistics. Keep these version tags together when changing the expected fields or chart inputs. The [browser test](../hypothesis/tests/e2e.spec.js) checks the tags and dispatch ID. Run `npx playwright test --project=hypothesis` separately from the Pages checks.

If the error returns, reload without cache. If it persists, check the failing query's selected fields and returned dates and identifiers. Keep rejecting incomplete results. No filters, baselines, saved records or Worker code changed in this follow-up.

**Local verification.** Six intervention unit tests and 14 of 15 browser tests passed on the first run. The 1 km radius test timed out while waiting for live data. It passed in about 66 seconds with `npx playwright test --project=hypothesis -g 'radius slider enlarges' --timeout=180000`. The timeout did not produce the missing-identifier error.

## Hotspots

1. **Hours in the report breakdown (R12).** A map hour selection takes precedence over the page filter. Clearing the map selection restores the page hours. The popup can narrow that selection further. Day runs from 6 am to 8 pm and Night from 8 pm to 6 am. The map's Late night option starts at 10 pm. Evening covers 6 pm to 10 pm and the popup shows only the applicable hours when the page filter cuts through that interval. Source-located reports can still differ from a total that includes estimated locations.
2. **Cross streets and search (R15).** The [311 label parser](../unhoused/build/location_label.py) retains both streets. Search checks the grid ID on a source record even when the block's most common label is a different address. The city intersection index also checks the matching district and grid. A nearby block alone does not qualify. The regenerated 311 files changed 26,753 marker labels and 623 cell labels. Comparing all 203,733 markers and 3,565 cells with the baseline found no changes to counts, coordinates, IDs or classifications. Combining identical intersection labels can change which name is most common in a cell.

**Check.** Select Northern, 311, January 2025 through November 2026 and Day, then set the map to Late night. At 1099 Eddy Street the selected period and report breakdown both show 3. Adding Morning gives 15. Returning to Day gives 17. Searching for 16th & Mission in Mission opens the tracked block at `MISSION/37.765/-122.42`.

## Interventions

3. **Complete history (R7).** The [live query](../hypothesis/js/soda.js) retrieves each source in pages of 5,000 rows, ordered by date and source row ID. A full page requires another request. Records are deduplicated by the source's identifier across all pages. The drug query now requests the CAD number for this purpose. Each nonempty page has its own link. A failed page, invalid response, missing identifier or repeated full page with no new IDs stops the evaluation and hides any earlier result. Paging cannot guarantee that the upstream feed is complete or unchanged between requests.
4. **Calendar dates (R9, R10).** A date such as May 11 stays May 11. Timestamps and defaults use San Francisco time. A new form defaults to the current local date. Evaluations end no later than the previous local day, including when opening an older link that runs past that cutoff. The intervention day belongs to the period after the change. The chart splits a week or month at the intervention date and fades partial bars. Rates require a complete day on each side. A full calendar day may still receive later filings.
5. **District for a new pin (R8).** The [form](../hypothesis/js/app.js) and [Worker](../interventions-api/src/index.js) use the same [2026 boundaries](../shared/data/police_districts.geojson) as the dashboards. All ten districts are available. Citywide starts without a district. Placing a pin selects its district. New submissions with coordinates outside the map or a mismatched district are rejected. The selected radius still crosses district lines. Existing stored districts and IDs are preserved. No saved records were migrated. Live results can change as additional history becomes available or the date cutoff changes.

**Check.** On December 24, a read-only check of the combined homelessness measure within 500 m of 37.78227, −122.42575 returned 6,292 eligible 311 rows (5,000 and 1,292) plus 1,889 dispatch records through December 23. The prior limit could omit 1,292 rows in this example even when the other source reached January 2023. This does not identify how many saved evaluations were affected.

**Local pin checks.** The browser and the packaged Worker agreed on one example in each of the ten districts. A browser set to New York time at 1 am on December 25 still defaulted to December 24 in San Francisco and stopped the evaluation on December 23. The Cloudflare emulator created and closed one temporary record per district in memory. The Worker kept the existing CEN, NOR, MIS and TEN prefixes and used SOU, BAY, PAR, RIC, ING and TAR for the other six.

**Released December 24.** The [Worker](../interventions-api/README.md#deploy) shipped with the shared boundary file before the updated form went live. The former Worker rejected the six additional district names. Save tests used in-memory storage and the packaging check used Wrangler dry-run. No production test record was created.

## Monthly charts

6. **Comparable months (X1, R16).** Drug and Unhoused keep faded bars for partial or still-settling counts. The trend, previous-year and scaled citywide lines end at the last comparable month. Theft monthly lines end at the last full calendar month. The average ends at the month used for the rating. The [dashed blue line](theft-reporting-delays.md) still distinguishes provisional enforcement counts. Height-only changes no longer redraw a hovered chart.
7. **Theft gridlines and zero references (R20).** The vertical scale has an even whole-number maximum so the middle line is also a whole number. A zero reference displays both counts, such as “1 vs 0” or “0 vs 0”. A positive monthly average under one is labeled “<1”. Percentage calculations and rating thresholds remain unchanged.

## Muni stops and intersections · R1–R4, R23

The Stops snapshot covers December 2025 through November 2026 for its trailing year. Two corrections affect dispatch totals. The first counts each matched intersection once across all sheltered stops. The second narrows how a stop can acquire an intersection.

| Measure | Previous stop sum | Previous matches counted once | Revised matches counted once |
|---|---:|---:|---:|
| Unhoused dispatch | 4,996 | 2,803 | 2,494 |
| Drug-related dispatch | 3,649 | 2,169 | 2,035 |

These are records at intersections represented by sheltered stops. They do not measure all dispatches in San Francisco or establish that a shelter caused an event. The [join](../stops/build/03_join.py) now requires both street names to match as whole components out to 160 m. Without a two-street match, the nearest recorded intersection can supply nearby context only within 60 m. That distance is a design choice to limit attribution across blocks. A nearby match can still describe a different corner. It is labeled on the card.

Of 3,260 stops, 1,070 have no match, including 182 of the 991 sheltered stops. The other 809 sheltered stops represent 540 distinct intersections. Stops 3299 and 4520 no longer inherit dispatches from 127 m and 159 m away. Stop 3114 still matches 03rd and Brannan at 133 m. Missing matches have no dispatch total, chart or intersection query. A matched intersection with no reports for a measure still shows zero.

Dispatch comparisons use up to three other distinct intersections represented by unsheltered stops within 400 m. They exclude unmatched stops and corners with any matched shelter. The 311 comparison still uses nearby unsheltered stops. The cards and rankings both count active months through the last complete month. The [weekly summary](../validation/refresh_delta.py) also groups dispatch by intersection.

The 311 radius query includes nearby cases that can belong to other stops. The card now separates that check from its assigned count. A monthly file on the card includes the assigned series under the stop ID. The citywide section links to live monthly inputs and the methods link to the saved assignments and concentration data.

**Rebuild check.** The original Stops pull cache was unavailable. The replay used the saved public stop, route and 311 data and the cached Drug and Unhoused dispatch extracts through December 20. Replaying the old rules matched the dispatch series at all stops. Five unhoused and three drug surrounding-ring series differed in the replay. The new build recalculates rings from those extracts, excluding the new matched corner. A comparison against the committed files confirmed that all 6,520 stop-level 311 series and their rings stayed identical. No private concern list was used.

## Theft reporting · T8–T10, R26

The Shoplifting card identifies the intersection with the most open reports over the selected district’s latest 12 months. Expand it for both the annual and three-month comparisons. Each period chooses its own leading intersection and compares that same place with its earlier count. Ties use the first intersection alphabetically. Denominators include all qualifying reports in the area, including those without a named intersection.

For Northern through November 2026, Bush and Fillmore accounts for 99 of 206 reports over a year against 9 of 250 a year earlier. Over three months, the same intersection accounts for 27 of 53 against 6 of 31. These figures cannot identify a store or establish what caused the increase.

The card shows the exclusions for both comparison months. Citywide, 14 of 176 eligible reports in November 2026 and 2 of 163 in November 2025 were excluded. Those reports lack a usable location on the map. District counts and placement rules are unchanged. Filing can precede publication by months. The [revision history](theft-report-revisions.md) explains why even a month with a high estimated filing rate can still change substantially.

The nightly [source check](../validation/trace.py) emits a revision warning when a previously positive monthly count in the police incident dataset gains one report. It leaves other tolerances in place. The live December 24 check flagged six one-report additions across shoplifting, shoplifting citations or arrests, fraud and dog bites. A difference alone cannot date publication or distinguish additions from reclassification. Fresh builds still require exact totals. The deploy and weekly refresh jobs run the percentage tests and verify the new files. The existing build validator already calls the location checks for each dashboard.

## Checking counts · X3, R19

- **Districts.** On the homepage or a detail dashboard, expand a measure and download daily counts for all ten 2026 districts. The CSV uses the selected hours when applicable. Sum the district column for the dates on the card. The citywide column sums the ten districts. The two exclusion columns apply citywide.
- **Dispatch.** The tables link to the earlier and current DataSF counts grouped by source. Those queries precede location checks. The included HSOC columns in the CSV explain the split by district. Subtract them from the matching total for the dispatch center. All HSOC dispatch types have a separate download.
- **Theft.** The outcome notes link to monthly citations and arrests. The excluded category query stops at the snapshot cutoff. [Vehicle counts](../theft/data/vehicle-counts.csv) give three separate breakdowns of the same reports. Filter by district and one breakdown before summing. The [filing delay samples](../theft/data/filing-delays.csv) give each delay in days and its frequency for Northern. The samples contain 327 open reports and 80 with citations or arrests. The corresponding 90th percentiles are 5 and 252 days.
- **Interventions.** The live Before and After links use the pin, radius and filters of the completed query. Each link counts distinct identifiers for one source in the selected dates. The intervention day starts the After period. A missing period has no link. A 311 request and a dispatch can still describe the same situation. Source definitions, baseline detection and saved evaluations are unchanged.

## Labels and comparisons · R21, R22, X2, U14, L5, L6

Saved measure names come from the intervention registry. An unknown key falls back to readable words. The Drug map note now states that its live and historical counts use source coordinates. Only the 311 unhoused series can use address or intersection recovery.

The [comparison rules](homepage-comparisons.md) show count pairs if either side falls below 20. Changes smaller than 5% keep a neutral color. Annual wording describes whether counts rose, fell or changed little. These thresholds help readers interpret the display. They do not measure statistical significance. Fraud, dog bites and street robbery always show provisional counts. Monthly comparisons use calendar totals, so month length can affect the change. The Unhoused note explains what reports can measure and preserves the June 2025 category change.

## Accessibility · parts of L7 and R25

- **Drug Activity and Unhoused.** The [monthly chart](../shared/chart.js) exposed “report reports over time” to screen readers. Its accessible name now gives the selected measure, area, hours and full date range. The description lists the highlighted map dates and identifies any partial or still-settling months. Selecting another measure keeps the button focused and exposes its pressed state. Dispatch legends and tooltips use “dispatch records.”
- **Muni tables.** [Column headers](../stops/js/app.js) now contain buttons. Enter, Space and click all sort the table. Only the sorted column has `aria-sort`. Its arrow and the spoken status update together. Focus remains on the button and the table scrolls horizontally to reveal it on narrow screens. Switching signals announces a brief summary of each ranking.
- **OKR map.** The [five draft goals](../okr-map/js/app.js) now take keyboard focus. Tab and Shift+Tab trace the same connections as hovering. The draft goals and the dashboard links describe each other using the connections drawn on the map. The introduction now accounts for the draft goal linked to two dashboards. Labels wrap within their cards on phones.

**Verification.** All 92 browser tests across the homepage, Drug, Unhoused and Muni suites passed. The [Drug](../drug/tests/e2e.spec.js) and [Unhoused](../unhoused/tests/e2e.spec.js) browser tests check accessible names, filter changes and focus. The [Muni](../stops/tests/e2e.spec.js) and [OKR](../homepage/tests/okr-map.spec.js) checks cover keyboard navigation at 320 pixels. A layout check at 320, 390, 768 and 1,280 pixels found no horizontal page overflow after the fixes. Chromium exposed the expected accessible properties. VoiceOver speech was not tested.

## Final dashboard pass after `800bd8b` · L8, R24, R25

- **Unhoused sharing.** The [chart selection](../unhoused/js/app.js) travels in `chart` independently of the map signal (`sig`). The 311 chart uses `encampment` for both categories and `encampment_only` for the dedicated category. Dispatch uses `cfs_presence`. Older links and unknown chart values open Aggregate. The switch affects only the chart and its supporting counts.
- **Location footnotes.** Drug, Unhoused and Theft each explain the 2026 district assignment once. A link from each [calculation](../shared/locations.js) keeps the selected district and filters. Each distinct date range keeps its totals and source links. The summary lists exclusions for the first period. Later periods list any nonzero exclusions beside their totals.
- **Muni boardings.** The [source list](../stops/build/concern_list.public.tsv) says “No data avail.” for Mission St at 5th St (public stop 15535, dashboard ID 5535). The [stop card](../stops/js/app.js) shows “not available” and the full table sorts missing values last. Reported zeros and counts with annotations remain visible. The source file is unchanged.
- **OKR navigation.** The [mapping page](../okr-map/index.html) now has an “All dashboards” link at the start of the header. Goal titles are unchanged.

**Verification.** Of the 114 browser checks in the deployment workflow, 113 passed on the first run. The Drug tooltip check missed a hover. After the test waited for the map above the charts to load, it passed three consecutive checks and the release rerun. All 25 unit tests, build checks and hotspot comparisons passed. A separate check compared 338 combinations of periods, measures and hour filters against the location counts and confirmed that each retained its source links.

## Decisions left in place

The reporting channels, combined 311 definition, intervention definitions and intervention baseline selection are unchanged. The 311 category note uses simpler wording with the same dates and categories. For R14, the [U2 calendar note](dashboard-review-findings.md#global-severity-ranked-table) now identifies June 2027 as the first end month for two full years after the 311 split.

## Regression checks

Before the accessibility changes, the dashboards passed all 122 browser checks, 22 JavaScript unit tests and 3 Python tests. The build checks, both hotspot classifiers, location reconciliation and independent assignment replay passed. The browser tests simulate saves. A separate layout check found no horizontal overflow on the homepage, Drug, Theft, Unhoused or Stops at six widths from 320 to 1,280 pixels. Seven live verification queries returned results. The live Theft trace issued the six revision warnings described above.

Run `python3 -m unittest discover -s validation -p "test_*.py"` to check the Theft files and nightly revision policy. Run `npm test` for the browser and build checks. The intervention browser tests include read-only DataSF requests. Run `node --test validation/*.test.mjs` for the calendar, pagination, district, geography and comparison checks. Use `node validation/locations.mjs`, `node validation/replay.mjs` and `node validation/parity.mjs unhoused` to reconcile locations and the Unhoused hotspot classifications.
