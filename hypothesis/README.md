# Evaluate an intervention

[Open the tool](https://mayor-s-office-of-innovation.github.io/intervention-evaluation/hypothesis/) to see how reports changed near a project. Choose a pin, radius, start date and one or more measures. The [illustrated example](one-pager.md) shows how to read a comparison.

## Reading a result

- The browser queries DataSF within the circle, including points across district lines. The source links show which records qualify. Live results can change as records are published or revised.
- The suggested window looks for a recent increase across the selected measures together. If there is insufficient history or no clear increase, it uses up to 90 days before the intervention. A saved window takes precedence.
- The intervention day starts the after period. Rates per 30 days account for different window lengths. The comparison alone cannot establish cause or whether activity moved elsewhere.

Check the [measure definitions](js/datapoints.js) before comparing results with a district dashboard. For example, the homelessness presence measure combines 311 encampments with three dispatch types, including Blocked Sidewalk. The separate encampments measure also includes qualifying 311 General Requests.

## Development

Follow the [local setup](../README.md#run-locally), then open [the local tool](http://localhost:8090/hypothesis/). Run `npm run test:hypothesis` from the repository root. The [data loader](js/soda.js) handles pagination and record IDs. The [analysis](js/analyze.js) sets the comparison window and calculates rates.

Before testing writes, connect the [interventions API](../interventions-api/README.md#test-the-form-locally) and [photo widget](../photo-upload-worker/README.md#local-dev) to local storage. [ADR 3](../docs/adr/0003-interventions.md) explains why they deploy separately.
