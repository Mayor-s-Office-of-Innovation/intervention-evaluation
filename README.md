# San Francisco neighborhood safety

[Explore the dashboards](https://mayor-s-office-of-innovation.github.io/intervention-evaluation/) to compare reports across San Francisco or see what changed near a local intervention.

- Explore [drug activity](drug/README.md), [unhoused presence](unhoused/README.md) and [theft](theft/README.md) by police district.
- Look up a [Muni stop](stops/README.md) and compare it with nearby stops.
- [Evaluate an intervention](hypothesis/README.md) by choosing a location, date and measures to compare.

Each dashboard links to the [DataSF](https://data.sf.gov/) records behind its counts. A change in reports alone can’t tell you what caused it.

## Run locally

From the repository root with Node.js 24 installed, run

```sh
npm ci
npm run dev
```

Open [localhost:8090](http://localhost:8090/). The repository includes the dashboard data. Maps and live queries need an internet connection.

**Local saves go to production by default.** Before testing a save, edit or archive, [connect to a local Worker](interventions-api/README.md#test-the-form-locally).

## How reports are assigned to police districts

The three district dashboards use the October 2026 boundaries for every year. Coordinates take priority, even when a report says “Out of SF.” Citywide totals add up the ten districts. Each dashboard shows how many reports fell outside the map or lacked a reliable location.

Only the 311 encampment and unhoused measures can use an estimated location. A unique address or intersection must pass the [location checks](docs/adr/0002-police-districts.md).

## Contributing

Start with the [design principles](docs/design-principles.md) and [testing and data refresh guide](validation/TESTPLAN.md). The [architecture decision records](docs/adr/README.md) explain how the site gets its data, assigns districts and stores interventions.

Run `npm run test:a11y` for the [accessibility review](validation/ACCESSIBILITY.md). Pull requests run the same checks.
