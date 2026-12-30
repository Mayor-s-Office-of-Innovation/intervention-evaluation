# Intervention Evaluation — SF Neighborhood Safety Pod

A set of static, data-backed **OKR dashboards** for San Francisco neighborhood-safety interventions,
plus a self-serve hypothesis-checking tool. The goal: track whether the city's neighborhood
interventions are actually moving the numbers that matter, using public SF OpenData. The three dashboards use
[October 2026 police districts for every period](#how-reports-are-assigned-to-police-districts).
Reader-facing links connect eligible [DataSF](https://data.sf.gov) inputs to mapped totals, estimated
locations and exclusions. The separate recent-activity maps query DataSF at view time.

Start with the [December 24 release and handoff](docs/dashboard-handoff-2026-12-24.md)
for the deployed changes, pending decisions and links to the review. The
[dashboard design principles](docs/design-principles.md) explain the distinction between
performance measures and supporting context.

## How reports are assigned to police districts

The homepage and all three dashboards use the same [October 2026 district map](shared/data/police_districts.geojson)
for every year. This keeps the areas comparable over time. The source district label can reflect
older boundaries, so it never determines placement, even when coordinates are missing.

| Location in the source record | How the report counts |
|---|---|
| Valid coordinates inside a district | Count it in that district, even if the source says `Out of SF` or names another district. |
| Coordinates on a shared boundary | Count it once in the district with the lowest official ID. |
| Valid coordinates outside all ten districts | Exclude it from district and citywide totals. A local address or district label cannot override the coordinates. |
| Missing or invalid coordinates | Exclude it from both totals unless it qualifies for the 311 exception below. |

If source coordinate fields conflict or district interiors overlap at a point, the build stops for review.

**311 exception.** Only the combined 311 encampment and unhoused measure and its encampment-only
subset allow an estimated location. The address or intersection must match exactly one location
in the reference files after normalization. The ZIP code must not conflict, and the location
must be at least 50 meters inside a district. Estimates count in totals and hotspot calculations.
Individual map records require source coordinates. Police reports and dispatch records have no
address or district-label fallback.

**Citywide is the sum of the ten districts.** For each measure and period, the source count before
location checks equals the citywide total plus reports without a reliable location and reports
outside the map. The location notes show these exclusions separately. Check both periods when
comparing counts because the share of reports with usable locations can change.

Review the [placement rules](shared/build/recovery.mjs), [boundary checks](shared/geography.js)
and [assignment code](shared/build/assign.mjs). The [migration review](docs/district-boundaries/analysis-2026-12-22.md)
documents the original comparison. With the build caches present, run `node validation/replay.mjs`
to check the assignments independently.

## Run it locally

```bash
npm install          # http-server + Playwright (Node) — one time
npm run dev          # serve the repo root at http://localhost:8090/
# or: npm run serve  # same, but auto-opens the homepage
```

Serve from the **repo root** (not a sub-folder) so each dashboard's `../../shared/` and `./data/` paths
resolve. The offline build + validation scripts also need **Python 3**.

## The root UI

[`index.html`](index.html) is the **homepage / launcher** — *"Results for San Francisco Neighborhood
Safety Pod — OKR Dashboards"* — at `http://localhost:8090/`. It links the live dashboards below.

## Tools & their plans

| Tool | Path | What it is | Plan |
|------|------|-----------|------|
| **Drug activity** | [`/drug/`](drug/) | Drug-related dispatch records (↓) and dealer arrests (↑), monthly offense charts and hotspot map | [drug/plan.md](drug/plan.md) · [Dispatch sources](docs/dispatch-sources.md) |
| **Unhoused presence** | [`/unhoused/`](unhoused/) | 311 reports and unhoused dispatch records by district, dispatch records routed through HSOC and hotspot map | [unhoused/plan.md](unhoused/plan.md) · [Dispatch sources](docs/dispatch-sources.md) |
| **Theft** | [`/theft/`](theft/) | Theft reported by merchants (victim-reported), arrests as context | [theft/plan.md](theft/plan.md) |
| **Muni stops & shelters** | [`/stops/`](stops/) | Any Muni stop: 311 encampment, 311 shelter maintenance, 911 unhoused, 911 drug at the stop vs. neighbours + routes/boardings/walk-to-next-stop; leadership concern-list overlay | [stops/plan.md](stops/plan.md) |
| **OKR map** | [`/okr-map/`](okr-map/) | Draft mapping of the OKR spreadsheet → dashboards | — |
| **Hypothesis tool** | [`/hypothesis/`](hypothesis/) | Self-serve "does the data support my hypothesis?" intervention check (live 911 dispatch data) | [hypothesis/PLAN.md](hypothesis/PLAN.md) |

*(The homepage links drug, unhoused, theft, and the hypothesis tool; okr-map is auxiliary.)*

## Layout

```
index.html, styles.css     ← root homepage/launcher
shared/                     ← shared ES-module lib: data, rollup, classify, chart, transition-map, districts
                              (imported by drug + unhoused + theft as ../../shared/*.js)
<tool>/
  index.html styles.css
  js/app.js                 ← per-dashboard orchestration (imports shared/)
  data/*.json               ← pre-baked aggregates / points / transitions (shipped)
  build/*.py                ← offline Socrata pulls → rollups → transitions (NOT shipped)
  tests/e2e.spec.js         ← Playwright suite
validation/                 ← build invariants, classifier parity, source↔data trace
.github/workflows/          ← deploy.yml (test-gated GitHub Pages) + trace.yml (nightly)
```

## Refreshing the data

The dashboards ship **pre-baked JSON** rebuilt offline from Socrata (Python 3.12, Node 24, curl, anonymous
read-only GETs — no token, no `pip install`). To bring everything current:

1. **Rebuild each dashboard** using its own pipeline (see the "Refresh the data" section in each
   README). [Drug](drug/README.md) and [Unhoused](unhoused/README.md) share the first five stages
   (`01_pull → 02_assign → 03_rollup → 04_transitions → 05_markers`, run from `<dash>/build/`).
   Drug also runs `node 06_public_drug_activity.mjs` from `drug/build/` for the SF311 map.
   [Theft](theft/README.md) runs `python3 theft/build/build.py`.
2. **The homepage auto-follows — no separate step.** [`index.html`](index.html) / [`js/app.js`](js/app.js)
   read the three sets of aggregates and location summaries. Fraud, street robbery and dog bites
   follow the weekly theft refresh. Raw extracts stay in ignored build caches.
3. **Validate** (see [Checks](#checks) below): `validate_build.py`, `parity.mjs {drug,unhoused}`,
   `node --test validation/geography.test.mjs` and `node validation/replay.mjs`. Run
   `python3 validation/trace.py <dashboard> --fresh` for drug, unhoused and theft, then the browser suites.
4. **On any validation mismatch, stop and report** (source drift or an unexplained count cliff) before
   committing — don't auto-commit a partial refresh.

`provenance.json`'s `generated` date and the partial/settled-month shading update themselves from
`date.today()` at build time — no manual date edits.

**Automated weekly refresh.** [`.github/workflows/refresh-data.yml`](.github/workflows/refresh-data.yml)
runs the four steps above every Monday (and on-demand via the Actions **Run workflow** button). It
rebuilds all three plus the stops tool ([stops/README.md](stops/README.md)), runs the validators as hard gates, and — only if they all pass — opens/updates a
single rolling PR (`chore/data-refresh`) with a before→after headline-delta table
([`validation/refresh_delta.py`](validation/refresh_delta.py)). Review the deltas and merge; the merge
push triggers [`deploy.yml`](.github/workflows/deploy.yml)'s full gate + Pages deploy. A red gate fails
the job and opens **no** PR — the stop-on-mismatch rule, enforced. Design notes:
[docs/plan-data-refresh-automation.md](docs/plan-data-refresh-automation.md). (One-time repo setting:
Settings → Actions → General → enable "Allow GitHub Actions to create and approve pull requests".)

## Checks

Run `npm run review:copy` to flag dense sentences, jargon and claims worth checking
on the homepage, dashboards and tools. Use `npm run review:copy -- theft` for one page.
The check reads the default view in Chromium, including descriptions generated by the
data build. It suggests passages for a human to review. It cannot identify who wrote
them or verify claims, and it does not block deployment.

On push to `main`, the [Pages workflow](.github/workflows/deploy.yml) runs data validation on
Ubuntu and browser tests in the pinned Playwright image. Both jobs must pass before publishing.
To repeat the checks locally after `npm ci`, run from the repository root.

```bash
node --test validation/*.test.mjs
python3 -m unittest discover -s validation -p "test_*.py"
python3 validation/validate_build.py
python3 validation/validate_stops.py
node validation/parity.mjs drug
node validation/parity.mjs unhoused
npx playwright test --project=homepage --project=drug --project=unhoused --project=theft --project=stops
```

`npm test` also exercises the live hypothesis tool and runs a subset of the validation commands.
The [nightly trace](.github/workflows/trace.yml) checks live sources separately. The
[interventions Worker](interventions-api/README.md#deploy) has its own deployment process.

## Built with

This project was built and maintained with the Mayor's Office of Innovation
[**skills**](https://github.com/Mayor-s-Office-of-Innovation/skills) (public, MIT):

- [**web-dev**](https://github.com/Mayor-s-Office-of-Innovation/skills/tree/main/web-dev) — the
  frontend stack and standards behind the site: lightweight, Core-Web-Vitals-first, accessible
  (WCAG AA), web components + Web Awesome, modern CSS, GitHub Pages via Actions.
- [**dashboard-review**](https://github.com/Mayor-s-Office-of-Innovation/skills/tree/main/dashboard-review)
  — the data-quality bar every dashboard is held to: accuracy, source integrity, honest
  denominators, and the source↔data provenance each chart footnote must satisfy (see [Checks](#checks)).
