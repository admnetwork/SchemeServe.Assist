---
type: Reference
title: "Slice 17: Faster export and import"
description: The idea for a slice that makes a long scheme export and import faster and safer. It has the measured causes, the reason that the streaming of model calls does not help, the options, and the questions before the spec.
tags: [idea, export, import, performance, rate-limit]
timestamp: 2026-12-24T00:00:00Z
---

# Slice 17: Faster export and import

Status: idea. Nic asked for this stub on 2026-12-24. It has no spec and no plan yet.

## The streaming change does not touch this

Slice 11 Task 36 streams each model call between the browser, the Worker, and Workers AI.
Export and import call no model. The browser calls SchemeServe directly, and the Worker is not in that path.
So the streaming cannot break export or import, and it cannot make them faster.

The time has a different cause. A model call was one long call. An export is many short calls with a wait after each one.

One idea does carry over: do not accept a limit that nobody measured. The pause of 1 second is such a limit.

## What makes it slow

| Cause | Evidence |
|---|---|
| The export reads each rule by id, one at a time, with a pause of 1 second. | `src/client/retry.ts:14`, `src/ui/bundle/useExport.ts`. For 1,555 rules, the pauses alone take about 26 minutes. |
| It must read by id, because the rules list also returns deleted conditions and actions with no marker. | [R9](/docs/core-issues/r9-rules-list-deleted-children.md). Nic has not raised it yet. |
| SchemeServe returned 429 when the export read four rules at a time. | [Slice 7 plan](/docs/specs/doing/slice-7-scheme-export-import-plan.md), "Found in use, 2026-11-27". |
| The pause of 1 second comes from the experiment. Nobody measured a shorter one. | The same section. |
| The export reads historic rules in full, and leaves them out later. | On scheme 15272, 869 of 1,555 rules are under insurers that are not on the scheme. |
| A rule read that fails after its retries ends the export. The rules that it read are lost. | The rules loop in `useExport.ts` returns `failed` and keeps nothing. |
| The import waits 1 second after each create. | `WRITE_PAUSE_MS` in `src/ui/bundle/useImportRun.ts:33`. Core has no active route that creates many rules in one call. |

The import already continues from its map after a stop. The export has no such record.

## Options

Assist can do the first four alone.

1. **Skip the historic rules before the read.** The list gives the insurer of each rule. Assist reads a historic rule by id only when the person puts it back. On scheme 15272, Assist then makes less than half of the rule reads.
2. **Continue a stopped export.** Keep the rules that were read, and go on from the next one. A rule that changed after the first part needs a check. Rules are scheme configuration, so browser storage is permitted.
3. **Find the real rate.** Start with a short pause, and make it longer only after a 429. The queue already makes it longer. It never makes it shorter.
4. **Show the time that remains.** The page shows a count today.
5. **R9 in Core.** The list leaves out deleted children. One call then replaces all the reads by id. This is the largest gain for the smallest Core change: one line in each of two queries, and a filter in a third.
6. **A route in Core that creates many rules.** `RulesController.cs` holds one, `POST /rules/list`, but it is commented out. A write of many rules needs a clear answer for each rule, or a lost reply leaves an unknown state.

Suggested order: 1, 2, and 3 in Assist, and R9 with the Core team at the same time.

## Limits for the design

- Only a read gets a retry. A write is never sent again without a check of the result.
- A faster read must not slow SchemeServe for the people who use it. A 429 always wins.
- The bundle must still account for each rule, also for a rule that Assist did not read.
- The browser makes each SchemeServe call. A copy that runs on the Worker would break that rule, so it is not an option here.

## Questions before the spec

1. Which part hurt most: the export, the import, or one large lookup? How long did it take, and on which environment?
2. What sends the 429, and what is its limit? A search of the Core source found no rate limiter, so it can come from a layer in front of Core. The infrastructure team can answer this.
3. May R9 go to the Core team now?
4. Is a continued export acceptable when a rule changed between the two parts, if Assist names that rule?
5. Do large lookup files reach a time limit of the network on `POST /datalookups/fromfile`? Nobody measured this. Nic's first import of a large lookup is still an open check in slice 10.

## First step

One timed export of one large scheme on labs, by Nic. It gives the minutes for the rules, for the lookups, and for the waits after a 429. That shows which option comes first.
