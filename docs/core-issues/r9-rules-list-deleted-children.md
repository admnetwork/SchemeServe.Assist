---
type: Reference
title: "R9: Rules list returns deleted children"
description: A Core request stub. GET /rules returns deleted conditions, actions, and parameters with no marker, so the list queries must leave them out.
tags: [api, reference]
timestamp: 2026-11-26T00:00:00Z
---

# R9: Rules list returns deleted children

Status: stub. Nic has not raised it with the Core team yet.

## Problem

`GET /rules` returns each rule with its conditions, actions, and parameters.
The route leaves out a deleted rule. It does not leave out a deleted condition, action, or parameter under a live rule.
The list item has no audit field, so the response gives no marker for a deleted child.
A client cannot tell a deleted condition from a live condition.

Query D on dev, scheme 71616, 2026-11-26, found 1 deleted condition under 1 live rule. It found no deleted action. Query D did not count deleted parameters.
See [Core Contract Questions](/docs/core-contract-questions.md), query D, D1 and D2.

## Evidence

Core at commit `247c7db`. `RA` is `SchemeServe.RulesApi`.

| File and line | What it shows |
|---|---|
| `RA/DAL/RulesDb.cs:154-158` | The rule query keeps rules with `DeletedById = 0`. With `showDeleted`, it keeps only the deleted rules. |
| `RA/DAL/RulesDb.cs:209-228` | The condition query selects `DeletedById` but filters only by rule id and type. |
| `RA/DAL/RulesDb.cs:247-266` | The action query has the same gap. |
| `RA/DAL/RulesDb.cs:280-288` | The parameter query filters only by object id and `Type`. |
| `RA/DAL/RulesData.cs:229-247` | `PopulateChildren` attaches every returned condition and action to its rule. |
| `RA/Models/RuleCondition.cs:71-79` | `RuleConditionListItem` has no audit field. Of the API types, only `RuleCondition` has the deleted fields. |

## Proposed change

Make the list queries leave out deleted children.
For conditions, add one line to the `WHERE` clause in `RA/DAL/RulesDb.cs:209-228`:

```sql
AND DeletedById = 0
```

Add the same line to the action query at `RA/DAL/RulesDb.cs:247-266`.
The parameter query at `:280-288` can filter its `Deleted` flag in the same way.

The Core team must decide one point: whether a request with `showDeleted` set keeps the deleted children.

## Effect on Assist

Until R9 ships, Assist shows the `NO_DELETED_MARKER` reading in `ss-assist-app/src/domain/rules/readings.ts`.
The reading tells the person that Assist cannot leave a deleted condition, action, or parameter out of a rule.
The rules view, the warn checks, and the rule test can show a deleted condition as live.
When R9 ships on an environment, remove the reading for that environment and drop the risk from the slice 3 plan.

## Related

- [Core requests](/docs/core-issues/README.md) lists R1 to R10.
- [Plan: Slice 3, rules view and rule test](/docs/specs/doing/slice-3-rules-view-plan.md), open question 1.
