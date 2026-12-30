# Muni stops and shelters

[Look up a stop](https://mayor-s-office-of-innovation.github.io/intervention-evaluation/stops/) by name or stop ID. The page compares 311 encampment and shelter maintenance reports, unhoused dispatch records and drug-related dispatch records. Routes, boardings and nearby alternatives give context. Missing ridership means a count was unavailable.

## How locations match

- Assign a 311 case to the nearest stop within 25 meters. A DataSF radius search may include cases assigned to a neighboring stop. Use the card’s saved monthly counts to verify the total.
- Match dispatch records by both street names within 160 meters. Otherwise use the nearest recorded intersection within 60 meters. No match means unknown. Zero means a matched location had no qualifying records.
- For comparison, use up to three unsheltered stops within 400 meters. Dispatch comparisons use distinct other intersections and skip those shared with a sheltered stop. Rankings cover the last 12 complete months and count shared intersections once.

See the [filters](build/signals.py), [spatial matching](build/03_join.py) and [source details](data/provenance.json).

## Refresh the data

Save the [SFMTA GTFS download](https://gtfs.sfmta.com/transitdata/google_transit.zip) as `stops/build/cache/gtfs.zip`. From the repository root, run

```sh
cd stops/build
python3 01_pull.py
python3 02_gtfs.py
python3 03_join.py
python3 04_rollup.py
python3 05_mapillary.py
```

If GTFS is unavailable, skip step 2 to carry forward published routes and their date. Step 5 is optional. It reads `MAPILLARY_TOKEN` from the environment or the repository’s ignored `.env.local`. Publish image IDs only. Run the [validation checks](../validation/TESTPLAN.md) from the repository root.

**Keep the full concern list private.** The default build uses [public stop IDs, locations and boardings](build/concern_list.public.tsv). The local `--full` option includes restricted notes. Keep its input and output out of commits and deployments.
