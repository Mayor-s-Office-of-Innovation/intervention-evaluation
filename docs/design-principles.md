# Dashboard design principles

## Drug Activity

**An increase in paraphernalia enforcement alone must never raise a headline count,
improve a performance rating or trigger a favorable indicator.**

The dashboard tracks two goals separately. Fewer community reports of drug activity
are desirable. More enforcement directed at dealing or distribution is also a goal.
An increase in enforcement alone cannot establish that street conditions improved.

### What counts toward the enforcement goal

On the homepage and the Drug Activity dashboard, count each qualifying incident ID
once when it includes a dealing or distribution offense. Paraphernalia and simple
possession alone do not qualify. If the same incident includes dealing and
paraphernalia, the dealing offense qualifies it and the paraphernalia offense adds
nothing to the headline count.

The [offense filters](../drug/build/signals.py) use the combined `Cite or Arrest Adult`
resolution. The count cannot tell readers how many people were booked, detained or released.

### Where the breakdown belongs

Keep paraphernalia and other drug offenses as neutral context in **Behind the arrest
count**, below the hotspot and recent activity maps. Give those series no desired
direction, success color or performance rating. Do not present a combined enforcement
total as evidence of progress.

### Review check

Hold community reports and qualifying dealing incidents fixed. Add a paraphernalia-only
incident, then add a paraphernalia offense to an existing dealing incident. In both
cases, the homepage and dashboard headline counts, comparisons and ratings must stay
unchanged. The breakdown may change.

Recorded December 23, 2026. See [Drug Activity decisions D3 and D9](../drug/plan.md#7-decisions-locked).
