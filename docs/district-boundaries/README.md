# October 2026 police districts

All years use the [October 2026 district map](https://data.sf.gov/d/d4vc-q76h).
The figures describe locations within those boundaries. They cannot establish
which station was responsible at the time. Saved interventions, radius analysis
and Muni stop metrics are unchanged.

Start with the [district assignment and missing-coordinate rules](../../README.md#how-reports-are-assigned-to-police-districts).
Each included report belongs to one district. Citywide totals sum the ten
districts. Count records without a reliable location and records outside the
map separately for each period.

The [December 22, 2026 migration analysis](analysis-2026-12-22.md) explains
how to reproduce the comparison from the archived tables. It covers the six
headline measures, recovery checks and hotspot sensitivity. The tables use
the definitions in effect for that migration.

## Refresh and rollback

The three build pipelines share [input definitions](../../shared/build/sources.py), [assignment](../../shared/build/assign.mjs) and [reference checksums](../../shared/build/reference/manifest.json). Only missing or invalid source points in the 311 encampment series and its subview can use a unique, exact [address](https://data.sf.gov/d/3mea-di5p) or [intersection](https://data.sf.gov/d/jfxm-zeee). Conflicting ZIPs, ambiguous matches and inferred points under 50 m from an edge are excluded. Source points on shared edges go to the lowest official ID. Raw inputs and row-level decisions stay in ignored build caches. Only repin with `node shared/build/pin-geography.mjs` when deliberately reviewing reference updates.

Run the [refresh steps](../../README.md#refreshing-the-data) and `node validation/replay.mjs` with those caches present. The weekly job checks all complete months exactly. Nightly traces retain the settlement and source revision allowances. Published `locations.json` files include daily coverage counts, dated input filters, snapshot hashes and reference versions. To regenerate these one-time tables using a reviewed set of snapshots, run `node validation/boundary-comparison.mjs`. Review later builds separately before replacing these dated results.

Publish code, homepage, maps, source links and dashboard JSON together after stakeholder review. For rollback restore the pre-migration code and all matching artifacts together. Recheck the deployed links and map windows after either change.
