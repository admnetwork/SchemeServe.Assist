---
type: Guide
title: "Spec: Slice 12, ratings in the bundle and the rating generator"
description: Part A puts every live rating and every rate of a scheme in the bundle and maps them on import. Until Core R21 is on the target, the import posts only the First Premium ratings and gives mapped rating files for the others. An AdmSuperUser import writes the rates. Part B builds the ratings of a specification. The model reads each rate table, and code builds and checks the rating.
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

Part B comes after Part A, and after [Slice 18](slice-18-rules-from-specification.md), because the rules inform the ratings (Nic, 2026-12-26). The model reads the rating section of a specification, and code builds the ratings from it. Nic checks the first prices.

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
| Part B: the write | Assist posts the First Premium rating of a built scheme (2026-12-30). |
| Part B: adjustment and renewal | They come as files that the person uploads, until R21 is done. Nic starts R21 as soon as he can (2026-12-30). |
| Part B: IPT | IPT on the premium only is the default, "allow the user to switch" (Nic, 2026-12-31). |
| Part B: the covers of a loading | The default of question 7 is reasonable, "allow the user to do whatever schemeserve allowd them to do" (Nic, 2026-12-31). |
| Part B: an unclear price | Assist uses a default, shows the effect in pounds, and does not stop (Nic, 2026-12-31). |
| Part B: change a rating | The person edits the rating in place in Assist. "They can edit it in place in Assist" (Nic, 2026-12-31). Then the person downloads the file and uploads it in the admin screens, or lets Assist upload it. There is no Excel and no file that comes back. See "The editor". |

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
- An import can continue in a scheme that an earlier run created. Assist then reads the live ratings of that scheme on each build of the proposal, with the same owner check. The same post rule decides, with one more condition: the import map must name each live rating of the group. If it does not name one, Assist does not post over it, and the rating goes in the rating files. The person most likely uploaded that rating from the files of the earlier run, and the file can hold tables that a post strips. Assist checks this condition again directly before the post. The proposal says that the environment has a live rating that this import did not post. It also says that the person can upload the file in SchemeServe. There is no choice to post over it, also when Assist cannot compare the content. There is one exception, and only for the newest live rating of the group. When it has the same content, an earlier post with no clear answer wrote it. Assist then adds it to the import map and posts nothing. A rating that an earlier run posted and that is live shows as already on the target. When the read fails or does not end, the live ratings are unread.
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

The person gives a specification, and the build of [slice 11](slice-11-build-from-specification.md) makes the question set. [Slice 18](slice-18-rules-from-specification.md) adds the rules, the warnings, and the endorsements.
Part B adds the ratings of the same specification. Then one specification gives a scheme that quotes, and Nic can say what is wrong with each part.

The first aim is the right price for buildings and contents. Loadings, optional covers, and the files for adjustment and renewal come after it.

### How SchemeServe calculates a price

Core has no source for the rating engine. It is in the package `admSchemeServeDBLib`. On 2026-12-30 an agent read a decompiled copy of version `4.0.0-ci-2026-08-07.1`.
Core uses the build of 2026-11-02 (`SchemeServe.QuoteApi/SchemeServe.QuoteApi.csproj:26`), which is not on this machine. The stored procedures are not in the package. Nobody tested these facts on dev.

| Fact | Source | Effect on Part B |
|---|---|---|
| A rating has tables, a table has rows, and a row has conditions and actions. Each action needs a value. | `RA/Models/Rating.cs:15-190`, [R27](../../core-issues/r27-rating-post-refuses-empty-value.md) | Code builds this shape. An empty cell is not possible in a post. |
| Tables run in order. A later table can use the results of an earlier table. | `RateTableCollection`, `RateTables` | The order is fixed: reset, cover and rate, loadings, minimums, fee, IPT, commission. |
| All conditions of a row must match. Each row that matches runs, not only the first one. With no match, nothing changes. | `RateTable.GetActionsToExecute` | Two bands must not overlap. Each table needs a reset before it. |
| A range includes its two ends. | `RateTable.CheckConditionMatch` | "31 to 90" and "91 to 180" are right. "10,000 to 25,000" and "over 25,000" need a decision about the end value. |
| A condition on a property column gives the value to that property only. | `RateTable.ExecuteMatches` | One table can give a different rate for each property. |
| The premium is the cover x the rate / 100. | `Answer.CalculateResult` | A rate of 0.85 for each 1,000 becomes 0.085. Code converts it, not the model. |
| A fixed amount comes from `SetFee`. It clears the rate. | `Answer.SetFee` | A flat premium and a policy fee use it. |
| Loadings on a property run in order, each one on the result of the one before. | `MultiRowDataRowRiskGroupModel.CalculateDiscounts` | 25% and then 10% give 37.5%, not 35%. |
| `SetMinNet` needs a loading with the name `AutoLoad_Total_Main` or one of two equal names. `SetRiskGroupMinNet` needs `AutoLoad_<group name>`. | `Endorsement.SetMinimumNetPremium` | The question set must have these loadings before the rating can use them. |
| IPT is the net premium x the IPT rate / 100. The policy fee is not in it. | `Endorsement.UpdateTotals` | IPT on a fee needs a formula. See "The switches". |
| `SetMinNet` also raises a premium of zero. | `Endorsement.SetMinimumNetPremium` | The minimum has the condition that the net premium is 0.01 or more. See "A case with no price". |
| A new case takes the policy fee and the IPT rate from the scheme. Then the rating can change them. | `QA/BLL/CaseRecordCreationService.cs:688-698` | The rating sets the fee, IPT, and the insurer commission. So Part B needs no write of rates, and [R22](../../core-issues/r22-rate-write-for-administrators.md) does not stop it. |
| The main risk groups use one rating, with risk group 0. Each add-on group uses its own rating. | `Rating.SetCheapestRates`, `RA/BLL/RatingTranslationService.cs:19` | One file for each insurer covers all main groups. An add-on cover needs one more. |
| The engine leaves out an insurer with no rating or a price of zero, unless it is the default insurer of the group. | `Rating.SetCheapestRates` | `Main` must have the insurer as its default insurer. |
| For an adjustment, Core rates the full term, and then takes the difference for the days that remain. With no Adjustment rating, the change is zero. | `QA/BLL/CaseRecordCreationService.cs:727-780` | The Adjustment rating holds the same tables as First Premium, with another fee. |

`QA` is `SchemeServe.QuoteApi`. `RA` is `SchemeServe.RatingsApi`.

### The first test

The test is section 6 of the invented specification of E4, `ss-assist-app/eval/e4/specification.txt:176-307`.
A "Refer" cell gives no rate. It belongs to the rules of slice 18.

| Part | Possible | Tables and actions | What stays open |
|---|---|---|---|
| 6.1 Sections and risk groups | Partly | A risk group for each cover | "Fees", "Commission", and "Tax" are totals in SchemeServe, not risk groups. Accidental damage is a loading, not an "Add-ons" group. |
| 6.2 Buildings rates | Yes | One table: property type and construction give the rate for each property | Which options of P7 are "standard"? |
| 6.3 Contents rates | Yes | One table: occupancy gives the rate for each property | "Owner occupied" is an option of P4, but it has no rate. |
| 6.4 Property owners liability | Partly | One table with a fixed amount for each limit. Built in Task 24. | No question asks for the limit. C3 is a yes or no question. The rating uses the default limit of the specification, and the person can change it. |
| 6.5 Employers liability | Partly | One table with a fixed amount. Built in Task 24. | No question asks for the kind of employee, and the text gives no default. Each case with the cover then refers. |
| 6.6 Optional covers | Yes, but terrorism only refers | Loss of rent: a formula on the buildings premium, and a group minimum. Accidental damage: a 15% loading on each property, built in Task 24. Legal expenses: a fixed amount, built in Task 24. | Is the minimum of loss of rent for each property or for the policy? Does the 10% use the premium before or after the loadings? |
| 6.7 Loadings and discounts | Partly | One table for each factor. Claims use two rows for "or". | Which covers does each loading change? What are "theft-exposed covers"? |
| 6.8 Minimums, fees, commission, IPT | Partly | `SetMinNet`, `SetFee`, and `SetRate` | A minimum for each property has no action, so it needs a formula. The specification gives no IPT rate. A commission for one broker cannot go in a posted rating ([R23](../../core-issues/r23-rating-post-index-level-names.md)). |
| 6.9 Adjustment | Yes | The First Premium tables, with the adjustment fee | "Refer when the risk increases" is a rule. |
| 6.10 Renewal | Partly | The First Premium tables, with the renewal fee | "The current rating guide" and "5% on the expiring premium" are two different prices. Nobody proved that a rating can read the expiring premium. |

### What must exist first

| Item | Today |
|---|---|
| Risk groups | The build makes `Main` only (`src/domain/build/new-scheme-set.json`). Part B adds one group for each cover. |
| Property charges, loadings, and calculation questions | The build makes none (`src/domain/change/apply.ts:105-106`). Part B adds them. |
| Insurers | A built scheme has none. The person adds them in the import proposal. |
| Default insurer | It is 0 in the built set. Part B sets it from the insurer that the person chose. |
| Section names and option values | The build has them. The rating uses the form names and the answers of the built set. |
| Rates and fees | Not necessary. The rating sets them. |
| Lookups | Not necessary for the first path. A small table goes in the rating itself. |

### The division of work

The earlier text of Part B let the model write `RatingBody` JSON. This design replaces it.

| | The model writes `RatingBody` | The model reads a neutral structure, and code builds |
|---|---|---|
| Coverage | Code cannot tell which cell of the specification a row came from. | Each cell has a state, so code can prove that none is lost. |
| Right rates | The model converts units and names actions. | Code converts units and names actions. |
| Order, resets, and minimums | The model must know the engine. | Code always writes the same order. |
| Review | The person reads SchemeServe actions. | The person reads the table of the specification again. |
| Adjustment and renewal | Three more large outputs. | Code builds them from the same structure. |

Recommendation: the neutral structure. Each table or sentence with a rate gives one rating item:

- **Target:** the cover that it prices, or the policy.
- **Basis:** a rate for each 1,000, a percentage, a fixed amount, a loading, a minimum, a fee, a commission, or a tax rate.
- **Factors:** for each one, the question of the built set, and its answers or its number range.
- **Cells:** for each combination, the number as the specification writes it, and a state.
- **Source:** the exact text and its section.

A cell has one of four states: built, refer (slice 18), needs a decision, or not built with a reason.

### The steps

1. **Find.** Code takes the table rows and notes that can hold a rate, as slice 18 does for rules. The input also has the accepted rules of slice 18 Task 15.
2. **Read.** The model returns rating items. The call goes through the one adapter, streams, and has no limit on tokens. The model never gives an id, an action name, or a converted rate.
3. **Refuse faults.** Code checks each item against the text and the built set. It refuses a number that is not in the source text, and an unknown question or answer. It also refuses two bands that overlap, and an option with no cell. Only the faults go back to the model, one time.
4. **Decide.** The person answers each open decision. A missing question goes to the suggestions of slice 11 Task 34, so that the person can add it.
5. **Prepare the set.** Code adds the risk groups, the charges, the loadings, and the calculation questions to the built set.
6. **Build.** Code makes the rating from the items. Each row keeps a link to its cell.
7. **Prove.** Code calculates the price of made-up cases. See the next section.
8. **Hand over.** The built bundle holds the ratings as Part A records. The import maps the insurer and the risk group ids after Publish, because the ids do not exist before it.
9. **Write.** After `Confirm`, the import posts the First Premium rating and reads it back. The Adjustment and Renewal ratings go in the rating files of Part A, until [R21](../../core-issues/r21-rating-post-deletes-other-ratings.md) is done.

### The switches

Nic wants each default to have a switch, if SchemeServe can do the other answer (2026-12-31). SchemeServe can do these three. `settings.ts` has the defaults.

| Switch | Default | The other answer in SchemeServe | Limit |
|---|---|---|---|
| The covers of a loading | Buildings and contents. An alarm discount changes contents only. | Each loading has its own covers. An item can also name its covers. | None found. |
| Two loadings | Multiply: each loading is a rate. | Add: each loading is an amount from `SetFee`, such as `[MP_BuildingsSICalc_Result]*25/100`. Each amount uses the premium before the loadings. | Each loading is on the property, also a loading for claims. |
| IPT | On the premium: IPT is a rate. | On the premium and the policy fee: IPT is an amount from `SetFee`, after the fee. | The person must give the IPT rate. IPT is then an amount. So a change of the premium or the fee by hand on a case does not change it. |

The two price calculations and the hand prices agree for each switch. An agent also ran the forms of the formulas in the formula library of the engine (2026-12-31). Nobody tested them on dev.
The formula library reads 0.1 as a binary number, which is not exact. So code writes a rate as whole numbers: 7.5% is `75/1000`.

Task 26 uses the current rates and then the uplift, and it offers no switch. Nobody proved that a rating can read the expiring premium.

### A case with no price

A property that only refers has no rate. `SetMinNet` raises a premium of zero, so its net premium was the policy minimum of 250.00.
The rating can prevent that. The minimum now has the condition `Result:TotalPremiumNet` from 0.01, and the reset puts the loading of the minimum at 0.

SchemeServe can still show the policy fee, and IPT on it, for such a case. So the review shows a state and not an amount (`price-state.ts`):

- **No price:** "Refers, no price." The review shows no amount.
- **A part of the price:** one property refers and another one has a premium. The review names the part that the price leaves out.
- **A price:** the review also says when a loading refers.

Each price names what the rating does not have (`notBuilt`), such as the minimum of 75 for each property. A price can then be too low.

### A cover with no price

A cover can have no rate in the specification. SchemeServe adds nothing for it, so a case with this cover gets a price that is too low, with no message. By default, Assist makes a rule that refers a case with this cover (Nic, 2026-12-31). The person can take the rule out in Assist, and an underwriter can take it out later in SchemeServe. Task 26b of the plan has the details.

A cell that refers has the same problem, and it gets a rule in the same way. Task 26c of the plan has the details.

The scheme setting `AllowZeroPremium` does not replace these rules. It is about the total of the case, and not about one cover:

- It is true or false, and only an `AdmSuperUsers` user can set it (`SchemeServe.SchemesApi/BLL/SchemeSettingsValidator.cs:68`, `:182`).
- When it is off, SchemeServe refers a case with a net premium of zero, with the authority level 10. It also makes no documents for the case. An adjustment is an exception.
- When it is on, SchemeServe does neither of these.
- One cover with a price makes the total more than zero. SchemeServe then does not refer the case, also when another cover has no price.

The behaviour comes from the code of the admin site, and nobody tested it on dev. Assist does not change this setting.

### The editor

The review of the rating is an editor. It has one table for each rating item, and the source cell of the specification is beside each value.

- **What the person can change:** each rate, band, limit, percentage, cover, and switch, and each row. The limit is what SchemeServe can do.
- **After each change:** the checks and both price calculations run again. The example prices show the effect in pounds.
- **A changed value:** it has a mark, the value of the specification beside it, and a way back. The checks do not ask for the number in the source text, because the person gave it.

The editor has two levels:

1. **The rating items.** This is the normal way.
2. **The built tables,** with the conditions and the actions of SchemeServe. This is for a change that the items cannot express. When the calculator does not know the form, Assist says that it has no price for the rating.

An edit of a built table belongs to one table of one item. When that item changes later, the editor keeps the edit and asks which one to use. It never drops the edit with no word.

The download and the post use the same rating record. A built scheme has no SchemeServe ids before Publish. So the file for the admin screens comes after Publish, from the import.

### Live post, not a draft

The First Premium rating goes through `POST /ratings`. For a new scheme this is right:

- An insurer and a risk group with no rating have nothing that the post can delete (`RA/BLL/RatingsService.cs:35`, `:55-58`).
- A draft cannot price a case. The engine reads live ratings only, and Core has no route that makes a draft live (Core fact 9).
- An Administrator has the permission (`SchemeServe.BaseApi/PermissionsJson/Administrators.json:1186`).
- Part A has the post, the read-back, and the rule that protects other ratings.

The post comes before the person uploads the other files. A later post would delete them while R21 is open.

### How Assist proves the price

There are three checks. Each one can find a fault that the others miss.

1. **Two calculations.** A small calculator runs the built rating as the engine does. A second function calculates the price directly from the rating items. Code compares the two for each cell and at each end of each band. This finds a fault of the builder.
2. **The key of an expert.** The rating part of E4 has made-up cases for T1, T2, T4, and T8. A person calculated the price of each one from the specification. This finds a fault of the reading.
3. **SchemeServe.** Nic makes the same cases on dev, and compares the prices. This finds a fault of the calculator. It is the final check.

The calculator needs only the part of the engine that the builder uses:

- Conditions on the policy and on a property, and ranges.
- `SetCover`, `SetRate`, `SetFee`, and `SetMinNet`.
- Loadings in order, group totals, IPT, and the fee.
- Rounding of a half away from zero.

It has no general formula reader. It knows only the few formulas that the builder writes. It refuses all other content, and does not give a price for it.

An example with made-up sums and an IPT rate of 12%: a house with standard construction and a buildings sum of 400,000. The premium is 400,000 x 0.085 / 100 = 340.00. IPT is 40.80 and the fee is 50.00, so the total is 430.80.
With the loadings built, T1 also has the 10% discount for no claims. The premium is then 306.00, IPT is 36.72, and the total is 392.72.

The proposal shows the calculated price as "calculated by Assist", not as a SchemeServe price.

### Evaluation

The evaluation is a part of E4, because it uses the same specification and the same built set. The name E7 is in use for the chat (`ss-assist-app/eval/e7/README.md`).
An expert approves the key and the pass marks before the first scored run. The score gives right, wrong, invented, and lost cells, each on its own. `docs/model-results.md` records each run.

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
| `src/domain/build/ratings/` | New, Part B. The rating items, their checks, the builder, and the price calculator. |
| `src/domain/build/` | Part B. The risk groups, charges, and loadings of the built set, and the ratings in `built-bundle.ts`. |
| `src/worker/prompts/build-ratings.ts` | New, Part B. The prompt that reads rating items. |
| `src/ui/build/` | Part B. The review of the ratings. |
| `eval/e4/` | Part B. The rating key and its score. |
| `docs/core-issues/r21-rating-post-deletes-other-ratings.md` | New. Core request R21. |

The plan can change these names. It must keep pure code in `src/domain/` and calls in `src/client/`.

## Module structure

- `src/client/` holds each SchemeServe call. Part A adds the rates read and the rate write. Part B adds no call. It uses `createRating` of Part A.
- `src/domain/` holds pure code with no call: the slots, the remap, the checks, the CSV builder, the rating builder, and the price calculator.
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
- Part B: each refused fault, each kind of rating item, the order of the tables, and a cell with no state. The model call uses a fake AI binding.
- Part B: the two calculations agree on each cell and at each end of each band. The calculator refuses an action that it does not know.
- Part B: the rating part of E4 runs the real model, one run at a time, after other test runs stop.

## Boundaries

- Always: take before and after values from the record, never from model text. Check each rating before the UI shows it as ready.
- Always: write with the person's own token, only after the person's sign-off.
- Ask first: a change to the bundle format version. A new Core request other than R21 and R22.
- Never: post a rating that the rule of "The post" does not allow. Write a rate with an Administrator token. Write to live from local dev. Call SchemeServe from the Worker.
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
9. Part B: each cell of section 6 of the test specification is built, refers, needs a decision, or is not built with a reason. None is lost.
10. Part B: Nic builds the test specification and imports it on dev. The price in SchemeServe of T1, T2, T4, and T8 is the same as in the key.
11. Part B: Nic uploads the Adjustment and Renewal files. T10 and T11 give the price of the key.
12. Part B: the worst of three runs passes the marks that the expert set before the runs.

## Risks

- The admin upload may not read UTF-8, or may read the CSV in a different way from the engine's reader. Nic tests one file with `£` and a quoted comma on labs first.
- The upload form may need fields that the list does not give. Nic's first upload shows this.
- The engine's choice among ratings by record type and dates is not known (Core fact 12). Two date versions of one slot may behave differently after the move.
- R21 may choose a delete rule that differs from the groups that Assist shows. The import step then changes with R21.
- The admin upload may delete a rating of another record type, as Core fact 4 does. Then an upload after the First Premium post deletes it. Nic checks the first upload on labs.
- The rate write uses `ServiceAuthorise` routes. A Core change of the permissions can stop the AdmSuperUser write.
- A large scheme may have many ratings. The export reads each one, so the export takes longer.
- Part B: the calculator can have the same wrong idea of the engine as the builder. Only a real case on dev finds this, so the first checkpoint has one.
- Part B: the decompiled package is older than the build that Core uses.
- Part B: a rating with a wrong rate can still pass each check of Core. The review shows the source text beside each cell.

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

Part B does not wait for queries R1 to R4 now, because code writes a small, fixed set of names. The queries can still show that real ratings use the same names.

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
2. Answered for Part B (2026-12-30): it posts a live rating, so it does not need a draft.
3. Which delete rule must R21 follow? Must a new date version replace only a rating with the same dates, or also one with overlapping dates? R21 records the question for the Core team.
4. Can a test case show how the engine selects a rating by record type and dates, in place of the source? Query R5 and a dry run on a case can help.
5. Answered (2026-12-30): the invented specification of E4 is the reference for Part B. Question 11 asks who approves its key.
6. Can the client move wait for Part A, or does it use the ss-query route in the meantime? That route only downloads. A person changes the ids and uploads each file by hand.

For Part B, only Nic or an underwriter can answer these. Nic answered 7 to 10 on 2026-12-31, as each one says. Questions 11 and 12 are open.

7. Which covers does each loading of 6.7 change, and what are "theft-exposed covers"? Recommendation: each loading changes buildings and contents, and the alarm discounts change contents only. Answered (Nic, 2026-12-31): the default is reasonable, "allow the user to do whatever schemeserve allowd them to do".
8. Do two loadings multiply or add? Recommendation: multiply, as SchemeServe does. Nic did not object to this default (2026-12-31). The person can switch to add.
9. Must IPT also apply to the policy fee? Recommendation: no. SchemeServe calculates IPT on the premium only, and the specification does not say which fees are taxable. The person gives the IPT rate. Answered (Nic, 2026-12-31): IPT on the premium only is the default, "allow the user to switch".
10. Is the 5% at renewal on the expiring premium, or on the new price? Recommendation: price the renewal with the current rates, and then add 5%. SchemeServe can do this with a loading. The same rule applies (2026-12-31): the default is the current rates and then 5%, with a switch if SchemeServe can do the other one. This is the decision of the manager from Nic's rule, not Nic's words.
11. Who approves the rating key and its pass marks? Recommendation: Ben or James, before the first scored run. Open.
12. Answered by Nic on 2026-12-31: the person edits the rating in place in Assist. See "The editor".
