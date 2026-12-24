# Drug Activity correction · Behind the arrest count

December 23, 2026 · Dashboard review D1 · Baseline `a010339` · December 22 data snapshot

## Decision

Show three separate monthly histories below the maps. **One incident can involve several
offenses.** An incident that includes dealing and possession of paraphernalia counts once
in each of those charts and once toward the dealing goal. Paraphernalia alone cannot
improve a headline result. The [design principle](design-principles.md#drug-activity)
also rules out presenting a combined figure as evidence of progress. The distinct
total below is an audit check only.

## Why the old chart was misleading

The stacked chart added counts that overlapped. Its tooltip called the result arrests,
and the text used that sum to calculate the share of each offense. The individual
counts were correct. The overlap varied enough to reverse the direction of a trend.

| Citywide, all hours | Dealing or distribution | Paraphernalia | Other drug offenses | Old sum | Distinct incident IDs |
| --- | ---: | ---: | ---: | ---: | ---: |
| January 2026 | 65 | 359 | 99 | 523 | 469 |
| February 2026 | 26 | 378 | 147 | 551 | 462 |
| October 2026 | 81 | 472 | 212 | 765 | 618 |

From January to February the sum rose by 28 (5.4%) while the number of distinct
incidents fell by 7 (1.5%). In October, 141 IDs appeared in two groups and three
appeared in all three. That added 147 counts, inflating the figure by 23.8%.
The displayed 11% for dealing and 62% for paraphernalia both used 765 as the denominator.

## Counting rule and scope

The [offense filters](../drug/build/signals.py) use SFPD Incident Reports
(`wg3w-h783`). The [query links](../drug/data/provenance.json) show the source
counts before [location checks](../README.md#how-reports-are-assigned-to-police-districts).
Select initial reports in the Drug Offense category with resolution
`Cite or Arrest Adult`. Group by incident month using `incident_datetime`.
Count each `incident_id` once within each matching offense group. To reproduce
the audit, take the union of the three sets of IDs after district assignment,
excluding records without an assigned district. The resolution combines citations
and arrests and cannot establish whether someone was detained.

The [dashboard](../drug/index.html#offense-history) uses the same dates and scale
for all three charts. Each shows the selected area's latest settled month and
the same month a year earlier. The Day and Night controls apply to all three.
The expandable table gives monthly counts with sources and exclusions.
The data build no longer publishes `groups.arrest_mix` or shares based on that sum.
Historical district migration tables still describe the earlier build.

This also addresses the provisional months in this section (D6) and removes the
fixed enforcement narrative from the chart and generated notes (D7). The last
settled month was October 2026 for this snapshot. The [citywide line in the
main chart](citywide-chart-scale.md) has a separate explanation and scale check.

## Verification

- Rebuilt from the same assigned records. All individual monthly, weekly and
  time-of-day counts matched the baseline. No change to headline measures,
  geographic assignments, map inputs or saved views.
- Checked 4,554 table values across 46 months, three offense groups, ten
  districts plus Citywide, and all hours, Day and Night.
- Tested the saved filters with a paraphernalia-only incident and a paraphernalia
  offense added to an existing dealing incident. Only the paraphernalia count
  changed. The [browser regression test](../drug/tests/e2e.spec.js) checks
  that these increases leave the homepage and dashboard headline results unchanged.
- Verified locally with the Drug Activity, homepage and Unhoused browser suites,
  location checks, Drug Activity parity checks and build validation.

## Dealer arrests footnote (D2)

On December 23, 2026, the decision was to keep **Dealer arrests** and explain the
count in a [shared footnote](../shared/measure-notes.js). On the homepage, open
the police district map footnote and select **Dealer arrests**. On Drug Activity,
select **How dealer arrests are counted** below the cards.

The [SFPD data guide](https://sfdigitalservices.gitbook.io/dataset-explainers/sfpd-incident-report-2018-to-present)
defines `Cite or Arrest Adult` for the report as a whole. A report can list several
offenses and involve several people. It contributes at most one incident to the
headline and cannot establish which offense led to each action.

[SFPD General Order 5.06](https://www.sanfranciscopolice.org/your-sfpd/policies/general-orders/5-06)
allows officers to cite and release eligible people at the scene after an arrest.
The order applies to misdemeanors and infractions. The combined field cannot
establish how many people were booked or taken to jail. This clarification leaves
the filters, totals and comparisons unchanged.
