---
type: Reference
title: "Slice 17: Faster export and import"
description: The idea for a slice that makes a long scheme export and import faster and safer. It has the measured causes, the direction from Nic, and the questions before the spec.
tags: [idea, export, import, performance, rate-limit]
timestamp: 2026-12-24T00:00:00Z
---

# Slice 17: Faster export and import

Status: idea. Nic asked for this stub and gave the direction on 2026-12-24. It has no spec and no plan yet.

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

## What Nic wants

Nic gave this direction on 2026-12-24. Another session picks up the slice.

### 1. The person chooses: read the old rules, or do not read them

The export asks this question before the read. It is a choice, not a fixed rule.

- **All rules.** Assist reads each rule, as it does today.
- **Current rules only.** Assist does not read a rule by id when its insurer is not on the scheme. The rules list gives the insurer. On scheme 15272, Assist then makes less than half of the rule reads.

The bundle lists each rule that Assist did not read, with the reason. The person can still ask for one of them later, and Assist then reads it.

### 2. Continue an export after a failure

Assist keeps the rules that it read, and goes on from the next one. Rules are scheme configuration, so browser storage is permitted. A rule that changed between the two parts needs a check.

**Test this on deployed dev, not on local dev.** The two sign-ins behave differently, so a local test proves nothing about a long run there:

| | Local dev | Deployed dev |
|---|---|---|
| Sign-in | The tool's own login | The `ss_access` cookie of SchemeServe |
| When the token expires | Assist refreshes it and sends the read again (`src/client/auth.ts`, `src/client/api.ts`). | Assist cannot refresh it. It reads the cookie again. With no new token in the cookie, the session ends, and the export ends with it (`src/client/cookie-session.ts:9-11`, `src/client/api.ts:226-231`). |

So a long export can pass on local dev and stop on deployed dev. This comes from the code. Nobody saw it in a run yet. The continue function must therefore also work after a new sign-in by the same user.

### 3. Find the fastest safe pace

Start with a short pause, and make it longer only after a 429. A test on dev measures it. The queue already makes the pause longer. It never makes it shorter.

The import waits 1 second after each create for the same reason. A 429 on a write is a different case: Assist never sends a write again without a check of the result. So measure the pace of reads first.

### 4. Import only the difference

Nic often has a scheme that is almost right. Today Nic deletes it and imports everything again, which wastes the time. The import must see what the target scheme already has, and write only the difference. If many people use Assist, this is also the best way to keep a copy of a scheme up to date.

**What Assist has today** (slice 10, "Into an existing scheme"):

- It matches rules by content, because a rule has no name in Core. A rule that is equal is skipped by default. A similar rule is added by default, and a new rule is added (`src/domain/bundle/rule-match.ts`).
- It matches endorsements, lookups, and templates by name.
- It adds the pages that the target does not have.

**What is missing:**

- It does not change a page or a question that the target already has. So an almost right question set stays almost right.
- It does not replace a similar rule. Replace waited for Core [R2](/docs/core-issues/r2-rule-patch-skips-row.md). Core now saves the row of a rule, but it still cannot change a parameter value or delete a rule.
- The check itself is slow. Assist reads by id each target rule that a match names, because of R9. A scheme that is almost the same has a match for almost each rule.
- The person sees no short summary of the difference before the import: what is equal, changed, new, and only on the target.

**What the experiment had.** Its `docs/scheme-copy.md`, "Update rules on an existing scheme", did this for rules only:

- It showed the matching rules, the missing rules, and the extra rules of the target.
- The person selected what to create and what to switch off, before any write.
- It created and checked the missing rules first. Only then did it switch off the extra rules. If a create failed, it switched off nothing.
- It read each rule again to prove that the rule was off.

Its `public/compare.js` compares two question sets. Carry over the design, not the code.

### Smaller additions

- Show the time that remains. The page shows a count today.

## What Core can do

1. **R9: leave deleted children out of the list.** One call then replaces all the reads by id. The export and the check of the difference both gain. The change is small. Two queries need one line each, and a third query needs a filter.
2. **The open items of R2.** With them, Assist can replace a changed rule in place.
3. **A route that creates many rules.** `RulesController.cs` holds one, `POST /rules/list`, but it is commented out. A write of many rules needs a clear answer for each rule, or a lost reply leaves an unknown state.

## Suggested order

1. The choice of the old rules, and the export that continues.
2. The measured pace.
3. The import of the difference. It is the largest part, and it can become its own slice.

## Limits for the design

- Only a read gets a retry. A write is never sent again without a check of the result.
- A faster read must not slow SchemeServe for the people who use it. A 429 always wins.
- The bundle must still account for each rule, also for a rule that Assist did not read.
- The browser makes each SchemeServe call. A copy that runs on the Worker would break that rule, so it is not an option here.

## Questions before the spec

1. What is an old rule? The first proposal is a rule of an insurer that is not on the scheme. Does a disabled rule count too?
2. What happens to a rule that is only on the target? The import can report it, or the person can switch it off, as in the experiment. Core has no route that deletes a rule. A patch of `enabled` must save since 2026-12-18 (R2). Nobody checked it on dev yet.
3. For a changed question or page: does the import change it on the target, or only show the difference? Slice 10 does not change them, so this needs a new decision.
4. Is a continued export acceptable when a rule changed between the two parts, if Assist names that rule?
5. What sends the 429, and what is its limit? A search of the Core source found no rate limiter, so it can come from a layer in front of Core. The infrastructure team can answer this.
6. May R9 go to the Core team now?
7. Do large lookup files reach a time limit of the network on `POST /datalookups/fromfile`? On 2026-12-31, the route gave a 500 on dev for each of three lookups of 1.77 to 2.55 million rows ([R28](/docs/core-issues/r28-large-lookup-fromfile-500.md)). Nobody knows the cause yet. Import does not use the route now ([slice 19 Task 28](/docs/specs/doing/slice-19-v1-design-match-plan.md)).

## First step

One timed export of one large scheme on deployed dev, by Nic. It gives the minutes for the rules, for the lookups, and for the waits after a 429. It also shows if the session lasts for the whole export.
