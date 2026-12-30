# Dashboard handoff · December 24, 2026

**[The December 24 release is live](https://mayor-s-office-of-innovation.github.io/intervention-evaluation/).** The Worker and Pages deployment finished. A subsequent [report loading fix](dashboard-bug-fixes-2026-12-24.md#report-loading-after-deployment) was tested locally after publication. Check whether it has reached `main` before preparing another release.

## First check next session

Check the working tree for pending changes and compare with the latest `origin/main`. The release went through `newdistricts` and then `districtpatch`. For the follow-up, verify that the intervention page requests the same version of the entry script, query definitions, data loader and chart code. Reopen the 24th Street BART report and confirm all nine measures load. This patch only affects the static site. It requires no Worker deployment or saved-record changes.

## Where to resume

1. **Ask SF311 about duplicate encampment cases.** In the [daily public counts for March 12–25, 2025](https://data.sf.gov/resource/vw6y-z8j6.json?%24query=SELECT+date_trunc_ymd%28requested_datetime%29+AS+day%2C+count%28*%29+AS+requests%2C+count%28*%29+FILTER+%28WHERE+agency_responsible+IN+%28%27Duplicate+Case+Hold%27%2C%27Duplicate+Case+Hold+Queue%27%29%29+AS+holds+WHERE+service_name+%3D+%27Encampment%27+AND+requested_datetime+%3E%3D+%272025-03-12%27+AND+requested_datetime+%3C+%272025-03-26%27+GROUP+BY+day+ORDER+BY+day), the two Responsible Agency values `Duplicate Case Hold` and `Duplicate Case Hold Queue` disappear on March 19. The field shows the published assignment at query time. It cannot establish when a case closed or whether it was a duplicate at intake. Ask whether these cases still receive separate public IDs and which fields identify them now. Leave the filter off the dashboard until a comparable rule is known. Also clarify what the reporting channels “Integrated Agency” and “Test” represent.
2. **Consult intervention users and subject experts before changing the analysis.** Keep the existing measures, automatic start of the Before period, pooling across measures and 90-day fallback. No saved records were migrated. All remaining intervention review findings are on hold, including Theft definitions, small counts, legacy links, labels and map interactions.
3. **Review the next refresh separately.** Check the [weekly refresh](../.github/workflows/refresh-data.yml) and [nightly source checks](../.github/workflows/trace.yml). The December 24 trace flagged six one-report revisions to older SFPD counts. [Revision warnings](theft-report-revisions.md) are distinct from a failed fresh build, which requires exact reconciliation.

### Why the Unhoused decision is on hold

The dashboard and the combined intervention measure use different source categories. The December 24 replay tested adding homelessness-related 311 General Requests and removing Blocked Sidewalk dispatches. It held the saved pins, radii and intervention dates fixed.

Through December 23, two of six comparisons moved from a small decline to a small increase. Adding the General Requests explained both reversals. The automatic Before dates stayed the same in all six cases. These are changes in reports per day under a proposed definition. They cannot establish an intervention’s effect.

Ask which requests represent street conditions, whether existing evaluations should retain their original definition and what a shared link should reopen. Use the separate December 24 review packet (`unhoused-intervention-review-2026-12-24`) for the frozen comparisons. Keep any fresh replay separate and record the decision before implementation.

## Scope of the release

- [District assignment](../README.md#how-reports-are-assigned-to-police-districts) uses the October 2026 map for all years. New intervention pins use the same boundaries. Radius analysis can cross district lines.
- The [corrections log](dashboard-bug-fixes-2026-12-24.md) covers counting, comparisons, shared links, footnotes, Muni and accessibility. The [311 drug activity map](public-drug-activity.md) remains separate from dispatch and arrest counts.
- The final pass left out extra 311 drug map labels, changes to unnamed Theft intersections, remaining copy edits and OKR goal title changes. These are optional follow-ups. The homepage tagline, reporting-channel treatment and combined dashboard 311 comparison stay as agreed.

## Release record

[PR #84](https://github.com/Mayor-s-Office-of-Innovation/intervention-evaluation/pull/84) merged the dashboard changes. The [first Pages run](https://github.com/Mayor-s-Office-of-Innovation/intervention-evaluation/actions/runs/51667168810) stopped before publishing because the Playwright image lacked the OpenSSL version required by Python. [PR #85](https://github.com/Mayor-s-Office-of-Innovation/intervention-evaluation/pull/85) moved validation to the Ubuntu runner. The [Pages workflow](../.github/workflows/deploy.yml) requires both validation and browser tests to pass.

The [successful deployment](https://github.com/Mayor-s-Office-of-Innovation/intervention-evaluation/actions/runs/51668046176) published `5a72dc5`. The release checks covered 22 JavaScript tests, 3 Python tests, 114 browser tests, build and location checks, hotspot classification and staged files. Nine production files matched the staged copies byte for byte, including the homepage and district map. Worker save tests used in-memory storage. See the [Worker deployment guide](../interventions-api/README.md#deploy) for future updates.
