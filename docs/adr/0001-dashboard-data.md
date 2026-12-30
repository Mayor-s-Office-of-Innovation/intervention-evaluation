# 1. Publish dashboard snapshots and keep location-specific queries live

Accepted

## Context

The homepage and district dashboards need to show the same count for the same measure, dates and area. DataSF can revise older records between requests. Downloading the full history for every visitor would also slow the first view.

## Decision

Build dashboard data offline and publish the reviewed JSON alongside the site on GitHub Pages. The homepage reads the same snapshots as the detail pages. Each district build includes source filters, dates and counts of excluded reports. Raw extracts stay in local build caches.

The [weekly job](../../.github/workflows/refresh-data.yml) opens a pull request after validating the new data. [Deployment](../../.github/workflows/deploy.yml) checks the saved data and browser behavior. A [separate nightly job](../../.github/workflows/trace.yml) compares published inputs with live sources.

Recent activity maps and [intervention evaluations](0003-interventions.md) query DataSF in the browser. These views need recent records or an arbitrary search radius. The SF311 drug activity map uses a snapshot.

## Consequences

A dashboard can display counts while DataSF is unavailable. Live views depend on the service and can return newer results. Keep the source dates visible and [review revisions](../../validation/TESTPLAN.md#review-a-data-refresh) before publishing a snapshot.
