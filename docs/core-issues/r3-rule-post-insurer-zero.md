---
type: Reference
title: "R3: Rule POST refuses insurer 0"
description: A Core request. POST /rules refuses InsurerId 0, the value of a rule under any insurer. The fix is written on a branch and not merged.
tags: [api, reference]
timestamp: 2026-11-26T00:00:00Z
---

# R3: Rule POST refuses insurer 0

Status: stub. Nic has not raised it with the Core team yet. The fix exists on a branch. The [Rewrite Brief](/docs/rewrite-brief.md#requests-for-core) holds the first form of this request.

## Problem

A rule under any insurer has `InsurerId` 0. `POST /rules` validates `InsurerId` with a range that starts at 1, so it refuses such a rule. A copy of a rule set through the API therefore fails for each rule under any insurer.

## Evidence

Core at commit `247c7db`, master, 2026-11-24. `RA` is `SchemeServe.RulesApi`.

| File and line | What it shows |
|---|---|
| `RA/Models/Rule.cs:24` | `[Range(1, double.MaxValue)] public int InsurerId` on `RuleBase`, which `RuleInput` uses. |
| Commit `cc6b06df4`, 2026-11-05, "[RulesApi] Fixed Rules Validation for InsurerId" | Changes the range to start at 0. It is on branch `origin/simon/fixed-Rules-validation`, and master does not contain it. |

## Proposed change

Merge branch `simon/fixed-Rules-validation` to master, and deploy it to dev, labs, beta, and live.

## Effect on Assist

- A copy of a rule set, or of one rule under any insurer, through `POST /rules`.
- Ben's request of 2026-11-26: copy and move a selection of rules.
- A move also needs [R2](/docs/core-issues/r2-rule-patch-skips-row.md) to switch off or delete the old rule.

## Related

- [Core requests](/docs/core-issues/README.md).
