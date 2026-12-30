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

The first command matches the [pull request workflow](../.github/workflows/accessibility.yml). Use the other commands for focused checks. The last command uses an existing, installed local checkout. By default the lockfile pins [ramp-check at 8070f17](https://github.com/Mayor-s-Office-of-Innovation/ramp-check/tree/8070f17598a118c19392f9ce95fbb28238967db8). An experimental checkout can also have a different axe version.

- Read the GitHub job summary or `a11y-report/summary.md` locally. Single-tool runs write `lighthouse.md` or `ramp.md`. Each run updates only the requested pages. Check for incomplete rows before using older files in that folder.
- Open the local Lighthouse HTML for a page, device and theme. In the matching JSON, `audits[rule].details.items` includes the failing nodes, including rules hidden in the HTML. In ramp-check JSON, look at the finding's target, message and evidence. Keep raw reports local because they can contain page content and URLs.
- **Lighthouse** runs the entire accessibility category in mobile and desktop Chromium, in light and dark mode. Version 13.9.1 returns 67 automated checks plus 10 manual prompts per navigation. A rule can pass, fail or be inapplicable. [The score omits some checks](https://developer.chrome.com/docs/lighthouse/accessibility/scoring).
- **ramp-check** uses WCAG 2.2 AA for triage. It runs axe, keyboard, reduced motion, 320 px reflow, text spacing, text resizing and reading level in both themes. A full run also compares page titles and navigation. Extra checks exercise the district picker, inline editor, stop suggestions and photo picker. Findings are advisory, including findings marked blocking inside ramp-check. Reproduce them before filing issues.

### What fails the pull request check

A missing audit, scanner error, failed page load, newly failing Lighthouse rule or increase in affected elements for a rule fails the job. The [baseline](a11y/lighthouse-baseline.json) records observed counts per page, device and theme. Missing entries mean zero. Lower counts after verifying a fix. Explain any proposed increase with the affected control, evidence and follow-up in the PR. A fix and a new defect in the same rule can cancel out in a count, so inspect changed controls too. The job runs separately from publishing.

### Scope

The [page list and fixtures](a11y/pages.mjs) start a temporary server on a free loopback port. The browser loads local data, Web Awesome, Font Awesome and Leaflet. It blocks writes, map tiles and other remote requests, and supplies synthetic Worker and recent-activity responses. The tests scroll to lazy maps before scanning. Use a network connection for the static dependencies.

The dashboard sample uses Northern. The homepage editor and Muni stop suggestion list get extra axe scans. The photo widget uses the Worker’s HTML with a local example. The [districts prototype](../districts/README.md) is outside the published site and the routine check. The OKR diagram still ships even though it has no incoming dashboard link.

Other districts, live analysis results, the authenticated upload flow, imagery and external sites such as Power BI need separate review. Before testing any actual save or upload, [connect both Workers to local storage](../photo-upload-worker/README.md#local-dev).

## Initial findings

These are the final local Chromium scores with a populated recent activity chart. Both themes gave the same scores, though the affected elements differed. An earlier pass with an empty chart also flagged a Leaflet attribution link, bringing mobile scores down to 90 for Drug Activity and 89 for Unhoused.

| Page argument | Mobile | Desktop | What to check first |
| --- | ---: | ---: | --- |
| home | 96 | 96 | District and editor focus, contrast, empty actions header |
| drug | 93 | 97 | Hour buttons, map and chart details, contrast and keyboard focus |
| unhoused | 93 | 96 | Hour buttons, map and chart details, contrast |
| theft | 95 | 95 | Heading order, badges and clipped street names |
| stops | 92 | 96 | Search suggestions, sort button name, checkbox spacing |
| hypothesis | 96 | 96 | Search and submit contrast, validation and date entry |
| okr-map | 96 | 96 | Goal labels and connecting lines |
| photos | 100 | 100 | Keyboard access to the file picker |

### Fix first

1. **Photo upload**. Tab skips the visible label and reaches the caption. The [file input](../photo-upload-worker/src/widget.js) is hidden. Use a keyboard-focusable native file control with a visible focus indicator or a real button. Verify Enter and Space open the chooser, Escape returns focus and no photo is sent on cancel.
2. **Homepage**. In [the district picker and editor](../js/app.js), choose Mission with Enter, then return to Northern and open Edit on a saved record. Each re-render sends focus to the body. Arrow keys do not move between the declared tabs. Preserve focus, move into the editor on open and return to Edit on cancel. Use the [tabs pattern](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/) or a labeled group of ordinary filter buttons. Give the blank table header an accessible name.
3. **Stop search**. Type “Turk Jones” and press Down. [The options](../stops/js/app.js) change visually but have no listbox parent. The input does not expose its expanded state or active option. Follow the [combobox pattern](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/). Verify announcements, Enter to select and Escape to close. Include the visible “12 mo” in the accessible sort button name. Lighthouse reported this even though it carries zero weight.
4. **Data access**. [Monthly chart values](../shared/chart.js) appear on pointer hover. The [default hotspot circles](../shared/transition-map.js) open details on click and are outside the Tab order. Cross-street search helps when you already know the intersection. Provide a keyboard-operable list or table so readers can discover the locations and compare exact monthly counts. Retain the custom date controls as an alternative to dragging.

### Shared visual issues

- Contrast failed on every Pages route. The small blue homepage header text measured 3.99 to 1 and the white [Search text on blue](../shared/map-search.css) measured 3.67 to 1 on Drug Activity. Both needed 4.5 to 1. Review muted text, metric badges and links in each theme. Underline Leaflet attribution links where they blend into nearby text.
- All 24 [hour buttons](../shared/recent-activity.js) on each recent-activity chart measured about 12 px wide on mobile. Provide larger or sufficiently separated targets, or an equivalent time selector. Lighthouse also flagged six Muni checkboxes. Check the whole clickable label before classifying those. See [WCAG target sizing and exceptions](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html).
- In [Theft](../theft/js/app.js), the first scorecard skips from H1 to H3. Ramp-check also flagged a street name clipped with increased text spacing. Verify the full name stays available at zoom.
- The selected [Drug Activity metric](../drug/styles.css) has the same orange outline before and after Tab. Add a distinct focus indicator. Check the map tilt slider visually. Homepage arrow transitions still run under reduced motion.

### Lighthouse manual review

These observations come from keyboard input, narrow viewport screenshots, markup and the Chromium accessibility tree. Screen reader testing remains open. Repeat the relevant tasks in both themes at 200% zoom and at 320 CSS pixels, with VoiceOver in Safari or NVDA in Firefox. Record the browser, assistive technology, steps and outcome in the PR.

| Manual prompt | Evidence and retest |
| --- | --- |
| Focusable controls | The photo picker was skipped. Check every visible action from the keyboard. |
| Interactive affordances | The selected metric lacked a distinct focus cue. Check map dots and chart controls without relying on hover. |
| Logical Tab order | The homepage visits all eleven tabs. Verify one predictable route through the district picker and editor. |
| Visual and DOM order | The narrow homepage presented the picker before the cards. All eight samples fit 320 px without page-level overflow. Review the two columns of the OKR diagram and table scrolling at zoom. |
| Focus traps | Ramp-check stopped on Start date. Four successive positions inside that date control were followed by Levers. Shift+Tab also exited. Treat this as a false positive for this Chromium run. |
| Managed focus | Opening the editor lost focus. The custom period editor focused From and Escape returned to Custom. Submitting an empty intervention focused the title after the alert. |
| Landmarks | Each page exposed one main element. Give the multiple search landmarks on Drug Activity and Unhoused distinct names. |
| Hidden content | Escape removed stop options from the accessible tree. Verify collapsed details and inactive form sections stay out of the reading order. |
| Custom labels | Check the Muni sort label and the names and states of chart filters. Confirm a screen reader announces the selected value. |
| Custom roles | The stop options lacked a listbox parent. Check the district tabs and stop suggestions with arrow keys and a screen reader. |

Ramp-check also compared the two dashboards’ “Report counts and sources” links as global navigation. They are page-specific source links. Their different destinations are expected. Keep this separate from a change to shared navigation.
