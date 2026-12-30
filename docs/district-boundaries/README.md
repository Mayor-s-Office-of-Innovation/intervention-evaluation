# Police district reference data

[ADR 2](../adr/0002-police-districts.md) explains how the dashboards assign locations. The [reference manifest](../../shared/build/reference/manifest.json) pins the map and lookup tables. Routine refreshes reuse them.

## Review a boundary change

1. Run `node shared/build/pin-geography.mjs` only for an intentional reference update. Review the geometry, district IDs, sources and checksums.
2. [Rebuild and validate](../../validation/TESTPLAN.md#rebuild-locally) all three district dashboards. With their caches present, `node validation/boundary-comparison.mjs` writes comparison tables here. Use a separate checkout for experiments so the published evidence stays intact.
3. Review changes in district totals, exclusions, estimated locations and hotspot classifications. Publish the map, code and data together. A rollback must restore the matching set.

## Evidence for the October 2026 map

These tables capture the December 22, 2026 comparison. They use the definitions at the time, including offense rows for theft. The [current theft measures](../../theft/README.md) count distinct incident IDs.

| Table | Question |
| --- | --- |
| [Comparison](comparison.csv) | How do the original district label, previous map and new map differ by year? |
| [Movements](movements.csv) | Which districts exchanged records? |
| [Coverage](coverage.csv) | How many locations were supplied, estimated or excluded? |
| [Controls](controls.csv) | How often did an address or intersection match the district of a known point? |
| [Hotspots](hotspots.csv) | Which blocks changed classification when estimates were included? |
