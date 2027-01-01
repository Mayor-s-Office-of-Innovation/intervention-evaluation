# Testing and refreshing the dashboards

Run commands from the repository root with Node.js 24, Python 3.12 and curl. After `npm ci`, install the browser once with `npx playwright install chromium`.

## Test a change

For a single page, run its script from [package.json](../package.json), for example `npm run test:drug`. Playwright starts the local server. Use `npm run review:copy` for an optional wording review.

For UI changes, run `npm run test:a11y -- --page drug` with the page you changed. The [accessibility guide](ACCESSIBILITY.md) covers the full pull request check, its baseline and the keyboard and screen reader review.

The [Pages workflow](../.github/workflows/deploy.yml) runs these checks before publishing from `main`.

```sh
node --test validation/*.test.mjs
python3 -m unittest discover -s validation -p "test_*.py"
python3 validation/validate_build.py
python3 validation/validate_stops.py
node validation/parity.mjs drug
node validation/parity.mjs unhoused
npx playwright test --project=homepage --project=drug --project=unhoused --project=theft --project=stops
```

Run `npm run test:hypothesis` separately for the [live evaluation tool](../hypothesis/README.md). Use [local Worker storage](../interventions-api/README.md#test-the-form-locally) for manual write tests.

## Check what readers see

- Follow a homepage measure to its dashboard. Match the district, reporting period, counts and comparison. Check a low count, a zero and a period with missing data.
- Open the source note. For each period, reconcile citywide counts with the ten districts. Add unresolved and outside reports to reach the eligible source total. Check the source date before comparing with a live query.
- Change dates, hours and area. Reopen a shared link and verify the selection and map detail. Check that a failed query is distinguishable from zero reports.
- Check keyboard navigation, focus, readable labels and narrow layouts in both light and dark mode.

## Review a data refresh

The [weekly workflow](../.github/workflows/refresh-data.yml) runs on Mondays and on demand. It rebuilds the dashboards, checks the new snapshots against their inputs and opens or updates `chore/data-refresh`. The homepage uses the same files.

1. Compare cutoff dates, complete months and coverage with the previous snapshot. For Drug Activity and Unhoused, `series.Citywide` already contains the district sum. Use it once. Theft stores separate district series.
2. Check [Theft revisions](../theft/README.md#late-reports) and investigate changes to ratings, comparison directions or exclusions. Review the data files directly if the pull request summary differs.
3. Check [Muni stop](../stops/README.md) coverage, routes and ridership. Keep private inputs and raw build caches out of the pull request.
4. Resolve unexplained differences before merging. The [nightly check](../.github/workflows/trace.yml) also monitors later changes at DataSF.

For a Theft month with existing reports, the nightly check warns on a single addition.
If a larger increase exceeds the usual tolerance, the check uses [DataSF row timestamps](https://dev.socrata.com/docs/system-fields.html)
to verify that the distinct counts for rows created and last updated by the extract time
both match the snapshot. The live count must also repeat. A match produces a warning.
Unexplained differences outside tolerance still fail. A fresh build requires exact counts
for every complete month.

## Rebuild locally

Follow the refresh instructions for [Drug Activity](../drug/README.md#refresh-the-data), [Unhoused](../unhoused/README.md#refresh-the-data), [Theft](../theft/README.md#refresh-the-data) or [Muni stops](../stops/README.md#refresh-the-data). For a full refresh, run the checks above and the following commands with all three district build caches present.

```sh
python3 validation/trace.py drug --fresh
python3 validation/trace.py unhoused --fresh
python3 validation/trace.py theft --fresh
node validation/replay.mjs
python3 validation/refresh_delta.py
```

The last command compares local data with `HEAD`. Run it before committing. To change district reference files, follow the [boundary review procedure](../docs/district-boundaries/README.md).
