---
type: Guide
title: "Spec: Slice 10, copy gaps"
description: Close what slice 7 leaves. Import the rules of a bundle into an existing scheme on dev, labs, or beta, with the endorsements, lookups, and templates that they need. The person maps the question names, and skips, adds, or replaces the matched rules. Create lookups above the request size limit through a file upload. Resolve the template cases that slice 7 blocks.
tags: [spec, slice-10, import, scheme-copy, rules, lookups, templates, write]
timestamp: 2026-12-03T00:00:00Z
---

# Spec: Slice 10, copy gaps

Status: approved by Nic, 2026-12-03.
Source: Nic's request of 2026-12-03 in session, and the slice 10 row of [Rewrite Brief](../../rewrite-brief.md#slice-order). That row names rating lookups over the size limit, the template cases that slice 7 blocks, and import into an existing scheme.
Core facts cite `../SchemeServe.Core` at commit `e4dafc793`.
Depends on: [Slice 7](slice-7-scheme-export-import.md) for the bundle, the mapping review, the import plan, the import map, the steps, and the later-batch path. [Slice 3](../done/slice-3-rules-view.md) for the rules parser.

- [Objective](#objective)
- [Decisions for this slice](#decisions-for-this-slice)
- [Facts from Core](#facts-from-core)
- [What slice 7 already gives](#what-slice-7-already-gives)
- [Part A: import into an existing scheme](#part-a-import-into-an-existing-scheme)
- [Part B: lookups over the request size limit](#part-b-lookups-over-the-request-size-limit)
- [Part C: the template cases that slice 7 blocks](#part-c-the-template-cases-that-slice-7-blocks)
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

Slice 7 imports a bundle only as a new scheme. Two schemes on different sites often share most of their rules. Today a person copies such rules by hand, or makes a whole new scheme.

Slice 10 adds three things:

1. **Part A.** Import the rules of a bundle into a scheme that already exists on the target. The endorsements, lookups, and templates that the rules need come too. The question set of the target does not change.
2. **Part B.** Create a lookup whose joined body is above the request size limit of DataLookupsApi. Slice 7 must export such a lookup as reference only.
3. **Part C.** Resolve the template cases that the slice 7 import still blocks.

The user is a SchemeServe staff member in `Administrators` or `AdmSuperUsers`.

User stories, Part A:

1. Signed in to dev, labs, or beta, I load a bundle. A rules-only cut is enough.
2. I choose "Into an existing scheme" and pick the target scheme by name or id.
3. Assist reads the target scheme: its insurers, its published question set, its risk groups, its rules, its endorsements, and its templates.
4. Assist lists each question name that a rule tests and that the target question set does not have. I map each one to a target question, or leave out the rules that need it.
5. Assist lists each risk group that a rule names and that the target does not have. I map each one to a target risk group, or leave out the rules that need it.
6. Assist maps each insurer of a rule to an insurer of the target scheme. A rule whose insurer is not on the target scheme is blocked until I map it to a scheme insurer or leave it out.
7. Assist compares each source rule, after the mapping, with the rules of the target scheme. An equal rule is skipped by default. I can add it again.
8. For a source rule with a similar target rule, I can pair the two and choose Replace. The proposal shows each value before and after.
   For each added rule, I can set its priority. The default is the source priority.
   For an endorsement that matches a target endorsement but has other text, I can choose Update. The proposal shows the text before and after.
9. After one `Confirm`, Assist creates the endorsements, lookups, and templates that the rules need, then adds and replaces the rules. It reads back each write.
10. The import map records each target id, so a later batch adds to the same target scheme.

User stories, Part B:

11. A lookup above the size limit is held in the bundle with its rows. Import creates it empty, and the person uploads its rows ([slice 19 Task 28](/docs/specs/doing/slice-19-v1-design-match-plan.md)). Before 2026-12-31, import created it from an uploaded file.

User stories, Part C:

12. The bundle does not hold a template that a document control names by id. I pick a template to use in its place, or leave out the units that need it.
13. A template of an insurer that is not on the source scheme: the bundle holds that insurer, so I can create it or map it.
14. A template file that the template step would refuse: Assist tells me why. I can change the file type to the one of the file, or leave it out.
15. A template file that holds a source id: Assist finds it and warns me, or maps it where it can.

User stories, for every import:

16. When I load a bundle, Assist tells me at once if a step needs a role that I do not have. I do not find out only at the proposal.
17. Each endorsement shows its title next to its identifier, so I can tell a code such as LEI001A from a title.

## Decisions for this slice

| Topic | Decision |
|---|---|
| Scope | All three parts in one slice, Part A first (Nic, 2026-12-03). |
| Kinds into an existing scheme | Rules, plus the endorsements, lookups, and templates that they need, created or matched by name on the target. The question set of the target does not change (Nic, 2026-12-03). A question-set unit or a page unit of the bundle is left out, with the reason. Changed by Nic on 2026-12-21: Task 18 adds the pages of the bundle that the target does not have. It changes no page that the target has. |
| A source rule equal to a target rule | Skip by default. The person can add it again. |
| A source rule similar to a target rule | The person can pair them and replace (Nic, 2026-12-03). Replace is limited by R2. See [Replace](#replace). |
| A question name not on the target | The person maps it to a target question. Code suggests a match only by exact name, then by a case or whitespace variant. An unmapped name blocks the rules that test it (Nic, 2026-12-03). |
| Insurers | Part A adds no insurer to the target scheme, because `PATCH /schemes/{id}` always fails ([R12](../../core-issues/r12-scheme-patch-not-implemented.md)). Slice 8 owns that write. |
| Model | No model call. Every match is code and the person's choice. |
| Risk groups | No change to the slice 7 mapping by name. In the call of 2026-12-03, the risk group ids that James saw were the source ids of a bundle. Nic saw no risk group problem in the 6 or 7 scheme copies for Ben in that week (Nic, 2026-12-03). |
| Source ids in template files | Part C finds them, and warns or maps them (Nic, 2026-12-03, from James's call). |
| Endorsement label | The mapping review and the proposal show the endorsement title next to its identifier (James's feedback, 2026-12-03). |
| The AdmSuperUser role gate | At bundle load, not only in the proposal (James's feedback, 2026-12-03). See [Role check at load](#role-check-at-load). |
| Target question set | The check uses the published set. When the saved set differs, the panel warns (Nic, 2026-12-03). |
| Priority of an added rule | The person sets it for each rule. The default is the source priority (Nic, 2026-12-03). |
| R2 | Nic raises R2 with the Core team at his next meeting (Nic, 2026-12-03). Replace stays limited to parameter values until R2 ships on the target environment. |
| A matched endorsement with other text | Import offers an update of the target endorsement, with a diff before and after (Nic, 2026-12-03). The default is to use it as it is. |

## Facts from Core

| Fact | Source |
|---|---|
| A rule has no name. Its row holds `SchemeId`, `InsurerId`, `Enabled`, `Priority`, `CaseRecordType`, and `CaseRecordStatus`, with conditions and actions. So code must match rules by content. | `RulesApi/Models/Rule.cs:21-41` |
| `PATCH /rules/{id}` applies the patch, then writes only the existing conditions, actions, and parameters. It never writes the rule row. It cannot add or delete a condition or an action. The writes run in parallel, not in one transaction. | `RulesApi/BLL/RulesService.cs:71-76`, `RulesApi/DAL/RulesData.cs:67-78`, `:179-215`, [R2](../../core-issues/r2-rule-patch-skips-row.md) |
| `PATCH /endorsements/{id}` applies the patch to the endorsement and writes its row. `Title`, `Body`, and `Type` are required fields of the input. | `EndorsementsApi/Controllers/EndorsementsController.cs:14-15` (base `CrudController.Patch`), `EndorsementsApi/BLL/EndorsementLibsService.cs:62-68`, `EndorsementsApi/DAL/EndorsementLibsData.cs:67-71`, `EndorsementsApi/Models/EndorsementLibs.cs:39-57` |
| `GET /rules?Schemes={id}` gives every rule of the scheme in one call, with conditions and actions. It does not mark a deleted condition or action ([R9](../../core-issues/r9-rules-list-deleted-children.md)). `GET /rules/{id}` does, so the slice 7 export reads each rule by id. | `RulesApi/Controllers/RulesController.cs:28-44`, `RulesApi/DAL/RulesData.cs:84-111`, `src/client/rules.ts:19-36` |
| The scheme create gives each scheme setting the access group AdmSuperUsers. A reader outside that group reads back no setting, so the slice 7 import blocks a bundle with settings for such a user. The block applies only when the scheme step runs. | `SchemesApi/Models/Schemes/SchemeSetting.cs:14`, `src/domain/bundle/import-plan.ts:917-918` |
| `DELETE /rules/{id}` returns 404. No route deletes or switches off a rule. | `RulesApi/Controllers/RulesController.cs:110-113`, R2 |
| `POST /datalookups/fromfile` takes `fileUploadCorrelationId` and `fileUploadMessageId`. Core reads the uploaded file as the JSON body of a lookup create and runs the normal create. | `DataLookupsApi/Controllers/DataLookupsController.cs:34-55`, `DataLookupsApi/BLL/DataLookupService.cs:41-95` |
| The `fromfile` create checks the upload status up to 10 times with no wait. If the upload is not complete, it answers 400 "File hasn't finished uploading yet. Try again shortly" and creates nothing. | `DataLookupService.cs:30`, `:53-73` |
| FileUploadsApi sets no request size limit. DataLookupsApi uses the server default, about 30 MB. | `FileUploadsApi/Startup.cs:33-41`, slice 7 plan, Task 10 facts |
| `PUT /datalookups/{id}` replaces the whole lookup. No route adds rows to a lookup. | `DataLookupsController.cs:288-322`, `DataLookupData.cs:62-71` |
| A template has the type PDF, DOC, DOCX, or QSD. The attach refuses a file whose extension differs from the type, case-sensitive. | `DocumentTemplate.cs:44-50`, `DocumentTemplateService.cs:207-213` |

## What slice 7 already gives

Part A reuses the later-batch path of slice 7 Task 12. That path already adds units to a scheme that exists on the target.

- The import plan reads the insurers of the target scheme (`import:scheme-insurers`) and skips the scheme step (`later-batch.ts`, `import-plan.ts:285-286`).
- The mapping review maps insurers, lookups, endorsements, and templates by name, and lets the person pick a target item (`mapping.ts`).
- A reference-only lookup maps to a target lookup with the same name and columns (slice 7 Task 5b).
- Risk groups resolve by exact name from `GET /riskgroups/scheme/{id}` (`import-steps.ts`, `mapRiskGroups`).
- The rules step remaps every slot and checks each write body (`remap.ts`, `write-check.ts`).
- The plan already names each question that a rule tests (`import-plan.ts:1017-1045`), and warns about a rule that tests a left-out question (`:860-889`).
- Rule create, endorsement create, template create and attach, and lookup create are on the allowlist.

The one block is the refusal of a scheme that the import map records as `matched` (`import:map-scheme`, `import-plan.ts:912`). Part A replaces it with an explicit choice of a target scheme.

## Part A: import into an existing scheme

### The target

1. The import panel has a choice of target: "A new scheme" (slice 7) or "An existing scheme".
2. For an existing scheme, the person picks a scheme of the target environment by name or id. Assist reads it, then writes the import map entry of the source scheme with `how: "matched"` and the new optional field `target: "existing"`.
3. Assist reads the target rules with the list route, in one call. R9 means that the list can hold a deleted condition or action. So before the proposal is ready, Assist reads by id each target rule that a match or a pair names. Then it builds its signature again from that read.
4. The plan accepts a `matched` scheme only with `target: "existing"`. A map of another bundle or environment is still refused.
5. The plan never runs the scheme step, the question-set step, or Publish in this mode. Each question-set and page unit is left out with the reason "Import into an existing scheme does not change its question set."

   Change by Nic on 2026-12-21: Task 18 can add a page of the bundle that the target does not have. See "Add pages to an existing scheme".

### Question names

1. Code reads the published question set of the target and checks the names against it (Nic, 2026-12-03). Code also reads the saved set. When a tested name is in one set and not in the other, the panel warns and names the question.
2. Code lists each question name that a kept rule tests, from the parameters that the slice 3 rules parser reads as question names.
3. A name in the target set is matched. Any other name needs the person's choice: a target question, or "leave out the rules that test it".
4. Code suggests only an exact name, then a case or whitespace variant. It never suggests by label or by model.
5. On create or replace, code rewrites each mapped name in those parameters only. A rule that holds a mapped source name in another text parameter gets a warning that names the parameter.

### Risk groups

1. A risk group that a rule names by id (`RiskGroup`, `Commission_<id>`, `RISKGROUP_ID_<id>`) maps by exact name to a risk group of the target scheme.
2. A name with no match needs the person's choice: a target risk group, or leave out the rules that need it.

### Add pages to an existing scheme

Nic's decision of 2026-12-21. An import into a new scheme left out 2 pages, because of lookups that the source did not have.

1. A page of the bundle is new when the saved set of the target has no page with its `questionPageId`. A page that the target has is left out, with the existing reason. Assist never changes a page of the target.
2. Core's save takes the whole set (`QSA/Controllers/QuestionSetsController.cs:164-184`). So the body is the saved set of the target, as read. Assist adds the new pages and their page triggers to it.
3. When the saved set of the target differs from its published set, the page step is blocked. A publish would also release those edits. A person publishes or discards them first (Nic, 2026-12-21).
4. A question of a new page can have a name that the target set has. Then the person gives a new name in the proposal (Nic, 2026-12-21). The page is blocked until each such name has a new name.
5. Publish follows the save. Assist creates no risk group in this mode.

### Insurers, endorsements, lookups, and templates

1. A rule's insurer must be an insurer of the target scheme, or 0. The mapping review offers only the scheme's insurers for it.
2. An endorsement and a template are units of a scheme. Each maps to the target scheme's item by identifier within the insurer, or by document name, as in slice 7. An item with no match is created on the target scheme from the bundle.
3. A matched endorsement with other text, title, or type is used as it is by default. The person can choose Update for it (Nic, 2026-12-03). See [Endorsement update](#endorsement-update).
4. A matched template is used as it is. When its file differs from the bundle, the panel shows a warning. Part A writes no change to an existing template.
5. Lookups belong to the account, so they map as in slice 7.

### Endorsement update

1. Update sends `PATCH /endorsements/{id}` with replace operations on `title`, `body`, and `type` only. It never changes `identifier`, `insurerId`, or `schemeId`.
2. The proposal shows each changed field, before from the target record and after from the bundle.
3. The step reads back the endorsement and compares the three fields. A difference fails the step.
4. A failure after the send is "outcome unknown". Assist does not retry it.
5. Other rules of the target scheme can use the same endorsement. The proposal says how many target rules name it.

### Priority

1. Each added rule shows its priority in the proposal, with the default from the source.
2. The person can change the priority of each added rule (Nic, 2026-12-03).
3. The proposal shows the target rules of the same insurer near that priority, so the person can see the order.
4. A replace does not change the priority. Core would not save it until R2 ships.

### Rule match

After the mapping, code builds a signature of each source rule and each target rule. The signature holds the insurer, the case record type and status, and each condition and action with its type and parameters, in order.

| Match | Default | Choices |
|---|---|---|
| Equal signature and equal row fields | Skip | Add as a new rule |
| Same insurer, same condition and action types in the same order, other parameter values | Add | Pair and replace, add, skip |
| No such target rule | Add | Skip |

The person can also pair any source rule with any target rule. Replace is on only when [Replace](#replace) allows it for the pair.

### Replace

R2 limits what a replace can write. Until R2 ships on the target environment:

1. Replace sends `PATCH /rules/{id}` with the changed parameter values only.
2. Replace is off for a pair with a different number, type, or order of conditions or actions. The reason names R2.
3. Replace is off for a pair whose row fields differ (`Enabled`, `Priority`, `InsurerId`, `CaseRecordType`, `CaseRecordStatus`). Core would not save them. The reason names each field.
4. The proposal shows each changed value, before from the target rule and after from the bundle.
5. The step reads back the rule and compares every value. A difference fails the step and names the value.
6. A failure after the send is "outcome unknown", because Core writes in parallel. Assist does not retry it.

When R2 ships on an environment, a later task can allow the row fields there. The Core request stays open until then.

### Order of the steps

The steps are the slice 7 steps less the scheme, question-set, and Publish steps:
insurers (create only for an endorsement or template that needs one), lookups, endorsement creates, endorsement updates, templates, rule creates, rule replaces.

## Part B: lookups over the request size limit

Points 1 to 4 are out of date. On 2026-12-31, each create from a file of a large lookup gave a 500 on dev ([R28](/docs/core-issues/r28-large-lookup-fromfile-500.md)). Import does not use the file route now. It creates such a lookup empty, and the person uploads its rows ([slice 19 Task 28](/docs/specs/doing/slice-19-v1-design-match-plan.md)).

1. A held lookup whose joined body exceeds `LOOKUP_POST_MAX_BYTES` uses the file route. The constant starts at 25 MB, under the server default of about 30 MB.
2. The step uploads the JSON body of the create through `POST /fileuploads/upload`, then sends `POST /datalookups/fromfile` with the ids of the upload.
3. When `fromfile` answers 400 with the text "File hasn't finished uploading yet", Assist waits and sends it again, up to five times. Core created nothing in that case. Any other failure follows the slice 7 rules.
4. The read-back compares the columns and the row count, as for a lookup created by `POST /datalookups`.
5. The export panel stops the recommendation of "Reference only" for a lookup only because of its size. The person can still choose it.
6. The export also holds each lookup that a rating of the scheme names (plan Task 17). A rating names a lookup by its name (`displayName`). The bundle does not hold ratings, so before Task 17 such a lookup did not move.

The bundle and zip limits of slice 7 stay. A lookup part still splits by rows, and import joins the parts before the upload.

## Part C: the template cases that slice 7 blocks

1. **A template id that the bundle does not hold.** The id is on a document control or in a field with other text. The mapping review lets the person pick a template in its place. For a new scheme, it is a held template of the bundle. In Part A, it is a template of the target scheme. Leaving out the units that need it stays a choice.
2. **A template of an insurer that is not on the source scheme** (follow-up 1 of the slice 7 plan). The export holds the insurer record of each held template. The mapping review can then create the insurer or pick one. A new historic signal can still leave out such templates.
3. **A template file that the template step would refuse.** The proposal says why. When the file is a PDF, DOC, or DOCX file under another type, the person can set the type to that of the file. Otherwise the person leaves it out.

4. **A template file that holds a source id.** Import copies the file bytes as they are (Nic, 2026-12-03). A template can name a risk group, a lookup, or another item by its source id, for example `RISKGROUP_ID_<id>` or `Commission_<id>`.
   1. Code reads the text of each held DOCX file (the XML parts of the zip) and each QSD file. It looks for the id tokens that the slot code of slice 7 reads.
   2. A token whose source id has a target id in the mapping, and that is whole in one XML text node, is mapped. The proposal shows each change before and after. The template step uploads the changed file.
   3. Any other token gets a warning that names the template, the token, and the reason. The file goes as it is.
   4. Code does not read DOC and PDF files. The proposal says that it did not check them.
   5. On the first import into a new scheme, the target risk groups do not exist yet when the template step runs. Publish creates them later. So each risk-group token gets a warning by item 3. Existing mode, and a later batch after Publish, map these tokens.

## For every import

### Endorsement label

The mapping review and the proposal show each endorsement as its identifier and its title, for example "LEI001A: <title>". This also applies to a new-scheme import of slice 7. The title comes from the record, never from model text.

### Role check at load

1. When the person loads a bundle, Assist checks the role claim of the session. The claim decides a message only, never access.
2. A new-scheme import of a bundle with scheme settings needs AdmSuperUsers. For a person outside that group, the load result says so before the mapping review. It offers two choices: create the scheme without its settings, or stop.
3. "Without its settings" leaves out each setting. The proposal and the result list each one with the reason. The scheme step sends no setting, so the read-back has no setting to compare.
4. An existing-scheme import (Part A) does not run the scheme step and writes no scheme setting. So it needs no AdmSuperUser. The rules, endorsements, lookups, and templates need only the `Administrators` access of slice 7.
5. The proposal check at `import:settings-access` stays as the last guard.

## Tech stack

As in the [brief](../../rewrite-brief.md): TypeScript, React with Vite, vitest, Cloudflare Workers. No model call. No new dependency.

## Commands

As in `CLAUDE.md`. Run each command from `ss-assist-app/` under Node 22:

```bash
fish -c 'nvm use 22 >/dev/null; and pnpm test'
fish -c 'nvm use 22 >/dev/null; and pnpm typecheck'
fish -c 'nvm use 22 >/dev/null; and pnpm build'
```

## Project structure

| Path | Change |
|---|---|
| `src/client/allowlist.ts` | Add `PATCH /rules/{id}`, `PATCH /endorsements/{id}`, and `POST /datalookups/fromfile`. Each stays refused on live. |
| `src/client/library.ts` | `patchEndorsement`, which sends replace operations on `title`, `body`, and `type` only. |
| `src/client/rules.ts` | `patchRule`, which sends JSON Patch operations on parameter values only. |
| `src/client/data-lookups.ts` | `createDataLookupFromFile`. |
| `src/domain/bundle/target-scheme.ts` | New. Reads and holds the target scheme: insurers, question names, risk groups, rules, endorsements, templates. Pure parse functions. |
| `src/domain/bundle/question-map.ts` | New. The question names that kept rules test, the matches, and the rewrite of mapped names. |
| `src/domain/bundle/rule-match.ts` | New. Rule signatures, the match table, the pair check for replace, the replace patch, and the priority of each added rule. |
| `src/domain/bundle/endorsement-update.ts` | New. The difference of a matched endorsement and the update patch. |
| `src/domain/bundle/import-plan.ts` | The existing-scheme mode, the question-name and risk-group needs, and the replace step. |
| `src/domain/bundle/import-map.ts` | The optional `target` field. The format stays version 1. |
| `src/domain/bundle/mapping.ts` | Part C choices for templates. Scheme insurers only for a rule's insurer in Part A. The endorsement title in each endorsement mapping. |
| `src/domain/bundle/template-ids.ts` | New. Finds the source id tokens in the text of a DOCX or QSD file, and maps a whole token in one text node. |
| `src/domain/bundle/import-load.ts` or the load path of `ImportPanel.tsx` | The role check at load, and the choice to leave out the scheme settings. |
| `src/domain/bundle/scheme.ts`, `templates.ts` | Part C: the insurer record of each held template. |
| `src/ui/bundle/` | The target choice, the question-name review, the rule match review, and the replace diff. |
| `src/ui/bundle/import-steps.ts` | The replace step and the file route for a large lookup. |

## Module structure

The domain code stays pure and offline. The client functions send one call each and give the result. The UI holds the person's choices in React state, as slice 7 does.

## Code style

As in slice 7: comments cite Core by file and line, or Nic's decision with its date. Fixed reason text comes from code, never from record text or a model. Each reason has a machine code where slice 7 has one.

## Testing strategy

- vitest, offline. No test calls SchemeServe. Fixtures are synthetic.
- `rule-match.test.ts`: equal rules, the parameter-only difference, a structure difference, a row field difference, and insurer 0.
- `question-map.test.ts`: an exact match, a case variant, no match, and a mapped name in a parameter that the rewrite does not change.
- `import-plan.test.ts`: the existing-scheme mode, the left-out question-set units, a rule of an insurer that the scheme does not have, and a map with `target: "existing"`.
- `endorsement-update.test.ts`: a text difference, a type difference, no difference, and a patch that never names `identifier`, `insurerId`, or `schemeId`.
- `import-steps.test.ts`: the replace patch body, the endorsement update and its read-back, and the priority that the person set. Also the read-back of a replace, and "outcome unknown" after a failed send. Also the file route above the limit, and the retry on the "not finished" answer only.
- `template-ids.test.ts`: a token in one text node, a token split across runs, and an id with no mapping. Also a DOC or PDF file that code does not read.
- Role check: a session outside AdmSuperUsers sees the message at load for a new-scheme bundle with settings, and no message for an existing-scheme import.
- The mapping review and the proposal show the endorsement title next to its identifier.
- `allowlist.test.ts`: the three new routes on dev, labs, and beta, and their refusal on live and on an unknown base.
- Manual checks on dev by Nic at the end of each phase.

## Boundaries

Always:

- Show each mapping, each match, and each replace diff before `Confirm`.
- Read back each write and compare it with the bundle.
- Record each target id in the import map.

Ask first:

- A change to the question set of an existing scheme, other than the pages that Task 18 adds.
- A write to a template that already exists on the target.
- A replace of row fields, before R2 ships on that environment.

Never:

- Write to live.
- Delete or switch off a target rule. No route exists, and the person did not ask for it.
- Map a question, a risk group, or a rule by model or by label.
- Turn an unmapped insurer into insurer 0.
- Retry a write whose result is uncertain without the person's choice.
- Add an insurer to an existing scheme.

## Success criteria

1. On dev, Nic loads a rules-only bundle of a labs scheme and imports it into a similar dev scheme. He sees each unmapped question name and risk group, and `Confirm` stays blocked until each one is mapped or its rules are left out.
2. The rules that equal a target rule are skipped by default. A paired rule with only parameter differences shows its diff, and Replace changes only those values. The read-back matches.
3. Nic sets the priority of an added rule, and the read-back shows that priority. He updates a matched endorsement with other text, and the read-back matches the bundle.
4. A second batch of the same bundle adds to the same target scheme.
5. Replaced on 2026-12-31 by [slice 19 Task 28](/docs/specs/doing/slice-19-v1-design-match-plan.md). On dev, Assist creates a lookup above 25 MB empty and runs the rest of the import. The result names the lookup for a manual upload.
6. On dev, a template case of Part C that slice 7 blocked now imports, or shows the reason why it cannot. A DOCX template with a source risk-group id shows the token, and the import maps it or warns.
7. A user in `Administrators` and not in `AdmSuperUsers` sees the settings message when the bundle loads, before the mapping. That user can import into an existing scheme with no such message.
8. Tests pass offline.

## Risks

- **Rule match by content.** Rules have no name, so two rules can have equal signatures. Code pairs equal rules one to one in priority order, and the panel shows each pair.
- **A partial replace.** Core writes the conditions and actions in parallel, so a failure can leave a rule half changed. The read-back shows each value that differs.
- **Question names in other parameters.** A rule can name a question in text that the parser does not read as a question name. The warning names each such parameter. The rewrite does not change it.
- **The upload of a lookup file.** FileUploadsApi may refuse a JSON file, and Core holds the whole file in memory to parse it. Nic's dev check must include a lookup above 30 MB.
- **Priority.** The default source priority can put an added rule in another order among the target rules than on the source. The proposal shows the target rules near it, and the person can change it.
- **The rule read is slow on a large scheme.** The export reads each rule by id, one call each under the rate limit. James's export of 137 rules took more than 3 minutes. Some DOA schemes have about 2,000 rules (James, 2026-12-03). Nic's session raises a Core request for a bulk rule read that marks deleted conditions and actions. Part A reads the target rules with the list route, and reads by id only the rules that a match names.
- **A token split in a DOCX file.** Word can split a token across text runs. Code then cannot map it safely, so it warns.
- **A shared endorsement.** An update changes the endorsement for every target rule that names it. The proposal gives the count.

## Open questions

None. Nic answered the four questions of the draft on 2026-12-03. See [Decisions for this slice](#decisions-for-this-slice).

R2 stays open in Core. Nic raises it at his next meeting. A later task allows replace of row fields and structure on each environment where R2 ships.
