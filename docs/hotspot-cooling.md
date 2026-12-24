# When a hotspot counts as cooled

December 23, 2026 · Review D5 · Baseline `2a9c27a` · December 22 data snapshot

## Decision

A blue dot means reports per month fell on that block. Previously, a block
could turn blue even as reports increased if its district grew much faster.
The Drug Activity and Unhoused maps now require both a local decline and
the existing decline relative to the district.

For the dates and hours selected, a block needs at least six reports across
both periods. The earlier monthly average must reach the hotspot threshold
for the measure. A block then counts as **Cooled** only if both tests pass.

1. The selected monthly average is lower than the earlier monthly average.
2. The selected monthly average is more than 35% below the rate the block
   would have reached if it had followed the change across its district.
   That rate equals the block’s earlier average multiplied by the ratio of
   the district’s selected average to its earlier average.

The comparison uses unrounded monthly averages because periods can differ
in length. An unchanged average fails the first test. Exactly 35% below
the district benchmark fails the second. A block above the threshold in
both periods is **Persistently hot** unless it passes both cooling tests.
The **Newly emerged** rule stays the same.

The monthly thresholds remain 2 for drug-related dispatch records, 3 for
311 encampment and unhoused reports and 1.25 for unhoused dispatch records.
Block boundaries, source filters, location assignments, popup charts and
dot sizes are unchanged. The map note now explains that dots stop growing
at 36 reports in the selected period. Select a dot for its exact counts.

## Effect on the default citywide maps

January 2025–November 2026 compared with January 2023–December 2024, all hours.
Each arrow shows the change from the old rule to the new rule on the same data.

| Measure | Persistently hot | Newly emerged | Cooled |
|---|---:|---:|---:|
| Drug-related dispatch records | 14 → 16 | 38 | 18 → 16 |
| 311 encampment and unhoused reports | 111 → 114 | 195 | 129 → 126 |
| Unhoused dispatch records | 81 → 82 | 98 | 51 → 50 |

The same blocks appear on each map. Six changed from blue to red.

- **Drug Activity.** At Eddy and Gough, the monthly average rose from 2.13
  to 2.43. At Market and Van Ness, it rose from 3.67 to 4.09. Northern’s
  average rose 117%. Both blocks now remain persistently hot.
- **Unhoused.** The 311 blocks at 1009 Mission, 76 Rose and 153 Harriet
  and the dispatch block at 6th and Mission had higher monthly averages.
  All four now remain persistently hot.

For a shorter comparison, Fillmore and Oak still shows **Cooled** for
September–November 2026 versus June–August. The count fell from six to two
over equal periods as Northern’s average rose 9%. Both selected-period
reports came in November.

## Verification

The [browser classifier](../shared/classify.js) handles selected dates and
hours. The [Drug Activity](../drug/build/04_transitions.py) and
[Unhoused](../unhoused/build/04_transitions.py) builds also save categories
for a separate validation window. That check compares the last three
months with 2023–24. Eleven 311 blocks switched from cooled to persistent
in that window. The build recalculated how estimated locations affect
the classifications. No underlying block or district counts changed.

- [Classifier checks](../validation/parity.mjs) cover rising, flat and
  falling local averages, different period lengths and the 35% boundary.
  Both builds matched the browser for all 5,430 blocks.
- A comparison with the previous code covered six date pairs, all hours,
  Day, Night and every combination of the four Unhoused time filters.
  Across 544,320 block comparisons, all 274 changes were from cooled
  to persistent. All dot radii matched the previous calculation.
- [Browser tests](../drug/tests/e2e.spec.js) cover Eddy and Gough and
  Fillmore and Oak. The citywide legend totals above were checked at
  390 px and 1150 px on both dashboards.
