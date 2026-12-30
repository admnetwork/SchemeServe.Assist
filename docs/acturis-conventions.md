---
type: Reference
title: "Acturis Conventions"
description: The named conventions of the Acturis build, each with its source and the strength of its evidence. They are defaults that the person can change. It also lists the questions that Nic answered.
tags: [reference, standards, slice-11, acturis]
timestamp: 2026-12-24T00:00:00Z
---

# Acturis Conventions

- [How to read this page](#how-to-read-this-page)
- [Defaults and choices](#defaults-and-choices)
- [What James answered or accepted](#what-james-answered-or-accepted)
- [Pages and repeated parts](#pages-and-repeated-parts)
- [Names, text, and flags](#names-text-and-flags)
- [Answer types](#answer-types)
- [Fixed pages](#fixed-pages)
- [Where James and the reference set differ](#where-james-and-the-reference-set-differ)
- [Facts about the workbooks](#facts-about-the-workbooks)
- [Answered questions](#answered-questions)

## How to read this page

Tasks 10 to 13 of [slice 11](specs/doing/slice-11-build-from-specification-plan.md) use these conventions.
Each heading below is the id of a record in `ss-assist-app/src/domain/build/conventions.ts`, in the same order. A test compares the ids, the kind of each source, and the open questions. It does not compare the rules or the evidence.

A convention has one of these sources:

- **James.** On 2026-12-16, James signed off [his version of the spec](specs/doing/slice-11-build-from-specification-james.md), as Nic reported. Questions 2 and 3 have his own answers. His sign-off accepts Nic's answers to questions 1 and 4 to 7.
- **Nic.** Nic answered the open questions of this page on 2026-12-16 and 2026-12-23. See [Answered questions](#answered-questions).
- **Ben.** No convention has this source yet.
- **The reference scheme.** Assist read the pattern from the Newsagents question set, exported on 2026-12-04. James did not confirm these patterns one by one.

James's answer wins where it differs from the reference set.

An entry with the line "Not confirmed" waits for an answer from Nic. Its record has the number of the question in `openQuestion`. The build must not use such a record until Nic answers. No entry has this line now.

The reference set has 17 pages. 9 hold the questions of Acturis, and this page calls them the Acturis pages. They hold 64 questions and 3 MultiPages with 1,426 columns. 40 of those columns are product columns that Acturis does not ask, so 1,386 remain. The other 8 pages are fixed pages.

The workbook of the Newsagents product is not available. So the evidence for an answer type comes from two places. "Workbook questions" are the questions of the two fixture workbooks whose text also occurs in the set. The other counts come from the words of the question, such as "sum insured". In counts of columns for an answer type, numbered copies count once. In counts of workbook questions, each numbered copy counts, unless the entry says otherwise.

Equal text does not prove that Acturis gives the question the same type in both products. Trade is an example in the fixtures: it is a Drop Down in Property Owners and a Power List in Commercial Combined.

## Defaults and choices

Nic decided on 2026-12-16 that the conventions are defaults. The person who builds the scheme can change a choice for a group of questions, or for one question, before the import. The choice for one question wins over the choice for its group.

When a default is in doubt, it accepts whatever Acturis sends and loses no data. A person can make it stricter later.

| Group | Default | Other options |
|---|---|---|
| Short drop-downs | Text | DropDown with options |
| Currency outside a MultiPage | Text | Money |
| Number outside a MultiPage | Text | Number |
| Percentage outside a MultiPage | Text | Percentage |
| Currency, Number, and Percentage in a MultiPage | Money, Number, and Percentage | Text |
| Multiple Answers | CheckBoxes, off for new business, adjustment, and renewal | CheckBoxes that are on, or one Text |
| Instances of a nested repeat | All the instances of the workbook | A smaller number |
| Row limit of a MultiPage | The limit of the workbook | A smaller number |
| Key question of a MultiPage | The first Address, or the first question that can identify a row | Another question of the MultiPage |
| Link text of a MultiPage | "Add another" and the name of the part | Another text |
| System id of a MultiPage | The full name of the part | Another valid name |
| Long lists | Text | Lookup |
| Page split | One page for each section | Two or more sections on one page |

The key question, the link text, and the system id are suggested values, as Nic decided on 2026-12-23. When the source gives one of them, the value of the source wins. An Acturis workbook gives none of them.

The build panel shows the defaults, the reasons, and the choices. The reason and the limits of a default come from its record in `conventions.ts` (`reason` and `limits`). `src/domain/build/choices.ts` holds the default of each group. To change the default of the long lists, change `defaultOption` of the group `long-list`, its tests, and this page.

The person can also set these things:

- A question that is not built, with a reason.
- A row that Assist cannot read, or cannot build. The person marks it as not built, with a reason. The coverage then counts each trigger of the row as not built.

When the build cannot use a choice, it uses the suggestion or the default, and it reports the problem.

- **System id.** It has 1 to 80 characters. Each one is a letter from A to Z, a digit, an underscore, or a parenthesis. It is not reserved, and no other name is equal to it without case. The same rules apply to each "<question>_<column>" name, each composite name, and the two row-count names that Core makes for each MultiPage. The names of the columns do not change with the system id.
- **Key question.** It is a column of the MultiPage that can hold an answer. A CheckBox that is off and a column of a nested repeat cannot be the key. When a later choice removes the key, the build uses the suggestion again.
- **Page split.** A MultiPage stays alone on its page. A shared page keeps the title of the section that it belongs to. When that section moves to another page, the other sections on its page move with it. When it goes back, they stay.

Each choice that the build cannot use blocks the import, until the person changes it. A default that falls back to Text does not block, because the person chose nothing. The view shows both. Each failed row, and each failure that `runChecks` finds, also blocks the import.

These parts are not choices, because they are SchemeServe limits or safety rules:

- Each form name is unique, valid, and not reserved.
- No table is inside a MultiPage.
- Each row of the workbook has a coverage state.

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
- Default: Text since 2026-12-24. Nic decided it, because of the first limit below. This rule applies when the person chooses "Drop-down on a lookup". With Text, the coverage gives each answer row as "not built" with its reason.
- Source: James's own answer to question 3 gives the lookup. Nic's answer of 2026-12-03 gives the DropDown.
- Control type: SchemeServe calls a drop-down on a lookup `FileLookup`. The save clears the lookup of a question with the type DropDown (`SchemeServe.QuestionSetsApi/BLL/QuestionSetSerializerService.cs:108-113`, `:1043-1046`).
- Limit: Core refuses a quote in these cases, for each visible question and column on a lookup. A question that is not required has the same limit (`SchemeServe.QuoteApi/DAL/ValidationData.cs:110-115`, `:337-341`). The choice "Text" prevents each one.
  - The answer is not in the lookup.
  - The answer is empty, or there is no answer ([R24](core-issues/r24-empty-table-lookup-column-fails.md)). Each unused column of the 20 numbered occupants is an empty answer. Core always reads row 0 of a MultiPage, so a MultiPage with no rows also fails.
  - The answer has the character "/", also when the lookup holds it ([R25](core-issues/r25-lookup-answer-with-slash.md)). These lists have such answers: each of the 2 occupant lists has 67, the trade list has 60, and the safe list has 67.
- Limit: Acturis can send a text that is not in the list. The Core mapper sends the `Value` of an Acturis answer to the question, and the `Description` to a second name (`SchemeServe.ActurisApi/BLL/ActurisRequestInputMapper.cs:819-833`). Nobody has proved that the `Value` is the text of the workbook. The mapper reads risk answers only from `ShopsAndSalonsPackage` (`:103-106`), so it sends no risk answers for these two products now.
- Evidence in the set: it differs. See [Where James and the reference set differ](#where-james-and-the-reference-set-differ).

### `repeated-part-multipage`

- Rule: The outermost part with a repeat limit above 1 becomes a MultiPage with one column for each question.
- Source: James's sign-off accepts Nic's answer to question 4.
- Evidence in the set: it agrees. The set has 3 MultiPages: the premises and two kinds of personal accident.
- Limit: question 4 in James's version also names a repeat inside a repeat, the commercial occupants of each premises. See `nested-repeat-numbered`.

### `fixed-pages-copied`

- Rule: Copy the pages that the workbook does not hold from the reference scheme. Each copied page names the reference as its source.
- Source: James's sign-off accepts Nic's answer to question 5. [Fixed pages](#fixed-pages) gives the list.

### `yes-no-text`

- Rule: A question whose only answers are Yes and No becomes a Text question that stores what Acturis sends.
- Source: James's sign-off accepts Nic's answer to question 6.
- Evidence in the set: 5 of 8 workbook questions are Text. The other 3 are CheckBoxes in a group for material facts. Commercial Combined asks about material facts as Multiple Answers, so those 3 probably follow `type-multiple-answers`.
- Cases: 24 questions in Property Owners and 77 in Commercial Combined. The workbooks give all of them the type Drop Down.

## Pages and repeated parts

### `page-per-section`

- Rule: The questions of the top part itself become the first page, "Client Details". Each part one level below the top part becomes a page with the name of the part.
- Source: Newsagents reference scheme.
- Evidence: 7 of 9 Acturis pages hold one section. The other 2 each join two small sections: the two liabilities, and legal expenses with terrorism. The build does not join sections.
- Limit: the split is an inference from the page titles, because the Newsagents workbook is not available.
- Cases: each fixture has one top part, the product. A page for each top part gives one page for the whole workbook. This rule gives 10 pages for Property Owners, before `multipage-own-page`.

### `multipage-own-page`

- Rule: The outermost repeated part gets a page of its own. Its MultiPage is the only question on that page.
- Source: Newsagents reference scheme.
- Evidence: 3 of 3 MultiPages.
- Cases: a section that repeats is already one page, such as the 280 premises. A repeated part below a section that does not repeat gets a second page. An example is the Employee Group part of Employer's Liability.

### `nested-part-columns`

- Rule: A part inside a repeated part, with a repeat limit of 1, adds its questions as columns of the same MultiPage.
- Source: Newsagents reference scheme.
- Evidence: the premises MultiPage holds the building, contents, stock, money, and other covers as columns. No MultiPage is inside another one.
- Nic gave the same answer in the spec on 2026-12-03. James's version names a nested part that repeats, and no nested part with a limit of 1.

### `nested-repeat-numbered`

- Rule: A repeated part inside a repeated part adds one set of columns for each instance. The instance number ends the form name. The column text starts with the name of the part, then the number, such as "Content Item 1: Sum insured". The default is all the instances of the workbook.
- Source: Nic, 2026-12-16 for the numbered columns, and 2026-12-23 for the text.
- Evidence in the set: it agrees on the columns. 5 of 5 nested repeats, with 3, 7, 10, 25, and 99 instances. It differs on the text. In 3 of the 5, the column text starts with the number, such as "1. ".
- James's version: question 4 names up to 280 premises, each with up to 20 commercial occupants. It asks for a table or numbered copies, and the accepted answer is the table. This rule uses numbered copies for those occupants. No MultiPage in the set is inside another one, so the set shows no table for them. Nic confirmed the numbered columns, because SchemeServe cannot hold a table inside a MultiPage.
- Cases: content items, commercial occupants, and residential occupants in Property Owners. Target stock items, licences, and entertainment activities in Commercial Combined.

### `multipage-row-limit`

- Rule: The row limit of a MultiPage is the repeat limit of the part in the workbook.
- Source: Nic, 2026-12-16.
- Evidence in the set: it differs. All 3 MultiPages have 10, which is also the default of the Mono editor.
- Cases: 280 premises in Property Owners and 30 in Commercial Combined. The editor and Core both accept these limits.

### `multipage-key-question`

- Rule: Each MultiPage has exactly one key question, which identifies a row. It is the first Address. If there is none, it is the first question that is not Currency, Number, Percentage, or Multiple Answers. A question in a nested repeat is not used. If no question qualifies, it is the first column.
- Source: Nic, 2026-12-23, for the Address and for the first question that is not an amount or a number. The person can change it.
- Details that Assist chose: the rule skips Multiple Answers and nested repeats, and it uses the first column if no question qualifies. One answer or one nested item does not identify a row. Nic did not confirm these details one by one.
- Evidence in the set: it agrees. 3 of 3 MultiPages have one key question: the premises address, the title of the person, and the name of the group. This rule gives the same three. The Mono editor also makes the first question the key (`apps/questionseteditor/src/reducers/dataReducers/index.js:23`).
- The answer type of the workbook decides. So a choice of a type does not move the key. A choice to leave out the key question moves it.
- Reason, renewal: both editors warn about a change of the key question. They say that manually added endorsements are then not carried over at renewal (Mono, `apps/questionseteditor/locales/en/questionseteditor.json:246`).
- Reason, removed rows: when a person removes a row, Core also removes the endorsements of its key answer. It marks them with a date and keeps the records (`SchemeServe.QuoteApi/BLL/CaseRecordCreationService.cs:1401-1414`).
- Not proved: Ben thinks that reports use the key question. Michaela can confirm it.
- Cases: the premises address in Property Owners. In Commercial Combined, the trade in the Trade part, and the make and model of the safe in each of the 4 safe parts. These two are long lists. The choice "Text" for a long list does not move the key.

### `multipage-link-text`

- Rule: The link text of a MultiPage is "Add another" and the name of the part, with no copy number.
- Source: Nic, 2026-12-23. The person can change it.
- Evidence in the set: it differs. The link text is "Premises" for the premises, and "Page" for the two others.

### `multipage-system-id`

- Rule: The system id of a MultiPage is the full name of the part, such as `CorePremisesCoverSections`. The other rules for a form name also apply.
- Source: Nic, 2026-12-23. The person can change it.
- Evidence in the set: it differs. The set uses the short ids `MP`, `IPA`, and `GPA`.

### `repeated-block-numbered`

- Rule: Build each copy of a block that the workbook repeats with the same text. A number ends the repeated name.
- Source: Nic, 2026-12-16.
- Cases: the partner names in Property Owners. The Money and Legal Expenses parts in Commercial Combined.

### `row-without-question`

- Rule: A row with no question and no type is not built, with the reason "the row has no question".
- Source: Nic, 2026-12-16.
- Cases: 1 row in Property Owners and 4 in Commercial Combined.

## Names, text, and flags

### `form-name-style`

- Rule: A form name has letters and digits only, with a capital letter at the start of each word.
- Source: Newsagents reference scheme.
- Evidence: 1,490 of 1,490 names have letters and digits only and start with a capital. A few have a lower-case word inside.

### `form-name-prefix`

- Rule: A form name starts with the name of the part of the question, then the question. The top part gives the product name. An example of the style is `GlassSumInsured`.
- Source: Newsagents reference scheme.
- Evidence: 62 of 64 questions and 1,365 of 1,386 columns. The 23 others hold the Acturis value of a question.
- Cases: "Sum insured" and "Excess" occur in many parts of both workbooks. The prefix keeps the names different.

### `form-name-length`

- Rule: A form name keeps whole words up to 60 characters. If two names are the same, a number ends the second one.
- Source: Nic, 2026-12-16.
- Evidence in the set: the longest name has 57 characters. The question texts of the workbooks have up to 193.

### `question-text`

- Rule: The text is the question text of the workbook. A column of a nested part always names its part first, such as "Building: Sum insured". If two nested parts have the same name, the text also names the part above. A question of the outermost repeated part itself has no part name.
- Source: Nic, 2026-12-23 for the name of the part.
- Evidence in the set: 72 of the 334 question texts of the two workbooks occur in the set, which is for a different product. 13 of 14 sum insured columns name their part or item.

### `not-required`

- Rule: No built question or column is required.
- Source: Newsagents reference scheme.
- Evidence: 0 of 64 questions and 0 of 1,426 columns are required. The workbook gives a minimum for each part, and none for a question.

### `no-value-copy`

- Rule: A question gets no second Text for the Acturis value.
- Source: Nic, 2026-12-16.
- Evidence in the set: it differs. The set has 23 such questions, such as `Trade` beside `PremisesTrade`. The workbook does not mark which questions need one.

## Answer types

### `type-text`

- Rule: Text becomes Text.
- Source: Newsagents reference scheme.
- Evidence: 15 of 16 workbook questions. The other one is a TextArea. Without the numbered copies, the 16 are 8 different questions.

### `type-drop-down`

- Rule: Drop Down becomes a Text question with no options. A list of more than 100 answers follows `long-drop-down-lookup`.
- Source: Nic, 2026-12-16.
- Reason: Acturis is the master of these values, and the underwriters only read them.
- Evidence in the set: it agrees. 26 of 26 workbook questions. This count excludes the Yes/No rows, which `yes-no-text` covers. Without the numbered copies, the 26 are 18 different questions. No Acturis page has a DropDown, and no question there that Acturis asks has options.
- Cases: 58 questions in Property Owners and 48 in Commercial Combined. These counts exclude the Yes/No rows and the long lists.

### `long-drop-down-lookup`

- Rule: A Drop Down with more than 100 answers follows `power-list-lookup`. It is Text by default, and a lookup when the person chooses it.
- Source: Nic, 2026-12-16.
- Limit: Nic agreed to a lookup for a very long list. The number 100 is from the fixtures: the longest other Drop Down has 41 answers, and the shortest Power List has 417.
- Cases: the previous commercial occupant type in Property Owners, with 975 answers.

### `lookup-shape`

- Rule: Make one lookup for each different list. Its name has the product and the question. It has one column, for the answer.
- Source: Nic, 2026-12-16.
- Details that Assist chose: Nic did not confirm these details one by one.
  - Two lists are the same when they have the same answers in the same order.
  - The name is "Property Owners - Previous insurer", from the first question with the list. It keeps whole words up to 100 characters. A number ends a name that occurs again.
  - The column has the name "Answer".
  - An answer that occurs again adds no row. Case does not count, because the answer is the primary key of the lookup table and the match ignores case (`SchemeServe.DataLookupsApi/DAL/DataLookupDb.cs:513-528`, `Models/DataLookupOptions.cs:10`).
- Limit: the column holds 900 characters of Windows-1252 (`DataLookupDb.cs:480`, `:508`). Core also refuses an answer with the character "]" on a quote (`SchemeServe.DataLookupsApi/BLL/DataLookupService.cs:174-177`). For an answer that does not fit, or that has "]", the question becomes Text, and the build reports it. No fixture has such an answer.
- Limit: the import uses a lookup of the target again when its name and its columns are the same. It does not compare the rows. So a later build with other answers can use the old rows.
- Cases: 6 lookups, 3 for each workbook. They hold the 5 different Power Lists and the long Drop Down.

### `type-dynamic`

- Rule: Dynamic - Drop Down and Dynamic - Multi Ans become Text.
- Source: Nic, 2026-12-16.
- Reason: Acturis makes these answers from other answers.
- Cases: 4 Dynamic - Drop Down and 1 Dynamic - Multi Ans in Commercial Combined.

### `type-currency`

- Rule: Currency 0.dp in a MultiPage becomes Money.
- Source: Newsagents reference scheme.
- Evidence: 24 of 28 amount columns. The other 4 are Text.

### `type-currency-question`

- Rule: Currency 0.dp outside a MultiPage becomes Text.
- Source: Nic, 2026-12-16.
- Reason: the earlier scheme used Text because a Money question could refuse a value that Acturis sends. Nic said that this was the safer choice, and possibly not the best one. A later change in bulk to Money or Number is possible after real cases show what Acturis sends.
- Evidence in the set: 10 of 12 amount questions are Text. The other 2 are Money. They are on the liability, glass, transit, fidelity, and legal pages, which hold all their 22 questions as Text.
- Cases: 5 questions in Property Owners and 54 in Commercial Combined.

### `type-number`

- Rule: Number 0.dp in a MultiPage becomes Number.
- Source: Newsagents reference scheme.
- Evidence: 122 of 124 count and period columns. The other 2 are Text.

### `type-number-question`

- Rule: Number 0.dp outside a MultiPage becomes Text.
- Source: Nic, 2026-12-16.
- Reason: the same as for `type-currency-question`.
- Evidence in the set: 6 of 7 count questions are Text. The other one is a Number.
- Cases: 3 questions in Commercial Combined.

### `type-percentage`

- Rule: Percentage 2.dp in a MultiPage becomes Percentage.
- Source: Newsagents reference scheme.
- Evidence: 5 of 6 percentage columns. 7 of 7 workbook questions agree, but they are numbered copies of only 3 questions.

### `type-percentage-question`

- Rule: Percentage 2.dp outside a MultiPage becomes Text.
- Source: Nic, 2026-12-16.
- Reason: the same as for `type-currency-question`.
- Evidence in the set: none. No Acturis page has a percentage question outside a MultiPage.
- Cases: 4 questions in Commercial Combined, all in Products Liability.

### `type-address`

- Rule: Address becomes Address, as a question or as a column.
- Source: Newsagents reference scheme.
- Evidence: 2 of 2 addresses.

### `type-year`

- Rule: Year becomes Text.
- Source: Newsagents reference scheme.
- Evidence: weak. 1 of 1 column that asks for a year. Both workbooks ask for the year that the business started. The set asks for that date instead, with a DatePicker.

### `type-date`

- Rule: Date becomes DatePicker.
- Source: Newsagents reference scheme.
- Evidence: weak. 1 question and 1 column ask for a date, and both are a DatePicker. Neither text occurs as a Date question in the workbooks.

### `type-multiple-answers`

- Rule: Multiple Answers becomes one CheckBox for each answer. The text is the answer. The form name is the question, then the answer.
- Source: Newsagents reference scheme.
- Evidence: 7 groups hold 81 CheckBoxes. 3 other questions of this kind are one Text: the location, the facilities, and the treatments.
- Limit: 55 of the 81 names end with an Acturis code in place of the answer. The sheets that Assist reads do not hold that code. The other 26 use words.

### `multiple-answers-hidden`

- Rule: Each CheckBox of a Multiple Answers question is off for new business, adjustment, and renewal.
- Source: Nic, 2026-12-16.
- Evidence in the set: it agrees. 81 of 81 CheckBoxes. All the other questions and columns of the Acturis pages are on for the three.
- Limit: the reason is not proved. Nic suspects that the rating file or the rules use these answers by reference. The underwriter does not see them on a quote.
- Cases: 11 questions in Property Owners and 19 in Commercial Combined.

## Fixed pages

### `fixed-page-list`

- Rule: The fixed pages are the 8 pages of this table. They follow the built pages.
- Source: Newsagents reference scheme.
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

Assist chose these details. Nic did not confirm them one by one:

- The build finds a fixed page by its title. It reports a title that the reference set does not have. If two pages have the title, it copies none of them and reports the title.
- A built page can have the same title as a fixed page, such as "Excess". The build keeps both titles and reports the pair. Core and the Mono editor accept two pages with the same title.
- The names of the fixed pages do not change. If a built question has the same name, a number ends the name of the built question.
- The build reports each reference from a fixed page to a question that it does not copy. The reference set has 0 such references, apart from the page triggers.
- A reference that worked in the reference scheme blocks the import and the download. SchemeServe accepts the save, and then a calculation or a trigger is wrong with no error. Each other problem of a fixed page is a note.
- The build refuses a reference bundle with a risk group cut, because its pages can miss questions. It accepts an insurer cut, with a note.
- A reference scheme with none of the fixed pages blocks the import and the download.
- The new scheme gets the category, the insurers, the fields, and the settings of the reference scheme. It does not get its description, its reference, and its live date. The build shows each setting that sends an email, takes a payment, shares the scheme, acts automatically, or sets a price.

### `fixed-pages-hidden`

- Rule: Copy the page triggers of the fixed pages. Point each trigger that shows its page only for an answer that never occurs at a built question of "Client Details".
- Source: Newsagents reference scheme.
- Evidence: 6 page triggers hide the first 6 pages of the table. Each one tests a question of the first page. The other 2 pages have no trigger, and they are off for new business, adjustment, and renewal.
- Cases: 5 of the 6 triggers test a name that starts with the product name. The other one tests `StatusOfEntity`, which holds an Acturis value. A built set does not have those names, so a trigger with no change tests a question that does not exist.
- Details that Assist chose: the build uses the first Text of "Client Details" that is on for new business, adjustment, and renewal. If there is none, it uses the first DropDown. If there is no such question, the triggers do not change, and the build reports it. The build also reports a copied page that can show.
- A trigger with a real condition does not change. If a copied page has its test question, the condition works as before. If only a built question has the name, the condition tests that question. The two questions can have different meanings, so the build gives a note with the page and the question. If the new set does not have the question, the build blocks the import and the download, and names the page and the question. The reference set has no such trigger.
- This rule does not conflict with `follows-not-built`. These triggers do not come from the workbook.

### `fixed-page-risk-groups`

- Rule: Copy the risk groups of the reference scheme with the fixed pages.
- Source: Newsagents reference scheme.
- Evidence: 30 of the 92 questions name 12 of the 13 risk groups. A set with no main risk group also fails slice 1.
- With no reference scheme, the build has one risk group, `Main`, as the default set of Core has (`SchemeServe.QuestionSetsApi/Models/QuestionSets/RiskGroup.cs:28`). Core refuses a save with no `Main` (`SchemeServe.QuestionSetsApi/BLL/QuestionSetsService.cs:346-350`). Assist chose this detail.

### `product-columns-not-copied`

- Rule: Do not copy the product columns and the charges of the premises MultiPage of the reference scheme. The build view names them as not copied.
- Source: Nic, 2026-12-16.
- Cases: 40 columns that hold excesses, requested sums insured, and calculations. 16 charges, all on the risk group Property Damage.
- Details that Assist chose: the premises MultiPage is the one with an Address as its key question. The set has no mark for a product column, so the build reads the place of each column. A Title starts a group of product columns. A group before the key question ends at the first Text. A group after the key question goes to the end. This gives the same 40 columns.

## Where James and the reference set differ

| Subject | James | Reference set | Build |
|---|---|---|---|
| Long lists | A lookup | Trade and Occupancy are two Text columns each: the description and the Acturis value. The previous insurer and the safe model are Text with no value. The set has no lookup. | Text by default (Nic, 2026-12-24). The person can choose a lookup. |
| Repeated parts | A table with one column for each question. The question names the commercial occupants inside the premises. | One column for each question, but a nested repeat has numbered copies of its columns | A table for the outermost repeated part. A nested repeat gets numbered columns, as Nic confirmed. |

The set agrees with James's answers on triggers and fixed pages.

## Facts about the workbooks

- The Trade list of Commercial Combined has 1,782 different answers, not 15,500. The Trades section has 15,594 answer rows, because the sheet repeats the follow-on questions for each trigger.
- The safe list has 3,063 different answers. Commercial Combined has 4 copies of the same list, with 3,076 rows each.
- Property Owners has 2 Power Lists: the previous insurer with 418 answers, and the commercial occupant type with 975. The Drop Down for the previous commercial occupant type also has 975 answers. One answer differs, so the two occupant lists are two lookups.
- The premises MultiPage of Property Owners gets 206 columns with one instance of each nested repeat. It gets 370 columns with all the instances of the workbook. The premises MultiPage of the reference set has 1,410 columns.

## Answered questions

Nic answered questions 1 to 13 on 2026-12-16, and questions 14 to 18 on 2026-12-23. For questions 2, 4, 8, 9, and 11, Nic accepted the proposed default with no discussion. No question is open now. A new question gets the next number, and its convention gets a "Not confirmed" line.

| # | Question | Answer | Convention |
|---|---|---|---|
| 1 | What does a short Drop Down become? | Text. Acturis is the master of these values, and the underwriters only read them. | `type-drop-down` |
| 2 | Is a Drop Down with a very long list a lookup? | Yes, as for a Power List. Since 2026-12-24 the default of both is Text. | `long-drop-down-lookup` |
| 3 | What does a dynamic type become? | Text | `type-dynamic` |
| 4 | What happens to a row with no question and no type? | Not built, with the reason "the row has no question" | `row-without-question` |
| 5 | What is the row limit of a MultiPage? | The limit of the workbook, such as 280 premises | `multipage-row-limit` |
| 6 | Are nested repeats numbered columns? How many instances? | Numbered columns, with all the instances of the workbook. A table inside a MultiPage is on the SchemeServe roadmap elsewhere. | `nested-repeat-numbered` |
| 7 | What happens to a block that the workbook repeats with the same text? | Build each copy, with a number | `repeated-block-numbered` |
| 8 | How does the build shorten a long form name? | Whole words up to 60 characters, then a number if two names are the same | `form-name-length` |
| 9 | What are the name and the columns of a lookup? | One lookup for each different list, with the product and the question in its name, and one column for the answer | `lookup-shape` |
| 10 | Does a question also get a Text for the Acturis value? | No | `no-value-copy` |
| 11 | Does the build copy the 40 product columns and the 16 charges of the premises MultiPage? | No. The build view names them as not copied. | `product-columns-not-copied` |
| 12 | Are the CheckBoxes of a Multiple Answers question off for new business, adjustment, and renewal? | Off, as in the set | `multiple-answers-hidden` |
| 13 | What do Currency, Number, and Percentage questions outside a MultiPage become? | Text. It is the safer choice, because Text cannot refuse a value that Acturis sends. | `type-currency-question`, `type-number-question`, `type-percentage-question` |
| 14 | What is the key question of a MultiPage? | The first Address, or the first question that is not an amount or a number. It is a suggestion. | `multipage-key-question` |
| 15 | When does a column of a nested part name its part? | Always | `question-text` |
| 16 | What is the text of a column of a nested repeat? | The name of the part, then the number | `nested-repeat-numbered` |
| 17 | What is the link text of a MultiPage? | "Add another" and the name of the part. It is a suggestion. | `multipage-link-text` |
| 18 | What is the system id of a MultiPage? | The full name of the part. It is a suggestion. | `multipage-system-id` |

For question 5: the maximum of 200 in the validation of the Mono editor does not apply to a MultiPage (`apps/questionseteditor/src/validations/question/index.ts:715-723`).
