# October 2026 police districts · migration review

**Local build, December 22, 2026** · Stakeholder review before publication · [Current district assignment and missing-coordinate rules](../../README.md#how-reports-are-assigned-to-police-districts)

All years use the [October 2026 district map](https://data.sf.gov/d/d4vc-q76h). Historical figures answer what happened *within today's geography*. They cannot establish which station was responsible at the time. Saved interventions, radius analysis and Muni stop metrics are unchanged.

## Changes to review first

* **Northern shoplifting reversed direction.** Using the source district, 302 reports in 2024 became 324 in 2025. The previous polygons give 303 and 324. The new polygons give **290 and 215**. The filter still counts Open or Active rows.
* **Central's 2025 community drug calls changed from 1,008 to 302.** Across all districts 1,449 of 8,352 calls moved. All 8,352 stayed in the citywide count. The same year's 619 distinct dealer-arrest incidents yielded 609 included and ten unresolved. One included incident was labeled Out of SF.
* **Northern's combined 311 trend reversed too.** On the old map, 8,116 reports in 2023 fell to 7,867 in 2024. New source points alone give 6,703 and 7,086. Adding 481 and 229 estimates gives **7,184 and 7,315**.
* Across the six main measures there were **14 reversals** in district year-to-year changes between complete calendar years. Some involve small counts. Filter [comparison.csv](comparison.csv) on `trend_reversal=yes` and the metric of interest. The file also includes overlapping components and contextual measures. Do not sum its rows across metrics.

## 311 location coverage

These are distinct [311 cases](https://data.sf.gov/d/vw6y-z8j6) in the combined encampment and unhoused series.

| Year | Eligible | Source points inside | Estimated | Unresolved | Outside | Included |
|---|---:|---:|---:|---:|---:|---:|
| 2023 | 37,016 | 32,724 | 3,300 | 923 | 69 | 36,024 |
| 2024 | 47,945 | 45,318 | 2,010 | 528 | 89 | 47,328 |
| 2025 | 58,016 | 57,848 | 5 | 56 | 107 | 57,853 |
| 2026 to Dec 22 | 68,064 | 67,843 | 2 | 87 | 132 | 67,845 |

Citywide 2023–24 growth is **31.4%** after recovery and **38.5%** using source points alone. The fresh extract and final checks recover 5,310 cases across those years, 61 fewer than the preliminary estimate. The 2025 reporting split remains a separate comparability issue. Treat all 2026 rows as partial and subject to revisions. The comparison file omits year-over-year direction for 2026.

For a reproducible example, the [January 2023 source count](https://data.sf.gov/resource/vw6y-z8j6.json?%24query=SELECT%20count%28distinct%20service_request_id%29%20AS%20eligible%20WHERE%20%28service_name%20IN%20%28%27Encampment%27%2C%27Encampments%27%29%20OR%20%28service_name%3D%27General%20Request%27%20AND%20lower%28service_subtype%29%20LIKE%20%27%25homeless%25%27%29%29%20AND%20requested_datetime%20%3E%3D%20%272023-01-01%27%20AND%20requested_datetime%20%3C%20%272023-02-01%27) was 2,386. We included 2,307, of which 336 were estimated. We excluded 76 unresolved and three outside. Tenderloin has 167 direct plus 50 estimated, or **217**.

### Uncertainty and hotspots

[Controls by year and match type](controls.csv) compare the result from address text with the district of a known source point. Of 90,201 matching controls, 90,135 agreed (99.93%). Accuracy on missing locations is unknown.

* Of 66 disagreements, 62 had a source point within 100 m of a boundary. Two adjacent approximate blocks near 37.746–37.747, −122.403 account for 52 disagreements and four estimated placements. Review those blocks before interpreting small changes. All source points retain priority.
* Of 5,317 estimated placements, 421 are 50–100 m from a boundary. A separate 100 m proximity screen using the [SFPD station directory](https://www.sanfranciscopolice.org/your-sfpd/sfpd-stations/station-finder) and the pinned city address inventory found 37 estimates near stations and no control disagreements there. This diagnostic does not change the 50 m acceptance rule.
* [26 blocks changed classification](hotspots.csv) comparing source points alone with recovery for September–November 2026 versus January 2023–December 2024. Seventeen entered, three left and six switched categories. Classified blocks went from 555 to 569. Recovery changes both block counts and each district's comparison rate. Grid coordinates are approximate. Individual drill-down records always require a source point.

## Reading the comparison

The [annual counts](comparison.csv), [coverage and label conflicts](coverage.csv) and [movements between maps](movements.csv) use the same input snapshot within each metric. The spreadsheets show a replay of the previous method on those inputs. Published values from older extracts may differ due to later revisions. The previous code and published artifacts are preserved in Git at `2db475c`.

* `recorded` uses the original label. `old_map` applies the [previous polygons](../../shared/build/reference/previous.geojson) to source points. The old citywide baseline uses all eligible records. `unpublished` denotes a district breakdown that was previously unavailable. Comparing the two source-point columns isolates the map change. `UNKNOWN` on either side of a movement means no polygon match.
* `new_total` is the sum of new source placements and accepted estimates. Every year, direct + estimated + unresolved + outside = eligible. Unresolved and outside are citywide. Recorded-label conflicts include in-map records labeled Out of SF.
* Drug arrests count distinct incident IDs within each charge group. Groups can overlap. The migration tables count [offense rows](https://data.sf.gov/d/wg3w-h783) for theft, with separate resolution filters. The dashboard subsequently switched to [one report per measure](../theft-report-counts.md). Motor vehicle theft includes attempts and recoveries of vehicles stolen elsewhere. The recorded point can be the recovery location. Vehicle detail spans all resolutions from 2018. Other theft series begin in 2021.
* The homepage 911 homeless complaint measure keeps its existing narrower definition. The dashboard also sums Sit/Lie Enforcement in the broader 911 group. HSOC overlaps the [911 presence calls](https://data.sf.gov/d/2zdj-bwza) and is kept separate. Emerging indicators use the weekly theft snapshot, with the existing two-month holdback and 364-day fortnight comparison.

## Dashboard review findings

| Severity | Finding | Local disposition |
|---|---|---|
| High | Old district links and old traces could compare different populations | Replaced with eligible queries, scoped reconciliation and an independent replay. All complete months matched DataSF on this pull. |
| High | Some historical trend directions reverse | Review the comparison before releasing. Include a notice that all years were restated. |
| High | Motor vehicle wording suggested the point always located the original theft | Relabeled by recorded location. Kept the existing category filter. |
| Medium | Missing 311 coordinates disproportionately affect early years | Both periods show coverage, and the control and sensitivity checks above identify remaining uncertainty. |
| Medium | Recovered points could appear as exact pins | Only aggregates include estimates. Grid IDs include district. The live map states its source-point scope. |
| Pending | Remote release and published-site verification | Local staged preview checked under the project path. No deployment or hosted workflow was triggered. |

## Refresh and rollback

The three build pipelines share [input definitions](../../shared/build/sources.py), [assignment](../../shared/build/assign.mjs) and [reference checksums](../../shared/build/reference/manifest.json). Only missing or invalid source points in the 311 encampment series and its subview can use a unique, exact [address](https://data.sf.gov/d/3mea-di5p) or [intersection](https://data.sf.gov/d/jfxm-zeee). Conflicting ZIPs, ambiguous matches and inferred points under 50 m from an edge are excluded. Source points on shared edges go to the lowest official ID. Raw inputs and row-level decisions stay in ignored build caches. Only repin with `node shared/build/pin-geography.mjs` when deliberately reviewing reference updates.

Run the [refresh steps](../../README.md#refreshing-the-data) and `node validation/replay.mjs` with those caches present. The weekly job checks all complete months exactly. Nightly traces retain the settlement and source revision allowances. Published `locations.json` files include daily coverage counts, dated input filters, snapshot hashes and reference versions. To regenerate these one-time tables using a reviewed set of snapshots, run `node validation/boundary-comparison.mjs`. Review later builds separately before replacing these dated results.

Publish code, homepage, maps, source links and dashboard JSON together after stakeholder review. For rollback restore the pre-migration code and all matching artifacts together. Recheck the deployed links and map windows after either change.
