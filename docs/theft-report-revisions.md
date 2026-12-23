# How late publication affects Theft comparisons

December 23, 2026 · Review T3 · Baseline `f6fe883` · December 22 data snapshot

## Decision

Keep the comparison dates and [report counting rules](theft-report-counts.md).
Remove “% complete” from the Theft cards and the reporting note. The page gives
the month used for open reports, the retrieval date and a warning that earlier
totals can change. “How the comparison month is chosen” explains the filing
estimate. The [blue citation and arrest line](theft-reporting-delays.md) keeps
its separate timing rule.

A report has an incident date and a filing date. Publication can come later.
The [SFPD data guide](https://sfdigitalservices.gitbook.io/dataset-explainers/sfpd-incident-report-2018-to-present)
describes supervisory review. [DataSF](https://data.sf.gov/api/views/wg3w-h783)
describes approval before publication. A later addition changes the count for
the incident month. The available timestamps cannot establish why publication
took longer or when a supervisor approved any individual report.

## Why the distinction matters

Citywide open shoplifting for June 2026 changed direction relative to June 2025.
The two rows below use different counting rules. Compare dates within each row.

| Counting rule | June 2025 | June 2026 as of Oct 14 | June 2026 at the later cutoff |
|---|---:|---:|---:|
| Archived offense rows before location checks | 159 | 130 (−18.2%) | 255 (+60.4%) on Dec 21 |
| Distinct reports inside the 2026 districts | 157 | 128 (−18.5%) | 232 (+47.8%) on Dec 22 |

The first row comes from the archived citywide series at `acbce28` and
`c4083db`. The second row estimates October availability using the December
snapshot, holding report IDs, locations, outcomes and the district map fixed.
A report qualified at the earlier cutoff if at least one matching offense row
had a DataSF creation timestamp by the October commit. Of the 232 reports,
231 had filing dates on or before October 14.

A check of creation timestamps against the original row counts matched all
459 monthly totals across four builds (`acbce28`, `edc9f03`, `1562d72`,
`c4083db`). Matching totals can hide offsetting edits. Earlier values under the
current rules are reconstructions. The public dashboard starts revision tracking
with the December 22 snapshot and displays only direct comparisons between
compatible releases.

## How the date is chosen

The [build](../theft/build/build.py) measures days from incident to filing
for open shoplifting, commercial burglary and commercial robbery reports
in Northern. The reference year ends 12 full months before the refresh month.
A report matching both merchant measures contributes once. The December 22
sample contained 327 reports from December 2024 through November 2025.

For each day of the latest full month, the calculation finds the share of the
sample filed by that age. On December 22, the November dates were 22 to 51 days
old. Giving every day equal weight produced an estimated **98.97% filed**.
It says nothing about the share available for download. Other districts and
vehicle theft can have different delays.

The build tests the estimate before display rounding. Below 98.5%, it moves
back one month without testing the fallback again. All districts and citywide
use the same month for the two merchant measures and vehicle theft. The
two-week figure ends on the last Sunday in that month. The historical JSON
fields containing `completeness` retain their names for compatibility.

## Northern fraud

These reports include all qualifying outcomes. Like dog bites and street
robbery, fraud skips two full months. In a test of 36 incident months from
December 2022 through November 2025, 1,167 of 1,293 Northern fraud reports
in the snapshot had been filed by the 22nd after two intervening full months.
Later filings affected 35 months. Three monthly comparisons and one two-week
comparison changed direction. This test measures filing delays only.

The homepage and Theft page now label Northern fraud provisional, show the
ending month and present both counts without an arrow, percentage or success
color. The tooltips and source disclosures give the dates. The two weeks
compare the same weekdays 52 weeks apart. Longer periods compare calendar
months one year apart.

| Period through September 2026 | Current reports | Earlier reports |
|---|---:|---:|
| 2 weeks | 12 | 21 |
| 1 month | 26 | 46 |
| 3 months | 88 | 107 |

## Review each refresh

The [revision check](../theft/build/revisions.mjs) compares the new build with
the committed `HEAD` snapshot. Each merged refresh preserves the dated daily
district counts and exclusions in `theft/data/locations.json`, plus chart totals,
comparison dates and the rule version in `theft/data/aggregates.json`. The
rolling refresh PR compares against the last merged snapshot. Rebuilding the
same inputs preserves the existing notices.

1. Check the rule version, start month, districts, map, dataset, date field,
   filters and count expressions. A change starts a new baseline and prompts
   review. Bump `VERSION` for changes to counting, assignment or comparison logic
   that these fields cannot identify. A first build without version history or a
   build outside a Git checkout can only establish a baseline.
2. Compare all common full incident months for six measures in the ten districts
   and citywide. Keep the previous release's dates fixed for its two-week and
   three-month comparisons, month-over-month and typical-month comparisons, and
   the two 12-month totals behind the trend. This excludes normal growth of a
   partial month. Track changes to missing locations and points outside the map
   separately. Changes alone cannot identify additions, deletions or edits.
3. Review the warnings in the [refresh PR summary](../validation/refresh_delta.py).
   The summary lists up to 20 comparisons and five changes in exclusions.
   The full lists are under `revisions.flags` and `revisions.coverage`.
   The thresholds below are review defaults. They never alter a count or rating.
4. Check the affected measure's source records, location coverage and dates.
   Record confirmed corrections in `docs/` before merging. The homepage marks
   affected comparison periods. On the Theft page, “Earlier figures revised”
   expands to show the previous and revised values for the same dates. A later
   refresh replaces the notices. The Git snapshots retain the history.

| Trigger | Review rule |
|---|---|
| Monthly, two-week or three-month count | Change of at least 5 reports, or at least 2 and at least 20% of the earlier snapshot's count. From zero, 2 reports qualify. |
| Direction | Any change between higher, equal and lower, even below the count threshold. |
| 12-month trend | Change of rating, direction or at least 5 percentage points at the previous headline date. Vehicle theft remains context. |
| Exclusions | Any change to the number missing a location or outside the map goes to the refresh summary. |

Once comparable releases accumulate, compare the frequency of revisions,
reversals and rating changes under this cutoff and a fixed additional month
of waiting. A longer wait would still have missed the June revision.

## Verification

The cached rebuild preserved all counts, comparison dates, location data,
map data and existing numerical estimates. Only the methods explanation and
revision metadata changed in the generated files. Replaying the October
reconstruction matched 297 monthly comparisons across three measures and
eleven areas for January–September 2026. The check flagged the June reversal
and the change in citywide 12-month shoplifting growth through August from
13.1% to 38.4%. The rating stayed “Worsening.”

```sh
python3 theft/build/build.py --cached
node --test validation/theft-revisions.test.mjs
python3 validation/validate_build.py theft
python3 validation/refresh_delta.py
npm run test:e2e -- --project=theft --project=homepage
```
