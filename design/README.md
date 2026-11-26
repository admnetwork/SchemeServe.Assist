# design/

The design language lives in Claude Design. This directory holds the briefs and what came back.

```
design/
  PROMPT-loop-workspace.md        # brief: the one workspace frame for every loop
  PROMPT-rules-view.md            # brief: the rules view and the rule test, for slice 3
  handoff/assist-main-screen/     # what Claude Design returned on 2026-11-25, with the R artboards of 2026-11-26
```

Git ignores the handoff zip and the font files. The Graphik fonts are licensed.

## The workspace handoff

Nic ran `PROMPT-loop-workspace.md` on 2026-11-25 and accepted the result.
Read `handoff/assist-main-screen/B02-components.dc.html` first. It lists the components and their states.
`canvas.json` holds the artboard list and the panel behaviour in words.

To view a page, serve the handoff folder with a local web server and open a `.dc.html` file.

| File | Shows |
|---|---|
| `Main` | Empty workspace, six starting points |
| `A02` | Small scheme edit, with save then publish |
| `A03`, `A04` | Large scheme build: in progress, then ready |
| `A05` | Rules update |
| `A06` | New business from a submission |
| `A07` | Renewal on an open case |
| `A08` | Scheme copy between environments |
| `A09`, `A10` | Partial failure, then result and read-back |
| `A11` | Live, read only |
| `A12a`, `A12b` | Narrow width inside a host page |
| `A13a`, `A13b` | Dark theme |
| `B01` | Sign-in panel |
| `B02` | Components and states |
| `R01` | Rules view, grouped by status, in run order |
| `R02` | Rules view, searched, one rule open |
| `R03` | Rules view, the warnings of the six checks |
| `R04` | Rules view, grouped by insurer, with switched-off rules and a condition with no wording |
| `R05` | Rule test, stopped at a question |
| `R06` | Rule test, trace and combined result |
| `R07` | Rule test of a switched-off rule |
| `R08` | Rules view on live |
| `R09a`, `R09b` | Narrow width: R02 and R06 |
| `R10a`, `R10b` | Dark theme: R02 and R06 |

## The rules handoff

Nic ran `PROMPT-rules-view.md` on 2026-11-26. The R artboards came back in the same project, and B02 gained the rules components.
The designer's note in `canvas.json` gives the layout:

- The rules view takes the proposal column when no proposal is open. Context stays at 400 and lists the sources only.
- The column has three tabs: Rules, Warnings, Test on a case. The header says "no proposal open". Parts 2, 3, and 4 do not show.
- When a proposal opens, as in `A05`, the rules go back to being a source in Context.
- Below 1000 pixels, with the rules view or the test open, Context collapses to its rail first.
- A rule row never drops a selector at any width. It wraps.

## The frame

- **Top bar.** Product name, environment tag in mono, a History button, account, user.
- **Subject bar.** Chips for a scheme, a case, or both, with "Open or find".
- **Three panels.** Conversation 340, Context 400, Proposal takes the rest. Minimums are 300, 320, and 480.
- **Collapse order.** Below 1100 the conversation becomes a dock that keeps the composer. Below 800 the context unpins and stacks above the action. Below 640 before and after stack. The proposal never collapses.
- **Proposal header.** A numbered title, a "This session" strip of earlier proposals, and "The loop" strip: Load, Act, Apply.
- **Four numbered parts.** 1 Context is the side panel. 2 Action, 3 Change, and 4 Result stack in the proposal column.
- **Confirm.** A box at the end of part 3. Its button names the count and the environment: "Confirm 2 changes on dev". Under it: "A typed reply never confirms. This button is the only thing that writes."
- **Publish.** In the same box for scheme work: "Step 1 of 2: save", then "Step 2 of 2: publish".
- **Live.** The tag reads "LIVE, read only". Part 3 reads "No change can be signed off here".

## Components

These become the React components. The fields become the shape of a proposal.

| Component | States | Fields |
|---|---|---|
| Source row | closed, open, read only, not read | name, environment, id, time read, size as counts, body by kind |
| Evidence row | mapped, not mapped, needs clarification, not relevant, replaced | quoted source, locator, target, value, conversion, note |
| Progress part | waiting, running, done, failed, needs repair | number, title, reason |
| Method badge | code, model | model name, task, duration |
| Question card | open, answered | question, answer buttons |
| Issue row | blocks sign-off | title, reason |
| Change row | included, left out, depends, commented, with result | number, operation, target, destination, before, after, pills, dependency, comment |
| Group row | to review, accepted, left out, running, waiting, in repair | title, counts, actions |
| Consequences block | will run, may run | kind, name, recipient, reason |
| Confirm box | enabled, blocked with reason, confirmed | count, environment, publish step |
| Result pill | done, failed, held, not run, outcome unknown | new id, platform message, Check |
| Read-back table | matches, differs | field, intended, read back |
| Banner | stop, unknown outcome, read only, all done | message |

Also in the artboards: the subject chip, the loop strip, the session chip, the conversation message with its link to a proposal, the composer, the conversation dock, the starting-point card, the dependency review row, the uncovered-items row, the search and filter toolbar, and the sign-in panel.

## Where the build differs from the artboards

The artboards are right about layout and components. Some of their sample content shows things that the platform cannot do.
The build follows the rules in `docs/rewrite-brief.md` in these places.

| Artboard | Shows | Build |
|---|---|---|
| `A05` | Rules removed, and existing rules changed in place. | The API cannot delete a rule or save its filing fields. Show create, and edits to condition and action rows only. A new rule can take a priority at create. |
| `A05` | Selectors named A to D. | The real selectors: insurer, record type, status. |
| `A06`, `A07` | A premium from a dry run "on the platform" before the quote exists. | The platform returns no premium before create. Show valid or not valid, and "Premium after create". |
| `A06` | A status named "Quoted". | Use real statuses: Quotation, User Saved, Pending, On Cover, Invited. |
| `A07`, `B02` | Consequences marked "will run". | The list comes from Assist's rule test. Mark it as Assist's reading. Keep "may run" for what the test cannot evaluate. |
| `A09` | Change 3 ran after change 2 had no answer. | Stop at an unknown outcome. Check it before any later change runs. |
| `A03`, `A09` | "Held" used for two things. | Held means the platform accepted the step and the record is not in the intended state. A change that was left out shows "Not run". |
| `A03` | A group marked "accepted". | A review mark only. It does not gate Confirm. |
| All | Fonts from Google, and the model name `ss-assist-large-2`. | Load fonts as the other SchemeServe apps do. Show the real model id. |
| `A13a`, `A13b` | Dark theme by swapped values and some fixed colours. | Use semantic colour tokens from the start, so dark is a token set and not a second stylesheet. |
| Several | Ids in titles and buttons in the text font. | Ids are in mono everywhere. |
| `R01` to `R10b` | Ids in the form `SCH-19644` and `CAS-790312`. | Show the number, as slice 1 does. |
| `R02`, `R06` | Rule summaries with question words, such as "buildings sum insured". No question set among the sources. | The words come from the question text. So the question set is a source in Context. When code cannot find the text, it uses the form name. |
| `R02`, `R04` | "Fires when both conditions are true." | Core stores no AND or OR between conditions. All conditions true is Assist's assumption. The slice 3 spec decides how the view says so. |
| `R02` | A `Refer` action with its message only. | A `Refer` also has an `AuthLevel` parameter on 762 of 762 uses (query D). Show it. |
| None | A deleted condition under a live rule. | Query D found one on dev. The list route returns it. The slice 3 spec decides how Assist finds and ignores it. |

Not drawn, so the first spec that needs each must decide it: History opened, Publish enabled and its result, a stopped build and its resume.

## Sample data

The handoff uses invented people, companies, and references. Emails use `example.com`.
Check the sample names again before any of this text reaches a committed fixture.
