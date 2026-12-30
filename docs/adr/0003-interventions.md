# 3. Separate saved interventions from live results and photo uploads

Accepted

## Context

Staff need to share a location, date and set of measures, then revisit the evaluation as more records become available. Readers can view photos publicly. Uploads require city staff authentication. GitHub Pages serves static files and cannot manage these writes.

## Decision

- The [evaluation tool](../../hypothesis/README.md) queries DataSF for the selected radius around a pin. A district boundary does not clip that circle.
- The [interventions Worker](../../interventions-api/README.md) stores evaluation inputs and metadata in Cloudflare KV. Opening a saved evaluation runs the analysis again. The Worker serves photos from R2.
- A [separate upload Worker](../../photo-upload-worker/README.md) behind Cloudflare Access manages photos. Only that Worker writes photo objects. The public site opens its upload interface on a separate origin.

## Consequences

A shared link preserves the question. Counts can change as DataSF publishes or revises records. Keep the selected inputs and source queries visible. Incomplete downloads cannot support a comparison.

The Workers deploy separately from Pages. Preserve existing records when changing the form or API. For local write tests, override the [API](../../interventions-api/README.md#test-the-form-locally) and [photo widget](../../photo-upload-worker/README.md#local-dev) before submitting anything.
