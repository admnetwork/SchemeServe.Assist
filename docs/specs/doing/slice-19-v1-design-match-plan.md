---
type: Guide
title: "Plan: Slice 19, V1 matches its designs, with the logic split from the view"
description: Ordered tasks for slice 19 in six phases. First the pictures, the shared parts, and the limits of the modules. Then one phase for each group of panels, with a list of differences, a split, and a match.
tags: [plan, slice-19, design, ui, refactor]
timestamp: 2026-12-30T00:00:00Z
cardLabel: S19
---

# Plan: Slice 19, V1 matches its designs, with the logic split from the view

Status: approved by Nic, 2026-12-30. Spec: [Slice 19](slice-19-v1-design-match.md).

Each phase has the same order: the list of differences, the split, then the match. Nic marks the list before the match starts. A split does not wait for the marks.

- [Phase 1: Shared base](#phase-1-shared-base)
- [Phase 2: Export and import](#phase-2-export-and-import)
- [Phase 3: Submission and quote](#phase-3-submission-and-quote)
- [Phase 4: Build from a specification](#phase-4-build-from-a-specification)
- [Phase 5: Rules, cases, and scheme edit](#phase-5-rules-cases-and-scheme-edit)
- [Phase 6: Panels with no design, and the end check](#phase-6-panels-with-no-design-and-the-end-check)

## Phase 1: Shared base

#### Task 1: Pictures of a design beside our panel

Add `pnpm designs`. It opens an artboard and the V1 panel with a synthetic state in a headless browser, and saves one picture with both.

- [x] `pnpm designs E03` gives one picture with the artboard on the left and our panel on the right.
- [x] It runs offline, uses synthetic data only, and needs less than one minute for ten artboards.
- [x] Git ignores the pictures, and the build does not contain the script or the states.

Status: done on 2026-12-30, and on `main`.

**Dependencies:** none. **Size:** M.

#### Task 2: List the differences of the frame, the export, and the import

Compare the two recordings of 2026-12-30, the pictures of Task 1, and the artboards. Make `design/DIFFERENCES.md`, and move the older list of `design/README.md` to it.

- [x] Each difference names the panel, the artboard, and what differs.
- [x] The list includes the problems of the recordings that no artboard solves.
- [x] Nic marks each row: fix, keep, or V2.

Status: done on 2026-12-30. Nic agreed with each proposal.

**Dependencies:** Task 1. **Size:** S.

#### Task 3: Match the frame and the shared parts

Match the cards, buttons, badges, source rows, spacing, colors, and icons to `Main` and `B02`. Every panel uses these parts.

- [ ] The pictures of `Main` and `B02` agree with the marked list, in light and dark.
- [ ] A panel has no own copy of a shared part that this task changed.
- [ ] Nic looks at three panels in the UI.

**State, 2026-12-30:** built, reviewed, and on `feat/slice-19`. The boxes stay open until the pictures in dark are checked and Nic looks at the panels.

**Dependencies:** Task 1, Task 2. **Size:** M.

#### Task 4: Set the limits of the modules

Add `src/jobs/`, the test for its imports, and `src/jobs/off.ts`. Move the rules for "off" from `LoopWorkspace.tsx` to that module, with no change of behavior.

- [x] The test fails when a job file imports from `src/ui/`.
- [x] The test has the list of panels that are not split yet.
- [x] Each reason for "off" is the same as before, with a test for each one.

Status: done on 2026-12-30, and on `main`.

**Dependencies:** none. **Size:** M.

## Phase 2: Export and import

#### Task 5: Split the export

Move `useExport` and the choices of `ExportPanel.tsx` to `src/jobs/export/`: the version, the kinds, the cut, the picks, the limits, and the shape.

- [x] A test reads, cuts, and downloads a bundle with the hook only.
- [x] The existing export tests pass with the same checks.
- [x] The export is no longer on the list of panels that are not split.
- [x] The endorsement export goes to `src/jobs/export/` too.

Status: done on 2026-12-30, and on `main`.

**Dependencies:** Task 4. **Size:** M.

#### Task 6: Match the export

Match the export panel to `E01` to `E06`, with the marks of Task 2.

- [ ] The pictures of `E01` to `E06`, `E18a`, and `E19a` agree with the marked list.
- [x] A tick in a cut with 600 items takes less than 50 ms of script.
- [ ] Nic exports one scheme on labs.

**State, 2026-12-30:** built, reviewed, and on `feat/slice-19`. The median tick takes about 30 ms, the same as before. The other boxes stay open until Nic looks at the pictures and exports one scheme on labs.

**Dependencies:** Task 3, Task 5. **Size:** M.

#### Task 7: Split the import

Move the load, the target, the mappings, the choices, the edits, and the run of `ImportPanel.tsx` to `src/jobs/import/`.

- [x] A test takes a bundle from load to result with the hook only.
- [x] The choices and the edits stay as before when the person closes and opens the panel.
- [x] The existing import tests pass with the same checks.

Status: done on 2026-12-30, and on `main`.

**Dependencies:** Task 4. **Size:** L.

#### Task 24: Ask before a click leaves work in progress

One small question opens when a click leaves work that the person did not finish. It names the work, and has a button to stay and a button to leave. The panels already report such work with `useUnsent`. The import gets this report too.

- [x] The question opens for `Start`, the product name, and each button of the subject bar.
- [x] It also opens for a change of the scheme or the case.
- [x] It opens for an import, a submission, a build, a read that the person did not download, and a form with typed text. The list below names the cases that do not ask.
- [x] `Escape` and the first button keep the person on the page, with the focus where it was.
- [x] A run in progress keeps its present rule: the buttons that leave are off.
- [x] One part gives the question for every panel, and V2 can use the same answer.

Status: done on 2026-12-30, and on `main`. `src/jobs/leave.ts` decides and gives the words. `src/ui/parts/LeaveBox.tsx` is the box of V1.

Nic made the rule narrower on 2026-12-30. Assist asks only when the work takes more than a few seconds to do again, or when the person typed it. So these five cases do not ask:

- Another status while a status change waits.
- A leave with only a status change that waits.
- Changed choices for answer sets.
- An export with changed choices.
- A file that the person added and did not use. Typed text still asks.

Task 9 closed two small points:

- A second map after a run hides the result. A load of another bundle then names the rating files that the person did not download. It asks one time for each set of files.
- After a refused run, the question does not name a run summary, because there is none.

**Dependencies:** Task 3, Task 7. **Size:** M.

#### Task 8: Match the import entry and the mapping review

Match the drop, the summary, and the mapping review to `E07` to `E11`.

- [ ] The pictures of `E07` to `E11` and `E18b` agree with the marked list.
- [x] The count of open choices goes to each open choice, when Nic marks that row "fix".

**State, 2026-12-30:** on `main`. A separate review found faults in the folds and the short lines, and the branch has the fixes. A bundle with 330 mappings made a picture of 12,413 px before and makes one of 2,000 px now. A choice in it takes about 10 ms of script, and took about 236 ms before. The first box stays open until Nic looks at the pictures.

**Dependencies:** Task 3, Task 7. **Size:** M.

#### Task 9: Match the import proposal, run, and result

Match the proposal, the progress, and the result to `E12` to `E16`.

- [ ] The pictures of `E12` to `E16` and `E19b` agree with the marked list.
- [x] The run shows each step and what is complete.
- [x] Nic imports one bundle on dev.

**State, 2026-12-30:** on `main` since 2026-12-31, with tests. The proposal has the parts Action, Change, and Result. One box names what blocks the import, with the choices of each item. The state, the count, and the percentage of a run come from the results of the steps (`src/jobs/import/run-progress.ts`). The result keeps the step names of its own run when a later batch gives another proposal. P20 stays open, because it changes a write path. The first box stays open until Nic looks at the pictures.

**Dependencies:** Task 8. **Size:** M.

**Checkpoint:** Nic compares the export and the import with the artboards. We adjust the loop before the next phase.

#### Task 25: Show a Markdown file formatted and as source

Nic asked for this on 2026-12-30. The experiment had it (`public/doc.js` and `DocViewer`). Carry over the design, not the code.

Make one shared viewer. It opens a Markdown file that Assist made or read. It has two tabs, `Formatted` and `Source`. Use the safe renderer of the chat. Do not add a dependency.

- [x] `View summary` on the finished export opens `summary.md`. The download does not change.
- [x] Each Markdown file that Assist makes has `View` beside its download. Task 9 added the import result.
- [x] A Markdown file that the person loads also has `View`.
- [x] Raw HTML, an image, and a link show as plain text. The viewer makes no request.
- [x] `Source` shows the exact text of the download. A long text shows its first part, and the viewer says so.
- [x] The viewer stores nothing. It has the Clarity mask. `Escape` closes it, and the focus goes back to its button.

**State, 2026-12-30:** built on `feat/s19-markdown-view`, with tests for each box. Task 9 added `View result` to the import. In a table cell of a file, `<br>` shows as a line end, because the build specification of Assist uses it. All other HTML shows as plain text.

**Dependencies:** Task 6. **Size:** M.

#### Task 26: Show and edit every file type of the experiment

Nic asked for this on 2026-12-30. Bring over all the functions of the viewer of the experiment (`docs/documents-panel.md`, "The viewer"). Port its code where the code still fits, and change it only for our types, our parts, and our safe Markdown renderer (Nic, 2026-12-30). Port its tests too.

| Kind | Shown as | Edit |
|---|---|---|
| Markdown | Formatted and source | Source text |
| CSV | A grid with row numbers and marks on uneven rows | Cells, rows, columns, and header names |
| JSON | Formatted, with parts that fold | None |
| PDF | The pages | None |
| Word and other files | Name, size, and type | None |

One function decides who can edit, from the access group and the place of the file. The default is that `Administrators` and `AdmSuperUsers` can edit (Nic, 2026-12-30). Only these two groups can open Assist. The table can limit a place to `AdmSuperUsers`, or to no one.

- [ ] Each kind opens from each place where Assist makes or loads such a file.
- [x] An edit changes only the copy in the viewer. The download and `Use edits` take the edited text. The viewer never writes to SchemeServe.
- [x] `Use edits` runs the same checks as a new file.
- [x] A close with edits asks first.
- [x] A clean copy of a document stays read only, because an edit can put personal data back.
- [x] One table in the code lists each place, and who can edit there. A test covers each row.
- [x] A CSV above 5,000 rows is read only. A long text shows its first part. The download is always whole.
- [x] A list for Nic names each place, with a proposed answer for who can edit.

**State, 2026-12-31:** built on `feat/s19-file-viewer`, with tests. The first box is open for three reasons:

- The zip of the lookups above 25 MB has no `View`. Assist writes it as a stream.
- The files of "Build a scheme" have the `View` of Task 25 only. They have no `Use edits`, and some loaded files there have no `View`. Another builder had that folder.
- "Sanitise data" shows the text of a PDF or a Word file, and not the original. Assist does not keep the original there.

`pnpm designs` gives a picture of each kind in Chromium, in light and in dark: `ViewMarkdown`, `ViewCsv`, `ViewJson`, `ViewPdf`, and the same names with `Dark`. Assist draws a PDF with pdf.js, because the security policy of the page does not let a frame show a file. When a PDF does not hold its Wingdings font, Assist draws each box that the glyph map knows, ticked or empty. Another sign of that font still shows as a letter.

`Use edits` is on a submission, on a document of "Sanitise data", and on a rating file of an export. A submission with an unread page, or with more than one file, does not have it. The marks of such a submission hold places in the text.

The case gets the original of an edited submission, and not the edits. The proposal says so. Used edits count as work of the person, so a click that drops them asks first. An edit of a CSV changes only the bytes of that cell. A CSV above 100 columns is read only.

**Who can edit in each place.** Nic decided on 2026-12-31 that administrators can edit the summaries, the results, the reports, the notes files, and the lookup copies too. So the default stays. The Context list of templates stays in debug only. The table is `FILE_EDITORS` in `src/domain/office/file-access.ts`. A change is one row.

| Place | Now | Proposal |
|---|---|---|
| Submission, document of "Sanitise data", rating file for an export | Both groups | Both groups |
| Build specification, loaded endorsements | Both groups | Both groups |
| Product specification, list of what the build cannot take | Both groups | Both groups. An edit has no second check for the name of another insurer |
| Exported endorsements, made-up submission, chat report | Both groups | Both groups |
| Rating files after an import | Both groups | Both groups |
| Export summary, build summary, import result | Both groups | No one, because they are records of a run |
| Usage report | Both groups | No one, because it is a record |
| Notes file, copy of the lookup rows | Both groups | No one, because a person restores the rows from them |
| Clean copy | No one | No one |
| Bundle files, import map, Excel tables, original of a submission | No one | No one. The viewer cannot edit these kinds |

**Dependencies:** Task 24, Task 25. **Size:** L.

#### Task 27: View a document template of SchemeServe

Status: done (2026-12-31), on `main`.

Assist makes and loads no QSD or HTML file today. It lists the names of the document templates only. Nic agreed on 2026-12-30 to do this as its own task, after Task 26.

- [x] A template in the list has `View`. Assist reads the file from SchemeServe only at that click.
- [x] A QSD file shows in a frame with no script and no network, and as source. An HTML file shows in the same frame.
- [x] The person can edit the source of a QSD file, with the rules of Task 26. Assist does not write the file to SchemeServe.
- [x] The read of the file is proven from Core, with the file and the line, before the build starts.

**Proof of the read, from Core at `e08358c00`** (`SchemeServe.DocumentTemplatesApi/`):

- `GET /documenttemplates/{id}` gives one template (`Controllers/DocumentTemplateController.cs:75`). It gives 404 for no template, and 403 when the user has no access.
- The answer has `FileUrl` (`Models/DocumentTemplate.cs:152`).
- Core sets `FileUrl` to a signed link, only when the file is in storage (`DAL/DocumentTemplateData.cs:81-85`).
- The types are PDF, DOC, DOCX, and QSD (`Models/DocumentTemplate.cs:44-50`). Core has no HTML type for a template.

The code is `readTemplate` in `src/client/library.ts`, which the export uses too. No real template proved the view yet.

**Where `View` is:** the templates of the export, the picked template of an import, and the two template cards of Context. Those two cards show only in debug (Nic, 2026-12-02). The product specification and the warnings of a scheme edit name templates in their text, and have no `View`.

**The page view** (`src/ui/parts/template-page.ts`):

- Assist makes new HTML from a list of known tags. The list has no link, image, style, or script.
- The frame has an empty `sandbox`, and its own policy refuses each load. The security policy of the page did not change, and it lets the frame show.
- That policy refuses the styles of a template too. So the page shows the words, the tables, and the tokens, but not the look of the document. One line says so.
- Clarity records each attribute that it finds, and does not mask the one that holds the page. So the frame is in a closed shadow root.
- `scripts/template-page.test.mjs` opens a hostile template in Chromium with the real policy.

**Limit:** after a press inside the page, `Escape` does not close the viewer until the focus leaves the frame. `Close` works.

A QSD file that is not UTF-8 is read only. The boards `ViewTemplate`, `ViewTemplateSource`, and `TemplateList` show the result.

**Question for Nic:** must the list of document templates in Context show without debug?

**Dependencies:** Task 26. **Size:** M.

#### Task 28: Leave the rows of a too large lookup to the person

Status: built, on `main` since 2026-12-31. The check by Nic is open.

On 2026-12-31, an import into dev stopped at three lookups of 1.77 to 2.55 million rows. Each create from a file gave a 500 ([R28](/docs/core-issues/r28-large-lookup-fromfile-500.md)), and the question set, the rules, and the ratings did not run. Nic: "drop on an import anything too big that we know is going to 500". The rest of the import must still run, and then Assist must "point out and go, these 3 files need uploading manually, please."

A lookup is too large when its create body is over 25 MB (`LOOKUP_POST_MAX_BYTES` in `src/domain/bundle/large-lookups.ts`). The mapping measures it one time, so the review, the plan, and the run agree. This replaces the file route of slice 10 Task 10 in the import.

- [ ] Assist creates such a lookup empty, with its columns. The rules, the questions, and the ratings get its target id, and each other step runs.
- [ ] Before the run, the review and the proposal name each such lookup, with its rows and size. It is a warning, not a block.
- [ ] The result says "These 3 lookups need a manual upload". Each line gives the name, the id, the expected row count, and what uses it.
- [ ] The lookups are in one place with the rating files. The downloaded result has the same list.
- [ ] The result tells the person to upload one file at a time. After a timeout of the page, the person looks at the row count first.
- [ ] One download has a CSV file for each lookup and a list. Assist makes it at the click, one lookup at a time.
- [ ] A later run with the same import map does not create the lookup again and does not change its rows. The list is there until the target has all of the rows.
- [ ] The list has a matched large lookup too, when its row count differs from the bundle or is not known. It does not have one that the person mapped to another lookup.
- [ ] When the batches of the lookup are not loaded, the list names the batches to load. The manifest gives no size for one lookup. So the list then has only a lookup of the import map with no row, or with an unknown count.
- [ ] Nic uploads one of the CSV files in SchemeServe on dev, and the row count agrees. Until then, Assist says that nobody tested the upload.

**Dependencies:** Task 9. **Size:** M.

#### Task 29: Make a clean answer set for a real scheme

Status: built, on `main` since 2026-12-31. The check by Nic is open.

Nic tried this on an imported scheme on 2026-12-31. The answer maker gave "Not valid" and "Outcome not reached".

- [x] A question with an email and a password gets a made-up email and a made-up password. The page, the document, and the model never get the password.
- [x] A rule that one plain answer stops, such as `Yes` to building works, does not stop a clean set.
- [x] A condition with a `TestValueHidden` value that is the same as its test value is evaluated. A different value is still not evaluated. Evidence: 62 of 62 uses in one real bundle have the same value.
- [x] The set avoids an answer that makes a rule impossible to evaluate, when another valid answer exists.
- [x] "What stopped it" groups the rules by reason, names each rule in words, and starts with what the person can do.
- [ ] Nic makes one clean set for the imported scheme on dev.

**Dependencies:** none. **Size:** L.

#### Task 30: Find a scheme or a case in one place

Status: built, on `main` since 2026-12-31. The check by Nic is open.

Nic asked for this on 2026-12-31. No new design is necessary.

- [x] "Open or find" fills the area below the subject bar, with the search at the front and centre. The other columns come back with their state after a close.
- [x] One search finds a scheme by name or id. It finds a case by case id, case record id, client name, or agent name. A search that SchemeServe has no route for is not offered, and the report says so.
- [x] A result opens the right place. The chat finds the same things.
- [x] A person who can open only a part sees only that part. For now that is each administrator.
- [x] A scheme opens at Published by default (Nic, 2026-12-31). A scheme with no published set opens at Saved, and the page says so. An edit still starts from the saved set.
- [ ] Nic finds one scheme and one case.

**Dependencies:** none. **Size:** M.

## Phase 3: Submission and quote

#### Task 10: List the differences of the submission and the quote

Nic makes no new recording (Nic, 2026-12-30). Use the two submission recordings of 2026-12-30, from 21:54 and 22:50 UTC. They stop before a quote, so use pictures with made-up data for the quote. Add the rows to `design/DIFFERENCES.md`.

- [x] Each of `S01` to `S15b`, `A06`, and `A07` has a check.
- [x] Nic marks each row (2026-12-31).

**Dependencies:** Task 1. **Size:** S.

#### Task 11: Split the submission and the quote

Move `useIngest`, the mapping run, the facts review, and `useQuoteWrite` to `src/jobs/submission/`.

- [x] A test takes a text from the drop to a quote proposal with the hooks only.
- [x] The existing tests pass with the same checks.

Status: built on 2026-12-31. The merge to `main` is open.

**Dependencies:** Task 4. **Size:** L.

#### Task 12: Match the drop, the mapping, and the facts review

Match these views to `S01` to `S05` and `S12`.

- [ ] The pictures of these artboards, `S13a` to `S14a`, and `S15a` agree with the marked list.

Status: built on 2026-12-31. The merge to `main` is open. The pictures of `S01` to `S05`, `S14a`, and `S15a` agree with the marked list. `S12`, `S13a`, and `S13b` have no picture, so the box stays open. `S12` needs a made-up PDF with scanned pages. `S13a` and `S13b` need the read-only login on live.

**Dependencies:** Task 3, Task 10, Task 11. **Size:** M.

#### Task 13: Match the quote, adjustment, and renewal

Match these views to `S06` to `S11`, `A06`, and `A07`.

- [ ] The pictures of these artboards, `S14b`, and `S15b` agree with the marked list.
- [ ] Nic gets one quote on dev.

Status: done, on `main` since 2026-12-31. The views match the rows Q2 to Q9 and Q11 of the marked list. Nic also asked for three changes, and the branch has them:

- A line with `Change` shows for the last answered decision.
- The quotes are more neutral in the dark theme.
- The result shows the case id first.

**Dependencies:** Task 12. **Size:** M.

## Phase 4: Build from a specification

#### Task 14: List the differences of the build

Status: done (2026-12-31). Nic marked the rows of the build.

Nic makes no new recording (Nic, 2026-12-30). Use pictures with made-up data beside the artboards. Mark each row for V1 or for V2.

- [x] The list says which parts of the build have no artboard.
- [x] Nic marks each row.

**Dependencies:** Task 1. **Size:** S.

#### Task 15: Split the build

Move the read, the page plan, the build calls, the choices, and the corrections of the build to `src/jobs/build/`.

- [x] A test takes a specification from the drop to a built bundle with the hooks and a fake model only.
- [x] The existing build tests pass with the same checks.
- [x] A note in the spec lists what the hooks give, as the input for the V2 spec.
- [x] The endorsement load goes to `src/jobs/build/` too.

Status: done (2026-12-31). The review of the rules and the suggested questions stay in `src/ui/build/` for now, because another session changes them. The spec lists these parts under "The hooks of the build".

**Dependencies:** Task 4. **Size:** L.

#### Task 16: Make the marked fixes of the build

Status: built, on `main` since 2026-12-31. The build by Nic is open.

Make only the fixes that Nic marks for V1.

- [ ] Each row with the mark "fix" is complete.
- [x] The person can say "I have compared this page", so a build that they checked can be green (Nic, 2026-12-31).
- [ ] Nic builds from one specification.

The tick covers only the points that a compare can close. A part that the build does not have stays open. So does a suggestion, or a point of the rules, the rates, or the documents. A change of the page removes the tick. Assist keeps the ticks only until the page reloads, the same as the build.

**Dependencies:** Task 3, Task 14, Task 15. **Size:** S.

**Checkpoint:** the logic of the build is ready for V2. The V2 spec can start (Nic, 2026-12-30).

## Phase 5: Rules, cases, and scheme edit

#### Task 17: Add the checklist parts for rules, cases, and scheme edit

Status: done (2026-12-31). Nic marked the rows.

The checklist on Sch-9288 has no part for these panels. Add parts 16 to 18, each with a few steps. Nic makes no new recording (Nic, 2026-12-30). Use pictures of our panels with made-up data, and put the rows in `design/DIFFERENCES.md`.

- [x] Each part uses a dev test scheme or a dev test case for its writes.
- [x] Nic marks each row.

**Dependencies:** Task 1. **Size:** S.

#### Task 18: Split and match the rules view and the rule test

Status: done (2026-12-31).

Move `useRules` and `useRuleTest` to `src/jobs/rules/`. Then match the views to `R01` to `R10b` and `A05`.

- [x] The split and the match are separate commits.
- [x] The pictures agree with the marked list.

**Dependencies:** Task 3, Task 4, Task 17. **Size:** M.

#### Task 19: Split and match the cases

Status: done (2026-12-31).

Move the case search, the open case, and the status change to `src/jobs/case/`. Then match the views to `C01` to `C11b`.

- [x] The split and the match are separate commits.
- [x] The pictures agree with the marked list.
- [x] The reasons that block a status change are in `src/jobs/off.ts`, with a test for each one.

**Dependencies:** Task 3, Task 4, Task 17. **Size:** M.

#### Task 20: Split and match the scheme edit

Status: built, on `main` since 2026-12-31. The save by Nic on dev is open.

Move `useSchemeEdit`, `useOpenScheme`, and `useConfirm` to `src/jobs/scheme/`. Then match the views to `A02`, `A09` to `A12a`, and `A13a`.

- [x] The split and the match are separate commits.
- [x] The pictures agree with the marked list.
- [ ] Nic saves one change on dev.
- [x] The reasons that block the `Confirm` button are in `src/jobs/off.ts`, with a test for each one. Today they are `waitReason` in `LoopWorkspace.tsx`.

**Dependencies:** Task 3, Task 4, Task 17. **Size:** L.

## Phase 6: Panels with no design, and the end check

#### Task 21: Bring the panels with no design in line

Status: done (2026-12-31), on `main` in `ddff99d02`.

Nic records parts 3, 5 to 10, 12, and 15. Use the shared parts in the chat, notes, product specification, tables, made-up submissions, and personal data. Make no new layout.

- [x] Each panel uses the shared cards, buttons, and spacing.
- [x] Each problem of the recordings has a row, with a mark from Nic.
- [x] The reasons that block the chat and the microphone are in `src/jobs/off.ts`, with a test for each one.

**Dependencies:** Task 3. **Size:** L.

#### Task 22: Leave only layout in the workspace

Move the remaining connections of the jobs out of `LoopWorkspace.tsx`.

- [x] The file has no API call, no model call, and no rule for "off". The hooks are in `src/jobs/workspace/`. The spec lists them, and lists what stays in `src/ui/`.
- [ ] The list of panels that are not split has only panels that Nic chose to leave. Today it has the chat, notes, product specification, tables, made-up submissions, personal data, and usage.

**Dependencies:** Task 9, Task 13, Task 16, Task 18, Task 19, Task 20. **Size:** M.

#### Task 23: Run the recorded loop again

Nic records the main parts again on the finished panels.

- [ ] No row with the mark "fix" is open.
- [ ] The spec says what V2 can use, and what V2 must not change.

**Dependencies:** Task 21, Task 22. **Size:** S.
