---
cardLabel: S12
type: Guide
title: "Plan: Slice 12, ratings in the bundle"
description: Ordered tasks with acceptance criteria and checkpoints for slice 12 Part A. First the rating records in the bundle and the export. Then the mapped rating and the ratings step of the import plan. Then the mapped rating files, which give the client move. Then the rating post, built and turned off.
tags: [plan, slice-12, rating, bundle]
timestamp: 2026-12-18T00:00:00Z
---

# Plan: Slice 12, ratings in the bundle

Status: draft for Nic, 2026-12-18.
Spec: [Slice 12, ratings in the bundle and the rating generator](slice-12-ratings.md). The plan of record is this file. `/build` reads it directly.

All commands run in `ss-assist-app/` under Node 22. Each task ends with `pnpm test` and `pnpm build` passing.
The spec holds the design. A task cites the spec and does not restate it. Read the cited section before you start a task.

This plan covers Part A only. Part B, the generator, gets its tasks in a later change to this plan, after Part A is in use.

## Overview

Part A builds in four phases. Phases 1 and 3 each end with a feature that Nic can use in the UI on dev.

1. **Phase 1, the export.** Tasks 1 to 3. The bundle holds each live rating of the scheme.
2. **Phase 2, the import plan.** Tasks 4 to 7. The proposal shows each mapped rating, with its blocks, its groups, and the target ratings that a post would replace.
3. **Phase 3, the rating files.** Tasks 8 and 9. The import gives a ZIP of mapped rating files. This phase gives the client move.
4. **Phase 4, the post.** Tasks 10 and 11. The post step is built and tested, but the import does not call it.

## Facts found while planning

| Fact | Source |
|---|---|
| The export reads the ratings only when the person chooses Lookups. It keeps only the lookup names. | `src/ui/bundle/useExport.ts:465-478`, `src/ui/bundle/export-ratings.ts` |
| The rules go in the bundle as records with id slots. Ratings can follow the same form. | `src/domain/bundle/scheme.ts:377`, `src/domain/bundle/rules.ts` |
| `tokenSlots` finds the risk group tokens in a text, with the risk group ids of the source set. | `src/domain/bundle/question-set.ts:84-140` |
| The engine's reader takes the parameter of a header from the part after the first `:` only. A parameter that holds `:` loses its end in a CSV file. | `src/domain/bundle/rating-lookups.ts:174-178` |
| The engine's reader drops a row whose first cell is empty, and splits a file at each line break. A value with a line break cannot go in a CSV file. | `src/domain/bundle/rating-lookups.ts:124-170` |
| `GET /ratings?schemes={id}` gives each rating with its record type, insurer, risk group, and effective dates. One read answers query R5 for one scheme. | `RA/Models/RatingScheme.cs:20-60` |
| The import step runner is 1608 lines long. New step logic goes in new modules. | `src/ui/bundle/import-steps.ts` |

## Task list

### Phase 1: The export

#### Task 1: Rating records in the bundle

**Description:** Add the bundle kind `ratings` and the unit kind `rating`. A new pure module makes one bundle record from each rating read, with its slots. See the spec, "Part A, Export", steps 1 to 5. The slots are the scheme, the insurer, and the risk group. Each risk group token in a name, a parameter, or a value also gets a slot. So does each lookup that the rating names by its id. Risk group 0 has no slot. The manifest entry gives the insurer, the risk group, the record type, the effective dates, the counts of tables and rows, and an expired mark.

**Acceptance criteria:**
- [ ] A rating record holds the raw JSON of the read and a slot for each id kind of the spec.
- [ ] `checkBundle` accepts a bundle with ratings. A bundle with no ratings checks as before.
- [ ] A rating with an effective end date before the export date has the expired mark.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** None.
**Files likely touched:** `src/domain/bundle/types.ts`, `src/domain/bundle/ratings.ts` (new), `src/domain/bundle/manifest.ts`, `src/domain/bundle/check.ts`, tests.
**Estimated scope:** M.

#### Task 2: The export keeps the ratings

**Description:** Change `readRatingLookups` so that it keeps each rating read. The export reads the ratings when the person chooses Lookups, Ratings, or both, and it reads each rating once. With Ratings, `buildSchemeBundle` adds the records of Task 1. A failed read puts the rating in `unmoved` with the reason, and Task 17's `lookupSources.ratings: "unread"` comes from the same read. A 404 read gives no entry. `summary.md` lists the ratings. See the spec, "Part A, Export", steps 2, 8, and 9.

**Acceptance criteria:**
- [ ] An export with Ratings holds one record for each live rating that the list gives.
- [ ] An export with Lookups and Ratings reads each rating once.
- [ ] A failed read is in `unmoved` and in `lookupSources`. A 404 read is in neither.

**Verification:** `pnpm test`, `pnpm build`. Manual check: Nic exports a labs scheme with Ratings. `summary.md` lists each rating with its insurer, risk group, record type, and dates.
**Dependencies:** Task 1.
**Files likely touched:** `src/ui/bundle/export-ratings.ts`, `src/ui/bundle/useExport.ts`, `src/domain/bundle/scheme.ts`, `src/domain/bundle/summary.ts`, tests.
**Estimated scope:** M.

#### Task 3: The Ratings kind and the cut

**Description:** Add Ratings to the kinds on the Export screen. The whole-scheme export chooses it by default. A cut by risk group keeps the main ratings only with Main, and each rating of a chosen risk group. A cut by insurer keeps the ratings of the chosen insurers. An empty ratings list shows the account note. See the spec, "Part A, Export", steps 6 and 9.

**Acceptance criteria:**
- [ ] The Export screen shows the count of ratings in the cut.
- [ ] Each cut test of the spec gives the right ratings.
- [ ] An export with no ratings says that SchemeServe lists only the ratings of the account of the signed-in user.

**Verification:** `pnpm test`, `pnpm build`. Manual check: Nic exports a cut by one risk group, and the bundle holds only its ratings.
**Dependencies:** Task 2.
**Files likely touched:** `src/domain/bundle/cut.ts`, `src/ui/bundle/ExportPanel.tsx`, `src/ui/bundle/useExport.ts`, tests.
**Estimated scope:** M.

### Checkpoint: The export
- [ ] Tests pass and the build is clean.
- [ ] Nic exports a labs scheme with ratings, and the bundle holds each live rating.

### Phase 2: The import plan

#### Task 4: The mapped rating

**Description:** A new pure module maps one rating record to a `RatingBody` for the target. It uses `remapRecord` for the slots and `applyRatingChanges` for the question name choices. Then it runs the checks of the spec, "Part A, Import plan", step 5. These are `ratingLimits`, an insurer that is not on the target scheme, and a question name that the target set does not hold. Add two checks for the CSV file: a parameter that holds `:`, and a value with a line break. Each check gives a reason in words.

**Acceptance criteria:**
- [ ] A mapped rating holds only target ids. An id with no target blocks the rating.
- [ ] A question name choice changes each name in a condition, an action, and a formula.
- [ ] Each check of step 5 and each CSV check blocks the rating with its reason.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 1.
**Files likely touched:** `src/domain/bundle/rating-import.ts` (new), `src/domain/bundle/remap.ts`, tests.
**Estimated scope:** M.

#### Task 5: The ratings step in the import plan

**Description:** Add the step kind `ratings` after `publish`. A rating that names a risk group other than 0 makes Publish required, with the existing text. A rating whose insurer the person leaves out is left out by dependency. The plan groups the mapped ratings by target scheme, insurer, and risk group, and marks each group with more than one rating. The person can leave out a rating. See the spec, "Part A, Import plan", steps 1, 2, 6, and 8.

**Acceptance criteria:**
- [ ] A bundle with ratings gives a `ratings` step after `publish`.
- [ ] A rating of a risk group makes Publish required. A main rating does not.
- [ ] A group with more than one rating has a mark. A left-out rating is not in the step.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 4.
**Files likely touched:** `src/domain/bundle/rating-plan.ts` (new), `src/domain/bundle/import-plan.ts`, `src/domain/bundle/import-choices.ts`, tests.
**Estimated scope:** M.

#### Task 6: The target ratings of an existing scheme

**Description:** In existing mode, read the live ratings of the target scheme with `listRatingIds` and `getRating`. For each mapped rating, find the newest live target rating of the same scheme, insurer, and risk group. That is the rating that a post would replace (Core fact 4). The plan shows it. A failed read of the target ratings is a warning, not a block, because Phase 3 makes no write. See the spec, "Part A, Import plan", step 7.

**Acceptance criteria:**
- [ ] Each mapped rating names the target rating that a post would replace, or none.
- [ ] A failed target read shows a warning on the step.
- [ ] A new-scheme import reads no target rating.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 5.
**Files likely touched:** `src/ui/bundle/target-read.ts`, `src/domain/bundle/target-scheme.ts`, `src/domain/bundle/rating-plan.ts`, tests.
**Estimated scope:** M.

#### Task 7: The ratings in the proposal

**Description:** Show the ratings step in the import proposal. Each rating shows its target insurer, risk group, record type, dates, and size. It shows the expired mark, the group mark, the target rating that a post would replace, and each block with its reason. The person can leave out a rating, and the choice stays with the other import choices. The step says that Assist gives rating files and does not post a rating until Core R20 is on the target.

**Acceptance criteria:**
- [ ] The proposal shows each rating of the plan with each mark and block of Tasks 4 to 6.
- [ ] A leave-out choice changes the plan and stays after a reload.
- [ ] The step text names R20 and the rating files.

**Verification:** `pnpm test`, `pnpm build`. Manual check: Nic imports a bundle with ratings on dev into a new scheme and into an existing scheme. He reads the ratings step.
**Dependencies:** Tasks 5 and 6.
**Files likely touched:** `src/ui/bundle/RatingsReview.tsx` (new), `src/ui/bundle/ImportProposal.tsx`, `src/ui/bundle/useImport.ts`, tests.
**Estimated scope:** M.

### Checkpoint: The import plan
- [ ] Tests pass and the build is clean.
- [ ] Nic sees each rating of a labs bundle in the proposal, with its target ids and its blocks.

### Phase 3: The rating files

#### Task 8: The rating file builder

**Description:** A new pure module builds one CSV file from one mapped rating. The form is in the spec, "Part A, Interim: mapped CSV files", steps 2 to 4. It also builds the file name and the list of files. The list gives each file with its target insurer, risk group, record type, and effective dates.

**Acceptance criteria:**
- [ ] `ratingCsvItems` reads each built file to the items of the mapped rating, in order.
- [ ] A value with a comma, a double quote, or `£` reads back the same.
- [ ] Two date versions of one slot get two different file names.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 4.
**Files likely touched:** `src/domain/bundle/rating-csv.ts` (new), tests.
**Estimated scope:** S.

#### Task 9: The ratings step gives the files

**Description:** The `ratings` step of the import run makes no write. After the publish step, it builds the file of each rating that passes the checks. It offers one ZIP with the files and the list. In existing mode with no publish step, the step uses the risk group ids of the published target set. The import result names each rating that has no file, with the reason. A test proves that the import sends no `POST /ratings`. See the spec, "Part A, Interim: mapped CSV files", steps 5 and 6.

**Acceptance criteria:**
- [ ] After a new-scheme import, the person can download the ZIP of rating files and the list.
- [ ] Each file holds only target ids.
- [ ] No import run sends `POST /ratings` or `POST /ratings/drafts`.

**Verification:** `pnpm test`, `pnpm build`. Manual check: Nic imports a labs scheme with ratings to another labs site. He uploads the files in the admin screens. A quote on the new scheme gives the same premium as on the source scheme. He tests one file with `£` and a quoted comma first.
**Dependencies:** Tasks 7 and 8.
**Files likely touched:** `src/ui/bundle/rating-files-step.ts` (new), `src/ui/bundle/import-steps.ts`, `src/ui/bundle/useImportEnd.ts`, `src/ui/bundle/import-result.ts`, tests.
**Estimated scope:** M.

### Checkpoint: The client move
- [ ] Tests pass and the build is clean.
- [ ] Nic moves the client scheme with its ratings from one labs site to another labs site.
- [ ] Spec success criteria 1 to 6 are met.

### Phase 4: The post, turned off

#### Task 10: The rating post step

**Description:** A new step posts the mapped ratings one at a time with `createRating`. It reads back each new rating and compares it with `sameRatingContent`. It records each new rating id in the import map, so that a run again skips it. After the last post, it reads the ratings list again and reports each rating of the plan that is not live. A failed post stops the step, and a run again continues from that rating. No import run calls the step. Nic decides how to turn it on. See the spec, "Part A, The post, for when R20 is on the target".

**Acceptance criteria:**
- [ ] With a fake API, the step posts in order, reads back, and records each id.
- [ ] A rating that Core deleted after its post shows in the report.
- [ ] A run again after a failed post continues from that rating and posts no rating twice.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 9.
**Files likely touched:** `src/ui/bundle/rating-post-step.ts` (new), `src/domain/bundle/import-map.ts`, tests.
**Estimated scope:** M.

#### Task 11: The docs

**Description:** Update the docs for Part A. The slice 7 spec line "Ratings wait for slice 12" links to the slice 12 spec. `docs/deferred-checks.md` gets each manual check that Nic leaves for later. The slice 12 spec records what the build found, such as the admin upload behaviour. Run the ASD-STE100 linter on each changed doc.

**Acceptance criteria:**
- [ ] The slice 7 spec and the slice 12 spec match the build.
- [ ] Each changed doc has 0 hard violations from the linter.

**Verification:** the linter.
**Dependencies:** Task 10.
**Files likely touched:** `docs/specs/doing/slice-7-scheme-export-import.md`, `docs/specs/doing/slice-12-ratings.md`, `docs/deferred-checks.md`.
**Estimated scope:** S.

### Checkpoint: Complete
- [ ] Each success criterion of Part A in the spec is met. Criterion 7 is met with the fake API.
- [ ] Tests pass offline. No test calls SchemeServe.

## Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| The admin upload does not read the files as the engine's reader does, or does not read UTF-8. | High for Task 9 | Nic tests one file with `£` and a quoted comma on labs before the full move. |
| `import-steps.ts` and `import-plan.ts` grow further. | Medium | New logic in `rating-plan.ts`, `rating-files-step.ts`, and `rating-post-step.ts`. The review checks the size of each change to the two files. |
| A large scheme has many ratings, so the export and the bundle get larger. | Medium | Each rating is one unit. Task 1 finds how `planBatches` treats a unit over the size limit, and adds a test for a large rating. |
| The engine selects among ratings in a way that Assist does not know (Core fact 12). | Medium | Query R5 shows the groups of the client scheme. Nic checks a quote of each record type after the move. |

## Open questions

- Query R5 for the client scheme needs the environment, the master account id, and the scheme id. Nic gives them, and approves the ss-query run.
