---
type: Guide
title: "Spec: Slice 12, ratings in the bundle and the rating generator"
description: Part A puts every live rating and every rate of a scheme in the bundle and maps them on import. Until Core R21 is on the target, the import posts only the First Premium ratings and gives mapped rating files for the others. An AdmSuperUser import writes the rates. Part B drafts ratings from the rating section of a specification with the model.
tags: [spec, slice-12, rating, bundle, model]
timestamp: 2026-12-18T00:00:00Z
---

# Spec: Slice 12, ratings in the bundle and the rating generator

Status: draft. The spec text waits for Nic's review.
Source: the slice 12 stub of 2026-11-26 and 2026-12-16, which this file replaces. Nic's answers of 2026-12-18 in session. A read of `../SchemeServe.Core` on 2026-12-18 at `origin/master` `220c49b84`. Its `SchemeServe.RatingsApi` is the same as at `2d781fe04`.
Depends on: [Slice 7](slice-7-scheme-export-import.md), [Slice 10](slice-10-copy-gaps.md) Task 5 and Task 17, and [Slice 15](slice-15-system-id-change.md) for the rating parser and the rating post.

- [Objective](#objective)
- [Decisions](#decisions)
- [Core facts](#core-facts)
- [What exists in Assist](#what-exists-in-assist)
- [Part A: ratings in the bundle](#part-a-ratings-in-the-bundle)
- [Part A: rates in the bundle](#part-a-rates-in-the-bundle)
- [Part B: the rating generator](#part-b-the-rating-generator)
- [Tech stack](#tech-stack)
- [Commands](#commands)
- [Project structure](#project-structure)
- [Module structure](#module-structure)
- [Code style](#code-style)
- [Testing strategy](#testing-strategy)
- [Boundaries](#boundaries)
- [Success criteria](#success-criteria)
- [Risks](#risks)
- [Queries for Nic to run](#queries-for-nic-to-run)
- [Open questions](#open-questions)

## Objective

A client moves from one labs site to another labs site. The Assist export and import move the scheme, but not its ratings.
Today a person downloads each rating file and uploads it to the new scheme by hand. Each file still holds the ids of the source site.

The user is a SchemeServe staff member in `Administrators` or `AdmSuperUsers`. Nic is the first user.

Part A is Nic's priority. The bundle holds every live rating of the scheme. The import maps each rating to the target ids.
Until the Core fix R21 is on the target, the import posts only the First Premium ratings. It gives one mapped CSV file for each other rating, for a manual upload.
The bundle also holds the rates of the scheme: the values of the Rates & Fees panel, such as Insurer Commission. An AdmSuperUser import writes them.

Part B comes after Part A, and after [Slice 18](slice-18-rules-from-specification.md), because the rules inform the ratings (Nic, 2026-12-26). The model drafts ratings from the rating section of a specification document. Nic checks the first drafts.

Success for Part A: Nic exports a scheme from one labs site and imports it on another labs site. The import posts the First Premium ratings and writes the rates. He downloads the other rating files and uploads them in the admin screens. The new scheme then quotes with the same premium as the source scheme.

## Decisions

Nic's answers of 2026-12-16 and 2026-12-18:

| Topic | Decision |
|---|---|
| Scope | One spec, two parts. Part A, the move of ratings, comes first. Part B, the generator, comes after. |
| Where | The move of ratings is part of the Assist export and import. Assist does not copy directly from one site to another site (2026-12-16). |
| Content | The bundle holds every live rating of the scheme. Ratings with an effective end date in the past are included. The import proposal marks them, and the person can leave them out. |
| Live or draft | The import writes live ratings, through `POST /ratings`. |
| Core defect | Raise [R21](../../core-issues/r21-rating-post-deletes-other-ratings.md). Until R21 is on the target, the import posts the First Premium ratings only (2026-12-18). It posts them before the person uploads the other ratings, so that a post deletes no uploaded rating. Nic owns how and when the post of the other record types starts. |
| Interim | Assist builds one mapped CSV file for each rating that it does not post, for a manual upload in the admin screens. The admin screen has one upload for each record type and risk group of an insurer (Nic's screenshot of 2026-12-18). |
| Rates | The bundle holds every rate of the scheme (Ben and Nic, 2026-12-18). That is each field of the Rates & Fees panel, for each insurer and risk group. An AdmSuperUser token can write a rate, so an AdmSuperUser import writes them. For an Administrator, the import gives a list of the values to type in. Raise [R22](../../core-issues/r22-rate-write-for-administrators.md) as a feature request. |
| Target | A new-scheme import and an import into an existing scheme both move the ratings. |
| Generator source | The rating section of a specification document. Nic checks the first drafts. |

## Core facts

`RA` is `SchemeServe.RatingsApi`. Lines are from `origin/master` `220c49b84`.

1. A rating is one scheme, insurer, risk group, and record type, with effective dates. It holds tables with a run index. A table holds rows. A row holds conditions and actions. Each has a name, a parameter, a value, and a column index. A condition can also have a range minimum and maximum (`RA/Models/Rating.cs:15-175`).
2. The record types are `First Premium`, `Adjustment`, and `Renewal` (`RA/Models/RatingScheme.cs:12-18`).
3. `GET /ratings?schemes={id}` lists only the schemes of the master account of the signed-in user. It holds no draft and no deleted rating (`RA/DAL/RatingsDb.cs:85-135`).
4. `POST /ratings` finds the newest live rating with the same scheme, insurer, and risk group, before its transaction (`RA/BLL/RatingsService.cs:35`). It writes the new rating and commits (`:46`). Then it deletes the rating that it found, outside the transaction (`:55-58`).
5. The query of fact 4 is `WHERE SchemeId, InsurerId, RiskGroupId, DeletedById = 0 ORDER BY RateTableCollectionId DESC` (`RA/DAL/RatingsDb.cs:341-345`). It does not compare the record type or the effective dates. So of a First Premium and a Renewal post for one insurer and risk group, only the last stays live. R21 asks Core to fix this.
6. No branch or commit fixes fact 4. The only rating branch, `origin/simon/new-ratings-engine`, does not change `RatingsService.cs` or `RatingsDb.cs`.
7. The post refuses an insurer that is not on the scheme and a risk group of another scheme. It also refuses a question name that the last saved set does not hold (`RA/BLL/RatingsService.cs:63-164`).
8. `PUT` and `PATCH` of a rating throw `NotImplementedException` (`RA/BLL/RatingsService.cs:197-210`). A change of a rating is always a new post.
9. `POST /ratings/drafts` runs the same checks as fact 7 and deletes no rating (`RA/BLL/DraftRatingsService.cs:34-169`). Before commit `44166ab46`, the draft post deleted an older draft. Core has no route that makes a draft live.
10. `GET /ratings/{id}/file` encodes the text as ASCII, so `£` becomes `?` (`RA/Controllers/RatingsController.cs:58-60`). It does not escape a double quote (`RA/BLL/RatingsService.cs:343-420`). Its file name has no effective date (`RatingsController.cs:62-65`).
11. `POST /ratings/convert` deletes each double quote and each empty cell. An empty cell moves the next cells to the wrong columns (`RA/BLL/RatingsService.cs:220-342`).
12. The rating engine is in the NuGet package `admSchemeServeDBLib`, with no source in Core. The quote path calls `SetCheapestRates` for First Premium and `SetCurrentRates` for an adjustment or a renewal (`SchemeServe.QuoteApi/BLL/CaseRecordCreationService.cs:729-739`). How the engine selects a rating by record type and dates is not known.
13. The admin upload of a rating file is not in Core. Slice 10 Task 17 read the engine's CSV reader in a decompiled copy of the package. That reader keeps a comma in a quoted cell and reads `""` as one quote (`ss-assist-app/src/domain/bundle/rating-lookups.ts:124-150`). It is not proven that the admin upload uses this reader.
14. Publish creates the risk group ids. The post checks names against the last saved set. So the import must save and publish the question set before a rating post.
15. A rate is one row of `SchemeRates`: scheme, insurer, agent, question name id, `Rate`, `Fee`, `CommissionFromInsurer`, and `CommissionToBroker` (`SchemeServe.RatesApi/Models/Rate.cs:11-75`). The Rates & Fees panel shows these rows.
16. `GET /rates` gives each rate with the `RiskGroupId` of the question that has the same question name id in the scheme's question sets (`RatesApi/DAL/RatesDb.cs:89-123`). It gives no question name. Administrators can read `/rates` and `/rates/{id}` (`BaseApi/PermissionsJson/Administrators.json:1135-1145`).
17. `POST /rates` and `PATCH /rates/{id}` are `ServiceAuthorise` (`RatesApi/Controllers/RatesController.cs:73`, `:91`). `AdmSuperUsers` has `CRUDS` on `GLOBAL`, so an AdmSuperUser can write a rate. An Administrator cannot (`BaseApi/PermissionsJson/AdmSuperUsers.json:1`).
18. Publish makes a rate only for the rate names: `IPT`, `PolicyFee`, `Basic_<id>`, each risk group modifier, `Net_<id>`, `Commission_<id>`, and `CommissionFromInsurer_<id>` (`QuestionSetsApi/DAL/QuestionSetsData.cs:579-846`, slice 15 Core fact 10). A new scheme gets these rows with default values.

## What exists in Assist

| Part | State | Source |
|---|---|---|
| Rating reads | `listRatingIds`, `getRating`, `listDraftRatingIds`, and `getDraftRating`. | `ss-assist-app/src/client/ratings.ts` |
| Rating post | `createRating`. | `ss-assist-app/src/client/ratings.ts` |
| Export | It reads each live rating for the lookups that the rating names, then drops the rating. | `ss-assist-app/src/ui/bundle/export-ratings.ts` |
| Rating parser | `parseRatingRead` gives a `RatingBody` from a read. | `ss-assist-app/src/domain/change/rating-names.ts:142` |
| Rebuild limits | `ratingLimits` finds a rating that a post cannot rebuild exactly. | `ss-assist-app/src/domain/change/rating-names.ts:186` |
| Content compare | `sameRatingContent`. | `ss-assist-app/src/domain/change/rating-names.ts:234` |
| Name changes | `applyRatingChanges` changes the question names in a rating. | `ss-assist-app/src/domain/change/rating-names.ts:372` |
| Rating CSV reader | `ratingCsvItems` reads a rating CSV as the engine does. | `ss-assist-app/src/domain/bundle/rating-lookups.ts:162` |
| Write step | Slice 15 posts a rating of the same scheme, reads it back, and checks that the old rating is not live. | `ss-assist-app/src/ui/rating-step.ts` |
| Id remap | `remapRecord` changes each id slot of a bundle record to the target id. | `ss-assist-app/src/domain/bundle/remap.ts:83` |
| Publish first | The import plan makes Publish required when a later unit needs a new risk group id. | `ss-assist-app/src/domain/bundle/import-plan.ts:246-260` |

## Part A: ratings in the bundle

### Export

1. Add the bundle kind `ratings` and the unit kind `rating`. The source id of a unit is the rating id.
2. Keep the JSON of each `GET /ratings/{id}` read in the bundle. Do not use the CSV route (Core facts 10 and 11).
   - Slice 10 Task 17 reads the ratings only when the person chooses the Lookups kind. The export now reads them when the person chooses Lookups, Ratings, or both.
   - The export reads each rating once. The lookups and the bundle use the same read.
3. Add a slot for each id that a rating holds:
   - the scheme, the insurer, and the risk group of the rating. Risk group 0 is the main rating and stays 0.
   - each risk group id inside a name or a value, such as `Basic_<id>`, `Net_<id>`, `Commission_<id>`, `CommissionFromInsurer_<id>`, and `RISKGROUP_ID_<id>_`. Use the same token rules as the question set (`ss-assist-app/src/domain/bundle/question-set.ts`).
   - each lookup that a rating names by its id.
4. A rating names a question by its name, not by an id. The bundle keeps the name.
5. The manifest lists each rating with its insurer, risk group, record type, effective dates, and the count of its tables and rows. It marks a rating whose effective end date is in the past.
6. A cut by risk group keeps the main ratings only when the cut keeps Main. It keeps each rating of a chosen risk group. A cut by insurer keeps the ratings of the chosen insurers.
7. A rating is one unit. It does not split over batches.
8. When a rating read fails, the manifest lists the rating in `unmoved` with the reason. A 404 means that the rating was deleted after the list read, so the export leaves it out with no entry.
   - Task 17 records the same failed read as `lookupSources.ratings: "unread"`. Both records come from the one read. The export does not read the rating a second time.
9. The person signs in to the account that owns the source scheme (Core fact 3). The export page says so when the ratings list is empty.

An older bundle with no ratings must still import. The plan decides if the bundle format version changes.

Task 17 also lets the person drop a rating CSV file on the Export screen, for its lookups only. Part A does not use a dropped file as the source of a rating. A CSV file loses data (Core facts 10 and 11), and it holds no insurer, risk group, record type, or dates. A dropped file still adds its lookups, as before.

### Import plan

1. The import plan adds a `ratings` step after the `publish` step.
2. A rating that names a risk group other than 0 makes Publish required, with the existing text.
3. Map each id slot with the import map (`remapRecord`). An id with no target blocks the rating.
4. Apply the question name choices of the question map (slice 10 Task 5) to each name in a condition, an action, and a formula. Use `applyRatingChanges`.
5. Check each mapped rating. Each of these blocks the rating:
   - a limit from `ratingLimits`, apart from an unknown item name.
   - an insurer that is not on the target scheme.
   - a value that the CSV file cannot hold. The plan finds these from the engine's reader (Core fact 13).

   Assist cannot be sure of the names that the checks below find. Core's source checks them against the last saved set and its enums (`RA/BLL/RatingsService.cs:83-158`). Nic reports that Core accepts system reserved names (2026-12-18). So each of these gives a warning on the rating only. The rating keeps its state and its post rule, and Core decides at the post. A refusal writes nothing, and the rating goes in the rating files:
   - an item name that is not in the condition and action names that Assist knows.
   - a question name that the target set does not hold after the import. Use the names that Core checks (Core fact 7). Examples of system reserved names are `CurrentInsurer`, `Claims_Table_RowCount`, and `MP_*`. No question set holds them.
6. Group the ratings by target scheme, insurer, and risk group. Show each group with more than one rating. Core fact 5 applies to such a group.
7. In an existing scheme, read the live ratings of the target scheme. Show each target rating that a post would replace (Core fact 4).
8. Show each rating with its insurer, risk group, record type, dates, and size. The person can leave out a rating. An expired rating shows a mark.

### Interim: mapped CSV files

Until Nic turns on the post, the `ratings` step makes no write. It gives files.

1. Assist builds one CSV file in the browser from the mapped JSON of each rating that passes the checks. It does this only for a rating that the step does not post.
2. The file has the form of Core's file (`RA/BLL/RatingsService.cs:343-420`). Each table starts with a header row of `Name` or `Name:Parameter`. Each cell is quoted. A double quote in a value becomes `""`. A line of 80 `#` characters separates the tables, in run index order.
3. The text is UTF-8, so `£` stays `£`. Core fact 10 does not apply.
4. The file name holds the target scheme, insurer, risk group, record type, and effective start date. So two date versions get different names.
5. One download gives a ZIP with each file and a list. For each file, the list gives the target insurer, risk group, record type, and effective dates. The person needs these values for the upload form.
6. The files of a new scheme need the target risk group ids. So the download is available only after the import publishes the set. For an existing scheme, it is available when the published set holds each risk group.
7. A test reads each built file with `ratingCsvItems`. The items must equal the items of the mapped rating.

### The post

Until R21 is on the target, the step posts a First Premium rating only when the post deletes no rating that the import needs:

- The plan holds one First Premium rating for its target insurer and risk group.
- The target group has no live rating, or its newest live rating is a First Premium rating. The proposal shows that rating as replaced.

Each other rating goes in the rating files. The step text tells the person to upload the files only after the import ends. A run again reads the target ratings again (Import plan, step 7), so a post never deletes a rating that the person uploaded.
Nic decides how and when the post of the other record types starts, after R21.

1. After the person's sign-off, post one rating at a time with the person's own token.
2. Read back each new rating. Compare it with the mapped rating with `sameRatingContent`.
3. Record each new rating id in the import map. A run again skips a rating that the map holds.
4. After the last post, read the ratings list again. Check that each rating of the plan is still live. Report each rating that Core deleted.
5. A 400 from the post means that Core wrote nothing and deleted nothing. Core checks the rating before it writes or deletes (`RA/BLL/RatingsService.cs:31-33`, then `:35-58`). The step shows the message of Core, puts the rating in the rating files, and continues with the next rating. A run again posts the rating again.
6. Any other failed post stops the step. The run again continues from that rating.

### What the build found

Tasks 1 to 10 are on `main` (2026-12-18). The build added these rules to the design above.

Export:

- The Ratings kind is on the Export screen, and it is ticked by default. The panel gives the count of ratings in the cut.

Import plan:

- A rating with insurer 0 is blocked. The post needs an insurer of the scheme.
- A rating of an insurer that the import creates is blocked on an existing scheme. An import adds no insurer to an existing scheme (Core request R12).
- Assist reads the live ratings of an existing target scheme only when the session account owns the scheme. The ratings list gives only the schemes of the master account of the session (`RA/DAL/RatingsDb.cs:92`). The scheme record gives the owner account, and the receiving account of a shared scheme. When the session account does not own the scheme, or receives it as a shared scheme, the live ratings are unread. A rating of an unread group never gets a post.
- An import can continue in a scheme that an earlier run created. Assist then reads the live ratings of that scheme on each build of the proposal, with the same owner check. The same post rule decides, with one more condition: the import map must name each live rating of the group. If it does not name one, Assist does not post over it, and the rating goes in the rating files. The person most likely uploaded that rating from the files of the earlier run, and the file can hold tables that a post strips. Assist checks this condition again directly before the post. A rating that an earlier run posted and that is live shows as already on the target. When the read fails or does not end, the live ratings are unread.
- The proposal lets the person leave out one rating, or all expired ratings in one action.
- An import of only ratings found ratings that Assist blocked, but that are live on the source. They refer to names that no question set holds, or to item names that Assist does not know. Nic reports that these are system reserved names that Core accepts. Assist cannot prove this, so each such name now gives a warning only, and the import posts the rating. When Core refuses the post with a 400, Core wrote nothing, so the step puts the rating in the rating files and continues.

The post:

- The First Premium rule counts the ratings of a target group over all entries of the manifest, not only the loaded batch. A rating that the person left out does not count. A target group that Assist cannot find blocks the post of each First Premium rating ("fails closed").
- Before each post, the step reads the live ratings of the group again. It does not post when the group changed after the proposal.
- Sometimes the newest live rating of a group is a rating that the import posted for another rating of the bundle. Then the step does not post. So a later batch cannot delete a post of an earlier batch.
- The import map records each posted rating. A run again does not post that rating again. When the newest live rating of the group has the same content, the step adds that rating to the map and does not post.
- Core can fail after its commit (`RA/BLL/RatingsService.cs:46-61`). So a post that fails with a status other than 400, or with no clear answer, stops the step. The text tells the person to run the import again.
- Live is read-only. The step makes no post and builds no file on live.

Rating files:

- A file holds a range in the value text. Core's CSV reader and writer hold only the value of an item (`RA/BLL/RatingsService.cs:220-340`, `:343-400`). In the bundle of scheme 4047, each of the 180 range items has the value `<min>-<max>`, equal to its `rangeMin` and `rangeMax` (Task 10e, 2026-12-21). So a file can hold a rating when each range equals its value text. A rating with a range that differs from its value text gets no file. Such a rating needs the post. The admin upload is not in Core. But SchemeServe's own download writes the same value text, and underwriters have uploaded such files for years (Nic, 2026-12-21).
- A rating with a `:` in an item name or a parameter, or with a line break, gets no file. This does not block the post.
- Each line ends with CRLF. Two files with the same name get the suffixes `-2`, `-3`, and so on.
- The step builds the files again from the bundle and the import map at each run. A batch with a ratings step is never recorded as done, so the person can always download the files again.
- The step text tells the person to upload the files only after the last batch of the import ends.

Review of a ratings-only import (Nic, 2026-12-19, Task 10b):

- Each rating has one route: the post, a rating file, or not moved. The proposal counts each route. A rating that is not moved does not count as mapped.
- An empty item name or value gives a warning only (Nic, 2026-12-19, Task 10c). The source marks `Name` and `Value` as `[Required]` (`RA/Models/Rating.cs:182`, `:184`). But the source was wrong for names before, and a range condition can have an empty value. A 400 writes nothing and deletes nothing, so the step tries the post. Core decides, as for a name warning. A file holds an empty value (`RA/BLL/RatingsService.cs:391-394`).
- In a post, Core checks each question name against the names of the set. In the source, Core's post check also accepts only four names for each risk group: `Basic_<id>`, `Net_<id>`, `Commission_<id>`, and `CommissionFromInsurer_<id>` (`RA/BLL/RatingsService.cs:108-112`, `:133-139`). Nic reports other reserved names of SchemeServe, such as `Commission_<id>_IndexLevel0`. No question set holds them. Assist gives no warning for them, and Core decides at the post.
- The group note counts only the ratings that the import posts. A rating that the import does not post shows no replace text.

Import of scheme 4047 from labs into scheme 88393 on dev (Nic and Ben, 2026-12-21, Task 10d):

- Core refused all 12 posts with a 400 and wrote nothing. The posts that Core refused for a question name failed on names that the last saved question set of scheme 88393 does not have. Core compares the whole name, with no case, after a cut at `|` (`RA/BLL/RatingsService.cs:132-140`, `:150-158`). Core gives only the first failure of a post.
- Ben says that these names are historic data. Each one sits in a table that the rating no longer needs. In a rating file, a table is the block between two `####` lines. So before the post, Assist strips each table that has a missing question name. It keeps each other table as it is. The proposal shows each stripped table and its missing names. This is on by default. A Keep action sends the rating to the rating files.
- `GetCover` is not in Core's list of condition names (`RA/BLL/RatingsService.cs:462-492`), so Core refuses it at the post. Ben says that the condition `Cover` does the same work. So for the post, Assist changes the condition name `GetCover` to `Cover` and keeps the parameter. A rating file keeps `GetCover`.
- Core also refused `Commission_104908_IndexLevel0`. The post check holds only `Commission_<id>` for the risk group, and the whole name must be equal. SchemeServe uses `_IndexLevel<n>` names, so they are not historic data. Ben says that in about 99% of ratings, no table needs the `<n>` value. The names may be specific to one client. [R23](/docs/core-issues/r23-rating-post-index-level-names.md) records the questions for later.
- So the proposal shows each table with an `_IndexLevel<n>` name, and the person chooses. Strip the table, and Assist posts the rest of the rating. Or keep the table, and the rating goes in the rating files when a file can hold it. Until the person strips the table, the rating does not have the post route.
- Two ratings have the action `RemoveAllEndorsements ` with a space at the end. Core checks a name with `Enum.TryParse` (`RA/BLL/RatingsService.cs:128-131`, `:146-149`), and Core did not refuse the action in the run. So Assist trims the spaces at the start and end of a name before it checks the name (Task 10f). The file keeps the name as it is.
- One rating has the condition `Terrorism`, which is not in Core's list of condition names. Nic decided (2026-12-21) that the person chooses, as for an `_IndexLevel<n>` name. The proposal gives a Strip action for each table with a condition or action name that Core does not know. If the person does not strip the table, the rating goes in the rating files.
- 11 of the refused ratings have a condition range, so the rating files could not hold them. When Assist strips the historic tables, it can post these ratings.
- The step state showed "Done" when no rating moved. The result was one paragraph.

Rates (Tasks 11 to 13) wait for a Core request. A test read of `GET /rates` on labs gave rows that do not agree with the Rates & Fees panel. The rows have insurer 0 in place of the insurer of the panel. They have a risk group that is not on the scheme. The query in `RA/DAL/RatesDb.cs:60-123` appears to put the template id and the scheme id in the wrong columns. It also appears to filter the risk groups with the insurer ids. A rate row gives a question name id, and no Assist read gives the name of that id. Nic checks the rows on the database first. Then the agent writes the Core request.

## Part A: rates in the bundle

Ben asked on 2026-12-18 for the Insurer Commission of each risk group, such as 40.0000. The other fields of the Rates & Fees panel move too.

### Export

1. Add the bundle kind `rates` and the unit kind `rate`. The export reads `GET /rates` for the scheme (Core fact 16).
2. Keep each field of the rate: insurer, agent, `Rate`, `Fee`, `CommissionFromInsurer`, `CommissionToBroker`, and the risk group id.
3. Name each rate by the question of the exported set that has its question name id. The plan finds how the set gives the question name id. A rate with no such question goes in `unmoved` with the reason.
4. A cut by risk group or by insurer filters the rates as it filters the ratings.

### Import

1. Map each rate to the target scheme, insurer, agent, and rate name. A risk group rate name takes the target risk group id, so `Basic_12` can become `Basic_57`.
2. After Publish, read the target rates. Publish makes the target rows with default values (Core fact 18). A target rate matches by insurer and rate name.
3. Show each rate with its before value from the target and its after value from the bundle. A rate with the same values is not a change.
4. An AdmSuperUser import writes each changed rate after the person's sign-off: `PATCH /rates/{id}` for a matched row, `POST /rates` for a missing row. It reads back each rate.
5. An Administrator import makes no rate write. It gives the list of values for each insurer and risk group, for the person to type in. The list follows the order of the Rates & Fees panel.

## Part B: the rating generator

Part B starts after Part A is in use. Its plan fixes the details. This section gives the design.

1. **Load.** The question set, the insurers, and the risk groups of the open scheme. The rating section of a specification document, from text, PDF, or DOCX, as in slice 5 and slice 11.
2. **Vocabulary.** The condition and action names that real ratings use, from queries R1, R2, and R4. Draft only these names, with their real parameter forms. Write the result in `docs/` as names and counts only.
3. **Act.** GLM 5.3 drafts `RatingBody` JSON. One model call for each insurer, record type, and risk group slot, then for each batch of risk groups. Do not cap tokens, reasoning, or effort below what the model supports.
4. **Coverage.** Code checks that each part of the rating section maps to a draft, or is listed as not drafted. Never drop a part with no report.
5. **Check.** The checks of the import plan, step 5, apply to each draft. A failed check goes back to the model once with the reason.
6. **Apply.** After the person's sign-off, the proposed write is `POST /ratings/drafts` (Core fact 9). It deletes no rating. Open question 2 asks how a person makes a draft live. The step also gives the CSV file of Part A.
7. **Compare.** Read back the draft. Compare it with the proposal. Show the live rating of the same slot beside the draft, when one exists.
8. **Evaluation.** A new evaluation set, E7, measures the drafts against the ratings of a finished scheme and its specification. E7 gates the model in the UI. `docs/model-results.md` records each run.

Nic checks the first drafts. The UI marks a model draft as a draft until the person signs off.

## Tech stack

As in `CLAUDE.md`. TypeScript, React with Vite, Cloudflare Workers, vitest. Part B uses Workers AI through `env.AI`, through the one adapter. No new dependency. The ZIP uses the existing writer in `ss-assist-app/src/domain/bundle/zip.ts`.

## Commands

Run each command from `ss-assist-app/` with Node 22: `fish -c 'nvm use 22 >/dev/null; and pnpm test'`.

```bash
pnpm test          # vitest run, offline
pnpm typecheck     # tsc --noEmit
pnpm build         # tsc --noEmit, then vite build
pnpm dev           # http://localhost:5174/apps/assist/
```

## Project structure

| Path | Change |
|---|---|
| `src/domain/bundle/types.ts` | The `ratings` kind and the `rating` unit. |
| `src/domain/bundle/ratings.ts` | New. The rating record, its slots, the cut, and the manifest entry. |
| `src/domain/bundle/rating-csv.ts` | New. The CSV builder and the file list. |
| `src/domain/bundle/rates.ts` | New. The rate records, their names, and the rate plan. |
| `src/client/rates.ts` | New. The rates read, and the rate patch and post. |
| `src/domain/bundle/import-plan.ts` | The `ratings` step, its checks, and its groups. |
| `src/ui/bundle/export-ratings.ts` | Keep each rating read for the bundle. |
| `src/ui/bundle/import-steps.ts` | The `ratings` step: the files now, the post later. |
| `src/ui/bundle/ImportProposal.tsx` | The ratings list, the marks, and the download. |
| `src/domain/rating/` | New, Part B. The draft task, the coverage check, and the prompt. |
| `docs/core-issues/r21-rating-post-deletes-other-ratings.md` | New. Core request R21. |

The plan can change these names. It must keep pure code in `src/domain/` and calls in `src/client/`.

## Module structure

- `src/client/` holds each SchemeServe call. Part A adds the rates read and the rate write. Part B adds `createDraftRating`.
- `src/domain/` holds pure code with no call: the slots, the remap, the checks, the CSV builder, and the draft checks.
- `src/ui/` holds the steps and the panels. A step calls the client and the domain code.
- `src/worker/` holds the model task of Part B, behind the model adapter.

## Code style

As in [Coding Standards](../../coding-standards.md). Each comment that states a Core fact cites the file and line. Use the names of this spec: rating, record type, risk group, mapped rating, rating file.

## Testing strategy

- vitest, offline. The fixtures are synthetic ratings. No name or value from `inputs/` or from a real rating goes into a fixture.
- Export: each slot kind, a risk group token in a name and in a value, and a lookup by id.
- Export: a cut by risk group, a cut by insurer, a failed read, a 404 read, and an expired rating.
- Import plan: an id with no target, a question name change, and each blocking check.
- Import plan: a group with more than one rating, a target rating that a post replaces, and a left-out rating.
- CSV builder: the round trip through `ratingCsvItems`, a comma, a double quote, `£`, an empty value, and the table order by run index.
- The post step, with a fake API: the order, the read-back, a failed post, a run again, and a rating that Core deleted.
- The First Premium rule: each case of "The post", and a test that the import posts no Adjustment or Renewal rating.
- Rates: the name of each rate, the risk group id change, and a matched and a missing target row.
- Rates: the AdmSuperUser write, and a test that an Administrator import sends no rate write.
- Part B: the coverage check, the draft checks, and the model call with a fake AI binding. E7 runs the real model, one run at a time, after other test runs stop.

## Boundaries

- Always: take before and after values from the record, never from model text. Check each rating before the UI shows it as ready.
- Always: write with the person's own token, only after the person's sign-off.
- Ask first: a change to the bundle format version. A new Core request other than R21 and R22.
- Never: post a rating that the rule of "The post" does not allow. Write a rate with an Administrator token. Write on live. Call SchemeServe from the Worker.
- Never: call the SchemeServe APIs from an agent session. Nic runs each query.

## Success criteria

1. Nic exports a labs scheme with ratings. The bundle holds each live rating that the ratings list gives, and the manifest lists each one.
2. Nic imports the bundle on another labs site as a new scheme. The proposal shows each rating with its target insurer and risk group, and each block with its reason.
3. Nic imports the bundle into an existing scheme. The proposal shows each target rating that a post would replace.
4. The import posts each First Premium rating that the rule of "The post" allows. It gives a ZIP of mapped rating files and a list for the other ratings.
5. Each file holds only target ids. `£` and double quotes stay as they are.
6. Nic uploads the files in the admin screens. A quote on the new scheme gives the same premium as on the source scheme.
7. The post step reads back each rating, and reports each rating that Core deleted.
8. An AdmSuperUser import writes each rate of the source scheme. The Rates & Fees panel of the target shows the source values, such as Insurer Commission 40.0000. An Administrator import gives the list of values.
9. Part B: E7 passes the bar that Nic sets. Nic checks the first drafts in the UI.

## Risks

- The admin upload may not read UTF-8, or may read the CSV in a different way from the engine's reader. Nic tests one file with `£` and a quoted comma on labs first.
- The upload form may need fields that the list does not give. Nic's first upload shows this.
- The engine's choice among ratings by record type and dates is not known (Core fact 12). Two date versions of one slot may behave differently after the move.
- R21 may choose a delete rule that differs from the groups that Assist shows. The import step then changes with R21.
- The admin upload may delete a rating of another record type, as Core fact 4 does. Then an upload after the First Premium post deletes it. Nic checks the first upload on labs.
- The rate write uses `ServiceAuthorise` routes. A Core change of the permissions can stop the AdmSuperUser write.
- A large scheme may have many ratings. The export reads each one, so the export takes longer.

## Queries for Nic to run

Read-only. Each query returns counts or names only. None returns a value from a cell. Run each on dev first.
The column names come from `RA/Models/Dbo.cs:13-100`. If a query fails on a column name, the database differs from the model. Nic notes it, and the agent reads the table definition again.

Query R5 is for Part A. It must prove how many live ratings share a scheme, insurer, and risk group. So it shows how much Core fact 5 affects a move. Nic gives the client scheme id, or leaves the filter out for all schemes.

```sql
SELECT rc.SchemeId, rc.InsurerId, rc.RiskGroupId,
       COUNT(*) AS LiveRatings,
       COUNT(DISTINCT rc.RecordType) AS RecordTypes
FROM RateTableCollections rc
WHERE rc.DeletedById = 0
  -- AND rc.SchemeId = <scheme id>
GROUP BY rc.SchemeId, rc.InsurerId, rc.RiskGroupId
HAVING COUNT(*) > 1
ORDER BY LiveRatings DESC;
```

Result of R5 on 2026-12-18, through the ratings list of the first target scheme on labs (ss-query run `20261218T121610-2ce6b3`, approved by Nic):

- The scheme has 59 live ratings in 24 groups of insurer and risk group, over 12 insurers. 23 are First Premium, 15 are Adjustment, and 21 are Renewal.
- 21 groups have more than one rating. 14 groups have all three record types. 7 groups have First Premium and Renewal.
- No rating has effective dates. So no rating is expired, and no group has two date versions of one record type.
- A post of every rating through Core today would keep only 24 of the 59 ratings (Core fact 5). The First Premium post is safe: 23 ratings, one in each group that has one.

Query R1 is for Part B. It must prove which condition names real ratings use, and how often.

```sql
SELECT c.ConditionName, COUNT(*) AS Uses, COUNT(DISTINCT t.RateTableCollectionId) AS Ratings
FROM RateTableRowConditions c
JOIN RateTableRows r ON r.RateTableRowId = c.RateTableRowId
JOIN RateTables t ON t.RateTableId = r.RateTableId
JOIN RateTableCollections rc ON rc.RateTableCollectionId = t.RateTableCollectionId
WHERE c.Deleted = 0 AND r.Deleted = 0 AND t.Deleted = 0 AND rc.DeletedById = 0
GROUP BY c.ConditionName
ORDER BY Uses DESC;
```

Query R2 is for Part B. It must prove the same for action names, and which actions use a parameter.

```sql
SELECT a.ActionName,
       COUNT(*) AS Uses,
       SUM(CASE WHEN a.ActionParameter IS NULL OR a.ActionParameter = '' THEN 0 ELSE 1 END) AS WithParameter,
       COUNT(DISTINCT t.RateTableCollectionId) AS Ratings
FROM RateTableRowActions a
JOIN RateTableRows r ON r.RateTableRowId = a.RateTableRowId
JOIN RateTables t ON t.RateTableId = r.RateTableId
JOIN RateTableCollections rc ON rc.RateTableCollectionId = t.RateTableCollectionId
WHERE a.Deleted = 0 AND r.Deleted = 0 AND t.Deleted = 0 AND rc.DeletedById = 0
GROUP BY a.ActionName
ORDER BY Uses DESC;
```

Query R3 is for Part B. It must prove the size of real ratings: tables, rows, and items for each rating, by record type. It tells the plan how to slice the model calls.

```sql
SELECT rc.RecordType,
       COUNT(DISTINCT rc.RateTableCollectionId) AS Ratings,
       COUNT(DISTINCT t.RateTableId) AS Tables,
       COUNT(DISTINCT r.RateTableRowId) AS Rows,
       MAX(x.RowsInRating) AS MaxRowsInOneRating
FROM RateTableCollections rc
JOIN RateTables t ON t.RateTableCollectionId = rc.RateTableCollectionId AND t.Deleted = 0
JOIN RateTableRows r ON r.RateTableId = t.RateTableId AND r.Deleted = 0
JOIN (SELECT t2.RateTableCollectionId, COUNT(*) AS RowsInRating
      FROM RateTables t2 JOIN RateTableRows r2 ON r2.RateTableId = t2.RateTableId
      WHERE t2.Deleted = 0 AND r2.Deleted = 0
      GROUP BY t2.RateTableCollectionId) x ON x.RateTableCollectionId = rc.RateTableCollectionId
WHERE rc.DeletedById = 0
GROUP BY rc.RecordType;
```

Query R4 is for Part B. It must prove how the parameter of each action name is formed, from up to five distinct parameter forms for each name. Nic checks the result before he saves it. A parameter is a question or table name, not client data, but Nic must delete a result row with client data.

```sql
SELECT ActionName, ActionParameter
FROM (SELECT a.ActionName, a.ActionParameter,
             ROW_NUMBER() OVER (PARTITION BY a.ActionName ORDER BY MIN(a.RateTableRowActionId)) AS n
      FROM RateTableRowActions a
      WHERE a.Deleted = 0 AND a.ActionParameter IS NOT NULL AND a.ActionParameter <> ''
      GROUP BY a.ActionName, a.ActionParameter) p
WHERE n <= 5
ORDER BY ActionName, n;
```

## Open questions

1. Where is the code of the admin upload of a rating file? It is not in Core. Does it delete an older rating, as Core fact 4 does? Does it read UTF-8?
2. Does a draft rating show in the admin screens, and how does a person make it live? Core has no route for this (Core fact 9). Part B needs the answer.
3. Which delete rule must R21 follow? Must a new date version replace only a rating with the same dates, or also one with overlapping dates? R21 records the question for the Core team.
4. Can a test case show how the engine selects a rating by record type and dates, in place of the source? Query R5 and a dry run on a case can help.
5. Which finished scheme and specification give the reference for E7?
6. Can the client move wait for Part A, or does it use the ss-query route in the meantime? That route only downloads. A person changes the ids and uploads each file by hand.
