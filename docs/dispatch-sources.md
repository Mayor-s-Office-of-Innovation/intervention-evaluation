# Dispatch sources on the homepage and district dashboards

December 23, 2026 · Review finding H1 · Baseline `82208ef` · Data through December 22

## What changed

The homepage described two measures as “911 drug complaints” and “911 unhoused
calls.” Both include dispatches routed through 311. The homepage, Drug Activity
and Unhoused pages now use **Drug-related dispatch records** and **Unhoused
dispatch records**. The headline counts, historical comparisons, map filters,
district assignments and saved intervention definitions are unchanged.

On the homepage, open the district map footnote and select a dispatch measure.
On the Drug Activity and Unhoused pages, the footnotes below the cards open
the matching panel under **Report counts and sources** without changing the
district in the URL. Drug Activity keeps the separate dealer arrest panel
on its latest settled month.

Each dispatch panel shows the split for 2 weeks, 1 month or 3 months compared
with last year. The notes open on 1 month.
They follow the selected area and, on each dashboard, the Day and Night buttons.
The dates match the [comparison tags](../shared/report-changes.js). The two weeks
start on a Monday and compare with the same weekdays 52 weeks earlier.
The monthly comparisons use the same calendar months one year apart.

## What each source means

The [DataSF dispatch dataset](https://data.sf.gov/d/2zdj-bwza) records closed
dispatches. Each eligible `cad_number` counts once by `received_datetime`.
The [source field](https://data.sf.gov/api/views/2zdj-bwza.json) is `onview_flag`.

| Display label | Value | Meaning |
| --- | --- | --- |
| 911 dispatch center | `N` | The center handles emergency and non-emergency contacts. These records cannot establish which number someone dialed. |
| 311 via HSOC | `HSOC` | A 311 request reached dispatch through the Healthy Streets Operations Center. The original request could have come by phone, web or app. |

The [City’s dispatch guide](https://sfdigitalservices.gitbook.io/dataset-explainers/law-enforcement-dispatched-calls-for-service)
explains how several calls can lead to one dispatch and some contacts never
result in a dispatch. [SF311 accepts requests through several channels](https://data.sf.gov/d/jz25-nkm4).
A 311 case and a resulting dispatch can describe the same situation.
The Unhoused aggregate still adds records from both systems. It cannot establish
how many distinct events or people were involved.

Both measures exclude field-initiated records (`Y`) and use the
[2026 district assignment rules](../README.md#how-reports-are-assigned-to-police-districts).

- [Unhoused](../unhoused/build/signals.py) keeps final types Homeless Complaint
  and Sit/Lie Enforcement. Records with a populated `dup_cad_number` are excluded.
  The separate HSOC series uses the same duplicate rule and includes all final
  types. Its total overlaps the unhoused dispatch count. A referral alone
  cannot establish that someone received outreach services.
- [Drug Activity](../drug/build/signals.py) keeps final type Suspicious Person
  with a match for DRUG, DEALER, SALES or METH anywhere in the original or final
  notes, ignoring case. Each distinct ID still counts even if linked to another
  record via `dup_cad_number`. Changing that rule would change the population
  and requires a separate decision.

## HSOC comparison correction · December 24, 2026

The Unhoused panel previously described changes in the combined 311 series as
changes in encampments. It also interpreted the volume of dispatches routed
through HSOC as outreach effort. The panel now labels each series and shows
the two 12-month periods separately from the latest month's HSOC count.
The source filters, counts and overlap warning are unchanged.

Northern illustrates why the distinction matters. Comparing December 2025
through November 2026 with the previous 12 months, combined 311 encampment
and unhoused reports rose from 10,137 to 12,810 (+26%). The dedicated
encampment category fell from 7,982 to 6,422 (−20%). Dispatch records routed
through HSOC fell from 3,597 to 2,910 (−19%). Changes in filing categories
limit what these figures establish about street conditions.

Both comparisons follow the district and Day/Night filters. The chart's
**Encampment only** control changes only that chart. The [regression
test](../unhoused/tests/e2e.spec.js) covers the opposing trends, a zero
baseline and an unchanged count.

## November example

Citywide after location checks, all hours. The two total rows are unchanged
from the original homepage. The new rows explain how the totals changed.

| Measure and source | Nov 2025 | Nov 2026 | Change |
| --- | ---: | ---: | ---: |
| Unhoused · 911 dispatch center | 92 | 100 | +9% |
| Unhoused · 311 via HSOC | 1,167 | 558 | −52% |
| **Unhoused total** | **1,259** | **658** | **−48%** |
| Drug-related · 911 dispatch center | 707 | 728 | +3% |
| Drug-related · 311 via HSOC | 0 | 0 | — |
| **Drug-related total** | **707** | **728** | **+3%** |

The unhoused count fell by 601. There were 609 fewer 311 referrals and 8 more
records from the 911 dispatch center. All 558 November 2026 referrals also
appear among the 807 records in the separate HSOC series. Adding the two
totals would count those 558 records twice. A dash indicates a zero baseline.

## Reproduction and checks

The December 22 extracts filtered by source but did not retain the flag.
For this snapshot, matching dispatch IDs against the saved all-types HSOC
extract recovered the split. The matching timestamps and final types were
checked. The monthly unhoused counts matched the independent review extract.
Because Drug Activity retains linked records, an independent DataSF query
also checked the complete drug filter with `onview_flag = 'HSOC'` through
December 22, including linked records. All 13 IDs matched the saved HSOC
extract. None had a duplicate link. No newer dispatches entered the totals.

For future refreshes, run the existing pull, assignment and rollup steps in
[Drug Activity](../drug/README.md#refresh-the-data) and [Unhoused](../unhoused/README.md#refresh-the-data).
The pull now selects `onview_flag` directly. [Assignment](../shared/build/assign.mjs)
checks each source before grouping. For the three component series, position
13 (zero-based) of each daily time bucket in `locations.json` holds included
HSOC counts by district index. The 911 dispatch center count equals the
included total minus this subset. Missing source data must never be read as
zero referrals. No individual IDs are added to published data.

The [source comparison](../shared/dispatch.js) uses the same date, district
and hour selection as [location reconciliation](../shared/locations.js).
The source links below each table show DataSF records before location checks.
The original filters and query links remain available in the
[Drug Activity](../drug/data/provenance.json) and [Unhoused](../unhoused/data/provenance.json)
provenance files.

All 210 homepage comparisons matched the saved review. Checking both sides
of the three comparisons for both measures in 11 areas and three time filters
gave 396 matches against the assigned IDs. The original monthly, weekly and
time-of-day series stayed identical. The regression checks cover the published
counts, both dashboards, the homepage and the hotspot classifications.

```sh
node --test validation/geography.test.mjs
node validation/locations.mjs
python3 validation/validate_build.py drug
python3 validation/validate_build.py unhoused
node validation/parity.mjs drug
node validation/parity.mjs unhoused
npx playwright test --project=homepage --project=drug --project=unhoused
```
