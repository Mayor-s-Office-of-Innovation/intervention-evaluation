# Unhoused Presence in San Francisco

A standalone, static dashboard tracking how community-reported **unhoused presence** is changing across
all ten SF police districts — each with its own page, measured
against citywide totals and prior seasons. The **hotspot map** compares changes in monthly 311 reports
or unhoused dispatch records on each block with changes across its district.

The default compares January 2025 onward with 2023–24. Select dates on the chart or map, then compare
with the preceding period, the same months last year or custom dates. Each period needs at least
three complete months, and the comparison must end before the selected period starts.
A [cooled block](../docs/hotspot-cooling.md) must have fewer reports per month than before
and fall more than 35% below the rate implied by its district’s change.
Shared links preserve Day or Night, the hotspot dates, the map’s choice of 311 reports or dispatch
records and any pinned block. The [map’s time filters](../docs/dashboard-comparisons-and-map.md#follow-up-on-unhoused-links)
are saved separately. Choosing **All** on the hotspot map returns it to the page’s Day and Night
selection. The headline cards and recent activity map keep their own dates.

A clean re-scope of [`../districts/`](../districts/): homeless-specific signals only. **Needles** are
deferred to a separate drug-use project and **human/animal waste** to a cleanliness project (it could not
be confidently attributed to unhoused — see [`plan.md`](plan.md) §3). See [`plan.md`](plan.md) for the full
design, all decisions, and data caveats.

## Signals & sources

[Provenance](data/provenance.json) links to eligible inputs.
[Location coverage](data/locations.json) reconciles those counts with the mapped reports.

| Signal (tier) | Dataset | What it is |
|---|---|---|
| **Encampment & homelessness reports** (1 · headline) | SF 311 Cases — `vw6y-z8j6` | Dedicated 311 Encampment category **unioned** with the homelessness service-requests it was rerouted into in June 2025; deduped on `service_request_id`. |
| Encampment category only (1 · sub-view) | `vw6y-z8j6` | The dedicated category alone — exposes the June-2025 reroute cliff. |
| **Unhoused dispatch records** (2 · grouped) | SFPD CFS — `2zdj-bwza` | **Sit/Lie Enforcement + Homeless Complaint** by final type. Count each eligible `cad_number` once and exclude records marked as duplicates. |
| Dispatch records routed through HSOC (3 · context) | `2zdj-bwza` | All dispatch types routed through the Healthy Streets Operations Center. Includes the 311 via HSOC portion of the dispatch group. Keep the two counts separate. |

The [dispatch source breakdown](../docs/dispatch-sources.md) distinguishes the 911 dispatch center
from 311 via HSOC. A 311 request and a resulting dispatch can describe the same situation.

## Refresh the data

The dashboard reads pre-baked JSON in [`data/`](data/) produced by the Python build in
[`build/`](build/). **The `data/` JSON is committed; `build/cache/` (the raw pulls and assignments) is
gitignored and regenerable.** Requires Python 3.12, Node 24 and curl.

```bash
cd unhoused/build
python3 01_pull.py        # fetch full-history records from data.sf.gov → build/cache/<signal>_raw.json
python3 02_assign.py      # point-in-polygon → police district (carries detail fields) → build/cache/<signal>_assigned.json
python3 03_rollup.py      # emit ../data/{aggregates,provenance}.json + ../data/points/*.json
python3 04_transitions.py # emit ../data/transitions/*.json (block hot/cold + monthly sparkline series)
python3 05_markers.py     # emit ../data/markers/*.json (individual reports + detail fields for the zoom-in view)
```

- Run a single signal: `python3 01_pull.py encampment` (each script accepts signal keys as args).
- All periods use the [pinned October 2026 districts](../docs/district-boundaries/README.md).
  Only the combined 311 series and its dedicated subview allow exact address recovery. These estimates
  enter the historical totals and block map. Individual markers and the live map use source points.
- **No settling buffer** (plan D13): 311 + CFS are creation-stamped (no approval lag), so only the
  in-progress current month is partial. `03_rollup.py` flags `latest_complete_month` automatically.
- The weekly refresh action rebuilds all five stages.

### Editing / adding signals

The single source of truth for filters, labels, datasets, grouping, and provenance is
[`build/signals.py`](build/signals.py) (`SIGNALS` + `GROUPS`). Adding or changing a signal is a registry
edit there + a rebuild — `provenance.json` and the query links regenerate from it, so the page and the
queries can't drift.

## What's where

| Path | Purpose |
|---|---|
| `build/signals.py` | **Registry** — the 5 signals, the dispatch group (D14), datasets, filters, runnable-query builder |
| `build/01_pull.py` · `02_assign.py` · `03_rollup.py` | data pipeline (pull → point-in-polygon → rollup) |
| `build/cache/` | **gitignored** raw + assigned intermediate pulls (regenerable, not used by the page) |
| `data/aggregates.json` | committed monthly series per signal + group, per district + citywide |
| `data/points/<signal>.json` | committed compact `[latE5,lngE5,dayIndex,districtIdx]` tuples (map, lazy-loaded) |
| `data/provenance.json` | dataset id+name + **runnable Socrata query per signal and per component** (D7) |
| `data/police_districts.geojson` | the ten district polygons for the map |

> Frontend (index.html / styles.css / js/) is not built yet — Stage 0 (this data pipeline) is complete.
> See [`plan.md`](plan.md) §10-equivalent staging.
