---
cardLabel: S12
type: Guide
title: "Plan: Slice 12, ratings and rates in the bundle"
description: Ordered tasks with acceptance criteria and checkpoints for slice 12. First the rating records in the bundle and the export. Then the mapped rating and the ratings step of the import plan. Then the mapped rating files and the First Premium post, which give the client move. Then the rates of the Rates & Fees panel. Part B then builds the ratings of a specification, with buildings and contents first.
tags: [plan, slice-12, rating, bundle]
timestamp: 2026-12-18T00:00:00Z
---

# Plan: Slice 12, ratings and rates in the bundle

## Where this stands

2026-12-31, branch `feat/slice-12-fixed-premiums`. All its commits, up to `c124b7a2`, are in `feat/build-join-all`. They are not in `main` yet.

- **Done:** fixed premiums, percentages of other premiums, and the questions about words that the rating does not use (Task 24). The check of the risk groups after Publish is also done. In a later run with the file of the ratings only, it checks that each fixed premium has a risk group. It cannot tell if that risk group is the one of the cover.
- **Done:** an option that the rate table does not name refers by default (`no-rate.ts`, Task 24). It does not stop the import.
- **Done:** the targeted tests of these parts pass. The full suite did not run on this branch.
- **Done:** the changes after the review of `45e9fede`. Each word of a price that the reading did not use now goes to the person (`price-words.ts`, `price-text.ts`, `left-texts.ts`).
- **Done:** the last round after the review of `a48ff675`. The header, the line above, and the title of each price now go to the person too.
- **Done:** a specification with its prices in prose, and with its rate table in another file (`sentences.ts`, `to-come.ts`, Task 24). These commits are after `c124b7a2`, and they are not in `feat/build-join-all` yet.
- **Open:** the words that still pass with no question ("Words that wait", Task 24).
- **Open:** a full rate table that a person types in place. Now the person can type one price for the cover.
- **Open:** loss of rent with its own minimum, and a rating for an add-on group (Task 24). A guessed price waits for an answer from Nic (Task 24b).
- **Not proved:** nobody posted a rating with a fixed premium to dev. F31 and F32 in `engine-facts.ts` need that test.
- **Dev check, one `Always Run` referral:** post one, and make a new business quote, an adjustment, and a renewal. Each one must refer.
- **Dev check, a cancellation:** cancel a case of that scheme, and see if the `Always Run` rule also refers the cancellation.
- **Next step:** the full gate on `feat/build-join-all`.

Status: draft for Nic, 2026-12-18.
Spec: [Slice 12, ratings in the bundle and the rating generator](slice-12-ratings.md). The plan of record is this file. `/build` reads it directly.

All commands run in `ss-assist-app/` under Node 22. Each task ends with `pnpm test` and `pnpm build` passing.
The spec holds the design. A task cites the spec and does not restate it. Read the cited section before you start a task.

Tasks 1 to 14 are Part A. Tasks 15 to 27 are Part B, the generator, added on 2026-12-30.

## Overview

Part A builds in five phases. Phases 1, 3, 4, and 5 each end with a feature that Nic can use in the UI on dev.

1. **Phase 1, the export.** Tasks 1 to 3. The bundle holds each live rating of the scheme.
2. **Phase 2, the import plan.** Tasks 4 to 7. The proposal shows each mapped rating, with its blocks, its groups, and the target ratings that a post would replace.
3. **Phase 3, the rating files.** Tasks 8 and 9. The import gives a ZIP of mapped rating files. This phase gives the client move.
4. **Phase 4, the First Premium post.** Task 10. The import posts each First Premium rating that the rule of the spec allows. The other ratings stay in the files.
5. **Phase 5, the rates.** Tasks 11 to 14. The bundle holds the rates of the Rates & Fees panel. An AdmSuperUser import writes them. An Administrator import gives a list of values.

Part B builds in four phases. Each one ends with a price that Nic can check on dev.

6. **Phase 6, buildings and contents.** Tasks 15 to 21. The First Premium rating, with the policy fee and the policy minimum.
7. **Phase 7, loadings.** Tasks 22 and 23. The loadings, the discounts, and the evaluation.
8. **Phase 8, optional covers.** Tasks 24 and 25.
9. **Phase 9, adjustment and renewal.** Tasks 26 and 27. The files that the person uploads.

Nic changed the plan on 2026-12-18: the First Premium post comes before R21, and the rates are part of slice 12. R20 became R21, because R20 was taken.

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
| An AdmSuperUser can write a rate. An Administrator cannot. The rates list gives the risk group id and the question name id, but no name. | Spec, Core facts 15 to 18 |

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

Status: done. The RED commits are `test(bundle): failing test for rating records in the bundle` and `test(bundle): failing test for the review findings of the rating records`. The bundle format version stays 1, because the new fields are optional. An older Assist build that opens a bundle with ratings reports `malformed-manifest`. `ratings.ts` adds the `Basic_<id>` and `Net_<id>` tokens for ratings only. The rating body is an allowlist with no account field, audit field, or rating id.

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

Status: done. With the Ratings kind, a failed read of the ratings list stops the export, as a failed read of the rules list does. With Lookups only, the export goes on with a warning, as before. A failed rating read goes in `unmoved` with a fixed reason and a code. The rating slots also go in the references. `QUESTION_PARAMETER` moved to the leaf module `question-parameter.ts`, to break an import loop.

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

Status: done. Ratings is chosen by default with the question set, so a default export also reads the ratings list. A failed list read stops the export and tells the person to clear Ratings to export without them. A rating under insurer 0 goes with each cut by insurer. A rating of a risk group that the set does not have is kept. A failed rating read stays in `unmoved` in each cut.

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

Status: done. `mappedRating` in `rating-import.ts` takes `resolve` from `mapResolver` and a list of target names. Task 5 gives the target names after the import. They include the target rate names, such as `Basic_<id>`. `rating-names.ts` exports `ratingNameChanges`, `checkedQuestionNames`, and `ratingNameKey`. Slice 15 uses the same functions. Insurer 0 blocks a rating, because Core refuses it (`Rating.cs:18`). A colon in an item name or a parameter, or a line break, blocks a rating for the CSV file. A post can send a formula with a colon. So Task 10 must check the CSV limits only for the ratings that go in the files.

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

Status: done. `rating-plan.ts` gives `planRatings`. Each rating is `mapped` (with its body), `pending` (with what it waits for), or `blocked` (with reasons). A target id that exists only after the import keeps a rating pending. The checks run with a temporary id, but no body and no reason keeps it. A new insurer in an existing scheme blocks the rating with its own reason, because a new insurer does not join an existing scheme (R12). The step runner gives `not run` for the ratings step until Tasks 9 and 10. Only an existing scheme that Assist read gives the target names, and that read has no charge or modifier names. Task 6 must add them.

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

Status: done. Each planned rating gets a `target` state. `read` gives the live ratings of its group, newest first, and `replaces`, the newest one that a post would delete. `new` means that the import creates the scheme, insurer, or risk group. `unread` gives the reason. The newest rating has the highest id, as Core's delete picks it (`RatingsDb.cs:341-345`). A failed target read gives a warning, not a block. Core lists ratings only for schemes of the user's master account (`RatingsDb.cs:92`), but its post does not refuse a shared scheme. So Assist reads the target ratings only when the scheme's owner account is the session account. A missing value, another owner, or a scheme shared to the session account gives `unread`. Task 10 must not post to a group that is `unread`. The target names now come from the saved set, as Core's post check builds them (`RatingsService.cs:83-119`), the charge and modifier names included.

#### Task 7: The ratings in the proposal

**Description:** Show the ratings step in the import proposal. Each rating shows its target insurer, risk group, record type, dates, and size. It shows the expired mark, the group mark, the target rating that a post would replace, and each block with its reason. The person can leave out a rating, and the choice stays with the other import choices. The step says that Assist gives rating files and does not post a rating until Core R21 is on the target.

**Acceptance criteria:**
- [ ] The proposal shows each rating of the plan with each mark and block of Tasks 4 to 6.
- [ ] A leave-out choice changes the plan and stays after a reload.
- [ ] The step text names R21, the First Premium post, and the rating files.

**Verification:** `pnpm test`, `pnpm build`. Manual check: Nic imports a bundle with ratings on dev into a new scheme and into an existing scheme. He reads the ratings step.
**Dependencies:** Tasks 5 and 6.
**Files likely touched:** `src/ui/bundle/RatingsReview.tsx` (new), `src/ui/bundle/ImportProposal.tsx`, `src/ui/bundle/useImport.ts`, tests.
**Estimated scope:** M.

Status: done. `RatingsReview.tsx` shows the ratings step under Steps in the import proposal. It shows the step text and the counts. It shows each rating with its facts, state, marks, target facts, and leave-out action. A leave-out goes through `edits.leftOutUnits`, so it stays after a reload, and Put back works. In a group of more than one rating, the text says that only the first post replaces the live rating. It also says that only the last post stays live. Risk groups show by target id or as the main rating, because the plan has no risk group names.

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

Status: done. `rating-csv.ts` gives `ratingCsv`, `ratingFileName`, `ratingFileList`, and `ratingFileListCsv`. A CSV file cannot hold a condition range: Core's reader and writer use only the value (`RatingsService.cs:290-298`, `:383-386`). So the builder refuses a rating with a range other than 0, and that rating needs the post. Each line ends with CRLF. Two ratings with the same name get a `-2`, `-3` suffix. The list gives the insurer by id. Task 9 can add the names.

#### Task 9: The ratings step gives the files

**Description:** In this task, the `ratings` step of the import run makes no write. Task 10 adds the First Premium post. After the publish step, the step builds the file of each rating that passes the checks. It offers one ZIP with the files and the list. In existing mode with no publish step, the step uses the risk group ids of the published target set. The import result names each rating that has no file, with the reason. A test proves that the import sends no `POST /ratings`. See the spec, "Part A, Interim: mapped CSV files", steps 5 and 6.

**Acceptance criteria:**
- [ ] After a new-scheme import, the person can download the ZIP of rating files and the list.
- [ ] Each file holds only target ids.
- [ ] No import run sends `POST /ratings` or `POST /ratings/drafts` before Task 10.

**Verification:** `pnpm test`, `pnpm build`. Manual check: Nic imports a labs scheme with ratings to another labs site. He uploads the files in the admin screens. A quote on the new scheme gives the same premium as on the source scheme. He tests one file with `£` and a quoted comma first.
**Dependencies:** Tasks 7 and 8.
**Files likely touched:** `src/ui/bundle/rating-files-step.ts` (new), `src/ui/bundle/import-steps.ts`, `src/ui/bundle/useImportEnd.ts`, `src/ui/bundle/import-result.ts`, tests.
**Estimated scope:** M.

Status: done. `rating-files-step.ts` runs `planRatings` again with the import map. It builds a file for each mapped rating that is kept. It gives the files and `rating-files.csv` as one ZIP in memory. The list holds insurer and risk group names. The step sends only GET requests. A batch with a ratings step is never recorded as done, so each run builds the files again. Task 10 must record each posted rating in the map. The step fails only on a read failure. A rating with no file is listed with its reason, and a rating whose state changed since the proposal gets a note.

### Checkpoint: The client move
- [ ] Tests pass and the build is clean.
- [ ] Nic moves the client scheme with its ratings from one labs site to another labs site.
- [ ] Spec success criteria 1 to 6 are met.

### Phase 4: The First Premium post

#### Task 10: The First Premium post

**Description:** A new step posts the First Premium ratings that the rule of the spec allows, one at a time, with `createRating`. See the spec, "Part A, The post". The step runs before the step text offers the files, and the files hold each other rating. It reads back each new rating and compares it with `sameRatingContent`. It records each new rating id in the import map, so that a run again skips it. After the last post, it reads the ratings list again and reports each rating of the plan that is not live. A failed post stops the step, and a run again continues from that rating. The step text tells the person to upload the files only after the import ends. The post of the other record types stays off. Nic decides how to turn it on after R21.

**Acceptance criteria:**
- [ ] The step posts only a First Premium rating that the rule allows. It posts no Adjustment or Renewal rating.
- [ ] With a fake API, the step posts in order, reads back, records each id, and reports a rating that Core deleted.
- [ ] A run again after a failed post continues from that rating and posts no rating twice. A run again after a manual upload posts nothing that deletes the upload.

**Verification:** `pnpm test`, `pnpm build`. Manual check: Nic imports the first target scheme to another labs site. The 23 First Premium ratings are live after the import, and the files hold the other 36.
**Dependencies:** Task 9.
**Files likely touched:** `src/ui/bundle/rating-post-step.ts` (new), `src/domain/bundle/rating-plan.ts`, `src/domain/bundle/import-map.ts`, tests.
**Estimated scope:** M.

Status: done. `rating-post-step.ts` posts each First Premium rating that the rule allows, one at a time, then reads it back and records its id in the import map. The rule counts the First Premium ratings of each target group across all manifest entries, and an unknown target blocks the post. Before each post, Assist reads the scheme and the live ratings of the group again, with the owner check. It does not post when the group changed since the proposal, or when the newest live rating is not First Premium. It also does not post when Assist posted the newest live rating for another source rating. Such a rating goes to the files with the reason. A new live First Premium rating with the same content is recorded as posted, so an unknown result never gives a second post. A colon or a line break blocks only the file, not the post. Live is refused before any request. The first post reads about 60 ratings, and each later post makes 3 requests.

#### Task 10b: The ratings review text and the routes of a rating

**Description:** Nic tested an import of only ratings into the existing scheme 89131 on dev (2026-12-19). Many blocks and notes were wrong or unclear. See the spec, "What the build found", "Review of a ratings-only import". This task makes each rating show one route: post, file, or not moved. It also changes the text of the proposal, the mapping review, and the write button. The text must match an import into an existing scheme, and an import of only ratings.

**Acceptance criteria:**
- [ ] An empty item name or value blocks only the post. An Adjustment or Renewal rating with an empty item goes in the files. A First Premium rating with an empty item goes in the files, with the reason. The text names the table, the row, and the column of the first empty item, and gives the count of the others.
- [ ] A name of the form `<base>_IndexLevel<n>` is a reserved name when `<base>` is `Basic_<id>`, `Net_<id>`, `Commission_<id>`, or `CommissionFromInsurer_<id>` for a target risk group. It gives no name warning. The rating keeps its post route, and Core decides at the post.
- [ ] A rating that neither the post nor a file can move shows the state "not moved" with the reason. The summary counts it apart from "mapped", and the proposal says that the `Confirm` button does not move it.
- [ ] The group note counts only the ratings of the group that Assist posts. "Only the last post stays live" and "Each later post" show only when the import posts more than one rating of the group. A rating that Assist does not post shows no replace text.
- [ ] A name warning on a rating that Assist does not post has no post sentence. In existing mode, a name warning names "the last saved question set of scheme <id>", not "the target question set after the import".
- [ ] In existing mode, the Scheme row of the mapping review shows the target scheme as matched. The question set and page id rows do not show "Create".
- [ ] For a bundle with no rules, the import-into text and the rule match section do not talk about rules.
- [ ] The text of the `Confirm` button lists only the kinds of the included steps. The time estimate counts only the rules of the included steps.
- [ ] The ready text of the proposal gives the counts of ratings to post, ratings in the files, and ratings not moved.

**Verification:** `pnpm test`, `pnpm build`. Manual check: Nic loads the ratings-only bundle into scheme 89131 on dev, and each rating shows one route with a clear reason.
**Dependencies:** Task 10.
**Files likely touched:** `src/domain/change/rating-names.ts`, `src/domain/bundle/rating-import.ts`, `src/domain/bundle/rating-plan.ts`, `src/domain/bundle/import-plan.ts`, `src/ui/bundle/RatingsReview.tsx`, `src/ui/bundle/MappingReview.tsx`, `src/ui/bundle/ImportPanel.tsx`, tests.
**Estimated scope:** M.

Status: built, on `main`. Nobody checked its criteria one by one. The code commits are `bb853206`, `912e78b7`, and `0c192b1f`, with the RED commits before them. The plan records no check on dev.

#### Task 10c: Try the post of a rating with an empty item

**Description:** Task 10b made an empty item name or value block the post. Nic tested ratings 153035 and 153037 on dev (2026-12-19). Each has 22 empty items and a range condition, so neither the post nor a file moved it. The empty items can be the values of range conditions, and the source of Core was wrong for names before. See the spec, "Review of a ratings-only import".

**Acceptance criteria:**
- [ ] An empty item gives a warning on the rating, not a post limit. The warning names the table, the row, and the column of the first empty item, and gives the count of the others.
- [ ] A First Premium rating with an empty item keeps its post route under the post rule. The run posts it.
- [ ] When Core refuses that post with a 400, the step shows the message of Core. The rating goes in the files when a file can hold it. Otherwise it is not moved.

**Verification:** `pnpm test`, `pnpm build`. Manual check: Nic imports the ratings-only bundle into scheme 89131 on dev. Ratings 153035 and 153037 show the route "post" with the warning.
**Dependencies:** Task 10b.
**Estimated scope:** S.

Status: done, on `main`. The code commit is `408cab08`, with the RED commit `ca5fe28d`. The plan records no check on dev.

#### Task 10d: Strip historic tables and change GetCover before the post

**Description:** Nic imported the ratings of scheme 4047 from labs into scheme 88393 on dev (2026-12-21). Core refused each of the 12 posts. Most posts failed on question names that scheme 88393 does not have. Ben says that these names are historic data. One post failed on the condition name `GetCover`, and Ben says that `Cover` does the same work. See the spec, "Import of scheme 4047 from labs into scheme 88393 on dev".

**Acceptance criteria:**
- [ ] Before the post, Assist checks each item name and parameter with Core's rules. A table with a question name that the target names do not have is a historic table.
- [ ] The posted body has no historic table. Each other table, row, and item is the same as in the bundle. A rating with no table left is blocked.
- [ ] In the posted body, each condition `GetCover` is `Cover`, with the same parameter. A rating file keeps `GetCover`.
- [ ] An `_IndexLevel<n>` name that the target names do not have is not historic. Assist does not strip its table by default, so the rating goes in the rating files when a file can hold it.
- [ ] For each table with an `_IndexLevel<n>` name, the proposal gives a Strip action. After the strip, the rating has the post route if no other block applies. The choice stays after a reload, and the person can undo it. See [R23](/docs/core-issues/r23-rating-post-index-level-names.md).
- [ ] An unknown condition or action name other than `GetCover` blocks the post.
- [ ] The proposal shows each stripped table, with its index and its missing names, and each `GetCover` change. The strip is on by default. A Keep action sends the rating to the rating files and stays after a reload.
- [ ] The step state is "failed" when the step moves no rating. The result gives one line for each rating.

**Verification:** `pnpm test`, `pnpm build`. Manual check: Nic imports the ratings of scheme 4047 into scheme 88393 on dev. The China rating 118259 is live after the run.
**Dependencies:** Task 10c.
**Files likely touched:** `src/domain/bundle/rating-import.ts`, `src/domain/bundle/rating-plan.ts`, `src/ui/bundle/rating-post-step.ts`, `src/ui/bundle/RatingsReview.tsx`, `src/ui/bundle/import-steps.ts`, tests.
**Estimated scope:** M.

Status: done (2026-12-21). `rating-strip.ts` builds the posted body. The strip applies only to a First Premium rating that the group rule posts. A rating with no table left after the strip keeps its file, and the file holds each table. With no target names, the proposal strips a pending rating with the names of the bundle's own question set. The run posts a rating only when its strip at run time is the same as the strip in the proposal. Otherwise the rating goes in the rating files. In a later batch with no question set in the bundle, the proposal shows no strip. So a rating with a strip at run time goes in the rating files, also when its only change is `GetCover`. The wiring of the bundle names in `buildImportPlan` has no test of the whole path yet.

#### Task 10e: A rating file holds a range in the value text

**Description:** Task 8 refused a file for each rating with a range, because Core's CSV reader and writer hold only the value. But the value text of a range item holds the range, such as `1-999`. In the bundle of scheme 4047, each of the 180 range items has the value `<min>-<max>`, equal to its range. So the range rule stopped 24 ratings from going in the files, the main ratings included. See the spec, "Rating files".

**Acceptance criteria:**
- [ ] A rating gets a file when the value text of each range item is `<min>-<max>`, and the two numbers equal `rangeMin` and `rangeMax`.
- [ ] A rating with a range that differs from its value text gets no file. The reason names the table, the row, the column, the value, and the range of the first such item.
- [ ] The file writes the value text as it is in the bundle.
- [ ] The routes, the counts, and the review text follow the new rule.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 10d.
**Estimated scope:** S.

Status: done (2026-12-21). `rating-csv.ts` gives a file when each range condition has the value `<min>-<max>` with the same decimals as its range. On the bundle of scheme 4047, each of the 37 ratings passes, and the 24 ratings with a range get a file. The check also accepts spaces, negative bounds, and zeros at the start or end of a number. The bundle has only zeros at the end, such as `9.00-9.00`. Nic decided that no upload test is needed. SchemeServe's own download writes each value only, with the range in the value text, and underwriters have uploaded such files for years. For a range item, the file of Assist holds the same text as that download.

#### Task 10f: Names with spaces, and a choice to strip a table with an unknown name

**Description:** Two ratings of scheme 4047 have the action `RemoveAllEndorsements ` with a space at the end. Assist refuses the post, but Core accepts the name. One rating has the condition `Terrorism`, which Core does not know. Nic decided that the person can strip such a table, as for an `_IndexLevel<n>` name. See the spec, "Import of scheme 4047 from labs into scheme 88393 on dev".

**Acceptance criteria:**
- [x] Assist trims the spaces at the start and end of a condition or action name before it checks the name. The posted body and the file keep the name as it is in the bundle.
- [x] A table with a condition or action name that Core does not know, other than `GetCover`, is not stripped by default. The rating goes in the rating files when a file can hold it.
- [x] For each such table, the proposal gives a Strip action with the unknown names. After the strip, the rating has the post route if no other block applies. The choice stays after a reload, and the person can undo it.

**Verification:** `pnpm test`, `pnpm build`. Manual check: Nic imports the ratings of scheme 4047 into scheme 88393 on dev. Ratings 141723 and 157253 show no block for `RemoveAllEndorsements`. Rating 118259 offers a Strip action for table 78.
**Dependencies:** Task 10e.
**Estimated scope:** S.

Status: done (2026-12-21). Nic checked it on dev: ratings 141723 and 157253 show no block for `RemoveAllEndorsements`, and rating 118259 offers a Strip action for table 78. A table with a name that Core does not know uses the same Strip choice as an `_IndexLevel<n>` table. On the bundle of scheme 4047, one table has an unknown name: `Terrorism`, in table 78 of rating 118259. Two items have a name with a space at the end, and none of them refers to a question. Assist also trims the spaces of a name before the question check, but Core does not. So Assist can strip a table that Core would accept, if the name has spaces and its question is not on the target. The person sees such a strip in the proposal, and Keep sends the rating to the files. The criterion of Task 10d that an unknown name blocks the post now means: until the person strips the table.

#### Task 10g: An id of the import map that is not live

**Description:** Ben imported the ratings of scheme 4047 into scheme 88393 on dev (2026-12-21). The import map of his browser held the ids of 9 posted ratings that were no longer live. A later run with another import map had posted the same ratings again, and Core deleted the older ones. The step said that each rating "is not live after the last post", but each First Premium rating was on dev with a new id.

**Acceptance criteria:**
- [ ] Before the step trusts an id of the import map, it checks that the id is live.
- [ ] When the id is not live, Assist looks at the live ratings of the same insurer and risk group. The newest live First Premium rating can have the same content as the post body. Then Assist records its id in the import map and says so. Otherwise the rating goes back to the post rule.
- [ ] The final check uses the same match. "Not live" shows only when no live rating of the group has the content.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 10f.
**Estimated scope:** S.

Status: done (2026-12-21). Before the step trusts an id of the import map, it reads the live ratings. A stale id can match the newest live First Premium rating of the group, with the same content. Then the map gets the new id. Otherwise the rating goes back to the post rule. The final check uses any live rating of the group with the same content.

#### Task 10h: Risk group ids in more forms in a rating

**Description:** A rating file of scheme 4047 on dev still named labs risk group ids (2026-12-21). The bundle has 213 items in 4 forms that the export did not map:

- `[RiskGroup_<id>].Insurer.Name` in a `Formula` parameter (117).
- The parameter `SetRiskGroupMinNet:<id>` (87), and the same with `|OVERWRITE` (7).
- `[PreviousAnswer_Basic_<id>_Object.InsurerId]` in a `SetCover` value (2).
 The question set of the bundle has none of them.

**Acceptance criteria:**
- [ ] The export maps `RiskGroup_<id>` in each name, parameter, and value of a rating item.
- [ ] The export maps the parameter of `SetRiskGroupMinNet` when it is `<id>` or `<id>|<text>`.
- [ ] The export maps `Basic_<id>`, `Net_<id>`, `Commission_<id>`, and `CommissionFromInsurer_<id>` inside a longer name. An example is `PreviousAnswer_Basic_<id>_Object`.
- [ ] In each form, `<id>` must be a risk group id of the source set. A bundle that an earlier build made gets the new slots when Assist reads it.
- [ ] Some numbers in a rating item can equal a source risk group id but have no slot. The proposal shows each one as a warning, with its table, row, and column.

**Verification:** `pnpm test`, `pnpm build`. Manual check: Nic starts a new import map and imports the ratings of scheme 4047 into scheme 88393 on dev. The posted ratings and the rating files name the dev risk group ids.
**Dependencies:** Task 10f.
**Estimated scope:** M.

Status: done (2026-12-21). `bundleRecords` adds the new slots when Assist loads a bundle. So a bundle from an earlier build needs no new export when it holds its question set. On the bundle of scheme 4047, the load adds 213 slots and leaves no coverage warning. A rate name inside a longer name maps when `_` comes before or after it. A question name such as `Basic_2020_Rate` can then map by mistake when 2020 is a source risk group id. The name check or the strip then shows it in the proposal.

### Checkpoint: The First Premium post
- [ ] Tests pass and the build is clean.
- [ ] Nic moves a labs scheme. The First Premium ratings are live, and he uploads the other files.

### Phase 5: The rates

#### Task 11: Rates in the bundle

Status: not started.

**Description:** Add the bundle kind `rates` and the unit kind `rate`. A new client call reads `GET /rates` for the scheme. A new pure module makes one record for each rate, with slots for the scheme, the insurer, the agent, and the risk group. It names each rate by the question of the exported set that has its question name id. First find how the set read gives the question name id. If the set does not give it, stop and report. A cut by risk group or by insurer filters the rates. See the spec, "Part A: rates in the bundle", Export.

**Acceptance criteria:**
- [ ] An export with Rates holds one record for each rate of the scheme, with each value field and its rate name.
- [ ] A rate with no question of the same question name id is in `unmoved` with the reason.
- [ ] The Export screen shows the count of rates in the cut.

**Verification:** `pnpm test`, `pnpm build`. Manual check: Nic exports the first target scheme with Rates. `summary.md` lists the Insurer Commission of each risk group.
**Dependencies:** Task 3.
**Files likely touched:** `src/client/rates.ts` (new), `src/domain/bundle/rates.ts` (new), `src/domain/bundle/types.ts`, `src/ui/bundle/useExport.ts`, tests.
**Estimated scope:** M.

#### Task 12: The rates in the import plan

Status: not started.

**Description:** Map each rate to the target scheme, insurer, agent, and rate name. A risk group rate name takes the target risk group id. Add a `rates` step after `publish`. In existing mode, read the target rates in the plan. Show each rate with its target value, or "after Publish" for a new scheme, and its value from the bundle. A rate with no change is not listed as a change. See the spec, "Part A: rates in the bundle", Import, steps 1 to 3.

**Acceptance criteria:**
- [ ] Each rate of the bundle maps to a target rate name and insurer, or is blocked with the reason.
- [ ] The proposal shows the before and after values of each changed rate.
- [ ] A rate of a left-out insurer or risk group is left out by dependency.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Tasks 7 and 11.
**Files likely touched:** `src/domain/bundle/rate-plan.ts` (new), `src/domain/bundle/import-plan.ts`, `src/ui/bundle/RatesReview.tsx` (new), `src/ui/bundle/ImportProposal.tsx`, tests.
**Estimated scope:** M.

#### Task 13: The rate write

Status: not started.

**Description:** After Publish, the `rates` step reads the target rates and matches each one by insurer and rate name. For an AdmSuperUser, it writes each changed rate with `PATCH /rates/{id}`, or `POST /rates` for a missing row, and reads it back. For an Administrator, it makes no rate write. It gives a list of the values for each insurer and risk group, in the order of the Rates & Fees panel. Find how the UI knows the access group of the person. If it does not know it, stop and report. See the spec, "Part A: rates in the bundle", Import, steps 2, 4, and 5.

**Acceptance criteria:**
- [ ] An AdmSuperUser import writes each changed rate and reads it back.
- [ ] An Administrator import sends no rate write and gives the list of values.
- [ ] A run again writes no rate a second time.

**Verification:** `pnpm test`, `pnpm build`. Manual check: Nic imports the first target scheme as an AdmSuperUser. The Rates & Fees panel of the target shows Insurer Commission 40.0000 where the source does.
**Dependencies:** Task 12.
**Files likely touched:** `src/client/rates.ts`, `src/ui/bundle/rates-step.ts` (new), `src/ui/bundle/import-steps.ts`, `src/ui/bundle/import-result.ts`, tests.
**Estimated scope:** M.

#### Task 14: The docs

**Description:** Update the docs for Part A. The slice 7 spec line "Ratings wait for slice 12" links to the slice 12 spec. `docs/deferred-checks.md` gets each manual check that Nic leaves for later. The slice 12 spec records what the build found, such as the admin upload behaviour. Run the ASD-STE100 linter on each changed doc.

**Acceptance criteria:**
- [ ] The slice 7 spec and the slice 12 spec match the build.
- [ ] Each changed doc has 0 hard violations from the linter.

**Verification:** the linter.
**Dependencies:** Tasks 10 and 13.
**Files likely touched:** `docs/specs/doing/slice-7-scheme-export-import.md`, `docs/specs/doing/slice-12-ratings.md`, `docs/deferred-checks.md`.
**Estimated scope:** S.

Status: the ratings part is done (2026-12-18). The spec section "What the build found" records Tasks 1 to 10, and the slice 7 spec links to the slice 12 spec. Nic deferred no check, so `docs/deferred-checks.md` does not change. The rates part waits for Tasks 11 to 13.

### Checkpoint: Part A complete
- [ ] Each success criterion of Part A in the spec is met.
- [ ] Tests pass offline. No test calls SchemeServe.

## Part B: the rating generator

Read the spec section "Part B: the rating generator" before each task. Each task runs `pnpm test:changed`, and `pnpm typecheck` in the queue.
Tasks 15 to 18 need no model call and no write. They can start while slice 18 is in work. Task 21 changes `built-bundle.ts`, so it waits for slice 18 Task 9.

### Phase 6: Buildings and contents

#### Task 15: Rating items and their checks

**Description:** Define the rating item of the spec: target, basis, factors, cells, and source. Add the pure checks of step 3. Make synthetic fixtures, and one fixture by hand from sections 6.2, 6.3, and 6.8 of the E4 specification.

**Acceptance criteria:**
- [ ] Each cell has one state: built, refer, needs a decision, or not built with a reason.
- [ ] The checks refuse an unknown question or answer, and a number that is not in the source text.
- [ ] The checks refuse two bands that overlap, and an option with no cell.
- [ ] A gap between two bands is an open decision, not a silent zero.

**Dependencies:** None.
**Files likely touched:** `src/domain/build/ratings/items.ts`, `src/domain/build/ratings/check-items.ts` (new), tests.
**Estimated scope:** M.

Status: done (2026-12-31), on `main`. The loadings of section 6.7 are in the fixture too, because T1, T4, and T8 need them.

#### Task 16: Risk groups and charges in the built set

**Description:** From the rating items, add one risk group for each cover to the built set. Also add a charge for each property cover, and the loading that a minimum needs. First prove that a built set can hold source risk group ids that the import maps after Publish, as an exported set does. If it cannot, stop and report.

**Acceptance criteria:**
- [ ] The set for buildings and contents has the groups `Main`, `Buildings`, and `Contents`, two charges, and `AutoLoad_Total_Main`.
- [ ] No name that the set already has is used again.
- [ ] A build with no rating items gives the same set as today.
- [ ] The import plan accepts the set, and it maps each `Basic_<id>` name.

**Dependencies:** Task 15.
**Files likely touched:** `src/domain/build/ratings/prepare-set.ts` (new), `src/domain/build/spec-assemble.ts`, tests.
**Estimated scope:** M.

Status: done (2026-12-31), on `main`. Task 21 joins it to the build.
The proof is `src/jobs/import/import-steps-built-ratings.test.ts`. It runs the import against a fake Core: the made-up ids of the risk groups and the insurer map to the target ids after Publish. The proof found one fault. The scheme id of a built bundle is text, so the import refused the rating. `rating-import.ts` now makes it a number.
The set has the names `BuildingsSICalc` and `ContentsSICalc`, and the loadings of section 6.7.

#### Task 17: Build the First Premium rating

**Description:** Code builds a `RatingBody` from the checked items: resets, cover and rate for each property, policy minimum, policy fee, IPT, and insurer commission. When the person gives no IPT rate, the rating does not set IPT, and the scheme rate stays.

**Acceptance criteria:**
- [ ] The table order is the order of the spec, and each table that can have no match has a reset before it.
- [ ] A rate for each 1,000 is converted one time, with no loss of a decimal place.
- [ ] Each row names the cell that it came from. A cell that is not built has no row.
- [ ] The body passes the rating checks of Part A against the set of Task 16, and it has no empty value.

**Dependencies:** Tasks 15 and 16.
**Files likely touched:** `src/domain/build/ratings/build-rating.ts` (new), tests.
**Estimated scope:** M.

Status: done (2026-12-31), on `main`. It also builds the loadings on a property and on the policy, which were a part of Task 22.
It refuses a fixed premium. `settings.ts` has the default of each question.
The switches are built too (2026-12-31): loadings that add, IPT on the fee, and the covers of each loading. The spec has them in "The switches".
The policy minimum runs only when there is a premium, so a case that only refers does not cost 250.00.

#### Task 18: The price calculator

**Description:** Write the calculator for the rating body, and the direct calculation from the rating items. Compare them.

**Acceptance criteria:**
- [ ] The two prices agree for each cell, at each end of each band, and below and above the minimum.
- [ ] The buildings example of the spec gives 340.00, 40.80, and 430.80.
- [ ] A case with two properties gives the price of each property and the total.
- [ ] The calculator refuses an action, a condition, or a formula that it does not know.
- [ ] A fault put in the builder on purpose makes the comparison fail.

**Dependencies:** Task 17.
**Files likely touched:** `src/domain/build/ratings/price.ts`, `src/domain/build/ratings/expected-price.ts` (new), tests.
**Estimated scope:** M.

Status: done (2026-12-31), on `main`. `engine-facts.ts` has each engine fact with its source, and nobody tested one on dev.
`test/rating-key.ts` has the hand prices of T1, T2, T4, and T8. They are a draft, and nobody approved them.
Each other answer to questions 7, 8, and 9 has a hand price too, and the built rating gives it. `price-state.ts` gives the words for a case with no price.
After a review (2026-12-31), the checks refuse two items for one target, and a cover with no rate. They also refuse a rate with another unit, and a band that is one step short.
The comparison also runs each case as a second quote with old values.
Limits: an answer such as "30%" matches no band, and a decimal in a Number question falls between two bands. Neither calculation gives a message. A factor and the covers must be in one table question.

#### Task 19: Read the rating items with the model

**Description:** Find the units that can hold a rate, and read them with one streamed call for each group of units, through the adapter. Send only the faults back, one time. Measure effort `high` and `max`. Nic decides the effort, because the agreed list of steps does not have this one.

**Acceptance criteria:**
- [ ] Each unit of section 6 has an item, or is in the closed list "no rate".
- [ ] The answer has no id, no action name, and no converted rate.
- [ ] A failed call names its units, and the person can run it again.
- [ ] The tests use a fake AI binding.

**Dependencies:** Task 15.
**Files likely touched:** `src/worker/prompts/build-ratings.ts`, `src/domain/build/ratings/` (`units.ts`, `reply.ts`, `read-item.ts`, `read.ts`), `src/worker/routes/act.ts`, `src/ui/build/rating-calls.ts`, `src/ui/build/rating-run.ts`, `eval/e4/ratings-run.ts`, tests.
**Estimated scope:** L.

Status: done (2026-12-31), on `main`. The first model run (`high`) built 4 rows only. The cause was code: it gave no answers to the Yes and No questions of a built set. After the fix, the same replies give 27 rows, and each unit has an item or a reason. Four hand prices agree. The prompt changed after that run, so the first criterion needs a new run.

The read now also compares each cell with the words of its row. It checks the direction of a loading, the referral, the covers, the answers, and the bands. A review put 1,256 wrong entries in a good reply. 172 of them changed a price with no sign before, and 22 do now.

No swap of two rates is left. The 22 are:
- 14 in the table with two columns of construction. The rate goes to the other column, or to one more answer.
- 8 in the claims rows. A cell has a wrong number of claims, or the number is in another row.

A person sees these only in the comparison with the source row (Task 20b). `eval/e4/README.md`, "The ratings", has the commands. No view starts the call yet. Task 20b calls `runRead` and then `ratingSpecOf`. In the tests, a fake model gives the hand-written items, and the ratings then give the hand prices.

Three model runs gave the same rates and the four prices of the draft key (2026-12-31): two at effort `high` and one at `max`. Nobody approved the key. The replay is `pnpm eval:e4:ratings --replay <folder>`.

#### Task 20: The state of the editor

**Description:** Keep the changes of the person apart from the read items, as a list. Apply them to the items, run the checks, and build the rating. Put the state in a job, so that both designs of the UI can use it.

**Acceptance criteria:**
- [x] The person can change a value, a band end, a discount, or the covers of a loading. The person can also answer an open decision, or leave out an item.
- [x] Each change holds the value of the specification, and the person can go back to it.
- [x] A value of the person needs no number in the source text. Each other check still runs.
- [x] A new read of an item does not drop a change with no word.
- [x] The state gives the example prices before and after the change.

**Dependencies:** Tasks 18 and 19.
**Files likely touched:** `src/domain/build/ratings/edits.ts` (new), a job module, tests.
**Estimated scope:** M.

Status: done (2026-12-31), on `main`. `src/domain/build/ratings/edits.ts` and `review.ts` have the functions, and `src/jobs/build/useRatingEdits.ts` has the state.

#### Task 20b: The editor of the rating items

**Description:** Show each rating item as its table, beside its source text, and edit it in place. This is the first version that a person can use.

**Acceptance criteria:**
- [x] A change in a cell changes the example prices, and the screen shows the effect in pounds.
- [x] A changed value has a mark, the value of the specification beside it, and a way back.
- [x] Each rate is beside its source cell. No check can find two rates that changed places, such as House and Flat, so the person must see it.
- [x] The editor shows the open decisions, each number with no row (`noRow`), and what the rating does not have (`notBuilt`).
- [x] Each default that the specification does not decide shows its effect in pounds, and it has a switch. It does not stop the person.
- [x] A "Refer" cell shows the rule of slice 18 that covers it, or says that no rule does.
- [x] The price has the label "calculated by Assist". A case with no price shows "Refers, no price." and no amount.
- [x] A click that drops work asks first.

**Dependencies:** Task 20. The link to a rule needs slice 18 Task 15.
**Files likely touched:** `src/ui/build/RatingEditor.tsx` (new), `src/ui/build/SpecBuild.tsx`, tests.
**Estimated scope:** L.

Status: done (2026-12-31), on `main`. The build of a specification shows the editor (`SpecRatings.tsx`). It takes the name of the rule through `ruleOf`. `pnpm designs Rating RatingEdit RatesInBuild` makes a picture of it. The table is `src/ui/parts/EditTable.tsx`. It knows no rating, so slice 19 Task 26 can use it. The fixes for the seven faults of its review are in (2026-12-31). The editor now names each part of the specification that is not in the rating, with its source text.

#### Task 20c: Rows, factors, and new items

Status: not started as a task. The person can change a value, a band, and the amount of a price. The person cannot add an item.

**Description:** Let the person add and delete a row, a factor, and an item. Let the person change the answers of a made-up case.

**Acceptance criteria:**
- [ ] A new row takes only questions and answers of the set.
- [ ] The person sees at once an overlap, an answer with no row, or a gap between two bands.
- [ ] A new item has no source text, and the editor says so.
- [ ] The person can change each answer of the example case, and add a property.

**Dependencies:** Task 20b.
**Files likely touched:** `src/domain/build/ratings/edits.ts`, `src/ui/build/RatingEditor.tsx`, tests.
**Estimated scope:** M.

#### Task 20d: The editor of the built tables

Status: not started.

**Description:** Show the built tables with the conditions and the actions of SchemeServe, and edit them in place.

**Acceptance criteria:**
- [ ] The person can change, add, and delete a condition, an action, a value, a row, and a table.
- [ ] The name lists come from `rating-names.ts` of Part A. A name that Assist does not know gives a warning.
- [ ] When the calculator does not know the form, the editor says that it has no price for the rating.
- [ ] A change of an item with an edited table asks which one to use. A test proves that no edit goes with no word.

**Dependencies:** Task 20b.
**Files likely touched:** `src/domain/build/ratings/table-edits.ts` (new), `src/ui/build/RatingTables.tsx` (new), tests.
**Estimated scope:** L.

#### Task 21: Hand over and post

Status: built in part, on `main`. Open: the choice between two insurers, and a real post on dev.

**Description:** Put the ratings in the built bundle as Part A records. The person chooses the insurer in the import proposal. The import sets it as the default insurer of each group, and then uses the post of Part A.

**Acceptance criteria:**
- [ ] The proposal shows the new groups, the charges, and the rating before `Confirm`.
- [x] An open decision or an item with a fault blocks the hand over and says which one.
- [x] With no insurer, the proposal blocks the rating with the reason.
- [ ] With two insurers, the person chooses which ones get the rating.
- [ ] The import posts after Publish with target ids, and reads the rating back.
- [x] The person can download the same rating as a file, in place of the post by Assist. The file and the post come from one record.
- [x] The record holds each edit of the person.
- [ ] A bundle with no ratings stays the same as today.

**Dependencies:** Tasks 16, 17, and 20b, and slice 18 Task 9. Task 20d adds the edits of the built tables.
**Files likely touched:** `src/domain/build/built-bundle.ts`, `src/domain/build/hand-over.ts`, `src/domain/bundle/import-plan.ts`, `src/domain/bundle/rating-plan.ts`, tests.
**Estimated scope:** L.

Status (2026-12-31): it works in the tests. `ratingsPart` in `hand-over-ratings.ts` gives the rating to `withParts`. The join of slice 18 calls it, and shows the editor and the choice "Import with no ratings".
The proof is `import-steps-built-ratings.test.ts`, with a fake Core. The posted rating has the target ids. The calculator gives the prices of the screen for it. Nobody posted a built rating to SchemeServe.
In the import proposal, the person can take the rating as a file. The files are then in the result of the import, after Publish.
A value of 0 and a very high or very low value block the hand over until the person answers. A cover with no price and no referral rule (Task 26b) also blocks it. Two calculations that do not agree block it too. Assist compares them in the three ratings, for each cell at each end of its band. So the block stays the same in each row of the editor.
A text that the editor did not take blocks the import too, and the reason names the cell.
A run after a post with no clear answer reads the live ratings of the scheme first. It takes the live rating with the same content, and it does not post again. When Assist cannot read them, the file says that the person must check SchemeServe first.
When the live rating has other content, somebody can have changed it by hand. The rating is then a file, and there is no choice to post it. The person can upload the file in SchemeServe.
The proposal and the result say when the scheme is published with no rating.
Not built: the choice between two insurers. The proposal names each insurer with no rating. Task 26 adds the files for an adjustment and a renewal.

### Checkpoint: The first price
- [ ] Nic builds the test specification and imports it on dev with one insurer.
- [ ] A case with one property and a case with two properties have the same price in SchemeServe and in Assist. These cases have no loading.
- [ ] A small case gives the policy minimum of 250 before IPT and the fee.
- [ ] If a price differs, change the calculator before Phase 7.

The price check of Nic on dev has six cases. `DEV_CHECK` in `test/rating-key.ts` has the answers and the hand calculation of each one.
Use a scheme with no rule that changes a premium, with no commission flex, and with another policy fee than 50. IPT is 12%.
Each building is a house of 400,000 with one claim of 500, unless the case says another thing.

| Case | Answers | Net | Total | Facts |
|---|---|---|---|---|
| D1 | Buildings 100,000, no claims | 250.00 | 330.00 | F12, F13, F15, F16 |
| D2 | T2: a house and a flat, with contents, no claims | 499.50 | 609.44 | F6, F7, F9, F10, F11 |
| D3 | Two houses: 31 days empty with Grade II, and 90 days empty | 892.50 | 1,049.60 | F3, F8 |
| D4 | T8 with total claims of 12,000 | 431.25 | 533.00 | F5 |
| D5 | Buildings 588,100 | 499.89 | 609.88 | F17 |
| D6 | Contents of 20,000. Then select no contents, keep the sum, and quote again | 380.00, then 340.00 | 475.60, then 430.80 | F26 |

The rating has all its loadings already, so the six cases need no other build. When D3 differs, quote each house alone.

### Phase 7: Loadings

#### Task 22: Loadings and discounts

Status: built, on `main`. The check by Nic on dev (D1 to D6) is open.

**Description:** Build the loadings of 6.7. A factor of a property gives a loading on that property. A factor of the policy, such as claims, gives a loading on the risk group. A discount is a loading with a negative number.

**Acceptance criteria:**
- [ ] "Two claims or a total of 10,000 to 25,000" gives the loading one time, also when both are true.
- [ ] A loading of 25% and a loading of 10% follow the answer to question 8 of the spec.
- [ ] A case with no answer for the factor gets no loading.
- [ ] The person can change the covers of each loading in the editor. The editor shows the default and its effect in pounds, so no default is silent.
- [ ] The two calculations agree for each loading and for two loadings together.

**Dependencies:** Checkpoint "The first price".
**Built before this task (2026-12-31):** the loadings and the switches, in Tasks 16 to 18.
**Files likely touched:** `src/domain/build/ratings/prepare-set.ts`, `build-rating.ts`, `price.ts`, `expected-price.ts`, tests.
**Estimated scope:** M.

#### Task 23: The rating part of E4

Status: in progress. The scorer exists (`eval/e4/ratings-run.ts`). No scored runs are in `docs/model-results.md`.

**Description:** Write the key of section 6. It has each cell with its state. It also has the cases for T1, T2, T4, and T8, each with a price that a person calculated. Add the score. An expert approves the key and the marks before the first scored run.

**Acceptance criteria:**
- [ ] The score gives right, wrong, invented, and lost cells, each on its own.
- [ ] The score also compares the four prices.
- [ ] A test fails when a cell of the key does not exist in the specification.
- [ ] Three runs are in `docs/model-results.md`, and the worst one passes the marks.

**Dependencies:** Tasks 19 and 22, and the answer to question 11 of the spec.
**Files likely touched:** `eval/e4/rating-key.ts`, `eval/e4/rating-score.ts` (new), `eval/e4/README.md`, tests.
**Estimated scope:** M.

### Checkpoint: Loadings
- [ ] T1, T2, T4, and T8 have the same price on dev as in the key. T4 and T8 also refer.

### Phase 8: Optional covers

#### Task 24: Optional covers and liability

Status: in progress. Open: loss of rent with its own minimum, and a rating for an add-on group.

**Description:** Build the fixed amounts of 6.4, 6.5, and legal expenses. Build the 10% of loss of rent with its minimum, and the 15% of accidental damage. A cover that is an add-on gets its own rating with its own risk group.

**Acceptance criteria:**
- [ ] A cover that the case does not select costs zero, also after a change of the answer.
- [ ] Loss of rent reads the buildings premium after the table that calculates it. Its minimum applies only when the case selects the cover.
- [ ] An add-on group has its own rating, and the import posts one rating for each group.
- [ ] A missing question, such as the liability limit, is an open decision with a suggested question.
- [ ] The editor of Task 20b can change each new kind of item.
- [ ] The two calculations agree with and without each cover.

Status (2026-12-31): the fixed amounts work in the tests, with two made-up schemes that are not property owners. The code knows three kinds of price: one amount, an amount for each answer, and Refer. It has no name of a cover, no limit, and no amount.
- When no question asks for a fact, such as a limit, the rating uses the default of the specification. The editor shows the sentence, and the person can choose another row. With no default, each case refers, and Assist asks.
- When a question asks for the fact, each answer has its price or its referral.
- These premiums have IPT, the commission, the policy minimum, and the renewal uplift. The other loadings do not change them by default. The person can tick them.
- A premium for each vehicle, each employee, or each property is "not built" with the reason.
- The premium is in the main rating and not in a rating of its own group. It is a question of the group "Calculation" on the page of the totals. F31 and F32 in `engine-facts.ts` give the sources.

Accidental damage also works, as a percentage of the premium of the covers that the text names. SchemeServe gets it as a loading of these covers, for each property that has the cover. So its amount is in the premiums of buildings and contents, and it has no line of its own. The specification does not say if the percentage is on the premium with its loadings. The default is with them, and a switch changes it. When the text says it, Assist uses the words of the text and shows no switch.

Two such percentages of one premium add, because one is not on the other: 20% and 10% of 200.00 give 260.00.

Both calculations use the same reading, so they agree on a wrong price. So code compares the text of each price with what the rating uses (`price-text.ts`). It also reads the next bullet or sentence, and each text of the section that names the cover.
- Code takes away the words that the reading used, and the general words of a price (`price-words.ts`). Each other word goes to the person. When you are not sure about a word, do not put it in the list of the general words.
- A number, a multiplier such as "doubled", a period such as "monthly", and "for each claim" have a question of their own.
- Such a question blocks only when its words can change the price. Each other word needs a reason (`no-price-texts.ts`).
- Code cannot prove that a text with a reason is harmless. So one open question that blocks has all these texts. It asks if they change no price. The person can also say that one text does change the price. That text then gets its own question that blocks.
- A new text, or a later change of the rating, opens this question again.
- The reasons are general. Examples: a rule tests the number, a list of limits has it, or another question has it. It can also be a limit of the cover, or an example of the loadings that add.
- A number with "£" or "%" that nothing uses has no reason, so it blocks.
- Each other text goes in one question for the scheme, "These words are not in the rating". It is a list with the price, the text, and the section. One answer agrees with all.
- The notes of a rate table are one entry of that list. A note goes when an accepted rule tests the same number of the same thing.
- A row of the table that no item holds always gives a question.
- A price of the cover in another section gives a question too.
- An uplift on the expiring premium has its own question, because the rating uses the current rates.
- The title of the section, the line above, and the header of a table have the same check. Each table or section has one entry. These words also stay beside each price in the tables of the editor.
- The entries with a limit or a tax come first. Each entry has the unused words in bold and the price that the rating uses. The notes of a table have one line for each row.
- For a minimum, words such as "plus", "optional", and "base" also go to the person, because they say which premiums the minimum is for.
- A fee "plus IPT" goes to the person, with the name of the switch that decides it.
- The import waits until the person agrees.
- The question also comes when a cover can belong to the rows of a table. It comes only when the text does not say "policy".
- A minimum that leaves a cover out also gives a question, because the minimum of the rating is on all covers together.
- A minimum charge for an adjustment is "not built", because the rating of an adjustment has the premium of the full term. The minimum of the policy stays.
- A limit that the rating assumes is in the text of the SchemeServe question and beside the example price.

A question can have an option that no row of the rate table names, such as "Other". The specification then gives no rate for it (`no-rate.ts`).
- The cell refers by default, with the same rule and the same switch as each other cell that refers. The reason names the question and the option.
- The other rows of the table stay, and the import does not wait.
- The person can type a rate in the table, or choose the rate of another row.
- Code looks for the option in the rows and the header of the table. It does not use the reason of the model.
- Code then looks in the other texts of the specification, outside the rules. If one gives a price for the option, the cell stays a decision, and it shows the text.
- One line that does not stop the import names the options with no rate.
- If the table names the option but gives no rate, the cell stays a decision that stops the import. Two rates for the same answers also stay a decision. An open IPT rate stays a question, and it does not stop the import, as before.

Words that wait. A word list never becomes complete, so the text beside each price is the last protection.
- A price of a cover in another section can be a limit, so some words there stop the question. These are "limit", "excess", "indemnity", "sum insured", and "maximum".
- The words "up to", "more than", "less than", and "exceed" stop it too.
- A section title such as "Limits and prices" stops the question for each price of a cover in that section.
- A fee "before IPT" gives an entry, although the default agrees with it.
- "Or more" gives an entry only directly after a price of the item. "Or above" and "or higher" have no check of their own.
- In a row that an answer chooses, "one claim" is the answer. Only "for one claim" gives a question there.
- A title or a header of a table can give an entry that changes no price, such as "Rating basis". The two saved runs have three of these.

A specification can give all its prices in one paragraph (`sentences.ts`).
- A sentence belongs to the item with its number and a word of its name. Without a number, the words of the name decide.
- A sentence of an item that is "not built" gives no entry for its own price, because the item has its own line. Each other number or multiplier in that sentence gives an entry.
- In a section with prices, each sentence that no item uses gives an entry with the name of the section. This is also true for a paragraph of its own. Only a sentence with general words alone gives none.
- The list has two parts and one answer. The sentences with a number, a multiplier, a period, or a price word come first. The others come under "Other sentences of this section".
- A table with an amount or a percentage gives one entry when no item uses a row (`unused-tables.ts`). The entry has the section, the header, the count of rows, and the reason of the model.
- That table gives no entry when each of its rows with an amount gave an accepted rule. Code compares the unit id only. Equal numbers or equal words are no proof, so a table of limits can keep its entry.
- A row can be a rule and a price, such as "25% loading, referral". So a table keeps its entry when a price word is in a row with an amount, in the header, or in the section title.
- When Assist built no item, the page and the hand over show the same lines (`no-rating.test.ts`). They show each table, each sentence with a price, each item that Assist cannot build, and the sections that were not sent. Each line has the reason.
- Both say that SchemeServe gives no price for the scheme before it has a rating. When the specification has prices, the person accepts this one time before the import. The titles of the sections that were not sent do not block.
- A section with an amount and no word of a price does not go to the model. The rating page and the hand over give the titles of these sections. They do not block.
- An amount in one sentence or one column with "charge", "costs", or "price" sends its section to the model. With no item, that sentence always has an entry in the list, in each section.
- The person can agree with the list. The hand over still names each text about a charge that the rating does not use.
- The line of an item that is "not built" quotes its own sentences, on the rating page and in the hand over.

A cover also refers by default when the person leaves out its only price (`slice-sums.ts`). "Put {item} back" gives the price back.

A cover with no number in the specification refers by default (`to-come.ts`).
- A question that does not block says that the rate table is still to come. The person can type one price in place.
- With no question that chooses the cover, the rule has the condition `Always Run`, so it also refers a case with an empty answer.
- Core permits such a case. It checks a required question only on a page that shows for the type of quote (`SchemeServe.QuoteApi/DAL/ValidationData.cs:75-112`). A cancellation runs the rules with no check (`BLL/CaseRecordCreationService.cs:343-355`).
- With a number in its text, also in words, the cover stops the import, and its question quotes the text.

A rating can have no price that each case pays (`no-base-price.ts`). A normal case then gets a price of zero, or only the minimum. So each case refers by default, with the question "Each case refers" and a switch.
- Code needs a sign, which is a sentence that names a charge and gives no number. Examples are "Each driver adds a charge" and "The rates will follow".
- A price label or a price column with no amount is also a sign. Examples are "Base premium: TBC" and an empty column "Premium". A column such as "Affects the rate", and a table of documents or questions, is not a sign.
- With no such sign, there is no referral. A client can choose one or more of several covers that all have a price.
- A sentence about a cover with a price is not a sign. A sentence about a cover with its own yes or no question refers only that cover.
- A column counts only when no row has an amount in a price column. The other rows of a table with prices have their own checks.
- The forms of these sentences are a short list. A sentence in another form gives no referral, but it stays in the list of the unused texts.

An item can have a number for the normal case, and another case with no number (`normal-rate.ts`). An example is a commission of 25%, unless an agreement with the broker applies.
- The commission, a fee, and a minimum keep the normal number for each case. A renewal uplift and a fixed price do the same when no question asks for the fact.
- A number for the answer "No" is the normal one. So is a number whose text has a word such as "unless" or "standard".
- For the commission, a question that does not block names the other case, because the commission changes no price of the client. A person must set the other rate by hand.
- For the other items, the list of the unused words names the other case, so the import waits.
- With two or more numbers, the item is "not built", and its line gives each number with the text.
- An item with no number gives way to an item of the same kind that has the number. This is also so when it refers.
- The item with the number takes the text of the other one, such as "The fee for a taxi firm is to be agreed".
- A text that says only that no number is given goes away.
- The question names the number that the rating uses, and the case that has it.

A sum insured can also be one money question of the policy (`policy-sum.test.ts`, F33):

- The premium is a question of the policy, with a value and a rate. The case pays it one time, also with two or more properties.
- A loading of each property cannot change it, so the person gets a question. A rate that depends on a property goes back to the model.
- A good item keeps its sum insured when the second reply of a call gives none.

A table with two or more amounts in one row goes to the model, also with no word of a price. The bands of a grid can be in its header. Each price can use only the band of its own column.

The next three forms follow one rule. Assist builds the form with no blocking question only when the text has a clear form. In each other case, it asks and it shows the words of the specification.

An amount for each thing (`each-thing.ts`, F34). `SetCover` takes the answer of a number question, and `SetRate` takes 100 times the amount. It works together with a limit:

- Each price must name the thing directly after its amount. If nothing comes after the amount, the header of its own column or a line above must name it.
- A text of the item can speak of the policy, the whole, or one premium. A header or a line above then does not name the thing, and the item stays out of the rating. The words "flat", "fixed", and "any number of" do the same.
- When a later sentence of the section speaks of the policy, the person decides, and the import waits.
- The number question must count that thing. When it has a word that the text of the prices does not have, the person decides.

A rate for each slice of a sum (`slices.ts`, F35). The row of each band sets the premium with one formula of whole numbers:

- The clear form is "the first £N", then "the next £N" for each slice in the middle. The code adds the sizes to get the end of each slice. Each case has its own list of slices.
- There are two other clear forms: "for each additional £1,000", and "of the amount above £N". Each slice after the first one must have it.
- When each rate says "of the full sales", or a similar text, the rate is on the full sum, and there is no question. "Of the total sales up to £20,000" is not clear, so the person decides.
- Each price must have its own unit (`price-places.ts`). In "£60 for the first £20,000, and £1.00 for each £1,000 above that", £60 is not a rate. The item then stays out of the rating.
- "£2.00 for the next £30,000" in the middle has the unit of the first and the last rate. The two units must be equal, and the rate must be between the two others.
- Slices of the total of all the properties stay out of the rating, because a charge uses the sum of each property only. Code reads the text, the lines above, and the title of the section.
- In each other text, the limits of slices on a sum of each property give a question that blocks (`slice-sums.ts`). Are the limits for each property, or for the total of all properties? The question has an example price with two properties.
- "Each property" builds the slices. "The total" takes the item out of the rating, and its cover refers. One answer is for all such items of one section.
- The text of each price can say "each property", or name the thing. There is then no question, unless a text of the section speaks of a total. A plain rate gives the same price for the two answers.
- A person who does not know can choose "Refer each case with this cover". The bands question has this answer too. It leaves out the item, and the cover refers. Each other price of the cover goes out too, so that no case with the cover has a price that is too low. The example price then says that the case refers. For the rates of a renewal only, the button is "Refer each renewal with this cover". The cells of these rates refer, and the rules are for renewals only. An adjustment is the same. "The total of all properties" does the same as this button.
- The two questions close when each band refers, because no band has a rate then.
- A rate can also be on the full sum of each property. It asks the same question only when a text or the title of the section speaks of a total. This is also so after the answer "Use the full sum".
- With no such text, each property uses its own band, because that is the normal reading. A note at the item says it, and the note does not block.
- Each other rate with bands on its own sum gives a question. Is the rate on the full sum, or on the part in the band? The question gives an example price for each answer, and the rating can use each answer.
- "No charge above that" is a slice with the rate 0. When the text gives no last slice, the person types its rate or uses Refer.
- The rows also test the question that chooses the cover. A formula reads the sum also when the client does not take the cover.
- When the model names no sum insured, the money question of the slices is the sum.

A loading by the number of rows of a table (`row-count.ts`, F36). The condition `TableRowCount` counts the rows. It does not test the date of a row:

- Exactly one table question must have the thing that the specification counts.
- There is no question when the table and the specification count the same things in the same period. If not, the person decides, and the import waits.
- The code reads the things and the period in the source text, and not in the words of the model. Two periods that it cannot read are not equal.
- A cell that refers for a count gets a rule with the measure `row-count` (`rules/refer-cells.ts`). When a rule of the specification already refers each of those cases, there is no second rule.
- The client can say that there are claims and list no rows. When the table is not required, that case gets no loading, and Assist does not ask.
- The rows of a MultiPage are not counted.

A sum insured or a number of things can be empty while the client takes the cover, and the premium is then zero. Such a case refers by default (`empty-number.ts`). There is no rule when the question is required and shows with the cover.

The two calculations do not share the decision about a slice or a thing. `second-reading.ts` reads the text again for the second one. They share these parts:

- The cells and the bands that the model gives, and the source text of each cell.
- The answer of the person about the bands. When the person did not answer, both use the full sum, and the import waits.
- The question that counts the things, and the table and the period of a row count.

The numbers above the last band of a loading (`higher-numbers.ts`). The rule is the same for a number question and for the rows of a table:

- The loading rises with the number: a higher number refers by default. "No change" or a discount at the low end is a part of the rise.
- The loading falls, or the discount grows: a higher number gets no loading. The person sees it in the group that does not block.
- This is not so when the last band is one number with its own loading or discount, such as "ten years: 10% off". Eleven years can have the discount too, so the case refers.
- The person can choose at the note: no loading above the last band, or a referral. The default does not block.
- One loading with one open limit, such as "less than three years" or "before 1950": a higher number gets no loading. There is no question.
- When the number counts claims, losses, accidents, or convictions, or is their amount, a higher number refers also after "less than" and "under".
- One other loading, such as "one claim", "from 1950 to 1960", or "up to £5,000": the band stops, so a higher number refers.
- The last count can have no end in the reply, and no word such as "or more" in the text. Then the count gets its own number only, and a higher number refers.
- A number question with whole numbers in its bands is a count. The words of the question do not decide it. A year or an age is then a count too, so its last band also needs a word such as "or later".

These forms came from the second run of a commercial combined specification (2026-12-31):

- A loading stays on its good covers when one other cover has a fault. Each charge that changes a priced cover and is not in the rating gives a question that blocks (`absent-charges.ts`).
- An optional question and a required question can ask the same thing. The rating then uses the required one (`same-question.ts`). Each such swap has a question that blocks, with the two texts. A cover with no price refers for each of the two questions.
- The model can name a list of limits as the sum insured. The rating then uses the money question of the slices of the rate.
- "Multiply by 1.15" is a loading of 15%, and "x 0.80" is a discount of 20% (`factor-words.ts`). Each number of the item must have such a word. A column "Factor" with 100% or more is the same. A column "Loading factor" with percentages has loadings. A column "Factor" with only percentages below 100% gives one question with the two results. A factor multiplies also when the loadings add.
- A fixed price for each thing can have no number question in the reply. The rating uses the only question that counts the thing, and it asks a question that blocks.
- A rate for each kind of a thing can have one money question for each kind. Each row then becomes a part of the cover (`cover-parts.ts`). A row with no match, or with two, makes the cover refer.
- A cover can have the rate of another cover. The rating copies the rate, and it asks a question that blocks.
- The copied rate follows each change of the person to the first rate, and the question comes back. A number that the person gave the copy stays (`edits.ts`).
- An example names the covers that it leaves out, because they have no price. It also says when the smallest premium of the policy applies (`example-notes.ts`).

- A gap of £1 between two bands in whole pounds closes: the next band takes it, and the person sees it (`band-gaps.ts`). Each other gap blocks.
- "Add 0.15% to the rate" gives each row of the rate a second row with the two numbers together (`rate-points.ts`). It asks a question that blocks. When Assist cannot build it, the question says that the price is wrong.
- A loading below 1% gives a question that blocks. So does a loading that is not larger than the largest rate of its covers, as a percentage. A rate of £4 for each £1,000 is 0.4%.
- A number with "of" directly after it is a percentage of that thing, such as "1.5% of the sum insured". When that thing is not the premium, the question blocks, whatever the size.
- Assist does not ask about the size when "to the premium", "of the premium", or "off the premium" comes directly after the number.
- A loading with no percentage for its number in the text gives a question that blocks. The number can be a factor.
- A section can say that its loadings add. They are then amounts on the charge, and the other loadings are rates after them (`added-loadings.ts`). The question has the words of the text, and it blocks. A switch multiplies them all.
- An empty sum insured of one property refers when the client takes the cover (`empty-number.ts`). The rule tests the two answers in one row, which needs a key column. With no key column, there is no rule when the sum can be required with the cover (`cover-condition.ts`). The sum cannot be required, or the specification or the person can make it optional. The rule then tests the sum only. The notes say that it also refers a property without the cover.

The hand prices of two cases are in `eval/e4/third/hand-prices.json`. They are a draft that no underwriter approved. `pnpm eval:e4:third <folder>` compares them with a saved run, with no model call.

The amount that each price multiplies (`rate-base.ts`, `cover-parts.ts`):

- The model names one amount for each cover. It can name a limit, or a part of the right amount. The price then looks normal, and no check of words can prove it.
- One question that blocks has each amount of the rating. It has one row for each cover, with the price and the amount question.
- A count that multiplies a premium has a row too. A flat premium has none.
- Two or more rates of one cover can each have their own amount question. Each rate is then a part of the cover, and the parts add up. The person can use only one of them.
- The person can give each row another amount question. That opens the question again. A new price does not.
- A doubtful row comes first, with a reason in one short sentence. The reasons are:
  - The specification names another thing.
  - Another amount question fits too.
  - Assist suggested the question for a rule.
  - A rule has a limit on the amount.
  - The parts add up.
- Two covers can have one sum insured. An example with only one of them keeps the sum.

A charge that is not in the rating (`absent-charges.ts`). Nic decided the referral on 2026-12-31:

- The question still blocks until the person says to use the price without the charge.
- An answer or an amount can show that a case has the charge. Such a case refers by default, as for a cover with no price. The person can price it without the charge and with no referral.
- The smallest premium of a cover refers a case with a lower premium by default. The rule adds the net premiums of the risk groups of the cover, and compares the sum with the amount. It is for a new policy and a renewal, because the premium of an adjustment is a difference. A premium of zero does not refer.
- A charge for a time from a date, such as "trading for less than three years", refers by the date question. The model can say that no question asks the fact. Code then takes the start date that shares the most words with the text, and the page names it. There is no rule for a doubt: no such date, two equal dates, a second condition in the text, or a second row. The question then says that no case refers.
- Nobody tested on dev that a rule can read `[Net_<id>_Result]`. If it cannot, no case refers for a smallest premium. Task 25 can later put the minimum in the rating.
- When no question of the build shows the charge, no case refers for it, and the question says so. The same is true for a charge that depends on a band.
- A question whose answers all have a charge shows nothing. The question of a cover with a price, or its amount, shows nothing either.

Known limits of these forms:

- "Increase the rate by 15%" stays a percentage of the premium when it is 1% or more, and ten times the rate or more. There is no question. "Add 15% to the rate" always gives a question that blocks.
- "The rate is on the takings" has no "percentage of". The row of the cover then has no reason, but it is in the list.
- The client can type 0 as a required sum insured. The cover then has no premium, and no rule refers the case.
- "1.5% on the sum insured" has no "of", so it gives no question when it is larger than the rate.
- The person can change the end of the last band, and the row above it then overlaps. The fault must say that the row above overlaps the changed band. This is later work.
- The text can add a percentage to the rate in words that code does not know. When that percentage is 1% or more and larger than the rate, it stays a percentage of the premium.
- One loading can have a factor and a percentage, such as 1.40 in one row and 15% in another row. Assist does not find this mix by itself. This is later work.
- A run that stopped before its rules has no rule to compare with, so each number of a rule blocks.
- Assist cannot add 0.15% to a rate for each £1,000, a rate with bands on its own sum, or a copied rate. The question blocks.
- The text about the loadings that add must be in the section of the loadings. A text in another section gives no question.
- Two properties with one key, such as the same address, count as one row for a rule. The rule can then refer a case with no reason, but it misses none.
- An optional question of the specification keeps its setting, also when a price uses it. The hand over names it.
- A smallest premium for one cover is not in the rating. It gives a question that blocks. The same is true for a second rate of one cover, when the rates do not each have their own amount question.
- "1.1 times the premium" is not a factor. The item stays out of the rating, and the person sees it.

The direction of a percentage comes from the words in its clause (`source-words.ts`). "Add 20%" is a loading. "Add 20% discount" is a discount, because the word comes directly after the number. "Add 20% to the discounted premium" is not clear, so the person decides.

Known limits of these forms, from the review of 2026-12-31:

- The model can give the rates of two slices in the wrong order. The two calculations use the same cells, so they do not find it.
- "The first £20,000 is free" can stay out of the rating.
- "One year in business: add 10%" refers for more years, because the text does not say "less than". The person can type a loading or take the rule out.
- "Rates are based on the postcode" is a sign of an absent price. It can refer each case in a scheme that has all its prices. The switch takes the rule out.
- "Sets are £45 each" has no word for a charge. The section does not go to the model when it has no other price word.
- "The policy covers legal costs up to £50,000" gives a blocking line, because "costs" is a word for a charge.
- A text about a total in a different section gives no question about the limits.
- "Stables, rates for all stables:" gives only the note, and no question about the total.
- "N/A" or "£0.00" in a price column gives no referral.
- "Refer each renewal with this cover" also refers a renewal that has 0 as the sum of a property. The rules test the bands, and 0 is in the first band.

After Publish, the import reads the published set and the risk groups (`fixed-premium-check.ts`). It compares the risk group of each fixed premium. A difference stops the import before the post of the rating.

Not done: loss of rent, because it has its own minimum. An add-on with its own rating and the suggested question are also not done. Nobody posted such a rating to dev.

**Dependencies:** Task 22.
**Files likely touched:** `src/domain/build/ratings/prepare-set.ts`, `build-rating.ts`, `price.ts`, `expected-price.ts`, tests.
**Estimated scope:** L.

#### Task 24b: A price for a cover that has none in the specification

Status: in progress. The person can type one price for a cover. The guess waits for a decision of Nic.

**Description:** When the specification gives no price for a cover, the referral of Task 26b stays the default. The person can type a price for the cover. Assist also proposes an amount, as a guess from the size of the scheme (Nic, 2026-12-31). Do not build this task before Nic answers the open question.

**Acceptance criteria:**
- [ ] The person can type one amount for a cover with no price. The rating then has the amount, and the referral goes.
- [ ] A proposed amount has the mark "a guess of Assist", and it says what it comes from.
- [ ] The proposed amount goes in the rating only after the person accepts it.
- [ ] No amount is in the code for a kind of cover.

**Open question:** Where does the guess come from? Three possible sources are other schemes of the same client, the other premiums of the specification, and the model. The specification also does not always give the size of the scheme.

**Dependencies:** Task 24.
**Estimated scope:** M.

#### Task 25: The minimum for each property

Status: not started.

**Description:** SchemeServe has no action for a minimum of 75 for each property. Add one charge for each property that holds the difference up to the minimum, from a fixed formula. Try it on dev before the review offers it.

**Acceptance criteria:**
- [ ] A property below the minimum gets the difference. A property above it gets zero.
- [ ] The policy minimum applies after the property minimum.
- [ ] If the formula does not work on dev, the item is "not built" with the reason.

**Dependencies:** Task 24.
**Files likely touched:** as Task 24.
**Estimated scope:** S.

### Checkpoint: Optional covers
- [ ] A case with each optional cover has the same price on dev as in the key.

### Phase 9: Adjustment and renewal

#### Task 26: The Adjustment and Renewal files

Status: done (2026-12-31), on `main`.

**Description:** Build the two ratings from the same rating items, with their own policy fee and, for renewal, the 5% loading of question 10. They go in the bundle, and the import gives them as rating files.

**Acceptance criteria:**
- [x] The Adjustment rating has the same tables as First Premium, with a fee of 25.
- [x] The Renewal rating has a fee of 50. It uses the current rates and then 5%, with a switch if SchemeServe can use the expiring premium (question 10).
- [x] The import does not post them while R21 is open. The result tells the person to upload them after the First Premium post.
- [x] Each file reads back to the same rating with the CSV reader of Part A.
- [x] The person can edit each of the two ratings in the editor. A change of a First Premium item changes the three ratings, and the editor says so.

**Dependencies:** Task 21 for the files. Task 24 for all covers.
**Files likely touched:** `src/domain/build/ratings/build-rating.ts`, `src/domain/build/built-bundle.ts`, tests.
**Estimated scope:** M.

Status (2026-12-31): built, and nobody uploaded a file to SchemeServe. `quote-types.ts` selects the items of each type. An item for one type replaces the item of a new policy that gives the same thing.
SchemeServe does the calculation for the days that remain, so the Adjustment rating gives the price of the full term (F28 in `engine-facts.ts`). The Adjustment rating always sets IPT as a rate (F29), and it does not set the renewal uplift (F30).
Assist does not offer the uplift on the expiring premium. The package of the engine has a form for the result before, but no export and no case proves that a rating can read it.
Nic checks on dev: an adjustment that adds contents in the middle of the term, and an adjustment after a renewal.

#### Task 26b: The referral of a cover with no price

Status: done (2026-12-31), on `main`.

**Description:** A client can choose a cover that has no price in the rating. SchemeServe then gives a price that leaves the cover out, with no message. Assist makes a referral rule for each such cover.

**Decision (Nic, 2026-12-31):** Assist makes the referral rule by default, and an underwriter can take it out again. Some schemes have agents who pay in bulk and in arrears, and they can need another behaviour. So the rule is never fixed.

**Acceptance criteria:**
- [x] Each cover that the person can choose and that has no price gets one referral rule. The reason of the rule says why. A rule in SchemeServe has no name.
- [x] A switch for each cover changes the rule to "Give a price without this cover or charge".
- [x] The rule has the level that the person chose for the referrals of the specification. With none, or with more than one, Assist asks.
- [x] When a rule of the specification refers the same answer, Assist makes no second rule, and says so.
- [x] A cover with no question blocks the hand over until the person chooses "Import without the price of this cover". "Import with no rules" does the same for each cover with no price.
- [x] A new number in the cells of such a cover takes the rule away.
- [x] The screen shows the switch, the level, and the state of each cover, in the card "Rating" of the build.

**Dependencies:** Tasks 21 and 26, and the rules of slice 18.
**Estimated scope:** M.

Status (2026-12-31): the domain part works in the tests. `noPriceRules` in `src/domain/build/rules/no-price-rules.ts` gives the state of each cover, and `noPriceReferrals` gives the rules for `rulesParts`. `useRatingEdits` holds the choices in its settings: `pricedWithout` and `noPriceLevel`. `RatingReferrals.tsx` shows them. With "Import with no ratings", the bundle has none of these rules. Nobody ran such a rule in SchemeServe.
Not built: a new price for a cover that has no rate item, because the editor cannot add an item before Task 20c. The rule comes from the prices of the rating, so an item of Task 20c will take it away with no more code.

#### Task 26c: The referral of a cell that refers

Status: done (2026-12-31), on `main`.

**Description:** A cell of a rate table can say Refer. When no rule refers its case, SchemeServe gives a premium of zero, or a price that leaves out the property. Nic's decision of Task 26b applies here too: Assist makes the rule by default, and the person can take it out.

**Acceptance criteria:**
- [x] Each cell that refers gets a rule with the conditions of the cell and of its cover. The reason has the names of the item and the cell.
- [x] Bands that touch share one rule. Two answers of a list need two rules, because no source proves the form of a list in a rule.
- [x] Assist makes no second rule when a rule of the specification refers each case of the cell.
- [x] The hand over blocks when the person left out that rule, or imports with no rules. "Import without these referrals" opens it again.
- [x] The id of an item comes from its unit and its content. So a later read cannot move a change of the person to another item.
- [x] The screen shows the state and the switch of each cell, in "Referrals of the rating" of the card "Rating".
- [x] A price that the person types in place of Refer means that the cell does not refer, and Assist makes no rule. A rule of the specification can still refer the case. The editor and the notes then say so, and the editor names the rule.
- [x] A rule of the specification can refer some answers of a cell only. Assist then makes rules for the other answers only. When the person left out that rule, the hand over blocks for those answers.
- [x] When a new read gives a row other answers, the editor asks if the change stays. The import waits for the answer.
- [x] When two tables refer the same cases, the bundle has one rule for them. Each cell keeps its own switch.

**Dependencies:** Task 26b.
**Estimated scope:** M.

Status (2026-12-31): the domain part works in the tests. `referCells` in `src/domain/build/rules/refer-cells.ts` gives the state of each cell, in `review.referCells`. `ratingReferrals` gives the rules of the covers and the cells for `rulesParts`. The setting `cellsWithoutRule` holds the switches. Nobody ran such a rule in SchemeServe.
A table with no key column cannot tie two conditions to one property. The rule then tests only the cell, and the notes say that it refers more cases.

#### Task 27: The docs of Part B

Status: in progress. `engine-facts.ts` has the facts of the engine. The docs are not complete.

**Acceptance criteria:**
- [ ] The spec, `docs/index.md`, `docs/rewrite-brief.md`, and `docs/model-results.md` match the build.
- [ ] A new page in `docs/` records the facts of the rating engine that the cases on dev proved.
- [ ] Each changed doc has 0 hard violations from the linter.

**Dependencies:** all.
**Estimated scope:** S.

### Checkpoint: Part B complete
- [ ] Nic uploads the two files on dev. T10 and T11 give the price of the key.
- [ ] Nic runs one specification from start to end, and says what is wrong with each part.

## Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| The admin upload does not read the files as the engine's reader does, or does not read UTF-8. | High for Task 9 | Nic tests one file with `£` and a quoted comma on labs before the full move. |
| `import-steps.ts` and `import-plan.ts` grow further. | Medium | New logic in `rating-plan.ts`, `rating-files-step.ts`, and `rating-post-step.ts`. The review checks the size of each change to the two files. |
| A large scheme has many ratings, so the export and the bundle get larger. | Medium | Each rating is one unit. Task 1 finds how `planBatches` treats a unit over the size limit, and adds a test for a large rating. |
| The engine selects among ratings in a way that Assist does not know (Core fact 12). | Medium | Query R5 shows the groups of the client scheme. Nic checks a quote of each record type after the move. |
| The engine calculates in a way that the decompiled copy does not show. | High for Task 18 | The first checkpoint compares two real cases before more work starts. |
| Slice 18 and Part B change the same files of the build. | Medium | Tasks 15 to 18 use new files only, except for `spec-assemble.ts`. Task 21 waits for slice 18 Task 9. |

## Open questions

- Query R5 is answered for the first target scheme on labs. The spec records the counts.
- Does the admin upload delete a rating of another record type? Nic checks the first upload after the First Premium post.
- Part B: question 11 of the spec.
