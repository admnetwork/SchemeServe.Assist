---
type: Guide
title: "Spec: Slice 18, rules, warnings, and endorsements from a specification"
description: Build the referral rules, decline rules, warnings, and endorsements of a written specification, on top of the question set of slice 11. Each item of the specification is built, needs a decision, or is not built with a reason. The import writes after one Confirm.
tags: [spec, slice-18, build, specification, rules, endorsements, triggers, model, write]
timestamp: 2026-12-26T00:00:00Z
---

# Spec: Slice 18, rules, warnings, and endorsements from a specification

Status: approved by Nic, 2026-12-26. The tasks are in [the plan](slice-18-rules-from-specification-plan.md).
Depends on: [Slice 11](slice-11-build-from-specification.md) for the question set build. [Slice 7](slice-7-scheme-export-import.md) and [Slice 10](slice-10-copy-gaps.md) for the bundle and the import. [Slice 3](../done/slice-3-rules-view.md) for rules in words and the rule test.

- [Objective](#objective)
- [Decisions](#decisions)
- [How SchemeServe runs a rule](#how-schemeserve-runs-a-rule)
- [The first test](#the-first-test)
- [The design](#the-design)
- [Project and module structure](#project-and-module-structure)
- [Commands and code style](#commands-and-code-style)
- [Testing strategy](#testing-strategy)
- [Boundaries](#boundaries)
- [Success criteria](#success-criteria)
- [Risks](#risks)
- [Open questions](#open-questions)

## Objective

On 2026-12-25, Nic tested the build from a specification and expected the referral and decline rules in it.
The build makes the question set only. It put 35 of the 41 sections of the test specification on no page. It did not say that Assist cannot build them yet.
James said on 2026-12-03 that rules and endorsements take the most time in a new build.

With this slice, the person gets a scheme that also refers, declines, warns, and adds endorsements:

1. The person builds the question set, as today.
2. Assist reads the rules, the warnings, and the endorsements of the same specification.
3. The person sees each one in words, beside the text that it came from. Each one is built, needs a decision, or is not built with a reason.
4. The import shows the exact change and writes it after one `Confirm`.

The users are the internal underwriters, such as James and Ben, and Nic.

## Decisions

| Topic | Decision |
|---|---|
| Order | This slice comes before the rating generator of [slice 12](slice-12-ratings.md) part B, because the rules inform the ratings (Nic, 2026-12-26). |
| Insurer | A rule applies to any insurer when the specification names no insurer (Nic, 2026-12-26). The person can change it in the review. |
| Warnings | A warning becomes an extra question with a trigger (Nic, 2026-12-25). |
| Answer to a warning | A required text box when the warning needs details. A required tick when the broker only confirms something (Nic, 2026-12-25). |
| Remove, then include | Each endorsement that a rule adds is removed first, and then added again if it still applies (Nic, 2026-12-26). |
| Endorsements that say "accepted" | The person chooses for each one: a rule adds it when the answer is declared, or the underwriter adds it by hand. The default is the rule for HMO, listed building, and building works (Nic, 2026-12-26). |
| Tests by Nic | Nic does not test the build again until this plan is better (Nic, 2026-12-25). |

## How SchemeServe runs a rule

Core has no source for the rule engine. It is in the package `admSchemeServeDBLib`. On 2026-12-26 an agent read a decompiled copy of version `4.0.0-ci-2026-08-07.1`.
Core uses the build of 2026-11-02, which is not on this machine. The rule classes are the same in the builds of 2026-06-24, 2026-07-13, and 2026-08-07. Nic says that the engine has not changed for a long time. So the copy is a good source. The stored procedures are not in the package.

Nobody tested these facts one by one on dev. Nic dropped that test (2026-12-26), because the use of the rules in the app shows more. [Rule Engine](../../rule-engine.md) has more facts and the details.

| Fact | Class in the package | Effect on this slice |
|---|---|---|
| All conditions of a rule must be true. | `RuleConditions.Evaluate` | "Or" over different questions needs one rule for each question. |
| A condition on a property question is true when it matches one or more properties. | `RuleCondition.EvaluateMultiItem` | "Any property" is the normal behaviour. |
| With a key column in the table, two conditions must match the same property. With no key column, they can match different properties. | `RuleCondition.AddToMultiRowList` | Slice 11 already gives a new property table a key column. Code refuses such a rule on a table with none. |
| The engine counts the values by position, and leaves out a property that has no stored answer. A later condition can then match the wrong property, or be true with no match. Two conditions on two tables have the same problem. The engine can read the conditions in any order. | `Endorsement.GetTableChildValues`, `RuleCondition.AddToMultiRowList` | A rule with two conditions, one of them on a question that a trigger hides, is a risk. The tests of Checkpoint 2 include one. |
| With a key column, a rule adds one referral for each property that matches. The reason ends with the key, such as the address. With no key column, it adds one referral with the plain reason. | `EndorsementReferWrapper.Execute` | The underwriter sees which property caused it only when the table has a key column. |
| An endorsement goes on each property that matches only for a multi-page question with a key column. For a table, or with no key column, it goes on the case one time. | `EndorsementIncludeEndorsementWrapper.Execute` | "Property-specific" endorsements need a multi-page question with a key column. They do not work on a table. |
| An endorsement that a rule adds stays until a rule or a person removes it. | `EndorsementRemoveEndorsementWrapper` and the convention of 2026-11-23 | Each "include" needs an earlier "remove". |
| A scheme setting skips a referral when the case has a cleared one with the same full reason, with the key of the property. There is one setting each for new business, renewal, and adjustment. | `Endorsement.Refer` | Two referral rules must not have the same reason. |
| An empty answer is less than any number, because the engine compares it as text. Core stores an empty answer for each hidden property question, so this applies to those too. | `RuleCondition.EvaluateString` | A "less than" rule needs a second condition, or it fires on an empty answer. |
| The engine works out a test value as a formula before it compares it. It does not do so for an empty test value, or for operators such as `Contains`, `Contained_In_List`, and `Regular_Expression`. | `RuleCondition.Evaluate` | "Equal to" with a text such as "Grade II*" can give a wrong value. Look at such a rule in the first build. |
| A decline does not stop the later rules. | `Rules.RunRules` | A case can be declined and also have referrals. |

The first two facts confirm the reading `ALL_CONDITIONS` and settle the reading `MULTI_ROW_READINGS` of slice 3. The rule test shows "not evaluated" today when only some properties match. It can give an answer after Task 1.

## The first test

The test is the specification of E4, `inputs/Property Owners Spec - fake.txt`.

| Section | Items |
|---|---|
| 7.1 Referral rules | 22 |
| 7.2 Decline rules | 12 |
| 7.3 Validation warnings | 6 |
| 8 Endorsements | 10 |
| 8.1 Endorsement trigger rules | 10 |

The tables look simple. These cases are not:

1. **Rules outside section 7.** The notes of the questions hold more rules. Examples: refer over 5 storeys, decline a flat roof over 75%, and refer when nobody inspects an empty property.
2. **Sections that disagree.** R3 refers a property outside England, Wales, and Scotland. DCL4 declines one in Northern Ireland. Section 14 says that the client must still decide.
3. **"Any declaration answered No".** It needs one rule for each of the 6 declarations.
4. **"Unless agreed".** DCL4, DCL8, and DCL9 depend on an agreement that no question records.
5. **"Accepted".** Endorsements 0004 to 0009 depend on a decision of the underwriter, such as "Subsidence history accepted with restriction".
6. **Totals.** R4 counts the properties. R5 adds up their sums insured.
7. **A question that does not exist.** "Awaiting demolition" and the country of a property have no question.

## The design

### Find

Code splits the specification into units: one for each table row and each note that can hold a rule. The parts of slice 11 Task 34 already give each row with its header.
The model gives each unit a kind: referral, decline, warning, endorsement, endorsement trigger, or no rule. A unit of kind "no rule" stays in a closed list, so that the person can find a wrong one.

### Match

The model gives one entry for each unit, with one result for each rule in it. A result has the conditions, the reason, and the authority level or the endorsement, from the questions of the build.
A unit can hold more than one rule, such as a referral over one limit and a decline over a higher one.
The model never gives an id, a type number, or an insurer id. Code gives those.

| Specification | SchemeServe |
|---|---|
| A question of the policy | `Get Answer` |
| A question of a property | `Get Multipage Child (by name)` |
| The number of properties | `Table Row Count` |
| The total of a property question | `Table Column Total` |
| Refer | `Refer`, with `AuthLevel` and `Reason` |
| Decline | `Decline`, with `Reason` |
| Endorsement | `Include Endorsement`, with `EndorsementValue` |

Each rule has record type `All` and status `Quotation`, as the experiment read on dev. "Or" over different questions gives one rule for each question, and the review shows them as one item.

### Refuse faults

Code refuses a question, an answer, or an endorsement that does not exist. It also refuses a number test on a text question, and a condition with no value.
It sends only the faults back to the model, one time. After that, a unit with a fault is "not built" with the reason.
Code also finds these problems, and the person decides:

- Two units that disagree about the same answer.
- Two units that are the same, such as a note and a row of section 7. The person sees one item with two sources.
- Two referrals with the same reason. Code adds the reference of the rule, such as "R8", to make each one different.
- A trigger that needs an agreement or a decision. The choices are: build it with no exception, add a question, or leave it out.
- A rule that needs a missing question. The choice is to accept a suggested question, as in slice 11 Task 34.

### Endorsements

The endorsements go to the library first, because a rule names an endorsement by its identifier.
Assist keeps the text that the specification gives. When that text is only a summary, the item has the mark "Wording needed". The model never writes the wording of an endorsement.
One rule with `Always Run` removes the endorsements that the built rules add. It runs before them. For an endorsement of one property, one more rule matches each property and removes it there. The two rules do not name an endorsement that only a person adds. We did not test what happens when an underwriter adds an endorsement of a trigger by hand.

### Warnings

A warning becomes a question that shows only when its trigger is true. The text of the warning is the text of the question. For a warning about one property, the question is in the property table.
The extra question is required. An empty hidden question does not stop a quote, so the other quotes continue.

SchemeServe also has a message on an answer, the validator. It is not the correct tool here. The answer is not valid until it changes, and a flat roof of 30% does not change (`SchemeServe.QuoteApi/BLL/InternalValidationServiceDataProcessor.cs:432-447`).

`spec-conditions.ts` builds triggers with the tests "is", "more than", and "at least", and one condition each. This slice adds two things that SchemeServe already has:

- "Less than", for "built before 1900".
- Two conditions in one trigger, for "buildings over £1,000,000 and no valuation in the last 5 years".

### Review

The review has one list for the rules, the warnings, and the endorsements. Items that need a decision come first. Each item shows the rule in words and the quote from the specification.
The counts always add up: built, needs a decision, left out, and not built equal the number of units.
The long-panel design is in `design/PROMPT-long-panels.md`. This slice uses that pattern when it is ready, and does not wait for it.

### Hand over

The built bundle holds the rules and the endorsements. Today `built-bundle.ts` gives an empty list for both. The import then maps the types, shows the proposal, and writes after `Confirm`.
The write order is: question set, publish, endorsements, rules.
The rating generator of slice 12 part B gets the same list. It can then see which answers refer or decline, and does not rate a risk that the scheme declines.

## Project and module structure

All paths start at `ss-assist-app/src/`.

| Module | Work |
|---|---|
| `domain/build/rules/units.ts` | New. The units of the specification, with their source. |
| `domain/build/rules/result.ts` | New. The shape of one result, and the faults that code refuses. |
| `domain/build/rules/compare.ts` | New. Units that disagree or are the same. |
| `domain/build/rules/record.ts` | New. The rule record and the endorsement record of the bundle. |
| `domain/build/spec-conditions.ts` | Change. "Less than", and more than one condition. |
| `domain/build/built-bundle.ts` | Change. Rules and endorsements in the bundle. |
| `domain/build/rules/match.ts`, `match-reply.ts`, `shown-when.ts` | New. The groups of units, the input and the reply of the match call, and the results of each unit. |
| `worker/prompts/build-rules.ts` | New. The prompt of the match call. |
| `jobs/build/useRuleMatch.ts` | New. The match calls, with stop and "Run again". |
| `ui/build/RulesReview.tsx` | New. The review list. |

These parts stay as they are: `createRule` in `client/rules.ts`, `domain/bundle/import-rules.ts`, and `domain/build/endorsements/`. `domain/rules/words.ts` only gets words for `Table Column Total`.
The experiment has a design for the same rule shape, `add_rule` in `../ss-intent-assistant/src/operations.ts`. Carry over the design, not the code.

## Commands and code style

`CLAUDE.md` has the commands. Each task uses `pnpm test:changed` and `pnpm typecheck` in the queue. The gate runs one time for each merge to `main`.
The code follows slice 11. The modules in `domain/` are small and pure. The prompt has its own module, with a strict schema, and each model call streams. The texts of a view are in one constant.

## Testing strategy

- **Unit tests** use made-up units and a fake model. Each refusal has a test that fails without it.
- **E4** gets an answer key for the rules, warnings, and endorsements. An underwriter approves it. The method is in [Model Quality](../../model-quality.md).
- **The scenarios of section 13** of the test specification are the test on dev. T3 to T9 and T12 are about rules and endorsements. One example is T3: an HMO property gives a referral and the HMO endorsement.
- **The rule test of slice 3** runs the built rules on a case.

## Boundaries

Always:

- Show the source text of each item. Never drop a unit silently.
- Let the person decide when two sections disagree.
- Send one `Confirm` for the write.

Ask first:

- A new kind of rule, such as a document rule or a commission rule.
- A change to a contract that slice 7 or slice 10 uses.

Never:

- Let the model write an id or the wording of an endorsement.
- Write a rule to a scheme that exists. The first release is for a new scheme.

Not in this slice: ratings, documents, the statement of fact, the policy schedule, and the bordereau.

## Success criteria

1. Each unit of the test specification has a state, and the counts add up.
2. Each item of the approved answer key is built or has the correct reason. The worst of three runs counts.
3. No built rule has a condition that the specification does not support.
4. The conflict about Northern Ireland, the three "unless agreed" declines, and the endorsements that depend on a decision each ask the person.
5. The six warnings show on a quote on dev, and a broker can answer each one and continue.
6. On dev, T3 to T9 and T12 give the results of the specification. The parts of T4 and T8 about loadings are for slice 12.
7. Nic builds the scheme from the specification to a referred quote with no work in the admin screens, apart from the ratings.

## Risks

| Risk | Impact | Action |
|---|---|---|
| The engine on dev is not the same as the copy that the agent read. | Low | The rule classes did not change over three builds. The Wonderwriters use the rules in the app. |
| Two conditions match the wrong property. | High | The test cases of Checkpoint 2 include such a rule. If it fails, code refuses that pair of conditions, or uses a calculated question. |
| A wrong rule is hard to correct after the import. The API cannot take a rule off a scheme, and a patch can change an unrelated rule. | High | The review comes before the write. The scheme is new, so the person can build it again. |
| A rule that always runs and removes an endorsement does not remove it from one property. | High | One more rule matches each property and removes it there. The test cases of Checkpoint 3 change an answer and look if the endorsement goes away. |
| With no ratings, SchemeServe refers each quote, because the premium is zero. | Medium | The tests on dev read the reasons of the referral, not only the status. |
| The type table of rules is known for dev only. | Medium | The import asks the person to confirm the types on the other environments, as today. |
| The model reads a note as a rule when it is not one. | Medium | The key counts invented rules. The person sees the source of each item. |

## Open questions

1. Who approves the answer key of E4 for the rules? Proposed: Ben or James, because this is scheme building. It must have an answer before Task 14.

A person in Wonderwriters who supports brokers reads the text of the six extra questions. Nic has not named that person. It does not block the slice.
