# Theft reports

[Open the dashboard](https://mayor-s-office-of-innovation.github.io/intervention-evaluation/theft/) or [run it locally](../README.md#run-locally).

## What counts

The two goals cover shoplifting and combined commercial burglary and robbery. Each counts distinct SFPD `incident_id` values marked **Open or Active**. A report with several qualifying offenses counts once per measure. A supplement has its own ID and can qualify separately. The charts show **Cite or Arrest Adult** reports for context. See the [filters](build/signals.py) and [counting principles](../docs/design-principles.md).

The shoplifting map requires a named intersection. One store can account for many reports at one point. The motor vehicle chart uses open reports from 2021 onward. Its detailed breakdown includes all filing statuses since 2018. A recorded location can be where a vehicle was recovered.

## Late reports

Reports count in the month of the incident. Filing and publication can happen later. If estimated filing for the latest full month falls below 98.5% in the Northern business theft sample, the comparison moves back one month. Earlier counts can still change.

The citation and arrest line stays dashed for 12 full months after each incident month ends. The count below the chart allows two full months of follow-up and omits the year-over-year percentage while provisional.

The [revision check](build/revisions.mjs) compares overlapping periods under the same definitions. Review `revisions` in [aggregates.json](data/aggregates.json) alongside [location coverage](data/locations.json). A change to counting rules, geography or filters can require a new baseline.

## Refresh the data

Run `python3 theft/build/build.py` from the repository root. The same pull supplies the homepage fraud, dog bite and street robbery measures. To reproduce a build from cached inputs at their original cutoff, add `--cached`. Then follow the [validation guide](../validation/TESTPLAN.md).
