# Homepage intervention list availability

December 23, 2026 · Review H3 · Baseline `4441e20`

## What changed

The homepage could say “No interventions recorded for this district yet.”
while saved interventions were loading or after a request failed. The same
message appeared when every record in the district had been archived.

The homepage now checks both the local [intervention table](../data/interventions.tsv)
and the saved intervention list. Each loads independently. Changing districts
applies the current selection to the rows available from both sources.

| Request results | What readers see |
| --- | --- |
| Either source is still loading | A loading notice and any active rows already available. |
| Both succeed and there are active rows | The active rows with no notice. |
| Both succeed and there are no active rows | “No active interventions in this district.” or “No active interventions citywide.” This includes selections with only archived records. |
| A request fails and there are no visible rows | “Unable to load saved interventions.” if only the saved request failed, or “Unable to load the full intervention list.” if the local table failed. |
| A request fails and the other source has active rows | The available rows stay visible. The notice adds “This list may be incomplete.” |

The list checks HTTP responses, the local table's district and intervention
headers, and the saved response's list and record IDs. Each request has a
15-second limit in browsers that support `AbortSignal.timeout`. Reloading the
page starts fresh requests. There is no retry button or automatic retry.

The dashboard cards remain available if either intervention source fails.
Late responses preserve an open editor's unsaved changes. The correction
keeps the existing archive filter, saved district assignments, pins, radii
and distance-based analysis. It requires no changes to stored records.

## Verification

Run `npm run test:homepage`. The [browser tests](../homepage/tests/e2e.spec.js)
use simulated saved records. They cover delays, unavailable sources, invalid
responses, district changes, archived records, partial lists at a phone width,
and editing while data arrives.

Additional local Chromium checks covered an invalid table header, both sources
failing, and a stalled saved request. In each case the page showed an
availability notice. The checks used simulated failures and made no changes
to the live service.
