---
type: Reference
title: "R2: Rule PATCH does not save the rule row, and rules cannot be deleted"
description: A Core request. Since 220c49b84 on 2026-12-18, PATCH /rules/{id} saves the rule row on every environment. A patch still cannot change a parameter value. DELETE /rules/{id} always gives 404.
tags: [api, reference]
timestamp: 2026-12-21T00:00:00Z
---

# R2: Rule PATCH does not save the rule row, and rules cannot be deleted

Status: item 1 is done. Items 2 to 4 are open.

Neil merged PR #638 (SCH-8237, "Fix patch endpoint") to master as `220c49b84` on 2026-12-18. The commit adds the row write to `RulesData.Update` (`RA/DAL/RulesData.cs:79`). Live took the tip of master at 15:00 on 2026-12-18. Dev, labs, and beta also run master (Nic, 2026-12-21). The commit changes no other part of R2. The [Rewrite Brief](/docs/rewrite-brief.md#requests-for-core) holds the first form of this request.

## Problem

1. `PATCH /rules/{id}` applies the patch to the rule. Then `RulesData.Update` builds the row object of the rule and never writes it. It writes only the conditions, the actions, and their parameters that the rule already has. So a patch of `Enabled`, `Priority`, `InsurerId`, `CaseRecordStatus`, or `CaseRecordType` does not save. The response is the rule read again, so the caller can see that nothing changed only if it compares the values.
2. `DELETE /rules/{id}` is overridden to return 404. No route deletes or switches off a rule.
3. A patch cannot change a parameter value of a condition or an action. The read gives `Parameters` as a lazy query, not a list (`RA/DAL/RulesData.cs:257-265`). So a replace at `/conditions/{i}/parameters/{j}/value` cannot use an index. The save runs the query again and makes new objects (`RulesData.cs:67-78`, `:197-212`), so a change to the old objects is lost. A replace of the whole list cannot carry `parameterValueId`, because `ParameterValueInput` has no such field (`RA/Models/ParameterValue.cs:22`). The patch check refuses a field that the input model does not have (`BaseApi/Extensions/JsonPatchDocumentExtension.cs:88-160`). Slice 10 Task 8 found this on 2026-12-04. Slice 15 found it again on 2026-12-16.

A patch can change the `testValue` of an existing condition (`RulesData.cs:179-186`). It cannot change a parameter value. It cannot add or delete a condition or an action.

## Evidence

Core at commit `247c7db`, master, 2026-11-24. Nic pulled Core on 2026-11-26, and each line below is the same at `e4dafc793`. `RA` is `SchemeServe.RulesApi`.

| File and line | What it shows |
|---|---|
| `RA/Controllers/RulesController.cs:105` | The `Patch` override is commented out, so the base `CrudController.Patch` runs. |
| `SchemeServe.BaseApi/Controllers/CrudController.cs:188-189` | `PATCH {id}` calls the service `Update`. |
| `RA/BLL/RulesService.cs:71-75` | `Update` applies the patch, then calls `_data.Update`. |
| `RA/DAL/RulesData.cs:67-78` | `Update` makes `dbo` from the rule, then updates only the actions and the conditions. It never calls `db.Update(dbo, …)`. |
| `RA/DAL/RulesDb.cs:67` | The row update that `Update` does not call. |
| `RA/DAL/RulesData.cs:179-195` | `UpdateCondition` and `UpdateAction` update existing rows only. |
| `RA/Controllers/RulesController.cs:110-113` | `Delete` returns `NotFound()`. |
| `RA/DAL/RulesData.cs:82` | `Undelete` calls itself. Its route also returns 404 (`RulesController.cs:115-118`), so no request reaches it today. |

No call on dev checks the fix yet. A check: patch `/enabled` to false on a dev rule, then read the rule. The [slice 10 probes](/docs/specs/doing/slice-10-probes.md) hold this check.

## Proposed change

1. Done in `220c49b84`. In `RulesData.Update`, write the row: `await this.db.Update(dbo, user)`.
2. Drop the `Delete` override, so that the base route soft-deletes the rule. Or give a working disable through item 1.
3. Fix `Undelete` to call `this.db.Undelete`.
4. Give `Parameters` as a list on the read, and keep `parameterValueId` on the save. Or accept `parameterValueId` in `ParameterValueInput`. Then a patch can change a parameter value of an existing condition or action.

The Core team chooses the change.

## Effect on Assist

- Ben's request of 2026-11-26: "copy, mass edit, move, or disable this selection of rules". Item 1 makes disable, reorder, and move possible through a patch of the rule row. Delete needs item 2. A mass edit of parameter values needs item 4.
- Slice 10 Task 8, Replace a paired rule, waits for item 4.
- Slice 15 Task 16: a system id change rewrites the name parameters and the formulas of each rule that names the old system id. It waits for item 4. Until then, such a rule blocks the system id change.
- The rewrite brief's "Move a rule from one insurer to any insurer. Tidy rules. Reorder them."

## Related

- [Core requests](/docs/core-issues/README.md).
- [R3](/docs/core-issues/r3-rule-post-insurer-zero.md): a copy under any insurer.
