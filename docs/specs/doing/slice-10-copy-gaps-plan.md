---
cardLabel: S10
type: Guide
title: "Plan: Slice 10, copy gaps"
description: Ordered tasks with acceptance criteria and checkpoints for slice 10. First the dev probes of the three new write routes, then the two fixes from James's feedback. Then import into an existing scheme: target, question names, risk groups, rule match, replace, and endorsement update. Then large lookups through a file, the template cases, and the docs.
tags: [plan, slice-10]
timestamp: 2026-12-03T00:00:00Z
---

# Plan: Slice 10, copy gaps

Status: approved by Nic, 2026-12-03.
Spec: [Slice 10, copy gaps](slice-10-copy-gaps.md). The plan of record is this file. `/build` reads it directly.
Design: no artboards. The new reviews use the existing parts of the import panel and the mapping review. After Checkpoint 2, Nic decides whether a Claude Design brief is needed.

All commands run in `ss-assist-app/` under Node 22. Each task ends with `pnpm test` and `pnpm build` passing.

## Overview

Slice 10 builds in five phases:

1. **Probes and quick fixes.** Nic checks the three new write routes on dev. In parallel, two fixes from James's feedback: the endorsement title, and the role check at load.
2. **Import into an existing scheme, add only.** The target choice and read, the question-name mapping, and the risk-group mapping. Nic can then add rules to an existing dev scheme.
3. **Rule match and the updates.** Skip equal rules, set the priority, replace a paired rule, and update a matched endorsement.
4. **Lookups through a file** (Part B).
5. **Template cases** (Part C), then the docs.

**Start condition.** Build on `main`. Slice 5 follow-ups may be open. Both slices touch `src/client/allowlist.ts`. Each adds its own entries. The second to merge resolves the conflict.

## Facts found while planning

- **The rule PATCH path is not proven.** Core checks the paths against `RuleInput`. There `Conditions` is `List<RuleConditionInput>`. Then Core applies them to `Rule`, where `Conditions` is `IEnumerable<object>` (`BaseApi/Extensions/JsonPatchDocumentExtension.cs:29-36`, `:88-95`, `RulesApi/Models/Rule.cs:40-41`, `:71-72`). We do not know if a replace at `/conditions/{i}/parameters/{j}/value` works. Task 1 checks it on dev before Task 8 builds on it.
- **`fromfile` reads a JSON upload.** Core deserialises the uploaded file as the lookup `Input` (`DataLookupService.cs:84-93`). Task 1 checks that FileUploadsApi accepts a `.json` file and that the status is complete within Core's 10 checks.
- **The settings block is in the plan only.** `import-plan.ts:917-918` blocks when the scheme step runs with settings and the user cannot read them. `ExportPanel.tsx:29-31` already gives a message for the export. The load path of `ImportPanel.tsx` has no such message.
- **The later-batch path is the base of Part A.** `laterScheme` (`later-batch.ts:47-54`) accepts only a scheme with `how: "created"`. `buildImportPlan` refuses `matched` at `import-plan.ts:912`. Part A adds the `target: "existing"` mark, and the plan accepts it.
- **The rule question names.** `import-plan.ts:1017-1045` reads `QuestionName\d*` parameters and question lists. Part A uses the same reader, so the mapping and the warning of slice 7 agree.
- **Large files.** `import-plan.ts` (1,096 lines), `import-steps.ts` (1,443 lines), `ImportPanel.tsx` (737 lines), and `mapping.ts` (787 lines) are large. New logic goes in new modules. These files only call it.

## Architecture decisions

- **Existing scheme is a mode of the later-batch path.** It is not a new pipeline. The plan, the steps, the read-back, and the import map stay one design.
- **Target ids come only from target reads.** They come from a read of the target scheme in this session, never from the bundle. This applies to rule, endorsement, and risk group ids, and to question names.
- **One step per kind.** "Add 40 rules", "Replace 3 rules", "Update 2 endorsements". The read-back rows list each record, as in slice 7.
- **Match code is pure.** `rule-match.ts`, `question-map.ts`, `endorsement-update.ts`, and `template-ids.ts` take parsed records and give results. The UI holds the person's choices.

## Id switching, for every task

The section [Id switching](slice-7-scheme-export-import-plan.md#id-switching-for-every-task) of the slice 7 plan applies to every task. `/build` puts it in the brief of every implementation and review sub-agent. Slice 10 adds:

1. A target id of a rule, endorsement, risk group, or question comes from one of two sources. These are a read of the target in this session, and the import map. Never from the bundle.
2. The fixtures add a fixed offset to every target id, as in slice 7. A test of a replace or an update must fail if a source id reaches the body.
3. A question name is text, not an id. Code rewrites it only in the parameters that the question reader names.

## Dependency graph

```
Task 1 dev probes (Nic) ─────────────────────────────┬──────────────┬─────────────┐
                                                      │              │             │
Task 2 endorsement label      Task 3 role check       │              │             │
                                                      │              │             │
Task 4 target choice + read ──> Task 5 question names ──> Task 6 risk groups      │
        │                                             │              │             │
        └──> Task 7 rule match + priority ──> Task 8 replace <───────┘             │
        └──> Task 9 endorsement update <──────────────────── (Task 1)              │
                                                                                   │
Task 10 lookups through a file <───────────────────────────────────────────────────┘

Task 11 template pick ── Task 12 template insurers ── Task 13 template type ── Task 14 ids in template files
                                                                                   │
                                                                         Task 15 docs
```

Tasks 2, 3, 11, 12, and 13 do not depend on Part A, so they can run in any order after Task 1 starts.

## Task list

### Phase 1: Probes and quick fixes

#### Task 1: Dev probes of the three new write routes

Status: done. Branch `docs/slice-10-t1-probes` at `d921c72`, merged to `main` on 2026-12-04. Nic decided on 2026-12-04 not to run the probes. See "Found in the probes".

**Description:** A probe sheet that Nic runs on dev, in Postman or the browser console. An agent writes the sheet and never sends a call. The sheet gives each request body and what each result proves. Nic records each result in this plan.

Probes:

1. `PATCH /rules/{id}` with `replace` at `/conditions/0/parameters/0/value` on a test rule. Then read the rule. Proves the path form for Task 8.
2. `PATCH /rules/{id}` with `replace` at `/enabled`. Then read the rule. Proves R2 on dev.
3. `POST /fileuploads/upload` with a small `.json` lookup body, then `POST /datalookups/fromfile` with its ids. Then read the lookup. Proves Task 10.
4. `PATCH /endorsements/{id}` with `replace` at `/title` on a test endorsement. Then read it. Proves Task 9.

**Acceptance criteria:**
- [ ] `docs/specs/doing/slice-10-probes.md` holds each request, the expected result, and a blank for Nic's result.
- [ ] No probe uses live, and no probe uses a real case or client.

**Verification:**
- [ ] Nic records each result in this plan, under "Found in the probes".

**Dependencies:** None.
**Files likely touched:** `docs/specs/doing/slice-10-probes.md`.
**Estimated scope:** XS.

#### Task 2: The endorsement title next to its identifier

Status: done. Branch `feat/slice-10-t2-endorsement-title` at `a06e3cd`, merged to `main` on 2026-12-04. Nic's manual check is still open. Task 9 sets `TargetItem.title` from its target read.

**Description:** The mapping review and the proposal show each endorsement as "<identifier>: <title>". The title comes from the bundle record for a source endorsement, and from the target read for a target endorsement. This also applies to a new-scheme import.

**Acceptance criteria:**
- [ ] Each endorsement row of the mapping review shows the identifier and the title, for source and target.
- [ ] Each endorsement step row and left-out row of the proposal shows the identifier and the title.
- [ ] An endorsement with no title shows the identifier only. No text comes from a model.

**Verification:**
- [ ] Component tests in the mapping review and proposal tests.
- [ ] Manual check: Nic loads the labs bundle of scheme 2313 on dev and sees the titles.

**Dependencies:** None.
**Files likely touched:** `src/domain/bundle/mapping.ts`, `src/ui/bundle/MappingReview.tsx`, `src/ui/bundle/ImportProposal.tsx`, their tests.
**Estimated scope:** S.

#### Task 3: The role check at load

Status: done. Branch `feat/slice-10-t3-role-check` at `3558768`, merged to `main` on 2026-12-04. Nic's manual check is still open. The merge with Task 4 passes `existing` to `settingsChoiceNeeded`.

**Description:** A bundle with scheme settings can load for a new-scheme import when the session is not in `AdmSuperUsers`. Then the load result says so before the mapping review. The person chooses "Create the scheme without its settings" or stops. Without settings, the scheme step sends no setting. The proposal and the result list each setting as left out, with the reason. The block at `import:settings-access` stays as the last guard.

**Acceptance criteria:**
- [ ] The message shows at load, before "Map to", for a session outside `AdmSuperUsers` and a bundle with settings.
- [ ] "Without its settings" removes the block, sends no setting, and lists each setting as left out with a reason code.
- [ ] No message shows for an `AdmSuperUsers` session or a bundle with no settings.
- [ ] The claim decides the message only. The Worker access check does not change.

**Verification:**
- [ ] Tests in `import-plan.test.ts`, `import-steps.test.ts`, and the import panel tests.
- [ ] Manual check: a user in `Administrators` only (James's role on dev) loads a bundle with settings and sees the message before the mapping.

**Dependencies:** None.
**Files likely touched:** `src/ui/bundle/ImportPanel.tsx`, `src/domain/bundle/import-plan.ts`, `src/ui/bundle/import-steps.ts`, their tests.
**Estimated scope:** M.

### Checkpoint 1
- [ ] Tests pass, the build is clean.
- [ ] Nic has the probe results. Tasks 8, 9, and 10 change if a probe fails.

### Phase 2: Import into an existing scheme, add only

#### Task 4: The target choice and the target read

Status: done. Branch `feat/slice-10-t4-target-scheme` at `8208a92`, merged to `main` on 2026-12-04. Nic's manual check is still open. Core lets Assist create an insurer for an endorsement or template that is not on the scheme (`EndorsementLibsService.cs:21-24`, `DocumentTemplateService.cs:41-54`). So existing mode creates one when such a unit needs it. The scheme insurers never change. Known gaps: an equal rule stops the rules step until Task 7. A held endorsement with the identifier of a target endorsement stops the endorsement step: Task 9 owns that match (spec Part A, point 2). Assist can create an insurer for a unit that a dependency leaves out. The proposal shows it.

**Description:** The import panel offers "A new scheme" or "An existing scheme". For an existing scheme, the person picks a scheme of the target by name or id. Assist reads its insurers, its published and saved question sets, its risk groups, its rules (list route), its endorsements, and its templates. The import map records the source scheme as `matched` with `target: "existing"`. The plan accepts that mark, runs no scheme, question-set, or Publish step, and leaves out each question-set and page unit with the reason. A rule's insurer can map only to an insurer of the target scheme, or 0. In this task, a rule that tests a question name that the published set does not have is blocked. Task 5 adds the mapping.

**Acceptance criteria:**
- [ ] The import map field `target` is optional. A map from slice 7 still loads, and a `matched` scheme without `target: "existing"` is still refused.
- [ ] The plan in existing mode has no scheme, question-set, or Publish step. It lists each left-out question-set and page unit with the reason.
- [ ] A rule whose insurer is not on the target scheme stays blocked. The person maps it to a scheme insurer or leaves it out.
- [ ] A rule that tests a name that is not in the published set is blocked, with the name.
- [ ] A later batch of the same bundle adds to the same target scheme.
- [ ] Rules add with the slice 7 rules step. Each write body passes the write check.

**Verification:**
- [ ] Tests: `target-scheme.test.ts`, `import-map.test.ts`, `import-plan.test.ts`, `later-batch.test.ts`.
- [ ] Manual check: Nic imports a rules-only bundle of a labs scheme into a similar dev scheme, where every question name matches.

**Dependencies:** None. It builds on the later-batch path of slice 7.
**Files likely touched:** `src/domain/bundle/target-scheme.ts` (new), `src/domain/bundle/import-map.ts`, `src/domain/bundle/later-batch.ts`, `src/domain/bundle/import-plan.ts`, `src/ui/bundle/ImportPanel.tsx`, tests.
**Estimated scope:** M to L. If it grows past 5 files of logic, split the target read (4a) from the plan mode (4b).

#### Task 5: Question-name mapping

Status: done. Branch `feat/slice-10-t5-question-names` at `3ba6338`, merged to `main` on 2026-12-04. Nic's manual check is still open. The name map is the person's choice in the edits. It is not saved in the import map, so a later batch asks again (open question for Nic). The rules step lists each rename as a note.

**Description:** A review lists each question name that a kept rule tests and that the published target set does not have. The person maps each one to a target question or leaves out the rules that test it. Code suggests only an exact name, then a case or whitespace variant. When a tested name is in one of the saved and published sets and not in the other, the review warns. On create, code rewrites each mapped name in the parameters that the question reader names. A mapped source name in any other text parameter gets a warning that names the parameter.

**Acceptance criteria:**
- [ ] An unmapped name blocks the import. Leaving out its rules removes the block.
- [ ] The suggestions are exact, then case or whitespace variants, never by label.
- [ ] The rewrite changes only the named parameters. A test proves that other text does not change.
- [ ] The saved and published difference shows as a warning, not a block.

**Verification:**
- [ ] Tests: `question-map.test.ts`, `import-plan.test.ts`, the review component test.
- [ ] Manual check: Nic imports into a dev scheme where some question names differ, and maps them.

**Dependencies:** Task 4.
**Files likely touched:** `src/domain/bundle/question-map.ts` (new), `src/domain/bundle/import-plan.ts`, `src/ui/bundle/QuestionMapReview.tsx` (new), `src/ui/bundle/import-steps.ts`, tests.
**Estimated scope:** M.

#### Task 6: Risk-group mapping to the target scheme

Status: done. Branch `feat/slice-10-t6-risk-groups` at `80ad031`, merged to `main` on 2026-12-04. Nic's manual check is still open. A risk group in the import map keeps the map's target id in a later batch. A matched name has no override picker, as in slice 7.

**Description:** In existing mode, code maps a risk group that a rule names by id to a target risk group with the same name. It reads the target risk groups from `GET /riskgroups/scheme/{id}`. A name with no match needs the person's choice: a target risk group, or leave out the rules that need it.

**Acceptance criteria:**
- [ ] An exact name match gives the target id. The map records it as `matched`.
- [ ] No match blocks the rules that need it, until the person picks a group or leaves them out.
- [ ] `RiskGroup`, `Commission_<id>`, and `RISKGROUP_ID_<id>` all use the mapped id. A test with offset ids proves it.

**Verification:**
- [ ] Tests: `mapping.test.ts`, `import-plan.test.ts`, `remap.test.ts`.
- [ ] Manual check: Nic imports a rule with a commission action into an existing dev scheme.

**Dependencies:** Task 4.
**Files likely touched:** `src/domain/bundle/mapping.ts`, `src/domain/bundle/import-plan.ts`, `src/ui/bundle/MappingReview.tsx`, tests.
**Estimated scope:** S to M.

### Checkpoint 2: Add rules to an existing scheme
- [ ] Spec success criterion 1 passes on dev.
- [ ] Tests pass, the build is clean.
- [ ] Nic decides whether the new reviews need a Claude Design brief.

### Phase 3: Rule match and the updates

#### Task 7: Rule match, skip, and priority

Status: done. Branch `feat/slice-10-t7-rule-match` at `18eb5d4`, merged to `main` on 2026-12-04. Nic's manual check is still open. Equal means the same conditions and actions in the same order, and equal row fields, Priority included. So equal content at another priority is "similar", and the default is Add (open question for Nic). The match applies the Task 5 question-name rewrite and the Task 6 risk-group mappings. On a resumed run in existing mode, an import-map rule that differs only in Priority passes with a note. This does not apply when the person set its priority. Replace is not offered (Task 8 waits for R2).

**Description:** After the mapping, code builds a signature of each source rule and each target rule. An equal rule is skipped by default, and the person can add it. A rule with the same insurer and the same condition and action types in the same order, but other values, is a candidate pair. Before the proposal is ready, Assist reads by id each target rule that a match or a pair names (R9). Then it builds its signature again. Each added rule shows its priority, with the source priority as the default, and the person can change it. The proposal shows the target rules of the same insurer near that priority.

**Acceptance criteria:**
- [ ] Equal rules pair one to one in priority order. Each pair shows in the panel.
- [ ] Skip is the default for an equal rule. Add is the default for any other rule.
- [ ] The re-read by id runs only for the rules that a match or a pair names, through the paced queue.
- [ ] The priority that the person sets is the priority of the create body, and the read-back compares it.

**Verification:**
- [ ] Tests: `rule-match.test.ts`, `import-plan.test.ts`, `import-steps.test.ts`.
- [ ] Manual check: Nic imports the same bundle twice into one dev scheme. The second run skips every rule.

**Dependencies:** Task 4.
**Files likely touched:** `src/domain/bundle/rule-match.ts` (new), `src/domain/bundle/import-plan.ts`, `src/ui/bundle/RuleMatchReview.tsx` (new), `src/ui/bundle/import-steps.ts`, tests.
**Estimated scope:** M.

#### Task 8: Replace a paired rule

Status: blocked on Core R2 (Nic, 2026-12-04). The probes are not run. The Core source shows that probe 1 fails. On the read, the parameters of a condition are a lazy query and not a list (`RulesData.cs:257-265`). So a JSON Patch cannot step into `/conditions/{i}/parameters/{j}`. The save also enumerates the query again (`RulesData.cs:67-78`, `:197-212`). Replace waits for R2. Nic adds this case to the R2 request. Task 7 still gives skip and priority.

**Description:** The person can pair a source rule with a target rule and choose Replace. Replace is on only when the two rules have the same conditions and actions, of the same types and in the same order. Their row fields must also be equal. Otherwise the reason names R2 or each differing field. The proposal shows each changed value, before from the target and after from the bundle. The step sends `PATCH /rules/{id}` with `replace` operations on the changed parameter values only. It uses the path form that probe 1 proved. It reads back the rule and compares every value. A failure after the send is "outcome unknown", with no retry.

**Acceptance criteria:**
- [ ] `PATCH /rules/{id}` is on the allowlist for dev, labs, and beta, and refused on live and an unknown base.
- [ ] The patch body holds only the changed parameter values. A test proves that no row field and no source id is in it.
- [ ] A structure or row-field difference turns Replace off with the reason.
- [ ] The read-back fails the step and names each value that differs.

**Verification:**
- [ ] Tests: `rule-match.test.ts`, `allowlist.test.ts`, `import-steps.test.ts`.
- [ ] Manual check: Nic replaces a dev rule whose test value differs from the bundle, and reads it in the rules view.

**Dependencies:** Core R2, Task 7.
**Files likely touched:** `src/client/rules.ts`, `src/client/allowlist.ts`, `src/domain/bundle/rule-match.ts`, `src/ui/bundle/import-steps.ts`, `src/ui/bundle/RuleMatchReview.tsx`, tests.
**Estimated scope:** M.

#### Task 9: Update a matched endorsement

Status: done. Branch `feat/slice-10-t9-endorsement-update` at `75c57c7`, merged to `main` on 2026-12-04. Nic's manual check is still open. It also matches a held endorsement to the target endorsement of the same identifier and insurer. The Core source shows that `application/json` binds for the PATCH (`BaseApi/Startup.cs:116`, `:324`). Nic's first update on a dev test scheme replaces probe 4.

**Description:** In existing mode, a matched endorsement with another title, body, or type is used as it is by default. The person can choose Update. The proposal shows each changed field and how many target rules name the endorsement. The step sends `PATCH /endorsements/{id}` with `replace` on `title`, `body`, and `type` only, then reads back the three fields. A failure after the send is "outcome unknown".

**Acceptance criteria:**
- [ ] `PATCH /endorsements/{id}` is on the allowlist for dev, labs, and beta only.
- [ ] The patch never names `identifier`, `insurerId`, or `schemeId`. A test proves it.
- [ ] The proposal shows the count of target rules that name the endorsement.
- [ ] The read-back fails the step on any difference in the three fields.
- [ ] A held endorsement maps to a target endorsement with the same identifier and insurer (spec Part A, point 2). Without this, the endorsement step of an existing-scheme import stops. Task 4 did not build it. `TargetItem.title` comes from this target read (Task 2).
- [ ] The step sends `Content-Type: application/json`. On a 400 or 415 that names the body or the media type, the step fails with Core's answer and names the content type. It sends nothing again.

**Verification:**
- [ ] Tests: `endorsement-update.test.ts`, `allowlist.test.ts`, `import-steps.test.ts`.
- [ ] Manual check: Nic updates a dev endorsement whose body differs from the bundle.

**Dependencies:** Task 4.
**Files likely touched:** `src/domain/bundle/endorsement-update.ts` (new), `src/client/library.ts`, `src/client/allowlist.ts`, `src/ui/bundle/import-steps.ts`, `src/ui/bundle/ImportProposal.tsx`, tests.
**Estimated scope:** M.

### Checkpoint 3: Part A complete
- [ ] Spec success criteria 1 to 4 pass on dev.
- [ ] Tests pass, the build is clean.

### Phase 4: Lookups through a file

#### Task 10: Create a large lookup from an uploaded file

Status: done. Branch `feat/slice-10-t10-lookup-file` at `5fb53b1`, merged to `main` on 2026-12-04. Nic's manual check is still open. The upload waits up to 10 minutes. A short row count fails the step after every lookup of the step is written. Nic's first import of a large lookup on a dev test scheme replaces probe 3.

Replaced on 2026-12-31. That import gave a 500 for each large lookup ([R28](/docs/core-issues/r28-large-lookup-fromfile-500.md)). Import does not use the file route now ([slice 19 Task 28](/docs/specs/doing/slice-19-v1-design-match-plan.md)). The client function stays, with its tests.

**Description:** A held lookup whose joined create body exceeds `LOOKUP_POST_MAX_BYTES` (25 MB) uses the file route. Assist uploads the JSON body through `POST /fileuploads/upload`. Then it sends `POST /datalookups/fromfile` with the upload ids. On a 400 with "File hasn't finished uploading yet", Assist waits and sends `fromfile` again, up to five times. The read-back compares the columns and the row count. The export panel no longer recommends "Reference only" for a lookup because of its size alone.

**Acceptance criteria:**
- [ ] `POST /datalookups/fromfile` is on the allowlist for dev, labs, and beta only.
- [ ] A body at or under the limit uses `POST /datalookups`. A body over it uses the file route. A test covers each side of the limit.
- [ ] The retry runs only on the "not finished" answer. Any other failure follows the slice 7 rules.
- [ ] The upload body is the same create body that `POST /datalookups` would get, with every lookup id remapped.
- [ ] The upload is a raw body with the file name in a `file-name` header and `Content-Type: application/octet-stream`, as `documents.ts` sends it (`FileUploadsController.cs:37-64`). It is not a multipart form.
- [ ] The retry waits between tries. Core checks the status 10 times with no wait (`DataLookupService.cs:49-73`).
- [ ] The read-back compares the row count with the bundle. Core drops a row that has fewer items than columns and says nothing (`DataLookupDb.cs:352-361`), so a short count fails the step and names the count.

**Verification:**
- [ ] Tests: `allowlist.test.ts`, `import-steps.test.ts`, the export panel test.
- [ ] Manual check: Nic imports a lookup above 30 MB on dev.

**Dependencies:** None.
**Files likely touched:** `src/client/data-lookups.ts`, `src/client/allowlist.ts`, `src/ui/bundle/import-steps.ts`, `src/ui/bundle/ExportPanel.tsx`, tests.
**Estimated scope:** M.

### Phase 5: Template cases, then the docs

#### Task 11: Pick a template in place of one that the bundle does not hold

Status: done. Branch `feat/slice-10-t11-template-pick` at `7397c45`, merged to `main` on 2026-12-04. Nic's manual check is still open. A pick goes into the import map, in both modes, so a later batch uses the same target. A pick that conflicts with the map blocks the plan. A create again of a held template drops the stale pick entries, and it is refused when a created unit uses the old id. No panel test covers the template picks together with the Task 6 risk groups and the Task 9 endorsement matches.

**Description:** The bundle may not hold a template that a document control, or a field with other text, names by id. The mapping review now gives a choice for that id. For a new scheme, the choice is a held template of the bundle. In existing mode, it is a template of the target scheme. Leaving out the units that need it stays a choice.

**Acceptance criteria:**
- [ ] The choice lists only held templates (new scheme) or target-scheme templates (existing scheme).
- [ ] A picked template remaps the id in every slot that names it. A test with offset ids proves it.
- [ ] With no choice, the units stay blocked, as in slice 7.

**Verification:**
- [ ] Tests: `mapping.test.ts`, `import-plan.test.ts`.
- [ ] Manual check: Nic imports a bundle with such an id on dev.

**Dependencies:** None for a new scheme. Task 4 for the list of target-scheme templates in existing mode.
**Files likely touched:** `src/domain/bundle/mapping.ts`, `src/domain/bundle/import-plan.ts`, `src/ui/bundle/MappingReview.tsx`, tests.
**Estimated scope:** S to M.

#### Task 12: The insurers of held templates

Status: done. Branch `feat/slice-10-t12-template-insurers` at `43cbe21`, merged to `main` on 2026-12-04. Nic's manual check is still open. A later batch can create a template insurer. Assist can create an insurer for a template that a dependency leaves out. The proposal shows it.

**Description:** The export holds the insurer record of each held template whose insurer is not on the source scheme (slice 7 follow-up 1). The mapping review can then create that insurer or pick one. A bundle from before this task still loads.

**Acceptance criteria:**
- [ ] The bundle holds each such insurer. The format stays version 1, and `checkBundle` accepts an older bundle.
- [ ] The mapping review offers create for such an insurer.

**Verification:**
- [ ] Tests: `templates.test.ts`, `scheme.test.ts`, `manifest.test.ts`, `mapping.test.ts`.
- [ ] Manual check: Nic exports scheme 2313 on labs and sees the template insurers as "create" on dev.

**Dependencies:** None.
**Files likely touched:** `src/domain/bundle/templates.ts`, `src/domain/bundle/scheme.ts`, `src/domain/bundle/types.ts`, `src/domain/bundle/mapping.ts`, tests.
**Estimated scope:** M.

#### Task 13: The type of a refused template file

Status: done. Branch `feat/slice-10-t13-template-type` at `15fc6db`, merged to `main` on 2026-12-04. Nic's manual check is still open.

**Description:** When the template step would refuse a file because its extension differs from the template type, the proposal says why. When the file is a PDF, DOC, or DOCX file, the person can set the type to that of the file. The create then sends that type. Otherwise the person leaves it out.

**Acceptance criteria:**
- [ ] The choice shows only when the file extension is one of PDF, DOC, or DOCX.
- [ ] The create sends the chosen type, and the attach succeeds in a test with the matching extension.
- [ ] The proposal and the result name the type change.

**Verification:**
- [ ] Tests: `import-plan.test.ts`, `import-steps.test.ts`.
- [ ] Manual check: Nic imports a template whose file and type differ.

**Dependencies:** None.
**Files likely touched:** `src/domain/bundle/import-plan.ts`, `src/ui/bundle/import-steps.ts`, `src/ui/bundle/ImportProposal.tsx`, tests.
**Estimated scope:** S.

#### Task 14: Source ids in template files

Status: done. Branch `feat/slice-10-t14-template-ids` at `1ec9cbb`, merged to `main` on 2026-12-04. Nic's manual check is still open. Limit: on the first import into a new scheme, the template step comes before Publish, which creates the risk groups. So each risk-group token gets a warning, and the file goes with no change. The step order cannot change, because a question set can name a template id. The token mapping works in existing mode, and in a later batch after Publish. Follow-up: a step after Publish that uploads each such file again.

**Description:** Code reads the text of each held DOCX file (its XML parts, through `fflate`) and each QSD file. It finds the id tokens that the slot code reads, such as `RISKGROUP_ID_<id>` and `Commission_<id>`. Code maps a token when its id has a target id and the token is whole in one XML text node. The proposal shows the change, and the template step uploads the changed file. Any other token gets a warning that names the template, the token, and the reason. DOC and PDF files are not read, and the proposal says so.

**Acceptance criteria:**
- [ ] A token in one text node is mapped. A token split across runs gets a warning and no change.
- [ ] A token with no target id gets a warning and no change.
- [ ] The changed DOCX file opens as a zip with the same parts, and only the mapped text differs.
- [ ] The proposal lists each DOC and PDF template as not checked.

**Verification:**
- [ ] Tests: `template-ids.test.ts` with synthetic DOCX and QSD fixtures, `import-steps.test.ts`.
- [ ] Manual check: Nic imports, into an existing scheme, a DOCX template that holds a risk-group id. Then he opens the generated document.

**Dependencies:** Task 6, for risk-group ids in existing mode. For a new scheme, it maps the lookup and template ids of slice 7. It does not map risk-group ids on the first import (see Status).
**Files likely touched:** `src/domain/bundle/template-ids.ts` (new), `src/domain/bundle/import-plan.ts`, `src/ui/bundle/import-steps.ts`, tests and fixtures.
**Estimated scope:** M.

### Checkpoint 4
- [ ] Spec success criteria 5 to 7 pass on dev.
- [ ] Tests pass, the build is clean.

#### Task 15: The docs

Status: done. Branch `docs/slice-10-t15-docs`, merged to `main` on 2026-12-04. The spec and the plan stay in `docs/specs/doing/` until Nic signs off the slice.

**Description:** Update the slice 10 row of the brief with a link to the spec. Add the spec and the plan to `docs/index.md`. Record each Core fact that the probes found. Move the spec and the plan to `docs/specs/done/` when Nic signs off the slice.

**Acceptance criteria:**
- [ ] The brief and the index link the spec and the plan.
- [ ] `docs/favro-map.json` is committed with the doc change.

**Dependencies:** Task 14 and Checkpoint 4.
**Files likely touched:** `docs/rewrite-brief.md`, `docs/index.md`, `docs/favro-map.json`.
**Estimated scope:** XS.

#### Task 16: Save the question-name choices in the import map

Status: done. Branch `feat/slice-10-t16-question-names` at `a71e24a`, merged to `main` on 2026-12-04. Nic's manual check is still open. A "Not mapped" choice removes the saved entry at the next run. When a loaded map file and the stored map hold different choices for one name, the stored choice wins with no note. The review shows it, and the person can change it.

**Description:** Nic's decision of 2026-12-04. The import map records each question name that the person mapped, with its target name and the target scheme. A later batch or a resumed run into the same target scheme uses the saved name as the choice. The review shows it as a saved choice, and the person can change it. Before code uses a saved name, it checks that the published target set still has that name. When the target set does not have it, the review asks again and says why. A question name is scheme configuration, not case or client data.

**Acceptance criteria:**
- [ ] After a run, the import map holds each mapped question name and its target name.
- [ ] A later batch into the same target scheme starts with the saved choices, and does not block on them.
- [ ] A saved target name that the published target set does not have gives no choice, and the review says why.
- [ ] A changed choice replaces the saved one after the next run.
- [ ] The map of another target scheme gives no saved choice.

**Verification:**
- [ ] Tests: `question-map.test.ts` and the import map tests.
- [ ] Manual check: Nic imports two batches into a dev scheme, and the second batch does not ask for the names again.

**Dependencies:** Task 5.
**Files likely touched:** `src/domain/bundle/question-map.ts`, the import map module, `src/ui/bundle/import-steps.ts`, `src/ui/bundle/ImportPanel.tsx`, tests.
**Estimated scope:** S.

#### Task 17: Lookups that a rating names

Status: done. Branch `feat/slice-10-t17-rating-lookups` at `cea05e3a`, merged to `main` on 2026-12-04. Nic's manual check is still open. The facts and the decisions:

- **Core routes.** `GET /ratings?schemes={id}` gives `PagedList<RatingScheme>` (`RatingsApi/Controllers/RatingsController.cs:76-120`). Core pages the schemes, not the ratings, and lists only schemes of the user's master account (`DAL/RatingsDb.cs:85-135`). So one page holds every live rating of the scheme. The list holds no draft, and no rating that Core marks with `DeletedById`. `GET /ratings/{id}` is the base GET (`BaseApi/Controllers/CrudController.cs:48-49`). Each condition and action has `name`, `parameter`, and `value` (`Models/Rating.cs:180-186`). Administrators may read both routes (`BaseApi/PermissionsJson/Administrators.json:1151-1190`).
- **The rules of a rating.** They come from the engine research (sections 2, 3, and 6). Assist matches the names of the conditions and the actions with no regard to case. The engine compares the condition names with case, so Assist can take in a lookup that the engine does not read. An extra lookup does no harm.
- **The rating file.** The reader follows Core's writer, and it keeps a comma in a quoted cell, as the engine does (`BLL/RatingsService.cs:220-420`).
- **Failure.** A failed ratings read does not stop the export. The plan and the source card show a warning, and the manifest records `lookupSources.ratings: "unread"`. `summary.md` says that the bundle can miss rating lookups. The person can then give a rating file or pick the lookup. A stop would block every export of a scheme whose ratings Assist cannot read, and the other kinds do not need them.
- **Name match.** Assist compares names as SQL Server `=` does. It ignores trailing spaces and case, but not leading spaces. One match is found. A name with no match goes in `unmoved`. A name with more than one match also goes in `unmoved`, also when one match is exact, because the engine reads any one of them. Its source id is the name, because no lookup id exists.
- **Import.** A rating or picked lookup is a normal held lookup unit, and the manifest lists it as a held reference. The mapping review matches it by exact name, or creates it. A test proves both.
- **Records.** The manifest field `lookupSources` lists each such lookup with its origin. Two reason codes are new: `lookup:rating-missing` and `lookup:rating-ambiguous`.
- **Review fixes.** A change of the cut or a download keeps the picks of the read. The rating file reader skips spaces at the start of a cell and drops a row with an empty first cell, as the engine does. With no ratings, the plan says that Assist found none, and that SchemeServe lists only the ratings of the schemes of the signed-in account. Only the newest choice of rating files counts, and a clear of Lookups drops the files.
- **Limits.** Assist reads only the live ratings. It does not read the drafts, or the ratings that Core marks with `DeletedById`. Each origin shows after the name of a lookup on the lookups card.

**Description:** Nic found this on 2026-12-04. Two imports did not hold a lookup that only a rating uses. Quoting on the target then failed, because the lookup did not exist. The export reads only the lookups that the question set or the rules name (`lookupIdsToRead`). A rating names a lookup by its name (`displayName`), and the bundle does not hold ratings (slice 12 adds them). This task adds four sources of lookups to the export:

1. With the Lookups kind, the export reads the ratings of the scheme and each rating by id. A pure module finds each lookup name that a condition or an action reads.
2. The person can drop a rating CSV file on the Export screen. The browser reads it and gives it to the same module. Assist does not keep the file and does not send it.
3. The person can pick lookups of the account by hand.
4. Code resolves each name against the lookup list of the account. A resolved lookup goes in the bundle as a normal lookup unit.

A name with no match, or with more than one match, goes in `unmoved` with the reason. A failed read of the ratings does not stop the export. The plan and the bundle say that the bundle can miss rating lookups.

**Acceptance criteria:**
- [ ] A lookup that only a rating names is a held lookup unit of the bundle.
- [ ] A lookup that the set, a rule, and a rating name is one unit.
- [ ] A name that no lookup of the account has, or that more than one lookup has, is in `unmoved` with the reason.
- [ ] A failed read of the ratings shows on the plan, and the bundle says that it can miss rating lookups.
- [ ] A dropped rating CSV file adds the lookups that it names.
- [ ] A lookup that the person picks is in the bundle.
- [ ] The lookups card names the source of each lookup: set, rule, rating, or picked.
- [ ] `summary.md` says which lookups came from a rating or a pick.
- [ ] An export with the Lookups kind and no lookup says why the count is 0.
- [ ] Import matches or creates a lookup that no unit of the bundle names.

**Verification:**
- [ ] Tests: `rating-lookups.test.ts`, the client test of the ratings reads, and the export tests.
- [ ] Manual check: Nic exports scheme 10790 on labs with Lookups. "Agent Commissions" is in the bundle.

**Dependencies:** None.
**Files likely touched:** `src/domain/bundle/rating-lookups.ts` (new), `src/client/ratings.ts` (new), `src/domain/bundle/scheme.ts`, `src/domain/bundle/summary.ts`, `src/ui/bundle/useExport.ts`, `src/ui/bundle/ExportPanel.tsx`, tests.
**Estimated scope:** M.

#### Task 18: Add pages to an existing scheme

Status: done, on `main`. Branch `feat/slice-10-t18-add-pages`, commits 9f825994 (failing tests) and 3a382123 (feature). Review fixes: d21ee3a6 (failing tests) and 949edcc9 (fix). Nic must still check these by hand:

- Import the bundle of his scheme into the existing dev scheme, with the dummy lookups. The proposal must show one step "Add 2 pages to the question set of scheme N", then Publish. Turn Publish on.
- After the run, the 2 missing pages must be on the target, and the other pages must not change.
- When a question name clashes, the section New pages must show a field for the new name. The name must stay after a reload.

Known limits:

- One step adds all the new pages, not one step for each page. One save replaces the whole set, so one step keeps the save atomic, and the check before the save compares one set.
- Assist uses the saved set of the proposal as the basis. When someone changes the saved set after the proposal, the step stops. The person must build the proposal again.
- A rule that tests a question of a new page runs after Publish only when Publish is on. When Publish is off, the rule runs after the save, and it tests a page that is not live.
- A page names a risk group by name. Assist checks the name against the risk groups of the saved set of the target. It does not map a renamed risk group.
- An empty list of risk groups in the saved read always blocks. Core refuses a set without Main, so an empty list means that the user cannot read them.
- When someone else edits a page that Assist saved, between the save and Publish, Publish releases that edit too. The check before Publish compares only the pages that are not from this import (review O4).
- A page that does not run does not count as added. Its names, its new names, and its step order do not apply. A rule that tests one of its questions gets the left-out-page warning.
- When the import map names a page as added, and the saved set does not have it, Assist adds the page again. The step says so.

**Description:** Nic imported a scheme into a new scheme. The import left out 2 pages, because old questions named lookups that the source scheme did not have. He then imported the bundle again into the existing scheme, with dummy lookups. The plan left out every page, because an import into an existing scheme does not change its question set (Task 4, `import-plan.ts:671`). Nic decided on 2026-12-21 that an import into an existing scheme can add the pages that the target does not have. See the spec, "Add pages to an existing scheme".

Facts from Core and Assist:

- The save is `POST /questionsets/scheme/{id}/`. It takes `questionPages`, `pageTriggers`, and `riskGroups`, and it replaces the whole saved set (`QSA/Controllers/QuestionSetsController.cs:164-184`, `import-set.ts`). Publish takes no body and publishes the saved set (`QuestionSetsController.cs:192-221`).
- `target-read.ts` reads the published and the saved set of the target.
- The read gives empty risk groups to a user who is not a master user of the owning account (`domain/question-set/types.ts`, the note on `QuestionSet`). A save of the whole set from such a read removes the risk groups of the target.

**Acceptance criteria:**
- [x] In existing mode, a page unit is new when the saved set of the target has no page with the same `questionPageId`. Each new page gets an "Add page" step. A page that the target has stays left out with the existing reason.
- [x] The save body is the saved set of the target, as read, with each new page added. A new page goes after the nearest earlier page of the bundle that the target has. When no earlier page is on the target, it goes before the first page of the target. Each page of the target is in the body with no change.
- [x] The body also holds each page trigger of the bundle whose `pageName` is a new page. The page triggers of the target do not change.
- [x] Assist remaps the ids in a new page and its page triggers as for a new scheme. It creates or matches the lookups and templates. It maps the risk groups through the risk-group map. A page that names a risk group with no target is blocked with the reason. Assist adds no risk group to the body.
- [x] When the saved set of the target differs from its published set, the step is blocked. The reason says that the target has edits that are not published, and that a person must publish or discard them first.
- [x] The step is blocked with the reason when the user cannot read the risk groups (`settings-access.ts`). It is also blocked when the read of the saved set has no risk groups and the published set has risk groups. Assist never saves a set that would remove a risk group.
- [x] A question of a new page can have a name that the target set has. For each such question, the proposal gives a field for a new name. The page is blocked until each such question has a new name. A new name must be a valid question name, and must not be in the target set or in another new page. The choice stays after a reload, in the import map.
- [x] A new name changes the question, and each reference to it in the new pages and in their page triggers. A rule of the same import that tests the old name of the bundle question uses the new name. A rating of the same import that names the old name uses the new name, or its post is blocked with the reason.
- [x] A new page or its page trigger can name a question that is not on that page. Each such name must be in the result set. Otherwise the page is blocked with the names.
- [x] A rule of the same import that tests a question of a new page needs no question-name choice. Its step runs after Publish.
- [x] Just before the save, the step reads the saved set of the target again. When it differs from the set of the proposal, the step stops and writes nothing.
- [x] Publish follows the save. The person can leave out Publish. The proposal then says that the new pages are saved and not live.
- [x] The read-back checks that each page of the target has no change, and that each new page is present. After Publish, it checks that the published set equals the saved set.
- [x] The import map records each added page, so a resumed run does not add it again.
- [x] An existing-mode import with no new page has no "Add page" step and no Publish, as before.

**Verification:**
- [x] Tests: the plan tests in existing mode, the save body, the rename, and the blocks above. A step test with a fake API.
- [x] `pnpm test`, `pnpm build`.
- [ ] Manual check: Nic imports the bundle of his scheme into the existing dev scheme, with the dummy lookups. After Publish, the 2 missing pages are on the target. The other pages do not change.

**Dependencies:** Tasks 4, 5, 6, and 16.
**Files likely touched:** `src/domain/bundle/import-plan.ts`, `src/domain/bundle/import-set.ts`, a new pure module for the added pages, `src/domain/bundle/question-map.ts`, `src/domain/bundle/import-map.ts`, `src/ui/bundle/import-steps.ts`, `src/ui/bundle/target-read.ts`, `src/ui/bundle/ImportProposal.tsx`, tests.
**Estimated scope:** L.

### Checkpoint: Complete
- [ ] Every success criterion of the spec is met.
- [ ] Tests pass offline. No test calls SchemeServe.

## Found in the probes

Nic's decision of 2026-12-04: nobody runs the probes in Postman. ss-query sends GET requests only, so an agent cannot run them either.

- Probe 1 (rule parameter PATCH): not run. The Core source shows that it fails. Task 8 is blocked on R2.
- Probe 2 (`/enabled`): not run. It only proves R2, which the source already shows.
- Probe 3 (upload, then `fromfile`): replaced by Nic's first UI use of Task 10 on a dev test scheme. Task 10 builds the checks of the probe sheet into the step.
- Probe 4 (endorsement PATCH): replaced by Nic's first UI use of Task 9 on a dev test scheme. Core writes the row (`EndorsementLibsData.cs:67-71`).

The probe sheet stays in `slice-10-probes.md` as the record of what each route should do.

## Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| The rule PATCH path form fails on Core. | High for Task 8 | Probe 1 first. If it fails, Replace waits for R2, and Task 8 becomes a Core request. |
| FileUploadsApi refuses a JSON file. | High for Task 10 | Probe 3 first. If it fails, Part B becomes a Core request. |
| Two equal rules on the target. | Medium | Pair one to one in priority order, and show each pair. |
| The rule read on a large target scheme is slow. | Medium | The list route for all rules. The re-read by id only for matched rules. The Core request for a bulk rule read. |
| `import-plan.ts` and `import-steps.ts` grow further. | Medium | New logic in new pure modules. The review checks the size of each change to these two files. |

## Fixes from Nic's UI checks

- **The note under "Build the proposal"** (2026-12-04). A batch file was not loaded, so the button was off. But the note named only the mappings. The note now gives the reason first. It names the files that are not loaded, or the target scheme that is not chosen or still in its read.
- **An endorsement create that SchemeServe refuses** (2026-12-04). An import stopped at the endorsement step, because a held endorsement had an empty body. Core requires title, body, and identifier (`EndorsementsApi/Models/EndorsementLibs.cs:45-57`). The plan now blocks such an endorsement before `Confirm` (`endorsement-create-check.ts`). The person can leave it out, and the rules that need it are then left out too.

## Known limits after the build

- **Question-name choices on a map-file merge.** The stored choice wins with no note (Task 16).
- **A rule that differs only in priority is "similar".** The default for it is Add, not Skip. Nic keeps this on 2026-12-04.
- **Risk-group tokens on the first import into a new scheme.** The template step comes before Publish, which creates the risk groups. So each such token gets a warning, and the file goes with no change (Task 14).
- **An insurer for a left-out unit.** Assist can create an insurer for an endorsement or template that a dependency leaves out. The proposal shows it (Tasks 4 and 12).
- **Test coverage.** No panel test covers template picks, risk-group choices, and endorsement matches in one import.
- **Replace.** Task 8 waits for Core R2.
- **A rating that names a lookup by its id.** After import, the rating still holds the source id of the lookup. Slice 12 must change that id to the target id when it copies the ratings (Task 17).

## Open questions

None. Nic answered both on 2026-12-04:

1. The import map saves the question-name choices, so that a later batch does not ask again. See Task 16.
2. A rule that differs from a target rule only in priority stays "similar", with Add as the default.
