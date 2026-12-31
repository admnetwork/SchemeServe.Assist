---
type: Reference
title: "R9: Rules list returns deleted children"
description: A Core request stub. GET /rules returns deleted conditions, actions, and parameters with no marker, so the list queries must leave them out.
tags: [api, reference]
timestamp: 2026-12-04T00:00:00Z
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

## Cost to Assist

Assist cannot trust the conditions and actions in the list.
So Assist reads `GET /rules/{id}` for each rule where a deleted child can change the result.
The single read gives `RuleCondition` and `RuleAction` with `deletedById` and `deletedDate`.
Assist then keeps only the live children. A child with `deletedById` above 0 or a `deletedDate` is not live (`ss-assist-app/src/domain/rules/live-rule.ts`).

Two parts of Assist read rules by id:

1. **Scheme export.** The export reads the list once, then reads each rule by id, one at a time.
   See `ss-assist-app/src/jobs/export/useExport.ts:454-475`. The read by id is at line 467.
2. **The two document rules check.** The rules view finds the candidate pairs of the check "Two document rules that can both fire at one status".
   It reads each rule of a candidate pair by id, with at most 4 reads at one time.
   A pair passes only when the read by id shows that the deciding conditions are live.
   See `rulesToConfirm` in `ss-assist-app/src/domain/checks/rules/two-document-rules.ts:127` and `readRulesById` in `ss-assist-app/src/jobs/rules/useRules.ts:147-167`.

SchemeServe returns 429 on a burst of reads, so Assist cannot make all the reads at the same time.

Evidence from a dev session on 2026-12-03 (slice 2a, recording 01:35:27):

- The export of a scheme with 137 rules spent more than 3 minutes on the rules. SchemeServe applied rate limits during the reads.
- Some DOA schemes have about 2,000 rules.
- At the same rate, an export of 2,000 rules would spend more than 40 minutes on the rules. This is an estimate, not a measurement.

## Gain of a fix

With R9 on an environment, the list holds only live children. On that environment:

- The export reads all rules in one call to `GET /rules`. It makes no read by id.
  For 137 rules, the export makes 137 fewer calls. For a DOA scheme, it makes about 2,000 fewer calls.
- The two document rules check uses the list. It makes no read by id.
- The rate limits of the export rule reads stop.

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
When R9 ships on an environment, drop the reading for that environment and drop the risk from the slice 3 plan.
On that environment, Assist can also stop the reads by id of the export and of the two document rules check.

## Related

- [Core requests](/docs/core-issues/README.md) lists R1 to R10.
- [Plan: Slice 3, rules view and rule test](/docs/specs/done/slice-3-rules-view-plan.md), open question 1.
- [Spec: Slice 2a, feedback from user](/docs/specs/doing/slice-2a-feedback-from-user.md), section "Core request", is the source of the export evidence.
