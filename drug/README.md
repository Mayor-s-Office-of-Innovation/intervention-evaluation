# Drug activity

[Open the dashboard](https://mayor-s-office-of-innovation.github.io/intervention-evaluation/drug/) or [run it locally](../README.md#run-locally).

## What counts

- **Drug-related dispatch records** count distinct dispatch IDs with a final type of Suspicious Person and a match for DRUG, DEALER, SALES or METH in the original or final notes. The measure includes the dispatch center and 311 referrals through the Healthy Streets Operations Center (HSOC). A linked duplicate number does not remove a distinct ID.
- **Dealer arrests** count each initial SFPD report with a dealing or distribution offense and an adult citation or arrest once. Possession or paraphernalia alone never qualifies. One report can cover several offenses. The [design principles](../docs/design-principles.md) explain why the breakdown stays separate.
- **SF311 public drug activity** counts distinct 311 requests with `service_details = 'public_drug_activity'`. The [map build](build/06_public_drug_activity.mjs) assigns source points to districts before grouping them into hexagons. The nearest intersection helps locate a hexagon. Select a column to check the daily counts and source queries. A request cannot establish that police responded.

The hotspot map compares [monthly dispatch rates](../docs/design-principles.md#hotspot-maps). The recent activity map queries DataSF live. Its week and hour controls are independent of the hotspot dates.

## Refresh the data

From the repository root, run the stages in order. See the [filters](build/signals.py), [source queries](data/provenance.json), [location coverage](data/locations.json) and [validation guide](../validation/TESTPLAN.md).

```sh
cd drug/build
python3 01_pull.py
python3 02_assign.py
python3 03_rollup.py
python3 04_transitions.py
python3 05_markers.py
node 06_public_drug_activity.mjs
```
