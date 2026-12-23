# Theft reports by San Francisco police district

The two goals track reports marked **Open or Active** when filed. District charts
show reports marked **Cite or Arrest Adult** separately for context.

Two signals (see [`plan.md`](plan.md) for the full design, decisions, and data caveats):

- **Shoplifting** includes `Larceny Theft - Shoplifting`.
- **Commercial burglary & robbery** combines `Burglary - Commercial` and `Robbery - Commercial`.

The `Theft from Merchant or Library` code alone does not qualify a report for either goal.

## How reports are counted

Count each distinct [SFPD report ID](https://sfdigitalservices.gitbook.io/dataset-explainers/sfpd-incident-report-2018-to-present)
(`incident_id`) once within each measure, even when several offense rows qualify.
An initial report and a supplement can share a case number (`incident_number`).
Each counts if it qualifies. Each report uses its own incident date and location.
The same rule applies to the shoplifting map, vehicle reports and the local
fraud, dog bite and street robbery measures. The combined filing-delay sample
counts a report that appears in both merchant measures once.

See the [correction record and district comparisons](../docs/theft-report-counts.md).

## When late reports change the chart

Both lines use the month of the theft. If police file a qualifying follow-up
months later, it adds to the count for that earlier month.

The dashboard uses filing delays for open business theft reports in Northern
to choose a common comparison month. If the estimated share filed for the latest
full month falls below 98.5%, comparisons move back one month. Publication can
take longer, so earlier counts can change. The gray shading marks newer months.
Northern fraud shows provisional counts for both years without a percentage.

The blue citation and arrest line stays dashed for 12 full months after
each incident month ends. The count below the chart allows two full months of
follow-up and omits the year-over-year percentage while provisional.

See [open reports and revision checks](../docs/theft-report-revisions.md)
and [citation and arrest timing](../docs/theft-reporting-delays.md).

## Launch the dashboard

Fully static (no backend). **Serve from the repo root** so `/theft/...` paths resolve:

```bash
# from the repo root (intervention-evaluation/)
python3 -m http.server 8090
# open http://localhost:8090/theft/index.html
```

> `file://` won't work — the page uses `fetch()` for the JSON, which browsers block on `file://`.

## Refresh the data

The Python 3.12 build uses curl to fetch citywide incident rows and Node 24 to
[assign the October 2026 districts](../docs/district-boundaries/README.md). It preserves the
resolution filters. The same pull supplies vehicle detail,
shoplifting corners, the Northern reporting-lag reference and three additional homepage measures.

```bash
cd theft
python3 build/build.py   # → data/{aggregates,provenance,locations,shoplifting-map}.json
python3 build/build.py --cached  # rebuild from the saved inputs at their original cutoff
python3 ../validation/refresh_delta.py  # review historical changes against the last commit
```

## Run the tests

```bash
# from the repository root
node validation/locations.mjs theft
node --test validation/theft-revisions.test.mjs
npm run test:e2e -- --project=theft --project=homepage
```

## What's where

| Path | Purpose |
|---|---|
| `index.html`, `styles.css` | static shell + light/dark styling |
| `js/data.js` | loads `aggregates.json` |
| `js/rollup.js` | trailing-12mo / YoY math + the two-axis verdict logic |
| `js/chart.js` | hand-rolled SVG line chart (monthly reported & arrests + 12-mo avg) |
| `js/app.js` | orchestration: renders the two scorecards + charts + footnotes |
| `build/signals.py` | the 2 signals + the excluded category |
| `build/build.py` | district rollups from the assigned reports |
| `build/revisions.mjs` | fixed-date comparison with the last committed snapshot |
| `data/aggregates.json` | monthly and weekly series for all ten districts and citywide |
| `data/provenance.json` | dataset id, exact filters, axis definitions, the excluded category |
