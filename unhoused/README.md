# Unhoused presence

[Open the dashboard](https://mayor-s-office-of-innovation.github.io/intervention-evaluation/unhoused/) or [run it locally](../README.md#run-locally).

## What counts

- **311 encampment and unhoused reports** combine the Encampment and Encampments categories with General Requests whose service subtype contains “homeless.” The combined series accounts for the June 2025 change in how 311 categorized reports about individuals. Count each `service_request_id` once. The encampment-only view is a subset.
- **Unhoused dispatch records** include both Homeless Complaint and Sit/Lie Enforcement by final type. Count each `cad_number` once, exclude records with a populated `dup_cad_number` and include both dispatch center records and referrals through the Healthy Streets Operations Center (HSOC).
- **HSOC referrals** include all final dispatch types routed through HSOC. Some already count toward the unhoused dispatch measure. A referral alone cannot establish that outreach took place.

A 311 case and a dispatch can describe the same situation. The combined count measures records. It cannot tell how many distinct people or events they represent.

The [hotspot map](../docs/design-principles.md#hotspot-maps) compares either 311 reports or dispatch records. [Estimated locations](../docs/adr/0002-police-districts.md) can contribute to 311 totals and hotspot classifications. Individual markers need source coordinates.

## Refresh the data

From the repository root, run the stages in order. See the [filters](build/signals.py), [source queries](data/provenance.json), [location coverage](data/locations.json) and [validation guide](../validation/TESTPLAN.md).

```sh
cd unhoused/build
python3 01_pull.py
python3 02_assign.py
python3 03_rollup.py
python3 04_transitions.py
python3 05_markers.py
```
