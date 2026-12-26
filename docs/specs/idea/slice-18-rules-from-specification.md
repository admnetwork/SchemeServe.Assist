---
type: Reference
title: "Slice 18: Rules, warnings, and endorsements from a specification"
description: The idea for a slice that builds the rules, the warnings, and the endorsements of a written specification. It has the parts that exist, the design, the known gaps, and the questions before the spec.
tags: [idea, build, specification, rules, endorsements, validators]
timestamp: 2026-12-25T00:00:00Z
---

# Slice 18: Rules, warnings, and endorsements from a specification

Status: draft stub, for Nic to review. It has no spec and no plan. The number 18 is provisional.

## Why

On 2026-12-25, Nic tested the build from a specification and expected the referral and decline rules in it.
The build makes the question set only. It put 35 of the 41 sections of the test specification on no page.
The page did not say that Assist cannot build those sections yet.

James said on 2026-12-03 that rules and endorsements take the most time in a new build ([slice 11](/docs/specs/doing/slice-11-build-from-specification.md)).

## What the person gets

1. The person builds the question set from a specification, as today.
2. Assist reads the rules, the warnings, and the endorsements of the same specification.
3. The person sees each one in words, beside the text that it came from. Each one has a state: built, needs a decision, or not built with a reason.
4. The built bundle holds them. The import that exists today shows the exact change and writes it after Confirm.

## What exists

| Part | Where | Use here |
|---|---|---|
| Read a specification into sections | `src/domain/build/spec-sections.ts` | As it is |
| Create a rule | `createRule` in `src/client/rules.ts`, called by the import only | As it is |
| Rules and endorsements in a bundle, with the mapping of ids | Slices 7 and 10 | The built bundle must fill these parts. Today `built-bundle.ts` gives an empty list for both. |
| A rule in words | `src/domain/rules/words.ts` | The review shows each new rule in the same words. |
| The rules view with its warnings, and the rule test on a case | Slice 3 | The person can test the new rules after the import. |
| The endorsement file and its load | `src/domain/build/endorsements/` | The reader of the specification can give the same shape. |

All paths start at `ss-assist-app/`, unless they start with `docs/`.

The experiment `ss-intent-assistant` has the design for the missing step, in `src/operations.ts` and `docs/specs/doing/scheme-config-writes.md`:

- The operation `add_rule` has the kinds refer, decline, endorse, and document.
- The operation `add_endorsement` keeps the identifier of the specification.
- The operation `add_validator` has a warning text.
- The model gives form names and values. Code gives each id, and the person picks each insurer.

The status of that spec is "code complete", and it waited for a last test by Nic. This stub did not measure its quality. Carry over the design, not the code.

## The first test

The test is `inputs/Property Owners Spec - fake.txt`, the specification of E4.

| Section | Items |
|---|---|
| 7.1 Referral rules | 22 |
| 7.2 Decline rules | 12 |
| 7.3 Validation warnings | 6 |
| 8 Endorsements | 10, and 8.1 gives a trigger for each one |

E4 needs an answer key for these items. An underwriter must approve the key.

## What makes it hard

The tables look simple. These cases from the test specification are not:

1. **Rules outside the rules section.** The notes of the questions hold rules that section 7 does not have. Examples: refer over 5 storeys, decline a flat roof over 75%, and refer when nobody inspects an empty property. A read of section 7 alone loses them.
2. **Sections that disagree.** 7.1 refers a property outside England, Wales, and Scotland. 7.2 declines a property in Northern Ireland with no prior agreement. The person must choose. The model must not.
3. **"Any" and "or".** All conditions of a rule must be true for the rule to fire (Assist's reading `ALL_CONDITIONS`). So "any declaration answered No" needs one rule for each of the 6 declarations.
4. **Totals and rows.** "Total buildings sum insured over GBP 5,000,000" adds up all the properties. It needs a formula or a calculated question.
5. **Decisions of an underwriter.** The trigger "Subsidence history accepted with restriction" depends on a decision, not on an answer. Assist cannot build that trigger from the question set.
6. **A question that does not exist.** "Awaiting demolition" has no question. The suggestions of slice 11 Task 34 can already ask for one.

## The gap for warnings

The specification wants a message that the broker reads, and then the broker can continue.
Example: "Flat roof over 25%" gives "Please confirm the roof condition, age, and maintenance arrangements."

SchemeServe can put a message on an answer. The question set calls this a validator. It is the same kind of message as "This question is required".
In the API, the message always comes with a refusal: the answer is not valid. Assist does not send a quote that is not valid.

- Core gives the text of the validator as the error of the question (`SchemeServe.QuoteApi/DAL/ValidationData.cs:818`).
- One answer with an error makes the whole quote `Invalid`. See `SchemeServe.QuoteApi/BLL/InternalValidationServiceDataProcessor.cs:432-447` and `ValidationService.cs:254`.

So a 30% flat roof could never pass that message, because the roof does not change.
This comes from the API source. Nobody tested it on the quote screens, which can behave in another way.

**Decision (Nic, 2026-12-25): use a trigger.** A trigger shows a question only when an earlier question has a certain answer.
The broker sees the text of the warning as an extra question, answers it, and continues. An empty hidden question does not stop the quote, so the extra question can be required.
Nic said that a tester used this through the API and that it should work. This stub has not seen those results.

Slice 11 already builds triggers, in `src/domain/build/spec-conditions.ts`. It has three tests: "is", "more than", and "at least". Each trigger that it builds has one condition.

| Warning | What the trigger needs | Slice 11 can build it |
|---|---|---|
| Flat roof over 25% | More than 25 | Yes, if the answer is a number |
| Contents sum insured over £250,000 | More than 250,000 | Yes, if the answer is a number |
| Claims declared | Is "Yes" | Yes, if the question is a yes or no question |
| Unoccupied property declared | Is "Yes" | Yes, if the question is a yes or no question |
| Built before 1900 | Less than 1900 | No. There is no "less than" test. |
| Buildings sum insured over £1,000,000, and no valuation in the last 5 years | Two conditions that are both true | No. Each trigger has one condition. |

SchemeServe has both missing parts. `LESS_THAN` is in `SchemeServe.QuestionSetsApi/Models/QuestionSets/Rule.cs`, and all the conditions of one trigger must be true (`InternalValidationServiceDataProcessor.cs:345-367`). So the work is in Assist only.

For a warning about one property of a table, put the extra question in that table. Then the broker answers it for that property.

**Decision (Nic, 2026-12-25): the type of the extra question.** Use a required text box when the warning needs details, such as the roof condition. Use a required tick when the broker only confirms something, such as complete claims details.

## Proposed design

1. **Find.** Code finds each table row and each note that can hold a rule. The model marks the ones in plain sentences. Each one is a unit with its text.
2. **Match.** The model gives the kind, the form names, the tests, the values, the reason, and the authority level of each unit. It uses only the questions of the build.
3. **Refuse faults.** Code refuses a form name, an option, or an endorsement that does not exist. Code sends only the faults again, as slice 11 Task 33 does.
4. **Compare.** Code finds two units that disagree, and two that are equal. The person decides.
5. **Review.** Each rule shows in words, beside the quote from the specification. The total of the states equals the count of units.
6. **Hand over.** The bundle holds the rules and the endorsements. The import maps the insurers and writes after Confirm.

The endorsements go first, because an endorsement rule names an identifier that must exist.

The wording in the test specification is a summary, not legal text. Assist keeps the text that the specification gives, and marks a summary as "Wording needed". The model never writes the wording of an endorsement.

## Do first

These two changes are small, and they do not need this slice:

- The plan names the parts that Assist cannot build yet, with counts, such as "Referral rules: 22 found, not built yet".
- The text "When a section must be built, make the plan again" goes away for these sections. A new plan cannot build them.

## Not in this slice

- Ratings. [Slice 12](/docs/specs/doing/slice-12-ratings.md) part B has them.
- Documents, the statement of fact, the policy schedule, and the bordereau.
- Rules on a scheme that exists. The first release is for a new scheme.

## Known limits of SchemeServe

- The API cannot take a rule off a scheme. Slice 11 builds a new scheme, so a wrong rule is on the new scheme only.
- A patch can change an unrelated rule when the actions of a rule have parameters. This is item 5 of [R2](/docs/core-issues/r2-rule-patch-skips-row.md). The text of item 5 is still on the branch `feat/slice-15-t16-rule-parameters`. Refer and Decline have parameters. So the review must come before the create, because a later correction is not safe.

## Open questions

Ask Ben and James about how to build a scheme. For what a broker sees and fills in to get a quote, ask a person in Wonderwriters who supports brokers. Nic has not named that person.

1. Do the extra questions of the warnings work well for a broker? See [The gap for warnings](#the-gap-for-warnings). This question does not block the slice.
2. Must each rule be for one insurer, or for any insurer, by default?
3. The rewrite brief records a convention of Bespoke: a "Remove Endorsement" rule runs before each "Include Endorsement" rule. Must Assist build that pair?
4. Can Ben or James approve the answer key for the 22, 12, 6, and 10 items?
5. Is this slice before or after the rating generator of slice 12 part B? Proposed: before it.
