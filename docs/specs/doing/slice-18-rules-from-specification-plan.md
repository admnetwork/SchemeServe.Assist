---
type: Guide
title: "Plan: Slice 18, rules, warnings, and endorsements from a specification"
description: Ordered tasks for slice 18 in five phases. Record how the rule engine works, build the referral and decline rules, then the endorsements, then the warnings, and prove the quality with E4.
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

## Where this stands

The branch `feat/build-join-all` joins the parts of the build. This list is from 2026-12-31.

Merged in this branch:

- `feat/slice-12-refer-cells` at `db219449`: the rules for the covers with no price, and for the cells that refer.
- `feat/slice-18-no-action` at `80a606c7`: the action of a text that gives none, and the left-out rules beside the import.
- `feat/build-documents-2` at `ba2b01ca`: the documents without the questions for the broker.
- `feat/slice-12-fixed-premiums` at `45e9fede`: the covers with one price for each policy, the percentages of other premiums, and the options that no rate table names. Later merges have `a48ff675`, `a8c18cac`, `5e5b4d0d`, `0831768a`, and `c124b7a2`: the person sees each word of a price that the rating does not use.
- `feat/slice-18-age-and-wording` at `03cd536d`: the rules on an age or a period, and the wording of an endorsement that the person types. The person can also write a question for the rules that need a fact.
- `feat/slice-19` at `2ec257f4`: the file viewer.
- `main` at `5a14a18c`, which has slice 19 with the rules view in `src/jobs/rules/`. An earlier merge, `962da35a`, has `4d2a11f3`. The live runs start from `47998f54`, which does not have this `main`.

Open:

- Nobody ran the full suite, the build, or e2e on this branch. The typecheck and the tests by name passed after the last merge. These tests include the guards that only the full suite runs.
- In a pair where one rule refers and the other one declines, the decline is first. Each button has the words and the section of its rule (`465fd11e`).
- A continued import never posts over a live rating that the import map does not name. The rating goes in a file, and the page gives the reason. When the newest live rating has the same content, Assist adds it to the import map.
- A person can accept two suggested questions that ask for the same fact in other words. The page only warns.
- The final review of `87b1495b` found nothing Critical or Required. Its three Optional points are done. One Nit stays: a cell of a rating that refers can also have a rule that declines the same cases. Assist then still makes the referral, and the case has the two rules.
- Nobody tried these rules and ratings in SchemeServe.

Next step: run the full gate one time. No merge is open.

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

### Task 3: Dropped, a test of the engine on dev

Nic dropped this task on 2026-12-26, and no task waits for it. Rules were built in the experiment and in Assist, and Ben and James looked at most of them and found no fault. The Wonderwriters find what is wrong when they use the rules in the app. That is the place to spend the time.

### Checkpoint 1

- [x] Nic answers the questions about endorsements (2026-12-26). The approver of the answer key is still open.

## Phase 2: Referral and decline rules

### Task 4: Find the units

`units.ts` gives one unit for each table row and each note, with its section and its text.

- [x] The test specification gives all 22 referral rows, 12 decline rows, 6 warnings, and 20 endorsement rows.
- [x] The notes of questions P8, P10, P18, P19, P23, and P26 are units.
- [x] Each unit has one id that stays the same for the same text.

In a specification with no headings, a model finds the sections, so a unit can differ between two builds. Do not save a unit id and read it in another build.

**Dependencies:** none. **Size:** M.

### Task 5: The rule result and its checks

`result.ts` holds the shape of a result and refuses each fault of the spec. `record.ts` makes the rule record of the bundle.

- [x] Code refuses an unknown question, an unknown answer, a number test on a text question, and an empty value.
- [x] A "less than" test on a number gets a second condition, so that an empty answer does not fire it.
- [x] "Any of six declarations" gives six rules in one item.
- [x] `parseRules` and `words.ts` read each record with no problem.

Notes for the later tasks:

- `untested` in a result holds what no question can test, such as an agreement or a missing question. Such a result has no fault, and Tasks 7 and 8a ask the person.
- When the specification gives no authority level, the result has none. `ruleItems` then takes the level that the person chose, so Task 8a must ask for it.
- Give `ruleItems` all units in one call, with the set that the bundle holds. The reasons are different only in one call, and the total of a column names the place of the column.
- Task 9 must call `withSchemeId` with the bundle id. Without it, the import finds no scheme for the rule.
- The priority of a rule is its place in the list, from 1. In Task 11, the rule that removes endorsements must come before all of them.
- `words.ts` got words for `Table Column Total`.

**Dependencies:** none. **Size:** L. Split it if the record needs more than one session.

### Task 6: The match call

`build-rules.ts` sends a group of units with the questions of the build. Calls run at the same time, as the section calls of slice 11 do. Faults go back one time.

- [x] Each unit of a call has exactly one entry in the reply. A missing unit runs again.
- [x] The call streams, and has no limit on tokens or effort.
- [x] A stop, a failure, and "Run again" work as in slice 11.

Notes from Task 4:

- The call must send `sectionTitle` with each unit. A numbered rule can look like a title, and its first words are then only in the title.
- A table of a PDF has no columns in the text. So its rows are not single units, and one unit can hold many rules.
- Code does not place each heading. "Unacceptable risks", "Clauses", and "Knock-out rules" stay in the normal list of the plan page. The match call must read their units too.
- A specification with no numbers and no "#" in its headings is one section, "Start". The plan page then names no part, but the units are complete.

Notes from the review of Task 5, for the prompt:

- "is-not A" on a property question is true when one property has another answer. So it cannot say "no property is A".
- A hidden question can keep an old answer. So the entry must also have the condition of the question that controls it.
- Write "is not A or B" as one condition with both answers.

How it works:

- `rules/match.ts` holds the state, `rules/match-reply.ts` the form of the call, and `match-run.ts` the calls. `useRuleMatch.ts` and the evaluation use `match-run.ts`. No view uses the hook yet.
- A group has at most 40 units and 6000 characters. These two numbers are our choice, and no run measured them.
- **A unit with more than one rule.** An entry has a list of results, and each result quotes its own words. An empty list says that the unit has no rule. A mark such as "more rules here" was not sufficient, because Task 7 needs both rules of the note of P8. Code cannot divide the text of a PDF safely, because a row can go on in the next line.
- For a unit with a result and more than one line, `openLines` has the lines that no quote touches. The model possibly left out a rule there. This is a sign for the review and not a fault, so it starts no new call. A unit of one line has no such sign.
- Code joins two entries for the same unit. It counts an entry for a unit that is not in the call, and does not use it.
- In the second call, the good results of a unit stay. A new result answers a wrong one of the same kind when their quotes touch, and it answers one only. A good result that comes back is not an answer. With another `untested`, it stays as one more result. A wrong result with no answer stays in `wrong`, the unit is "not built", and "Run again" sends it again.
- When the second call gives the same fault again, small last calls ask only these units. Each one has 5 units at most (`MAX_LAST_UNITS`).
- **A limit has its own field in the reply.** A condition has `number` or `answers`. With only a list of texts, in 11 replies of the saved runs, no limit had a plain number. No reply mixed good and bad numbers. The schema permitted an empty list. Code changes `number` to one text in `answers`, so old runs still read. No run of the model proved the new form yet.
- A fault for a number names the question, the test, and the numbers of the quote. The second call does not show the condition with no number, so that the model cannot copy it.
- When the calls end and the quote has exactly one number, the result gets `proposed`. The person must accept it. Code never builds it alone. A number that touches a sign, a letter, "thousand", "million", or a second group of digits gives no proposal.
- **A number that the text does not have.** `rules/quote-numbers.ts` compares each number of a condition with the numbers in the quote. It reads digits, numbers in words, and groups with a space, such as "10 000". When the quote has a number and none fits, the result gets `doubtful`, and the person must accept it. A whole number can differ by the one step that its test explains, such as "over 50" and "at least 51".
- A replay of the 11 saved rules runs compared 32 to 46 conditions in each run. It gave no question of this kind. In 7 to 13 of these conditions, the words also give the limit. No saved run has a wrong number, so only the unit tests prove that the check finds one.
- For a question about money, "5m" is 5 million only. For another question, it can also be 5 metres.
- **The limit of a whole number.** The words beside a number, such as "over" or "or more", say on which side the limit is. When the limit of the condition is different by one, `edge` has these words and the person must accept the number. An example is "at least 20" for "over 20". This check does not look at money and percentages, or at a number with other words beside it.
- **The wrong side of a limit.** "Decline over 20" with "at most 20" also needs an accept (`isOtherSide`), also for money and percentages. The words must refer or decline, and give a side with a word such as "over" or "under". Code does not ask when words such as "must", "accept", "no", or "unless" are there, because the text can then give the side to accept. A replay of the 11 saved runs gave no question of this kind.
- **Limits of this check.** It does not compare a quote with no number at all. When a quote has two numbers and the model changes one for the other, code finds no fault. It does not compare a date.
- One result that code cannot read does not remove the other results of its unit. The unit runs again. It is "not built" until a new result takes the place of each one.
- Each unit has the full text of `above` and `before`. A short form lost the line that reverses the rule, when a section has two lists.
- `shownWhen` gives a pattern, an empty answer, or another test as `cannot-write`. The prompt then asks for it in `untested`.
- The identifier of an endorsement must be in its unit, in the title of its section, or in the text above. For a trigger, it must be in the specification.
- The state holds what the model gave. So `matchedUnits` checks the same results again when the set changes, with no new call.

Since the merge of slice 11 Task 35, a build can start from a text in plain language. It finds general sentences and later sentences that change the text before them. The match call does not get these sentences yet. Decide this before Checkpoint 2, because a later sentence can change a rule.

What the evaluation still needs:

- The eval Worker takes the call on `/rules`, and `/rules?effort=high` sets the effort. `pnpm eval:e4:rules` sends the groups of E4 and saves the replies (`eval/e4/README.md`, "The rules"). A complete run at effort `high` is saved in `inputs/eval-runs/e4-2026-12-30-rules-high1`. It has no score, because nobody approved a key of the rules yet.
- There is no approved answer key and no score for the rules (Task 14). Without them, a run compares only the time, the faults, and the counts.

Measure effort `high` against `max` for the match call, with the quality and the time side by side. Nic decides. Tell the other sessions before a run, because evaluations take turns.

**Dependencies:** Tasks 4 and 5. **Size:** L.

### Task 7: Compare the units

`compare.ts` finds units that disagree and units that are the same.

- [x] R3 and DCL4 need a decision.
- [x] The note of P8 and rule R8 show as one item with two sources. The decline over 75% stays as its own item.
- [x] Two referrals never have the same reason.

Notes from Task 6:

- Compare the results, and not the units, because a unit can have more than one. `matchedUnits` gives them, each with its quote.
- A result can use a hidden question and not have the condition that shows it. `shownWhen` has the data. Task 8a gives a sign for it, so keep the unit of each result.
- The table of the endorsements and section 8.1 can both give the same trigger. These are also two sources of one item.

Notes for Task 8a:

- Call `compareUnits` with the result of `matchedUnits` and the same set. The header of `compare.ts` says what is the same, what disagrees, and what code does not find.
- Give its `items` to `ruleItems` as they are. Do not give it the single results, because the two sources of an item then give two rules.
- `needsDecision` is true for an item with an `untested` text, with more than one level, or in a pair. The pairs are `conflict`, `limits`, and `maybe-same`.
- Show a pair as one decision. Code never leaves out one side of it.
- One item can be in more than one pair. So keep the choice for each pair and not for each item.
- `covers` of an item has the sources of the narrower rules that are fully inside its rule. They give no rule. The review shows each one as a source that decides nothing (`isCovered`). It comes back as its own item when the person leaves out the wider rule. It also comes back when that rule loses a pair or gets an insurer.
- A narrower rule on a column stays an item when the wider rule tests no column of the same table. SchemeServe then acts on the case, and not on the row. A referral with its own reason stays an item when the wider item has no authority level.
- Keep each choice of the person by the id of a source. The id of an item changes when a new first source joins it.
- When the person changes the insurer, set it for each source of the item in `insurers` and compare again.
- When only R12 has the condition that shows the question, P17 and R12 are two items with the pair `maybe-same`. When both have it, they join. Code does not join two different ones, because another row can match the wider rule. A count or a total of a hidden table can also match a low limit. So a join could lose a rule.
- For such a pair, show both rules in words. The one with the condition is usually the right one, but the person decides.
- The suffix of a source id, such as `:2`, depends on the order of the results of the unit. A new match call can change that order. So a choice of the person must not move to another result silently. Compare the result too, and ask again when it is different.
- `compareUnits` ignores the list `wrong` of a unit. Take that state from `matchedUnits`.
- One item can join sources with different exceptions, such as "unless agreed" and no exception. Show the text of each source, and let the person divide the item.
- `units` has each unit with its items. A count of items is not a count of units, because one unit can have more items, and one item more units.
- When the build has no question for the country, R3 and DCL4 have `untested` and no condition. Each one needs a decision, but no pair links them. After the person adds the question, call the match again for these units, and compare again.

**Dependencies:** Task 5. **Size:** M.

### Task 8a: The logic of the review

`rules/review.ts` holds the state of the review, and `useRulesReview.ts` joins it with the match calls. It has no view.

- [x] Each item has the rule in words, the quotes with their unit and section, and the state.
- [x] The person can accept, leave out, set back, change the insurer, set the level, choose for a pair, and divide an item.
- [x] After the person accepts a suggested question, Assist calls only the units of that item again.
- [x] The counts add up at all times. A test proves it with random actions.
- [x] A total shows the name of its column, not the index.
- [x] An option that reads as a formula or a date, such as "1-5" or "Grade II*", has a mark.
- [x] A choice does not move to another result. When a new call or a new set changes the result, Assist asks again.
- [x] Items that need a decision come first, and the order stays the same while the person works.

How it works:

- `review-items.ts` makes the items, `review-choice.ts` holds the choices, and `review-signs.ts` has the words and the signs.
- **The count of a unit.** A unit counts one time. The order of the states is: decision, not built, built, left out. The unit has the first of these states that one of its items has. A unit with no rule counts as not built, and `noRule` says how many there are.
- An item with no decision goes in the bundle with no accept. The person presses `Confirm` for the import after the review.
- `accept` builds a rule with no exception for its `untested` text. A rule with no condition cannot be accepted, because it has no rule.
- A referral with no level needs a decision. The person can set one level for all of them.
- When the person leaves out the side of a pair that they kept, the other side needs a decision again.
- When choices do not agree, the item asks with `changed`. Only an accept, a leave-out, or a choice for a pair of that item closes it. "Undo my answer" does not.
- A later accept ends an earlier choice for a pair that left the item out. When the pair comes back, Assist asks again.
- An accept of a fault, a refused row, or a warning that a question cannot have closes `changed` only. The item stays not built.
- A choice belongs to a source and the content of its result. When the old result comes back, its choice applies again only if the person made no later decision about another result of that unit. If the person did, the item asks with `changed`. Two results that the person left out agree, so the old one stays left out.
- `askAgain` in `useRuleMatch.ts` puts the units in a new group. The call names the new question, and a new result takes the place of the one with `untested`.
- A trigger needs a decision when its endorsement has no record, or when the person left out that record.
- The hidden sign shows when code cannot prove that the rule has the condition. So it can show too often.
- No source has the formula grammar of the rule engine. The mark for a formula is our choice of signs and dates.

Notes for Task 9:

- `accepted.rules` is the input of `ruleItems`, with the level, the insurer, and the identifier of the record. `accepted.endorsements` has the records.
- `open` names each item that blocks the hand over. It includes the units that wait and the units whose call failed.
- `accepted.rules` also has the triggers of endorsements. Task 11 makes the rule that removes them, so decide here if a trigger goes in the bundle before that.

Notes for Task 13:

- A pair of two warnings, such as one trigger with two texts, was not in `pairs`. Since Task 13 it is, because Assist builds both.

**Dependencies:** Tasks 6, 7, and 10. **Size:** L.

### Task 8c: The groups of the decisions

One choice can answer many items. `rules/decision-groups.ts` makes the groups from the review. Nothing that asks today is built without a choice, except the default for an acceptance and a remark.

- [x] A group counts as one choice in `toMake`.
- [x] Each item keeps its own choice, and the person can change one item of a group.
- [x] A choice for a group acts only on the results that the person saw.
- [x] The random test of the review has group choices. A rule that the person left out last is never built.
- [ ] A run of the model proves that `untestedKinds` is reliable.

The reply has a new field, `untestedKinds`. Code cannot see from the structure if an `untested` text is an exception or a missing part, and code must not sort by words. So the model gives each kind from a closed list, and `untested-question.ts` turns the kinds into one question. A saved reply with no such field still reads. Each of its texts is then a single question.

| Group | Its items | One choice for all |
|---|---|---|
| `missing-question` | Rules with no condition that need the same suggested question | Add the question, or leave out |
| `missing-fact` | Rules with no condition whose fact no suggested question gives | Leave out |
| `no-action` | Texts that name a risk and do not say to refer or to decline | Refer, decline, or leave out |
| `exception` | Rules whose conditions do not test an exception | Build with no exception, or leave out |
| `partly-tested` | Rules whose conditions test a part of the text | Build as they are |
| `underwriter-decision` | Triggers and rules that depend on a decision of the underwriter | Leave out |
| `process` | Texts about a step such as a renewal | Leave out |
| `limits` | Pairs with a closed range inside a wider rule with the same action | Keep both rules of each pair |
| `level` | Referrals with no authority level | Set one level |
| `remark` | Declines and triggers with only a remark | Build all, or leave out |
| `remark-referral` | Referrals with only a remark | No question. The person can change it |
| `default` | Triggers that need only the acceptance of a declared answer | No question. The person can change it |

- The default uses the row "Endorsements that say accepted" of the slice specification. That row names HMO, listed building, and building works. Code uses the default for each trigger with only the kind `acceptance`.
- A rule with a missing question joins a group only through `suggestionIds`. With no link, it is in the group `missing-fact`. A suggestion has the place of each rule that needs it (`placesOf` in `spec-suggest.ts`), and a rule in any of these places has the link.
- Two parts of the specification can give the same question. Code joins their places when the text, the table, the type, and the answers agree. When they do not agree, code keeps both suggestions, and the person compares them.
- **A quote with another fact.** Code cannot see that a suggestion quotes a rule with another fact. In a test, a dog that bites, a roof of turf, and a kennel that floods all got a link to "Does the dog bite?". The person sees each quote, so this is only a limit.
- **The country.** A rule cannot test a postcode. So when a rule needs the country and the set has only a postcode, the build can suggest a question for the country. The person accepts it or not. The report of E4 still does not count the country as a missing question (Nic, 2026-12-24). No run of the model proves yet that it makes this suggestion.
- **No action.** The model gives a referral with the kind `doubt` when a text does not say what to do. These items are in the group `no-action`, and there is no default.
- The action `action` of `review-choice.ts` sets `refer` or `decline` for such an item only. The compare then uses this action, so two rules can become the same rule or a pair. The key of the choice keeps the result of the model.
- One choice "Refer" or "Decline" for the group builds only the rules whose conditions test all of the text. A note such as "Low-hazard occupancy" would otherwise refer each office. The person can choose the action of another one at the rule itself. A rule with no condition stays open until the person leaves it out. The group gives the number of each of these before the choice.
- The undo of an action always opens the question again. This includes an action that put the text at a rule that the person left out. The view says at which rule such a text is.
- `leftOutDeclines(review)` in `decision-groups.ts` gives the declines that the person left out, with their quotes. It is for the last look before the hand over. It does not have a decline that Assist cannot build and that the person did not leave out.
- **Limit.** `testsAll` in `decision-groups.ts` depends only on the kinds that the model gives. In the run high9, the text about a house has only the kind `doubt`. But its text also says that other occupancy answers can still be acceptable. So "Decline 2 of the 6" also makes a decline for each house that is not "Let residential". This decline does not go in silently, because it is then in an open conflict with R11.
- **Limit.** Code adds `all-rows` only to a decline of the model. A decline that the person chose for a text with no action does not get it. Its words still end with "in one or more rows".
- When another text of the same rule gives the action, the doubt makes no question. The view shows the text, and says that another text gives the action.
- A `doubt` about a decline or a trigger, a text with no kind, and an item with `changed`, `missing`, `number`, or `endorsement` are single questions.
- The kind `all-rows` is for a text about all rows of a table. The conditions match one row, so the rule also applies when only some rows match. Core has no condition that counts the rows with an answer. The group is `partly-tested`.
- Code adds `all-rows` to a decline that tests a column, when the quote has "neither", "no", "none", "not one", "not any", "all", or "every". The person then reads the effect in plain words. The kind stays when the model gives no text for it. This check can ask when it is not necessary.
- The words of each rule on a column end with "in one or more rows".
- A trigger can name no endorsement. When each of its cases is inside the trigger of exactly one endorsement, it goes under that item. Otherwise the person chooses the endorsement.
- A sentence for a full section, such as a permission to change each rule, is not in `untested`. `notes` of the review has these texts. It also has the paragraphs and the items with no result, of a section with rules and of the sections above it.
- **A referral with no level.** When rules with a level already refer each of its cases, Assist does not build it. The limits can differ, and the cases can be in two rules. The text goes under the rule with the nearest limit. An example is "three or more claims, or claims over 25,000" beside R18 and R19. The rule with the level shows the text, and "Take it out" makes a rule of it. When the person leaves out the rule with the level, the text is a rule again.
- The page shows these referrals in one line above the rules, with the name and the level of each rule (`levelledRules`).
- When such a referral has a conflict with a decline, it stays an item with that question. It makes no question about its limits.
- An answer to a Number question can have decimals, because the rule engine compares decimals (`RuleCondition.EvaluateDecimal`, `docs/rule-engine.md`). So "more than 5" with no level does not go under "at least 6", and the person gets the question.
- In the first live run, that text made a pair with R18, and the run kept the text. So R18 went out with its level and its message.
- **Limit.** A text with one case that no such rule has stays one item, and it needs a level for all its cases. An example is "two claims, or claims of 10,000 to 25,000" beside R18.
- A narrower referral stays when both have no level and their reasons differ, because each one gives its own message.
  An example is "over 5 storeys", beside the same limit for a block of flats.
- **A rule that is too wide.** The question `too-wide` is for a referral or a decline with a missing fact in each text. One of its conditions must also have only yes or no answers, tick boxes, or tests that each answer passes (`rules/too-wide.ts`). Such a test is a list with all its options, a number over 0, or at least one row. A rule that also has a narrower answer of a list, such as "yes, in the North", stays in its group. An example is "a limit of 10 million refers", when the rule tests only that the cover is there. No choice for a group builds it. The page says that the rule refers each such case, and it offers the question first.
- `leftOutRules(review)` gives each item that the person left out, with its kind: a rule, a warning, or an endorsement. The kind `unread` is for a text that the model did not read. `leftOutDeclines` has only the declines.
- `endorsementsByHand(review)` gives the endorsements that no rule adds for any insurer, and the page shows them above the rules. When a rule adds one only for some insurers, `onlyFor` has them.
- The last step of the build shows them in `LastLook.tsx`, with the declines first. It also shows `unbuiltDeclines(review)`: the declines that Assist cannot build and that the person did not leave out. With "Import with no rules" it shows none of them.
- The documents know the question of a warning from the list `added` of `withWarnings`, which `useHandedOver` gives to `useDocumentsReview` as `prompts`. They do not know it from its name. So a question of a reference scheme that has such a name prints as each other question does.
- `isMissedRow` in `notes` marks a row with no result in a table that refers or declines. The header of a column or the title of the section says that. When the header says it, the row must have something in that column. The view shows these rows in an open list above the rules.
- **Limit.** A row in another table can have the word "Referral" only in a cell. It stays in the closed list, because the specification of E4 has about 20 such rows that are not rules.
- `lead` of a source has the last sentence of the text above the list of an item, such as "The scheme is not intended for:". The view shows it at the rule and in each group. It is not there when the sentence is at the end of the section before.
- A trigger with no endorsement does not go under a trigger for another insurer.
- A `remark` on a referral makes no question, because an underwriter sees each case. A wrong remark can hide a decision, so the report of the rules run names each one.
- The kind `other-option` is for another option that could mean the same. A narrower rule with only this kind goes under its wider rule. The wider item then has the text and the question. A new text after an accept asks again.

The interface for Task 8b, from `useRulesReview`:

- `decisions.groups` has the open and the answered groups. Each has `id`, `kind`, `members`, `choices`, `isOpen`, and `suggestionId`.
- A member has `id`, `itemIds`, `isOpen`, `isOut`, `hasOwnLevel`, `action`, `canRefer`, `canDecline`, and `untested`. Each text of `untested` has `unitId`, `text`, and `kinds`. One text can have more than one kind, so mark it as a remark only when `remark` is its only kind. Always show the `untested` texts of `partly-tested`, because these rules can miss cases.
- `decisions.singles` and `decisions.pairs` have the questions that no group has. `decisions.toMake` is the number of choices.
- `chooseGroup(group, choice)` takes the group object that the view showed. The choice is one of `group.choices`. For `set-level`, give `{ level }`.
- `chooseGroup` acts on the open members. When no member is open, a choice to build or to keep does not change a member that is out, unless all are out. A level then changes only the levels that came from the group. `actsOn(group, choice)` gives these members.
- A pair with a side that has `changed` is in `pairs`, and not in `limits`.
- `textId` of an item is the same for the items of one text with one action. Show them together. `rowsOf` has the tables whose rows the rule tests. Say that such a rule works for each row, and not for the full policy.
- The reason `number` of an item: show each entry of `proposed` with its question, test, and number. Show each entry of `doubtful` with its question, test, number, and `inText`, the numbers of the text. `accept` takes them.
- `remarks` of an item has the remarks of a trigger that names no endorsement. Show them beside the question for the endorsement.
- The reason `endorsement`: show `endorsementChoices`, the best first, and call `setEndorsement(id, identifier)`. `accept` does not close this question.
- A source with `isUnnamed` and `isCovered` names no endorsement in its text. Say that Assist put it there because of its conditions. `divide` takes it out.
- `notes` has `unitId`, `sectionId`, `sectionTitle`, `text`, `isAboutRules`, and `isMissedRow`. Show each note one time, at the start of its section. When `isAboutRules` and `isMissedRow` are false, the text is in the closed list of the texts with no rule. It comes before the others, with the words "Assist made no rule from this text". Code sets it from words such as "unless" and "may", so it can be wrong. It changes only the words of the view.
- "Decide each rule" is no choice. The view opens the group and uses the actions of Task 8a.
- `addQuestion` also takes a list of item ids. So the person can select rules with no link and give them one question.
- An item can be in two groups, for example `exception` and `level`.
- `isDefault` of an item marks a default. Show the `untested` text of a remark at its item.
- Waiting and failed units are not in `toMake`. `open` still blocks the hand over for them.

Result of the view of Task 8c:

- `RulesReviewGroups.tsx` draws the groups, and `rules-review-groups.ts` has the pure part. The words are in `rules-groups-text.ts`.
- Each rule has its actions at one place: in the lists, or in the first group that the person opened with "Decide each rule". In another group, it is a short line.
- The rules of one text (`textId`) are one block, with the quoted text one time. A rule with `rowsOf` says that it works for each row of the table, and not for the full policy.
- A group with one member shows as an item in the lists. An item with such a question stays in the lists, also when it is in a group that shows. A random test checks that each open decision has a place.
- A group shows each condition of a rule, the full quote, and the covered rules. The groups `remark`, `remark-referral`, and `default` always show as groups.
- A group shows each rule, and it is never cut. After the choice, the lines close, except for a remark, a default, a missing fact, and a text with no action. A decline that the person left out stays on the page in each group.
- The number of the rules that a choice changes comes from `actsOn(group, choice)`.
- An open group that had an answer says how many rules are new, or for how many the person took back the answer. A rule with the reason `changed` is a single question.
- The open groups and the counts of the lists add up to `toMake`.
- "Select rules for one question" shows for two or more rules that need a fact, when the build has a suggestion.
- The status says "No decision is open so far" while a text is not read.
- When rules need a fact and the build has no suggestion, the person writes the question in the group or at the rule (`RulesQuestionForm.tsx`).
- The question before leaving counts one decision for each choice of the person, for a group or for one rule (`decidedCount`).

- The item shows the number that Assist took from the text, beside the quote. "Accept the number" closes the question.
- The question "Which endorsement does this text mean?" has a list with the identifier and the title of each endorsement. An accept does not close it.
- A covered text with no endorsement says why Assist put it there. When its conditions are narrower, it says that, and not that they are the same.
- `resultWords` gives the words "Adds an endorsement when" for a trigger with no endorsement, so that the person sees the conditions. After the choice, the words have the endorsement.
- A rule with the kind `all-rows` says that it also applies when only some of the rows match.
- Where the person chooses a suggested question, the review shows "One question for N rules", with the section and the words of each one. A group shows only the texts that are not in its own lines. Two suggestions with the same words have their answers in the name.
- The notes for a full section are in one open list above the rules. The list of the texts with no rule does not have them again.

Changes after the first complete run of the property specification (2026-12-31):

- **An endorsement for every policy.** The text can give an endorsement for every policy, so its rule has no condition. The model then gives one entry with no condition, `[[]]`. A list with no entry and only a remark means the same. With no entry and no remark, a condition is possibly lost, so the model must answer again. The rule uses `Always Run`, and the page says "Adds endorsement ... to every case". The person must press "Build it for every case". A decline or a referral with no condition keeps its question.
- **A text that names no endorsement.** The list of endorsements is not a safe first answer, because the person can take another endorsement. So code looks for a near condition, or for a word of an endorsement in the quoted text. When it finds none, the page says so, and the form for a new wording comes before the list.
- **One limit for two amounts.** A total in a rule reads one column, and no condition adds two answers. The model can then test each amount alone, in one rule or in two. Such rules miss a case where only the sum passes the limit. Code asks when a text gives one limit and the rule has it on two or more answers. It does not ask when the text clearly gives each answer its own limit, and only these forms are clear. The limit is beside each answer. "Each", "either", "both", or "any of these" is directly before the limit, or "each" is directly after it. "Or" is between the answers, and the text has no other content word. The limit is 0. With a clear word for a sum, the page says which cases are lost, and "Add a question" comes first. With no such word, the page asks "Each one alone" or "Their total: add a question". This question stays beside another question of the rule, and no choice for a group answers it. Two results of the model for the same words give the question too. Two results with different words of one sentence do not.
- **A rule with no question.** The group `missing-fact` first offers "Add one question for these rules", and then "Leave all out". The person selects the rules, and writes the question, its answers, and its place. `writeQuestion` in `spec-suggest.ts` checks it, and puts it in the build as an accepted suggestion. Assist then reads the texts again. The typed words stay when the form closes, or when a search or a filter hides it. `RulesActivity.questions` counts each form with typed words that the person did not add. Then a new file, another reference scheme, a reload, or a click that leaves the page asks first, and names the question. A download or an import does not end this work, because no bundle has the question. A question needs a letter or a number, and the question and its answers get the check for unsafe HTML that a wording gets. When the call for the missing questions fails, or the person stops it, the page says so. It then has a button to ask again, and does not say that there is no suggested question.
- **One more call.** After the reading, one `build-suggest` call gets only the rules that still need a fact, each with its missing fact. The declines come first. Each text is in one such call only. A failed call adds nothing, and the person can still write the question.
- The prompt of `build-suggest` now says that a rule cannot test an address, a postcode, a name, or a free text. In the run, the model left out the question for the country because the address can give it. No live run proves the new prompt yet.
- **All the rows.** When `all-rows` is the only open kind, the conditions test each part of the text. The first answer is then "Build it for each row", and the page says what it does.
- **The endorsement that the person chose.** The compare now uses it (`endorsements` in `compare.ts`), so the same rule is built one time. Set back takes the choice away. Such a choice does not move another text that names no endorsement.
- **Wider.** Two texts can add one endorsement, where one also tests another question. They are a pair of the kind `wider`, with all their quotes. The page has no "Keep the two rules" for it, because the narrower rule then does nothing.
- **A wide referral.** A referral with no level shows each narrower referral that has a level, with its quote (`narrower`). This is no question, because both can be right.

An updater of the state must be pure. It calculates the review from the choices that it gets, with the input of the moment of the click. It must not read `latest`, because React can call it again after the review changed. The tests of the review run under StrictMode for this reason.

**Dependencies:** Task 8a. **Size:** M.

### Task 8b: The view of the review

`RulesReview.tsx` shows what `useRulesReview` gives, with the decisions first.

- [x] The list shows each item with its rule in words, the quote, and the state.
- [x] The person can use each action of Task 8a in the view.
- [x] A missing question offers the suggestions of slice 11 Task 34, and an accept reads the text again.
- [x] The view shows the counts and each sign.

Notes from Task 6:

- Start the match call after the corrections of the build. A correction can move a question to a table, and its form name then changes.
- `SpecWords.tsx` of slice 11 shows the words of the specification for a line. Use it for a rule too.
- A group can fail as `too-large`. The view needs its own words for it, because "Run again" fails again. The person can leave out its units.
- Show `openLines` with the text "No rule uses these lines". Also show each unit of `noRule` in the closed list. A table of a PDF can be there as one unit.

Notes from Task 8a:

- Give the hook the set with the accepted suggestions, `suggest` and `accept` of `useSpecBuild`, and the added questions of its result.
- `suggestionIds` of an item has the suggestions with a rule in its unit. Show each place of the suggestion (`placesOf`), so that the person sees which rules one question is for. When it is empty, let the person choose from the full list.
- `PictureNote` in `SpecPictures.tsx` and `pagesOfSection` in `review-signs.ts` have the same test. Let the view use one of them.
- For a pair, show both rules in words and one decision.
- Show a source with `isCovered` as a narrower rule that the item includes. It has its own `words`, `reason`, and `authorityLevel`. `divide(id, sourceId)` makes an item of it, and `divide(id)` takes out all of them. `join` puts it back.
- A rule that was built and becomes a fault after a change of the set must be clear in the view. It is not built, and it does not block the hand over when the person made no choice for it.
- Show `notBuilt - noRule` and `noRule` as two numbers.
- For an item that Assist cannot build, the label of `accept` must not say that Assist builds it.
- A unit with `missing` needs a decision. The person reads its text and accepts it, or runs the group again.

Result of Task 8b:

- `SpecRules.tsx` connects the review to the build, after the suggested questions. `RulesReviewItem.tsx`, `RulesReviewList.tsx`, and `RulesReviewCalls.tsx` are its parts. `rules-review-list.ts` has the groups and the filters, and `rules-review-text.ts` has the words.
- The person starts the reading with "Read the rules". It does not start by itself, because each part of the specification is a model call.
- The groups are: rules that Assist can no longer build, decisions, and then each kind. The first two groups start open. A list shows 20 places at first.
- The view calls a unit a "text". It has one count for texts that are not built, one for texts with no rule, and one for texts that wait.
- Items that pairs link show one time, side by side, with one choice for each pair.
- An item is compact. It has the rule in words, the question that the person must answer, and the actions. It also has the quoted words of each text, with their place and level. The quoted words show a wrong limit with no click. The whole text, the reason on the case, and the points to check open on a click. A row of a table shows its cells with their headings.
- A text with no result shows all of its words, because the person must read it.
- A pair counts as one decision, in the status and in the leave question. The status and the headings use the same count. The other counts are counts of texts, and their line says so.
- A page plan with no build also asks before a click drops it.
- The status says "No decision is open" only when Assist read each text. Else it gives the number of texts that Assist did not read.
- A file or a click that drops the review asks first. `rules` in `leave.ts` holds the number of decisions. A download of the bundle does not remove this question, because the bundle does not have the rules.
- A change or a removal of the reference scheme also asks first, because it removes the build and the review.
- The reading of the rules turns off no control outside the panel. The leave question protects it.
- The list of the parts with rules, warnings, and endorsements in "Sections" points to the review.
- The decision groups go above the lists in `RulesReview.tsx`. A comment there marks the place.

Notes for Task 9:

- Change `RULES_TEXT.today` and `RULES_TEXT.enabled` when the import has the rules. The state "Ready to build" and the words "add the rule in SchemeServe after the import" are correct only until then.
- The limits text of `HandOverStep.tsx` says that Assist built no rule and no endorsement. Change it too.
- When the bundle has the rules, a download keeps them. Then change the condition for `rules` in `BuildPanel.tsx`.

**Dependencies:** Task 8a. **Size:** M.

### Task 9: Rules in the built bundle

`built-bundle.ts` holds the rules that the person accepted. The import writes them.

- [x] The import proposal shows each rule in words before `Confirm`.
- [x] An open decision blocks the hand over and says which one.
- [x] A bundle with no rules stays the same as today.
- [x] The built bundle has each endorsement that the person accepted, and the review shows the mark "Wording needed".

Notes from Task 6:

- Give `ruleItems` one source for each accepted result. Two sources can then have the same `unitId`, so do not use it as the key of an item.
- Block the hand over also while a unit is `waiting` or `failed`, because its rules are not known.

How it works:

- `withParts` in `built-parts.ts` sends one build through each part, in one order: warnings, rules, ratings, documents. Each part gets the set of the parts before it, and gives only what it adds. A part that takes a question, a column, a charge, or a risk group out of the set gives an error with its name.
- `withParts` puts the records, the reasons that block, and the notes in `added` of the build. `handOver` reads them there, so a caller cannot give the records without the reasons.
- `rulesParts` in `rules/hand-over-rules.ts` gives the parts for the warnings and the rules. Only `accepted` goes in. The random test of the review proves it after each action.
- A rating is a function of the bundle id and the time, because its record holds both. The key of the content uses the record with an empty id and time. So one content has one key.
- The hand over blocks while Assist did not read the rules. The person can choose "Import with no rules". Then no rule, endorsement, or question of a warning goes in, and no decision blocks. The hand over, `summary.md`, and the import proposal say it.
- A note gives the count and the sections of the items that Assist cannot build. It does not block.
- The hand over blocks for an open decision and for a unit that waits or failed. The reason has a count and the names of the sections. A warning that has no place for its question blocks too.
- The text of an endorsement with no full wording starts with "Wording needed. ". The proposal names each one. This changes the choice of Task 10, where the mark was beside the record only. A document prints the mark until a person writes the wording.
- The proposal of each import has a list of its rules in words, also for the export of a scheme. The person opens it. A rule with no words shows its values.
- A line of that list has the name that a lookup, a risk group, or an insurer has in the target. With no name, it says that the id is the one of the source.
- For an existing scheme, the texts come from its published question set and from the pages that the import adds.
- The read-back is the one of slice 7: the import compares each rule with the rule that SchemeServe gives back.
- The triggers of endorsements are in the bundle, after the rules that remove the endorsements (Task 11).

The known Core requests, and what they mean for this import:

- [R2](/docs/core-issues/r2-rule-patch-skips-row.md): no route takes a rule off a scheme or changes a parameter, such as the reason. A person changes a wrong rule in the admin screens. A new import of a changed build makes a new scheme.
- [R3](/docs/core-issues/r3-rule-post-insurer-zero.md): most built rules are for any insurer. Each environment accepts them now. If one does not, the import lists each such rule as not created.
- R9 in the [Core requests](/docs/core-issues/README.md): a new scheme has only live conditions, so the read-back is correct. The summary of a built bundle does not have the note of an export about R9.

The join in the app:

- `useSpecRules` in `src/ui/build/SpecRules.tsx` holds the review above the view, so the hand over and the view use the same review.
- `useHandedOver` in the same file makes the build that goes in the bundle. It calls `withParts` one time with all the parts. A second call gives an error, because it would lose the reasons of the first.
- The documents are the last part. Their review needs the set after all the other parts. So `useHandedOver` first makes that set with the same function, and `built-parts.test.ts` proves that both sets are equal.
- The ratings of slice 12 are in the join. `useSpecRatings` in `SpecRatings.tsx` holds the read, the changes, and the choice "Import with no ratings". It has the one call of `ratingsPart`. The rating starts from the set after the rules.
- The read of the rates starts with a button. The rules and the rates do not read at the same time, because they share the line that shows what the model does. A specification with no rate needs no read.
- The page has this order: questions, rules, rates, documents, hand over. `rules-import.test.tsx` proves the way from an edited rate to the posted rating, to the rating file, and to a zip that loads again.
- `ruleFinder` in `ratings/referring-rule.ts` gives the name of the rule that refers a cell. The rule must refer or decline each case of the cell. If not, the cell says that no rule refers it.
- "Go to the problem" goes to the first part that blocks. In the rating, it goes to the question, the text, or the fault that blocks. Each reason in the list at the end has a button to its part.
- A reload asks before it drops the rules, the rating, or the documents of a build.
- A later part must keep the names, the options, the key columns, the triggers, the loadings, and the order of the pages.
- When the review changes after the hand over, the old bundle goes away, also in the import panel. After a run made something, it stays. A run that Assist refused before its first step does not keep it.
- The review and the hand over show one count of the decisions, `toMake`. An open `number` and an open `endorsement` block the hand over too, and `rules-import.test.tsx` proves it.
- A warning in a table can be not required, because SchemeServe would also ask it in a table with no row. The review says that the broker can go on with no answer.
- "Import with no rules" also changes the notes of the review. The documents stay in the bundle, but no rule makes them, and their cards say so. A download then ends the changes of the documents as work in progress. It does not when the person changed a time, because the zip does not have the times.
- `openWork` in `documents/review.ts` gives the one count of the open decisions of the documents. A text to write is no decision. These decisions do not block the import, and the status and the hand over say so.
- A suggested question that the person accepted becomes required when a built decline or referral uses it (Nic, 2026-12-31). A rule is not true for an empty answer, so nobody sees that the rule did not run. `decision-questions.ts` has this rule.
  - The setting follows the rules. When the last such rule goes, the question is optional again.
  - The person has a switch below the rules. Their choice always wins, and it stays after a new read of the rules. It goes away with the build.
  - The condition of the question does not change. Core does not check a hidden question.
  - A column of a `TableControl` stays optional, because Core then refuses a quote whose table has no row. The page names it.
  - A column of a MultiPage becomes required only when another column with no condition is required. If not, the table can have no item, and Core would refuse that quote. The page names it.
  - Each other question of the pages gets the same rule after the rating (agreed by Nic, 2026-12-31). A question that a decline, a referral, or a price reads becomes required. The person can make it optional.
    - A question with a condition is required only for a client who sees it.
    - Code does not force a question that the specification makes optional. It also does not force one that the specification asks only of some clients, when the build has no condition for it. `settingsOf` in `spec-compare.ts` finds both kinds. These questions are one group.
    - Each question of the group needs a choice of the person: "Ask it only when it matters", "Required", or "Optional". An open choice blocks the import, because nobody sees that a decline did not start. The text names each rule that does not start with no answer. For a price, it says that the case gets a price without that part.
    - A price that refers the case for an empty answer puts no question in the group.
    - "Ask it only when it matters" is the first choice, when it is possible. A rule can read "the main trade is X and the column is No". The other tests of the rule are then the condition of the question, and the question is required when it shows. `whenItMatters` in `page-questions.ts` makes the condition.
    - Core can do this for a column of a list and a question of another page. The trigger of a column runs for each row (QA `BLL/InternalValidationServiceDataProcessor.cs:188-215`). Its test reads a question outside the list with no row number (QA `BLL/RuleEvaluationService.cs:37-81`). Core checks a required column only when its cell is visible (QA `BLL/InternalValidationServiceDataProcessor.cs:46-68, 421`).
    - The condition can show the question too often, but never too seldom. So each rule, warning, and endorsement rule that reads the question must give a condition. Code uses only tests of a question outside a list. That question must be on the same page or on an earlier one.
    - The choice is not possible when the price of each client reads the question, or when its answer shows another question. It is also not possible when a rule reads the question alone and nothing connects the question to a cover.
    - An answer can show that the client wants a cover, such as a limit with no answer for "no cover". When the rating takes the answer as the choice or the sum of the cover, the question stays optional, and its line says why.
    - Each answer of a list can show another question. That is no proof of a cover, so the question goes in the group. A yes/no question is not in this.
    - A question that only the prices of chosen covers read shows only with one of these covers, and it is then required. The rating gives the covers, also for a loading (`priceCovers` in `ratings/priced-questions.ts`). A loading with no named cover in the specification is for each client. A rule that needs the answer of another client adds its own condition. When Assist cannot make the condition, the question goes in the group.
    - A question can be in the section of one cover, with no price that reads it. It goes in the group. The first choice is then to ask it with the cover. The page says that a rule does not start for a client without the cover. This is not for a question outside a list, when the client takes the cover for each item of the list.
    - A sum insured that a rule reads for each client goes in the group. It cannot hide, because the referral of the rating for an empty sum would then refer each row without the cover.
    - A column of a list that can have no item goes in the group too, also in a `TableControl`. "Required" is not possible, because Core then refuses a quote with no item. A condition on an answer of the same row is possible. The choice of a cover is not in this, when each rule reads only the answer that takes the cover. An empty answer is then the same as "No".
    - The choice "Optional" holds the rules and the prices that the person saw. A new decline, a new referral, or a first price that reads the question makes the choice open again. New words for the reason do not.
    - Without the input `limited`, a question of the pages keeps its setting. The view must give it.
  - The hand over names each optional question that a decline or a referral uses. It says what an empty answer does. An empty answer does not start a rule, and it counts as 0 in a total.
  - A tick box and the count of the rows are not in this rule, because an empty one is an answer.
- A question that the price of a cover needs is also required when it comes from the specification (built on 2026-12-31). An empty sum insured gives a premium of 0 for the cover. In a list of items, no rule refers that case, and the case can still have a price from the other items.
  - Only a client who takes the cover must answer. The condition of the question must need the cover (`cover-condition.ts`). Core does not check a hidden question.
  - Code gives a sum insured with no condition the condition of its cover. It does not do this when another price reads the sum, or when the question of the cover is on a later page.
  - Something else can read the sum and not test the cover: a rule, an endorsement rule, a warning, a total, or another condition. Code then gives no condition. If not, the condition would stop that rule for a client without the cover. The page names what reads the sum.
  - A condition of the build is sufficient only when each client who takes the cover sees the question. A second test, a Hide trigger, or a condition of the page or of the table is not. `cover-shown.ts` has this check. The referral for an empty sum can use the same check.
  - A condition of a page or a table that also has the question of the cover does not count. A client who can take the cover there sees the sum too.
  - When the person makes a sum with no such condition required, the page and the hand-over say that each client must answer it. If the question, its table, or its page has a condition, they say it of each client who sees the question.
  - A rule can test the cover and the total of the sum. The total then counts only the items with the cover, and a note says so.
  - When the question has another condition, it stays optional. The page says why, and the person can still make it required.
  - When the specification says that the question is optional, it stays optional. The person has the same switch as for a suggested question.
  - The choice of the person follows the question when a correction moves it, or when the person takes out one of two questions. When the build has no such question now, the page and the hand-over say so.
  - In a list that can have no item, the sum becomes required when the question of the cover is in the same row. If not, it stays optional.
  - Limit: an empty sum in a list of items refers no case, so an optional one still gives a premium of 0. The hand-over names it. The referral needs a change in `ratings/empty-number.ts`.
  - Open: a typed 0 is an answer. SchemeServe accepts it, the premium of the cover is 0, and no rule refers the case. This did not change.
  - The same applies when a price uses the suggested question (`ratings/priced-questions.ts`). The question chooses a rate, a loading, or a cover, or it gives a number that the rating multiplies. With no answer, that part of the price is missing.
  - When an empty answer already refers the case, the question stays optional. When the person takes that referral out, the question becomes required.
  - A referral of the rating counts too, such as a cell that refers, or a cover with no price.
  - That change goes on the set after the rating (`settledPart`). The rating reads the set before it, so there is no loop and no new model call.
  - The hand over also names the optional questions of the specification that a price uses. It leaves out the choice of a cover, and the sum insured of a cover that no question chooses. Their empty answer can mean that the client does not want the cover.
- A warning whose question has no place is an open decision. The person leaves it out. A warning can fit alone and not together with another one. Then both have the open reason `together`, and each one names the other. When the person leaves out one of them, both decisions are closed.

**Dependencies:** Tasks 5, 8a, and 10. **Size:** M.

### Checkpoint 2: Nic tests

Look at R4 (a count), R5 (a total), and a "less than" rule on a property question first. No existing rule has the same shape.

- [ ] Nic builds the test specification and imports it on dev.
- [ ] Nic makes a quote for T5, T6, T7, and T9. Each one refers or declines with the correct reason.
- [ ] One quote has a rule with two conditions, and each condition matches a different property. The case does not refer for that rule.
- [ ] Ben or James uses the rules in the app and says what is wrong or missing.

## Phase 3: Endorsements

### Task 10: Read the endorsements

Each row of section 8 becomes an endorsement record, with its identifier, title, and text.

- [x] All 10 become records of the bundle. Each summary has the mark "Wording needed". Task 9 puts the records in the built bundle.
- [x] Code refuses an identifier with "," or "/", or with more than 25 characters.

How it works:

- `specEndorsements` in `rules/endorsement-record.ts` gives `built`, `refused`, and `unread`. It reads tables with a header, and calls no model.
- A text has the mark unless the heading of its column says that it is complete, such as "Full wording". An unfinished text, such as "TBC", keeps the mark.
- Each record is for any insurer. Its type is `Memorandum` when the row gives no type, because the Endorsements tab of the admin screen shows only that type.
- Code refuses two rows with the same identifier, because it cannot choose. It also refuses a row with more cells than its header.
- A trigger table can repeat the identifier of an endorsement in another table. A row goes to `unread` only when it has no wording and no other title.
- A row with text and no title can go on from the row above it. Code refuses it, and gives the row above a warning and the mark.

Notes for Task 8a:

- Show `needsWording` and `warnings` of each record, and `reasons` of each refused row. The mark is beside the record and not in it.
- `unread` has the other texts of the sections about endorsements, and the other rows of a table whose header names an endorsement.
- A match result of the kind `endorsement` can come from any unit, also from one that is not in `unread`. Such an endorsement can have no record, so the review must say so.

Notes for Task 9:

- Call `withSchemeId` with the bundle id for each record, as for a rule. A test proves that the bundle check and the import plan accept the records.
- The cut of the bundle must name the kind `endorsements`.

Notes for Task 11:

- A trigger can name only an identifier in `built`. The import cannot find the endorsement of a refused row.
- Take the identifier from the record, because a rule must have it in the same case.

**Dependencies:** Task 4. **Size:** M.

### Task 8d: Ages, periods, and endorsements with no wording

The first live run of the motor trade specification lost a decline. A date question was in the build, but Assist could not test an age. The same run left out each rule whose endorsement had no wording.

**An age or a period from a date.** Nobody types an age.

- The rule engine can compare a date answer with a formula (`docs/rule-engine.md`). This also works for each row of a table. `src/domain/rules/date-limit.ts` writes and reads the formula.
- The model gives a measure: `age`, `years-since`, `months-since`, or `days-since`. An age counts full years, so "over 70" is 71 or more. Each other period is exact.
- On the birthday itself, the person has the new age. A person born on 29 February has the new age on 1 March in a year with no 29 February. With no date, the rule does not apply.
- A stored date can have a time. So "under 18" is "on the day after the 18-year date, or later", and "at least 18" is "before that day". A time then never changes the result. The words of a rule also know the earlier form, which has no added day.
- Each rule on a date says what happens when the date is empty, and if the question is mandatory. Assist does not make the question mandatory.
- On an adjustment, the start of the policy is the start of the current term. The page says so where it asks for the date.
- The model also gives the date up to which the age counts. When the text does not say it, the group `measured-at` asks one time for all these rules. The choices are the start of the policy and the day of the quote.
- **Limit.** Nobody proved on a live case how SchemeServe stores a date answer. The engine reads it with the regional settings of the server. The test on dev below must prove it.
- **Limit.** "The day of the quote" is the time at which SchemeServe evaluates the rules. A later evaluation uses the later day.
- **Limit.** Assist does not build a rule on a future date, or on a set day of the calendar. It also builds no warning on an age.
- The rule test on a case gives no outcome for such a condition.

**Test on dev.** Nic does this test. It is not done yet.

1. Build two rules on one date question in a multi-page question: decline under 18, and refer under 21. Both count at the start of the policy.
2. Start the policy on 15 June 2026.
3. Enter each date in the form that the site uses. For the row with a time, send the answer through the API.
4. Read back the stored text of each answer, and write it down.

| Case | Expected result | What another result proves |
|---|---|---|
| 14 June 2008 | Refer only | |
| 15 June 2008 | Refer only | |
| 16 June 2008 | Decline and refer | |
| 15 June 2005 | Nothing | |
| 16 June 2005 | Refer only | |
| 31/12/1980 | Nothing | A decline proves a compare as text. |
| 05/07/2008 | Decline and refer | Refer only proves a swap of the day and the month. |
| 07/05/2008 | Refer only | A decline proves a swap of the day and the month. |
| Empty | Nothing | |
| 2008-06-15T10:30:00, through the API | Refer only | |
| Two rows: 31/12/1980 and 16 June 2008 | Decline and refer | |
| An adjustment on 15 July 2026 that adds 1 July 2008 | Decline and refer | Refer only proves that the date of the adjustment counts. |

`dates.test.ts` has these cases with a simulation of the engine, except the two rows. The simulation is our reading of the code, and it is no proof.

**An endorsement with no wording.** No model and no code writes a wording.

- The rule was not ready because no row of a table gave a text for its endorsement.
- The person types or pastes the wording at the rule, or at the text that names the endorsement (`typed-wording.ts`). One wording makes each rule of that endorsement ready.
- A trigger with no name can get a wording too.
- A wording that the person typed and did not use stays, also when its group closes. Each rule of the same endorsement shows the same words.
- When a click drops the review, the question names the wordings that the person did not use. "Remove the wording" asks first.
- Assist refuses a wording that prints no letter and no number, such as `&nbsp;`, an empty paragraph, or a comment.
- With more than one such rule, the group `no-wording` can leave all of them out with one choice.
- An endorsement with no wording goes to the list to add by hand, with its rules in words. The import does not create it.
- **Limit.** The wording is in browser memory only, as each other choice of the review.

Changes after the first run of the commercial combined specification (2026-12-31):

- **A wording in a paragraph.** Code read a wording only from a row of a table. It now also reads a paragraph or a list item that starts with an identifier and its title, such as "K1 Turf. Mend the turf." A table must give the same identifier and title, because only the table shows where the title ends. The text after the title is the wording, with no change. Each line with a known identifier and title starts a new wording. The wording has a warning when a paragraph with no identifier comes after it, or a table that gives no title and no wording. A table of limits can have the identifier, and it still gives the warning. The paragraph takes the place of a description, a summary, or a cell that is only a pointer, such as "See section 5". "See below" is one too. For a pointer in a column of wordings, a warning names both places. A cell with other words, such as "See that each gate is locked", is a wording. When the table and the paragraph have two full wordings that differ, Assist uses the one of the table, with a warning.
- **A quote with no quoted words.** A model can leave out the words that a cell has in quotation marks. The result then became a fault, and its authority level was lost. Code now takes the whole row when each other word of the quote is the same (`row-quote.ts`). When the model also left out words outside the quotation marks, such as "and not listed", the rule asks the person and shows these words. A word that only joins two values, such as "or", does not ask. The other words are never only a remark, because a remark makes no question.
- **A limit that fits two questions.** The build can have a question for the wages of last year and one for the estimated wages. For a rule on "wages", the model chooses one and says nothing. Code now finds such a rule (`which-amount.ts`). The group `amount` asks one time for the same questions, and the choice changes each rule of the group. Code compares words only. It knows a few pairs with the same meaning, such as "sales" and "turnover". It does not ask about a warning. The group has only limits whose text has no word about the time. So a choice for the group cannot change a rule that gives a period. A period in the clause of the amount, such as "last year", decides the question. If the rule has that question, Assist does not ask. If it has the other one, or if the period is in another clause, Assist asks at that rule alone. Code looks at each limit alone. A period can also be outside the words of the rule. Code looks in the titles, the headers, the other words of the text, and each earlier text of the section. It also looks in the text of the sections above. The words of another rule do not count. A title above such as "Policy period" does not count. The rule then stays out of the group, and the question shows these words. Of these, only the header of the column with the limit can decide the question, when no other text near the rule gives a period. "Actual or estimated turnover" names two periods, so a rule that tests only one of the questions asks. When the chosen question leaves the build, the decision opens again.
- **Limits of the question for an amount.** Code does not ask about "turnover over £500 from completed projects". It also does not ask about "turnover over £500 in the past 3 years". In the first text, "completed" is not about the turnover. In the second one, the question of one year does not give the amount of 3 years.
- **Other sentences with a period.** The question for the group also shows sentences outside the rules that name a period and the amount. The person reads them, and they change no rule and no group. The list has five at most, with the count of all. Sentences come before rows of tables.
- **Limit of the sentences.** When a semicolon joins a period and another rule in one sentence, code takes the whole sentence as that rule. The period then does not keep other rules out of the group.
- In the saved results, it asks one question for 5 rules of the commercial combined specification. One more rule asks alone, because a sentence above it gives a period. It asks none for the motor trade and the property specification.

### Changes after the second run of the commercial combined specification (2026-12-31)

- **A decline that can stop one cover.** The model gave a decline for texts about one cover. The rule then stopped the whole case. SchemeServe has no action that stops one cover (`rules/one-cover.ts`).
  - Code does not read the words of the text. It reads the conditions. A decline can be about one cover when each of its entries tests that the client wants a cover. A client without that cover can still get a quote.
  - The review then asks if the text stops the cover or the whole case. It asks in each wording, also when the text says "decline". The answers are: refer, leave out, or decline.
  - The rule stays a decline until the person answers, also in the compare. So a referral for the same answers makes a pair, and no decline goes away with no question.
  - Code finds the question of a cover in the question set (`spec-cover-words.ts`). It is the same check that decides the place of a cover. A yes or no question with a limit of its own also counts, and a chosen limit in a list. A question that shows only for the answer of a cover counts too.
  - **Limits.** Code can miss a cover whose name does not say that it is one. It then has no limit and no cover beside it. A typed sum insured counts only when it shows for the answer of a cover. The covers of the rating are not used, because that call comes after the rules.
  - A decline that does not test a cover stays a decline with no question, also when the text names a cover.
  - "Do you require X?" and "Would you like X?" count as "Do you want X?", beside a question about a cover. "Do you need to do X?" does not count.
  - The page counts each decline that a choice made a referral, also one that is now part of a referral of another text.
  - **Open limit.** Code reads "Do you need a permit?" beside a cover as a question about a wish for a cover. A decline on it then asks one question too many.
  - **Open limit.** A question that has only the name of a cover, with no limit and no cover beside it, is not found.
  - In the saved runs, 2 declines or fewer ask in each run. In the property specification, these are the two rules on a sum insured of zero.
- **An endorsement for every policy with an exception.** The model gives one entry with no condition and the kind `exception`. This is now a rule that always runs, and the question shows the exception. When a question of the build can test the exception, the result is a fault, and the model corrects it. Code compares the words of the question and of the exception. This compare can be wrong, for example for a question with a name of one word. So after the last call, the exception is a question for the person and not a fault. Each other kind of open text beside no condition is still a fault.
- **The same rule from two texts.** A rule that is exactly a rule of another item goes under that item, also with another reason. The action, the insurer, and the level must be equal. The level can be a choice of the person. The view shows both quotes. The rule has the reasons of both texts, while the field has room (200 characters). The view shows a reason that has no room.
  - Two reasons that differ only in the sign at the end are one reason.
  - Two reasons can each have a number or a name that the other one does not have. The review then asks if it is one rule. Examples are two levels, or two insurers. A name at the start of a reason, or a name of one letter, is not found. An example is a short reason, such as "Refer to Quillfen" and "Refer to Marrowby". In 16 saved runs, this question came two times, both in one run.
- **Not done.** A question with its own check can stop one cover exactly. Core reads the text of a check from `WarningText`, and it does not check a hidden question (`SchemeServe.QuoteApi/DAL/ValidationData.cs`, `BLL/InternalValidationServiceDataProcessor.cs`). Assist does not build such a check yet.
- **A text that disagrees with a rule.** The match reads the specification in small groups. So no call sees that a text of one section permits what a rule of another section declines. The first design had a list of words for this. We removed the list, because it only finds the words that we already know.
  - One more call gets the words of each decline and referral with the whole specification (`rules/opposite.ts`, the task `build-opposites`). It finds two kinds of text: another outcome for the same case, and another amount for the same limit.
  - Code checks each quote. The words must be in the specification, and they must not be the words of the rule. Another amount must have a number that the rule does not have. The page shows the words of the specification, and never those of the reply.
  - The call starts after the reading of the rules, and the person works while it runs. A new reading makes a call only for the rules with new words. A rule that the person accepted opens again only when Assist finds such a text later. The page gives the reason.
  - It is an extra check and not a gate. The import says that the check still runs, or that it failed. A failed call does not start again by itself, and the page has a button for it. A text that it finds is a decision, and it blocks the import as each other decision does.
  - There is no second question when the review already has a pair for the two rules.
  - The other text can also give a rule. The question then names that rule and says that it stays. The person answers for both rules at one place.
  - The person can keep both rules, leave out this rule, or go to the other rule. "Go to the other rule" opens the list with that rule and gives it the focus. The person then uses "Leave out" there. The question goes away while the other rule is out. It comes back when the person takes that answer back.
  - **Removed: "Build only this rule".** This button accepted one rule and left out a rule in another row. So the review had to remember why the other rule was out. Three reviews each found a case where the other rule stayed out with no message. The cases were an undo or a "Leave out", a new reading, and two rules of one text. A lost rule is worse than one more click. An action must not leave out a rule in another row, except when the person chooses for a pair or a group.
  - The state of the build says that the check runs, failed, or left out a rule. The build is then not green. A question with no answer blocks the import.
  - The usage job of the build does not fail with this extra call.
  - **Open limit.** The page can ask one question more than necessary, beside a pair for the same rule.
  - A wider rule can cover the rule of the other text. The question then names the wider rule and says that it stays. "Go to the other rule" goes to the wider rule.
  - **Open limit.** A rule with an exception, or a decline of one cover, has the button "Build it without that part". That button answers both questions and builds both rules. To leave out the other rule, the person goes to it.
  - **Open limit.** The import text can omit a scheme. If the same rule went to a new scheme and to an existing one, the page names only the new scheme. This comes from a reading of the code, and no test shows it.
  - The reply can come after an import. The page then says that the scheme already has the rule, and names the scheme. The person must compare the rule by hand in SchemeServe. Assist knows the scheme only when the import made it. For an import into another scheme, the page says that the scheme has the rule if the import ran.
  - In the first real runs, both efforts found the two planted places in the made-up text. That was so in each of the 6 runs, with no false pair. For the property specification, `max` gave 1 real pair and 0 false ones in two saved builds. `high` gave 1 real pair and 3 false ones. So the effort stays at the default of the model, `max` (`OPPOSITES_EFFORT`).
  - The false pairs of `high` are a referral and a decline of one scale. Code does not remove such a pair, because `max` does not give it. Read this again before a change of the effort.
  - It is on (`CHECKS_OPPOSITES`). With `false`, no call starts. `eval/e4/README.md`, "The texts that disagree", has the steps.
  - **Limits.** A specification of more than 40,000 characters goes in parts, each one with all the rules. The call has only the rules with a condition that Assist can build. It does not have the warnings, the endorsements, or the prices.
- **Open.** We did not build these points:
  - U14: a referral for a large change of the total sums insured, on an adjustment only.
  - U15: a referral for a large increase of the premium, at renewal only.
  - W3: a warning about an absent employer reference number, for a firm that is not exempt.
  - W4: a warning when the parts of an amount do not agree with its total.
  - L1: a check on the start date, such as a maximum number of days ahead.
  - L3: a cover that the client can buy only with another cover for the same property.
  - L6: a cover that is necessary after one answer.
  - F3: a question to the underwriter about a term that the specification does not explain.

### Task 11: The endorsement rules

Each trigger of section 8.1 becomes a rule that adds the endorsement. One earlier rule removes them.

- [x] The check `include-without-remove` of slice 3 finds no problem.
- [x] The rule that removes does not name an endorsement that only a person adds.
- [x] Each trigger that says "accepted" or "restricted" asks the person, or shows as a default that the person can change.
- [x] The import writes the endorsements before the rules.

Decided by Nic on 2026-12-31: build the design of the spec. A colleague showed him that a rule can remove an endorsement and another rule can add it again. So we do not read the stored procedure, we make no manual twins, and we do not wait for Core (R4).

How it works:

- `bundleRules` in `rules/record.ts` puts the rules that remove before all other rules. They are for any insurer and record type `All`.
- The first rules are `Always Run`. Each one removes one endorsement that a trigger adds. So when a person leaves out one endorsement at the import, the other removals stay.
- An endorsement of one property needs a second rule. SchemeServe removes an endorsement from the case or from the matched rows, and one rule does only one of them ([Rule Engine](/docs/rule-engine.md#actions)). So each multi-page question that a trigger reads gets its own rule for each endorsement.
- The condition of that rule is true for each row: the key column is at least the empty text. An exported scheme uses the same condition.
- The rules name only an endorsement that a trigger in the bundle adds. If a person leaves out the trigger, no rule names the endorsement. The import does the same: when each rule that adds an endorsement is out, the rule that removes it goes out too.
- When a person leaves out only the removal, the proposal says that the endorsement can stay on the case.
- A property that is taken off the case can stop the rule that adds an endorsement to a later property ([Rule Engine](/docs/rule-engine.md#what-is-not-known)). Checkpoint 3 tests it.
- The hand over and the import name each endorsement that the rules remove. They say that we did not test one that an underwriter added by hand.

**Dependencies:** Tasks 9 and 10. **Size:** M.

### Checkpoint 3: Nic tests

- [ ] T3, T4, and T12 give the correct endorsements on the correct properties.
- [ ] A second quote changes the answer that gave an endorsement to one property. The endorsement goes away.
- [ ] A trigger about a property adds an endorsement to two properties. A second quote changes the answer of one property. The endorsement goes from that property and stays on the other.
- [ ] On dev, an underwriter adds an endorsement of a trigger by hand, and the trigger is false. Quote again, and write down if the endorsement stays. This does not block the slice.
- [ ] On dev, an underwriter adds an endorsement with no trigger by hand. Quote again. The endorsement stays.
- [ ] On dev, a trigger about a property is true for property 1 and property 2. Take property 1 off, and quote again. Write down if the endorsement of property 2 stays. From the code of the engine, it goes away (`docs/rule-engine.md`, "What is not known").
- [ ] Ben or James uses the endorsements in the app and says what is wrong or missing.

## Phase 4: Warnings

### Task 12: Triggers with "less than" and two conditions

A trigger with two conditions needs both. So the check of a hidden tick box in `result.ts` must then ask for both controlling questions, not one of them. A trigger cannot test a row of another table, so code refuses such a warning.

- [x] `spec-conditions.ts` builds "less than", and a trigger with two or more conditions.
- [x] An empty year of build does not show the warning.
- [x] The conditions of slice 11 give the same result as before.

Notes for Task 13:

- Give the condition of a warning to `withConditions` as an `AskedCondition`. Its field `and` holds the other conditions that must also be true. The section call cannot give `and` or "less-than", so its schema and prompt did not change.
- One rule of the checked result is one condition. Do not copy its test for an empty answer, because `spec-conditions.ts` adds that test to "less than".
- `spec-conditions.ts` has no test for "is-not" and "at-most". It also has none for a count of rows or a total. `result.ts` accepts them in a warning, so Task 13 must build them or give a reason.
- Put a warning about a table in that table. From outside, code refuses "less than" and two conditions on the rows of one table (`rowsTwice`). SchemeServe could match a different row for each condition.
- A warning with entries about two tables needs one question for each table. Code refuses one entry that reads two tables.
- A question with a wrong condition always shows. So check `recordsOf` before you add a warning, and do not add one that is "not-built".
- Add the warnings after the corrections of slice 11. The correction call does not get these conditions, because its reply cannot repeat them.
- `spec-correct.ts` ignores `and` in three places: `permittedConditions`, `lostAnswers`, and `workingConditions`. A correction after the warnings could change or lose a condition with no notice. So remove the warnings before a correction, and add them again after it.
- One question can have 100 triggers of a warning at most (`MAX_TRIGGERS`). With more, the condition is not built.
- The compare now gives a pair for two rules with different conditions of one trigger. It never joins them.

**Dependencies:** none. **Size:** M.

### Task 13: The extra questions

Each warning becomes a required question with its trigger, on the page or in the table of the answer that starts it.

- [x] All six warnings of the test specification are built.
- [x] The question is a text box for details and a tick for a confirmation. The person can change it.
- [x] The compare of slice 11 does not call these questions invented.

What Task 13 decided:

- `withWarnings` in `rules/warning-questions.ts` puts the questions on the finished set each time, as `withAccepted` does for the suggestions. They are never a part of `SpecBuild`. So the compare and the correction of slice 11 do not see them.
- The match and the review must use the set with no warnings. Only the hand over uses `withWarnings.set` of `useRulesReview`.
- A warning that a question can have is `built` in the review. `accepted.warnings` has the warnings with their kind of answer.
- One warning gives one question for each table and one for the policy. "Claims declared" gives two.
- The words of the warning give the first kind of answer. A warning that asks for facts, or that names things with no statement about them, gives a text box. Each other warning gives a tick. The rule is our own. The action `answer` changes it.
- A TableControl permits no tick box, so a warning there always gets a text box.
- For a list, "is-not" is a trigger for each other answer. For a number, "is-not" and "at-most" also test that the answer is not empty.
- Code marks its own conditions with `and`, also as an empty list. Such a condition can have the limit 0, because its trigger also tests that the answer is not empty. A condition of slice 11 still cannot.
- "Is-not" on a tick box needs another condition in the same entry that a person answers first. If not, the question would show from the start.
- Not built, each with a plain reason: a count of rows, a total, and "is-not" on a tick box alone.
- Not built, with a plain reason: a warning whose answers are all on a page that can hide. SchemeServe would still ask for the question on the hidden page.
- When one entry of a warning cannot be built, the whole warning is not built. The reason says that one part stops it, and it gives the cause. It uses the text of a question, not its form name.

Known limits of Task 13:

- An old answer on a hidden page can show a warning on another page. Example: "VetYN is Yes, or LateYN is Yes", with LateYN on a page that LicenceYN=No hides, and an old LateYN=Yes. The question shows on the first page. The broker can answer it, so the quote does not stop. A tick box on a hidden page can do the same, because it has no tick.
- A form name can change when the person leaves out another warning. With three warnings of the same text, the second one ends with `Repair2`. After the person leaves out the first one, it ends with `Repair`. This has an effect only when a person hands over again after an import.

Notes for Task 9 and the view:

- Give `review.withWarnings.set` to the hand over, not `result.build.set`. Show `withWarnings.notAdded` when it is not empty.
- The view shows `item.warning`: the kind of answer, the places in `added`, and `reason` for a warning that has no place. `can.answer` permits `setAnswer`.

**Dependencies:** Tasks 6, 8b, and 12. **Size:** M.

### Checkpoint 4: Nic tests

- [ ] Each warning shows on a quote on dev. The broker answers it and continues.

## Phase 5: Quality and hand over

### Task 14: The answer key and the score of E4

Draft the key during Phase 2, so that the review by the underwriter does not hold the end.

- [ ] An underwriter approves the key, with name and date.
- [ ] The score gives complete, correct, invented, and dropped items, each on its own.
- [ ] The worst of three runs passes the marks that the underwriter set before the runs.

`ss-assist-app/eval/e4/rules-key-draft.md` is the draft for the underwriter. It has sections 7.1, 7.2, and 8.1, and six notes of section 5.3. It does not have the warnings or the wording of the endorsements. No code reads it yet.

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

- Tasks 1, 2, and 4 do not depend on each other.
- Task 12 can run beside Phase 2.
- After Task 4, Task 10 can run beside Tasks 5 to 9.
