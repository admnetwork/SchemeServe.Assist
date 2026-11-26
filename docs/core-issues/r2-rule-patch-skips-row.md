---
type: Reference
title: "R2: Rule PATCH does not save the rule row, and rules cannot be deleted"
description: A Core request. PATCH /rules/{id} builds the rule row and never writes it, so a disable, a reorder, or a change of insurer, status, or record type does not save. DELETE /rules/{id} always gives 404.
tags: [api, reference]
timestamp: 2026-11-26T00:00:00Z
---

# R2: Rule PATCH does not save the rule row, and rules cannot be deleted

Status: stub. Nic has not raised it with the Core team yet. Nic can deploy a branch of the Rules API to dev and labs, so a fix can be checked there before it is merged. The [Rewrite Brief](/docs/rewrite-brief.md#requests-for-core) holds the first form of this request.

## Problem

1. `PATCH /rules/{id}` applies the patch to the rule. Then `RulesData.Update` builds the row object of the rule and never writes it. It writes only the conditions, the actions, and their parameters that the rule already has. So a patch of `Enabled`, `Priority`, `InsurerId`, `CaseRecordStatus`, or `CaseRecordType` does not save. The response is the rule read again, so the caller can see that nothing changed only if it compares the values.
2. `DELETE /rules/{id}` is overridden to return 404. No route deletes or switches off a rule.

A patch can change the values of the existing conditions, actions, and parameters. It cannot add or remove a condition or an action.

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

No call on dev checks this yet. A check: patch `/enabled` to false on a dev rule, then read the rule.

## Proposed change

1. In `RulesData.Update`, write the row: `await this.db.Update(dbo, user)`.
2. Remove the `Delete` override, so that the base route soft-deletes the rule. Or give a working disable through item 1.
3. Fix `Undelete` to call `this.db.Undelete`.

The Core team chooses the change.

## Effect on Assist

- Ben's request of 2026-11-26: "copy, mass edit, move, or disable this selection of rules". Disable, delete, reorder, and move need R2. A mass edit of condition and action values works today, one rule at a time, with a read-back for each.
- The rewrite brief's "Move a rule from one insurer to any insurer. Tidy rules. Reorder them."

## Related

- [Core requests](/docs/core-issues/README.md).
- [R3](/docs/core-issues/r3-rule-post-insurer-zero.md): a copy under any insurer.
