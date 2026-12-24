# Drug activity in San Francisco — by district

A static dashboard with two goals for San Francisco. See [the design principles](../docs/design-principles.md#drug-activity)
and [the project plan](plan.md) for the reasoning behind each measure.

- **Drug-related dispatch records** (`cfs_drug`) — fewer dispatch records classified as “Suspicious Person”
  with matching terms in the original or final notes. The [dispatch source breakdown](../docs/dispatch-sources.md)
  separates the 911 dispatch center from 311 requests routed through HSOC.
- **Dealer arrests** (`dealer_arrests`) — more incidents in which SFPD records an adult citation or
  arrest for dealing or distribution. Each qualifying incident ID counts once. Possession of drugs
  or paraphernalia alone does not qualify.

Beyond the two cards:

- **Behind the arrest count** — three monthly charts show dealing or distribution, paraphernalia
  and other drug offenses on the same scale through the latest settled month. One report can list
  several offenses, so each chart counts distinct incident IDs separately. An incident involving
  dealing and paraphernalia counts once in each chart and once toward the dealing goal.
  See the [correction record](../docs/drug-enforcement-breakdown.md).
- **Hotspot map** — compares monthly drug-related dispatch records for each block with the change across its district.
  The default compares January 2025 onward with 2023–24. Select dates on the chart or map, then compare
  with the preceding period, the same months last year or custom dates. Each period needs at least
  three complete months, and the comparison must end before the selected period starts.
  A [cooled block](../docs/hotspot-cooling.md) must have fewer reports per month than before
  and fall more than 35% below the rate implied by its district’s change.
  The headline cards, recent activity map and SF311 map keep their own dates.
- **311 reports of public drug activity** — each SF311 case marked `public_drug_activity`
  counts once. The [map notes](../docs/public-drug-activity.md) cover district assignment,
  exclusions, hexagons, day counts and how to reproduce the numbers. This separate
  view sits immediately above **Behind the arrest count**.
- **Needles** (`needles`) — shown **citywide only and excluded from the trend read** (route shift from
  injection to fentanyl smoking; plan D5), with a visible caveat.

SFPD combines adult citations and arrests in one category. These records cannot establish how
many people were booked, whether prosecutors filed charges or whether street conditions improved.

## Sharing a comparison

Copy the address bar link. It carries the district, selected chart, Day or Night
filter, hotspot comparison dates and any pinned hotspot. The hotspot map always uses
drug-related dispatch records, even when the chart shows dealer arrests.

**Most recent activity** has separate controls. The same link saves the number
of weeks and selected hours. The live window ends at the latest matching
DataSF record, so reopening the link later can show different dates and totals.
The SF311 map saves its own area, period and measure when any of those controls change.
See the [sharing and verification notes](../docs/drug-shared-links.md).

## Launch the dashboard

Fully static (no backend). **Serve from the repo root** so `/drug/...` paths resolve:

```bash
# from the repo root (intervention-evaluation/)
python3 -m http.server 8090
# open http://localhost:8090/drug/index.html
```

> `file://` won't work — the page uses `fetch()` for the JSON, which browsers block on `file://`.

## Refresh the data

All signals use the [shared October 2026 assignment](../docs/district-boundaries/README.md).
Use Python 3.12, Node 24 and curl. Each drug arrest group counts distinct incidents after checking
repeated charge rows. Only drug-related dispatch records feed the hotspot map and individual markers.

```bash
# from drug/build/
python3 01_pull.py        # freeze citywide inputs for every signal
python3 02_assign.py      # point-in-polygon → police district
python3 03_rollup.py      # aggregates.json + provenance.json + locations.json
python3 04_transitions.py # hot/cold displacement cells (cfs_drug)
python3 05_markers.py     # individual-report markers for zoom-in (cfs_drug)
node 06_public_drug_activity.mjs  # separate SF311 cases through yesterday in San Francisco
```

The SF311 map uses a local street and park layer. Run `node 06_public_drug_activity.mjs --basemap`
from the same directory to update that layer when the reference geography changes.

**Two freshness rules:** dispatch records and 311 needle reports are creation-stamped (only the in-progress
month is partial). SFPD incident reports settle on supervisor approval — but for drug arrests the measured lag
is ~0 days (officer-generated, reported same-day), so only a light 1-month hedge is held back.
