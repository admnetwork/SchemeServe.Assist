---
type: Reference
title: "Acturis Conventions"
description: The named conventions of the Acturis build, each with its source and the strength of its evidence. It also lists the questions that have no source yet.
tags: [reference, standards, slice-11, acturis]
timestamp: 2026-12-16T00:00:00Z
---

# Acturis Conventions

- [How to read this page](#how-to-read-this-page)
- [What James answered or accepted](#what-james-answered-or-accepted)
- [Pages and repeated parts](#pages-and-repeated-parts)
- [Names, text, and flags](#names-text-and-flags)
- [Answer types](#answer-types)
- [Fixed pages](#fixed-pages)
- [Where James and the reference set differ](#where-james-and-the-reference-set-differ)
- [Facts about the workbooks](#facts-about-the-workbooks)
- [Questions with no source](#questions-with-no-source)

## How to read this page

Tasks 10 to 13 of [slice 11](specs/doing/slice-11-build-from-specification-plan.md) use these conventions.
Each heading below is the id of a record in `ss-assist-app/src/domain/build/conventions.ts`, in the same order. A test compares the two lists of ids.

A convention has one of these sources:

- **James.** On 2026-12-16, James signed off [his version of the spec](specs/doing/slice-11-build-from-specification-james.md), as Nic reported. Questions 2 and 3 have his own answers. His sign-off accepts Nic's answers to questions 1 and 4 to 7.
- **Ben.** No convention has this source yet.
- **The reference scheme.** Assist read the pattern from the Newsagents question set, exported on 2026-12-04. James did not confirm these patterns one by one.

James's answer wins where it differs from the reference set.

The reference set has 17 pages. 9 hold the questions of Acturis, and this page calls them the Acturis pages. They hold 64 questions and 3 MultiPages with 1,426 columns. 40 of those columns are product columns that Acturis does not ask, so 1,386 remain. The other 8 pages are fixed pages.

The workbook of the Newsagents product is not available. So the evidence for an answer type comes from two places. "Workbook questions" are the questions of the two fixture workbooks whose text also occurs in the set. The other counts come from the words of the question, such as "sum insured". In counts of columns for an answer type, numbered copies count once.

## What James answered or accepted

### `reference-scheme`

- Rule: The Newsagents scheme on the Shops and Salons framework is the reference for the conventions, the fixed pages, and the compare.
- Source: James's sign-off accepts Nic's answer to question 1.

### `follows-not-built`

- Rule: Make no trigger from `FOLLOWS`. Each one is not built, with the reason "trigger left to Acturis".
- Source: James's own answer to question 2. Acturis decides which questions it sends.
- Evidence in the set: it agrees. The set has 0 question triggers.

### `power-list-lookup`

- Rule: Hold the answers of a Power List as a lookup in the bundle. The question is a DropDown on that lookup. Assist can update the rows later.
- Source: James's own answer to question 3 gives the lookup. Nic's answer of 2026-12-03 gives the DropDown.
- Evidence in the set: it differs. See [Where James and the reference set differ](#where-james-and-the-reference-set-differ).

### `repeated-part-multipage`

- Rule: A part with a repeat limit above 1 becomes a MultiPage with one column for each question.
- Source: James's sign-off accepts Nic's answer to question 4.
- Evidence in the set: it agrees. The set has 3 MultiPages: the premises and two kinds of personal accident.

### `fixed-pages-copied`

- Rule: Copy the pages that the workbook does not hold from the reference scheme. Each copied page names the reference as its source.
- Source: James's sign-off accepts Nic's answer to question 5. [Fixed pages](#fixed-pages) gives the list.

### `yes-no-text`

- Rule: A question whose only answers are Yes and No becomes a Text question that stores what Acturis sends.
- Source: James's sign-off accepts Nic's answer to question 6.
- Evidence in the set: 5 of 8 workbook questions are Text. The other 3 are CheckBoxes in a group for material facts. Commercial Combined asks about material facts as Multiple Answers, so those 3 probably follow `type-multiple-answers`.
- Cases: 24 questions in Property Owners and 77 in Commercial Combined. The workbooks give all of them the type Drop Down.

## Pages and repeated parts

The source of each convention from here to the end of [Fixed pages](#fixed-pages) is the reference scheme.

### `page-per-section`

- Rule: The questions of the top part itself become the first page, "Client Details". Each part one level below the top part becomes a page with the name of the part.
- Evidence: 7 of 9 Acturis pages hold one section. The other 2 each join two small sections: the two liabilities, and legal expenses with terrorism. The build does not join sections.
- Limit: the split is an inference from the page titles, because the Newsagents workbook is not available.
- Cases: each fixture has one top part, the product. A page for each top part gives one page for the whole workbook. This rule gives 10 pages for Property Owners, before `multipage-own-page`.

### `multipage-own-page`

- Rule: The outermost repeated part gets a page of its own. Its MultiPage is the only question on that page.
- Evidence: 3 of 3 MultiPages.
- Cases: a section that repeats is already one page, such as the 280 premises. A repeated part below a section that does not repeat gets a second page. An example is the Employee Group part of Employer's Liability.

### `nested-part-columns`

- Rule: A part inside a repeated part, with a repeat limit of 1, adds its questions as columns of the same MultiPage.
- Evidence: the premises MultiPage holds the building, contents, stock, money, and other covers as columns. No MultiPage is inside another one.
- Nic gave the same answer for nested parts in the spec on 2026-12-03. James's version does not name nested parts.

### `nested-repeat-numbered`

- Rule: A repeated part inside a repeated part adds one set of columns for each instance. The instance number ends the form name.
- Evidence: 5 of 5 nested repeats, with 3, 7, 10, 25, and 99 instances. In 3 of the 5, the column text also starts with the number, such as "1. ".
- Cases: content items, commercial occupants, and residential occupants in Property Owners. Target stock items, licences, and entertainment activities in Commercial Combined.

## Names, text, and flags

### `form-name-style`

- Rule: A form name has letters and digits only, with a capital letter at the start of each word.
- Evidence: 1,490 of 1,490 names have letters and digits only and start with a capital. A few have a lower-case word inside.

### `form-name-prefix`

- Rule: A form name starts with the name of the part of the question, then the question. The top part gives the product name. An example of the style is `GlassSumInsured`.
- Evidence: 62 of 64 questions and 1,365 of 1,386 columns. The 23 others hold the Acturis value of a question.
- Cases: "Sum insured" and "Excess" occur in many parts of both workbooks. The prefix keeps the names different.

### `question-text`

- Rule: The text is the question text of the workbook. A column of a nested part also names its part when the text alone does not identify it.
- Evidence: 72 of the 334 question texts of the two workbooks occur in the set, which is for a different product. 13 of 14 sum insured columns name their part or item.

### `not-required`

- Rule: No built question or column is required.
- Evidence: 0 of 64 questions and 0 of 1,426 columns are required. The workbook gives a minimum for each part, and none for a question.

## Answer types

### `type-text`

- Rule: Text becomes Text.
- Evidence: 15 of 16 workbook questions. The other one is a TextArea.

### `type-drop-down`

- Rule: Drop Down becomes a Text question with no options.
- Evidence: 26 of 26 workbook questions. No Acturis page has a DropDown, and no question there that Acturis asks has options.
- Conflict: Task 10 of the plan says "A drop-down gets its options". James's answers do not cover a short drop-down. Nic must confirm this rule before Task 10. See [question 1](#questions-with-no-source).

### `type-currency`

- Rule: Currency 0.dp becomes Money.
- Evidence: 24 of 28 amount columns and 2 of 12 amount questions. The 10 Text questions are on the liability, glass, transit, fidelity, and legal pages. Those 5 pages hold all their 22 questions as Text, so the build follows the other pages.

### `type-number`

- Rule: Number 0.dp becomes Number.
- Evidence: 122 of 124 count and period columns, but 1 of 7 such questions. The same 5 pages hold 4 of the 6 Text questions.

### `type-percentage`

- Rule: Percentage 2.dp becomes Percentage.
- Evidence: 7 of 7 workbook questions, and 5 of 6 percentage columns.

### `type-address`

- Rule: Address becomes Address, as a question or as a column.
- Evidence: 2 of 2 addresses.

### `type-year`

- Rule: Year becomes Text.
- Evidence: 1 of 1 question that asks for a year. The evidence is weak. Both workbooks ask for the year that the business started. The set asks for that date instead, with a DatePicker.

### `type-date`

- Rule: Date becomes DatePicker.
- Evidence: 2 of 2 questions that ask for a date. The evidence is weak, because neither text occurs as a Date question in the workbooks.

### `type-multiple-answers`

- Rule: Multiple Answers becomes one CheckBox for each answer. The text is the answer. The form name is the question, then the answer.
- Evidence: 7 groups hold 81 CheckBoxes. 3 other questions of this kind are one Text: the location, the facilities, and the treatments.
- Limit: 55 of the 81 names end with an Acturis code in place of the answer. The sheets that Assist reads do not hold that code. The other 26 use words.

### `multiple-answers-hidden`

- Rule: Each CheckBox of a Multiple Answers question is off for new business, adjustment, and renewal.
- Evidence: 81 of 81 CheckBoxes. All the other questions and columns of the Acturis pages are on for the three.
- Limit: the set does not show the reason. Nic must confirm this rule, because the underwriter does not see these answers on a quote.

## Fixed pages

### `fixed-page-list`

- Rule: The fixed pages are the 8 pages of this table. They follow the built pages.
- Evidence: 8 of 17 pages, with 92 questions, hold no question that Acturis asks.

| Page | Questions | Holds |
|---|---|---|
| Underwriting | 12 | The policy number and the commission |
| Commercial Adjustments | 6 | The adjustments of the buildings and the package premium |
| Excess | 7 | The override of the policy excesses |
| Requested Acturis SI | 5 | The sums insured that Acturis requested |
| Rate Versions | 7 | The version of each rate |
| Calculations | 46 | The Acturis reference, the request id, and the premium of each cover |
| Cover Details | 9 | Core's calculation page |
| Endorsements | 0 | Core's underwriting page |

Many of these questions are for the covers of the Newsagents product. A Property Owners build gets them too, and the person removes what the product does not need.

### `fixed-pages-hidden`

- Rule: Copy the page triggers of the fixed pages. Each one shows its page only for an answer that never occurs. Point each one at a built question of "Client Details".
- Evidence: 6 page triggers hide the first 6 pages of the table. Each one tests a question of the first page. The other 2 pages have no trigger, and they are off for new business, adjustment, and renewal.
- Cases: the triggers test names that start with the Newsagents product name. A built set does not have those names, so a trigger with no change tests a question that does not exist.
- This rule does not conflict with `follows-not-built`. These triggers do not come from the workbook.

### `fixed-page-risk-groups`

- Rule: Copy the risk groups of the reference scheme with the fixed pages.
- Evidence: 30 of the 92 questions name 12 of the 13 risk groups. A set with no main risk group also fails slice 1.

## Where James and the reference set differ

| Subject | James | Reference set | Build |
|---|---|---|---|
| Long lists | A lookup | Trade and Occupancy are two Text columns each: the description and the Acturis value. The previous insurer and the safe model are Text with no value. The set has no lookup. | A lookup |
| Repeated parts | One column for each question | One column for each question, but a nested repeat has one set of columns for each instance | Both. James's version does not name a nested repeat. |

The set agrees with James's answers on triggers and fixed pages.
The spec says that the set has five page triggers. The set has 6.

## Facts about the workbooks

- The Trade list of Commercial Combined has 1,782 different answers, not 15,500. The Trades section has 15,594 answer rows, because the sheet repeats the follow-on questions for each trigger.
- The safe list has 3,063 different answers. Commercial Combined has 4 copies of the same list, with 3,076 rows each.
- Property Owners has 2 Power Lists: the previous insurer with 418 answers, and the commercial occupant type with 975.
- The premises MultiPage of Property Owners gets 206 columns with one instance of each nested repeat. It gets 370 columns with all the instances of the workbook. The premises MultiPage of the reference set has 1,410 columns.

## Questions with no source

These subjects have no convention, or need a decision from Nic. The build must not add a rule for one until Nic answers.

| # | Question | Workbook case | Proposed default |
|---|---|---|---|
| 1 | Does a short Drop Down become Text, as in the set, or a DropDown with options, as in Task 10? | 59 questions in Property Owners and 48 in Commercial Combined | Text, as in the set |
| 2 | Is a Drop Down with a very long list a lookup? | The previous commercial occupant type has 975 answers | A lookup, as for a Power List |
| 3 | What does a dynamic type become? Acturis makes its answers from other answers. | 4 Dynamic - Drop Down and 1 Dynamic - Multi Ans in Commercial Combined | Text |
| 4 | What happens to a row with no question and no type? | 1 row in Property Owners and 4 in Commercial Combined | Not built, with the reason "the row has no question" |
| 5 | What is the row limit of a MultiPage? All 3 in the set have 10, which is also the default of the Mono editor. | 280 premises in Property Owners and 30 in Commercial Combined | The limit of the workbook |
| 6 | How many instances does a nested repeat get? | 20 commercial and 20 residential occupants for each premises | All the instances of the workbook |
| 7 | What happens to a block that the workbook repeats with the same text? | The partner names in Property Owners. The Money and Legal Expenses parts in Commercial Combined. | Build each copy, with a number at the end of the repeated name |
| 8 | How does the build shorten a long form name? | Question texts of up to 193 characters. The longest name in the set has 57. | Keep whole words up to 60 characters, then add a number if two names are the same |
| 9 | What are the name and the columns of a lookup? | 5 different Power Lists in the two workbooks | One lookup for each different list, with the product and the question in its name, and one column for the answer |
| 10 | Does a question also get a Text for the Acturis value? The set has 23, such as `Trade` beside `PremisesTrade`. | The workbook does not mark which questions need one | No |
| 11 | Does the build copy the 40 product columns of the premises MultiPage? They hold excesses, requested sums insured, and calculations. | The premises of both workbooks | No. The build view names them as not copied. |
