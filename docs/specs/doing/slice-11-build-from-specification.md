---
type: Guide
title: "Spec: Slice 11, build from specification"
description: Build a new scheme's question set from an Acturis data-capture workbook with deterministic code, then from a written specification with a sliced model build. Load endorsements in bulk from a readable endorsement file in the slice 7 format. Every source unit is built or listed as not built.
tags: [spec, slice-11, build, acturis, specification, endorsements, coverage, compare, model, write]
timestamp: 2026-12-03T00:00:00Z
---

# Spec: Slice 11, build from specification

Status: built. All five phases are on `main` since 2026-12-27. Nic's look at a build from a specification in plain language is open. The plan has the status of each task.
Source: the slice 11 row in [Rewrite Brief](../../rewrite-brief.md#slice-order), Nic's answers of 2026-12-03 in session, and the session with the underwriters of 2026-11-23. Another source is James's review session of 2026-12-03 ([James's feedback](../idea/james-feedback-2026-12-03.md)).
A version for James, the underwriter who will use it, is in [Slice 11 for James](slice-11-build-from-specification-james.md).
Depends on: [Slice 1](../done/slice-1-domain-library.md) for the question-set parser and checks. [Slice 2](../done/slice-2-scheme-edit.md) for the operations and apply. [Slice 5](slice-5-ingestion-and-quotes.md) for the DOCX and PDF readers. [Slice 7](slice-7-scheme-export-import.md) for the bundle format, the import, and the export read.

- [Objective](#objective)
- [Decisions for this slice](#decisions-for-this-slice)
- [Changes to the slice order](#changes-to-the-slice-order)
- [Assumptions to agree](#assumptions-to-agree)
- [The Acturis workbook](#the-acturis-workbook)
- [The design](#the-design)
- [Coverage](#coverage)
- [The compare](#the-compare)
- [The model build](#the-model-build)
- [The endorsement load](#the-endorsement-load)
- [Tech stack](#tech-stack)
- [Commands](#commands)
- [Project structure](#project-structure)
- [Module structure](#module-structure)
- [Code style](#code-style)
- [Testing strategy](#testing-strategy)
- [Boundaries](#boundaries)
- [Success criteria](#success-criteria)
- [Risks](#risks)
- [Open questions](#open-questions)

## Objective

The underwriters build a new scheme's question set by hand, in the admin screens or in a question set JSON file that they import.
For a scheme that takes quotes from Acturis, the source is the Acturis "Product risk data capture specification" workbook.
James said on 2026-11-23 that the next Acturis build is Property Owners, "so there'll be a new question set, and a new mapping to do".
For other schemes, the source is a written specification.

The experiment built a set page by page with a model. Its best measured build kept 42 of 76 questions.
The rewrite must beat that result. See [Model limits](../../rewrite-brief.md#model-limits).

James said on 2026-12-03 that rules and endorsements take the most time in a new build.
A client can bring about 100 endorsements, and the load by hand takes 2 to 3 days.

Slice 11 builds a new scheme from a source, and accounts for every unit of the source:

1. **Endorsement load.** Assist loads endorsements in bulk from an endorsement file. The file uses the endorsement format of the slice 7 bundle, in a form that a person can read and edit. A reader of client sources comes later and writes the same file.
2. **Acturis import.** Code reads the workbook and builds the question set by conventions. The conventions are defaults that the person can change. No model.
3. **Specification build.** A model plans the pages from the section titles, then builds one section in each call.

The Acturis import and the specification build give a slice 7 bundle. The slice 7 import maps it, shows the proposal, and writes a new scheme after one `Confirm`.
The endorsement load writes through the slice 7 endorsement create after one `Confirm`.
So slice 11 adds no new write route.

The users are the internal underwriters, James and Ben, and Nic. Each is in `Administrators` or `AdmSuperUsers`.

User stories, phase 1, endorsement load:

1. With a scheme open on any environment, I choose "Export endorsements". I get the endorsement file of the scheme, or of one insurer of it.
2. I can read the file in a text editor. It has one section for each endorsement, with the identifier and the title in its heading. The type, the insurer, and the wording follow.
3. I can write or change a file by hand, such as from a client's list, and keep the same layout.
4. With a scheme open on dev, labs, or beta, I choose "Load endorsements" and drop the file.
5. Assist shows a list. Each row shows the identifier and the title side by side, then the type and the insurer. It marks each identifier that the scheme's library already holds, and each section that it cannot read, with the reason.
6. I open a row to see the wording as it will be saved.
7. I can change a title, a type, or the insurer, and leave an endorsement out with a reason.
8. After one `Confirm`, Assist creates each endorsement, reads the library back, and shows each created id and each failure.

User stories, phase 2, Acturis read:

9. In the workspace, I choose "Build from a source" and drop an Acturis workbook.
10. Assist reads the cover sheet and the risk capture sheets in the browser. It shows the product, the parts, the questions, the answer types, and the counts.
11. Assist lists each row that it cannot read, with the reason. No write.

User stories, phase 3, Acturis build:

12. Assist builds the question set by the Acturis conventions. Each convention names its source.
13. I see the built set as pages and questions, with the check results of slice 1, and the coverage of every workbook row.
14. Each choice has a default, and I can accept them all. I can also change a choice for a group of questions, or for one question, before the import. I see the count and the reason of each group, and the built set changes at once. [Defaults and choices](../../acturis-conventions.md#defaults-and-choices) lists the groups.
15. I choose "Import as a new scheme". The slice 7 import panel opens with the built bundle. I map insurers, review the proposal, and `Confirm`.
16. Assist writes the new scheme on dev, labs, or beta, reads it back, and shows the result.

User stories, phase 4, compare:

17. I load a bundle that slice 7 exported from a finished scheme, as the reference.
18. Assist compares the built set with the reference and shows each question as found, same type, exact, or missing. It shows the extra questions of each side.

User stories, phase 5, specification build:

19. I drop a written specification as text, DOCX, or PDF.
20. Assist plans the pages from the section titles. I see the plan, with the section of the specification that each page reads, and `Confirm` the plan.
21. Assist builds one section in each model call. Each section shows its coverage and its open questions.
22. A page that fails or times out shows as failed. I can run it again. Assist never drops it without a mark.
23. I import the result as a new scheme, as in phase 3.

## Decisions for this slice

Nic's answers of 2026-12-03:

| Decision | Choice |
|---|---|
| Sources | Both. Phases 2 and 3 are the Acturis import with no model. Phase 5 is the sliced model build from a specification. |
| Measure | Slice 9 does not go ahead, because of the auth and security issues of a read from a second environment. Slice 11 measures with the export files or the slice 7 export read. See [The compare](#the-compare). |
| James's version | A plain-language file beside this spec. No shared page. |
| Endorsement load | Added by Nic on 2026-12-03, after James's review session. |
| Phase order | Nic, 2026-12-03: the endorsement load comes first, as phase 1. James named endorsements as one of his two largest costs in a new build. It does not depend on the Acturis read. It reuses the slice 7 endorsement format and the slice 7 create, with no model. So it gives James a feature on dev soonest. |
| Endorsement format | Nic, 2026-12-03: start from the endorsement format of the slice 7 export and import. Make it readable by a person. Make it ready for a later update from natural language. The shape of a client source is not known: it can be one document or an email chain. Do not design a reader for one source shape now. |
| Build from nothing | James said on 2026-12-03 that he wants a build of a new scheme from nothing. |
| Choices | Nic, 2026-12-16: the conventions are defaults, not fixed rules. The person can change a group of questions or one question. A default in doubt accepts whatever Acturis sends. This goes further than the version that James signed. |
| Sign-off | James agreed on 2026-12-03 to sign off [his version](slice-11-build-from-specification-james.md) of this spec. |

## Changes to the slice order

Nic approved these on 2026-12-03. [The slice order](../../rewrite-brief.md#slice-order) and the slice 12 stub now match.

- Slice 9 row: "None. Nic dropped it on 2026-12-03 because of the auth and security issues. The bundle compare is part of slice 11."
- Slice 11 row: "Why here" no longer says "Needs slice 9 to measure it". It says "Measures with a slice 7 bundle of a finished scheme."
- Slice 12 stub: "Slice 9, read and compare, gives the measure" becomes "the bundle compare of slice 11 gives the measure".

## Assumptions to agree

1. The output of a build is a slice 7 bundle with format version 1. The manifest gets an `origin` that says "built from" a file, in place of a source environment. The import reads it as it reads an export.
2. A built bundle holds the question set only. The workbook has no rules, endorsements, lookups, templates, or ratings. A Power List held as a lookup is the one exception (open question 3). Endorsements come from phase 1, not from the built bundle.
3. An Acturis build starts from the reference bundle. Its question set gives the fixed pages, and its scheme record gives the category, the fields, and the settings. A specification build starts from the question set that Core gives a new scheme (`src/domain/build/new-scheme-set.ts`), or from a reference bundle that the person loads.
4. The Acturis conventions come from James and from a finished Acturis-fed scheme. The experiment's "Property Owners Spec - Acturis framework" is a list of candidates, not a source. Each convention that the build uses names its source, as a warn check does.
5. The workbook is scheme configuration. It holds no case or client data. The browser reads it. The Worker never receives it in phases 1 to 4.
6. Phase 5 sends one section of the specification to the Worker for each call. The Worker stores nothing.
7. Phase 5 uses GLM 5.3 with `response_format` and `strict: true`, the method of slices 2 to 5. E4 measures it first. Nic chose the effort `high` for the three calls that read the specification (2026-12-26). Each other call uses the model's default. Output has no cap, and every call streams.
8. The build writes through the slice 7 import. The deployment to an environment is the gate (Nic, 2026-12-23). Only local dev blocks writes to live.
9. The endorsement load writes to one scheme on dev, labs, or beta, new or existing. `createEndorsement` needs only a scheme id and an insurer id (`src/client/library.ts:237`), so the slice 7 import is not needed.
10. The endorsement file and the slice 7 bundle hold the same fields: `identifier`, `title`, `type` (`Conditions` or `Memorandum`), `body`, and the insurer (`src/domain/bundle/library.ts:17`, `src/client/library.ts:224-231`). The file converts to a bundle and back with no loss.
11. The "new mapping to do" that James named is the Acturis integration mapping between Acturis questions and SchemeServe answers. It is not in this slice (open question 6).

## The Acturis workbook

The two approved fixtures are `Property Owners.xlsx` (147 KB) and `Commercial Combined Package.xlsx` (1.8 MB). Both have the same layout.

| Sheet | Holds |
|---|---|
| Cover | Category, Policy Type, Product Target, and the interpretation key of the columns. |
| Risk capture | One row for each question, with no answers. Property Owners: 190 rows. Commercial Combined: 338 rows. |
| Risk capture with answers | One row for each question and answer pair. Property Owners: 3,402 rows. Commercial Combined: 29,199 rows. |
| Risk Capture with ABI | Commercial Combined only. The same rows with an `ABI_CODE` column. |

The columns are `PART_MIN_INSTANCES`, `PART_MAX_INSTANCES`, `PART`, `QUESTION`, `AVAILABLE_ANSWERS`, `ANSWER_DATA_TYPE`, and `FOLLOWS`.

- **Nesting.** Leading spaces in `PART` and `QUESTION` give the depth, in steps of six spaces. A part can hold parts. Property Owners goes to depth 3, such as Core Premises Cover Sections, then Occupancy Details, then Commercial Occupant(s).
- **Repeats.** `PART_MAX_INSTANCES` gives the repeat limit of a part, such as 280 premises, 20 commercial occupants, or 10 employee groups.
- **Answer types.** Drop Down, Text, Currency 0.dp, Number 0.dp, Percentage 2.dp, Multiple Answers, Power List, Address, Year, Date. Commercial Combined also has Dynamic - Drop Down and Dynamic - Multi Ans. A few rows have no type.
- **Follows.** `FOLLOWS` holds a trigger such as `Status of entity = Charity`. It is on the "with answers" sheet only.
- **Long lists.** Many of the rows are Power List answers. In Commercial Combined, the Trade list has 1,782 different answers. The Trades section has about 15,600 rows, because the sheet repeats the follow-on questions for each trigger. The safe list has 3,063 different answers, and the workbook holds it 4 times, in about 12,300 rows.
- **Repeated text.** A question text such as "Title 1" or "Sum insured" occurs in many parts.

The read must use both sheets: "Risk capture" gives the question order, and "with answers" gives the answers and the triggers.

## The design

```
Source file ──▶ Read (browser) ──▶ Source units ──▶ Build ──▶ Built set ──▶ Bundle ──▶ Slice 7 import ──▶ New scheme
                                        │                         │
                                        └──── Coverage ◀──────────┘
                                                                  │
                                         Reference bundle ──▶ Compare
```

1. **Read.** Code turns the source into source units. For a workbook, a unit is one question row with its answers and triggers. For a specification, a unit is one section.
2. **Build.** For a workbook, code applies the conventions and the person's choices. For a specification, the model proposes operations for one section, and code applies them with the slice 2 pipeline. Each built item records the source units that it came from.
3. **Check.** The slice 1 checks run on the built set. A fail check blocks the import.
4. **Coverage.** Code checks that every source unit is built, or is listed as not built with a reason.
5. **Bundle.** Code writes the built set as a slice 7 bundle, with `summary.md`.
6. **Import.** The slice 7 import panel opens with the bundle in memory. The person can also download the bundle and import it later.

The build has no write of its own. The `Confirm`, the step runner, the read-back, and the import map are the ones of slice 7.

## Coverage

Coverage is the measure of a build. A difference count is not.

| Unit state | Meaning |
|---|---|
| Built | The unit became one or more questions, columns, or options. The coverage view names them. |
| Merged | The unit is the same as another built unit, such as a repeated "Title 2" row under a convention of numbered repeats. It names the unit that holds it. |
| Not built | A convention or a person left it out. It gives the reason, such as "Power List held as text" or "trigger left to Acturis". |
| Failed | The build could not read or place it. Import stays blocked until each failed unit is built, or a person marks it not built. |

The coverage view shows the count of each state for each part or section, and lists every unit that is not built or failed.
A unit is never left out without a state. The total of the four states equals the count of source units.

## The compare

Slice 9 does not go ahead. The compare in slice 11 reads bundles only, so no read from a second environment exists.

- The **reference** is a bundle that the slice 7 export wrote from a finished scheme, on any environment.
- The **built** side is the bundle of the build, or the slice 7 export read of the new scheme after import.

The compare matches questions by formName, then by text inside the same page. For each reference question it gives found, same control type, and exact. It lists extra questions on each side. It also counts pages, risk groups, and triggers.
These are the measures of E4, so the UI and the evaluation use one compare.

## The model build

Phase 5 carries over the slicing that worked in the experiment, not its code.

1. **Read.** The browser turns the specification into text. A DOCX goes to the slice 5 convert route. A PDF goes to the slice 5 pdf.js reader. Code splits the text into sections by heading. For a text with no headings, the model finds the places where a section starts, and code checks them. A PDF can have scanned pages: Assist names them, and reads their pictures only after the person presses Read.
2. **Plan call.** The model sees the section titles and the blank set's page titles only. It does not see the titles of Core's own pages, `PageCalculation` and `PageUnderwriting`, because no built question can go on them. It returns pages, with the sections that each page reads. Code checks that every section has a page or a reason. The person accepts the plan with `Confirm`.
3. **Page call.** One call for each section of a page, in plan order. The model sees the name index of the set so far, the page in the plan, and that section. It returns operations of slice 2, and two operations for tables. Code applies them, runs the checks, and records the coverage.
4. **Retry.** A section that fails, times out, or gives an operation that does not apply shows as failed. The person runs it again. The other sections keep their result.
5. **Compare, and change the faults.** Code lists each question that the specification asks for, and compares the list with the build. The model gets only the faults, and gives new versions of those questions. The person decides on each part that code cannot check, and can open its words in the specification.
6. **Suggest.** The model suggests questions that the specification does not ask for. Nothing goes in the build before the person accepts it.

The operations needed include `add-page`, `add-question`, and `add-option` from slice 2. A build also needs a trigger and a MultiPage column. Add an operation only when E4 or a fixture needs it.

E4 gates phase 5. Its set is the 76-question specification of the experiment's Task 17. It measures questions found, same type, and exact, of 76, risk groups of 8, and triggers of 20. See [Model Analysis](model-analysis.md).

Nic changed the gate on 2026-12-24. The old gate was more than 42 of 76 questions by form name. It compared the build with one finished scheme, so it counted good questions as missing. The new gate uses an answer key of the numbered requirements of the specification. Nic or Ben approves the key and sets the pass marks. The worst of three runs must pass. See [Model Quality](../../model-quality.md) and Tasks 30, 31, and 23 of the plan.

## The endorsement load

Phase 1. Nic placed it first on 2026-12-03. See [Decisions for this slice](#decisions-for-this-slice).

Nic's direction of 2026-12-03 sets the order: the format first, the reader of a client source later.
A client source can be one document or an email chain, and its shape is not known yet. So this slice designs no reader for a client source.

### The endorsement file

The file is the endorsement part of a slice 7 bundle, in a form that a person can read.

- It is Markdown, as `summary.md` is. One section for each endorsement.
- The heading holds the identifier and the title, such as `## LEI001A: Legal expenses exclusion`. James could not tell a code from a title when only the code showed (2026-12-03).
- Under the heading, a short field list gives the type (`Conditions` or `Memorandum`) and the insurer by name. "Any insurer" means insurer 0.
- The wording follows the field list. The body is HTML in Core, so the file holds it as Markdown, and code converts in each direction. HTML that Markdown cannot hold stays as HTML in the section.
- The file has a short header: the format name and version, and the scheme and environment that it came from, if any. It holds no source ids. The insurer is a name, which the load maps on the target as the slice 7 mapping does.

The identifier is the key of each section. The key makes the file ready for a later update from natural language. For example, a request such as "change the wording of LEI001A" becomes a list of add, update, and remove changes on keyed sections. So does a request such as "add a manual twin of each automatic endorsement". The slice 2 pipeline shows such a list as a diff before `Confirm`. This slice does not build that update. It keeps the format ready for it.

### Export

1. With a scheme open on any environment, including live, the person chooses "Export endorsements", for the scheme or for one insurer.
2. Code reads the library with the slice 7 endorsement read, and writes the file.

### Load

1. **Read.** Code reads the file into sections. A unit is one section. A section that code cannot read is a failed unit with the reason. Code never drops the rest of the file.
2. **Check.** Code checks that each identifier is unique in the file, and marks each one that the scheme's library already holds. It checks the type, and maps each insurer name to the target.
3. **Review.** The list shows the identifier and the title side by side on each row, then the type and the insurer. The person can open the wording.
4. **Coverage.** Every section has a state: built, not built with a reason, or failed. The total equals the count of sections.
5. **Apply.** After one `Confirm`, the slice 7 step runner calls `createEndorsement` for each one, paced as slice 7 paces writes. Assist reads the library back and compares each identifier, title, type, and body.

An automatic endorsement with no manual twin is a warning, where the scheme uses twins (see [Underwriter needs](../../rewrite-brief.md#needs-and-what-assist-does-about-each)).
An update of an endorsement that exists is not in this slice. A section whose identifier exists on the scheme for the same insurer shows "exists" and is not built. A duplicate in the file is the same identifier and insurer twice (Nic, 2026-12-04). Core allows one identifier on two insurers, so the export of a panel scheme loads with no duplicate.

## Tech stack

The stack of the repo: TypeScript, React with Vite, a Cloudflare Worker, vitest. See `CLAUDE.md`.

- The workbook read unzips with `fflate`, which slice 7 added.
- The XML of the sheets needs a parser that also runs in vitest. The plan chooses one: a small reader of the sheet XML in `domain`, or a new dependency. A new dependency is an ask-first item.
- The specification build calls `env.AI` through the one adapter in `src/worker/model.ts`.

## Commands

From `ss-assist-app/`, with Node 22 (`fish -c 'nvm use 22 >/dev/null; and pnpm test'`):

```bash
pnpm test            # vitest run, offline
pnpm typecheck       # tsc --noEmit
pnpm build           # typecheck, then vite build
pnpm dev             # http://localhost:5174/apps/assist/
pnpm eval:e4         # new, phase 5: runs E4 against the eval Worker. The agent runs it alone, with no other test run.
```

## Project structure

New and changed places. The plan sets the file names.

| Path | Holds |
|---|---|
| `ss-assist-app/src/domain/build/` | New. Source units, the Acturis read, the conventions, the build of a set from units, coverage, and the bundle write. Pure code. |
| `ss-assist-app/src/domain/bundle/compare.ts` | New. The bundle compare. |
| `ss-assist-app/src/domain/bundle/manifest.ts`, `types.ts` | Changed. The `origin` of a built bundle. |
| `ss-assist-app/src/ui/build/` | New. The build panel, the coverage view, the compare view, and the endorsement load panel. |
| `ss-assist-app/src/domain/build/endorsements/` | New, phase 1. The endorsement file: write, read, the conversion between Markdown and HTML, the identifier checks, and coverage. |
| `ss-assist-app/src/ui/bundle/` | Changed. The import panel takes a bundle in memory. |
| `ss-assist-app/src/worker/prompts/` | New, phase 5. The plan prompt and the page prompt. |
| `ss-assist-app/eval/e4/` | New, phase 5. The E4 set and its scorer. |
| `ss-assist-app/test/fixtures/` | The two Acturis workbooks, copied as approved fixtures. |
| `docs/acturis-conventions.md` | New. Each Acturis convention, in our own words, with its source. |

## Module structure

The layout of [the brief](../../rewrite-brief.md#where-the-code-runs):

- `domain`: the read of the workbook and the specification sections, the conventions, the build, coverage, compare, and the bundle write. No network. The browser and the Worker can both use it.
- `client`: no change. The build makes no SchemeServe call. The slice 7 import makes the calls.
- `worker`: phase 5 only. The plan and page routes call the model and return operations. They make no SchemeServe call and store nothing.
- `ui`: the build panel, which hands its bundle to the slice 7 import panel.

## Code style

Follow [Coding Standards](../../coding-standards.md).

- A convention is data with its source. It gives a default, and the build takes the person's choices as an input:

```ts
// One Acturis convention. `source` names James, Nic, Ben, or a reference scheme, never "the experiment".
export type Convention = {
  id: string;
  rule: string;
  source: string;
  // Set on a convention that is not confirmed: its question in docs/acturis-conventions.md. The build must not use it.
  openQuestion?: number;
};
```

- Each built item records the source units that it came from. Coverage reads these records. It does not guess from names.
- A row that code cannot read becomes a failed unit with a reason. It never throws away the rest of the sheet.
- Comments and UI text follow `.agent/skills/asd-ste100/SKILL.md`.

## Testing strategy

Follow [Testing Patterns](../../testing-patterns.md). Tests run offline, with the fake AI binding.

| Level | What it covers |
|---|---|
| Unit | The sheet read: nesting, repeats, types, follows, a missing type, a row with no question. Each convention. Each choice, for a group and for one question. Coverage totals. The compare measures. The `origin` of the manifest. |
| Fixture | Both Acturis workbooks: read every row, build the set, and check that every row has a coverage state and the totals match the row counts. The built set passes every fail check. |
| Import | A built bundle passes `checkBundle` and the slice 7 import plan, with a fake `fetch`. |
| Worker | The plan and page routes run with the fake AI. A bad reply, a time-out, and an operation that does not apply each give a failed page. |
| Endorsements | Phase 1: a file written from a synthetic library reads back to the same records. A body with HTML that Markdown cannot hold keeps it. A duplicate identifier, an identifier that exists, a bad type, and a section that cannot be read. Coverage totals. A write with a fake `fetch`. |
| Evaluation | E4, phase 5 only, run by the agent against the eval Worker. Results go in [Model Results](../../model-results.md). |
| Manual | Nic, then James: build Property Owners from the workbook and import it on dev. Compare with a reference bundle. |

## Boundaries

- Always:
  - Account for every source unit. Show the totals.
  - Name the source of each convention.
  - Write only through the slice 7 import, after the person's `Confirm`.
  - Run the slice 1 checks on the built set before import.
  - Keep the workbook and the specification in the browser, except one section for each phase 5 call.
- Ask first:
  - A new dependency, such as an XML or spreadsheet library.
  - A convention with no source from James, Nic, Ben, or a reference scheme.
  - A change to the bundle format beyond the `origin` field.
  - A change of the model or of an effort in phase 5.
- Never:
  - Call SchemeServe from the Worker, or from an agent session.
  - Write to live from local dev.
  - Drop a unit, a row, or a section without a state.
  - Commit a broker presentation, or any file from `inputs/`. The two Acturis workbooks are the approved exception.
  - Use a model in phases 1 to 4.

## Success criteria

1. Phase 1: Nic exports the endorsements of a scheme, reads the file, and loads it into a new scheme on dev. Each row shows the identifier and the title. After `Confirm`, the read-back matches each identifier, title, type, and body.
2. Phase 2: both workbooks read with every row in a source unit or a failed unit with a reason. The counts match the sheets: 190 and 3,402 rows for Property Owners, 338 and 29,199 for Commercial Combined.
3. Phase 3: the Property Owners build has a coverage state for every unit, and no failed unit. The built set passes every fail check.
4. Phase 3: the person can accept every default, or change a group or one question, and sees the result before the import. Nic imports the Property Owners build on dev as a new scheme. The read-back matches the bundle.
5. Phase 4: the compare of a built bundle with a reference bundle shows found, same type, and exact for every reference question. It also shows the extras of each side.
6. Phase 5: E4 exists with an offline-tested scorer. An expert approved the answer key and set the pass marks. The worst of three GLM 5.3 runs passes each mark.
7. Phase 5: a specification build shows coverage for every section. A page that fails stays marked until it is run again or marked not built.
8. Each phase ends with a feature that Nic can use in the UI on dev.
9. James builds one scheme from a workbook with Assist and says whether it saves time against the admin screens. Nic decided on 2026-12-24 that this does not hold the slice. It is a follow-up.

## Risks

| Risk | Mitigation |
|---|---|
| The conventions are wrong for James's schemes. | Agree each one with James before phase 3 is built. Measure with the compare against a finished Acturis-fed scheme. |
| A large repeated part gives a very large page. Property Owners has 280 premises with nested parts. The experiment's spec had one MultiPage with 407 columns. | Measure the size of the set before import. Check Core's limits on a question set save. The slice 7 batches do not split a question set. |
| A Power List of up to 3,063 answers makes the set too large if each answer is an option. | Hold it as a lookup that the import creates (James, 2026-12-16, open question 3). The slice 7 limit of 250,000 rows for each lookup part is far above the largest list. |
| Triggers from `FOLLOWS` conflict with how Acturis sends answers. | The build makes no triggers. Acturis decides which questions it sends (James, 2026-12-16, open question 2). |
| A phase 5 call takes many minutes. | Each call streams, and the connection to the browser stays open. One section goes in each call, for the check of each section. Never cut a section silently. |
| The conversion between HTML and Markdown changes a body. | Test the round trip on each body of a real export. Keep HTML that Markdown cannot hold as HTML. The read-back compares the body. |
| A later reader of client sources needs a field that the file does not hold. | The format has a version. Add the field in a new version when the reader is specified. |
| The bundle `origin` breaks a check of slice 7 that expects a source environment. | Change `checkBundle` and the import plan in one task, with tests. |

## Open questions

For James, also in [his version](slice-11-build-from-specification-james.md#what-we-need-from-you). Nic gave provisional answers on 2026-12-03, and the Newsagents set gave evidence on 2026-12-04. James signed off on 2026-12-16 (reported by Nic). He answered questions 2 and 3. His sign-off accepts the provisional answers to questions 1 and 4 to 7.

1. Which finished Acturis-fed scheme is the best reference for the conventions and the compare? The inputs hold a Newsagents set built on the Shops and Salons framework. Provisional (Nic, 2026-12-03): the Newsagents scheme on the Shops and Salons framework. Nic exports it with slice 7 as the reference bundle.
2. Should a `FOLLOWS` trigger become a SchemeServe trigger, or does Acturis decide which questions it sends? Evidence (2026-12-04): the Newsagents set has no question triggers, and its six page triggers only hide fixed pages. That suggests Acturis decides. Answered by James on 2026-12-16: Acturis decides which questions it sends. The build makes no trigger from `FOLLOWS`. Coverage shows each one as not built, with the reason "trigger left to Acturis".
3. How should a Power List be held: as text that stores the answer Acturis sends, as a drop-down, or as a lookup? Provisional (Nic, 2026-12-03): a lookup. The build writes the list as a lookup in the bundle, and the slice 7 import creates it. The question is a drop-down on that lookup. Reopened (Nic, 2026-12-04): the Newsagents set holds Trade and Occupancy as two Text columns each, the description and the Acturis value, with no lookup. The probable reason is that Acturis is the master of these lists. A lookup linked to the Acturis lists, kept up to date by Assist, is a candidate for the whole integration. Answered by James on 2026-12-16: Nic's view is right. A Power List is held as a lookup, and Assist can update its rows. Changed by Nic on 2026-12-24: the default is Text, because Core refuses a quote when a lookup answer is empty or not in the list. The person can still choose the lookup.
4. How should a repeated part be held: a MultiPage with a column for each question, or numbered repeats? Provisional (Nic, 2026-12-03): a MultiPage, with one column for each question. A nested part flattens into columns.
5. Which pages and questions does every Acturis scheme have that the workbook does not, such as the underwriting pages and the Acturis reference? Should the build copy them from the reference scheme? Provisional (Nic, 2026-12-03): copy them from the reference bundle. Each copied page names the reference as its source.
6. What is the "new mapping to do" after a new question set? Is it in scope for Assist? Provisional (Nic, 2026-12-03): it is the Acturis integration mapping, and it is out of scope for slice 11.
7. Acturis can send a Yes/No answer as `1` or `0`, not Yes or No, so some Acturis sets hold Yes/No questions as Text (2026-12-03). Must a Yes/No row of the workbook become a Text question? The answer becomes a named convention. Provisional (Nic, 2026-12-03): Text. A Yes/No row becomes a Text question that stores what Acturis sends.

For Nic:

8. Answered by Nic on 2026-12-03: [the changes to the slice order](#changes-to-the-slice-order) are approved.
9. Answered on 2026-12-03: James wants a build of a new scheme from nothing. A build into an existing scheme is not in this slice.
10. Answered by Nic on 2026-12-03: the endorsement load comes first, as phase 1.
11. Answered by Nic on 2026-12-03: no sample is needed yet. Phase 1 starts from the slice 7 endorsement format and designs no reader of a client source. See [The endorsement load](#the-endorsement-load).
