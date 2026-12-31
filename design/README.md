# design/

The design language lives in Claude Design. This directory holds the briefs and what came back.

```
design/
  PROMPT-loop-workspace.md        # brief: the one workspace frame for every loop
  PROMPT-rules-view.md            # brief: the rules view and the rule test, for slice 3
  PROMPT-ingestion-quotes.md      # brief: the facts review, the validation check, and the quote steps, for slice 5
  PROMPT-scheme-export-import.md  # brief: the export and import panels, for slice 7
  PROMPT-long-panels.md           # draft brief: one way to navigate a long build, import, or export
  handoff/assist-main-screen/     # what Claude Design returned on 2026-11-25, with the R, C, S, and E artboards that followed
```

Git ignores the handoff zip and the font files. The Graphik fonts are licensed.

## The workspace handoff

Nic ran `PROMPT-loop-workspace.md` on 2026-11-25 and accepted the result.
Read `handoff/assist-main-screen/B02-components.dc.html` first. It lists the components and their states.
`canvas.json` holds the artboard list and the panel behaviour in words.

To view a page, serve the handoff folder with a local web server and open a `.dc.html` file.
To compare an artboard with the V1 panel, run `pnpm designs E03` from `ss-assist-app/`. The picture goes to `designs-out/`. With no argument, the command lists the boards.

| File | Shows |
|---|---|
| `Main` | Empty workspace, six starting points |
| `A02` | Small scheme edit, with save then publish |
| `A03`, `A04` | Large scheme build: in progress, then ready |
| `A05` | Rules update |
| `A06` | New business from a submission |
| `A07` | Renewal on an open case |
| `A08` | Scheme copy between environments. `E01` to `E19b` replace it. |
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
| `C01` | Find, the case records of the open scheme |
| `C02` | Find, client name search |
| `C03` | Case open, with its four sources in Context |
| `C04` | Status proposal |
| `C05` | Status proposal on labs, a referred case to On Cover |
| `C06`, `C07` | Status result: done, then held |
| `C08` | Typed request, and a typed "yes" that Assist refuses |
| `C09` | Case open on live |
| `C10a`, `C10b` | Narrow width: C01 and C04 |
| `C11a`, `C11b` | Dark theme: C03 and C04 |
| `S01` | Drop a submission, with the purpose: new business, adjustment, renewal |
| `S02` | Mapping in progress, with the coverage of each unit |
| `S03` | Facts review: summary line, decisions, mapped facts by page |
| `S04` | Every state of the decision row |
| `S05` | Validation Invalid, with each message linked to its row |
| `S06`, `S07` | New business proposal: on dev with no client, and on labs with a client and an agent |
| `S08`, `S09` | Quote result: done with the read-back, then held and failed |
| `S10` | Adjustment on an On Cover case |
| `S11` | Renewal blocked |
| `S12` | PDF converted, and a PDF that cannot convert |
| `S13a`, `S13b` | Facts review and validation on live |
| `S14a`, `S14b` | Narrow width: S03 and S06 |
| `S15a`, `S15b` | Dark theme: S03 and S06 |
| `E01` | Export, before Read, on live |
| `E02` | Export, long read: progress, a 429 wait, and a failed read after the last retry |
| `E03` | Export, plan: the Cut and Bundle cards, with the zip recommended |
| `E04` | Export, large cut: separate files recommended, a lookup in parts, the question set over the limit, unmoved items |
| `E05` | Export, limits: the many-batches note and the bad-limits message |
| `E06` | Export, done, with `summary.md` open |
| `E07` | Import entry and drop on dev, and no import entry on live |
| `E08` | Import, bundle refused: missing file, changed hash, unknown format, incomplete split lookup |
| `E09` | Import, bundle summary: a live bundle loaded on labs |
| `E10` | Mapping review |
| `E11` | Insurer choices: create, pick an existing insurer, map to another insurer on purpose |
| `E12`, `E13` | Import proposal: blocked, then ready |
| `E14`, `E15` | Import result: done, then partial |
| `E16` | Later batch in a new session, and its refusals |
| `E17` | Open question 1: option A in the export panel, option B in the mapping review |
| `E18a`, `E18b` | Narrow width: E03 and E10 |
| `E19a`, `E19b` | Dark theme: E03 and E12 |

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
| Submission drop | empty, file over, refused | file kinds, limit, purpose |
| Decision row | misfit above the threshold, misfit below the threshold, gate, conflict, required with no fact, invalid, accepted, changed by you, keyboard selected | number, kind, label, status, quote, locator, question, form name, control, Clef mark and score, note |
| Fact row | mapped, converted, selected, changed by you | label, quote, locator, question, form name, value, conversion |
| Page group | folded, with a change, not relevant | page, title, count, changed count |
| Summary line | counts as links, accept action | counts |
| Validation status | valid, invalid, not checked, stale, checking | status, time, answer count, invalid question with its message and link |
| Client and agent row | none picked, picked | name, reference, kind, agent id, platform note |
| Attach step | included, left out, uploading, done, failed, outcome unknown, not run | file, size, destination, dependency, visible box |
| Quote result | done, held, failed | case id, record id, status, total premium, referred mark, referral reasons, platform messages |

Also in the artboards: the subject chip, the loop strip, the session chip, the conversation message with its link to a proposal, the composer, the conversation dock, the starting-point card, the dependency review row, the uncovered-items row, the search and filter toolbar, and the sign-in panel.

## The ingestion handoff

Nic ran `PROMPT-ingestion-quotes.md` on 2026-11-27. The S artboards came back in the same project, and B02 gained the slice 5 components.
The designer's note `factsreview` in `canvas.json` gives the layout:

- The facts review is in part 2 Action, in the proposal column. The submission stays open in part 1 Context. Selecting a fact marks its quote in the submission. Every row also carries its own quote.
- The column order: summary line, decisions, mapped facts folded by page, not relevant and replaced, then the validation status. The write steps and Confirm follow in part 3.
- The decisions are numbered D1 to Dn. Two kinds join the misfit, gate, and conflict: "Required", a required question with no fact, and "Invalid", a question that the check names.
- Clef's choice has a dashed outline, "Clef", and its score. The person's choice has a solid outline and a tick. The artboards show a sample threshold of 85%. E3 set the threshold to 80% (Nic, 2026-11-27).
- The review opens only when all units are done.
- The validation check runs by itself after each change, once no decision is open. "Check now anyway" runs it while decisions are open. "Stale" means that an answer changed and the platform did not answer the new check. "Check again" shows only then.
- Below 1100 pixels the conversation goes to the dock. Below 1000 Context goes to its rail, and "shown in the submission" opens it over the review at the marked quote. Below 640 the controls stack.

## The export and import handoff

Nic ran `PROMPT-scheme-export-import.md` on 2026-11-27 and accepted the result. The E artboards came back in the same project.
The designer's note `exportimport` in `canvas.json` gives the layout:

- The import entry is in two places: a starting point "Import a scheme bundle" on the empty workspace, and a control in the subject bar while no scheme is open. Neither shows on live. Export stays on the subject bar of an open scheme.
- The export panel has three cards in the order of the work: Read, Cut, Bundle. Check boxes sit in two or three columns, and the batch plan is a table.
- During the long read, the panel keeps the title, the notes, the version and kinds (off), the progress bar, and the status line. The Cut and Bundle cards show when the read is complete. The person can still read Context and use the conversation.
- Below 1100 pixels the conversation goes to the dock. Below 1000 Context goes to its rail. The plan table scrolls sideways in its box. A mapping row wraps, and its state and controls go under the names.

The designer names four things that the brief does not ask for and that are not drawn: a Stop control for the long read, a time estimate, a warning before the person opens another scheme or closes the tab during the read, and a notice when the read ends while the panel is out of view.

## Where the build differs from the artboards

`DIFFERENCES.md` has the list, with the decision for each difference.

## Sample data

The handoff uses invented people, companies, and references. Emails use `example.com`.
Check the sample names again before any of this text reaches a committed fixture.
