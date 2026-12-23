# Counting police reports on the Theft dashboard

December 23, 2026 · Review T1 · Baseline `3057741` · December 22 data snapshot

## Decision

Follow the [design principle for police incident reports](design-principles.md#police-incident-reports).
Count one report per measure. The homepage and Theft dashboard previously counted
each matching offense row (`row_id`). A single report with two fraud codes added
two to the total. It now adds one.

The [SFPD data guide](https://sfdigitalservices.gitbook.io/dataset-explainers/sfpd-incident-report-2018-to-present)
explains why several offense rows can share a report ID (`incident_id`). Police can
also file a supplemental report about the same case (`incident_number`) to record an
arrest or add details about stolen property. That report has a separate ID. Keeping it
preserves its own date, location and outcome. Counts describe reports and can exceed
the number of cases. The [shared footnote](../shared/measure-notes.js) appears under
“How police reports are counted” and in each relevant homepage disclosure.

For example, the [October 2025–September 2026 fraud query](https://data.sf.gov/resource/wg3w-h783.json?%24query=SELECT%20report_type_description%2Ccount%28*%29%20AS%20rows_total%2Ccount%28distinct%20incident_id%29%20AS%20reports%20WHERE%20incident_category%20%3D%20%27Fraud%27%20AND%20incident_date%20%3E%3D%20%272025-10-01%27%20AND%20incident_date%20%3C%20%272026-10-01%27%20GROUP%20BY%20report_type_description%20ORDER%20BY%20report_type_description)
returned 3,554 offense rows for 3,412 reports before location checks. Those reports
include 251 supplements. Removing the 142 extra offense rows still keeps all 251
qualifying follow-ups. The location checks exclude 183 reports without a reliable
location and three outside the district map.

## Scope

- The [source filters](../theft/build/signals.py), incident dates, [location rules](../README.md#how-reports-are-assigned-to-police-districts)
  and cutoffs remain the same. The two merchant goals and vehicle trend use reports
  marked “Open or Active” when filed. District citation and arrest comparisons use
  “Cite or Arrest Adult.” The local measures keep all outcomes. The excluded merchant
  code alone never qualifies a report. Its source link counts distinct reports too.
- The [assignment step](../shared/build/assign.mjs) checks repeated IDs for conflicting
  dates, hours, locations and resolutions. None conflicted in the saved extracts.
  A conflict stops the build. The [rollup](../theft/build/build.py) uses the same
  report unit for month and week totals, map intersections, hours and exclusions.
- A report can qualify once for each of two measures. The combined Northern filing
  sample counts it once across both. For December 2024–November 2025 the open sample
  changed from 331 rows to 327 reports and the citation or arrest sample from 108 to
  80. The latter’s 90th percentile fell from 275 to 252 days. Estimated November
  completeness changed from 98.7% to 99.0%. The comparison months stayed the same.
  How long to wait for late filings remains a separate review question.
- Vehicle detail includes all outcomes since January 2018. The 57,238 mapped rows
  represent 57,211 reports. Eight reports name multiple vehicle types. They count
  once in the overall totals and are omitted from the type percentages, along with
  reports naming no type. A named type plus a recovery code retains the named type.

## Historical impact

The [district comparison](theft-report-counts-2026-12-23.csv) covers all ten
districts and Citywide using the same six source extracts and 2026 boundaries.
The annual comparisons use the previous 12 months as the reference. Change in
count and percent compare the new unit with the old one in the current period.
Rank is by count from highest to lowest within each measure, with ties sharing a
rank. Vehicle detail covers the full available period.

| Citywide after location checks | 12 months through | Offense rows | Reports | Change |
| --- | --- | ---: | ---: | ---: |
| Shoplifting, open | Nov 2026 | 2,781 | 2,778 | −0.11% |
| Commercial burglary or robbery, open | Nov 2026 | 437 | 431 | −1.37% |
| Vehicle theft, open | Nov 2026 | 2,971 | 2,970 | −0.03% |
| Shoplifting, citation or arrest | Sep 2026 | 1,215 | 1,209 | −0.49% |
| Commercial burglary or robbery, citation or arrest | Sep 2026 | 259 | 252 | −2.70% |
| Fraud | Sep 2026 | 3,368 | 3,226 | −4.22% |
| Dog bite or attack | Sep 2026 | 492 | 492 | 0% |
| Street robbery | Sep 2026 | 283 | 283 | 0% |

November headline counts held across the districts. Two commercial ratings crossed
the existing 5% threshold because earlier counts changed.

| District | Earlier year → current year in rows | Earlier year → current year in reports | Rating change |
| --- | --- | --- | --- |
| Ingleside | 56 → 52 (−7.14%) | 54 → 52 (−3.70%) | Improving → Little change |
| Taraval | 39 → 40 (+2.56%) | 38 → 40 (+5.26%) | Little change → Worsening |

Of 78 homepage Theft comparisons, 13 had a count change and eight showed a
different percentage. For July–September 2026 versus the same months in 2025,
Northern fraud changed from 91 versus 108 (down 16%) to 88 versus 107 (down 18%).
The historical migration tables retain the earlier counting unit. Saved
intervention definitions are unchanged.

## Verification

In a test case, adding another matching offense to a shoplifting report left the
monthly and weekly series, location totals and map unchanged. A qualifying
supplement sharing the same case number added one report. Repeating an ID with
conflicting times, locations or outcomes stopped the build as intended.

The source checksums match the baseline. The [monthly queries](../theft/data/provenance.json)
and [period totals](../theft/data/locations.json) count distinct report IDs before
location checks. Original-record links still return offense rows for inspection.
The December 23 live check showed 234 open vehicle reports in November before
location checks, compared with 232 in the December 22 snapshot. The rebuild retains
the original snapshot. Both filing-delay links returned distinct report IDs.

Run the following from the repository root with the saved extracts available.

```sh
python3 theft/build/build.py --cached
python3 validation/validate_build.py
node --test validation/geography.test.mjs
node validation/replay.mjs
python3 validation/trace.py theft
npm run test:e2e -- --project=homepage --project=theft
```
