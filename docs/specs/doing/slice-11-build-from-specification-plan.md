---
cardLabel: S11
type: Guide
title: "Plan: Slice 11, build from specification"
description: Ordered tasks with acceptance criteria and checkpoints for slice 11. The endorsement file and its load come first. Then come the Acturis workbook read, the Acturis build into a slice 7 bundle with coverage, and the bundle compare. The sliced model build from a written specification with the E4 gate comes last.
tags: [plan, slice-11]
timestamp: 2026-12-04T00:00:00Z
---

# Plan: Slice 11, build from specification

Status: approved by Nic, 2026-12-04.
Spec: [Slice 11, build from specification](slice-11-build-from-specification.md). The plan of record is this file. `/build` reads it directly.
Design: no artboards. The endorsement load uses the parts of the import panel and the proposal. After Checkpoint 1, Nic decides whether a Claude Design brief is needed for the build panel and the coverage view.

All commands run in `ss-assist-app/` under Node 22. Each task ends with `pnpm test` and `pnpm build` passing.

## Overview

Slice 11 builds in five phases, in the order of the spec:

1. **Endorsement load.** The endorsement file, its export, its review, and its write. No model.
2. **Acturis read.** The workbook read and the source units. No write.
3. **Acturis build.** The conventions, the built set, coverage, and the hand-over to the slice 7 import.
4. **Compare.** A built bundle against a reference bundle.
5. **Specification build.** E4 first, then the plan call, the page calls, and the build view.

**Start condition.** Build on `main`. Slice 10 and slice 2a can be open at the same time. Slice 10 Task 2 and Task 9 touch the endorsement rows of `mapping.ts` and `import-steps.ts`. Phase 1 of this slice puts its logic in new modules and only reads those files. If both slices change `src/client/library.ts`, the second to merge resolves the conflict.

**Gate before phase 3.** James signs off [his version](slice-11-build-from-specification-james.md) of the spec. James signed off on 2026-12-16, so phase 3 can start. Phases 1 and 2 do not need his answers. Task 8 records the conventions from his answers. Tasks 10 to 13 follow Task 8.

## Facts found while planning

- **No blank set exists in code.** Spec assumption 3 names `src/domain/question-set/blank.ts`, but that file holds only `isBlank` and `hasText`. The test builders copy `test/fixtures/question-sets/valid.json`. So the built set starts from the reference bundle. Its question set gives the fixed pages (open question 5). Its scheme record gives the category, the fields, and the settings. Task 9 and Task 13 do this. The spec changes in Task 24.
- **The import keys the scheme by its source id.** `import-plan.ts:284` and `:323` key the scheme entry of the import map by `manifest.source.schemeId`. `check.ts:153-157` requires an environment name, a scheme id, a scheme name, a question-set version, and a read time. A built bundle has none of these from an environment. Task 9 decides the `origin` shape so that the map key stays unique for each built bundle.
- **`BundleScheme` requires a primary category and the insurers** (`types.ts`, `BundleScheme`). The workbook gives neither. They come from the reference bundle. The person maps the insurers in the slice 7 mapping review, as for any import.
- **Endorsement bodies use a small set of HTML tags.** In the three local labs bundles, 1,187 endorsement bodies hold ten tags and no others. The tags are `strong`, `br`, `li`, `em`, `ol`, `p`, `ul`, `div`, `span`, and `b`. 123 tags have a `style` attribute, and `ol` and `li` have `type`, `start`, and `value`. Markdown cannot hold those attributes, so such an element stays as HTML in the section. A small converter of our own covers this set. No new dependency is needed.
- **The slice 7 endorsement step has the lost-save guard.** `import-steps.ts:794-860` reads the endorsements of the scheme once. It stops on an endorsement of the same identifier and insurer that the map does not hold. After an unknown outcome, it reads again by identifier. Core does not keep identifiers unique. The load uses the same rules in its own step (Task 4).
- **No XML parser runs in all three places.** The browser has `DOMParser`. vitest runs with `environment: "node"`, and the Worker has no `DOMParser`. The workbook read needs only shared strings, inline strings, and cell values. A small reader of the sheet XML in `domain` covers this. No new dependency is needed.
- **The import entry shows only with no scheme open, and never on live** (`LoopWorkspace.tsx:528-540`). "Build from a source" uses the same rule. "Export endorsements" shows on an open scheme on any environment. "Load endorsements" shows on an open scheme on dev, labs, and beta.

## Architecture decisions

- **No new write route.** The endorsement load is a step of its own. It uses the step runner, the pacing, the run lock, and the `Confirm` of slice 7. The Acturis and specification builds give a bundle in memory to the slice 7 import panel.
- **Pure domain.** `src/domain/build/` holds the endorsement file, the workbook read, the source units, the conventions, the build, coverage, and the bundle write. It makes no network call and passes `node-free.test.ts`.
- **Conventions are data, and they are defaults.** Each convention is a `Convention` record with its source. A test fails when a convention has no source. The build takes a `BuildChoices` value: one choice for each group, and an exception for each question that the person changed. The exception wins. With no choices, the build gives the defaults (Nic, 2026-12-16).
- **Each built item names its source units.** Coverage reads these records. It never guesses from names.
- **No new dependency.** The HTML and Markdown converter and the sheet XML reader are our own code. A need for a library is an ask-first item.

## Id switching, for every task

The section [Id switching](slice-7-scheme-export-import-plan.md#id-switching-for-every-task) of the slice 7 plan applies to every task. `/build` puts it in the brief of every implementation and review sub-agent. Slice 11 adds:

1. The endorsement file holds no source id. The insurer is a name. The load maps the name to an insurer of the target scheme from a read in this session.
2. A built bundle holds no id of an environment, apart from the ids that it copies from the reference bundle. Those ids keep their slots as in any export.
3. A test of the load and of the built bundle must fail if a source id reaches a create body.

## Dependency graph

```
Task 1 endorsement file ──> Task 2 export
        └──────────────────> Task 3 load review ──> Task 4 load write
                                                                  Checkpoint 1
Task 5 sheet reader ──> Task 6 source units ──> Task 7 read view
                                                                  Checkpoint 2 + James sign-off
Task 8 reference bundle + conventions (Nic, James)
        │
Task 9 built origin ──> Task 10 pages, questions, types ──> Task 11 repeated parts
                                │                       ──> Task 12 long lists
                                │                       ──> Task 13 triggers + fixed pages
                                └──> Task 14 coverage <── Tasks 10 to 13
                                          └──> Task 25 choices view ──> Task 15 build view + import hand-over
                                                                  Checkpoint 3
Task 16 compare ──> Task 17 compare view
                                                                  Checkpoint 4
Task 18 E4 set + scorer (needs Task 16)
Task 19 specification read ──> Task 20 plan call ──> Task 21 page call ──> Task 22 build view
                                                         └──> Task 26 tables ──> Tasks 27, 28 ──> Task 29 rules (after Task 22) ──> Tasks 30, 31 ──> Task 23 E4 run and gate
                                                                  Checkpoint 5
Task 24 docs
```

Phase 1 and phase 2 do not depend on each other. Task 16 needs only Task 9, so it can start before Task 15.

## Task list

### Phase 1: Endorsement load

#### Task 1: The endorsement file

Status: done. Merged to `main` on 2026-12-04. The local round trip over the labs bundles gave 0 different bodies and 0 failed sections. A section fails on unsafe HTML. Unsafe HTML is script or another unsafe element, or an `on*` attribute. A URL scheme other than http, https, or mailto is unsafe, and so is a tag with no closing `>`. Other unusual tags and attributes are warnings in `unusualHtml`.

**Description:** Pure code in `src/domain/build/endorsements/`. `writeEndorsementFile` turns endorsement records and insurer names into the Markdown file of the spec. The file starts with a header that gives the format name, the version, and the scheme and environment that it came from. Then the file has one section for each endorsement. Each section has the heading `## <identifier>: <title>`, a field list with the type and the insurer by name ("Any insurer" for 0), and the wording. `readEndorsementFile` turns a file into sections. A section that it cannot read is a failed unit with the reason, and the rest of the file still reads. The converter turns HTML into Markdown and back for `p`, `br`, `strong`, `b`, `em`, `ol`, `ul`, and `li`. An element with an attribute, or any other tag, stays as HTML in the section.

**Acceptance criteria:**
- [ ] A file written from a synthetic library reads back to the same identifier, title, type, insurer name, and body. The body compares after whitespace normalisation of the HTML.
- [ ] An `ol` with `type` or `start`, a `span` with `style`, and a `div` stay as HTML and come back the same.
- [ ] A missing heading, a heading with no identifier, or a bad type gives a failed section with the reason. So does an identifier over 25 characters or a title over 4,000. The other sections read.
- [ ] The file holds no `endorsementLibId`, `schemeId`, or `insurerId`.

**Verification:**
- [ ] Unit tests with synthetic bodies that copy the tag shapes of the real bodies.
- [ ] The agent runs a local round trip over the endorsement bodies of the bundles in `inputs/`. It reports only the counts: same, same after normalisation, and different, with the tag of each difference. Nothing from `inputs/` goes in a test or a commit.

**Dependencies:** None.
**Files likely touched:** `src/domain/build/endorsements/file.ts`, `src/domain/build/endorsements/markdown.ts`, their tests.
**Estimated scope:** M.

#### Task 2: Export endorsements

Status: done. Merged to `main` on 2026-12-04. The entry is under the bundle export of the open scheme. It reads through the read queue of the bundle export, so one queue paces both.

**Description:** With a scheme open on any environment, including live, the person chooses "Export endorsements" for the scheme or for one insurer. Assist reads the library with `getEndorsementRecords`, reads the insurer names of the scheme, writes the file with Task 1, and downloads it as `endorsements-<environment>-<scheme id>.md`.

**Acceptance criteria:**
- [ ] The action shows on an open scheme on every environment. It makes reads only.
- [ ] The insurer choice lists "All insurers" and each insurer of the scheme. One insurer gives the endorsements of that insurer and of insurer 0.
- [ ] A failed read shows the reason and downloads nothing. A partial page read is a failure, not a short file.

**Verification:**
- [ ] Component test with a fake `fetch`.
- [ ] Manual check: Nic exports the endorsements of a labs scheme and reads the file in a text editor.

**Dependencies:** Task 1.
**Files likely touched:** `src/ui/build/EndorsementExport.tsx`, the scheme cards or `LoopWorkspace.tsx` for the entry, their tests.
**Estimated scope:** M.

#### Task 3: Load review

Status: done. Merged to `main` on 2026-12-04. Nic decided on 2026-12-04:
- The key of "exists" and of "duplicate in the file" is the identifier plus the target insurer, not the identifier alone.
- While another run is in progress, the entry shows but is off, as "Import a bundle" is.

The load reads through the read queue of the bundle export. `LoadReview.ready` and `toCreate` are the hand-over to Task 4. The wording preview builds React elements from the allowed tags only.

**Description:** With a scheme open on dev, labs, or beta, the person chooses "Load endorsements" and drops a file. Assist reads the file, reads the library and the insurers of the scheme, and shows the list. Each row shows the identifier and the title side by side, then the type and the insurer. Rows are marked: new, exists on the scheme (not built), duplicate in the file (failed), unknown insurer (failed), and unreadable section (failed). The person opens a row to see the wording as it will be saved. The person changes a title, a type, or the insurer, or leaves a row out with a reason. A coverage line gives the count of each state, and the total equals the count of sections. No write.

**Acceptance criteria:**
- [ ] Every section has one state: built (to create), not built with a reason, or failed. The totals match the section count.
- [ ] An insurer name maps only to an insurer of the target scheme, by exact name. "Any insurer" maps to 0. A failed row blocks the `Confirm` until the person fixes it or leaves it out.
- [ ] An automatic endorsement with no manual twin shows a warning where the scheme uses twins.
- [ ] The action does not show on live. It is off while another run is in progress.

**Verification:**
- [ ] Domain tests of the checks and coverage. Component tests of the list and the edits.
- [ ] Manual check: Nic drops the file of Task 2 on a dev scheme and sees the states.

**Note from the Task 1 review:** show each section's `unusualHtml` warnings before `Confirm`. Never render a body with `dangerouslySetInnerHTML` unless it is sanitised. Use `checkIdentifier`, `checkTitle`, and `parseType` from `file.ts` for the person's edits.

**Dependencies:** Task 1.
**Files likely touched:** `src/domain/build/endorsements/load.ts`, `src/domain/build/coverage.ts`, `src/ui/build/EndorsementLoad.tsx`, their tests.
**Estimated scope:** M.

#### Task 4: Load write and read-back

Status: done. Merged to `main` on 2026-12-04. The step reads the library at `Confirm`, after an unknown outcome, and for the read-back. Each read must be complete. A short read stops the step, and Assist keeps nothing from it. An unexpected error keeps the rows locked and hides `Confirm`.

**Description:** The proposal shows one step, "Create N endorsements", with each identifier and title. After `Confirm`, the step runner of slice 7 calls `createEndorsement` for each one, paced as slice 7 paces writes, under the run lock. The lost-save guard of `import-steps.ts:794-860` applies. Read the library once at the start. Stop on an endorsement of the same identifier and insurer that this run did not create. After an unknown outcome, read again by identifier. Then Assist reads the library back and compares the identifier, title, type, and body of each one. The result lists each created id and each failure.

**Acceptance criteria:**
- [ ] Only the `Confirm` starts the write. A typed "yes" does nothing.
- [ ] A create body holds only target ids: the open scheme and the mapped insurer.
- [ ] A failure stops the step with the reason, and lists the endorsements not yet sent.
- [ ] The read-back row of each endorsement shows same or different for each field.

**Verification:**
- [ ] Tests with a fake `fetch` cover success, a 4xx, and a network failure after send. They also cover an endorsement that appears on the scheme during the run.
- [ ] Manual check: Nic loads the file of Task 2 into a new scheme on dev and sees a clean read-back.

**Note from the Task 3 review:** read the library again at `Confirm`, as the lost-save guard does. The review data can be stale.

**Note from the Task 4 review:** the run lock is `assist.endorsement-load.<env>.<schemeId>`. The bundle import uses `assist.import-run.<env>.<bundleId>`. So a load in one tab and an import into the same scheme in another tab do not stop each other. Inside one tab, one run goes at a time. Decide whether both need one lock for each scheme. The load copies the failure text and the not-sent rule of `import-steps.ts`. Move both into one shared module after slice 10 merges. Done on 2026-12-04: `src/ui/step-failure.ts` now holds the failure text and the not-sent rule of the three step runners. The lock question stays open.

**Dependencies:** Task 3.
**Files likely touched:** `src/ui/build/endorsement-steps.ts`, `src/ui/build/EndorsementLoad.tsx`, their tests.
**Estimated scope:** M.

### Checkpoint 1: Endorsement load
- [ ] Tests pass, the build is clean.
- [ ] Success criterion 1 of the spec: Nic exports the endorsements of a scheme and reads the file. He loads it into a new scheme on dev, with a clean read-back.
- [ ] Nic decides whether the build panel needs a Claude Design brief.
- [ ] James tries the load on dev, if he is free.

### Phase 2: Acturis read

#### Task 5: The sheet reader

Status: done. Merged to `main` on 2026-12-04.

**Description:** Pure code in `src/domain/build/xlsx.ts`. It unzips the workbook with `fflate`, reads `workbook.xml` for the sheet names, `sharedStrings.xml` for the strings, and each sheet XML for the rows and cells. It handles shared strings, inline strings, numbers, and empty cells, and keeps leading spaces. Copy the two approved workbooks into `test/fixtures/acturis/`.

**Acceptance criteria:**
- [ ] Both fixtures read: every sheet name, and the row count of each sheet.
- [ ] Leading spaces of a cell are kept, so the nesting can be read.
- [ ] A file that is not a workbook, and a workbook with no "Risk capture" sheet, give a reason, not a throw.
- [ ] No new dependency.

**Verification:**
- [ ] Unit tests with small synthetic sheets, and a fixture test of both workbooks.

**Dependencies:** None.
**Files likely touched:** `src/domain/build/xlsx.ts`, its test, `test/fixtures/acturis/`.
**Estimated scope:** M.

#### Task 6: Source units

Status: done. Merged to `main` on 2026-12-04. A unit id is `<sheet>:<row>`, such as `risk-capture:12`. A row with no question and no type is a part-header unit, not a failed unit.

**Description:** `readActurisWorkbook` turns the sheets into source units. The cover gives the category, the policy type, and the product target. "Risk capture" gives the order of the questions. "Risk capture with answers" gives the answers and the `FOLLOWS` triggers. Each unit is one question row with its part path, depth (six spaces for each step), repeat limits, answer type, answers, and triggers. A row that the read cannot use becomes a failed unit with the reason.

**Acceptance criteria:**
- [ ] Property Owners gives 190 question units from 190 rows and 3,402 answer rows. Commercial Combined gives 338 from 338 and 29,199. Each row is in a unit or a failed unit.
- [ ] Tests cover nesting to depth 3, repeat limits, and every answer type of the spec. Tests also cover a row with no type, and repeated question text in different parts.
- [ ] A question text that occurs in many parts keeps one unit for each row, with its part path.

**Verification:**
- [ ] Unit tests and fixture tests of both workbooks.

**Dependencies:** Task 5.
**Files likely touched:** `src/domain/build/acturis-read.ts`, `src/domain/build/units.ts`, their tests.
**Estimated scope:** M.

#### Task 7: The read view

Status: done. Merged to `main` on 2026-12-04. The "Build from a source" card shows with no scheme open, and not on live. The read stays in the browser.

**Description:** A "Build from a source" start card, with the rule of the import card: no scheme open, not live. The person drops a workbook. The browser reads it with Task 6 and shows the product and the parts as a tree with their repeat limits. It also shows the question count and the answer type of each part, and each failed row with its reason. No write. The Worker never receives the workbook.

**Acceptance criteria:**
- [ ] The view shows the counts of Task 6 for both fixtures.
- [ ] A long list shows its answer count, not every answer.
- [ ] No request leaves the browser during the read.

**Verification:**
- [ ] Component test with the Property Owners fixture.
- [ ] Manual check: Nic drops both workbooks on dev.

**Dependencies:** Task 6.
**Files likely touched:** `src/ui/StartingPoints.tsx`, `src/ui/build/BuildPanel.tsx`, `src/ui/LoopWorkspace.tsx`, their tests.
**Estimated scope:** M.

### Checkpoint 2: Acturis read
- [ ] Tests pass, the build is clean.
- [ ] Success criterion 2 of the spec.
- [x] James has signed off his version (2026-12-16, reported by Nic). Questions 8 and 9 have no recorded answer. Phase 3 does not need them.

### Phase 3: Acturis build

#### Task 8: The reference bundle and the conventions

Status: the conventions are merged to `main` on 2026-12-16. The third acceptance criterion is open.

Nic decided on 2026-12-16 to start from the Newsagents question set that is already in `inputs/`, and to export the full bundle later. The bundle is still necessary before a real import at Task 15. It gives the scheme record: the category, the settings, and the insurers.

[Acturis Conventions](../../acturis-conventions.md) holds the conventions. Nic answered its 13 open questions on 2026-12-16, so no convention waits for an answer. Nic also decided that the conventions are defaults that the person can change. Task 10 takes the choices as an input, and Task 25 shows them.

**Description:** Nic exports the reference scheme of open question 1 with the slice 7 export, and keeps the bundle in `inputs/`. The agent writes `docs/acturis-conventions.md` from James's answers, in our own words, with one entry for each convention and its source. `src/domain/build/conventions.ts` holds the same list as `Convention` records. Only conventions with a source from James, Nic, Ben, or the reference scheme go in. A candidate with no source is an ask-first item.

**Acceptance criteria:**
- [x] Each convention that Tasks 10 to 13 use has an entry in the doc and a record with a source.
- [x] A test fails when a record has an empty source, or a source of "the experiment".
- [ ] The reference bundle is in `inputs/` and not committed.

**Verification:**
- [ ] Unit test of the records. Nic reads the doc.

**Dependencies:** Checkpoint 2.
**Files likely touched:** `docs/acturis-conventions.md`, `src/domain/build/conventions.ts`, its test.
**Estimated scope:** S.

#### Task 9: The origin of a built bundle

Status: done. Merged to `main` on 2026-12-16. A manifest has `source` or `origin`, never both. The scheme key of a built bundle is its own `bundleId`. A built bundle holds the question set and lookups only.

**Description:** Add an `origin` to the manifest for a built bundle. The `origin` holds the kind (`built`), the source file name, its kind (`acturis` or `specification`), the reference bundle id, and the build time. The scheme record, the category, the fields, and the settings come from the reference bundle. Change `checkBundle`, the import plan, and the import panel so that a built bundle loads as an export does. Also make the scheme key of the import map unique for each built bundle. An export keeps its current manifest.

**Acceptance criteria:**
- [ ] A bundle from before this task still passes `checkBundle` and loads.
- [ ] A built bundle passes `checkBundle` and the slice 7 import plan with a fake `fetch`.
- [ ] The import panel shows "Built from <file>" in place of the source environment.
- [ ] Two built bundles of the same workbook never share a map key.

**Verification:**
- [ ] Tests in `check.test.ts`, `manifest.test.ts`, `import-plan.test.ts`, and the import panel tests.

**Dependencies:** Checkpoint 2.
**Files likely touched:** `src/domain/bundle/types.ts`, `manifest.ts`, `check.ts`, `import-plan.ts`, `src/ui/bundle/ImportPanel.tsx`, their tests.
**Estimated scope:** M.

#### Task 10: Pages, questions, and types

Status: done. Merged to `main` on 2026-12-16. With the defaults, Property Owners gives 85 questions on 9 pages from 68 of 190 units. Commercial Combined gives 138 questions on 15 pages from 107 of 338 units. The other units wait for Tasks 11 to 13, or have no question. No test used the real reference bundle. A name depends on the source and the base set only, so a choice renames no question. Names are unique without case, because Core ignores case when it matches answers.

**Description:** `buildFromUnits` makes the built set from the units, the conventions, and the person's choices. Each section becomes a page, by `page-per-section`. A question row becomes a question with a form name that is unique, valid, and not reserved. The answer type maps to a control type by the choice for the question, then the choice for its group, then the default. Yes/No is Text (open question 6). A short drop-down is Text by default, and gets its options when the person chooses a DropDown. `choices.ts` holds the groups with their options and defaults, so that Task 25 can show them. Tasks 11 to 13 add their own groups. A person can also leave out one question, with a reason. Each built item records its source units. Repeated parts, long lists, and triggers are left to Tasks 11 to 13 and show as not built with the reason "next task" until then.

**Acceptance criteria:**
- [x] Every question unit of a part that is not repeated is built, merged, or not built with a reason.
- [x] Every form name passes the slice 1 name checks and the reserved names.
- [x] The built set passes every fail check of slice 1, with the defaults and with each other option.
- [x] With no choices, the build gives the default of each convention. A choice for one question wins over the choice for its group.
- [x] An exception that names an unknown unit, or an option that the question cannot have, is a reported problem. It is never ignored.

**Verification:**
- [x] Unit tests for each convention and each choice. A fixture test of both workbooks.

**Note from the Task 6 review, also for Tasks 11 and 14:** the workbooks repeat whole blocks with the same part and question text. Examples are the partner-name block of Property Owners and the Money part of Commercial Combined. Key every built item on the unit id. Never merge units by part and question text.

**Dependencies:** Task 8, Task 9.
**Files likely touched:** `src/domain/build/acturis-build.ts`, `src/domain/build/choices.ts`, `src/domain/build/names.ts`, their tests.
**Estimated scope:** M.

#### Task 11: Repeated parts

Status: done. Merged to `main` on 2026-12-23. With the defaults, Property Owners gives 87 questions and 355 columns on 11 pages, from 186 of 190 units. The JSON of the set has about 173 KB. Commercial Combined gives 150 questions and 466 columns on 27 pages, from 328 of 338 units, with about 245 KB. The other units are long lists for Task 12, or have no question. The premises MultiPage has 349 columns now. The 370 columns of [Acturis Conventions](../../acturis-conventions.md#facts-about-the-workbooks) include 21 columns of long lists, which Task 12 adds. A repeat inside a nested repeat is a failed unit, because no fixture has one. `BuildChoices.repeats` holds the number for each part, keyed by its first unit.

Nic decided on 2026-12-23 that each MultiPage gets a suggested key question, link text, and system id. `ActurisBuild.parts` gives the three values and marks each one as a suggestion. A column of a nested part always names its part. [Acturis Conventions](../../acturis-conventions.md#pages-and-repeated-parts) gives the rules.

**Description:** A part with a repeat limit above 1 becomes a MultiPage with one column for each question, by the answer to open question 4. A nested part flattens into the columns of its parent, with its path in the column text. A nested repeat gets numbered columns for all its instances. The person can choose fewer instances, or a lower row limit, for each repeated part. The build records the repeat limit. The set size is measured and shown.

**Acceptance criteria:**
- [x] The premises and commercial occupant parts of Property Owners each have a coverage state for every unit.
- [x] Column names are unique in each MultiPage and pass the "<question>_<column>" reserved name check.
- [x] The size of the built set shows in the build view data.

**Verification:**
- [x] Unit tests and the Property Owners fixture test.

**Dependencies:** Task 10.
**Files likely touched:** `src/domain/build/acturis-build.ts`, `src/domain/build/repeats.ts`, their tests.
**Estimated scope:** M.

#### Task 12: Long lists as lookups

Status: done. Merged to `main` on 2026-12-23. With the defaults, Property Owners builds 189 of 190 units, with 88 questions, 376 columns, and 3 lookups. Commercial Combined builds 334 of 338 units, with 151 questions, 471 columns, and 3 lookups. The other units have no question. `ActurisBuild.lookups` holds the lookups, and `ActurisBuild.answers` holds one record for each answer row of a lookup question. The control type is `FileLookup`, because Core clears the lookup of a `DropDown`. No real import ran.

**Decided by Nic on 2026-12-24:** the default is Text. The person can still choose the lookup. The counts in the status above are from the old default.

**The reason:** Core now refuses a quote when the answer of a visible lookup question is empty, missing, or not in the list. [Acturis Conventions](../../acturis-conventions.md#power-list-lookup) gives the cases.

**Description:** A Power List, or a Drop Down with more than 100 answers, becomes a lookup record in the bundle. The person can choose Text for all long lists, or for one question. Its question becomes a drop-down on that lookup. Both follow the answer to open question 3. The slice 7 import creates the lookup, or reuses one of the same exact name. The lookup splits into parts by the slice 7 row limit.

**Acceptance criteria:**
- [x] The Commercial Combined Trade list gives one lookup with 1,782 rows, one for each different answer, and the bundle passes `checkBundle`.
- [x] The question names the lookup through its slot, as an exported question does.
- [x] Each answer row is a built option of the lookup in coverage.

**Verification:**
- [x] Unit tests and the Commercial Combined fixture test.

**Note from Task 11:** a long list that becomes a question can become the key question of its MultiPage. In the Trade part of Commercial Combined, the key is a Yes/No question now, and the trade itself takes its place. The key of the premises does not move, because it is an Address. Change the expected keys in the fixture test.

**Dependencies:** Task 10.
**Files likely touched:** `src/domain/build/lookups.ts`, its test.
**Estimated scope:** M.

#### Task 13: Triggers and fixed pages

Status: done. Merged to `main` on 2026-12-23. Property Owners has 218 triggers, and Commercial Combined has 6,979. All of them are not built. `buildWithFixedPages` gives the built set with the copied pages. Two pages can have the same title, because Core and the Mono editor both permit it. So both pages stay, and `sameTitles` names the pair. The build gives a number to a built name that a fixed page has. Since Task 25, the build also gives a number to a MultiPage when its row count has a name that is already used. A read of the real Newsagents set gave 0 references to a question that the build does not copy. No test used an export bundle of that scheme.

**Description:** `FOLLOWS` triggers are not built, by James's answer to open question 2. Each one has the reason "trigger left to Acturis". The pages and questions that the workbook does not hold are copied from the reference bundle's question set, by the answer to open question 5. Each copied page names the reference as its source.

**Acceptance criteria:**
- [x] Every trigger of both fixtures has a coverage state.
- [x] The built set holds no trigger from `FOLLOWS`.
- [x] Copied pages keep their slots, and their names do not clash with built names. A clash is a failed unit.

**Verification:**
- [x] Unit tests, and the Property Owners fixture test with a synthetic reference set.

**Note from the Task 10 review:** `buildFromUnits` keeps no page and no page trigger of the base set. It blocks every form name of the base set. Give it a base with only the fixed pages. If the base has all the reference pages, some built names get a number for no reason. A section can have the same page title as a fixed page, such as "Excess". Decide what happens then.

**Dependencies:** Task 10.
**Files likely touched:** `src/domain/build/triggers.ts`, `src/domain/build/fixed-pages.ts`, their tests.
**Estimated scope:** M.

#### Task 14: Coverage

Status: done. Merged to `main` on 2026-12-23. `acturisCoverage` gives the coverage of the questions, the answer rows of the long lists, and the triggers. The rows come from the workbook, not from the build. The total of the answer rows is 2,368 for Property Owners and 14,503 for Commercial Combined, with "Lookup" or "Text". With "Text", each answer row is not built, with a reason. Both workbooks have no failed unit. Coverage of a unit needs one built item. So it does not find a lost copy of a nested repeat when another copy exists. No current build loses one.

**Description:** `coverageOf` gives the state of each source unit from the build records: built, merged, not built with a reason, or failed. It gives the counts for each part, and the list of every unit that is not built or failed. The total of the four states equals the unit count, or the function reports the difference as an error. The endorsement load of Task 3 uses the same module.

**Acceptance criteria:**
- [x] A unit with no record is a failed unit, "not placed by the build".
- [x] A failed unit blocks the import.
- [x] Both fixtures give totals that equal the unit counts.

**Verification:**
- [x] Unit tests, and the fixture tests of both workbooks.

**Note from the Task 3 review:** `coverage.ts` needs counts for each part, and checks of a `merged` record: its `into` must name another unit that is not failed.

**Note from the Task 13 review:** `triggerCoverage` counts the triggers apart from the questions. A row that the reader refuses gives no trigger record. So the failed unit of that row must block the import.

**Dependencies:** Tasks 10 to 13.
**Files likely touched:** `src/domain/build/coverage.ts`, its test.
**Estimated scope:** S.

#### Task 25: The choices view

Status: done. Merged to `main` on 2026-12-23. Nic has not done the manual check yet. Nic added this task on 2026-12-16. It comes before Task 15.

`acturisResult` gives the build, the coverage, the problems, and `importState`. `useActurisBuild` holds the choices in React state. If a change stops the build, the last good view stays, and one action sets the change back. One change of the long lists of Commercial Combined takes 54 to 63 ms on a fast CPU. On a slow one, it takes about 235 ms. No person tested the view with a screen reader.

**Description:** After the read, the build panel shows each choice group with its default, the count of its questions, and the reason for the default. The person can accept all the defaults, or change a group. The person can open a group and change one question, or leave it out with a reason. The built set and the coverage change at once. The view marks each question that differs from its group, and can set it back. The page split is also a choice: the person can put two or more sections on one page. The choices stay in memory only.

A guided step shows each MultiPage with its key question, link text, and system id (Nic, 2026-12-23). It explains each one in plain words, and marks each value that Assist suggested. The person can accept all the suggestions, or change any of them before the import. For the key question, the step gives two facts. The editors warn that manually added endorsements do not carry over at renewal after a change of the key. Core uses the key to delete the endorsements of a deleted row. `ActurisBuild.parts` gives the values. `BuildChoices` has no input for them yet, so this task adds one.

**Acceptance criteria:**
- [x] The person can go on with every default and no change.
- [x] The person can mark a row that Assist cannot read as not built, with a reason. The import is then not blocked by that row.
- [x] A change of a group does not change a question that has its own choice. The view shows the count of those questions.
- [x] Each group shows its count and its reason from the conventions. A group with no question in the workbook does not show.
- [x] A choice that makes a check fail shows the failure before the import.
- [x] The guided step shows the key question, link text, and system id of each MultiPage, with an explanation of each one.
- [x] The step marks each value that Assist suggested. A value from the source, or a value that the person changed, has no such mark.
- [x] The person can accept all the suggestions with one action, or change any of them. Each MultiPage always has exactly one key question.
- [x] A changed system id passes the name checks before the import: valid, unique without case, and not reserved. The checks include each "<question>_<column>" name and each composite name.

**Verification:**
- [x] Component tests with the Property Owners fixture.
- [ ] Manual check: Nic changes one group and one question, and sees both in the built set.

**Note from the Task 10 review:** a choice that the build cannot use is in `problems`, and it does not block the build. Show each one, and decide whether it blocks the import.

**Notes from Task 14:** the spec lets a person mark a failed unit as not built. `BuildChoices` has no input for a row that the reader refuses, so this task adds one. Show `openGroups`, not `open`, because `open` can have 21,486 entries. Measure the time of one build and its coverage in the browser.

**Note from Task 13:** show `fixedPages` of `buildWithFixedPages`: the copied pages with their source, `problems`, `dangling`, `notCopied`, and `sameTitles`. Task 15 can show the parts that are not choices.

**Notes from the Task 11 review:**
- A part in `parts`, or in its `nested` list, can have the flag `ambiguous`. Another repeated part then starts at the same row, and `BuildChoices.repeats` cannot name one of them. Disable the number input of such a part, and give the reason. The limits of the workbook apply to it.
- Two answer columns of one MultiPage can have the same text. The premises of Property Owners have three CheckBoxes with the text "None". With the option `check-boxes-on`, the person sees all three. Show the question of each one in the view, and tell the person about the repeated text when they choose this option.

**Dependencies:** Task 14.
**Files likely touched:** `src/ui/build/ChoicesView.tsx`, `src/ui/build/BuildPanel.tsx`, their tests.
**Estimated scope:** M.

#### Task 15: Build view and import hand-over

Status: done. Merged to `main` on 2026-12-23. Nic has not done the manual check yet, so no built scheme has a real import.
- `hand-over.ts` decides if the import and the download can go on, and gives each reason. The download has the same blocks, because the import panel has no coverage.
- The reference scheme is optional. Assist refuses one with a risk group cut, or with none of the fixed pages.
- The new scheme gets the category, insurers, fields, and settings of the reference. The panel shows the settings with a real effect in an open list. The import sends an empty `description` and `schemeRef`, and never shares the scheme.
- The same build keeps its bundle id. A changed build, name, or reference gets a new one.
- The lookups of a built bundle wait for the scheme step. So a scheme name that exists on the target stops the import before any write.
- The largest set is Commercial Combined with the synthetic reference: 257 KB.

**Description:** The build panel shows the built set as pages and questions with the slice 1 check results, and the coverage view. The person sets the scheme name. The choices come from Task 25. Then "Import as a new scheme" opens the slice 7 import panel with the built bundle in memory. "Download bundle" saves it as a zip with `summary.md`.

**Acceptance criteria:**
- [x] A fail check or a failed unit disables "Import as a new scheme", with the reason.
- [x] The import panel takes a bundle in memory, and behaves as for a loaded zip after that.
- [x] The downloaded zip loads in the import panel later.

**Verification:**
- [x] Component tests.
- [ ] Manual check: Nic builds Property Owners and imports it as a new scheme on dev.

**Note from Task 14:** coverage does not count a copied page, because it is not a source unit. Compare `fixedPages.pages` with the set before the import.

**Note from Task 12:** put `ActurisBuild.lookups` into the bundle, and mark each one as held. `test/acturis-bundle.ts` shows how. The import uses a target lookup of the same name and columns again, and does not compare the rows. Tell the person about that in the import review.

**Note from the Task 9 review:** give each build a new `bundleId` from `crypto.randomUUID()`. The problem texts of a damaged bundle say "Export the scheme again." Change that text for a built bundle.

**Notes from the Task 25 review:** `importState` does not cover all the conditions of the import.
- The panel gives no reference scheme yet. With one, check the built names against the names of its pages.
- `importState` ignores `fixedPages.problems`, such as `page-can-show`, and no view shows them.
- While `useActurisBuild` gives `stopped`, `result` holds the last good build, and `canImport` can be true. The import and the download must wait.

**Dependencies:** Task 14, Task 25.
**Files likely touched:** `src/ui/build/BuildPanel.tsx`, `src/ui/build/CoverageView.tsx`, `src/ui/bundle/ImportPanel.tsx`, `src/ui/bundle/useImport.ts`, their tests.
**Estimated scope:** M.

### Checkpoint 3: Acturis build
- [ ] Tests pass, the build is clean.
- [ ] Success criteria 3 and 4 of the spec. The read-back of the new scheme matches the bundle.
- [ ] The first import on dev shows that Core accepts an empty `description`, `schemeRef`, and `taxName`. The database schema is not in the Core source.
- [ ] Nic checks the size of the built set against the Core save. If the save fails, the plan changes before phase 4.

### Phase 4: Compare

#### Task 16: The bundle compare

Status: done. Merged to `main` on 2026-12-16. Each column of a table counts as a question. "Exact" means that every field is equal, as in the experiment. Nic can still change that meaning. The header comment of `compare.ts` holds the match rules.

**Description:** `compareBundles(reference, built)` in `src/domain/bundle/compare.ts`. It matches questions by form name, then by text inside the same page. For each reference question it gives found, same control type, and exact. It lists the extra questions of each side, and counts pages, risk groups, and triggers. E4 uses the same function.

**Acceptance criteria:**
- [ ] Each measure has a unit test with synthetic sets.
- [ ] A match by text never crosses a page.
- [ ] The compare reads the question-set batch of each bundle only, and needs no environment.

**Verification:**
- [ ] Unit tests.

**Dependencies:** Task 9.
**Files likely touched:** `src/domain/bundle/compare.ts`, its test.
**Estimated scope:** M.

#### Task 17: The compare view

Status: done. Merged to `main` on 2026-12-24. The build panel compares a finished scheme with the current build, or with the export of the new scheme. It reads files only. A note names the questions of `PageCalculation`, because Core adds that page at the save. Another note says when the build copied questions from the same scheme. That note compares the bundle id, so it does not show for a later export of that scheme. The manual check is open.

**Description:** In the build panel, the person loads a reference bundle, or uses the one of Task 8. The view shows each reference question with its measures, the extras of each side, and the counts. It also takes the slice 7 export of the new scheme after import as the built side.

**Acceptance criteria:**
- [x] The view shows the totals and a list that the person can filter by measure.
- [x] A bundle that fails `checkBundle` shows the problems and no compare.

**Verification:**
- [x] Component test.
- [ ] Manual check: Nic compares the Property Owners build with the reference bundle.

**Note from the Task 16 review:** `exact` does not compare the value of a source id. The view must show `idsNotCompared` for each row that has it. On a renamed page, a question matches by form name only, so it can show as missing. A page with no id, or with a repeated id, is not in the batch. The compare cannot count it.

**Dependencies:** Task 15, Task 16.
**Files likely touched:** `src/ui/build/CompareView.tsx`, its test.
**Estimated scope:** M.

### Checkpoint 4: Compare
- [ ] Tests pass, the build is clean.
- [ ] Success criterion 5 of the spec.
- [ ] James builds one scheme from a workbook and says whether it saves time (success criterion 9). This can wait until after phase 5.

### Phase 5: Specification build

#### Task 18: The E4 set and its scorer

Status: done. Merged to `main` on 2026-12-23. The build starts from Core's default question set for a new scheme, as the experiment did. No real model call ran. E1 had no guard against another test run, so Task 18 added one, and only E4 uses it. With the page call of Task 21, the highest possible score is 37 of 76 by form name. Task 26 adds the missing operation.

**Description:** `eval/e4/` holds the 76-question specification of the experiment's Task 17 (`inputs/Property Owners Spec - fake.txt`), its expected set (`inputs/ai-property-owners-test-questionset-2026-10-12-113946+0100.json`), and a scorer that uses `compareBundles`. Nic approved the commit of both files on 2026-12-04: both are fake. It measures found, same type, and exact of 76, risk groups of 8, and triggers of 20. `pnpm eval:e4` runs it against the eval Worker, as `eval:e1` does.

**Acceptance criteria:**
- [x] The scorer has offline tests with a fake result.
- [x] `pnpm eval:e4` exists, and the runner refuses to start while another test run is active.

**Verification:**
- [x] `pnpm test` covers the scorer.

**Note from the Task 16 review:** the compare counts 85 items in the expected set. Leave out the 9 questions of `PageCalculation` to get 76. The 20 triggers are `questionTriggers`. The compare only counts risk groups. The experiment matched them by name, so the scorer must match the names.

**Dependencies:** Task 16.
**Files likely touched:** `eval/e4/`, `eval/runner.ts`, `package.json`, their tests.
**Estimated scope:** M.

#### Task 19: The specification read

Status: done. Merged to `main` on 2026-12-04.

**Description:** The browser turns a specification into text. It keeps plain text as is, reads DOCX through the slice 5 convert route, and reads PDF through the slice 5 pdf.js reader. Code splits the text into sections by heading. Each section is a source unit. A part with no heading becomes one section, "Start".

**Acceptance criteria:**
- [ ] Every character of the text is in exactly one section.
- [ ] A DOCX and a PDF of the same synthetic specification give the same section titles.

**Verification:**
- [ ] Unit tests and fixture tests with synthetic DOCX and PDF files.

**Dependencies:** None.
**Files likely touched:** `src/domain/build/spec-sections.ts`, `src/ui/build/spec-read.ts`, their tests.
**Estimated scope:** M.

#### Task 20: The plan call

Status: done. Merged to `main` on 2026-12-04. For now, the plan call takes at most 300 sections. The reason is that the only proof of a strict enum on Workers AI is 9 to 86 ids. Task 23 sets the final value.

**Description:** A Worker route and prompt. The model sees the section titles and the page titles of the reference set only. It returns pages, each with the sections it reads, through `response_format` with `strict: true` on GLM 5.3, at the model's default effort. Code checks that every section has a page or a reason. The route stores nothing and makes no SchemeServe call.

**Acceptance criteria:**
- [ ] A bad reply, a time-out, and a plan that leaves out a section each give a clear failure.
- [ ] The request holds the titles only, not the section text.

**Verification:**
- [ ] Route and prompt tests with the fake AI.

**Dependencies:** Task 19.
**Files likely touched:** `src/worker/prompts/build-plan.ts`, `src/worker/routes/act.ts`, their tests.
**Estimated scope:** M.

#### Task 21: The page call

Status: done. Merged to `main` on 2026-12-04. The page call builds pages, questions, and options with the slice 2 operations. It cannot build a trigger, or a MultiPage or TableControl question with its columns. The model puts such a section in `notBuilt` with a reason. A page fails when a section has no operation and no `notBuilt` item. `recordPage` applies each outcome to the set of the build.

**Description:** A Worker route and prompt for one page. The model sees the name index of the set so far, the page of the plan, and that page's sections. It returns slice 2 operations. The browser applies them with the slice 2 pipeline, runs the checks, and records coverage. An operation for a trigger or a MultiPage column is added only when E4 or a fixture needs it. If such an operation is more than S, it is a task of its own.

**Acceptance criteria:**
- [ ] A failed page, a time-out, and an operation that does not apply each give a failed page. The other pages keep their result.
- [ ] Each built item names the section it came from.

**Verification:**
- [ ] Route and prompt tests with the fake AI. Apply tests of the operations.

**Dependencies:** Task 20.
**Files likely touched:** `src/worker/prompts/build-page.ts`, `src/worker/routes/act.ts`, `src/domain/build/spec-build.ts`, their tests.
**Estimated scope:** M.

#### Task 26: Tables with columns in the page call

Status: done. Merged to `main` on 2026-12-23. The operation `add-table` adds the question and all its columns together. The chat of slice 2 does not offer it, and the E1 prompt hash is the same. A synthetic reply builds 76 of 76 by form name, and 75 with the same type. The other item is an `ApiCallback`, which needs a setting outside the question set. No real model call ran. When the specification gives no row limit, code suggests 10, the default of the Mono editor. A TableControl has at most 200 rows.

Assist added this task on 2026-12-23, from the review of Task 18. The page call cannot build a MultiPage or a TableControl with its columns. Those are 41 of the 76 items of E4: 39 columns and their 2 questions. So a run cannot pass the gate of Task 23. The specification text asks for about 61 of the 76 items, by the reading of the reviewer.

**Description:** The page call can add a MultiPage or a TableControl question with its columns. Code applies the operation through the slice 2 pipeline, with the checks for a table. A MultiPage gets a key question. When the specification gives none, code suggests one by the rule of `multipage-key-question`. Triggers and risk groups stay in `notBuilt`, because the gate does not count them.

**Acceptance criteria:**
- [x] A page reply can add a MultiPage and a TableControl, each with columns. Each built column names the section it came from.
- [x] An operation that breaks a rule for a table gives a clear failure, and the other pages keep their result.
- [x] Each MultiPage has exactly one key question.
- [x] A test with a synthetic reply shows that the page operations can build all 76 items of E4 by form name.

**Verification:**
- [x] Prompt, parse, and apply tests with the fake AI.

**Dependencies:** Task 18, Task 21.
**Files likely touched:** `src/worker/prompts/build-page.ts`, `src/domain/build/spec-build.ts`, `eval/e4/score.test.ts`, their tests.
**Estimated scope:** M.

#### Task 27: Core's own pages and reserved names in the model build

Status: done. Merged to `main` on 2026-12-23. The second E4 run had neither fault. It found 7 of 76 by form name, because one page failed for a different reason. Task 28 has that fault.

Assist added this task on 2026-12-23, after the first E4 run of Task 23. That run found 2 of 76 questions. [Model Results](../../model-results.md) has the numbers.

**Description:** The first run showed two faults of the build. The plan put the property schedule on "Cover Details", which is Core's calculation page. A reserved form name, `CorrespondenceAddress`, made the whole first page fail. So the plan call does not see the titles of Core's own pages, and code refuses a plan or a page that uses one. The page call gives the model the reserved names. The scorer gets one more measure, which finds a question by its text on any page. It does not replace a measure, because Nic sets the gate.

**Acceptance criteria:**
- [x] No built question can go on `PageCalculation` or `PageUnderwriting`, and code checks this.
- [x] A specification can still get a page with the title "Cover Details" or "Endorsements". It is then a new page.
- [x] The page prompt names the reserved form names, from the same list that the check uses.
- [x] The report of E4 gives the questions found by text on any page, apart from the other measures.

**Verification:**
- [x] Prompt and domain tests with the fake AI, and a second E4 run.

**Dependencies:** Task 26.
**Files likely touched:** `src/worker/prompts/build-plan.ts`, `src/worker/prompts/build-page.ts`, `src/domain/build/spec-plan.ts`, `src/domain/build/spec-build.ts`, `eval/e4/`, `docs/model-results.md`, their tests.
**Estimated scope:** S.

#### Task 28: One call for each section, and a safe position

Status: done. Merged to `main` on 2026-12-23. The third E4 run built all 6 sections and found 37 of 76, 7 by form name. The reply has no `after` now, and code gives each position. The operation `add-columns` adds columns to a table that an earlier section made. A section that only adds its page counts as not built, and it can run again.

Assist added this task on 2026-12-23, after the second E4 run. One wrong position made a page of four sections fail, and its call took 234 s. A call that did not stream stopped at about 235 s. Since Task 36, every call streams. Task 23 permits a split of a page by its sections.

**Description:** The build makes one page call for each section of a plan page, in plan order. A later section of the page sees the questions of the earlier ones. A failure then loses one section, and "Run again" repeats one section. Code gives a question its position. If `after` names no question of the page, the question goes to the end of the page, after the questions of the earlier operations. The name index gives the form names for each page. A failed call reports all its problems, not only the first.

**Acceptance criteria:**
- [x] A page with four sections makes four calls. When one fails, the page keeps the questions of the other three, and coverage names the failed section.
- [x] An `after` that is not on the page never fails a call, and the questions keep the order of the reply.
- [x] A question of a later section can go in a table that an earlier section of the same page made. If that is not possible, the reply says so in `notBuilt`, and nothing is lost silently.
- [x] A failed call gives every problem of its operations.
- [x] A new page id that differs only in case from one of Core's own page ids is refused in the build.

**Verification:**
- [x] Prompt and domain tests with the fake AI, and a third E4 run.

**Notes from the Task 27 review:** a title or another type with no answer can count in the measure "text on any page". Leave out those types. Rule 15 of the page prompt says not to add a question for a part of a composite type. Add "unless the specification asks for it separately". Core does not always save a `Client.` answer on the client, so make that sentence of the rule exact.

**Dependencies:** Task 27.
**Files likely touched:** `src/domain/build/spec-build.ts`, `src/domain/build/spec-plan.ts`, `src/worker/prompts/build-page.ts`, `eval/e4/`, `eval/runner.ts`, their tests.
**Estimated scope:** M.

#### Task 22: The specification build view

Status: done. Merged to `main` on 2026-12-24. The view takes a text, Markdown, Word, or PDF file. The build starts from the default question set of a new scheme, or from the whole question set of a reference scheme. A failed section blocks the download and the import. While a build makes its calls, the controls that close it are off. After that, they ask before they drop a build that exists only in the page. Sign out, a new valid file, and a change of the reference drop a build with no question. No real model call or real import used this view yet, so the manual check is open.

**Description:** The build panel takes a specification. It shows the plan with the section of each page for the person to `Confirm`, then builds one page at a time. Each page shows its coverage and its open questions. A failed page shows "Run again". The person marks a page not built with a reason. Import and download work as in Task 15.

**Acceptance criteria:**
- [x] No page call starts before the plan `Confirm`.
- [x] A failed page blocks the import until it is built or marked not built.

**Verification:**
- [x] Component tests with the fake AI.
- [ ] Manual check: Nic builds a set from a synthetic specification on dev.

**Note from Task 28:** the build makes one call for each section, not for each page. Show the state of each section, and give "Run again" for a section. Use `planPageTitles` for the titles of the plan call.

**Notes from the Task 28 review:**
- A built section keeps its result, so do not offer "Run again" for it. This includes a built section with a `notBuilt` text. Show that text.
- A plan can give a page title over 200 characters, or with a line end. Each section of that page then gets a 400. Refuse such a plan before the first page call, and let the person run the plan again.
- If the base set is a reference scheme, `add-columns` can change one of its tables. Show the table and the section of each such column.
- A section can add a page and then only change a question on another page. The empty page stays in the set. Show a page that has no question.

**Note from Task 26:** the result of a page has the key question, link text, and row limit of each table. It marks each one as `specification` or `suggestion`. Show each suggestion, as the guided step of Task 25 does.

**Notes from the Task 20 review:**
- The plan call refuses a section title over 500 characters and a reference page title over 200 with a 400. A `#` heading has no length limit. Show that refusal clearly, or shorten the titles in the browser before the call.
- A failed plan call gives 502 with the fixed text "The model call failed." and the Workers AI code. Show the code.

**Dependencies:** Task 21, Task 15.
**Files likely touched:** `src/ui/build/BuildPanel.tsx`, `src/ui/build/SpecPlan.tsx`, their tests.
**Estimated scope:** M.

#### Task 29: The SchemeServe rules in Assist

Status: done. Merged to `main` on 2026-12-24. [The SchemeServe rules](../../schemeserve-rules.md) gives the rules, their sources, and the list for Jess. E4 run 5 used them. Each yes or no name that it found ends in YN, and no other score changed by more than 3. The name of a MultiPage stays the full name of the part (Nic, 2026-12-23), not `MP`.

**Description:** Jess's three grounding files (v23) hold the rules for how a person builds a product in SchemeServe. Nic decided on 2026-12-24 that Assist holds them, so no person uploads them. The rules are part of the code, with a version and a source. Each model call of the specification build gets only the rules that it needs. Rules of one customer, held in SchemeServe at site level, are a later slice.

**Acceptance criteria:**
- [x] The three source files are in `docs/schemeserve-rules/`, unchanged. Nic said on 2026-12-24 that they are cleared for this use.
- [x] The rules are one module. Each rule names the file and the section that it comes from.
- [x] Code checks each rule that code can check. The prompt has the other rules.
- [x] Each rule about the API agrees with Core, with the file and line. Where they differ, Core wins, and a list for Jess records the difference.
- [x] The plan call and the page call each get their own rules. They get no rules about rating, documents, reports, or case work.
- [x] No rule comes from the examples of one product only. No insurer name is in a prompt.
- [x] A test fails when the prompt holds a form name of the E4 expected set. A general name can be an exception, with its reason in the test.

**Verification:**
- [x] `pnpm test` covers the rules, their selection, and the E4 name test.
- [x] The agent runs E4 with the rules and compares it with run 4, which had none.

**The E4 answers are in the files.** The files use the Property Owners product of E4 as their example. The experiment sent some of their sections with each page call. Those sections hold 31 form names that E4 expects. Neither the specification nor the default set gives those names. So the 42 of 76 of the experiment is not a fair target. If Assist sends those sections, E4 measures a copy of the answers. A second test product that the files do not use gives a better measure. Do not use the Newsagents files of the experiment for this: Nic says that they are stale.

**Note from E4 run 5:** the Property Schedule call took 224 s. A call that did not stream stopped at about 235 s. Since Task 36, every call streams, so a long section needs no split for time. Do not lower the effort without the approval of Nic.

**Dependencies:** Task 22.
**Files likely touched:** `src/domain/build/`, `src/worker/prompts/build-plan.ts`, `src/worker/prompts/build-page.ts`, `eval/e4/`, `docs/`, their tests.
**Estimated scope:** M.

#### Task 30: The answer key of E4 and its scorer

Status: done on 2026-12-24. Nic approved the whole key and the pass marks. Nic refused a mark that fails each missing question: to ask the underwriter is a good result, and a wrong reason is the fault.

**Description:** Write an answer key from the specification of E4, not from the finished scheme. It has one item for each of the 63 numbered requirements. These are Q1 to Q15, P1 to P30, C1 to C8, CL1 to CL4, and D1 to D6. Each item gives the accepted texts, the accepted types, and the options. It also gives its condition, its table, its columns, and if it is required. An item can say that Assist leaves it out by a rule, such as the broker name. A second scorer in `eval/e4/` compares a build with the key. The compare with the finished scheme stays as information and is not a gate.

**Acceptance criteria:**
- [x] The scorer gives a separate result for each measure: built, type, options, required, condition, and place. It also counts the invented questions, and each missing requirement that has no reason.
- [x] A test proves that a perfect build gets the full score. It also proves that one fault of each kind lowers only its own measure.
- [x] The scorer reads the saved replies of run 5 with no model call. Model Results holds that score.
- [x] Nic or Ben reviews and approves the key, and sets the pass marks before the three runs of Task 23.

**Verification:**
- [x] Offline scorer tests.
- [x] The key in a form that Nic or Ben can read and change.

**Dependencies:** Task 18, Task 29.
**Files likely touched:** `eval/e4/`, `docs/model-results.md`.
**Estimated scope:** M.

#### Task 31: Conditional questions in the specification build

Status: done. Merged to `main` on 2026-12-24. No real model call and no import on dev used it yet. Assist does not build some forms of condition. [SchemeServe rules](../../schemeserve-rules.md) lists them. A condition on a question of a later section is a risk: the model does not know that name yet. Task 23 measures it.

Nic approved this task on 2026-12-24. In run 5, none of the 13 conditional questions of the specification had a condition. They always show.

**Description:** The section call can give the condition of a question: the question that controls it, and the answers that show it. Code builds the SchemeServe trigger from that condition. Reuse the trigger code of the Acturis build (Task 13) where the contract is the same. The person sees each condition in the build view before the import.

**Acceptance criteria:**
- [x] A question on a page, and a column of a MultiPage, can show only for given answers of another question.
- [x] A condition that names a missing question, or an answer that is not an option, gives a clear problem. The question itself is not lost.
- [x] A condition that Assist cannot build stays in the coverage with its reason.
- [x] A required conditional question does not stop a quote when it is hidden. The code cites the Core file and line.
- [x] The chat of slice 2 does not change: the E1 prompt hash is the same.

**Verification:**
- [x] Prompt, parse, and apply tests with the fake AI.
- [ ] Nic imports a build with conditions on dev and sees a question show and hide.

**Dependencies:** Task 13, Task 28, Task 29.
**Files likely touched:** `src/worker/prompts/build-page.ts`, `src/domain/build/spec-build.ts`, the trigger code of the build, `src/ui/build/`, their tests.
**Estimated scope:** M. Split it if the columns of a MultiPage need their own trigger form.

#### Task 32: Conditions in the check after an import

Status: done. Merged to `main` on 2026-12-24. The review of Task 31 found the gap, and Nic approved the task on the same day. No import ran on dev with this check.

**Description:** After an import, Assist reads the saved set and the published set again. That check compared the pages, the questions, and the risk groups. It now also compares the conditions of the pages, the questions, and the columns. A lost or changed condition makes the step fail and names the question.

**Acceptance criteria:**
- [x] A lost or changed condition of a page, a question, or a column is missing in the result, with its name.
- [x] The order of the conditions, and the fields that Core changes on a read, give no difference.
- [x] A condition that Core never keeps, such as one with no rule, gives no failure.

**Verification:**
- [x] Unit tests, and the import tests with the fake Core.

**Limit:** the check does not compare the test parameter, because Core changes its text for a lookup.

**Dependencies:** None.
**Files likely touched:** `src/domain/bundle/import-set.ts`, its test.
**Estimated scope:** S.

#### Task 33: Check a build against its specification, and send only the faults again

Status: the code is complete on 2026-12-24. Nic's look at a build in the UI is open. The checklist, the compare, the correction call, and the view are on `main`. Two reviews found defects, and none of the serious ones is left. The first gate run (run 8) passed each mark but one: three covers were on the policy page and not in each property. The model does not always obey the rule `cover-per-item`. So code now checks the place of such a cover (`src/domain/build/spec-place.ts`), and it moves the question only with clear evidence. In each other case that points to a table, the person gets a doubt. The three new gate runs are Task 23.

Nic asked for this on 2026-12-24. A gate on the first reply of a model does not measure what the underwriter receives. So Assist checks the build with code, changes what it can, and sends only the faults again.

**Description:** Make a checklist from the specification. It has each question with its answer type, options, required setting, and condition, and the section that it comes from. Code reads the clear tables of the specification. A model reads the other text (Task 35). After the sections are built, code compares the build with the checklist. Code sets a setting that the checklist gives, such as required, with no model call. The other faults go back to the model, in one call for each section that has a fault. The call names the faults and holds the set so far. The parts that are right do not go again. After two rounds, the view names each fault that stays.

**Rules from the interview with Nic:**
- Build what the specification asks for. When something looks odd, build it, say why it is odd, and let the underwriter decide.
- Required or optional follows the specification with no exception. This changes the rule `required-by-default` for the columns of a MultiPage. In run 6 it made 19 property questions optional.
- Build the broker name when the specification asks for it. A case can come through a broker or be direct. This changes the rule `no-broker-identity`.
- Never assume a policy term of 12 months.
- Buildings, contents, loss of rent, and accidental damage go in each property. The other covers go one time on the policy.

**Acceptance criteria:**
- [x] The checklist never uses the answer key of E4 or the finished scheme.
- [x] A test proves that a fault of each kind is found: missing, invented, type, options, required, and condition.
- [x] A section with no fault has no second call. Code sets a required setting with no call.
- [x] A condition on a question of a later section works after the loop. P20 to P22 of E4 are the case.
- [x] The view shows the progress of each section and round, and names each fault that stays.
- [x] E4 records the score of the first replies, the final score, the number of calls, the tokens, and the time.
- [x] Code finds a cover in the wrong place, and moves it. The view names the change.

**Verification:**
- [x] Offline tests with the fake AI, and one real run.
- [ ] Nic builds the E4 specification in the UI and reads the result.

**Dependencies:** Task 28, Task 30, Task 31.
**Files likely touched:** `src/domain/build/`, `src/worker/prompts/`, `src/worker/routes/act.ts`, `src/ui/build/`, `eval/e4/`.
**Estimated scope:** L. Split it into the checklist, the compare with the code changes, and the second call.

#### Task 34: Suggest the questions that a specification misses

Status: built and merged to `main` on 2026-12-25. Three real runs with the final prompt find 5, 6, and 6 of the 6 cases.

Nic asked for this on 2026-12-24. It does not hold the gate runs of Task 23.

**Description:** The rating, referral, and decline rules of a specification can need an answer that no question asks for. E4 has six such cases. `MISSING_QUESTIONS` in `eval/e4/answer-key.ts` lists them. The country is not one of them, because the postcode gives it (Nic, 2026-12-24). Assist finds them. It suggests a question for each one, with the rule that needs it. A suggestion is not in the build until the person accepts it. Assist also gives a note when the wording and the answer type do not fit. An example is a declaration with a tick box.

**Acceptance criteria:**
- [x] A suggestion names the rule of the specification that needs the answer.
- [x] No suggested question is in the set before the person accepts it.
- [x] E4 counts how many of the six cases each run finds.

**Notes from the build:**
- The page shows the text of the specification around each rule, with the quote marked. It shows a section of at most 600 characters in full. In a longer section, it shows the title, the first paragraph, and up to 600 characters before the rule. A gap has the mark […].
- A line in another section can change a rule, and code cannot know this. The page says so one time above the suggestions.
- A list with no options blocks the import. The correction finds the options, or the person adds them. No later section can change the options that the person gave.

**Dependencies:** Task 33.
**Files likely touched:** `src/domain/build/`, `src/worker/prompts/`, `src/ui/build/`, `eval/e4/`.
**Estimated scope:** M.

#### Task 23: The E4 run and the gate

**Description:** The agent runs `pnpm eval:e4` alone, with no other test run, against the eval Worker. It records the results in [Model Results](../../model-results.md). Nic sets the gate number. Do not lower the effort without Nic's approval.

**Acceptance criteria:**
- [x] The worst of three GLM 5.3 runs passes each pass mark of the approved answer key (Task 30), with no failed section.
- [x] Model Results holds the measures of each run.

**Verification:**
- [x] The results file and the pass marks that Nic approved.

Status: done on 2026-12-24. Runs 9, 10, and 11 each pass all 13 marks. The plan call on the largest real specification is a follow-up.

**Decision by Nic on 2026-12-24:** he refused a limit that only catches a worse build. The gate must also prove high quality. So the gate uses the answer key of Task 30, and it waits for the conditions of Task 31. The old gate of 42 by form name is gone. [Model Quality](../../model-quality.md) gives the method.

**Pass marks, approved by Nic on 2026-12-24.** They apply to the final result after the loop of Task 33, for the worst of three runs:

| Measure | Pass mark |
|---|---|
| Failed sections, missing questions with no reason, invented questions | 0 |
| Missing questions with a wrong reason | 0. A person reads each reason. |
| Conditions that wrongly hide a question | 0 |
| Options, columns of the claims tables, and required or optional | All |
| Wrong answer type | At most 2 |
| Wrong place | At most 2 |
| Changed wording with the same meaning | At most 3 |

Nic approved two more marks on the same day. All 13 conditions work. A build takes at most 15 minutes for a specification of this size, which Nic calls one of the larger schemes of today. Nic hopes that this time gets shorter.

**State on 2026-12-23:** four runs are done, and Nic must set the measure and the number. Runs 3 and 4 each gave 7 by form name and 43 by text on any page. "Found" was 37 and then 7, because it depends on the page titles of the plan. The specification asks for about 61 of the 76 items.

**Note from the Task 21 review:** E4 has 20 triggers and 8 risk groups. Record how many E4 sections go to `notBuilt` for a trigger or a MultiPage column. Each operation that E4 needs is a task of its own.

**Note from the Task 20 review:** run the plan call on the largest real specification. Record the section count, the size of the schema, and the call time. Set `MAX_PLAN_SECTIONS` from that result.

**Note from the Task 16 review:** the 42 of the experiment counts matches by form name only. Compare `byFormName` with 42, not `found`.

**Note from Task 26:** no operation adds a column to a table that exists. If the plan puts a question of a table on another page, the model cannot add it to that table. The schema of the page reply is deeper now, and no real run used it yet. Record the call time.

**Note from the Task 18 review:** 14 of the 25 plain questions that the specification asks for have a form name that ends in `YN`. The specification does not give that convention, so many of them can fail the match by form name. Read `found` beside `byFormName`. The experiment gave its model three grounding documents, and E4 does not. So the two results are not fully comparable. The specification does not ask for the 8 questions of the page Calculations.

**Note from Task 29:** the prompts of the experiment held some of the expected form names. Set the gate from the E4 run with the rules of Task 29, not from the 42.

**Dependencies:** Task 18, Task 21, Task 26, Task 27, Task 28, Task 29, Task 30, Task 31, Task 33.
**Files likely touched:** `docs/model-results.md`.
**Estimated scope:** S.

#### Task 35: A specification in plain language

Status: the code of Parts A to D is on `main` since 2026-12-27. [Model results](../../model-results.md#eighteen-builds-at-the-effort-high-2026-12-27) has the last 18 builds. A check of "we" that became "you" is in work. Nic's final approval of the basic questions and his look at a build in the UI are also open.

Nic asked for this on 2026-12-24, and agreed that the gate runs of Task 23 on the clear specification come first. Assist must take an unstructured PDF, build what it can, and say why it cannot build the rest.

**State today:** the build accepts a PDF, and a model reads the text with the SchemeServe rules. Three parts are weak. Nobody measured a specification with no tables. The checklist of Task 33 reads tables only, so nothing checks such a build. Code finds sections by numbered or marked headings, so a text with none becomes one long section, and its call can take many minutes.

**Description:** A model makes the checklist from the text that code cannot read. Each item quotes the words that it comes from, and code checks that the quote is in the text. The same call reads conditions in plain words, such as "Required for blocks and HMOs", and names the question and the answers. Code checks that both exist. A long text with no headings gets sections of a safe size, and no part is lost. For each part that Assist does not build, the view gives the reason, and says what the underwriter can add to the specification.

**Reuse from data ingestion (slice 5):** the specification build already uses the same PDF reader. Data ingestion has the same problem. There, a model gives each fact with an exact quote. Code drops a fact when its quote is not in the text. `quoteFinder` in `src/domain/ingest/facts.ts` finds the quote, also when the PDF breaks its lines. `SubmissionSource.tsx` shows the place in the document. Use both here. Then each question and each reason can take the underwriter to its words in the specification.

**Idea from Nic, for inferred conditions:** the model says which words gave the condition. An example is "blocks" for the option "Block of flats". Code accepts this when the words share a stem with exactly one option of that question. Two options can fit, such as "Flat" and "Block of flats" for "flats". Then code asks the underwriter. It also asks when the text has a negative word. This rule only accepts a condition that the model built. It never makes one. It is an idea and not a criterion of this task.

**Acceptance criteria:**
- [ ] The E4 specification in plain language, with no table and no numbered heading, as a PDF, gives a build. The same answer key scores it, so the two results compare directly.
- [x] Nic or Ben sets the pass marks for this form. A right reason or a clear question to the underwriter is a good result. Nic agreed to these marks on 2026-12-26, for each of three real builds:
  1. Nothing basic is missing. A missing basic question fails, also with a reason. The number of built questions is information only.
  2. The view names each question that it does not build, with the right reason or a clear question. Nothing is lost with no message. A person judges if each reason helps the underwriter.
  3. No question and no condition is invented. An addition of Assist is a suggestion that the person must accept.
  4. Each condition of the build is right. When Assist is not sure, it asks.
  5. A build takes at most 15 minutes.

  Mark 1 was "at least 57 of the 63 questions, each one right". Nic changed it on 2026-12-26. The number built is "essentially irrelevant as long as nothing basic is missed". This applies "as long as the misses on a build are explained well". The faults of the built questions are a list for a person to read.
- [ ] Nic approves the list of basic questions finally. On 2026-12-26 he agreed to the [51 of the 63](../../../ss-assist-app/eval/e4/basic-questions.md), and this approval is **provisional**. Ask him again, with detail, at the first scored results.
  - A question is basic when a case can be set up, priced, or accepted wrongly without it. The proposer type (Q2) is also basic.
  - A built basic question counts as missing when its list lacks an answer that a rule or a rate needs, such as HMO.
  - It also counts as missing when the build asks it one time for the policy, and the key puts it on each property.
  - For each failure, the report gives the question and the words of the specification. It also gives what the build has or says, and the effect on a case.
- [x] Nic decides the effort of the reading calls. On 2026-12-26 he chose `high` for `build-sections`, `build-checklist`, and `build-suggest`. Each other build call keeps the default. The runner of E4 can measure the plan, the section, and the correction calls at other efforts. The [record](../../model-results.md#e4-a-specification-in-plain-language-at-two-efforts-2026-12-26) has the two runs.
- [ ] Each item of the checklist has a quote that is in the text. Code refuses an item with no such quote.
- [ ] No part of the text is lost: each part is built, or the view names it with a reason.
- [x] From a question or a reason, the underwriter can go to its words in the specification.
- [x] A PDF of scanned pages gives a clear message, or uses the page reader of slice 5.

**Verification:**
- [ ] Offline tests with the fake AI, and real runs on the plain-language specification.
- [ ] Nic drops an unstructured PDF in the UI and reads the result.

**Dependencies:** Task 23, Task 33.
**Files likely touched:** `src/domain/build/`, `src/worker/prompts/`, `src/worker/routes/act.ts`, `src/ui/build/`, `eval/e4/`.
**Estimated scope:** L, in four parts.

- **Part A, the sections.** When code finds no heading in a long text, one model call gives the places where a new subject starts. Each place is an exact quote and a title. Code finds each quote in the text and cuts there, so each character stays in exactly one section. Code refuses a place with no exact quote. When the call fails or gives nothing of use, code cuts the text at paragraphs into sections of a safe size. A section from the call that is too long gets the same cut. A text with headings gets the same sections as before, and no new call. The code is `src/domain/build/spec-divide.ts`, and the act task is `build-sections`.
  - A cut never goes inside a table or a list item. So a long table stays in one section.
  - A long text goes in parts of about 10,000 characters that overlap. The calls run at the same time. Code joins them: a place counts only in the part that owns it. Code cuts the part of a failed call.
  - The call also says for each subject if it asks something. Code uses this only to choose the list calls of Part B.
    - A wrong "no" of the model must not lose a question. A part whose words ask, such as "ask", "whether", or "we need", also gets its list call.
    - The plan view shows the questions of such a part, because a rule can look like a question.
    - The first run that lost a question in this way was `e4-2026-12-26-plainJ1`. The rule makes 11 or 12 more list calls for the E4 text with no heading.
  - The call also gives the general sentences: they say how to ask the questions of more than one subject. Code takes the whole sentence. The calls for the plan, the lists, the sections, and the corrections get it as data, and the suggestion calls do not. The view shows each one.
  - The tests are offline. A real run of 2026-12-26 measured the first form of the prompt. Two real runs of the same day measured the parts and the general sentences. After them, the rule about the general sentences changed, and no real call measured it yet.
- **Part B, the checklist.** For a text with no heading, the list calls run before the plan call. The plan call gets the questions of each section, so it can place the section and give its needs. When the plan leaves out a section with questions, code puts it on the page of the nearest section, and the view says so. For the text that code cannot read as a table, a model call gives the questions that the text asks for. Each item has a quote, and code refuses an item whose quote is not in the text. The items have the form of `ChecklistItem`, so the compare, the corrections, and the view use them. A checklist item of a model is less sure than one of a table, so a fault from it never deletes a question. The calls run beside the calls of the sections.
  - A section gets a call only when a page of the plan uses it. Code must also have left text in it that can ask a question. Code left such text when it read no question in the section. It also did when the section has another table, or more text than an introduction. The six question sections of the E4 specification with tables get no call.
  - An item of the model can give these faults: missing, missing options, required, no options, and a condition that is not there. It never gives the faults invented, extra options, type, or a different condition. Those become a part that is not checked.
  - Code changes no required setting from an item of the model. The fault goes to the correction call with the whole sentences. The call changes the setting, or it gives a reason and the setting stays. A sentence about all questions supports no setting.
  - For a missing question of the model, the correction call also gets the questions of the set. It can name one that already asks for the fact. The fault then closes, and the view shows the two texts. A part of another question does not count. So a postcode gets its own question, also with an address question (Nic, 2026-12-24).
  - This rule applies to each text that a model reads, also to a text section of a specification with headings. A cover that the model read moves to each property only when each check of a table cover passes. The text must also say that cover is for each item. A sentence that only permits covers on the policy is no proof. Code judges the whole sentence, and a word that it does not know, a condition, or a question also gives no proof. If a check fails, the question stays and the view shows a doubt.
  - The text can permit a value to be calculated or entered. Assist cannot build a calculation, so the section call and the correction call ask for the value. When the build leaves it out for that reason, it goes to the correction one time. This is for a text with no heading only.
  - A refused item, a failed call, and text with no question stay in the parts that are not checked. The person can start a failed call again.
  - The code is `src/domain/build/spec-checklist-text.ts`, and the act task is `build-checklist`. The first real run of 2026-12-26 used it, and it found two questions that the build missed.
  - After the first scored builds of 2026-12-26, these rules changed:
    - A reserved name, or a name that is in use, gets a new name from code, and the view says it (`spec-free-names.ts`).
    - A part that does not apply no longer loses its section. The view names each part that code left out.
    - A failed section names each question that Assist read in its text.
    - A general sentence can arrange questions for each item. Then each later section that can use it needs the section with the table of these items (`spec-item-needs.ts`).
    - A cover moves to each item together with its sums insured. If code is not certain, the view shows one doubt.
    - A missing condition always gives a fault, also when code is not certain of the table of its question.
    - The view gives one line for each condition of the specification that the build does not have. The code is `leftOutConditions` in `spec-compare.ts`.
  - After the review of 2026-12-26, these rules also changed:
    - When code is not certain, the view always has a line. This applies to the compare, the place of a cover, and the questions of a text.
    - A question with the same text matches for certain, also when its table has more columns. An exception is a table that can be another one.
    - A correction also gets free names. A part that does not apply no longer loses the other changes.
    - A section with parts that Assist did not use has the state "Built in part". The status and the import step give the count, and the import stays possible.
    - Such a section can run again. Code puts all replies together again, so there is no second copy. The first result stays when the new one is not better (`spec-rerun.ts`). The correction then starts again.
    - The view shows the longest call after 2 minutes. The person can stop that call only, and Assist makes it again (`open-calls.ts`). There is no limit for the total time.
    - A condition that the build does not have always fails mark 4 of the plain specification.
    - The parts that Assist cannot check are in two groups (`spec-not-checked.ts`). The title and the status show the count of each group.
        - The parts to decide are open, because the build can be wrong there. Each part that code cannot sort for certain is here.
        - The parts to compare are closed. Each one has the condition of the specification and the condition of the build. They do not block the import.
        - Words that the model read, that Assist did not use, and that say nothing about the build are in one closed row.
        - A note in brackets that the build has, or that only repeats the answers of a yes/no question, has no line.
        - Words such as "for each item" have no line when the question is a column of the table of these items.
        - A question has one row. Columns of a table with the same words and the same condition also share a row.
        - A type or a required setting that the specification does not give is one closed line with the count.
    - A sentence can say that each answer is needed (`spec-needed.ts`). An optional question with no other words about it is then a fault for the correction.
        - A sentence that is about one part only is not certain. The optional questions are then one row in the parts to decide.
        - The same row has an optional question that the specification asks in some cases only, when the build has a condition for it.
    - The words can say that a question is required while code cannot read its condition. The checklist keeps these words (`requiredWords`).
        - When the build has a condition and the question is optional, it is a fault for the correction. Without a condition, the person gets a line.
        - Words such as "if you know it" or "where possible" let the person give no answer. The person then gets a line and no fault.
    - A sentence can change an earlier statement from a later place (`spec-changes.ts`). The call that finds the sections gives a quote of each one.
        - The calls for the list, the build, or the correction of an earlier section get these sentences as data. The later sentence wins, and the view shows them.
        - The calls that suggest questions also get them, so a question that follows the later sentence gets no wrong note.
        - The checklist has the changed question, so a build with the old statement has a fault. A question that is taken back is a fault when the build has it.
        - An old answer is a fault only when a later sentence names it with a take-away word. A new list alone is a doubt.
        - When a later sentence changes the answers, the person always sees that sentence with the answers of the build.
        - When a sentence is more about another question, it changes nothing, and the view says that the change is not clear.
        - Follow-up, not built: later changes in a specification with headings. It has no such call, and Task 35 adds none for it.
    - Two sections can build the same question. The view then shows a doubt that names both, and Assist keeps both.
    - When code moves questions of a section to each item, one line names the other questions of that section (`spec-place.ts`).
        - Such a question moves too when the specification asks it for each item. It has no line when the specification gives it to the policy.
        - A cover without an amount for each item stays with the policy. All such covers are one line in the closed parts to compare.
    - "A table cannot hold a table" is no reason to leave a question out. The compare gives a fault, and the correction asks for one of two forms.
        - One form is a TextArea column in the row. The other is a table of the policy with a column that names the item.
    - Words that code does not know go to the person, and never to a closed row.
    - A cover moves together with the questions that only it shows, when no words can give them to the policy. A question about all the items also stays. If a question stays, the view names the question that stops the move.
    - A total that Assist did not find in the specification is an extra question. The view names the question of the table that gives it.
    - Two conditions of one question join with "or". When one is always true with the other one, the question shows too early, and the correction gets a fault. When the words can ask for both, the person gets a line.
    - Follow-ups of the third review, not built:
        - A condition of a question on itself is not built, and the question then becomes optional. It always shows, so it can stay required.
        - A question can move with its cover when its row has a condition that code cannot read. The condition can need another question.
        - "Run again" starts the corrections from zero. The view says it beside the button, but the earlier corrections do not stay.
        - Two sections can build the same question from two places of the text. Assist showed a doubt and did not join them. Since 2026-12-31, "One question from two sections" below has the rule.
        - `isTableInRow` can read a sentence such as "the rating table cannot include these rows" as a table inside a row.
    - The adapter stops a call when the model repeats itself (`src/worker/repeat-watch.ts`). The page makes that call one more time.
        - The rule needs the same block of at least 200 characters, 20 times in a row, or 10,000 blank characters. It has no limit of length or time.
        - A recorded call gave " Level." without end in the text of `notBuilt`. The rule stops this form after about 4,000 characters.
- **Part C, the evaluation.** The E4 specification in plain language, as text and as a PDF, has the same 63 requirements. A judge gives the pass marks of this form.
- **Part D, the view (built).** From a question or a reason, the underwriter goes to its words in the specification. A PDF of scanned pages uses the page reader of slice 5, or gives a clear message.

Parts A and C can run at the same time. Part B comes after Part A, and Part D after Part B.

#### Task 36: Stream every model call

Status: built and merged to `main` on 2026-12-25. The third criterion is open: nobody ran a call of more than 5 minutes through the two deployed Workers. A call of 304 s passed through the eval Worker with the same held reply.

Nic decided this on 2026-12-24: "This needs to be the way we do it." It comes before Task 35.

**The cause:** each structured call waited for the complete reply. Workers AI stopped such a call after about 235 seconds, with no reply. Assist treated this as a limit of the platform. It comes from our design, because it applies only to a call that does not stream.

**The proof, 2026-12-24:** the call of Task 34 failed at 235 s. The same request with `stream: true` ended normally after 321 s. A property section ended after 292 s. Both used `response_format` with `strict: true`, and both replies were complete and valid JSON. The longest silence between two parts was 0.3 s.

**Description:** The adapter streams each chat model call and collects the reply. Code checks the complete reply, as before. The Worker also keeps the connection to the browser open during a long call. No part of Assist holds a time limit of a provider. A later provider, such as Claude through Azure Foundry, follows the same rule behind the same adapter.

**Acceptance criteria:**
- [x] Each structured call streams, with the same prompt, schema, and effort as before.
- [x] A stream that breaks is an error. A part of a reply never counts as a complete reply.
- [ ] A call of more than 5 minutes reaches the browser through the UI Worker and the API Worker.
- [x] When the person stops, or the browser leaves, the model call stops too.
- [x] No code, rule, or current design names 235 seconds as a limit. The test records keep their measures, with a note.
- [x] The E4 gate and the E3 runs give results that are not worse.

**Dependencies:** none. Tasks 34 and 35 use it.
**Estimated scope:** M.

#### Task 37: Reverse the choices that came from the time limit only

Status: done on 2026-12-27. The split of the work after an output limit is a follow-up.

Nic decided this on 2026-12-24. When the time limit was the only reason for a choice, reverse the choice in the code. When it has another good reason, such as parallel work, keep it. Measure quality, time, and cost before and after, and merge a reversal only with its measure. On the branch, the choices go back first, and the measure follows before the merge.

**The split of the work:** the session of slice 13 does the rows of the effort, the mapping units, personal data, and made-up sections. It also takes out the limit of 240 s for a page read. This slice does the other rows.

**Decisions of this slice, 2026-12-24:**
- Long lists stay out of the mapping calls. A list of 2,511 options in each unit is a waste, and Clef takes at most 255. Task 49 of slice 13 adds a call with the full list for a value that matches no option.
- `tools` with `strict: true` stays out of use. `response_format` works, so a change gives nothing.
- One call for each section stays, because one failure then loses one section. Sections at the same time are the possible gain in time. The E4 gate must pass with them.

| Choice | Where | Question |
|---|---|---|
| Ingestion runs at the effort `high` | `MAPPING_EFFORT` in `src/worker/routes/act.ts` | [Measured 2026-12-25](../../model-results.md#e3-the-size-of-a-unit-and-the-effort-2026-12-25): `max` gives the same quality, with about 5 times more waiting time and about 4 times more cost. Nic decided on 2026-12-26 that it stays at `high`. |
| A mapping unit had at most 40 questions. Now it has at most 120 | `UNIT_MAX_QUESTIONS` in `src/domain/ingest/units.ts` | [Measured 2026-12-25](../../model-results.md#e3-the-size-of-a-unit-and-the-effort-2026-12-25) on one question set: 120 is as good as 40 at a lower cost, and faster than no limit. |
| Long lists go to a separate step | `src/domain/ingest/long-lists.ts` | It stays, see the decisions above. The call with the full list has [its first runs](../../model-results.md). |
| A part of the search for personal data has 8,000 characters | `PART_CHARS` in `src/domain/privacy/find.ts` | [Measured 2026-12-25](../../model-results.md#the-other-sizes-from-the-time-limit-2026-12-25): it stays. Parts and the whole document both miss no name, and with parts the wait is half as long. |
| A made-up section had at most 20 answers. Reversed: a section has each answer of its page | `MAX_SECTION_ITEMS` in `src/domain/synthetic/submission-items.ts` | [Measured 2026-12-25](../../model-results.md#the-other-sizes-from-the-time-limit-2026-12-25): it keeps each answer, at about half the cost. |
| `tools` with `strict: true` is not in use | [Model Results](../../model-results.md) | It stays out of use, see the decisions above. Nobody measured it with a stream. |
| One call for each section of a specification | `src/domain/build/` | It stays, for the check of each section and for parallel work. Task 39 measured sections at the same time: a build takes 10.2 to 12.4 minutes. |

**Open point: split the work after a reply that reached the output limit.** The browser sends the same request one more time. The second reply can reach the limit again. Then the part or the unit stays open, and the page says so. A split sends the two halves instead, with whole pages for a unit. It is a task of its own, after the measures, and only if `repliesAtLimit` in a summary is above 0. Its size:

- About 5 lines in `model.ts` and 3 in `act.ts`, so that the browser knows that the reply reached the limit.
- About 40 lines for the search for personal data.
- About 100 to 150 lines for the mapping and the E3 runner.

**Acceptance criteria:**
- [x] Each row has a decision, and each row that can change a result has a measure in Model Results. Nobody measured `tools` with `strict: true`, because `response_format` works and a change gives nothing.
- [x] Nic decides each change of effort. Ingestion stays at `high` (Nic, 2026-12-26).

**Dependencies:** Task 36. The rows of ingestion, personal data, and made-up submissions belong to slices 5 and 13. Agree each one with the session of that slice.
**Estimated scope:** M.

#### Task 38: Live progress in every long model call

Status: done. Built and merged to `main` on 2026-12-25. The line of the page reading came on 2026-12-26.

Nic decided this on 2026-12-24: "we need live progress for this", for the build from a specification and for each action like it.

**State today:** each screen with a long call shows the working line, with a clock and the step ("section 3 of 6"). Only the chat shows what occurs in one call. A call of 5 minutes shows no sign that the model works.

**Description:** The Worker tells the browser when the model thinks and when it writes its reply. Each screen shows it in its working line, in the same words. It never sends the reasoning or a part of the reply, because code must check the whole reply first. Assist shows no percentage and no estimate of the end, because it cannot know them.

**Acceptance criteria:**
- [x] The working line of each long model call tells if the model thinks or writes.
- [x] The build, its corrections, its suggestions, the scheme edit, the rules, and the case request show it.
- [x] Ingestion, page reading, personal data, and made-up submissions show it.
- [x] With calls at the same time, the line counts the complete parts and the calls that work. It says "The model is working." after one call sent a part. It gives the count of the calls with no sign.
- [x] When the model sends nothing for a time, the line says so and does not say that the model thinks.
- [x] A screen reader hears each change of the step, and not each signal.
- [x] An old page with a new Worker, and a new page with an old Worker, work as before.

**Dependencies:** Tasks 34 and 36.
**Estimated scope:** M.

#### Task 39: Build sections at the same time

Status: done on 2026-12-25. The last three E4 runs pass each mark, in 11, 12.4, and 10.2 minutes ([Model results](../../model-results.md), "Sections at the same time"). The prompts of the plan call and the section call changed, so the E4 hash is new.

The build of E4 takes 10 to 11 minutes, and the suggestions take 4 to 6 more. The mark of Nic is 15 minutes for all of it. The section calls run one after the other, although most sections do not need another one.

**Description:** The plan call also says which sections each section needs, for example the covers that go in the table of the properties. Code starts each section when the sections that it needs are complete, with a limit on the calls at one time. Code puts the results together in the order of the plan, so the build does not depend on which call ends first. The compare and the correction connect what one section could not see.

**Acceptance criteria:**
- [x] The same replies give the same build in each order of arrival.
- [x] Two sections that pick the same system name lose no question.
- [x] A section that fails stops only the sections that need it. "Go on with the build" and "Run again" continue from there.
- [x] A plan with no needs, or with a circle, builds one section after the other, as before.
- [x] Three E4 runs pass each quality mark, and build and suggestions together take at most 15 minutes.

**Notes from the build:**
- `src/domain/build/spec-schedule.ts` checks the needs and starts the calls. `src/domain/build/spec-assemble.ts` gives each section its view and puts the replies together. The browser and E4 use both.
- Code gives a new page its id before the first call. So two sections of one new page use the same page.
- Two sections that pick the same system name always give two questions. The later one gets a free name. When the text is also the same, the row of the section names the other section, and the person decides. Code never joins two questions, because a lost question is not visible.
- SchemeServe reads a condition on a question from a column when the column has the same short name. So the later one of the two gets a free name, with no note.
- A question that only the text of a section implies is a suggestion (Task 34). The section call does not add it.
- When a correction takes out a question that the specification does not ask for, code also takes out the conditions that test it. The questions that it hid then always show. A required one becomes optional, unless the specification clearly asks for it in every case. "Changed by Assist" names each one.
- A condition of a section can show only its own questions and those of the sections that it saw.
- A section can add answers or columns only to a list or a table that it saw. Code leaves out the others, and the row of the section names them.
- The section call does not add a question of its own for an answer that it cannot see. It names that answer in `notBuilt`.
- The plan call sees only the titles of the sections, so it can miss a need. A real run must show that the plan names the need of the covers.
- Decision of 2026-12-27: code adds no needs for a condition on a question of another section. The correction puts the condition back.
  - With such needs, the estimate is 65 to 100 seconds more for each build. A correction call takes 3 to 6 seconds for each lost condition.
  - Three real round trips had 12 of 12 conditions each, with no added needs.
  - This decision holds as long as the corrections bring the conditions back.
- The section call also gets the ids and titles of the sections that it does not see. Its reply can name the ones that it needs.
- Its call then runs one more time, after these sections, and Assist uses the second reply. The first reply stays when the second call cannot start or fails.
- When sections name each other, the last one of them in the plan keeps its first reply. The order of the replies has no effect.
- The second call can name no section. A plan with no usable needs has no second calls.
- The strict schema of the section call always has `needs`, because the prompt shows it. With no unseen section, the model gives an empty list, and code ignores each id.
- After a second call that failed, the row of the section names its questions on the page and the list of the need. The questions can belong to each item of that list.
- Code makes the columns of a MultiPage optional only when the specification clearly says that the list can have no item (`spec-empty-table.ts`).
- "The dogs, if any" is clear.
- "If any dog on the list bites" is about one item, and it says nothing about an empty list.
- When the words can be about an empty list, code changes nothing. The person gets one line for the table, with the sentence.
- Code leaves out a question of a text only with a positive sign that its words ask for nothing (`spec-asks.ts`). Each other question stays.
- The first reading can mark a part as asking nothing. The signs there are a described document, a message in quotation marks, and a rule.
- In each other part with no heading, the only sign is a sentence that is a rule and no more. An example is "We decline a dog that bites".
- Each clause of such a sentence must be a rule or a condition. "We decline a dog that bites, date of each bite required" keeps its question.
- The questions that code leaves out give no fault and no correction. The person sees them with their sentences, in a closed list.
- The list is open for a part of which nothing is built.
- One table can show for two questions while another table shows for only one of them. The line of the first table then says that its condition can be too wide. In 28 saved runs, one run has this line, and it is right.
- When some questions of a section are in a table and others stay on the page, one line names the ones that stay. It does not matter if code or the model put them in the table.
- The line is open when code moved a question of the section. It is also open when the table has more questions of the section than the page.
- In each other case the line is in the closed parts to compare. An example is a section with 1 question for each property and 5 for the proposer.
- A cover of the policy does not count in this limit, because it has its own closed line.
- A broker reads each question alone. The section call and the correction call have one rule for the text of a question (`QUESTION_TEXT_RULE` in `build-page.ts`).
  - The question names who or what it is about. It keeps the tense, the period, and the meaning. "We" in the specification is the insurer.
  - The text that the specification gives as a question stays the same (Nic). Such a text is a row of a list, a complete question, or words in quotation marks.
  - The first builds with the rule changed 11 texts of rows in one tables build. The rule now says that a short row stays as it is.
  - The new rule also covers the name of the thing to ask for, and "our" for the client.
  - It also covers the tense of joined parts, and a question that follows another one.
  - The rule changes the prompt, so real builds must prove it. No real build used the new rule yet.
- Code puts the given text of a question or a column back (`spec-given-text.ts`). It does so when the model only added words such as "Is", "the", or "cover".
  - Exactly one given text and one built question of the section must fit. A later sentence that changes the question stops it.
  - The answer types must agree, and the compare must have no other candidate. The row "Dogs" with a number is not "Are there any dogs?".
  - It changes the text only. A note that the build left out stays out. The text that code writes has no Markdown signs.
  - The compare also accepts the given text of a question that a model read. In 28 saved runs, this gives 4 more certain matches and no new fault.
  - "Changed by Assist" has one line for each section. The E4 report lists each text.
  - In 28 saved runs it changes 13 texts in 3 runs, and each change is right. Ten of them are in the build with the 11 changed texts, which now has 1.
- Code finds a question with a word such as "you", "it", or "those" that names nothing in the same question (`spec-alone.ts`).
  - Its line is in the parts to decide. The line is in the closed parts to compare when the specification gives the text.
  - The 25 saved runs with the old prompt have 0 to 3 open lines each, so the line can stay open.
  - The check reads words and not grammar, so it can miss a word. It is a line for the person and never a change.
  - A question of a page that names no subject, such as "What happened?", also has a line. The 28 saved runs have none. A column has no such line, because its table names the subject.
- Code finds a question that gives the role of the insurer to the person who answers (`spec-insurer.ts`). An example is "the most we will pay" that became "the most that you will pay".
  - The same verb or noun must follow the two words, and another word near it must be the same. A noun such as "limit" is enough alone.
  - It is a fault of the wording. The correction call gets the two texts, and it can change only the text.
  - When the correction does not change it, the line is in the parts to decide, with the reason of the model.
  - Words with "you" or "your" in the specification give no fault. "We have" and "we are" give none, because they can be about the client.
- Code finds a table that lost the condition in the sentence beside it (`lostTableConditions` in `spec-compare.ts`).
  - Code reads that sentence in `spec-table-condition.ts`.
  - It is a fault when code can read the question and its answers. The build must also have a certain match for the question and the table.
  - The correction call then gets the sentence and that question, also from another section.
  - In each other case it is a line for the person. A table that has a condition gets no line for words that code cannot read.
- The note of the model for a section is from before the corrections, so it can be out of date (`spec-old-note.ts`).
  - When a correction changed a question or a table that the note names, the row says so. It also gives what the build has now.
  - The values come from the build and never from the note. A note that names a question in part has the general line only.
- From a question or a reason, a button opens the text of its section with the words marked (`spec-words.ts`, `SpecWords.tsx`).
  - The button is on each fault, on each part to decide or compare, and on each line of the closed lists.
  - It is also on each built item of a section.
  - Code finds each place in the text of the specification. A mark is never text of the model.
  - The view says when the place is not certain, and when Assist did not find the words. It then shows the whole section with no mark.
- The page reader of slice 5 reads each page of a PDF that code cannot read, such as a scan (`spec-pages.ts`, `SpecPages.tsx`).
  - The pictures of the pages go to the model only after the person starts the step. The step names each page and shows its progress.
  - Assist goes on by itself only when each page has text. Else the person reads the open pages again, or goes on without them.
  - A page for which the model gives no text counts as not read.
  - Each section with text from a picture says so and names the page. The list of the sections says if Assist checked the tick boxes.
  - A page of a specification uses the prompt of a submission, and it counts in the usage of the build. The two text pages of a scan gave 0 wrong words of 1,415.
  - The page reader writes no line under the header of a table. Code adds it to the text of a picture only, so the table is a list of questions.
  - A question whose words ask about one item, such as "whether the boat is laid up", moves to the only table with these items. The questions that only its answer shows move with it.
  - On 39 saved runs, that moved 8 questions in 4 runs. Each move was right.
  - "One box for the name, the size, and the colour" is one question in the list. Code joins the parts only when the words are clear. No saved run that code could count has such words.
  - A condition can have only words of another sentence near it. The line for the person now says that the specification has no words for it. It adds no line.
  - Open: a build can make the one box with only a part of its things. The compare gives no fault for that.
  - Open: a section title such as "Questions about the policy" does not stop the move of a question about one item.
  - Open: a table can go on at the next scanned page. Code then adds the line under its first row there, so that row counts as a header.
  - The words of a place, such as "For each property", never count as the words of a condition. The person then gets the sentence of the question, and the line says so.
  - Lines to decide put the words of the specification in quotation marks. Columns of one table with the same doubt are one line.
  - With parts to decide, the status is not green, and its first button goes to them. They do not block the import.
  - Open: 29 lines to compare were too many in one build. Texts that differ only in words such as "wanted" and "required" could close.
  - Open: the text that Assist read from pictures is not sorted by page.
- Code drops the options Yes and No of a yes/no question or a tick box, because they say nothing more than the type.
- Other options on such a question stay a problem. The section then loses only that question, with a line.
- When that question is the only one of its section, the section fails, because nothing is built. The row names the question and says why.
- The scorer of E4 accepts two claims tables: one that names the property, and one for the proposer. The second one is no copy.
- `calls()` in `spec-assemble.ts` works out the state of each call from the plan and the replies. It stores no state, so the page and the build agree after Stop, "Run again", and "Go on with the build".
- After Stop, a section that still needs its second call says so. "Go on with the build" makes that call, also after the person gives options.
- When the second call fails or cannot start, the row names the sections that the result did not see.
- A model call stops when the model gives no sign for 2 minutes (`MODEL_SILENCE_LIMIT_MS` in `src/worker/model.ts`). A chunk of reasoning is a sign. A keep-alive line is not. There is no limit on the total time.
- The build then makes that call one more time, in the browser and in E4. The status says so. After a second silence, the call fails.
- The eval runner records `firstChunkMs` and `longestGapMs` of each call. In the 36 calls of `par7` to `par9`, the first chunk took at most 0.7 s, and the longest gap was 0.31 s.
- The page and the eval runners also stop a request that gives no byte for 60 s (`ACT_SILENCE_LIMIT_MS` in `src/domain/act-stream.ts`). The Worker sends a line every 15 s, so the connection is then dead. A build makes that call one more time.
- A proxy that holds back the stream until its end stops each call of more than 60 s. No value of the limit helps then.
- A "Policy term" question of the type TermChoice has no answers, because Assist cannot set its terms. The compare gives it as a list with no options. The correction makes it a DropDown.
- An accepted suggestion gets a free name when SchemeServe would read its name in a condition on another question.
- With the call times of the runs `stream1` to `stream3`, the sections would take 4.3 to 5.5 minutes, and not 8.8 to 9.3.

**Dependencies:** Tasks 33, 34, 36, and 38.
**Files likely touched:** `src/domain/build/spec-plan.ts`, `src/domain/build/spec-build.ts`, `src/ui/build/useSpecBuild.ts`, `src/worker/prompts/build-plan.ts`, `eval/e4/`, `eval/runner.ts`.
**Estimated scope:** L.

### Checkpoint 5: Specification build
- [ ] Tests pass, the build is clean.
- [ ] Success criteria 6 and 7 of the spec.

#### Task 24: The docs

**Description:** Update the spec: assumption 3 says that the base set and the scheme record come from the reference bundle, and the status says built. Update the slice 11 row of the rewrite brief, `docs/index.md`, and the James version if a step changed. Move the spec and the plan to `docs/specs/done/` and sync the cards.

**Acceptance criteria:**
- [ ] No doc names `blank.ts` as the base set.
- [ ] The card of each task is in Done.

**Verification:**
- [ ] Nic reads the diff.

**Dependencies:** Checkpoint 5.
**Files likely touched:** the spec, the James version, `docs/rewrite-brief.md`, `docs/index.md`, `docs/favro-map.json`.
**Estimated scope:** S.

### Checkpoint: Complete
- [ ] Every success criterion of the spec is met, or Nic has recorded why not. Criterion 9, the build by James, is a follow-up and does not hold the slice (Nic, 2026-12-24).
- [ ] Each phase ended with a feature that Nic used on dev.

#### One question from two sections (built on 2026-12-31)

The page calls do not see each other. When a later sentence of the specification adds a new question, each call gets that sentence. So two sections can build the question, and the broker answers it two times.

`spec-asked-twice.ts` works on the set after the correction, and before the rules, the rates, the documents, and the bundle. The build itself keeps both questions, so each choice can change later.

- Code compares questions with the same text, type, and options. Both must be in the policy or in the same table. Two page calls can also give one system name to questions with other words. Code compares these too, when their texts have most words in common. A question and its follow-up question are one group.
- The same words do not prove that two questions are one. "Full name" can be the name of the owner and of the driver. The owner can also be the driver. So code never takes a question out by itself.
- Code keeps both and asks: "These two questions have the same words. Do they ask for the same thing?" All these questions are in one list. The page shows the words of the specification for each question. The question is in the open decisions, and the import can continue.
- Sometimes a later sentence is the only text that asks for the question. The page then shows that sentence. The first button keeps the question of the section that holds the sentence. If that section built none, the first button keeps the first question.
- Tick boxes that are answers of one question get no line. All other pairs get one, also "Full name" of the owner and of the driver. No simple rule separates that pair from "of the proposer" and "of the client", which can be one person.
- "Keep both for all" answers each open line with "Keep both". It changes no choice that the person made.
- A choice is for the pair that the person saw. When a section runs again, its question can get another text, type, option, page, or condition. The pair is then open again.
- The person can keep one of them, or both. The page gives no button for a question that would then wait for its own answer. It names the earlier questions and pages that would wait for a later answer.
- The one that stays is required when one of the two was required. A page that then has only titles goes.
- When Assist already read the rules or the rates, the page asks first and says what Assist must read again. A button reads the rates with the old question again. It asks first when a change or a typed text of the person can go.
- A condition or a note about the question that goes is then about the one that stays. Code changes only the fields of the set that hold the name of a question. `mapSetReferences` has the list.
- Limits:
    - Only a specification with no heading has later sentences.
    - Code joins no questions with other options, and no question of the policy with a column. It joins questions with other words only when the page calls gave them one system name.
    - A question can be in a line for one text and in a line for nearly the same words. Each line is a choice of its own. Assist follows the two choices to the question that stays.
    - Two choices about one question can leave two questions for its fact. These two then get a line of their own.
    - One section that builds a question two times stays as it is.
    - Code does not change a form name in the wording of an endorsement, such as "[VetYN_Value]". Only the specification or a person can write it there. The hand-over has a line with the identifier of the endorsement and the name to change.
    - Code finds no other request in very different words, such as "Who owns it?" for the name of the owner.

#### A suggested question that repeats a question (built on 2026-12-31)

The call for suggestions gets the questions of the build, but it can suggest one of them again in other words. After the rules, the call gets a list of the facts that no question gives. The reading of the rules also puts a fact in that list when its question is hidden, or when its options stop at a limit. The prompt orders a question for each fact in the list.

- A suggestion is not in the set until the person accepts it. When it is near a question of the build, "Accept" asks first: does the answer of that question give this fact? The person uses the question of the build, or adds the suggestion too. The review of the rules asks the same before it adds a suggested question, or a question that the person writes.
- The box shows the two texts. In the review of the rules, it also shows what the reading says about the fact, for example that the question is hidden.
- In the review of the rules, "Use the question of the build" reads the text of the rule again. The call gets the name of that question, in the same input as for an added question. If a part of the rule still has no question, the rule stays open with all its actions, and the page says why. The words that the person typed stay.
- Code finds a near question by its words, or by its answers. For the answers, the two lists have three or more equal answers, and one list can have one more. The questions must also share a word. Code has no list of words with one meaning.
- Two suggestions from different calls can also be near by their answers. After the person accepts one, "Accept" of the other asks first.
- An empty answer to an optional question starts no rule. The hand-over now also names each optional question that a rule for an endorsement uses.
- Limit: when two questions share too few words and have no equal answers, code asks nothing.

Not built: stop the second question in the page call. A call can build a question whose words are only in the later sentences, and not in its own section.

- Code can leave out that question when the section that holds the sentence builds it. The prompt does not change.
- If that section does not build it, the question must stay. So code must wait for the end of all the page calls.
- The second call of the last section can use the question of another section. Without that question, the last section needs a new run.

#### The plan of the whole scheme (built on 2027-01-01)

Nic tried the page and did not find the ratings. The page showed the plan of the questions first. The sections with rates were in a list with the words "asks no question". Nic decided that the user chooses: build step by step, build everything, or do a mix of the two.

- The card "What Assist builds" is at the top of the page before the first model call. It shows the questions, the rules, the endorsements, the rating, and the documents, each with its sections and its state. Code makes it from the text (`scheme-plan.ts`).
- "Build everything" starts each step in order (`useBuildAll.ts`). Each step is the same one that the user can start by hand. It adds the questions that the specification needs, and it leaves a possible repeat for the user. It never starts the import.
- The run ends at a step that did not end well. This can be a failed section, a failed search for missing questions, or a stop. The rules would miss questions if the run went on. A new press calls the failed step again.
- "Can have a rate" is a wide guess of code. A section about the cost of a claim can have a question. So each section with no question stays in a list by name. After the reading of the rates, a section that the rating did not use is again a part that the build did not cover.
- No run with the real model has used "Build everything" yet.

## Follow-ups after this slice

From Task 39, for a section that uses a name of a section that it did not see:

- A condition on such a name uses the question of the other section when the name is the same by chance.
- The page has no mark on such a condition, although the controlling name was a guess.

From Task 39, for other cases:

- A second call that is slow but still sends chunks can hold the build, although the first reply is usable. The silence limit does not stop it. Nic decides if the build then goes on with the first reply.
- A correction can take out a question and add it again with other words and no condition. The questions that the old one controlled then lose the condition. Only "Changed by Assist" shows it.
- The chat call has no silence limit. The person can press Stop.
- A stream can give its finish reason and then stay open. The adapter then stops it after 2 minutes, and the build makes the call one more time. The adapter could use the complete reply.
- The person can leave out a needed section and later set it back. "Run again" of the needed section then does not start a section that failed because of it.

From Tasks 34, 36, and 38:

- A line directly before a section can end with a full stop. The text of a rule does not have this line, and no […] shows it. A footer line of a PDF can take the place of a title there.
- Rows of a table before a rule show with no header. One very long row shows in full.
- The mark is at the first place when the same words are in the text two times.
- Two suggestions for the same answer with different words get no note.
- The note about a list with no options stays after the person adds the options, and there is no Undo for them.
- "What to check" shows form names. The other lists use the text of the question.
- The text of a section shows the raw signs of its format, such as "#" and "|".
- The eval Worker does not stop a model call when the runner stops.
- Nobody measured the charge after a stop, or a call of more than 5 minutes through the two deployed Workers.

- **A table inside each item of a MultiPage.** SchemeServe cannot hold one. Assist can show the rows of a normal table below the item that they belong to, and fill the column that names the item. The person sees a table in each property, and SchemeServe keeps one table. It needs no change in Core. Nic sees it as a selling point (2026-12-24). It belongs with the entry of a case, and submission ingestion can use the same link. Claims at a property are the first case.
- **The plan call on the largest real specification.** Record the section count, the size of the schema, and the call time. Then set `MAX_PLAN_SECTIONS` from the result. It is 300 now.
- **Small limits of the correction step (Task 33).** The reviews on 2026-12-24 found them, and each one is visible to the person:
  - Some questions that are not covers can move into a table, such as "Is the boat on finance?" with the column "Boat value". The view says that the move is not clear.
  - Code refuses two good replies about a condition when the list of answers changes (`condition-lost`).
  - Code refuses some good rewordings of a missing question, such as "Phone number" for "Telephone number". Task 35 can compare the meaning with a model.
- **Small limits of the place of a cover in a table (`spec-cover-places.ts`).** The review on 2026-12-31 found them:
  - A table can give a cover to the policy, and the model can put that cover in the table of the items. The call gets the row of the table, but the check after the build gives no doubt for this case.
  - The first call of a section does not see the table of the items when the plan gives no need for it. The reply must name the need, and the second call then sees the table.
  - Code reads only the headings that say that a cover is taken, chosen, or arranged for something. A table with another heading, such as "Applies to", gives no place, and the build is then as before.
  - Each amount of money in the section of a cover counts as an amount of the cover, except some known ones. So "Annual income of the client" can be in the doubt of the hull.
- **Small limits of the references between sections (`spec-references.ts`) and of the headings with no number (`spec-sections.ts`).**
  - Code misses a reference with other words, such as "Section 3 has the crew" or "Hulls are in 1.1". The call then gets no text of that section, as before.
  - A number with a dot has fewer checks than a whole number. "Is there a section 1.2 permit?" gives section 1.2, if the specification has it.
  - Code also misses "(1.1)", "**1.1**", a link, "1.1/1.2", and a section number in a sentence with the word "policy". With a contents list of bold lines, code can miss all "Part N" references.
  - A title of a table can start its own section. This occurs when it has fewer "#" marks than the numbered heading before it, and no lower heading follows it.
  - After a higher heading with no number, such as "## Part 2. Crew", later headings such as "### Skipper" and "### Skipper answers" become two sections. The call for Skipper then does not get its answers.

## Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| The Markdown round trip changes a body. | High | Task 1 runs the local round trip over 1,187 real bodies before Task 3. Any element that Markdown cannot hold stays HTML. The read-back compares the body. |
| James's sign-off is late. | Medium | Phases 1 and 2 do not need it. Phase 3 waits at Checkpoint 2. |
| The Property Owners set is too large for one Core save. | High | Task 11 measures the size. Checkpoint 3 checks the save on dev before phase 4. |
| The `origin` change breaks the import of an existing bundle. | High | Task 9 keeps the old manifest valid, with tests of a bundle from before the task. |
| The reference scheme is not a good base for the fixed pages. | Medium | Nic picks the reference at Task 8. The base is a choice of the build, so another reference needs no code change. |
| Slice 10 and this slice change the same import files. | Low | Phase 1 uses new modules. Task 9 is the only task that changes `import-plan.ts`. Merge slice 10 first if both are ready. |

## Open questions

1. Answered by Nic on 2026-12-04: the endorsement export and load are actions on the open scheme for now.
2. Answered by Nic on 2026-12-04: the E4 specification (`inputs/Property Owners Spec - fake.txt`) and its expected set (`inputs/ai-property-owners-test-questionset-2026-10-12-113946+0100.json`) are both fake, and Task 18 may commit them to `eval/e4/`.
3. Answered by James's sign-off on 2026-12-16: questions 1 to 7 of his version. Questions 8 and 9 are open, and phase 3 does not wait for them.
