---
type: Reference
title: "SchemeServe Rules"
description: The rules that a specification build uses, their sources in the files of Jess, and the differences from Core.
tags: [reference, standards, slice-11, question-set]
timestamp: 2026-12-24T00:00:00Z
---

# SchemeServe Rules

- [The files](#the-files)
- [How a rule gets into Assist](#how-a-rule-gets-into-assist)
- [How to take a new version](#how-to-take-a-new-version)
- [The rules](#the-rules)
- [Conditions](#conditions)
- [What Assist does not use](#what-assist-does-not-use)
- [Differences for Jess](#differences-for-jess)
- [Open points for Nic](#open-points-for-nic)

## The files

Jess owns the files. They hold her rules for an AI that helps a person build and sell a product in SchemeServe. Nic cleared them for this repo on 2026-12-24. Do not edit them. The version is 23.

| File | Prefix here | Holds |
|---|---|---|
| [01-SchemeServe-Core-Grounding-v23.md](schemeserve-rules/01-SchemeServe-Core-Grounding-v23.md) | 01 | Terms, workflows, and limits |
| [02-SchemeServe-Build-Configuration-Standards-v23.md](schemeserve-rules/02-SchemeServe-Build-Configuration-Standards-v23.md) | 02 | The rules for a build |
| [03-SchemeServe-Examples-Evidence-Pack-v23.md](schemeserve-rules/03-SchemeServe-Examples-Evidence-Pack-v23.md) | 03 | Examples and test evidence |

A section "Version NN" gives the history of a rule. A later version replaces an earlier one.

The example of the files is the Property Owners product of E4. So the files hold answers of E4. Never send a part of them to a model.

## How a rule gets into Assist

The rules are records in `ss-assist-app/src/domain/build/schemeserve-rules.ts`. A rule gets in when each of these points is true:

1. It is general. A pattern that only one example product shows is not a rule.
2. No later section of the files replaces it.
3. It agrees with Core. When the two differ, Core wins, and the difference goes in [Differences for Jess](#differences-for-jess).
4. The build can follow it. The ops are `add-page`, `add-question`, `add-table`, `add-columns`, and `add-option`.
5. Its text is in our own words, with an example from another kind of insurance.

Code applies a rule when it can decide without a guess. It blocks only what Core refuses or what an earlier convention of Assist refuses. For a rule about style, it gives the person a note after the build (`spec-rule-notes.ts`). A note never blocks a section or the import. The prompt holds each rule that the model must follow.

Tests compare the records with this page and with the headings of the files. `eval/e4/prompt-names.test.ts` fails when a prompt holds a form name, a page title, or an option that only the expected set of E4 gives. It ignores case, and it also finds a name inside a longer word or as separate words.

## How to take a new version

1. Put the new files in `docs/schemeserve-rules/`, unchanged. Remove the old ones.
2. Compare the two versions. Read each new "Version NN" section, and each correction.
3. Change `RULE_FILES`, the records, and this page. Check each new API rule against Core.
4. Check each entry of [Differences for Jess](#differences-for-jess) again. Remove an entry that the new version corrects.
5. Run `pnpm test`.
6. Run E4 with no other test run, and record the result in [Model Results](model-results.md).

## The rules

"Prompt" means that the list of rules in the prompt states the rule. "Numbered" means that the numbered rules of the prompt state it already. The record of each rule gives the lines in Core.

| Rule | Call | Prompt | Code | Source |
|---|---|---|---|---|
| `page-order` | plan | Prompt | | 02, Typical Question-Page Flow |
| `separate-pages` | plan | Prompt | | 02, Typical Question-Page Flow |
| `no-cover-details-title` | plan | Prompt | Note | 02, New Question Sets |
| `no-question-sections` | plan | Prompt | | 02, Product Architecture and Build Order |
| `specification-system-id` | section | Prompt | | 02, System-ID Reference Forms |
| `business-concept-name` | section | Prompt | | 02, Canonical Naming Standard |
| `no-type-prefix` | section | Prompt | | 02, Naming Rules |
| `yes-no-suffix` | section | Prompt | Note | 02, Naming Rules |
| `form-name-style` | section | Numbered | Note | 02, Naming Rules |
| `reserved-name` | section | Numbered | Check `reserved-form-name` | 02, Reserved System IDs |
| `unique-name` | section | Numbered | Check `unique-form-name` | 02, Save Validation Checklist |
| `client-types` | section | Prompt | Note | 02, Client-Linked Question Types |
| `client-person-or-company` | section | Prompt | Note | 02, Client-Linked Question Types |
| `start-date-type` | section | Prompt | Note | 02, Approved Question-Type Catalogue |
| `amount-types` | section | Prompt | | 02, Question-Set JSON Generation Corrections |
| `several-answers` | section | Prompt | | 02, Control Selection Decision |
| `repeated-items` | section | Prompt | | 02, Claims |
| `no-table-in-table` | section | Numbered | The build refuses it | 02, Non-Nesting Rule |
| `one-key-question` | section | Numbered | The build sets the key | 02, Matrix Key-Question Standard |
| `neutral-text` | section | Prompt | | 02, Allowed and Prohibited Content |
| `no-broker-identity` | section | Prompt | | 01, Broker Information |
| `cover-details-follow` | section | Prompt | | 02, Typical Question-Page Flow |
| `cover-per-item` | section | Prompt | | 02, SinglePage vs MultiPage |
| `required-by-default` | section | Prompt | | 02, Requiredness and Conditional Follow-Ups |
| `conditional-question` | section | Numbered | The build makes the trigger | 02, Trigger Design |
| `reset-if-hidden` | section | | The build sets it | 02, Default When the Specification Is Silent |
| `all-quote-types` | section | Numbered | | 02, Journey Defaults |
| `no-prompt-option` | section | Prompt | Note | 01, Version 19 Authoritative Page-Level Validator Structure |
| `no-calculated-value` | section | Prompt | | 01, Core Terminology |
| `no-total-type` | section | Prompt | Note | 01, AI Guardrail |

The numbered rules of a prompt win over the list. So a numbered rule names the exception when a rule of the list limits it. These are rules 2, 7, 14, and 15 of the section call, and rule 4 of the plan call.

These rules add to the words of the files, or differ from them:

- `required-by-default`: the files make a follow-up question required when its trigger shows it. The build does the same since Task 31. Core does not check a hidden question (QA `BLL/InternalValidationServiceDataProcessor.cs:395-421`), so a hidden required question does not stop a quote. When Assist cannot build a condition, the question always shows. Code then makes it optional.
- `required-by-default`, the ruling of Nic (2026-12-24): required or optional follows the specification with no exception. This also applies to a column of a MultiPage. Core always checks the first row of a MultiPage. So a quote needs one item when the MultiPage has a required column.
- `required-by-default`, for a `TableControl`: Core checks a required column also when the table has no rows. It then refuses the quote (QA `BLL/InternalValidationServiceDataProcessor.cs:50-95`, `DAL/ValidationData.cs:152-155`, `:738-771`). So these columns stay optional. A column that depends on another column of its table can be required. With no answer in the row, the condition is not true, so Core does not check the column.
- `required-by-default`, for a `MultiPage` that can be empty (`table-can-be-empty` in `spec-compare.ts`): the specification can say that the table can have no item. Code then keeps its columns optional. Core always checks the first row of a MultiPage. So with a required column, Core refuses each quote with no item (QA `BLL/InternalValidationServiceDataProcessor.cs:84-93`). This is a decision of the build, not of the files. Nic was told of it on 2026-12-24, and he can change it.
- `required-by-default`, for a question with more than one answer: each answer has its own tick box, and code makes each box optional. Core refuses a quote when a required tick box is empty.
- The correction call gets the rules of a section. Three rules have another text there (`correction` in `schemeserve-rules.ts`), because the reply of that call has no `notBuilt`.
- `cover-per-item`: this is a ruling of Nic (2026-12-24). The files give only the difference between a question of the policy and a question of each item. The rule applies to each trade. The model does not always obey the rule. So `spec-place.ts` also moves such a cover to its MultiPage, when a condition or the checklist proves that its sum insured depends on it. It also moves a cover that the specification clearly asks for each item. When code is not certain, the question stays on its page and the person gets a doubt. A cover that the specification clearly gives to the whole policy stays on its page.
  - `add-columns` can add the question when the plan put its section on another page. The table must be in the set at that time. If it is not, the question goes on the page, and the model names the table.
  - If each question of a section goes in the table, code keeps no empty page. The next section of the page adds the page.
  - `separate-pages` has no conflict with this rule. The plan sees only the titles. The page of the optional covers holds the covers of the policy.
- `no-broker-identity`: Nic changed this rule on 2026-12-24. The files say that SchemeServe knows the broker from the sign-in. But a case can come through a broker or be direct. So the build has each broker question that the specification asks for, and no other one.
- `reset-if-hidden`: Core clears an answer to the default value only (QA `BLL/InternalValidationServiceDataProcessor.cs:270-276`). A built question has no default value, so only the quote form can clear the answer. The code of that form is not in the repositories that we read. Test it on dev.
- `yes-no-suffix`: this is the default of Assist. The files ask for `YN` only "where the product follows that convention". A system ID in the specification wins.
- `client-person-or-company`: the files say not to guess, and to ask the product owner. The build cannot stop to ask. So it uses `Client.CompanyName`, and the model names the doubt in `notBuilt`. The reason is in Core:
  - `Client.CompanyName` takes a name in one field, and Core uses it as the name of a new client.
  - `Client.ContactName` has a title, a first name, and a surname. A company cannot fill them.
- `start-date-type`: the files describe `ExpiryDate` as "Date entry for expiry fields". The type is in Core, but not in the column lists of a table (QSA `Models/SchemeServeObjects/QuestionControlTypes.cs:346`, `:465-515`). No code in Core reads the expiry date of the policy from this type. The request gives it (QA `BLL/CaseRecordCreationService.cs:395`, `:422`).
- `no-calculated-value`: the files describe calculated values, but they do not forbid a question for one. The rule covers only the premium, the tax, and the commission of this quote. It keeps a value that a person enters.
- `page-order`: the files end with "Additional information". A page for declarations is only in the Property Owners example, so the rule does not name one.
- `neutral-text`: the files give this rule for the help text. The ops have no help text. So the rule is about the text of the question, which the files also want neutral (02, "Required Remediation").
- `separate-pages`: the files give a page of its own to the optional covers only. They list the main risks and the claims as steps of the order. The page for the repeated items also agrees with `multipage-own-page` in [Acturis Conventions](acturis-conventions.md).

## Conditions

A condition names the question that controls another one, and the answers that show it. The model gives the names and the answers. Code makes the trigger in `spec-conditions.ts`. The comment at its start gives the contract of Core, with the lines.

| Controlled item | Controlled by | Built |
|---|---|---|
| A question or a table | A question on any page | Yes |
| A column | A column of the same table | Yes, for each row |
| A column | A question outside a table | Yes, for all rows |
| A question or a table | A column of a MultiPage | Yes, when one row matches. No, when the MultiPage has a condition of its own. |
| A question or a table | A column of a TableControl | No. Core never reads the row `_Row#0` of a TableControl (QA `BLL/InternalValidationServiceDataProcessor.cs:71-129`). |
| A column | A column of another table | No. Core tests the row with the same number in the other table (QA `BLL/RuleEvaluationService.cs:69-78`). |

- When a table hides, Core still tests the old answers in its rows (QA `BLL/RuleEvaluationService.cs:111-121`). A question outside the table would then show and stop the quote. So Assist does not build that condition when the table has a condition of its own.
- Core never adds the row `_Row#0` of a TableControl. So it works out no condition of a column for that row, and it does not check the row. The quote form decides what shows there.
- A column of a TableControl is always optional when a question outside the table controls it. With no row, Core tests the column one time, and a required column would stop the quote. Code sets this.
- The controlling question can be a yes or no question, a Radio, a DropDown, a CheckBox with a tick, or a number.
- A number condition is "is", "more than", or "at least". Core reads an empty number as 0 (QA `BLL/RuleEvaluationService.cs:381-405`), so "is 0" is not built.
- "At least" works on a number, such as names behind a count. It does not work on a DropDown with an option such as "3+". For a DropDown, the model lists each answer.
- "Less than" is only for the warnings of slice 18. The section call cannot give it. An empty number also matches it, so the trigger has a second test that the answer is not empty. The editor shows `LESS_THAN` as "Less than or equal to", but Core compares with "less than".
- A trigger can have two or more conditions, also only for a warning. All of them must be true (QA `BLL/InternalValidationServiceDataProcessor.cs:345-367`). From outside a table, Core can match a different row for each condition (QA `BLL/RuleEvaluationService.cs:42-65`). So Assist does not build two conditions on the rows of one table there.
- "Is not" and "at most" are also only for a warning. For a list, "is not A" is a trigger for each other answer. For a number, the trigger also tests that the answer is not empty.
- A question with its own trigger does not hide with its page. Core reads the state of the question first (QA `BLL/InternalValidationServiceDataProcessor.cs:325-350, 390-414`). So Assist puts no warning on a page that has a trigger.
- Core reads the text of an `EQUAL` test as a number or a date when it can (QSA `BLL/QuestionSetSerializerService.cs:881-899`). So an option with a digit or the name of a month gets a `REGEX` test.
- Core tests a column in place of a question when the column has the same form name (QA `DAL/ValidationData.cs:797-811`). Assist does not build that condition.
- A condition with a wrong name or answer, or in a loop, does not fail the section. The question stays, always shows, and is optional. The build view and the coverage give the reason.

## What Assist does not use

| Rule of the files | Reason |
|---|---|
| Hidden storage pages, and page triggers | A specification does not ask for them, and the build has no field for them. |
| Validations, date windows, and regular expressions | No op adds a validation. |
| "- Select -" as the first option | The files contradict it later, and it is not safe without a validation. See difference 3. |
| Help text | No op sets it. |
| Row charges, names that end with `Calc`, risk groups, and insurers | They are rating or risk group work, and no op adds them. |
| `MP` as the system ID of a MultiPage | Nic chose the name of the part on 2026-12-23. See [Open points for Nic](#open-points-for-nic). |
| `SI` at the end of the name of a sum insured, and the library of names | Only property examples show them. No general rule states them. |
| The cover selection of a property, and the columns of the claims table | They are patterns of one product. |
| The address or the vehicle registration as the key question | The model names a key only when the specification gives it. Then code suggests one: the first address, or the first column that can identify a row. |
| Rating, rules, endorsements, documents, reports, and case work | They are not part of the question set. |

## Differences for Jess

This list covers only the parts of the files about question sets. The Core lines are from `../SchemeServe.Core` at 8274e3ec7. QSA is `SchemeServe.QuestionSetsApi`, and QA is `SchemeServe.QuoteApi`.

### The files and Core

1. **A start date with 0 days in the past.** 02 "Date-Question Windows" gives `minDays: 0` to stop a date in the past. Core makes no limit from 0. It adds the check only when a minimum is above 0 (QA `DAL/ValidationData.cs:561`). So a quote with a start date in the past passes this check.
2. **The direction of a validation.** Core shows the message when the answer does not meet the condition (QA `BLL/InternalValidationServiceDataProcessor.cs:424-450`).
   - `NOT_EQUAL` with "- Select -" is correct. The pattern `IF answer = "- Select -"` in 02 "Manual Dropdown Standard" is the opposite. This also explains why the files have both `EQUAL` and `NOT_EQUAL`.
   - 02 "Observed Question Configuration" has the condition "Not equal to No". Its message says that a Yes answer should refer. In Core, the message shows for the answer No, and not for Yes.
   - 02 asks if a RegEx message shows on a match. In Core, it shows when the answer does not match.
3. **"- Select -" as an option.** 02 "Manual Dropdown Standard" makes it the first option. 01 "Version 19 Authoritative Page-Level Validator Structure" says not to add it to the options. The two warning texts also differ: "Please complete question" and "Please select an answer". Core accepts each option as an answer (QA `DAL/ValidationData.cs:353-380`). So with the option and no validation, "- Select -" passes, also for a required question.
4. **The reserved names.** The list in 02 "Reserved System IDs" has 149 names and stops at `Excess_2_Storm`. Core has 255 different names (QSA `BLL/QuestionSetsService.cs:23-292`). The files do not have `Notes`, `InceptionDate`, `ExpiryDate`, `PolicyReference`, `InsurerName`, `RenewalDate`, `Total`, and others.
5. **The "Cover Details" page.** 02 "New Question Sets" says that `PageCalculation` in a new set is a defect. Core puts this page in the default set of each new scheme (QSA `Models/QuestionSets/QuestionSetInput.cs:51`). It also adds the page on a save that does not have it (QSA `BLL/QuestionSetSerializerService.cs:924-936`).
6. **The company name of a client.** 02 "Client-Linked Question Types" says that `Client.CompanyName` fills the client profile. Core uses the company name only as the name of a new client, and only when the set has no `Client.ContactName` question (QA `BLL/CaseRecordCreationService.cs:1174-1181`, `:1205-1231`). A set with both types keeps the name of the person only.
7. **The two JSON forms.** 01 "Validator Dialect Boundary" describes a form with `children`, and with `triggers` and `validators` in a question. The question of the API has `columns`, and none of these three. The page has `validators` and `questionTriggers` (QSA `Models/QuestionSets/Question.cs:211`, `QuestionPage.cs:39-40`).
8. **A table in a MultiPage.** 02 "Non-Nesting Rule" is correct for the editor list (QSA `Models/SchemeServeObjects/QuestionControlTypes.cs:486-515`). The save check of Core does not read that list, so a save does not prove that a set follows the rule (QSA `BLL/QuestionSetsService.cs:341-474`).
9. **The type "Table".** 02 "Approved Question-Type Catalogue" has one type "Table". Core has two: `TableControl`, with the label "Table", and `Table`, with the label "Table (old version)". The catalogue can name the control type of each label.

10. **A required column of a table.** 02 "Requiredness and Conditional Follow-Ups" does not name table columns. In Core, a required column of a table with no rows blocks the quote. The files can warn about this, for example for a claims table.

### The files and themselves

11. **`ClientAddress`.** 02 "Reserved System IDs" lists it as reserved. The same section keeps a table that gives it as the replacement for `CorrespondenceAddress`. Core reserves both names.
12. **A question with more than one answer.** 02 "Approved Question-Type Catalogue" says one Checkbox question for each answer. 02 "Checkbox-Type Pattern" describes one question with several options, and says that its form is not known. Assist uses the first one, as the reference scheme does.
13. **The reference product.** 03 "Reference Implementation 1" says that future question sets follow its structure. That set has the "Cover Details" page, the optional covers before the properties, and no client type for the name of the proposer. Later sections correct each of these.
14. **The risk group "Add-ons".** 02 "Risk-Group Design Standard" forbids it. 02 "Rating and Risk-Group Evidence" and 03 "Risk-Group Example" still show it with no warning.
15. **Questions about the broker.** 01 "Broker Information" permits them when they are necessary. 02 "Broker Information" forbids them.
16. **The build order.** 02 says "seven-step" and lists nine steps.
17. **The name of a sum insured.** The examples use both `BuildingSI` and `BuildingsSI`. Is `SI` a general rule for each sum insured?

### Questions for Jess

18. **A client that can be a person or a company.** See 02 "Client-Linked Question Types". It asks for conditional questions, or for the decision of the product owner. With both client types, a new client gets the name of the contact, also when the client is a company. See difference 6. Which question must a new product have? Assist uses one `Client.CompanyName` question until Jess answers.
19. **`YN` for yes or no questions.** Is it a rule for each new product, or only for a product that has it already?

## Open points for Nic

- The files recommend `MP` for a MultiPage, and the reference scheme uses it. Nic chose the full name of the part for the Acturis build (`multipage-system-id`). Assist keeps that choice here too. A change to `MP` also raises the E4 measure by form name, because the expected set has that name.
- Assist builds only the conditions in [Conditions](#conditions). A person must add each other condition in SchemeServe.
- `required-by-default` changes the default of a specification build. Before, the build made a question required only when the specification said so. The Acturis build keeps `not-required`.
