# Which theft reports count

December 23, 2026 · Review T4 · Baseline `5fd37be` · December 22 data snapshot

## Decision

Keep the [counting rules](theft-report-counts.md), incident dates and
[2026 district assignments](../README.md#how-reports-are-assigned-to-police-districts).
Keep the short homepage labels and the shoplifting definition. The [shared
footnote](../shared/measure-notes.js) and [Theft dashboard](../theft/index.html)
now explain what the filing status means. The shoplifting goal previously said
“reported by businesses.” The status alone cannot identify who filed a report.

The [SFPD data guide](https://sfdigitalservices.gitbook.io/dataset-explainers/sfpd-incident-report-2018-to-present)
explains that a report keeps its original resolution. For example, police can
record a later arrest in a supplemental report. The original still counts as
open at filing, even if the case has since closed. The supplement has its own
report ID and can qualify separately for the citation and arrest line.

| Display | Reports included |
|---|---|
| Both goals for theft at businesses on the homepage and Theft dashboard | Reports marked “Open or Active” when filed. The trend charts start in 2021. |
| Shoplifting map | The same filing status, restricted to reports with a named intersection in the selected period. One store can account for many reports. |
| District citation and arrest line | Reports marked “Cite or Arrest Adult” when filed. |
| Motor vehicle theft chart | Reports marked “Open or Active” when filed, starting in 2021. The recorded location can be where police recovered the vehicle. |
| Motor vehicle theft in depth | All filing statuses from 2018 onward. The type percentages use reports with one identifiable vehicle type. The intersection list requires a named intersection. |
| Fraud, dog bites and street robbery | All filing statuses for each district’s additional measure. |

## Citywide location exclusions

The [Dates and counts tables](homepage-comparisons.md) show both years’ exclusions
under each pair of counts. Each excluded report either lacks a reliable location
or falls outside all ten districts. The source details below the table separate
the reasons. Changing districts changes the included counts. The exclusions stay
citywide because there is no district to assign them to.

The December 22 snapshot gives this example for November shoplifting.

| Citywide, open at filing | Nov 2026 | Nov 2025 |
|---|---:|---:|
| Before location checks | 176 | 163 |
| No reliable location | 14 | 2 |
| Outside all ten districts | 0 | 0 |
| Included | 162 | 161 |

The homepage compares 162 with 161 (+1% after rounding). Before location
checks, the difference was +8%. Using that figure as a citywide comparison
would assume every unlocated report belonged in the city. The available
records cannot support that assumption.

## Verification

- Rebuilt with `python3 theft/build/build.py --cached`. Only card wording and
  two source explanations changed in the four generated JSON files. Locations,
  the map, source filters, counts, dates and [revision notices](theft-report-revisions.md)
  stayed identical. A regression test checks that copy edits preserve notices
  and a change in the underlying counts still triggers a comparison.
- Checked every district’s map against the assigned reports by intersection
  and month. All 12,989 included shoplifting reports open at filing from
  January 2021 through November 2026 had a named intersection.
- Checked the vehicle chart by district and month and the broader breakdown
  by district and hour. The 36,981 chart reports through November included
  1,322 with an attempt description and 2,971 describing a vehicle stolen
  outside San Francisco and recovered here.
- Checked all 210 homepage comparisons against the dashboards and both
  years’ counts, dates and exclusions against the daily location records.
  [Homepage](../homepage/tests/e2e.spec.js) and [Theft](../theft/tests/e2e.spec.js)
  browser tests cover the footnotes, chart descriptions and table rows.
