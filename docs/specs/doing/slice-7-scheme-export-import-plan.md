---
cardLabel: S7
type: Guide
title: "Plan: Slice 7, scheme export and import"
description: Ordered tasks with acceptance criteria and checkpoints for slice 7. The bundle format and a question-set export first, then rules, endorsements, lookups, and batches, then the import proposal with the mapping review, then the import write and later batches, then templates, and the docs.
tags: [plan, slice-7]
timestamp: 2026-11-27T00:00:00Z
---

# Plan: Slice 7, scheme export and import

Status: approved by Nic, 2026-11-27.
Spec: [Slice 7, scheme export and import](slice-7-scheme-export-import.md). The plan of record is this file. `/build` reads it directly.
Design: no artboards for Phases 1 and 2. The panels use the existing parts of the workspace. After Checkpoint 2, a Claude Design brief for the export and import panels goes in `design/`, and its handoff shapes Phase 3.

All commands run in `ss-assist-app/`. Each task ends with `pnpm test` and `pnpm build` passing.

## Overview

Slice 7 builds in five phases. Phases 6 and 7 came later, from Nic's use of the build:

1. **Export of a question set.** The bundle format and a whole or risk-group export of the question set, in all three shapes. It only reads, so Nic can use it on live first.
2. **Export of rules, endorsements, and lookups, with batches.** The reference walk, the insurer filter, and the batch split. Nic exports the largest real scheme, and the measure sets the limits.
3. **Import as a proposal.** Load a bundle with no scheme open, check it, review the mappings, and edit the proposal. No write.
4. **Import write.** The create routes, the steps, the read-back, the import map, and a later batch.
5. **Templates, then the docs.**

**Start condition.** Build on `main`. Slice 4 and slice 5 tasks are open. Two places overlap:

- `src/ui/useLoop.ts` and `src/ui/LoopWorkspace.tsx`. Slice 7 adds the view kinds `export` and `import`. Slice 5 adds `ingest`. The second to merge resolves the conflict.
- `src/client/allowlist.ts`. Slice 5 adds quote routes. Slice 7 adds create routes. Each adds its own entries.

## Facts found while planning

From the code of this repo:

- **Every write passes `WRITE_ROUTES`** (`src/client/allowlist.ts:31-38`). Each create route of this slice needs its own entry, and `canWrite` already refuses live (`:66-74`).
- **The step runner knows nothing about the steps** (`src/ui/useConfirm.ts:5-11`). A step gives a `StepOutcome` with read-back rows. A thrown step gives "outcome unknown". The runner never runs a step again.
- **`Operation` is a closed list** (`src/domain/proposal.ts:77-84`). Slice 7 adds `scheme.create`, `insurer.create`, `lookup.create`, `endorsement.create`, `rule.create`, and `template.create`.
- **The loop views need a scheme for most kinds** (`src/ui/useLoop.ts:66-82`). Import starts with no scheme open, so its view must not need one.

From `../SchemeServe.Core` at `e4dafc793`:

- **`POST /schemes/`** needs `Name` (up to 64) and `PrimaryCategoryId` (from 1). It sets the account, makes the settings, posts a default question set, and links the insurers of its `Insurers` list. No setting is required (`SchemesApi/Models/Schemes/Scheme.cs:62-63`, `:107-109`, `BLL/SchemesService.cs:45-48`, `BLL/SchemeSettingsValidator.cs:40-47`).
- **`POST /rules`** takes one rule. No list route exists. The body carries `SchemeId` (from 1) and `InsurerId` (from 0 on master). Each condition needs `ConditionTypeId` and each action `ActionTypeId` (`RulesApi/Models/Rule.cs:23-24`, `Models/RuleCondition.cs:15-43`, `Models/RuleAction.cs:20-21`, `RulesController.cs:87-96`).
- **`POST /endorsements`** needs `Title` (up to 4000), `Body`, `Type` (`Conditions` or `Memorandum`), and `Identifier` (up to 25). `SchemeId` and `InsurerId` are plain columns (`EndorsementsApi/Models/EndorsementLibs.cs:26-57`).
- **Lookups are account-wide, not part of a scheme** (`DataLookupsApi/Models/DataLookup.cs:16-58`, `DAL/DataLookupData.cs:51`). So import reuses a target lookup of the same exact name, or creates one.
- **`POST /datalookups`** takes `DisplayName`, `Columns`, and `Rows` inline. **`POST /datalookups/fromfile`** takes a file upload id, and the file is JSON in the same shape, not CSV (`BLL/DataLookupService.cs:84-92`).
- **`GET /datalookups/{id}`** pages with `Skip` and `Size`, up to 250,000 rows a page. With no query and more rows than that, it gives 400 (`Models/DataLookupPageOptions.cs:9-15`, `BLL/DataLookupService.cs:145-149`).
- **A file goes to `POST upload` of FileUploadsApi** as the raw body with a `file-name` header. It answers 202 with a correlation id and a message id (`FileUploadsApi/Controllers/FileUploadsController.cs:37-66`).
- **`POST /documenttemplates`** needs `Name` (up to 200). It checks that the scheme and the insurer are permitted. **`:uploaddocument`** takes the upload ids. Its 202 comes after the file move is complete. A file whose extension does not match the template gives 400 (`DocumentTemplatesApi/BLL/DocumentTemplateService.cs:42-50`, `:188-235`). This answers contract question 30 in part.
- **No route that reads a template's file bytes was found** in `DocumentTemplatesApi`. Task 13 must find one before templates can export. Task 13 found the signed `fileUrl` of the record. See "Found while building Task 13".
- **A model validation error gives 400** with a `ValidationProblemDetails` body, by framework default. This is not checked on an environment (`BaseApi/Controllers/CrudController.cs:150-183`).
- **Insurer create** needs `Name` (letters, digits, and spaces, up to 50), `Prefix`, `PolicyRefPrefix` (up to 50 each), and `Fullname` (up to 256) (`InsurersApi/Models/Insurer.cs:36-50`).

Found while building Task 4, 2026-11-27:

- **Deleted parameters cannot be found until R9 ships.** The list route gives no marker for a deleted condition, action, or parameter. `GET /rules/{id}` gives `deletedById` and `deletedDate` on conditions and actions (`BaseApi/Controllers/CrudController.cs:48-49`, `RulesApi/Models/RuleCondition.cs:81-109`, `RuleAction.cs:57-85`). So the export reads each rule by id and leaves those out. No response gives the `Deleted` flag of a parameter (`RulesApi/Models/ParameterValue.cs:50-54`, `DAL/RulesDb.cs:280-288`). The panel and `summary.md` say that a rule can keep a deleted parameter.
- **One GET for each rule.** The export reads the rules list, then each rule by id. It read four at a time until the 429 fix of 2026-11-27, and now reads one at a time (see "Found in use"). A scheme of 1,003 rules needs 1,003 reads. Nic's export of the largest scheme measures the time.
- **The whole-value slot rule.** A slot with no `match` names the whole value at its path. The body must hold the source id there, with the same type. The body may have no value there only for an id that Core sets on create (question set, page, question, risk group, rule, condition, action, parameter), or for the id of the unit itself. An insurer, a scheme, and a type id must be in the body. Two text slots on one path whose ranges overlap are refused.
- **Commission names.** Core names the commission questions `Commission_<risk group id>` and `CommissionFromInsurer_<risk group id>` (`QuestionSetsApi/DAL/QuestionSetsData.cs:777`, `:813`). Such a name in the set or in a rule gets a risk-group slot only when it stands alone and its number is a risk-group id of the source set. Standing alone means no letter, digit, or `_` just before `Commission`, and no letter or digit just after the number. So `CommissionFromInsurer_5_Rate` holds the id 5. `TotalCommission_1`, `Broker_Commission_1`, and `Commission_12abc` hold no id. `Commission_99` holds no id when 99 is not a risk group of the source set.
- **A rule that import cannot map does not move.** An `In_File` or `Not_In_File` test value that is not digits only and holds no `DATALOOKUP_ID_` token, or a condition or action type with no name, puts the rule in `unmoved` with the reason.
- **The endorsement match.** A rule names an endorsement by `EndorsementValue` on Include Endorsement and Remove Endorsement, split on `,` and `/`. The identifier matches an endorsement under the rule's insurer or under insurer 0. A rule under any insurer matches the endorsement of any insurer. In a cut by insurer, it takes in only the endorsements of the chosen insurers and of insurer 0. It lists the others as not held, with the reason. This follows the experiment's notes on the rules engine (`ss-intent-assistant/docs/api-shape.md`), not Core.

Found while building Task 5, 2026-11-27:

- **No query option gives a stable row order for a lookup.** `GET /datalookups/{id}` with `Skip` and `Size` orders by the `OrderBy` column when the lookup has one, else by `RowNumber` (`DataLookupsApi/DAL/DataLookupDb.cs:143-150`). `RowNumber` is `ROW_NUMBER() OVER(ORDER BY (SELECT 0))`, which has no defined order (`:170`). `OrderBy` can be null and need not be unique (`:480-482`). The `SortBy` option never takes effect: Core takes it only when it is empty and also names a column (`:138-141`).
- **The first column is the primary key of a lookup table.** Core creates it `NOT NULL` and makes it the clustered primary key (`DAL/DataLookupData.cs:56-57`, `:69-70`, `DAL/DataLookupDb.cs:476-478`, `:510-515`). Core writes the items of a row in column order (`DataLookupDb.cs:253-268`, and `GetTableColumns` orders by `ORDINAL_POSITION`, `SchemeServe.Libs/SchemeServe.Core.Data/DataMapper/Db.cs:760-778`).
- **So the export checks the first values.** When `readDataLookup` reads more than one page, every row must have a first value as text, and no two rows the same one. With the row count, that proves that the read holds each row once. Else the read gives `unstable-order`, and the export puts the lookup in `unmoved` with the reason, and lists its reference as not held. A read of one page is one query, so it is not checked. A lookup table that Core made without the primary key, if one exists, can fail this check.
- **The question set does not split.** Deviation from "every kind splits": `POST /questionsets/scheme/{id}/` saves the whole set (`QuestionSetsController.cs:164`). A set in parts would make a later batch remove the pages of an earlier one. So the question set stays in `question-set-1.json`, and that batch can be over the size limit. The panel and `summary.md` say so.
- **The row limit is a working value.** 250,000 rows is the largest page of `GET /datalookups/{id}` in Core. It does not bound the size of a batch file or of the import write, and parts of one lookup can share a batch. Nic's measure at Checkpoint 2 may change it.
- **The limits.** The rule limit applies to rule batches only. The size limit applies to every batch file. The row limit of a lookup part is 250,000, the largest page of Core (`DataLookupPageOptions.cs:9`). The panel lets Nic change the rule and size limits, not the row limit. The manifest records all three in `limits`.
- **A later part of a lookup depends on the batches of its earlier parts.** Import needs every part of a lookup before it creates the lookup with `POST /datalookups` (Task 10). `joinLookupParts` in `batch.ts` joins them and refuses a missing part.
- **The parts of one lookup load together.** `POST /datalookups` creates the lookup from one body (`DataLookupsApi/DAL/DataLookupData.cs:48-58`). So every batch that holds a part of one lookup must load in the same import, and spec rule 5 of "Batching" says so. The units' `part` and `parts` with their `batch` name the group. `dependsOn` does not, because an earlier part never depends on a later part.
  - Task 6: the load check finds each split lookup and lists the batches of its group.
  - Task 10: the lookup step joins the parts with `joinLookupParts` and sends the whole lookup in one `POST /datalookups/` (Nic, 2026-11-30: Core has no route that adds rows).
  - Task 12: a later batch import refuses a set of files that holds some, but not all, batches of a group.
- **A need on a later batch is a fault.** `planBatches` throws `BatchOrderError` when a record needs an item that only a later batch holds, apart from the later parts of its own lookup. `buildSchemeBundle` gives it as a `dependency-order` problem and makes no file.
- **The smallest size limit is 1024 bytes** (`MIN_BATCH_BYTES`). An empty batch file is about 130 bytes, so it never exceeds the limit. The panel takes 0.001 MB at least, which rounds to 1049 bytes. The panel warns when the plan gives more than 200 batch files.
- **The batch files are made on demand.** `buildManifest` makes each batch file once for its size and hash, then drops the bytes. Its `files` make a batch file again when asked. `bundleDownloads` checks each batch against its hash before it gives it, and stops with `BundleChangedError` on a difference.
- **Counts in `summary.md`.** The counts by kind count each lookup once by source id. A split lookup has a line "Lookup <id> is in <n> parts."

Found in use, 2026-11-27:

- **SchemeServe returns 429 on a burst of rule reads.** Nic's export on labs of a scheme with 1,063 rules, with all four kinds chosen, failed with "SchemeServe returned status 429." The export read four rules at a time, and any failure other than 404 stopped it.
- **The export now waits and retries reads only.** Every read of one export goes through one queue, `pacedReads` in `src/client/retry.ts`. Writes do not use it, and a write is never sent again. The values are the design of the experiment, which read 1,555 rules on dev with no 429 (`ss-intent-assistant/public/client.js:88-100` and `:273-326`, `docs/build-loop.md:471-474`):
  - One read at a time, with a pause of 1 second after each answer.
  - Only an explicit 429 gets a retry. A network failure or a 5xx does not. Changed on 2026-11-28: see "Found in use, 2026-11-28".
  - At most 6 retries of one read. The wait for retry n (from 0) is the largest of the pause, min(60 s, 5 s * 2^n), and `Retry-After` (seconds or an HTTP date). So `Retry-After` can only make the wait longer.
  - Each 429 doubles the pause between later reads: min(10 s, max(1 s, pause * 2)).
  - The queue checks that the run is current before and after each send, and during each wait. A failure never repeats the whole read. After the last retry, the export fails with the existing text.
  - A `session-ended` or `signed-out` result returns before the check after the send, so the export still calls `onSessionEnded`.
  - The last 429 also doubles the pause and sets the full wait before the queue returns it.
  - There is one queue for each session API, as the experiment has one for each client. So a new export keeps the doubled pause and the wait, and waits for an open GET of a dropped export.
- **The cost is time.** At 1 second for each read, 1,063 rules take about 18 minutes. The progress text keeps the count of rules and shows each wait with its retry number.
- **`Retry-After` may not be visible.** A cross-origin response exposes the header only when `Access-Control-Expose-Headers` names it. Without it, the queue uses the waits above.

Found in use, 2026-11-28:

- **A lookup read can give 403.** Nic's export on labs of a scheme with 1,594 rules stopped at `GET /datalookups/874` with status 403. Core finds the lookup first, so a missing lookup gives 404. Core then gives 403 when the lookup belongs to another master account and is not shared to the user's master account (`DataLookupsApi/Controllers/DataLookupsController.cs:122-127`, `SchemeServe.Core.Auth/Authorisation/CrudOperationAuthHandler.cs:43-47`). The question set or a rule of the scheme names that lookup. Nobody has checked the account of lookup 874 yet.
- **The export now goes on after a 403 on a lookup.** The read gives `forbidden`. The bundle lists the lookup in `unmoved` with the reason, and lists its reference as not held, as for `unstable-order`. Any other failed lookup read still stops the export, and its text now names the lookup id.
- **A 401 during a long read is not a failure.** The token expired during the same export. The API client refreshed it and sent the GET again (`src/client/api.ts`).
- **A transient 502 on a preflight stopped the export.** The next export on labs stopped at the second page of lookup 3237 (`Skip=250000`). Its CORS preflight got 502 after 70 ms, so the browser blocked the GET and gave a network failure. The same preflight passed minutes later, from the console.
- **So the queue now retries a GET after a network failure, or after a 502, 503, or 504.** The retry reason is `unavailable`. It uses the same waits and the same limit of 6 retries as a 429. Only a 429 doubles the pause between reads. A 500 and a 404 get no retry. A write is still never sent again. The progress text says "Assist could not get an answer from SchemeServe." before the wait.
- **The first full export: scheme 15272 on labs, published version, all kinds.** 23 files: `manifest.json`, 21 batch files, and `summary.md`. Every batch file matched its size and SHA-256 in the manifest. The values are in the spec under "Measures". The files are in `inputs/exports/`, which git ignores.
- **Lookup 874 (403) was the only unmoved item.** Lookup 490 gave 404 and showed as a reference with no reason. It now goes in `unmoved` with the reason "SchemeServe did not find this lookup (404). It may have been deleted."
- **Over half the rules are historic.** 869 of 1,555 rules are under 14 insurers that are not on the scheme, which has one insurer. 40 rules are disabled. 51 rules name a question that is not in the published set. 873 rules have at least one of these signals. 783 of 1,127 endorsements are under two insurers that are not on the scheme. Nic asked for the export to find and trim historic items. Task 5a does it.
- **The size is live data, not historic data.** Six lookups (AmbientalFloodData1 and 2, AqueousAcceptSubs1 to 4) hold most of the 298.1 MB of lookup rows. Enabled rules under any insurer use them. Task 5b lets the person export such a lookup as a reference only.
- **The export panel does not match the E artboards.** Tasks 1 to 5 were built before the design handoff. Task 5c rebuilds the panel to E01 to E06.
- **A 500 on a lookup page can be transient.** The export of scheme 2313 on labs stopped at `GET /datalookups/2634?Skip=0&Size=250000` with 500. The same lookup read correctly in the export of scheme 15272 earlier that day, and in the next export of 2313. So the queue now retries a 500 as `unavailable` too. A 400, 403, or 404 gets no retry.
- **The historic trim on scheme 2313 (Saved version, 1,594 rules):** 555 rules under insurers that are not on the scheme, 9 disabled rules, and 7 rules that name a question not in the set. 2,226 units in 20 batches. The 33 lookups are the same as those of scheme 15272.
- **Endorsement codes repeat across insurers.** In the panel for scheme 2313, codes such as ACC001 showed two or more times, with no way to tell the items apart. Each endorsement label now shows its insurer ("every insurer" for insurer 0, "insurer N" for an insurer that is not on the scheme). A label that two items still share also shows the id. The endorsements are in order of code, then insurer. The rules of a historic group are in order of id.
- **A cut box lost clicks during a build.** On the 252 MB cut of scheme 2313, a build after one click took seconds, and every cut box was disabled until it was complete. A second click on a lookup box was lost, so a lookup took 5 or 6 clicks to clear. The cut boxes now stay open during a build, and each click shows at once. The plan builds 400 ms after the last change, so a run of clicks builds once. The batch limits and Download still wait for the build.
- **The Cut card moved on each click.** Nic saw the lookup boxes move up and down a little after each click. The "Read complete" line above the Cut card hid while the plan built, and came back after. The line now stays during the build.
- **Two lookups of scheme 2313 were in no list.** The read found 33 lookups, and the bundle accounted for 31: 23 held, 6 reference-only, 1 refused (403), and 1 not found (404). The other 2, with 144,109 rows in all, were named only by items that the cut left out. The export now puts each lookup that it read and that no held unit names in `unmoved`, with its name and the reason. A test checks that each lookup read is held, a reference, or in `unmoved`.

Found while building Task 13, 2026-11-29:

- **The read route for a template file is the signed link of the record.** `GET /documenttemplates/{id}` gives the record (`DocumentTemplatesApi/Controllers/DocumentTemplateController.cs:75-96`). Its `FileUrl` (`Models/DocumentTemplate.cs:152`) is a download link with an access token to the file in Azure storage. Core sets it only when the file exists (`DAL/DocumentTemplateData.cs:81-85`). No route of DocumentTemplatesApi or FileUploadsApi gives the bytes. The experiment read the file the same way (`ss-intent-assistant/public/client.js:586-616`).
- **The browser fetches the link bare.** It sends no token and no cookie, follows no redirect, and sends no referrer (`readTemplateFile` in `src/client/library.ts`). The link never goes in a record, the manifest, or a text, and the template read does not keep it. The link is short-lived, so the file read follows the record read at once.
- **Only the storage account of the environment is allowed.** The accounts come from the archive path of Core's settings (`SchemeServe.BaseApi/appsettings.Dev.base.json:19`, `appsettings.Beta.base.json:19`, `appsettings.Labs.base.json:19`, `appsettings.Production.base.json:19`):
  - dev: `https://schemeservedevuk.blob.core.windows.net`
  - beta: `https://schemeservebetauk.blob.core.windows.net`
  - labs and live: `https://schemeservelive.blob.core.windows.net`
  The settings show the archive path. The account of the signed link comes from the storage connection string, which the settings files leave empty. So Nic's labs export must still confirm the labs host.
- **The file read accepts only an exact origin and the archive container.** The origin of the link must equal the account of the session's environment, with https and no user, password, or port. The path must be under `/archive/`, the container that Core reads template files from (`DocumentTemplatesApi/DAL/DocumentTemplateData.cs:39`, `:81`, `SchemeServe.Libs/SchemeServe.Core.IO/Blobs/BlobService.cs:35`, `ArchiveContainer.cs:9`). Any other link gets the reason "not a storage link", so a wrong host fails closed.
- **connect-src allows only the account of each allowed API base**, once each (`src/worker/index.ts`). The own-login page, which allows every base, allows the union of the accounts. The first build allowed `https://*.blob.core.windows.net`. A review found that any storage account matches that wildcard, so a page could send data out through it. The fix pins the hosts.
- **CORS of the storage account is not checked.** If the storage account does not allow the Assist origin, each file read fails. The export then lists each template in `unmoved` with the reason, and goes on. Nic's manual check on labs shows which.
- **The template record.** The body holds the fields of `DocumentTemplateInput` (`Models/DocumentTemplate.cs:62-111`) and `file`: the extension, the byte count, and the bytes as base64. Import sends `file` through the upload, never in the create body (Task 14). `importTemplateId` stays out: it is an id of an unknown kind, and no Core code reads it (`:64`). `documentTemplateId`, `schemeId`, and an `insurerId` above 0 keep slots.
- **Templates go after the endorsements and before the question set**, in `templates-<n>.json` batches. The question-set and rules batches depend on the template batches of the templates that they name, by a `DOCUMENTTEMPLATE_ID_` slot or by `DocumentName`. The size limit counts the base64 text, so a file takes a third more than its bytes. A template larger than the limit alone gets its own batch.
- **Which templates the cut holds.** With the Templates kind, Assist reads each template of the scheme's list, and its file. The cut holds the templates of the chosen insurers and of insurer 0 (each template with no insurer chosen), plus each template that a held item names. A template is scheme configuration on its own: Core generates documents from it by case type and status, with no reference. So a template that no item names still goes. Deviation from the lookup design, which holds only the named lookups.
- **Every template read is held, a reference, or in `unmoved`.** The reasons: SchemeServe did not find it (404) or refused it (403), the record has no file link, the link is not a storage link, the file read failed, the person cleared it, or it is under an insurer outside the cut and no held item names it. A failure of the record read other than 403 and 404 stops the export, as for a lookup.
- **A new historic signal, `other-insurer-template`.** A template under an insurer that is not 0 and not on the scheme, that no held item names, is left out by default. A template that only left-out rules name is in this group when it is under such an insurer. A template under an insurer of the scheme goes, also when only left-out rules name it, because it can generate documents on its own. This matches the endorsement signal.
- **A template id that is not in the scheme's list** is a reference, not held, with the reason. Assist does not read it.

## Architecture decisions

- **One step per kind per batch, not one step per record.** A whole scheme can hold hundreds of rules. One step "Create 120 rules" keeps the proposal readable. The step's read-back rows list each record. The step is `done` only when every record is done. Otherwise it is `failed` or `outcome unknown`, and its rows say which records exist.
- **The bundle code is pure.** `src/domain/bundle/` takes parsed records and gives files as bytes. The UI reads and downloads. Tests run the round trip with no API.
- **Import has its own subject.** The import view holds the bundle and the target session, with no open scheme. After the first batch, the new scheme can open as a normal subject.
- **The import map is per bundle.** Browser storage holds it under the `bundleId` and the target environment. It holds ids and names only. A download gives the same map as a file, so that a later session on another machine can load it.
- **Names prove nothing alone.** A match by exact name is a candidate. The person sees it before Confirm. A case or whitespace variant, or two matches, needs a choice.

## Id switching, for every task

Nic's rule of 2026-11-27: every task of this slice keeps in mind that ids change between environments. `/build` puts this section in the brief of every implementation and review sub-agent.

Every id in a bundle is a source id. It means nothing on the target. Equal numbers on two environments prove nothing.

The ids that can change:

| Id | Where it appears | How import finds the target id |
|---|---|---|
| Scheme | Rules, endorsements, templates, the question set route | The scheme that the import creates. |
| Insurer | Scheme insurers, rules, endorsements, templates, risk groups | The mapping review. 0 means any insurer and stays 0. |
| Risk group | The question set, rules, QSD commission names | The question-set save creates them. Read back by name. |
| Lookup | Question `fileLookup`, rule `In_File` and `Not_In_File` test values, rule parameters | The mapping review, by exact name. |
| Endorsement | Rule action parameters | The created endorsement, by identifier within the insurer. |
| Template | `DOCUMENTTEMPLATE_ID_` references in the question set, rule parameters | The created template. Rules keep `DocumentName`. |
| Condition and action type | `conditionTypeId` and `actionTypeId` of each rule | The same id, by a recorded rule: the ids of `[dbo].[MethodWrappers]` are the same on every environment (Nic, 2026-11-29). Where Assist has the target's table, it checks the name. See below. |
| Primary category | `POST /schemes/` | The same id, by a recorded rule: the scheme type ids are the same on every environment and site (Nic, 2026-11-29). The person can give another id. |
| Question set, rule, condition, action, parameter | Core sets them on create | Never sent. The read-back gives the new ids. |

Ids also hide in text: a test value, a parameter value, or a QSD name can hold an id as a string. The reference walk must find these, and code must not change a number that only looks like an id.

Rules for every task:

1. Keep each source id in its own field, apart from the record body. Never send a source id in a write.
2. Map every id through the import map or the mapping review. An id with no mapping blocks the units that need it. It never falls back to the source value.
3. Test with a target whose every id differs from the source. The fixtures add a fixed offset to every target id, so that a leaked source id fails the test.
4. Check every write body before it goes: no source id may appear in it, unless the import map says that the target id is equal. The primary category and the condition and action types are equal by a recorded rule (`SAME_ID_KINDS` in `src/domain/bundle/mapping.ts`).

The type tables are a risk. Core has no route that lists condition and action types (contract question 22). Task 4 records the name of each type in the bundle. Task 7 needs the target's ids by name. (Superseded by Nic's rule of 2026-11-29 below: the type ids are the same on every environment, and the review checks the names only.) Nic runs a read-only query on each environment that compares `[dbo].[MethodWrappers]` by `Name` and `Type`. If the ids are equal everywhere, import still checks the names. If they differ, import needs the target table, from a query result in `inputs/` or a Core request.

Nic's rule of 2026-11-29: the type ids are the same on every environment. A labs bundle gave 23 type pairs against the dev table. 21 had the same id and name. 2 had the same id and a new name, a rename that reached one environment first. So the review keeps the source id. On dev, a new name needs the person to confirm the same id, and an id that is not in the table is not resolved. On labs and beta, Assist has no table, so the type is matched by the same id with a note that the name is not checked. The review never maps a type by name to another id.

## Dependency graph

```
Task 1 bundle format ──> Task 2 question-set export ──> Task 3 risk-group cut + shapes
                                                            │
                         Task 4 rules/endorsements/lookups export ──> Task 5 batches
                                                                          │
                         Task 5a historic items ──┬──> Task 5c export panel to artboards
                         Task 5b reference-only ──┘
                                                            │
Task 6 load + whole-bundle check ──> Task 7 mapping review ──> Task 8 import proposal
                                                            │
Task 9 create routes ──> Task 10 scheme, insurers, lookups, endorsements steps ──> Task 10a scheme settings
                              │
Task 13 template export ──────┴──> Task 14 template import ──> Task 11 question set + rules steps
                                                                  │
                                                                  └──> Task 12 later batch ──> Task 15 docs
```

Nic changed the order on 2026-11-30, after the first proposal on dev: templates move before the question set and the rules (spec, "Order after Task 8").

## Task list

### Phase 1: Export of a question set

#### Task 1: The bundle format

Status: done. Branch `feat/slice-7-bundle-format` at `ddfc813`, merged to `main` on 2026-11-27.

**Description:** Types and pure functions for the bundle: the manifest, units, batches, references, the unmoved list, SHA-256 hashes by `crypto.subtle`, and the whole-bundle check. The check refuses an unknown format version, a missing file, a changed hash, and a unit with no batch or two batches.

**Acceptance criteria:**
- [ ] The bundle types keep each source id in its own field, apart from the record body.
- [ ] `buildManifest` gives a manifest that lists every unit in exactly one batch.
- [ ] `checkBundle` returns each problem by kind, and returns no problem for a whole bundle.
- [ ] The manifest has no field for a user name, account, or token.

**Verification:**
- [ ] Tests pass: `pnpm test`
- [ ] Build succeeds: `pnpm build`

**Dependencies:** None

**Files likely touched:**
- `src/domain/bundle/types.ts`
- `src/domain/bundle/manifest.ts`
- `src/domain/bundle/check.ts`
- `src/domain/bundle/*.test.ts`

**Estimated scope:** Medium

#### Task 2: Export a whole question set as a zip

Status: done. Branch `feat/slice-7-question-set-export` at `1f0b4eb`, merged to `main` on 2026-11-27. Nic's manual check is still open. Labs is enough (Nic, 2026-11-29).

**Description:** The export panel, a new view kind `export` for the open scheme. The person picks saved or published. Assist reads the set and builds one batch with the manifest. It adds `fflate` and downloads one zip. This is the first thing Nic can use, on any environment.

**Acceptance criteria:**
- [ ] The batch keeps the question set's source ids, risk-group ids, lookup ids, and template ids in their own fields.
- [ ] With a scheme open on labs, Export gives a zip with `manifest.json` and one question-set batch.
- [ ] The batch holds the set less the fields that Core sets, with source ids kept apart.
- [ ] A read failure shows the issue and gives no file.

**Verification:**
- [ ] Tests pass: `pnpm test`
- [ ] Build succeeds: `pnpm build`
- [x] Manual check: Nic exports a scheme and opens the zip. Done on labs with scheme 2313 on 2026-11-29.

**Dependencies:** Task 1

**Files likely touched:**
- `package.json`, `pnpm-lock.yaml`
- `src/domain/bundle/question-set.ts`
- `src/ui/bundle/ExportPanel.tsx`
- `src/ui/useLoop.ts`, `src/ui/LoopWorkspace.tsx`

**Estimated scope:** Medium

#### Task 3: Cut by risk group, and the other shapes

Status: done. Branch `feat/slice-7-cut-and-shapes` at `a951625`, merged to `main` on 2026-11-27. Nic's manual check is still open. Labs is enough (Nic, 2026-11-29).

**Description:** The person picks risk groups. The cut holds those risk groups and all main pages. The panel offers the zip, separate JSON files, and `summary.md` with either. It recommends a shape from the total size. The summary says that a bundle may hold staff names from scheme configuration.

**Acceptance criteria:**
- [ ] A cut by risk group holds only those risk groups' pages, plus every main page.
- [ ] Each shape downloads, and each passes `checkBundle` when loaded back in a test.
- [ ] The recommended shape follows the size rule, and the person can change it.

**Verification:**
- [ ] Tests pass: `pnpm test`
- [ ] Build succeeds: `pnpm build`
- Deferred (Nic, 2026-12-02): Manual check: Nic exports one risk group in each shape on labs. See [Deferred checks](../../deferred-checks.md).

**Dependencies:** Task 2

**Files likely touched:**
- `src/domain/bundle/cut.ts`
- `src/domain/bundle/shape.ts`
- `src/domain/bundle/summary.ts`
- `src/ui/bundle/ExportPanel.tsx`

**Estimated scope:** Medium

### Checkpoint 1: Question-set export
- [ ] Tests pass and the build is clean.
- [x] Nic exports a whole set on labs. Done with scheme 2313 on 2026-11-29.
- Deferred (Nic, 2026-12-02): Nic exports a risk-group cut on labs in each shape. See [Deferred checks](../../deferred-checks.md).

### Phase 2: Export of rules, endorsements, and lookups, with batches

#### Task 4: Rules, endorsements, and lookups in the export

Status: done. Branch `feat/slice-7-rules-export` at `621ab50`, merged to `main` on 2026-11-27. Nic's manual check is still open. Labs is enough (Nic, 2026-11-29). The risk-group filter of the spec for rules, endorsements, and lookups is deferred: a cut by risk group cuts the question set only. A deleted parameter cannot be left out until R9 ships. See "Found while building Task 4".

**Description:** The cut can add rules, endorsements, and lookups, with an optional insurer filter. Code walks the references: a rule pulls in the lookups, endorsements, and template names that it uses, unless the person excludes them. Deleted children of a rule are left out (R9). An excluded or missing reference goes in `references` as not held. Each lookup's rows are read with `Skip` and `Size`.

**Acceptance criteria:**
- [ ] Each rule keeps the name of each condition and action type beside its id. The walk finds ids in test values and parameters, and lists each as a reference.
- [ ] A cut by insurer holds that insurer's rules and endorsements, plus every rule under any insurer.
- [ ] Every reference of a held unit is either held or listed as not held.
- [ ] No deleted condition, action, or parameter is in a batch.

**Verification:**
- [ ] Tests pass: `pnpm test`
- [ ] Build succeeds: `pnpm build`
- Deferred (Nic, 2026-12-02): Manual check: Nic exports the rules of one insurer on labs and reads the summary. See [Deferred checks](../../deferred-checks.md).

**Dependencies:** Task 3

**Files likely touched:**
- `src/domain/bundle/references.ts`
- `src/domain/bundle/rules.ts`
- `src/client/data-lookups.ts`
- `src/ui/bundle/ExportPanel.tsx`

**Estimated scope:** Medium

#### Task 5: Batches

Status: done. Branch `feat/slice-7-batches` at `97019df`, merged to `main` on 2026-11-27. Nic's manual check: done on labs with scheme 15272 (2026-11-28), which is enough (Nic, 2026-11-29). Open item: `checkBundle` accepts a `maxBytes` limit below `MIN_BATCH_BYTES` (1024), but the spec says that the limit is at least 1024. Import uses `limits` only for information.

**Description:** Split each kind into batches under a size limit, with working defaults that Nic can change in the panel. A large lookup splits into row batches. Each batch lists the batches that it depends on. The panel shows each batch, its size, and the total. The separate-files shape streams each batch, so that a very large cut does not build one zip in memory. Since 2026-12-31 the zip shape also takes one batch at a time.

**Note from Task 4.** Core pages lookup rows with `OFFSET` on an order by the `OrderBy` column, or else by `RowNumber` (`DataLookupsApi/DAL/DataLookupDb.cs:147-149`, `:166-174`). When the lookup has no `OrderBy` column, the order of a lookup over 250,000 rows may not be stable between pages. The row-count check cannot find a row that comes twice or a row that is missing. Task 5 must check this before it relies on row batches.

**Acceptance criteria:**
- [ ] For many generated cut sizes, every unit is in exactly one batch, and no batch is over the limit unless one unit alone is.
- [ ] Dependency order holds: a batch never depends on a later batch.
- [ ] A lookup over the row limit splits, and its row batches join back to the same rows in a test.

**Verification:**
- [ ] Tests pass: `pnpm test`
- [ ] Build succeeds: `pnpm build`
- [x] Manual check: Nic exports the largest real scheme and records the sizes. Done on labs with scheme 15272.

**Dependencies:** Task 4

**Files likely touched:**
- `src/domain/bundle/batch.ts`
- `src/domain/bundle/batch.test.ts`
- `src/ui/bundle/ExportPanel.tsx`

**Estimated scope:** Medium

### Checkpoint 2: Export complete
- [ ] Tests pass and the build is clean.
- [x] Nic's export of the largest scheme sets the batch and zip limits. The spec and this plan record them. Nic kept the working defaults on 2026-11-29, from the labs exports of 15272 and 2313. Labs is enough: no live export is needed.
- [x] Write the Claude Design brief for the export and import panels in `design/`. Nic accepted the handoff on 2026-11-27.
- [x] Tasks 5a, 5b, and 5c are done. Nic accepted the labs exports of scheme 2313 on 2026-11-28 and 2026-11-29 as their manual checks. One more read of 2313 after a reload confirms the three fixes of 2026-11-29 (insurer labels, cut boxes, unnamed lookups).
- [x] Review with Nic before the import work. A Q&A on 2026-11-29. The spec records the answers under "Nic's answers of 2026-11-29".

#### Task 5a: Historic items

Status: done. Branch `feat/slice-7-historic`, merged to `main` on 2026-11-28. Nic's manual check on labs: done with scheme 2313 (555, 9, and 7 historic rules), accepted on 2026-11-29. Core's source cannot confirm assumption 8, so the missing-question group is kept by default. The panel section is interim, and Task 5c rebuilds it.

**Description:** After Read, code finds historic items with the signals in the spec under "Historic items". The plan shows a count for each signal. Each group is left out by default, except the missing-question signal until assumption 8 is confirmed. The person can put a group back, or one item. Each item left out goes in `unmoved` with the signal as its reason.

**Acceptance criteria:**
- [ ] A rule under an insurer that is not 0 and not on the scheme is left out by default, with its reason.
- [ ] A disabled rule is left out by default, with its reason.
- [ ] A rule that names a question not in the exported set is counted and kept, until Nic confirms assumption 8.
- [ ] An endorsement of an insurer that is not on the scheme, and that no kept rule names, is left out by default.
- [ ] A lookup, endorsement, or template that only left-out rules name is not in the bundle.
- [ ] The person can put back a group or one item, and the plan, the manifest, and `summary.md` agree.
- [ ] Each item has one reason. A rule with two signals takes the reason of the first row in the spec's table.

**Verification:**
- [ ] Tests pass: `pnpm test`
- [ ] Build succeeds: `pnpm build`
- [x] Manual check: Nic exports scheme 15272 on labs. The plan shows about 873 historic rules, and the bundle holds about 686 rules. Done with scheme 2313 instead, accepted on 2026-11-29.

**Dependencies:** Task 5

**Files likely touched:**
- `src/domain/bundle/historic.ts`, `src/domain/bundle/historic.test.ts`
- `src/domain/bundle/scheme.ts`, `src/domain/bundle/summary.ts`
- `src/ui/bundle/useExport.ts`, `src/ui/bundle/ExportPanel.tsx`

**Estimated scope:** Medium

#### Task 5b: Reference-only lookups

Status: done. Branch `feat/slice-7-reference-lookups`, merged to `main` on 2026-11-28. Nic's manual check on labs: done with scheme 2313, whose bundle was 21.8 MB with the six largest lookups as references only, accepted on 2026-11-29. The existing lookup exclusion became the reference-only choice, so there is one mechanism. The size is the length of the JSON text of the rows, worked out once for each read.

**Description:** The plan lists the lookups of the cut by size, largest first. For each lookup, the person can choose "Reference only". The bundle then holds the lookup's name and columns with no rows, and its references are not held. Import must find a target lookup with the same name and the same columns, or block the units that need it. This extends the existing exclusion of a lookup, which keeps no columns.

**Acceptance criteria:**
- [ ] The lookup list shows the row count and the size of each lookup, largest first.
- [ ] A reference-only lookup has its name and columns in the manifest, and no rows in any batch.
- [ ] `checkBundle` accepts a reference-only lookup, and the batch plan has no part for it.
- [ ] `summary.md` lists each reference-only lookup with its row count at export.

**Verification:**
- [ ] Tests pass: `pnpm test`
- [ ] Build succeeds: `pnpm build`
- [x] Manual check: Nic exports scheme 15272 with the six largest lookups as references only. The bundle is under 30 MB. Done with scheme 2313 instead (21.8 MB), accepted on 2026-11-29.

**Dependencies:** Task 5

**Files likely touched:**
- `src/domain/bundle/types.ts`, `src/domain/bundle/scheme.ts`, `src/domain/bundle/check.ts`
- `src/ui/bundle/ExportPanel.tsx`

**Estimated scope:** Small

#### Task 5c: Export panel to the artboards

Status: done. Branch `feat/slice-7-export-panel`, merged to `main` on 2026-11-28. Nic's manual check on labs: done with scheme 2313, accepted on 2026-11-29. A static render with 1,135 endorsements and 33 lookups did not scroll sideways at 500 or 1,100 pixels, and the dark theme follows the tokens. `design/README.md` lists where the build differs from E02 to E06.

**Description:** Rebuild the export panel to artboards E01 to E06, with E18a for narrow width and E19a for the dark theme. Three cards in the order of the work: Read, Cut, Bundle. Check boxes in two or three columns. The batch plan is a table that scrolls sideways in its own box. The long read shows a progress bar and a status line. The Cut card holds the historic groups of Task 5a and the lookup list of Task 5b. The reads, the cut, the batches, and the bundle do not change.

**Acceptance criteria:**
- [ ] Each state of E01 to E06 shows in the build, apart from the differences that `design/README.md` lists.
- [ ] With 1,127 endorsements and 33 lookups, the panel does not scroll sideways at 1100 pixels or wider.
- [ ] Below 1000 pixels the layout follows E18a. The dark theme follows E19a with the existing colour tokens.
- [ ] The existing export tests pass with no change to their reads or files.

**Verification:**
- [ ] Tests pass: `pnpm test`
- [ ] Build succeeds: `pnpm build`
- [x] Manual check: Nic exports scheme 15272 on labs and compares the panel with E03 and E04. Done with scheme 2313 instead, accepted on 2026-11-29.

**Dependencies:** Tasks 5a and 5b

**Files likely touched:**
- `src/ui/bundle/ExportPanel.tsx`, `src/ui/bundle/ExportPanel.test.tsx`
- `src/ui/parts.css`, `src/ui/layout.css`

**Estimated scope:** Medium

### Phase 3: Import as a proposal

#### Task 6: Load a bundle and check it

Status: done. Branch `feat/slice-7-import-load`, merged to `main` on 2026-11-29. Nic's manual check: done on 2026-11-29. He loaded the labs export of scheme 2313 on dev, then a copy with one file removed, and saw no import entry on live. `src/domain/bundle/read.ts` reads one zip, or the JSON files with an optional `summary.md`, and finds each split lookup. A missing batch that holds a part of a split lookup shows as "A split lookup is not complete". "Map to" the target is off until Task 7. The import map and a later batch with the manifest alone wait for Task 12. `design/README.md` lists where the build differs from E07 to E09.

**Description:** A new view kind `import`, open with no scheme. It is offered only on dev, labs, and beta. The person drops a zip or a set of JSON files. Assist runs `checkBundle` and shows the source, the cut, the counts, the batches, and each problem. A problem blocks the next step.

**Acceptance criteria:**
- [ ] On live, the import entry does not show.
- [ ] A whole bundle shows its summary. A missing file, a changed hash, or an unknown version shows the problem and stops.
- [ ] No bundle data goes to the Worker or to browser storage.

**Verification:**
- [ ] Tests pass: `pnpm test`
- [ ] Build succeeds: `pnpm build`
- [x] Manual check: Nic loads a labs export on dev, then a copy with one file removed.

**Dependencies:** Task 1

**Files likely touched:**
- `src/domain/bundle/read.ts`
- `src/ui/bundle/ImportPanel.tsx`
- `src/ui/useLoop.ts`, `src/ui/LoopWorkspace.tsx`

**Estimated scope:** Medium

#### Task 7: The mapping review

Status: done. Branch `feat/slice-7-mapping-review`, merged to `main` on 2026-11-29. Nic's manual check: done on 2026-11-30. `src/domain/bundle/mapping.ts` maps each id kind of the bundle. `src/ui/bundle/MappingReview.tsx` shows it after "Map to" the target. The choices stay in React state. The proposal of Task 8 takes the reviewed mappings: each one has its state, its target id, or what to create. `design/README.md` lists where the build differs from E10 and E11. Facts from Core at `e4dafc793` that differ from the plan:

- The insurer name check is `[AlphaNumericOrWhiteSpace]` (`InsurersApi/Models/Insurer.cs:38`). It allows each UTF-16 unit for which .NET `char.IsLetterOrDigit` is true, and the space character only (`SchemeServe.Libs/SchemeServe.Core.Data/Extensions/DataAttributeExtensions.cs:70-82`). So a letter outside ASCII, such as "ü", passes, and a tab fails.
- No route lists the primary categories. `PrimaryCategoryId` is a plain number, from 1 (`SchemesApi/Models/Schemes/Scheme.cs:107-109`), and no controller of Core names a category. Nic said on 2026-11-29 that it is the scheme type, with the same ids on every environment and site. So the review keeps the source id, and the person can give another id.
- The review does not read the templates of the target. A template is per scheme, and the import creates the scheme, so no target template can match. A held template shows as "create". A template that the bundle does not hold is not resolved until Tasks 13 and 14.
- The insurers come from `GET /insurers/` with no `Schemes` option, which gives every insurer of the master account (`InsurersApi/DAL/InsurersDb.cs:56-57`). The lookups come from `GET /datalookups/` (`DataLookupsController.cs:57-58`).
- A reference-only lookup needs the same columns. The review reads each target lookup that has its exact name, with `GET /datalookups/{id}?Skip=0&Size=1` (`DataLookupPageOptions.cs:14` allows a size from 1). It compares the name and the data type of each column, by position. The list item gives column names only (`DataLookupsApi/Models/DataLookupListItem.cs:20`). Nic decided on 2026-11-29 that a held lookup gets the same check, from the columns of its record. A held lookup with other columns needs a choice: pick another lookup, with the same check, or create it from the bundle.
- Condition and action types keep the source id (Nic, 2026-11-29). Only dev has a table, from Nic's query of 2026-11-25 (`src/domain/bundle/type-table.ts`), so only dev checks the names. On labs and beta, each type is matched by the same id with a note.
- The review fixes of 2026-11-29: every use of a mapping shows, a lookup that the person picks gets the column check, a create of an insurer warns when the target has an insurer with that name, and an endorsement or a template named by name lists the rules that use it.

**Description:** Assist reads the target's insurers, lookups, and templates, and maps each reference by name. Each mapping is one of: matched, needs a choice, create, or not resolved. For an insurer, the person can create it from the source record, pick an existing insurer, or map it to another insurer on purpose. A name that fails Core's insurer name check needs an edit before create.

**Acceptance criteria:**
- [ ] The mapping review covers every id kind in [Id switching](#id-switching-for-every-task), including the condition and action types and the primary category.
- [ ] An exact single match is matched. A case or whitespace variant, or two matches, needs a choice.
- [ ] An unresolved nonzero insurer never becomes 0.
- [ ] A create of an insurer shows the fields that Core needs, filled from the source record, and refuses a name with other characters.

**Verification:**
- [ ] Tests pass: `pnpm test`
- [ ] Build succeeds: `pnpm build`
- [x] Manual check: Nic maps a labs export on dev, with one insurer created and one re-targeted. Done on 2026-11-30 with scheme 2313: ARAG plc re-targeted to ARAG on dev, the two Accelerant insurers set to create.

**Dependencies:** Task 6

**Files likely touched:**
- `src/domain/bundle/mapping.ts`
- `src/domain/bundle/mapping.test.ts`
- `src/ui/bundle/MappingReview.tsx`
- `src/client/insurers.ts`

**Estimated scope:** Medium

#### Task 8: The import proposal

Status: done. Branch `feat/slice-7-import-proposal`, merged to `main` on 2026-11-30. Nic's manual check on dev: done on 2026-12-01 with the full import of labs scheme 2313, signed off by Nic. `src/domain/bundle/import-plan.ts` builds the plan and the proposal. `src/ui/bundle/ImportProposal.tsx` shows it under the mapping review. Confirm stays off, also when the proposal is ready, because no step writes until Tasks 10 and 11. `design/README.md` lists where the build differs from E12 and E13. Decisions made while building:

- A reference broken on the source too has the mapping state `broken`. The export reasons mark it: `REFERENCE_REASON.otherInsurer`, `noEndorsement`, and `noTemplate`, and `LOOKUP_UNMOVED_TEXT.forbidden` and `notFound` on the reference or in `unmoved`. A template name that the export did not check (`templatesUnread`) stays not resolved.
- A broken lookup is an id, not a name, so it cannot move as it is. Each unit that needs it is left out, with the reason, and does not block. The person can pick a target lookup in the review to keep the unit. A source lookup id is never sent.
- Templates have no step until Task 14. Each template unit is left out. Each unit that needs a template, by id or by document name, is blocked until the person leaves it out. A document name broken on the source does not block.
- The insurer step lists only the insurers to create. An insurer of the new scheme that is not resolved blocks the scheme step. Removing an insurer leaves out each unit whose `insurerId` is that insurer. An added insurer must be one that Assist read from the target.
- Pages and rules need the question-set settings unit, so leaving out the question-set step leaves out the rules too. A step that holds a part of a split lookup leaves out the whole lookup when it is left out.
- The checks: the scheme name (`SchemesApi/Models/Schemes/Scheme.cs:62-63`, `[Required][MaxLength(64)]`), every id that a kept unit needs has a mapping, and four notes: empty lookups, references broken on the source, units left out, and rules that test a question on a left-out page.

Fixes after the review of 2026-11-30:

- A risk group is a need of each unit that names it. A held risk group comes from the question-set save. A risk group that the bundle does not hold blocks the unit, for example in a rules-only cut.
- An insurer that a risk group names as its default insurer, or in an insurer value, cannot be removed silently. Removing it blocks the question-set settings, and the reason names the risk group. The person puts the insurer back or leaves out the question-set step (manager's decision, Nic can overrule). No reason shows a raw key.
- A kept rule that tests a question on a left-out page does not block. A warning names the rule, the question, and the page (manager's decision, Nic can overrule). This matches the export, which keeps a rule with the missing-question signal by default.
- Each fixed reason of the export has a machine code, `code` on each reference and each unmoved item (`REASON_CODES` in `types.ts`, `REASON_TEXT` in `scheme.ts`). The code is optional, so the format stays version 1: the format has no minor version, `checkBundle` ignores fields that it does not know, and a bundle from before the codes still loads. `checkBundle` refuses a code that is not in the list. Import reads the code, and matches the text only for a bundle with no codes.
- Core accepts a scheme with no insurers: `SchemeInput.Insurers` has no validation attribute (`SchemesApi/Models/Schemes/Scheme.cs:104`). So the proposal does not block the removal of the last insurer.

**Description:** Code builds the proposal from the bundle and the mappings: the scheme name, the primary category, the insurers, and one step per kind per batch in this order: insurers, scheme, lookups, endorsements, question set save, optional Publish, rules. The person can rename the scheme, add or remove insurers, and leave out parts. Checks run. Confirm stays blocked while a check fails or a mapping is not resolved. No step runs yet.

**Acceptance criteria:**
- [ ] Each step lists the source ids that it needs, and the proposal blocks a step whose ids have no mapping.
- [ ] `validateProposal` accepts the proposal, and each step names its count and its dependencies.
- [ ] Leaving out a part also leaves out each step that depends on it, and the proposal says so.
- [ ] Confirm is off while any mapping is not resolved, unless the person leaves out each unit that needs it (Nic, 2026-11-30). The proposal lists each unit left out, with the reason.
- [ ] A reference that is broken on the source too (Nic, 2026-11-30) does not block. The mapping review shows it as "Broken on the source too", and the proposal lists each one.

**Verification:**
- [ ] Tests pass: `pnpm test`
- [ ] Build succeeds: `pnpm build`
- Deferred (Nic, 2026-12-02): Manual check: Nic edits the proposal on dev and sees Confirm blocked, then ready. See [Deferred checks](../../deferred-checks.md).

**Dependencies:** Task 7

**Files likely touched:**
- `src/domain/bundle/import-plan.ts`
- `src/domain/checks/bundle/`
- `src/domain/proposal.ts`
- `src/ui/bundle/ImportPanel.tsx`

**Estimated scope:** Medium

### Checkpoint 3: Import proposal
- [ ] Tests pass and the build is clean.
- [x] Nic loads a labs export on dev, resolves every mapping, and sees a ready proposal. Nothing is written. Done on 2026-12-01 with scheme 2313.

### Phase 4: Import write

#### Task 9: The create routes

Status: done. Branch `feat/slice-7-create-routes`, merged to `main` on 2026-11-29. The five functions are `createScheme`, `createInsurer`, `createDataLookup`, `createEndorsement`, and `createRule`. Each gives the new id and the record that Core read again. `saveIssuesOf` moved to `src/client/write-issues.ts`, and `question-sets.ts` gives it again. Facts from Core at `e4dafc793` that differ from the plan:

- Each route is the root route of its service, so the client sends it with the slash: `/datalookups/`, `/endorsements/`, and `/rules/` too (`BaseApi/Middleware/CourtesyRedirect.cs:29-32`). Each one is `CrudController.Post` (`BaseApi/Controllers/CrudController.cs:150-183`), which answers 200 with the record, not 201.
- `POST /insurers/` is `CrudController.Post`. `InsurersController.cs:99`, which the spec cites, is `{id}:uploadlogo`.
- After the create of a lookup, Core reads the lookup again with no paging options (`DataLookupsApi/BLL/DataLookupService.cs:109-111`). Above 250,000 rows, that read gives 400 after the lookup exists (`:145-149`). Task 10 must read back by name after such a 400, and must not create the lookup again.
- The create of a scheme is not one transaction: Core creates the scheme, then its settings, the default question set, and the insurers (`SchemesApi/BLL/SchemesService.cs:41-51`). A failure after the first step can leave the scheme on the target. Task 10 must read the schemes by name after any failure, and must not create the scheme again.
- `SchemeCreateBody` allows the other settings fields of `SchemeBase`. Task 10 builds the body and leaves out every source id, such as `schemeId` and `accountId`.

**Description:** Client functions and `WRITE_ROUTES` entries for `POST /schemes/`, `POST /insurers/`, `POST /datalookups`, `POST /endorsements`, and `POST /rules`. Each returns `ApiResult` and reads a 400 `ValidationProblemDetails` body into field issues.

**Acceptance criteria:**
- [ ] Each route is allowed on dev, labs, and beta, and refused on live and on an unknown base.
- [ ] A 400 with field errors gives the field names and messages.
- [ ] `allowlist.test.ts` covers each new entry.

**Verification:**
- [ ] Tests pass: `pnpm test`
- [ ] Build succeeds: `pnpm build`

**Dependencies:** None

**Files likely touched:**
- `src/client/allowlist.ts`, `src/client/allowlist.test.ts`
- `src/client/schemes.ts`, `src/client/insurers.ts`
- `src/client/data-lookups.ts`, `src/client/library.ts`, `src/client/rules.ts`

**Estimated scope:** Medium

#### Task 10: Steps for insurers, the scheme, lookups, and endorsements

Status: done, merged to `main` on 2026-11-30. Branch `feat/slice-7-import-steps-1`. Every acceptance criterion has a test. Nic changed two criteria on 2026-11-30 (the parts of a held lookup, and where the empty-lookup mark goes), as the criteria below say. Nic's manual check on dev: done on 2026-12-01 with the full import of labs scheme 2313, signed off by Nic. The person's Confirm runs the steps for insurers, the scheme, lookups, and endorsements (`src/ui/bundle/import-steps.ts`, `useImportRun.ts`). The question set, Publish, and the rules write nothing and say that they come in a later task. `src/domain/bundle/import-map.ts` holds the import map: the mapping key, id kind, source id, name, target id, and `created` or `matched` of each item, under `assist.import-map.<env>.<bundleId>` in browser storage, and as a download. `src/domain/bundle/write-check.ts` checks each write body (rule 4), and names the source item of each refused value. Facts from Core at `e4dafc793`:

- **No route adds rows to a lookup.** `PUT /datalookups/{id}` reads the lookup, copies the input over it, and builds the whole table again from the input rows (`DataLookupsApi/Controllers/DataLookupsController.cs:288-319`, `BLL/DataLookupService.cs:163-182`, `DAL/DataLookupData.cs:62-74`, `DAL/DataLookupDb.cs:396-441`). So it replaces the rows. This answers contract question 24 in part. So the lookup step joins the parts of a held lookup in the browser and sends them in one `POST /datalookups/` (Nic, 2026-11-30). Above 250,000 rows, Core's read after the create gives 400 (`DataLookupService.cs:109-111`, `:145-149`), so Assist finds the lookup by name, against the ids that it read before the create.
- **The row count is one paged read.** With any page options, Core counts every row of the table (`SELECT COUNT(*)`) and gives it as `rowCount` (`DataLookupsApi/DAL/DataLookupDb.cs:164-176`). So `GET /datalookups/{id}?Skip=0&Size=1` gives the row count of a lookup of any size, with no 400. No other count route was found.
- **The bundle holds no scheme settings.** `BundleScheme` has the primary category and the insurers only. So the scheme body is the name, `primaryCategoryId`, the target insurers, and `colourRef: ""`. `SchemeBase.ColourRef` has no default (`SchemesApi/Models/Schemes/Scheme.cs:31`), and the experiment's probe on dev found that a create without it fails on a NULL `ColourRef` (`ss-intent-assistant/docs/api-shape.md:415`). The write check refuses `schemeId`, `accountId`, and `masterAccountId`. Task 10a adds the settings.
- **Read-back routes.** `GET /schemes/{id}` (`SchemesController.cs:52`), `GET /insurers/{id}` (`InsurersController.cs:61`), `GET /endorsements/{id}` (`BaseApi/Controllers/CrudController.cs:48-49`), and `GET /datalookups/{id}?Skip=0&Size=1` for the name, the columns, and the row count (`DataLookupsController.cs:105-131`). The insurer and endorsement creates compare the record that Core reads again after the create (`InsurersApi/BLL/InsurersService.cs:41-45`, `EndorsementsApi/BLL/EndorsementLibsService.cs:21-25`).
- **Reads by name.** The lookup search is `DisplayName LIKE %text%` (`DataLookupsApi/DAL/DataLookupDb.cs:63`, `:95`). A name with `[` reads every lookup of the account, because `[` starts a set in LIKE. The scheme search is the same LIKE, so Assist refuses a scheme name that starts with `[` or is digits only. The insurer search puts the text into the SQL (`InsurersApi/DAL/InsurersDb.cs:59-63`), so Assist reads the whole insurer list of the account and compares the names in the browser. That insurer search is a Core defect to report.

Decisions made while building, and after the review of 2026-11-30:

- The scheme step refuses to create a scheme when the target has a scheme of the same name, apart from case, and the map has none. After a failed create, the step reads the schemes by name, keeps the one that it finds in the map, and stops. It never sends the create again.
- Before each create of an insurer or a lookup, the step reads the target by name. A same-name item that is in neither the map nor the lists that the mapping review read stops the step with "outcome unknown": an earlier run may have left it. A same-name lookup with other columns that the review showed does not stop a create that the person chose. After a failed create that may have been sent, the step reads by name again and keeps a new item in the map.
- The endorsement step reads the endorsements of the new scheme once, and stops on an endorsement with the same identifier and insurer that the map does not have.
- An item that the map has, and that a read does not find on the target, stops its step and shows under "Missing on the target". The person can create that one item again behind its own Confirm (Nic, 2026-11-30). That run removes the entry, goes through every check of a create, and puts the new id in the map. It skips every other item with no read.
- A read-back that differs from the bundle fails the step, so that no dependent step runs. Null, absent, and `""` compare as equal. A second run reads the item again and fails again, until the target matches. Nic's dev check should look for this.
- Every create of the run waits 1 second from the last create of the run (`WRITE_PAUSE_MS`, Nic, 2026-11-30). A write is never sent again.
- The result marks each lookup created empty and names each unit that uses it. `summary.md` is an export file, so the import result carries the mark instead: in the panel and in the result download (`import-result-<bundleId>-<env>.md`). The import map download holds the ids.

Fixes after the re-review of 2026-11-30:

- The result download names a differing read-back field only, with no value, so no record text (an endorsement body, a trade declaration) goes in the file. The panel shows the values in the browser only.
- A create again is refused while the map holds created items that depend on the missing item: a new scheme would leave the endorsements on the old scheme, and a new insurer would leave the scheme's insurer list on the old insurer. The reason asks the person to download the import map, then start a new one. "Start a new import map" in the panel makes the stored map empty, behind its own Confirm.
- **Request size.** DataLookupsApi sets no request size limit, so the server default (about 30 MB) applies. Only FileUploadsApi raises it (`FileUploadsApi/Startup.cs:33-41`). A joined lookup above that size likely gets 413. Assist then fails the step as "not created" and names the size of the request. Nic's dev check must include a lookup above 30 MB, to see the real answer.
- A 400 that Core gives before the insert (model validation, or `DataLookupService.cs:99-107`) fails as "not created", with no read after it. Any other 400 can come after the insert: the duplicate-key 400 of the table build comes after the `DataLookups` row exists (`DAL/DataLookupData.cs:48-58`, `DAL/DataLookupDb.cs:409-428`). So Assist reads by name after it.
- A run holds a lock of the bundle and the environment across the tabs of the browser: `navigator.locks` where the browser has it, else a marker in browser storage that a run keeps fresh (stale after 10 minutes). The run reads the map inside the lock.
- The wait of 1 second from the last create is kept across the runs of a session, so a create again right after a run still waits.

Notes for Nic (no code change):

- The write check refuses a target id under a key that names its kind (`insurerId`, `schemeId`) when that id equals another source id of the same kind. This fails safe. It is plausible on environments cloned from each other, where ids overlap. The step then stops with the reason, and nothing is sent.
- After the mapping review reads the target again, an item that an earlier run left with "outcome unknown" can be in the review's lists. The read by name before a create then does not stop on it. If the person chooses "create beside" again, a duplicate follows. Check the target after an "outcome unknown" before mapping again.

**Description:** The step functions for the first four kinds. Each create reads back its record and compares it with the bundle. Each new id joins the import map. The import map saves to browser storage and downloads as a file. After this task, Confirm creates a new scheme with its insurers and endorsements on dev.

**Acceptance criteria:**
- [ ] A test with offset target ids finds no source id in any write body.
- [ ] After Confirm, the scheme exists with the chosen insurers, and each read-back row matches.
- [ ] A lookup with an exact name match on the target is reused, not created again.
- [ ] A held lookup in parts is joined and sent once (Nic, 2026-11-30: Core has no add-rows route), and its row count reads back. The panel shows the progress: the rows sent in one request, then the read-back.
- [ ] A reference-only lookup with no match on the target, and no target lookup picked, is created with its columns and no rows. The proposal and the import result mark it and name each rule and question that uses it (Nic, 2026-11-29). The result download carries the mark, because `summary.md` is an export file (2026-11-30).
- [ ] A failure in one record marks the step and lists which records exist. Dependent steps do not run.
- [ ] After a failure part way, a second run continues from the import map and creates nothing again (Nic, 2026-11-30).

**Verification:**
- [ ] Tests pass: `pnpm test`
- [ ] Build succeeds: `pnpm build`
- [x] Manual check: Nic imports a cut with endorsements on dev and reads the result. Done on 2026-12-01 with the full import of labs scheme 2313.

**Dependencies:** Task 8, Task 9

**Files likely touched:**
- `src/ui/bundle/import-steps.ts`
- `src/domain/bundle/import-map.ts`
- `src/ui/bundle/ImportPanel.tsx`
- `src/ui/bundle/import-steps.test.ts`

**Estimated scope:** Medium

#### Task 10a: Scheme settings in the bundle

Added by Nic on 2026-11-30, after Task 10. Task 10 creates the scheme with its name, primary category, insurers, and `colourRef: ""` only, because the bundle holds no other scheme field.

Status: done. The export half is merged to `main` on 2026-11-30. Branch `feat/slice-7-scheme-settings-export`, commits `7d84b46` (RED), `17292e9`, `e455b68` (RED), `f4257fc`. Import half done on branch `feat/slice-7-scheme-settings-import`, commits `502f124` (RED), `be0af6b`, then the review fixes `8089bd7` (RED) and `717499a`, merged to `main` on 2026-11-30. Nic's manual check on dev: done on 2026-12-01 with the full import of labs scheme 2313, signed off by Nic.

**Description:** `BundleScheme` gets the base fields and the settings of the scheme from `GET /schemes/{id}`, filtered to what `POST /schemes/` takes. `schemeRecord` in `src/domain/bundle/scheme-record.ts` builds it. `isSchemeField` and `isSchemeSetting` are the one test of what a bundle may hold; `checkBundle` and `buildManifest` use them. Each source id stays in its own field. The bundle holds scheme configuration only. Each field or setting that names a person or an account, or whose meaning is not known, is left out; the manifest lists it with a code, and `summary.md` gives the fixed text of that code. The import half: the scheme create sends the fields and settings, less every source id, and reads them back.

Facts from Core at `e4dafc793`:
- The read gives `Scheme` (`SchemesApi/Models/Schemes/Scheme.cs:136-174`). Most base fields have `DefaultValueHandling.Ignore`, so the read leaves out a false flag, a 0 number, and a null text.
- `SchemeInput` takes the `SchemeBase` fields, `Insurers`, `SchemeSettings`, and `PrimaryCategoryId` (`:96-110`).
- Settings are `{key, value}` (`Models/Schemes/SchemeSetting.cs:10-15`). Core stores them as sent and does not validate them (`BLL/SchemeSettingsValidator.cs:40-47`).
- The read gives only the settings that the reader's access group can see (`BLL/SchemeSettingsService.cs:27-37`). Core marks every setting except `AddressLookup` for AdmSuperUsers (`SchemeSettingsValidator.cs:162-275`). The create gives each setting AdmSuperUsers (`SchemeSetting.cs:14`). So an export by an Administrator holds at most `AddressLookup`. The Read card warns about this, and so does `summary.md`.
- `OnCoverUserMode` `Select_people` and `Only_me` check a user list and the creator of the scheme (`QuoteApi/BLL/CaseRecordCreationService.cs:2545-2559`). `CustomSchemeVisibility` uses the users allocated to the scheme (`:2160-2185`). None of these lists move, and `summary.md` says so.
- For the import half: a field that the create body leaves out gets its create default: false, 0, or null, but `LCID` gets 2057 (`Scheme.cs:56-57`). On read, Newtonsoft's `DefaultValueHandling.Ignore` compares with the default of the type, not with the initializer. So the read leaves out `lcid` only when it is 0, and an absent `lcid` on read means 0 (review R1). The nullable decimals `InitialMonthlyPercentage` and `MonthlyMaxPremium` (`Scheme.cs:51-52`, `:59-60`) have the default null, so the read leaves out null only and holds a 0 (review O4). Import must send `colourRef`, as `""` when absent (experiment `docs/api-shape.md`, `POST /schemes`). Import adds `secondary-category` to `SAME_ID_KINDS` and sends it only when present (Nic, 2026-11-30).
- The create keeps `isSharedScheme` and `schemeSetLiveDate`. Core maps `SchemeInput` to `DboScheme` by name (`BaseApi/Services/TranslationService.cs:18`, `SchemesApi/Startup.cs:84`), and `DboScheme` has every field of `SchemeBase` (`Scheme.cs:113`). The insert writes the whole row (`SchemeServe.Core.Data/DataMapper/Db.cs:511-547`). `IsSharedScheme` and `IsPremiumFinance` have no `DefaultValueHandling.Ignore` (`Scheme.cs:53-54`), so the read always holds them.
- The read-back of the settings: the create gives each setting the access group AdmSuperUsers (`SchemeSetting.cs:14`), and the read filters by the access group of the reader (`SchemeSettingsService.cs:27-37`, `BaseApi/Models/Settings.cs:75-81`). So an importer who is not an AdmSuperUser reads back no setting, not even `AddressLookup`. Core inserts the scheme before its settings, not in one transaction (`SchemesService.cs:41-51`), so such a user could not tell a scheme with its settings from one without. So a bundle with settings blocks Confirm for such a user, unless the person leaves out the scheme step, and the scheme step refuses before any write (review R2).
- On the source, `AddressLookup` is a Guests setting (`SchemeSettingsValidator.cs:167`). The create gives it AdmSuperUsers (`SchemeSetting.cs:14`), so after import, users below AdmSuperUser cannot see it on the target. The runtime is not affected: the address lookup reads it as System (`AddressCloudApi/BLL/AddressCloudService.cs:104`) (review O7).
- A scheme with `isSharedScheme` true shows in the shared schemes list of every account (`SchemesDb.cs:179`). Another account can use it only after an approved sharing request (`SchemesDb.cs:221-246`, `SchemesController.cs:65-71`, `:126-150`). The proposal shows this note when the bundle sets the flag (review R3).

Nic's answers of 2026-11-30: import sends `isSharedScheme` as false and the scheme step says so, because a shared scheme shows in the shared schemes list of every account on the target (`SchemesApi/DAL/SchemesDb.cs:179`); the settings block for a user who is not an AdmSuperUser applies to every setting, `AddressLookup` included; the secondary category keeps its id; setting keys that Core does not define were first left out and listed; on 2026-11-30, after the full export of 2313 left out 12 real settings (Accounting, Ledger, `AddressLookupProvider`), Nic changed this: a plain key (letters, digits, `_`) that SchemesApi's `SchemeSettingKeys` does not define is kept, and `summary.md` lists it. Other Core services read such keys (`AddressCloudApi/BLL/AddressCloudService.cs`, `AccountingPreloadApi/BLL/PreloadService.cs`). Core's `master` is still at `e4dafc793` after Nic's pull; `schemeSetLiveDate` and `isSharedScheme` go as fields; the Read card warns a user who is not an AdmSuperUser. The manager left out `FinanceProvider` (`scheme:unknown-meaning`), because no Core code reads it; Nic can overrule.

**Acceptance criteria:**
- [x] `BundleScheme` holds `fields` (`{name, value}`), `settings` (`{key, value}`), `leftOut`, and `secondaryCategory` as a source id apart from `fields`.
- [x] `schemeSetLiveDate` and `isSharedScheme` go as fields. `schemeSetLiveById` is never in the bundle (Nic, 2026-11-30).
- [x] These are left out, each with a code: `DefaultStatusChangeAllEmailTo`, `DocumentTemplateForDD`, `FinanceProvider`, unknown setting keys, email values, and a second value of one key.
- [x] `checkBundle` refuses an unknown or left-out setting key, an email value, a key or a field twice, a field that the create does not take, and a left-out reason that is not the text of its code. The new parts are optional, so a version-1 bundle still loads.
- [x] The manifest still has no field for a user name, an account, or a token.
- [x] `summary.md` gives the counts, each item left out with the text of its code, the access-group note, and the `OnCoverUserMode` and `CustomSchemeVisibility` notes. The Read card warns a user who is not an AdmSuperUser.
- [x] Import half: the scheme create sends the fields and settings and `colourRef`, maps the secondary category by the same id, and the write check finds no source id in the body. A test with offset target ids proves it. Evidence: `import-steps.test.ts`, "sends each field and setting of the bundle, colourRef, and the secondary category by the same id, and no source id" and "sends no field outside the create's fields". The secondary category of the fixture is 3, the source id of lookup 3, so only the same-id rule lets it pass. The write check refuses each field that Core sets and `schemeSetLiveById`.
- [x] Import half: the read-back compares each field and each setting with the bundle. Evidence: `import-steps.test.ts`, the four read-back tests: an absent read value equals false, 0, null, or `""`, an absent `lcid` means 0, and an absent nullable decimal means null only. A difference fails the step and names the field or key with no value. An absent setting fails the step. A user who is not an AdmSuperUser cannot import settings: the proposal blocks Confirm, and the step refuses before any write. The proposal shows the counts, each left-out item, each field and setting with its value, and the shared-scheme note (`import-proposal.test.tsx`).

**Verification:**
- [x] Tests pass: `pnpm test` (the timing test of `facts.test.ts` fails under load and passes alone)
- [x] Build succeeds: `pnpm build`
- [x] Manual check: Nic imports a scheme on dev and compares its settings with the source. Done on 2026-12-01 with the full import of labs scheme 2313.

**Dependencies:** Task 10. Before Task 11.

**Files likely touched:**
- `src/domain/bundle/types.ts`, `src/domain/bundle/scheme.ts`
- `src/ui/bundle/import-steps.ts`

**Estimated scope:** Small

#### Task 11: Steps for the question set and the rules

Status: done and reviewed, branch `feat/slice-7-import-set-rules`, merged to `main` on 2026-11-30. Commits `4812eec` (RED), `aaf5ffc`, `916fa23` (RED), `c3b5cd6`, `cca3865` (RED), `e7b2861`, `fdabe4a`, then Nic's answers and the review fixes `2372640` (RED) and `d032cf5`, then the re-review fixes `ba513ae` (RED) and `404dcdb`. The re-review approved the task after these fixes. Nic's manual check on dev: done on 2026-12-01 with the full import of labs scheme 2313, signed off by Nic. Facts from Core at `e4dafc793` (QSA is `SchemeServe.QuestionSetsApi`, RA is `SchemeServe.RulesApi`):

- **The save creates no risk group.** `POST /questionsets/scheme/{id}/` (`QSA/Controllers/QuestionSetsController.cs:164-184`) writes the set file and reads it again (`QSA/DAL/QuestionSetsData.cs:123-131`). Only Publish creates a risk group record, with its new id, and the `RISKGROUP_ID_<id>_` question names (`:467-500`, called from Publish at `:87` and `:109`). Publish also deletes each other record but Main (`:520-531`). The read gives a risk group the id of the record with the same name, else 0 (`QSA/BLL/QuestionSetSerializerService.cs:146-178`). The writes of RiskGroupsApi are ServiceAuthorise (`RiskGroupsApi/Controllers/RiskGroupsController.cs:157-177`), so Assist cannot create a risk group directly. This corrects the plan's "the save creates risk groups" (Open question 1, Task 8).
- **A new scheme has a saved default set and no published set.** The scheme create calls the save of the default set, not Publish (`SchemesApi/BLL/SchemesService.cs:41-51`). So the import saves over it.
- **The save takes three fields.** `QuestionSetInput` has `QuestionPages`, `PageTriggers`, and `RiskGroups`, with at least one page and one risk group (`QSA/Models/QuestionSets/QuestionSetInput.cs:17-23`). The read gives more, such as `templateXml` (`QuestionSetSerializerService.cs:148`), and the export keeps it. The save body leaves out every other field and its slots. The save writes the risk groups only under the page `PageCalculation` (`QuestionSetSerializerService.cs:1316-1334`).
- **Publish.** `POST /questionsets/scheme/{id}:publish` with no query publishes the saved file (`QuestionSetsController.cs:192-221`, `QuestionSetsData.cs:68-71`, `:98-121`), and gives the set with its new `questionSetId`. It is not one transaction. The risk group records read from `GET /riskgroups/scheme/{id}` (`RiskGroupsController.cs:43-46`). Publish matches a risk group by its exact name (`QuestionSetsData.cs:478`), so Assist does too.
- **The rule create.** `POST /rules/` takes `RuleInput`: `SchemeId` from 1, `InsurerId` from 0, `Enabled`, `Priority`, `CaseRecordType`, `CaseRecordStatus`, and the conditions and actions (`RA/Models/Rule.cs:21-42`). A condition is `ConditionTypeId` from 1, `Operator`, `TestValue`, and `Parameters` (`RuleCondition.cs:32-43`). An action is `ActionTypeId` from 1 and `Parameters` (`RuleAction.cs:13-22`). A parameter is `Name` and `Value` (`ParameterValue.cs:16-31`). Core reads the rule again after the create (`RA/BLL/RulesService.cs:25-29`).

Decisions made while building:

- `remap.ts` changes a record body at its slots only. A whole-value slot keeps its type. In text, only the last digits of `match` at the offset `at` change, from the last offset to the first. A slot whose text or value is not the source id, or an id with no target, blocks the record with no body. SAME_ID_KINDS keep the id, and insurer 0 stays 0.
- The first build left out a rule that names a held risk group by id while Publish was off, and blocked a page or the question-set settings with such an id. Nic's answers of 2026-11-30 below replace this.
- The question-set step reads back each page, each question by name, and each risk group by name, and finds no source template or lookup id. It does not compare the other fields, because Core changes some of them on a save. The import map holds the save by the question-set key, so a second run reads and checks the saved set, and does not save again.
- The publish step runs only when the person ticks Publish. After it, the step reads the published set and the risk group records, and puts each risk group of the set in the import map by its exact name. None or two records of a name fail the step. The map holds the publish by its id, so a second run does not publish again.
- The resume identity of a rule: the import map holds each created rule by its source id, saved at once after the create. Before the first create, the step reads the rules of the new scheme once, and stops with "outcome unknown" on a rule of the same content that the map does not have. After a create with no clear answer, the step reads the rules again: one new rule of the same content joins the map. The content is the insurer, the flags, the case filters, and each live condition and action with its type id, operator, test value, and parameters, in a fixed order (`import-rules.ts`). The read-back compares the same content.
- A 400 that names `InsurerId` on a rule with insurer 0 lists the rule as not moved, with the reason, and the step goes on (R3). Any other refusal fails the step.
- A step takes its dependencies from its kept units only. Before, a page left out for its lookup kept the question-set save from running.
- A create again of a missing insurer, lookup, or template is refused only when the saved set or a created rule names it by a slot.

Nic's answers of 2026-11-30, after the first build:

- **Risk groups: two passes, Publish required.** When a kept unit names a held risk group by id (the `RiskGroup` parameter of a commission action, `Commission_<id>`, or `RISKGROUP_ID_<id>`, in a rule, a page, or the question-set settings), Publish is required, the person cannot turn it off, and the publish step says why. A set with such an id in text saves in two passes: (1) save the set less each part that holds such an id, (2) publish, which creates the risk groups, (3) read their new ids from `GET /riskgroups/scheme/{id}` by exact name into the import map, (4) save the whole set with the ids remapped, (5) publish again, (6) create the rules. When only rules hold such ids, one save and the publish step give the ids. The new scheme ends published. The import map records each pass (save 1, publish 1, save 2, publish 2), so a resume repeats none. The second save is checked like the first: every page and question, and no source id. Without such ids, Publish stays optional and off by default.
- **What the first save leaves out.** The build leaves out the smallest list item that holds the id (a question, a validator, a trigger, or a modifier of a risk group), not the whole page. Reason: the save writes the risk groups only under the page `PageCalculation` (`QuestionSetSerializerService.cs:1316-1334`), and that page is likely to hold the commission names. Without the page, the first publish creates no risk group. A page with such an id outside every list goes out of the first save whole. The settings with such an id outside every list, or in the risk group itself, stop the step (`firstPassOf` in `import-set.ts`).
- **Fallback.** If the two passes misbehave on dev, use the rule of the old tool (`ss-intent-assistant/docs/scheme-copy.md:110-111`): block each unit that holds a risk-group id in text, and publish once.
- **Compared with the old tool.** The old tool always published as part of the copy, and blocked `Commission_<id>` names, because the target may give other risk-group ids. Assist keeps Publish optional when no risk-group id needs it, and moves such names with the new ids.
- **R3.** Keep the safety net: a rule under any insurer that the target refuses goes to "Not moved" with the reason.

Fixes after the review of 2026-11-30:

- R1: the reason of a held risk group, and the comments and the step values of the plan, say that Publish creates it and that Assist reads its id after Publish.
- R2: the write check skips an id that Core sets only for a whole-value slot. It checks the text slots of every kind, so a source `Commission_<id>` is refused, and it reads `RISKGROUP_ID_<n>` tokens.
- O3, O4: `remapRecord` blocks an absent whole-value path that `slotFits` does not allow, and two text slots on one path whose ranges overlap.
- O5: the caller's save of the import map gives its result. When browser storage refuses the map, the rules step stops before its next create and asks the person to download the map.
- O6: `dependsOnItem` compares ids as text, so a number and the same digits as text match.
- O7: a test proves that a page left out for its lookup does not add the lookup steps to the question-set step.

Fixes after the re-review of 2026-11-30:

- R1: the import map holds the first save only after its read-back check passes. A later run then saves it again, and never publishes a first save that failed its check.
- O1: the page `PageCalculation` never leaves the first save, because the save writes the risk groups only under it (`QuestionSetSerializerService.cs:1315-1334`). A risk-group id outside every list of that page stops the two passes with the reason. A first save with no page stops too. Any other page that the first save leaves out whole is named in the step message.
- O2: the proposal runs the same check of the first save on the kept settings and pages, and blocks the question-set settings with the reason before Confirm.
- N1: the settings count only by the fields that the save sends (`saveFieldsOf`).
- N2: the first save removes the deepest list item that holds the id, such as one rule of a validator. Core drops a validator with no rules on the save (`QuestionSetSerializerService.cs:1294`).

**Description:** The question set saves on the new scheme with lookup ids mapped. Assist reads back the saved set and resolves each risk group by name. Publish is a step that the person can choose. It is off by default (Nic, 2026-11-29). Then each rule is created with insurer, lookup, endorsement, and risk-group references mapped. A rule under any insurer that the target refuses does not move, and the result says why (R3).

**Acceptance criteria:**
- [ ] Risk-group, lookup, endorsement, template, insurer, and type ids in each rule body are target ids. A test with offset target ids proves it.
- [ ] The saved set on the new scheme holds every page and question of the cut, by read-back.
- [ ] Every created rule's references point at target ids. No source id is sent.
- [ ] A refused any-insurer rule shows in the unmoved list with the reason.
- [ ] No source template id remains in the saved set or in a rule, by read-back. Moved from Task 14 on 2026-11-30, because this task runs after it.
- [ ] Template ids in the set and in the rules point at the new templates. The import map gives the target id of each template by its mapping key (`mappingKey("template", <source id>)`). Moved from Task 14 on 2026-11-30.

**Verification:**
- [ ] Tests pass: `pnpm test`
- [ ] Build succeeds: `pnpm build`
- [x] Manual check: Nic imports a whole scheme on dev and opens it in the rules view. Done on 2026-12-01 with the full import of labs scheme 2313.

**Dependencies:** Task 14 (Nic, 2026-11-30: templates before the question set and the rules)

**Files likely touched:**
- `src/ui/bundle/import-steps.ts`
- `src/domain/bundle/remap.ts`
- `src/domain/bundle/remap.test.ts`

**Estimated scope:** Medium

#### Task 12: A later batch

Status: done and reviewed, branch `feat/slice-7-later-batch`, merged to `main` on 2026-12-01 (`b58f59e7`). Nic's manual check on dev is open.

Nic's decisions of 2026-12-01:

- The question-set merge is dropped. The question set never splits, so it is always one batch, and a later batch never adds pages. A later batch skips each step whose batch the import map records as done.
- The person starts a later batch with a subset: `manifest.json` and only the batch files to run now, as separate files or as a zip that holds only those. Assist skips each batch that the map records as done. Assist refuses the load and the proposal when a loaded batch depends (`dependsOn` in the manifest) on a batch that is neither loaded nor recorded done in the map. The panel names each missing batch file. The rule for a split lookup stays: the batches of all its parts load together.

Decisions made while building:

- **Map format.** The map gets an optional field `batches`: the file name and the manifest SHA-256 of each batch that a run completed. The format stays version 1, so a map from before Task 12 still loads. `parseImportMap` still refuses any field that it does not define, also inside `batches`.
- **A done batch.** A run records a loaded batch as done when every step that holds its units, and each step that those steps depend on, ends with "done". A batch with the question-set step also needs the Publish step, when it is included, because Publish gives the risk-group ids. A batch is not done when one of its steps is left out, or when the person left out a unit of it, or a unit is left out because it depends on such a unit. A unit that is left out only because a reference is broken on the source does not stop the record, because no later run can move it either. A rule that Core refuses under insurer 0 (it shows as "not moved") does not stop the record either. A run that creates one missing item again records no batch. The steps that hold a unit include a step of no batch, such as the empty-lookups step (review O1). One batch file has one hash in the map: another hash is a conflict (review O4).
- **A later batch.** The plan is a later batch when the map holds the scheme as `created` and records as done a batch with a unit of the scheme (not a lookups batch only). Such a batch ran after the scheme step succeeded. The plan then has no insurer step and no scheme step, and an empty-lookup create that the map has already is not a step. The proposal names the scheme of the map and has no name or insurer edit.
- **Ids.** A need whose item no unit of the plan creates, and that the map has, is resolved by the map. The map wins over the mapping review for each such id. The steps already take every target id from the map.
- **Refusals.** The plan refuses a map of another bundle or environment, a scheme that the map records as `matched`, and each missing earlier batch. `checkBundle` takes the option `subset`: an absent batch file is not a problem unless another batch of its split-lookup group is loaded. Each loaded file still gets every check. The export keeps the strict check.
- **Batch files not loaded (review R1).** A load of some batch files is not called whole. The summary, the conversation line, and the proposal name each batch file that is neither loaded nor done in the map. When such files exist, "Build the proposal" stays off until the person ticks "Import only these batches". The plan blocks without that choice. Each loaded file still gets every check.
- **Publish for a later batch (review R2).** When a later plan holds a unit that names a risk group by id, and the map has the saved question set but no id for that risk group, the plan adds a Publish step that the person cannot turn off. The step publishes the saved set, reads the risk group records of the scheme, and puts each held risk group of the bundle in the map by its exact name, as Task 11 does. The rules wait for it. The proposal says why Publish is required.
- **Insurers of a later batch (review R3).** Before the proposal of a later batch, the panel reads the scheme of the map with `GET /schemes/{id}` and takes its insurers as the set. The plan leaves out each unit under any other insurer, with the reason, and blocks until the read is done. A matched insurer that the person removed, or that is not on the scheme of a later batch, does not join the map.
- **Map file.** The panel has "Load an import map" under the bundle. A file over 5 MB is refused before Assist reads it (review O5). A load of a map file drops the built proposal, so that the person builds it again (review O2). It loads the downloaded map file of the bundle and the environment, and adds its entries and done batches to the map in this browser. Another target for one key refuses the whole file.

**Description:** A batch that follows earlier batches loads the import map from browser storage or from the downloaded file. Its proposal adds to the scheme that the first batch created. Assist refuses a batch whose earlier batches are not in the map, and a target scheme that the map did not create.

**Acceptance criteria:**
- [ ] The later batch maps every id through the stored import map, and a test with offset target ids proves it.
- [ ] A second batch in a new session adds to the same scheme, with every reference mapped.
- [ ] A batch with a missing earlier batch is refused, and the panel names the missing batch.
- [ ] The scheme of another bundle cannot be the target.

**Verification:**
- [ ] Tests pass: `pnpm test`
- [ ] Build succeeds: `pnpm build`
- Deferred (Nic, 2026-12-02): Manual check: Nic imports two batches on dev in two sessions. See [Deferred checks](../../deferred-checks.md).

**Dependencies:** Task 11

**Files likely touched:**
- `src/domain/bundle/import-map.ts`
- `src/domain/bundle/import-plan.ts`
- `src/ui/bundle/ImportPanel.tsx`

**Estimated scope:** Medium

### Checkpoint 4: Import write
- [ ] Tests pass and the build is clean.
- [x] Nic imports a whole scheme on dev. The read-back matches. Done on 2026-12-01 with the full import of labs scheme 2313.
- Deferred (Nic, 2026-12-02): Nic imports a large scheme in batches on dev. See [Deferred checks](../../deferred-checks.md).
- [x] Review with Nic before templates. Not needed: Nic put the templates (Task 14) before Task 11 on 2026-11-30.

### Phase 5: Templates, then the docs

#### Task 13: Template export

Status: done. Branch `feat/slice-7-template-export`, merged to `main` on 2026-11-29. Nic's manual check on labs: done on 2026-11-30. The read route is the signed `fileUrl` of `GET /documenttemplates/{id}` (`DocumentTemplatesApi/DAL/DocumentTemplateData.cs:81-85`). connect-src and the file read allow only the storage account of the environment, from Core's settings. Nic's labs export must confirm the labs host. The cut holds every template of the scheme, not only the named ones, and a new historic signal leaves out templates of insurers that are not on the scheme. See "Found while building Task 13". Nic's manual check on labs is open. It also shows whether the storage account allows the Assist origin (CORS).

**Description:** First, find the route that gives a template's file bytes, in Core or in the experiment's `public/copy-source.js`. Record it in the facts. Then the cut can add templates: settings and file bytes as base64, in their own batches. A template that the question set or a held rule refers to joins by default.

**Acceptance criteria:**
- [ ] Each template keeps its source id, and the walk lists every `DOCUMENTTEMPLATE_ID_` reference to it.
- [ ] The facts name the read route for a template file, with file and line.
- [ ] A template batch holds the settings and the bytes, and its hash covers both.
- [ ] A template whose file cannot be read goes in the unmoved list with the reason.

**Verification:**
- [ ] Tests pass: `pnpm test`
- [ ] Build succeeds: `pnpm build`
- [x] Manual check: Nic exports a scheme with templates on labs. Done on 2026-11-30 with scheme 2313: 41 templates held with their files in 2 batches, 100 left out as historic. The labs storage host and its CORS rule work.

**Dependencies:** Task 5

**Files likely touched:**
- `src/client/library.ts`
- `src/domain/bundle/templates.ts`
- `src/ui/bundle/ExportPanel.tsx`

**Estimated scope:** Medium

#### Task 14: Template import

Status: done and reviewed, branch `feat/slice-7-template-import`, merged to `main` on 2026-11-30. Commits `cef683f` (RED), `be5953a`, `5b6d7f5` (RED), `e3d1086`, then the review fixes `c937e6d` (RED) and `d3a26f8`. Nic's manual check on dev: done on 2026-12-01 with the full import of labs scheme 2313, signed off by Nic. The two criteria about template ids in the saved set and the rules moved to Task 11, which runs after this task and maps those ids. Facts from Core at `e4dafc793` (DTA is `SchemeServe.DocumentTemplatesApi`):

- **The create.** `POST /documenttemplates/` is `DocumentTemplateController.Post` on the root route (`DTA/Controllers/DocumentTemplateController.cs:13`, `:24-40`). The body is `DocumentTemplateInput` (`DTA/Models/DocumentTemplate.cs:60-102`). `Name` is required, up to 200 characters (`:65`). Core checks the access of the user to the scheme and the insurer, inserts the row, and reads it again (`DTA/BLL/DocumentTemplateService.cs:40-55`). The answer is 200 with the record. A null result gives 400 "Something went wrong".
- **The type sets the file extension.** `FileType` has PDF, DOC, DOCX, and QSD only (`DocumentTemplate.cs:44-50`). The create stores the extension `pdf`, `doc`, `docx`, or `qsd` from the type (`DTA/BLL/DocumentTemplateTranslationService.cs:93-100`). A change of the type is refused after the create (`DocumentTemplateService.cs:86-93`).
- **The upload.** `POST /fileuploads/upload` takes the raw bytes and the name in the `file-name` header, and answers 202 with `correlationId` and `messageId` (`FileUploadsApi/Controllers/FileUploadsController.cs:37-66`). Core stores the file under `{correlationId}/{messageId}/{name}` (`FileUploadsApi/BLL/FileUploadsBlobService.cs:13-23`) and marks the status row Complete before it answers (`FileUploadsService.cs:55-100`). Assist sends the name `documenttemplate.<extension>`.
- **The attach.** `POST /documenttemplates/{id}:uploaddocument` takes `fileUploadCorrelationId` and `fileUploadMessageId` (`DocumentTemplateController.cs:125-160`, `DocumentTemplate.cs:188-194`). Core compares the extension of the uploaded file with the extension of the template, case-sensitive, and refuses a difference with 400 and deletes the upload (`DocumentTemplateService.cs:207-213`). Then it moves the file to the archive, adds 1 to `History`, and updates the row, all before it answers 202 (`:215-235`). So the 202 is not early: the file is in place when it comes. This answers the risk "Async template upload" of the spec.
- **The read-back.** `GET /documenttemplates/{id}` gives `fileUrl` only when the file of the current history is in storage (`DTA/DAL/DocumentTemplateData.cs:81-85`). So a file link proves that the file exists. Assist does not fetch it, and drops it from the record. The record has no file size.
- **Request size.** FileUploadsApi sets the request size limit of IIS and Kestrel to `int.MaxValue` (`FileUploadsApi/Startup.cs:33-41`), and its own size check always passes (`FileUploadsService.cs:69-70`, `:198-210`). So Core itself refuses no size. A 413 can come only from a server in front of Core. The upload sends the raw bytes, not base64, so the request is the size of the file.
- **No name search.** The template search filters by scheme, insurer, case type and status, enabled, and type, not by name (`DTA/Models/DocumentTemplatesSearch.cs:5-15`). So the read by name before a create reads every template of the new scheme and compares the names in the browser.

Decisions made while building:

- The step checks the type and the file before any write of the template: the type must be one of the four, the file extension must be the extension of the type in lower case, and the base64 bytes must match the size. A refusal stops the step, and nothing of that template is on the target.
- The order of the writes is upload, create, attach. A refused or too large upload then leaves no template. An upload that is never attached stays in the upload store of Core. Assist has no route to remove it.
- Before the first create, the step reads the templates of the new scheme once. A template of the same name, apart from case, and the same target insurer, that the map does not have, stops the step with "outcome unknown", like an endorsement.
- After a failed create that may have been sent, the step reads the templates again. One new template of the name and insurer joins the map, and the step stops with "outcome unknown".
- A template of the map that has a file link is kept, with the read-back. A template of the map with no file link gets the upload and the attach again on the next run, never a second create. A template of the map that is not on the target shows under "Missing on the target", as in Task 10.
- After a failed attach that may have been sent, the step reads the template. A file link means that the attach took effect. No file link gives "outcome unknown".
- The read-back compares each field of the create body, the file extension, and the file link. A difference fails the step, and the message names the field with no value.
- The import map holds one entry for each created template: the key `mappingKey("template", <source id>)`, the kind `template`, the source id, the name, the target id, and `created`. The step saves it before the attach. A template that a rule names by document name only has no entry: the rule keeps its `DocumentName`.
Nic's answers of 2026-11-30, after the first build:

- An upload that a failed create or attach leaves unused stays in the upload store of SchemeServe. This is accepted. The step message, and so the run result and its download, names each one by its correlation id and message id, so that someone can clean it up.
- A template of the map with no file gets the upload and the attach again on the next Confirm, with no Confirm of its own. This is accepted.
- The proposal checks each template file (manager's answer, by the CLAUDE.md rule "validate every proposal before the UI shows it as ready"). See review R1 below.

Fixes after the review of 2026-11-30:

- R1: `buildImportPlan` runs `templateFileOf` on each template record. A wrong type, a wrong file extension, no file, bytes that are not base64, or a size that does not match makes the template unit open, with the reason. The proposal is not ready until the person leaves out the template, which leaves out each unit that needs it. The step keeps the same check as a second guard.
- R2: tests for the two writes that may have been sent. After a 500 or a timeout on the create, the read of the new scheme's templates keeps one new template in the map, and the next run uploads and attaches only. None or several give "outcome unknown". After a failure other than 400 on the attach, a file link on the read means done, and no link means "outcome unknown".
- O3: a test proves that the outcome, the read-back rows, each saved map, and the result download hold no `sig=` and no `blob.core.windows.net`.
- N4: after a failed attach, the read that finds the file link is also the read-back.

- The proposal no longer leaves out a held template. A unit that names a held template depends on the template step. A template that the bundle does not hold blocks its units, unless it is broken on the source too. The mapping review gives it the reason "The bundle does not hold this template. Leave out each unit that needs it, or export the bundle again with the template."

**Description:** Write routes for `POST upload` of FileUploadsApi, `POST /documenttemplates`, and `:uploaddocument`. The template step runs before the question set. It creates each template on the new scheme, uploads the file, and reads it back. The question-set and rules steps map each template id and keep each `DocumentName`.

**Acceptance criteria:**
- [x] Each template exists on the new scheme with its settings and file, by read-back. Evidence: `import-steps.test.ts`, "uploads the file, creates the template on the new scheme under the mapped insurer, attaches the file, and reads it back", and the two read-back failure tests.
- [x] An extension that does not match the template type is refused before the upload. Evidence: `import-steps.test.ts`, "refuses before the upload ...", four cases, with no write.
- [x] A template file that the step would refuse blocks the proposal before Confirm (review R1). Evidence: `import-plan.test.ts`, "blocks a template with ..., and is ready when the person leaves it out", five cases.
- [x] The import map holds the source key and the target id of each template, for Task 11. Evidence: `import-steps.test.ts`, "puts the source key and the new id of each template in the import map, at once, for Task 11".
- Moved to Task 11 on 2026-11-30: "No source template id remains in the saved set or in a rule, by read-back" and "Template ids in the set and in the rules point at the new templates".

**Verification:**
- [x] Tests pass: `pnpm test` (the timing test of `facts.test.ts` fails under load and passes alone)
- [x] Build succeeds: `pnpm build`
- [x] Manual check: Nic imports a scheme with templates on dev and opens a template. Done on 2026-12-01 with the full import of labs scheme 2313.

**Dependencies:** Task 10, Task 13 (Nic, 2026-11-30). Task 11 maps the template ids that this task creates.

**Files likely touched:**
- `src/client/allowlist.ts`
- `src/client/library.ts`
- `src/ui/bundle/import-steps.ts`
- `src/domain/bundle/remap.ts`

**Estimated scope:** Medium

#### Task 15: The docs

**Description:** Write the bundle format as a doc in `docs/`. Record the contract answers in `docs/core-contract-questions.md`: question 30, question 26, and question 35. Mark the slice done in the brief.

**Acceptance criteria:**
- [ ] `docs/bundle-format.md` describes the manifest, the shapes, the batches, and the import map, and `docs/index.md` lists it.
- [ ] The contract questions cite the file and line of each answer.

**Verification:**
- [ ] `/harness-audit` tier 1 has no finding for the new doc.

**Dependencies:** Task 14

**Files likely touched:**
- `docs/bundle-format.md`
- `docs/index.md`
- `docs/core-contract-questions.md`
- `docs/rewrite-brief.md`

**Estimated scope:** Small

### Phase 6: Fixes from the labs import of scheme 8258

Found on 2026-12-01, when Nic imported labs scheme 8258 into another master account on labs. Nic approved Tasks 16 to 18 on 2026-12-01.

#### Task 16: Go back to the start view

Status: done. Branch `feat/slice-7-start-view`, merged to `main` on 2026-12-01. Commits `e592d590` (RED), `dcd1166a`, then the review fixes `067893f6` (RED) and `f9d63602`. Start is also off while a request in words, a submission run, or an export read is in progress, and its title then gives the reason. The import run now has a `running` state, which turns off Start and "Import a bundle" while the run waits for its lock. Nic's manual check is open.

**Description:** After the first open of a scheme, no control clears the subject. "Import a bundle" shows only with no subject (`src/ui/SubjectBar.tsx`), and the start cards show only with no subject and no proposal (`EmptyProposal` in `src/ui/LoopWorkspace.tsx`). So the person must reload the page to start a new import. Add a "Start" button to the subject bar. It clears the subject, the open case, and the proposal column, and shows the start cards again.

**Acceptance criteria:**
- [ ] The subject bar shows "Start" when a subject, an open case, or a proposal column is open.
- [ ] A click on "Start" clears the subject, the open case, and the proposal column. The start cards and "Import a bundle" show again.
- [ ] "Start" is off while a loop or a Confirm runs, with the same rule as "Import a bundle".
- [ ] The proposal history stays. "History" still lists the earlier proposals.
- [ ] "Start" sends no request.

**Verification:**
- [ ] Tests pass: `pnpm test`
- [ ] Build succeeds: `pnpm build`
- [ ] Manual check: Nic opens a scheme, presses "Start", and starts a new import without a reload.

**Dependencies:** None

**Files likely touched:**
- `src/ui/SubjectBar.tsx`
- `src/ui/LoopWorkspace.tsx`

**Estimated scope:** Small

#### Task 17: Make the lookup create clear in the mapping review

Status: done. Branch `feat/slice-7-lookup-create-text`, merged to `main` on 2026-12-01. Commits `4feb7a1f` (RED), `b3822578`, then the review fixes `2be35f7e` (RED) and `efd859ed`. The row count adds the rows of all parts. A lookup with 0 rows says "The import creates it with its columns and no rows." and has no empty button. The rows text also shows after the person chooses "Create it from the bundle". Nic's manual check is open.

**Description:** A held lookup with no match on the target has the state "create" with its rows. That is the default, so the row shows no button for it. The only create button on the row is "Create it empty, with its columns". Nic read that button as the create action, and the empty create removed the rows. After an empty create, the row hides "Create it from the bundle", because that button needs a state other than "create" (`src/ui/bundle/MappingReview.tsx`). Only Undo gets the full create back.

**Acceptance criteria:**
- [ ] A held lookup in the default create state says that the import creates it with its rows, and gives the row count from the bundle.
- [ ] The empty button of a held lookup reads "Create it empty instead (no rows)".
- [ ] After an empty create of a held lookup, the row shows "Create it from the bundle". A click on it sets the full create.
- [ ] A reference-only lookup keeps its current buttons and text.

**Verification:**
- [ ] Tests pass: `pnpm test`
- [ ] Build succeeds: `pnpm build`
- Deferred (Nic, 2026-12-02): Manual check: Nic maps the labs bundle of scheme 8258 and switches a lookup between the empty create and the full create. See [Deferred checks](../../deferred-checks.md).

**Dependencies:** None

**Files likely touched:**
- `src/ui/bundle/MappingReview.tsx`
- `src/domain/bundle/mapping.ts`

**Estimated scope:** Small

#### Task 18: DROPPED, Lookups created in the master account of the user

Status: archived (Nic, 2026-12-02). Nic does not think that the lookup account caused the problem of the 8258 import. No work was done. The text below stays as the record.

**Description:** Core gives a new lookup the master account of the signed-in user (`SchemeServe.DataLookupsApi/DAL/DataLookupData.cs:51`). The lookup list gives only the lookups of that account (`DataLookupData.cs:103`, `DataLookupDb.cs:94`). After the import of scheme 8258, Nic did not find the new lookups. First, find in Core which account a new scheme gets, and whether a scheme can use a lookup of another master account. Record the answer with file and line. If the scheme and its lookups can be in different accounts, the proposal must show the account of the writes and block a mismatch before Confirm.

**Acceptance criteria:**
- [ ] The facts name the account of a new scheme and of a new lookup, with file and line.
- [ ] If the two accounts can differ: the proposal names the master account that the lookups go to, and blocks the import when it is not the account of the target scheme.
- [ ] If the two accounts are always the same: the mapping review says which account the lookups go to, and no block is added.

**Verification:**
- [ ] Tests pass: `pnpm test`
- [ ] Build succeeds: `pnpm build`
- Archived with the task: Manual check: Nic imports a bundle with lookups on labs and finds the lookups in the account that the proposal names.

**Dependencies:** None. Needs Nic's answer: which user ran the import, and from which account he looked for the lookups.

**Files likely touched:**
- `docs/core-contract-questions.md`
- `src/domain/bundle/import-plan.ts`
- `src/ui/bundle/MappingReview.tsx`

**Estimated scope:** Medium

### Phase 7: The context viewers

Nic asked on 2026-12-02. Not approved yet.

#### Task 19: A Show control for each source of scheme configuration

Status: done. Branch `feat/slice-7-context-viewers`, merged to `main` on 2026-12-02. Commits `15b58de6` (RED), `a0a21061`, then the review fixes `0d084f2d` (RED), `3e8e365d`, `d5e98f42`, `045387ed` (RED), `7bcde641`, `d023bb0b` (RED), `88ca6407`, `cc824bff`, then the re-review fixes `b9dfeab9` (RED) and `0e035403`. The reads by id go through the paced queue, one record at a time, 10 records a page. The question-set card of a case also has Show now. No page state shows the Rules control while a loop or a Confirm runs, so only a component test covers its off state. Nic's manual check is open.

**Description:** In the export context, only the lookup cards have a Show control. `viewerOf` (`src/ui/parts/source-reader.tsx:43`) gives a viewer only for a `/datalookups` path. The scheme row of the edit loop shows the question-set tree, but the export, the mapping review, and the rules loop show plain cards. Nic expects one behaviour: each card of a question set, insurers, rules, endorsements, lookups, or document templates has Show, in every loop. Document templates show Show in debug only, for now. The lookup row viewer exists (`LookupViewer`, `src/ui/parts/SourceViewer.tsx:159`), but export records the lookups that it reads as one source with the path `/datalookups/{id}`, so no card shows the rows. The viewers reuse the question-set search and the rule search of the scheme edit. Task 19 adds no new search (Nic, 2026-12-02).

The viewers use the rules of Task 9af of slice 5. Show reads the source again with the session of the person. Hide unmounts the viewer, and the data goes. A source of another environment is not read. Nothing goes to browser storage.

**Acceptance criteria:**
- [ ] A question-set card shows the question-set tree with its existing search, the same component as the scheme row.
- [ ] An insurers card lists the id and the name of each insurer.
- [ ] A rules card lists each rule with its id, name, insurer, and on or off, with the existing rule search. With a scheme open, it also has the Rules control that opens the rules view.
- [ ] The card of the lookups that a job reads lists each lookup. Each one opens the row viewer of that lookup.
- [ ] In the list of the lookups of the account, each lookup opens the row viewer of that lookup.
- [ ] An endorsements card lists the id, the code or name, and the insurer of each endorsement.
- [ ] A document-templates card has Show only in debug. Open, it lists the id, the name, and the insurer of each template. It reads no template file.
- [ ] `viewerOf` finds each kind from the path of the source. A test covers the path of each loop that reads the kind: export, the mapping review, the rules loop, the scheme edit, the compare, the case, and the ingestion.
- [ ] A long list reads one page at a time with More, and keeps at most 1,000 rows, as the lookup viewer does.

**Verification:**
- [ ] Tests pass: `pnpm test`
- [ ] Build succeeds: `pnpm build`
- [ ] Manual check: Nic reads scheme 2313 for export on labs, opens each card, and reads the rows of one lookup.

**Dependencies:** None

**Files likely touched:**
- `src/ui/parts/source-reader.tsx`
- `src/ui/parts/SourceViewer.tsx`
- `src/ui/parts/SourceRow.tsx`
- `src/ui/QuestionSetTree.tsx`

**Estimated scope:** Medium. If a list route does not give the fields above, the task records the fact from Core with file and line, and shows the fields that the route gives.

**Facts from Core (2026-12-02):**
- A rule has no name (`SchemeServe.RulesApi/Models/Rule.cs:21-42`). The rules card shows the summary of each rule in words.
- The rules list has no paging. The query has no Skip or Size (`RulesController.cs:28-44`, `RulesSearch.cs:5-13`). The rules card reads the list once and keeps at most 1,000 rules. It shows 50 rules a page from memory.
- The rules, endorsements, and templates cards show the insurer as its id, such as "Insurer 41", or "Any insurer" for 0. The cards do not read the insurer names.

#### Task 20: Configuration cards on the open scheme

Nic approved on 2026-12-02.

Status: done. Branch `feat/slice-7-scheme-cards`, merged to `main` on 2026-12-02. Commits `ae56d631` (RED), `1c9ad5b5`, then the review fixes `f30f57f4` (RED), `ffe27021`, `61f1823b` (RED), `f05be72e`, and `0606ff6d`. The Lookups card uses `lookupIdsOfSet`, which walks the set settings and every page, whatever the page id, so a page with no page id or a repeated one does not hide its lookups. The set holds no lookup names, so each lookup shows as "Data lookup <id>" until its row viewer reads it. Nic's manual check is open.

**Description:** The open-scheme row (`src/ui/parts/SchemeSourceRow.tsx`) shows only the question-set tree and the Rules control. The open of a scheme reads only the scheme and its question set (`src/ui/useOpenScheme.ts`). Add cards for the insurers, the rules, the endorsements, the lookups that the set names, and the document templates, with the viewers of Task 19. Each card reads nothing until the person presses Show. So the open of a scheme still sends 2 reads.

**Acceptance criteria:**
- [ ] The open-scheme row shows the cards Insurers, Rules, Endorsements, Lookups, and Document templates, below the tree.
- [ ] A card shows no read time and no count before Show. It says that Show reads it.
- [ ] Show uses the viewer of Task 19 for the kind. Hide drops the data.
- [ ] The Lookups card lists the lookups that the set names, from the parsed set, with no request. Each one opens the row viewer.
- [ ] The Document templates card shows only in debug.
- [ ] The open of a scheme sends the same requests as before. A test checks the list of requests.
- [ ] The cards show in each loop that shows the open-scheme row.

**Verification:**
- [ ] Tests pass: `pnpm test`
- [ ] Build succeeds: `pnpm build`
- [ ] Manual check: Nic opens scheme 2313 on labs and opens each card.

**Dependencies:** Task 19

**Files likely touched:**
- `src/ui/parts/SchemeSourceRow.tsx`
- `src/ui/parts/ConfigViewers.tsx`
- `src/ui/parts/source-reader.tsx`

**Estimated scope:** Medium

#### Task 21: Documents on the case

Nic approved on 2026-12-02.

Status: done. Branch `feat/slice-7-case-documents`, merged to `main` on 2026-12-02. Commits `3cd9868d` (RED), `39137d33` (RED), `52e40df9`, then the review fixes `8ad1e300` (RED), `107979c0`, and `8165a812`. The allowlist accepts only `GET /documents/?Cases={id}&Skip={n}&Size={1..100}&SortBy=DocumentId&SortDirection=ASC`. The case-record filter is not used, so the card lists every document of the case. `Cases` filters `PolicyId`, which is the case id (`DocumentsApi/DAL/DocumentDb.cs:104-108`, `DocumentTranslationService.cs:41`). Core refuses the whole page with 403 when one document is not open to the user (`DocumentsController.cs:43-50`), and the card says so. An item of another case fails the page closed. Nic's manual check is open.

**Description:** The case Context says "Documents already on the case not read. Assist cannot list them." (`src/ui/case/CaseContext.tsx:48`). That is out of date. Core lists the documents with `GET /documents?Cases=…&CaseRecords=…` and paging (`SchemeServe.DocumentsApi/Controllers/DocumentsController.cs:31-34`, `Models/DocumentsSearch.cs`). A list item has the document id, the type, the status at generation, the created and modified dates, and the template id, but no file name (`Models/DocumentListItem.cs:13-30`). Replace the line with a card "Documents on the case" that lists them on Show.

**Acceptance criteria:**
- [ ] The allowlist accepts the GET of the document list with the case and case-record filters and paging only. It refuses any other document GET, such as `/documents/{id}/file`.
- [ ] The case Context has a card "Documents on the case". It reads nothing until Show.
- [ ] Show lists each document of the open case: id, type, status at generation, created date, and template id, 50 a page with More.
- [ ] No file is read. No document data goes to browser storage.
- [ ] The "Not read" list keeps the notes and diary line and drops the documents line.

**Verification:**
- [ ] Tests pass: `pnpm test`
- [ ] Build succeeds: `pnpm build`
- [ ] Manual check: Nic opens a case with documents on labs and lists them.

**Dependencies:** Task 19

**Files likely touched:**
- `src/client/allowlist.ts`
- `src/client/documents.ts`
- `src/ui/case/CaseContext.tsx`
- `src/ui/parts/ConfigViewers.tsx`

**Estimated scope:** Medium

### Checkpoint: Complete
- [ ] Every success criterion of the spec is met.
- [ ] Tests pass offline. No test calls SchemeServe.

## Follow-ups from the dev import of scheme 2313

Found on 2026-12-01. Neither one blocks the slice.

1. The export holds the templates of insurers that are not on the scheme, but not those insurers. The mapping review can then only pick a target insurer for them, not create one. The export must leave out these templates, or hold their insurers.
2. The mapping review is slow to scroll with many lookups: each lookup row has a list of every target lookup. Collapse the matched rows, or show the list only when the person opens a row.
3. On 2026-12-01, the labs import of scheme 8258 made scheme 16413, but 16413 still has the default question set of a new scheme. The cause is not known. It needs the step results of the run that made 16413, or its import map, from Nic.

## Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| No read route for a template file. | High for Phase 5 | Task 13 looks first. If none exists, templates go to the unmoved list, and a Core request follows. |
| A very large cut does not fit in browser memory. | Medium | Batches and the separate-files shape from Task 5. Nic's measure at Checkpoint 2. |
| A rule create fails part way through a step. | Medium | One read-back row for each record. The import map records each created id. No automatic retry. |
| The default question set of a new scheme conflicts with the save. | Medium | Task 11 reads the saved set after the scheme create, and replaces it with the bundle's set. A test covers it. |
| Slice 5 and slice 7 both change the loop views. | Low | The second to merge resolves the conflict. |

## Decisions at approval

Nic's answers of 2026-11-27:

1. The batch limits start at 500 rules or 20 MB a batch, until Nic's measure at Checkpoint 2.
   The zip shape limit starts at 50 MB of manifest and batch bytes, also until that measure. Up to the limit, Assist recommends the zip. Above it, Assist recommends separate files.
   Changed on 2026-12-31: the limit is 512 MB, the same limit as the import (`ZIP_READ_MAX_BYTES` in `src/domain/bundle/read.ts`). Assist now builds the zip one batch at a time.
2. A Claude Design brief for the export and import panels follows Checkpoint 2.
3. Every task keeps id switching between environments in mind. See [Id switching](#id-switching-for-every-task).

## Open questions

1. **A main page that refers to a left-out risk group.** Nic decides at Checkpoint 2.
   - A cut by risk group keeps every main page whole (Task 3). A main page can hold a question whose `riskGroup` names a left-out risk group. It can also hold a `RISKGROUP_ID_<n>_` name with a slot for a left-out risk group.
   - The save creates risk groups only from the `riskGroups` list of the set (`SchemeServe.QuestionSetsApi/DAL/QuestionSetsData.cs:476-500`). So the target has no risk group for these references.
   - By plan rule 2, an id with no mapping blocks the units that need it. These ids then block the main page and the question-set save.
   - Option A: export removes those questions from the main page and lists each one in `unmoved`.
   - Option B: import offers to leave those questions out, and lists each one in the result.
   - Task 3 does neither. The bundle lists each such risk group in `references` as not held.
2. **A trigger whose rule tests a question on a left-out page.** Nic decides at Checkpoint 2, or Task 11 checks it on read-back.
   - The cut removes a trigger whose target page or target question is left out (Task 3, `dropLostLinks`). It keeps a trigger whose rule tests a question on a left-out page, because Core's read keeps it too.
   - After import, the target can hold a trigger that tests a missing question.
3. **The RiskGroup parameter of a commission action.** Task 4 reads the `RiskGroup` parameter of Set Risk Group Commission and Set Risk Group Insurer Commission as a risk-group id when it is digits only, and gives it a slot. Core does not prove this. No Core code reads the parameter. The reading comes from the commission question names (`QuestionSetsData.cs:777`, `:813`) and the slice 3 rule test (`src/domain/rule-test/actions.ts`). Nic confirms it with a read-only query of `ParameterValues` for these two action types, which compares each value with the risk-group ids of the scheme.
