# 2. Use one police district map for all years

Accepted

## Context

District boundaries changed over time. Using each record’s original district would compare different areas from one year to the next. Readers need a consistent location for the entire series.

## Decision

Assign each eligible report to the [October 2026 police districts](https://data.sf.gov/d/d4vc-q76h) before aggregating. Ignore the source district name, including “Out of SF.” Apply the same rules to all years on the homepage and the three district dashboards.

| Source location | Treatment |
| --- | --- |
| Inside one district | Count once in that district. |
| On a shared boundary | Use the lowest official district ID. |
| Outside all districts | Exclude from both district and citywide totals. An address cannot override a valid point. |
| Missing or invalid coordinates | Exclude as unresolved unless the 311 rule below applies. |

For the combined 311 encampment and unhoused series and its encampment-only subset, accept a unique exact match to a normalized [street address](https://data.sf.gov/d/3mea-di5p) or [intersection](https://data.sf.gov/d/jfxm-zeee). Street order can be reversed. Locality and ZIP must be compatible. The point must be at least 50 meters inside one district. Ambiguous matches stay unresolved.

For the district series, conflicting coordinate fields or overlapping district interiors stop the build for review. See the [point checks](../../shared/build/recovery.mjs), [boundary rules](../../shared/geography.js) and [assignment step](../../shared/build/assign.mjs).

## Consequences

- The figures describe activity within a fixed area. They cannot identify the station responsible at the time.
- Citywide equals the sum of the ten districts. Adding unresolved and outside reports recovers the eligible source count. Check coverage for both periods.
- Estimates contribute to totals and hotspot classifications. Individual map markers require source coordinates.
- Existing saved district labels, intervention radii and Muni stop comparisons retain their own meanings.

The [boundary comparison](../district-boundaries/README.md) records the evidence for this choice. A new map requires a review of the [pinned reference files](../../shared/build/reference/manifest.json) and a coordinated rebuild of every period.
