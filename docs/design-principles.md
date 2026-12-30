# Dashboard design principles

## Comparable counts

Use the same measure, dates, district and [location rules](adr/0002-police-districts.md) on the homepage and the matching dashboard. Show the source, date range and exclusions beside each calculation. Preserve filters when sharing a view.

For year-over-year comparisons, match 14 days with the same weekdays 52 weeks earlier. Compare calendar months with the same months a year earlier. If either count is below 20, show both counts. Always show counts for provisional fraud, dog bite and street robbery figures. A zero baseline has no percentage change. Missing history is different from zero. See the [comparison logic](../shared/report-changes.js).

## Police incident reports

**Count each SFPD incident ID once per headline measure.** Explain in a footnote that an incident can involve several offenses. A report listing commercial burglary and commercial robbery adds one to the combined total. Distinct measures can overlap.

Use `incident_id` for the report. A supplement has its own ID even if it shares the original case number (`incident_number`). [Theft](../theft/README.md) includes qualifying supplements. The [dealer arrests measure](../drug/README.md) uses initial reports only.

Check that an additional qualifying offense on a report leaves the headline, comparisons and rating unchanged. Check a supplement separately.

## Drug activity

**An increase in paraphernalia enforcement alone must never raise a headline count, improve a performance rating or trigger a favorable indicator.**

Fewer reports of drug activity and more enforcement directed at dealing are separate goals. Enforcement activity alone cannot establish that street conditions improved. The [adult citation or arrest field](../drug/build/signals.py) cannot tell how many people were booked, detained or released.

Keep paraphernalia and other drug offenses as neutral context in **Behind the arrest count**, below the maps. Give them no desired direction, success color or rating. Test a paraphernalia-only incident and an additional paraphernalia charge on a dealing incident. Neither should affect the headline.

## Dispatch records

A dispatch can originate at the dispatch center or through a 311 referral to the Healthy Streets Operations Center. The record cannot establish which number someone dialed. A request and a dispatch can describe the same situation. Identify the source and count each record by its own ID. [Drug Activity](../drug/README.md) and [Unhoused](../unhoused/README.md) have different rules for linked duplicates.

## Hotspot maps

The [classifier](../shared/classify.js) compares unrounded monthly rates for the selected dates and hours. A block needs at least six reports across both periods. The monthly thresholds are 2 for drug dispatch records, 3 for 311 encampment and unhoused reports and 1.25 for unhoused dispatch records.

The benchmark multiplies the block’s earlier rate by the district’s change in rate (later divided by earlier). If the earlier district rate is zero, the multiplier is one.

- **Cooled** requires a previously hot block, a lower local rate and a rate more than 35% below the benchmark.
- **Persistently hot** means the block reaches the threshold in both periods and fails the cooling test.
- **Newly emerged** means the block crosses the threshold from below and exceeds the benchmark by more than 35%.

Compare complete periods in the popup. A rise in the last month can coexist with a lower average for the period. The benchmark describes observed district activity and makes no prediction.
