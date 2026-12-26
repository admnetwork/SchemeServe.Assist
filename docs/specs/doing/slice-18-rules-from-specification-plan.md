---
type: Guide
title: "Plan: Slice 18, rules, warnings, and endorsements from a specification"
description: Ordered tasks for slice 18 in five phases. Prove the rule engine on dev, build the referral and decline rules, then the endorsements, then the warnings, and prove the quality with E4.
tags: [plan, slice-18, build, specification, rules, endorsements]
timestamp: 2026-12-26T00:00:00Z
cardLabel: S18
---

# Plan: Slice 18, rules, warnings, and endorsements from a specification

Status: approved by Nic, 2026-12-26. Spec: [Slice 18](slice-18-rules-from-specification.md).
The faster build of slice 11 is on `main` since 2026-12-26, so this plan can start.

- [Phase 1: Facts and an honest page](#phase-1-facts-and-an-honest-page)
- [Phase 2: Referral and decline rules](#phase-2-referral-and-decline-rules)
- [Phase 3: Endorsements](#phase-3-endorsements)
- [Phase 4: Warnings](#phase-4-warnings)
- [Phase 5: Quality and hand over](#phase-5-quality-and-hand-over)

## Phase 1: Facts and an honest page

### Task 1: Record how the rule engine works

Write `docs/rule-engine.md` from the table of the spec. Change the readings `ALL_CONDITIONS` and `MULTI_ROW_READINGS` in `src/domain/rules/readings.ts`. The rule test then gives a result when only some properties match.

- [x] Each fact names its class and the version of the package. No decompiled code is in the repo.
- [x] A rule with two conditions fires in the rule test only when one property matches both.
- [x] The rule test still shows "not evaluated" for a table with no key column when the readings differ.

**Dependencies:** none. **Size:** M.

### Task 2: Say what Assist does not build yet

The plan page of a build names the parts that Assist cannot build, with counts, such as "Referral rules: 22 rows, not built yet". They come first in the list. The text "make the plan again" goes away for them.

- [x] The test specification shows referral rules, decline rules, warnings, and endorsements by name.
- [x] Sections that need no build, such as "Purpose", are apart from these and start closed.

**Dependencies:** none. **Size:** S.

### Task 3: Prove the engine on dev

An agent writes a Postman collection. Nic runs it on dev on a small test scheme with a property table. The scheme has no ratings, so the test reads the reasons of the referrals. The property table is a multi-page question with a key column, because the engine adds an endorsement to one property only there.

- [ ] One of three properties matches. The case refers one time, and the reason names that property.
- [ ] Two conditions match different properties. The case does not refer.
- [ ] Two conditions, one on a hidden question of the first property. The result shows if the engine picks the wrong property.
- [ ] `Table Row Count` and `Table Column Total` give the correct numbers.
- [ ] The test value "Grade II*" matches. The operator `Contained_In_List` matches one of two answers.
- [ ] A rule with insurer 0 adds an endorsement of insurer 0 to one property. A second quote with another answer takes it off again.
- [ ] An "Always Run" rule with "Remove Endorsement" takes off an endorsement that is on one property.
- [ ] An extra question with two conditions and a "less than" test shows and hides correctly.

**Dependencies:** none. **Size:** M.

### Checkpoint 1

- [ ] Nic saves the results in `inputs/`. The agent corrects the spec where a result differs.
- [x] Nic answers the questions about endorsements (2026-12-26). The approver of the answer key is still open.

## Phase 2: Referral and decline rules

### Task 4: Find the units

`units.ts` gives one unit for each table row and each note, with its section and its text.

- [x] The test specification gives all 22 referral rows, 12 decline rows, 6 warnings, and 20 endorsement rows.
- [x] The notes of questions P8, P10, P18, P19, P23, and P26 are units.
- [x] Each unit has one id that stays the same for the same text.

**Dependencies:** none. **Size:** M.

### Task 5: The rule result and its checks

`result.ts` holds the shape of a result and refuses each fault of the spec. `record.ts` makes the rule record of the bundle.

- [ ] Code refuses an unknown question, an unknown answer, a number test on a text question, and an empty value.
- [ ] A "less than" test on a number gets a second condition, so that an empty answer does not fire it.
- [ ] "Any of six declarations" gives six rules in one item.
- [ ] `parseRules` and `words.ts` read each record with no problem.

**Dependencies:** Task 3. **Size:** L. Split it if the record needs more than one session.

### Task 6: The match call

`build-rules.ts` sends a group of units with the questions of the build. Calls run at the same time, as the section calls of slice 11 do. Faults go back one time.

- [ ] Each unit of a call has exactly one result. A missing unit runs again.
- [ ] The call streams, and has no limit on tokens or effort.
- [ ] A stop, a failure, and "Run again" work as in slice 11.

Notes from Task 4:

- The call must send `sectionTitle` with each unit. A numbered rule can look like a title, and its first words are then only in the title.
- A table of a PDF has no columns in the text. So its rows are not single units, and one unit can hold many rules.
- Code does not place each heading. "Unacceptable risks", "Clauses", and "Knock-out rules" stay in the normal list of the plan page. The match call must read their units too.
- A specification with no numbers and no "#" in its headings is one section, "Start". The plan page then names no part, but the units are complete.

**Dependencies:** Tasks 4 and 5. **Size:** L.

### Task 7: Compare the units

`compare.ts` finds units that disagree and units that are the same.

- [ ] R3 and DCL4 need a decision.
- [ ] The note of P8 and rule R8 show as one item with two sources. The decline over 75% stays as its own item.
- [ ] Two referrals never have the same reason.

**Dependencies:** Task 5. **Size:** M.

### Task 8: The review

`RulesReview.tsx` shows the list, with the decisions first.

- [ ] Each item shows the rule in words, the quote, and the state.
- [ ] The person can accept, leave out, set back, change the insurer, and choose for a conflict.
- [ ] A missing question opens the suggestion of slice 11 Task 34.
- [ ] The counts add up at all times.

**Dependencies:** Tasks 6 and 7. **Size:** L.

### Task 9: Rules in the built bundle

`built-bundle.ts` holds the rules that the person accepted. The import writes them.

- [ ] The import proposal shows each rule in words before `Confirm`.
- [ ] An open decision blocks the hand over and says which one.
- [ ] A bundle with no rules stays the same as today.

**Dependencies:** Tasks 5 and 8. **Size:** M.

### Checkpoint 2: Nic tests

- [ ] Nic builds the test specification and imports it on dev.
- [ ] Nic makes a quote for T5, T6, T7, and T9. Each one refers or declines with the correct reason.

## Phase 3: Endorsements

### Task 10: Read the endorsements

Each row of section 8 becomes an endorsement record, with its identifier, title, and text.

- [ ] All 10 are in the bundle. Each summary has the mark "Wording needed".
- [ ] Code refuses an identifier with "," or "/", or with more than 25 characters.

**Dependencies:** Task 4. **Size:** M.

### Task 11: The endorsement rules

Each trigger of section 8.1 becomes a rule that adds the endorsement. One earlier rule removes them.

- [ ] The check `include-without-remove` of slice 3 finds no problem.
- [ ] The rule that removes does not name an endorsement that only a person adds.
- [ ] Each trigger that says "accepted" or "restricted" asks the person.
- [ ] The import writes the endorsements before the rules.

**Dependencies:** Tasks 9 and 10. **Size:** M.

### Checkpoint 3: Nic tests

- [ ] T3, T4, and T12 give the correct endorsements on the correct properties.

## Phase 4: Warnings

### Task 12: Triggers with "less than" and two conditions

- [ ] `spec-conditions.ts` builds "less than", and a trigger with two or more conditions.
- [ ] An empty year of build does not show the warning.
- [ ] The conditions of slice 11 give the same result as before.

**Dependencies:** Task 3. **Size:** M.

### Task 13: The extra questions

Each warning becomes a required question with its trigger, on the page or in the table of the answer that starts it.

- [ ] All six warnings of the test specification are built.
- [ ] The question is a text box for details and a tick for a confirmation. The person can change it.
- [ ] The compare of slice 11 does not call these questions invented.

**Dependencies:** Tasks 6, 8, and 12. **Size:** M.

### Checkpoint 4: Nic tests

- [ ] Each warning shows on a quote on dev. The broker answers it and continues.

## Phase 5: Quality and hand over

### Task 14: The answer key and the score of E4

Draft the key during Phase 2, so that the review by the underwriter does not hold the end.

- [ ] An underwriter approves the key, with name and date.
- [ ] The score gives complete, correct, invented, and dropped items, each on its own.
- [ ] The worst of three runs passes the marks that the underwriter set before the runs.

**Dependencies:** Tasks 6, 10, and 13. **Size:** L.

### Task 15: The rules for the rating generator

Give slice 12 part B the list of accepted rules, with their questions and limits.

- [ ] The spec of slice 12 part B names this list as an input.
- [ ] The list has no text that the person did not accept.

**Dependencies:** Task 9. **Size:** S.

### Task 16: Documents

- [ ] The spec, `docs/rewrite-brief.md`, `docs/index.md`, and `docs/model-results.md` are correct.
- [ ] A specification for a second kind of product runs through the build one time. The result is in `docs/model-results.md`.

**Dependencies:** all. **Size:** S.

### Checkpoint 5: Complete

- [ ] Each success criterion of the spec is met, or Nic recorded why not.

## What can run at the same time

- Tasks 1, 2, 3, and 4 do not depend on each other.
- After Task 3, Task 12 can run beside Phase 2.
- After Task 4, Task 10 can run beside Tasks 5 to 9.
