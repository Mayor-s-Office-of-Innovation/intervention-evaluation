# Accessibility review

Start with the task a person needs to finish. On December 30, 2026 the photo widget scored 100 in Lighthouse, but a keyboard user could not reach **Choose photos**. Keep a keyboard and screen reader check in the review even when the automated job passes.

## Run the review

Use Node 24. After `npm ci` and `npx playwright install chromium`, run from the repository root.

```sh
npm run test:a11y
npm run test:a11y -- --page stops
npm run test:a11y -- --tool lighthouse
npm run test:a11y -- --tool ramp --rampDir ../ramp-check
```

The first command matches the [pull request workflow](../.github/workflows/accessibility.yml). Use the other commands for focused checks. The last command uses an existing, installed local checkout. By default the lockfile pins [ramp-check at 455b72e](https://github.com/Mayor-s-Office-of-Innovation/ramp-check/tree/455b72e58d4a80ec73302e3dc202b788ddf4c501). An experimental checkout can also have a different axe version.

- Read the GitHub job summary or `a11y-report/summary.md` locally. Single-tool runs write `lighthouse.md` or `ramp.md`. Each run updates only the requested pages. Check for incomplete rows before using older files in that folder.
- Open the local Lighthouse HTML for a page, device and theme. In the matching JSON, `audits[rule].details.items` includes the failing nodes, including rules hidden in the HTML. In ramp-check JSON, look at the finding's target, message and evidence. Keep raw reports local because they can contain page content and URLs.
- **Lighthouse** runs the entire accessibility category in mobile and desktop Chromium, in light and dark mode. Version 13.9.1 returns 67 automated checks plus 10 manual prompts per navigation. A rule can pass, fail or be inapplicable. [The score omits some checks](https://developer.chrome.com/docs/lighthouse/accessibility/scoring).
- **ramp-check** uses WCAG 2.2 AA for triage. It runs axe, keyboard, reduced motion, 320 px reflow, text spacing, text resizing and reading level in both themes. A full run also compares page titles and navigation. Findings are advisory, including findings marked blocking inside ramp-check. Reproduce them before filing issues.

### What fails the pull request check

The [baseline](a11y/lighthouse-baseline.json) is empty. Missing entries allow zero failures. The job fails on a failed page load, an incomplete audit, a scanner error or a failing Lighthouse rule, including unscored rules. The Web Awesome assets and Leaflet must load for an accurate run.

The Playwright assertions in [the review script](accessibility.mjs) also fail the job when a tested interaction breaks. They check focus through the district picker and editor, the stop suggestion state, opening and closing hotspot details, leaving a native date field, removing a selected lever, and opening the photo chooser with Enter and Space. The deployment browser suites compare monthly data tables with the source series. The accessibility job runs separately from publishing.

### Scope and latest results

The [page list and fixtures](a11y/pages.mjs) start a temporary server on a free loopback port. The browser loads local data, Web Awesome, Font Awesome and Leaflet. It blocks writes, map tiles and other remote requests, and supplies synthetic Worker and recent-activity responses. The tests scroll to lazy maps before scanning. Use a network connection for the static dependencies.

The local review covered the homepage, Drug Activity, Unhoused, Theft, Muni stops, the intervention form, 911 response times and the photo widget. All 32 Lighthouse runs scored 100 with no failing automated rules. Inapplicable checks and manual prompts remain separate. The default district is Northern. The photo fixture uses the Worker's actual HTML with a sample record. No real file is selected.

Other districts, live analysis results, the authenticated upload flow, imagery and external sites such as Power BI need separate review. Before testing any actual save or upload, [connect both Workers to local storage](../photo-upload-worker/README.md#local-dev).

## Reproducing ramp-check findings

The original review used ramp-check `8070f17`. The current pin includes the scanner fixes below. To compare versions, point `--rampDir` at an installed checkout of the version under review. Use the same browser and fixtures and run the entire set for navigation comparisons. Each scan replaces the corresponding JSON files. Keep the first report separately if needed. These results are from Chromium 148.0.7778.96 in both themes.

```sh
npm run test:a11y -- --tool ramp
npm run test:a11y -- --tool ramp --rampDir ../ramp-check
```

- **Start date**. Inspect `keyboard-trap` in `a11y-report/hypothesis-light.json` or `hypothesis-dark.json`. On `/hypothesis/`, Tab from District. The month, day, year and calendar button all expose `wa-input#in-when >>> input#input` to the scanner. The next Tab reaches Levers. Shift+Tab returns through the four positions to District. The original scanner stopped after two repeated observations of the same focused input. The newer scanner gives segmented controls time to exit and extends the overall budget for forms with many dates. A field that actually swallows Tab must still fail.
- **Local navigation**. Inspect `a11y-report/consistency.json`. The original `inconsistent-navigation` compared the first navigation landmark on `/drug/` with the first one on `/unhoused/`. Both are named “Report counts and sources” inside main content. Drug links to `#counts-dispatch` and `#counts-dealer`. Unhoused links to `#counts-311` and `#counts-911`. Verify each link opens its matching section. These are page-specific tables of contents. The updated scanner skips them when choosing a site menu. Keep checking the relative order of any shared navigation.
- **Text resizing**. An immediate measurement during a CSS transition can report `text-resize-locked`. At 200% root font size the Unhoused time filters grew from 11.52 to 23.04 px and the Theft presets from 12.48 to 24.96 px after the transition. In contrast, Drug's map scale and north label remained at 11 px until their styles changed. The updated scanner finishes the font-size transitions it triggers. The controls now transition colors only.
- **Focus visibility**. Tab to Levers and Submit intervention. Check the entire visible outline in each theme. In the Web Awesome select, an invisible input delegates the visible indicator to the widget. The Submit button renders its own label through a slot. The updated scanner follows the slot and checks the visible host when it has evidence of a delegated focus indicator. A separate overlay covering a control still warrants a finding.
- **Remove a lever**. The updated scanner still reports `keyboard-unreachable` for `wa-select#in-expect >>> wa-tag >>> wa-button.remove >>> button.button.has-label`. Tab skips this icon. On the default form, focus Levers, press Space to open the list, then Enter to deselect the checked option and Escape to close. The browser test verifies the selection is empty. Confirm with a screen reader that the selected state and removal are announced. Keep this warning available for review.
- **Enhanced contrast**. `color-contrast-enhanced` tests the stricter AAA threshold. The AA contrast audit and these advisory findings are separate. Review the specific foreground and background colors before changing a token.

## Manual review checklist

Repeat the relevant tasks at 200% zoom and at 320 CSS pixels with VoiceOver in Safari or NVDA in Firefox. Record browser, assistive technology, steps and outcome in the PR. Automated checks cannot confirm announcements or complete these ten Lighthouse prompts.

| Manual prompt | Retest |
| --- | --- |
| Focusable controls | Reach Choose photos, open the picker with Enter and Space, cancel and verify focus returns without an upload. |
| Interactive affordances | Check visible focus on the selected metric, map, tilt slider and hour buttons. Open Monthly data and compare actual district and citywide values. |
| Logical Tab order | Tab once into the district list. Try Left, Right, Home and End. Tab should continue into the active district. |
| Visual and DOM order | At narrow widths, read the hour rows in time order. Check chart labels, street names and table scrolling at zoom. |
| Focus traps | Leave the date field in both directions. Open a hotspot using Browse hotspots and View on map, inspect its report details and close it with Escape. |
| Managed focus | Open Edit, check the title receives focus, and return to Edit with Cancel or Escape. Test Custom dates without dragging. |
| Landmarks | Locate main content and distinguish the Hotspots and Most recent activity search regions. |
| Hidden content | Collapse Monthly data and dismiss stop suggestions. Check that their contents leave the reading order. |
| Custom labels | Check that the 12 months sort button and direction are announced and chart filter selections are clear. |
| Custom roles | Type “Turk Jones” into Find a stop. Check Down, Up, Enter and Escape, including the active option announcement. |
