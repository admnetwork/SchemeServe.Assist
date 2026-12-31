---
type: Reference
title: "Rule Engine"
description: How the SchemeServe rule engine runs a rule on a case. Each fact names its class in the package. The page also says what the rule test does.
tags: [reference, rules, rule-test, slice-18]
timestamp: 2026-12-26T00:00:00Z
---

# Rule Engine

- [The source](#the-source)
- [Conditions](#conditions)
- [Rows of a multi-row question](#rows-of-a-multi-row-question)
- [The position problem](#the-position-problem)
- [Values and comparisons](#values-and-comparisons)
- [Actions](#actions)
- [What the rule test does](#what-the-rule-test-does)
- [What is not known](#what-is-not-known)

## The source

SchemeServe.Core has no source for the rule engine. The engine is in the package `admSchemeServeDBLib`. An agent read a decompiled copy of version `4.0.0-ci-2026-08-07.1` on 2026-12-26, and again on 2026-12-31. The full version text ends with `-new-quote-endoints-2`.

- Core uses the build of 2026-11-02, which nobody read. The rule classes are the same in the builds of 2026-06-24, 2026-07-13, and 2026-08-07.
- The stored procedures are not in the package. Nobody read them.
- Nobody tested these facts one by one on dev. Nic dropped that test on 2026-12-26. The use of the rules in the app shows what is wrong.

This page describes the behaviour in our own words. Do not put decompiled code in the repo.

"Row" means one row of a table or one page of a multi-page question, such as one property.

## Conditions

| Fact | Class |
|---|---|
| All conditions of a rule must be true. The engine stops at the first false condition. | `RuleConditions.Evaluate` |
| A rule with no condition is true. | `RuleConditions.Evaluate` |
| The engine reads the conditions of a rule with no fixed order. | `RuleConditions.Get` |
| A condition that finds no value is false. | `RuleCondition.EvaluateSingleQuestion` |
| `Get Answer` reads a missing answer as an empty text. | `EndorsementGetAnswerWrapper` |

## Rows of a multi-row question

| Fact | Class |
|---|---|
| A condition is true when one or more rows match. | `RuleCondition.EvaluateMultiItem` |
| A negative operator has no special rule. `Not_Equal_To` is true when one row is different. | `RuleCondition.EvaluateMultiItem` |
| The key column is the first column of the question with the key flag. Tables and multi-page questions use the same flag. | `Endorsement.GetTableChildValues`, `Endorsement.GetTableColumn` |
| With a key column, conditions on one table need one row that matches all of them. | `RuleCondition.AddToMultiRowList` |
| With no key column, each condition can match a different row. | `RuleCondition.EvaluateMultiItem` |
| A condition by column name leaves out a row with no stored answer. It keeps a stored answer with no value, and compares it as an empty text. | `Endorsement.GetTableChildValues` |
| A condition by column name ignores the case of the column name. | `Endorsement.GetTableChildValues` |
| A condition by column name also reads deleted rows. | `Endorsement.GetTableColumnValuesByName`, `TableIterator` |
| A condition by column index starts at column 0. An index with no column causes an error. | `Endorsement.GetTableColumn` |
| A condition by column index starts at row 0 and stops at the first row with no stored answer or a null value. It does not stop at an empty text. It does not use the row count. | `Endorsement.GetTableColumn` |
| One deleted row makes `Get Table Column` false. `Get Multipage` reads a deleted row as any other row. | `EndorsementGetTableColumnWrapper`, `EndorsementGetMultipageWrapper` |
| `Table Row Count` reads the count answer. With no count answer, it counts the rows that it finds and that are not deleted. | `TableRowCount` |
| With no count answer, the engine reads rows 0 to 99 and stops at the first row with no value in any column. | `TableIterator` |

In the question set, Core leaves the key flag out when it is false (`QSA/Models/QuestionSets/TableColumn.cs:21-22`).

## The position problem

The engine keeps one list of row keys for each rule. Each condition adds the keys of the rows that it reads. Then the engine gives each value to a key **by position**, not by row (`RuleCondition.AddToMultiRowList`).

One condition alone always uses the right keys. Two conditions can use the wrong keys in these cases:

- **They read different rows.** One row has no stored answer in one of the columns. The later values then go to the wrong keys.
- **They read different tables.** The values of the second table go to the keys of the first table. If there are more values than keys, the engine gives an error. This can occur in one order of the conditions and not in another.

The result can also depend on the order of the conditions, which is not fixed. A later condition with two or more values can be true with no match, because a key of an earlier condition stays in the list.

A deleted row also has a position. When it has an answer in one column and not in another, it moves the later values.

`Table Column Total` adds keys too. `Table Row Lookup` adds no key, but it can give more than one value, and the engine gives each one to a key by position. `Client Status` gives two values for a blocked client. It cannot make a rule fire that did not.

Core's quote API writes an answer for each column of each row (`QuoteApi/BLL/CaseRecordCreationService.cs:2063-2126`). It saves the answers before the rating (`:709`), and the save turns a null value into an empty text (`Answer.IsOkToSave`). So a hidden question has a stored answer with an empty text. It keeps its position, and a condition by column index does not stop there.

## Values and comparisons

| Fact | Class |
|---|---|
| The engine compares two values as numbers first, then as dates, then as text. | `RuleCondition.EvaluateRawValue` |
| An empty answer is less than any number, because the engine compares them as text. For a row, this needs a stored answer. | `RuleCondition.EvaluateString` |
| With two numbers, `Contains`, `Not_Contains`, and `Regular_Expression` compare texts with two decimals. So "25" does not contain "2", because "25.00" does not contain "2.00". | `RuleCondition.EvaluateDecimal` |
| A text comparison ignores case. `Contained_In_List` does not. | `RuleCondition.EvaluateString` |
| The engine works out the test value first. The test value is a formula only when it has a reference in `[ ]` with two or more characters. With no reference, the test value stays a plain text, also `50*2`. | `RuleCondition.Evaluate`, `AdmScript.GetResultFromFormula` |
| Before that, the engine changes some characters of the test value. A single quote becomes a double quote, and a long dash becomes a hyphen. So "O'Brien" is not equal to the answer "O'Brien". A test value of `O\'Brien`, with a backslash, is equal to it. The engine also deletes bold tags, and it changes `&gt;`, `&lt;`, `&apos;`, `&quot;`, and `&nbsp;` to their characters. | `AdmScript` |
| A comma after the first digit has no effect in a number, so 1,000 is 1000. An exponent, a sign after the number, and brackets for a number below 0 are also permitted. A currency sign gives a text. | `RuleCondition.EvaluateRawValue` |
| The engine reads a test value as a double first, so it can round a number with more than 15 digits. | `AdmScript.GetResultFromFormula` |
| Two texts compare with each long dash as a hyphen. | `RuleCondition.EvaluateString` |
| It does not do so for an empty test value, or for the operators about contents, lists, files, patterns, and sanctions. | `RuleCondition.Evaluate` |
| Two dates compare by day and time. So a condition on a date question, or on a date column for each row, can test an age or a period. The test value is a formula, such as `[Policy.InceptionDate].AddYears(-18).AddDays(1).ToString("yyyy-MM-dd")`. "Greater_Than_Or_EqualTo" is then true for a person under 18, also when the stored date has a time. | `RuleCondition.Evaluate`, `RuleCondition.EvaluateDateTime` |
| When one of the two values does not parse as a date, the engine compares them as text. It gives no error, so the result can be wrong with no sign. | `RuleCondition.EvaluateRawValue` |
| The regional settings of the server decide which number of a date such as 05/07/2008 is the day. A date with the year first has only one meaning. | `RuleCondition.EvaluateRawValue` |
| `[Policy.InceptionDate]` is the start of the first case record of the current term. `[Now]` is the time of the evaluation. | `Policy.InceptionDate` |
| An empty answer is no date, so it compares as text, and it is less than each date. A test for an older date thus also needs the test "not empty". | `RuleCondition.EvaluateRawValue` |
| The condition types "Years Since", "Months Between", and "Days Between" also give a period. They read a question of the policy only, and not a column. Assist does not use them. | `RuleCondition` |
| On an adjustment, a condition by column name can add up the numbers of the case records of the term. The rule test does not do this. | `PolicyAnswer.Aggregate` |

## Actions

| Fact | Class |
|---|---|
| With a key column, `Refer` adds one referral for each row that matches. The reason ends with the key of the row. | `EndorsementReferWrapper.Execute` |
| With no key column, `Refer` adds one referral with the plain reason. | `EndorsementReferWrapper.Execute` |
| `Include Endorsement` adds one endorsement for each row that matches, but only for a multi-page question with a key column. | `EndorsementIncludeEndorsementWrapper.Execute`, `Endorsement.GetAllMultiRowAnswerKeys` |
| For a table, or with no key column, `Include Endorsement` adds one endorsement to the case. | `EndorsementIncludeEndorsementWrapper.Execute` |
| When rows of a multi-page question with a key column match, `Remove Endorsement` takes the endorsement off those rows only. With no match on rows, it takes the endorsement off the case. One rule never does both. Each uses its own stored procedure. | `EndorsementRemoveEndorsementWrapper` |
| An endorsement action reads a comma or a slash as the end of an identifier. | `EndorsementLib.Splitters` |
| `Remove Endorsement` gives the procedure the case record, one identifier, and the key of the row. It does not say if a rule or a person added the endorsement. | `EndorsementsForCaseRecords.RemoveEndorsement` |
| `Include Endorsement` looks at the matching rows in their order, before it adds anything. When a deleted row comes before the first row that is not deleted, it stops and adds nothing, also not for the later rows. | `EndorsementIncludeEndorsementWrapper.Execute` |
| A condition by column name also reads the deleted rows, so a deleted row can match. | `Endorsement.GetTableColumnValuesByName` |
| `Include Endorsement` adds the endorsement as the system user. | `EndorsementIncludeEndorsementWrapper.Execute` |
| The rules run in the order that a stored procedure gives. There is one procedure for each value of the scheme setting that rates the main risk group first. | `Rules.GetForRunningOnCase`, `Rules.RunRules` |
| The list of one insurer, record type, and status is in the order of the priority, then the rule id. This is not the list that runs on a case. | `Rules` |
| `Table Column Total` with a key column marks only the first row. So the referral names the first row. | `EndorsementGetTableColumnTotalWrapper` |
| A document action also sends an email when `SendEmail` is `True`, or when the rule has no `SendEmail` value. The four document actions do the same. Each other text, also `true` in lower case and an empty text, sends no email. `Visible` has the same rule. With no `EmailTemplateSystemName`, the email uses the template of policy documents. | `GenerateDocumentWrapper` |
| A cleared referral with the same policy and the same full reason stops a new one, when the scheme setting is on. There is one setting each for new business, renewal, and adjustment. | `Endorsement.Refer` |
| A decline does not stop the later rules. | `Rules.RunRules` |

## What the pages say about the email of a document

The rule test, the case page, and the words of a rule use the same code, `documentEmail` in `ss-assist-app/src/domain/rules/document-email.ts`. It follows the row on `SendEmail` above, for the four document actions. For a value such as `true`, the pages say that the document sends no email, and why. Such a document is not in the count of the emails.

## What the rule test does

The code is in `ss-assist-app/src/domain/rule-test/`. `rows.ts` holds the logic for rows. The readings are `ALL_CONDITIONS`, `MULTI_ROW_READINGS`, `COLUMN_INDEX`, and `ROW_COUNT_MISSING` in `src/domain/rules/readings.ts`.

For two or more conditions on rows, `combineRows` works out two results. The first needs one row that matches each condition on a table. The second is what the engine does by position, in each order of the conditions. When all results agree, the rule test shows that outcome.

It shows "not evaluated" when:

- Only different rows match, and the table has no key column. The engine accepts different rows, but Assist has not confirmed it.
- Only different rows match, and Assist did not read the Published question set.
- The position problem can change the outcome.
- Every condition that Assist can read gives "did not fire", and the rule has another condition on rows that it cannot read. That condition can keep a key in the list. One value that does not match still gives "did not fire". So does `Table Column Total` beside only one condition on rows, because it marks the first key only.
- No row has an answer for the column name, and Assist did not read the columns. The case of the name can differ.
- A deleted row can change the outcome. Assist tries each possible answer of the deleted row, and keeps an outcome that is always the same. When fewer rows can be deleted than the case counts, only a match in a row that is there gives an outcome. The case read leaves out deleted answers (`SchemeServe.CasesApi/DAL/CaseRecordsDb.cs:412`).
- The conditions give too many rows and orders to try. The limit keeps the page fast. It does not apply when there is only one order and one list of rows, so a very large table still gets an outcome.
- The table has answers and no count answer, and Assist did not read its columns.
- The rule has no condition.

A condition on an empty answer compares as the engine does, since 2026-12-31. The answer is less than each number and each date. The reading is `CONDITION_EMPTY_ANSWER`. The rule test does not order an answer of spaces only with another value.

For the six operators that compare, the rule test also does this, since 2026-12-31:

- **A test value that is a formula.** The rule test does not work it out, so it shows "not evaluated". The reading is `CONDITION_TEST_VALUE`.
- **Two dates.** It compares two dates with the year first by day and time. For another form, such as 05/01/2026, it shows "not evaluated", because the server decides which number is the day. The reading is `CONDITION_DATES`.
- **A band.** The engine can read a band such as 6-10 as a date of the current year. The rule test tells two different bands apart, and does not order them.
- **The text of a test value.** It changes the quotes, the dashes, and the codes as the engine does. When a single quote is the reason that the same answer does not match, the trace says so. The reading is `CONDITION_TEST_VALUE`.
- **Number forms.** It reads the forms of a number that the engine reads. For two numbers, when one has more than 15 digits or is very large, it shows "not evaluated". The reading is `CONDITION_NUMBERS`.
- **Two decimals.** For `Contains`, `Not_Contains`, and `Regular_Expression`, it compares two numbers as texts with two decimals. For `Regular_Expression`, it shows "not evaluated" when the decimal sign of the server can change the result.
- **The order of texts.** .NET orders a character such as "£", an accent, or "[" by its own tables. When such a character decides the order, the rule test shows "not evaluated". Equality does not need the order.
- **An offset.** The engine moves a date with an offset to the time zone of the server. The rule test shows "not evaluated" when that zone can change the result.

### Where the rule test differs from the engine

- **Contents of two dates.** The rule test compares the texts of two dates as they are for `Contains`, `Not_Contains`, and `Regular_Expression`. The engine uses the form year-month-day, with no time.
- **Adjustments.** The engine can add up values across the case records of the term. The rule test reads one case record.
- **Key column.** The engine takes the key column from the question set version of the case (`Endorsement.ParsedTemplate`). Assist takes it from the Published set. The two can differ after a publish.
- **Errors.** With conditions on two tables, the engine can give an error in one order of the conditions. The rule test can show "did not fire" when each other order gives false.

## What is not known

- Does the platform choose a rule with no condition? A stored procedure decides it.
- Does `Remove Endorsement` keep an endorsement that a person added with the same identifier? A stored procedure decides it. The case record has the user who added it, so the procedure could tell the two apart. Checkpoint 3 of slice 18 tests it on dev.
- In which order does the procedure give the rules to run on a case? The order of the scopes comes from the grounding corpus only.
- Does an `Always Run` rule with `Remove Endorsement` also take off the endorsements of single rows? A stored procedure decides it. A built scheme does not need the answer: it has one more rule for each endorsement. That rule matches each row and takes the endorsement off.
- Does an endorsement go off a live property when an earlier property is deleted? The code says yes. `Remove Endorsement` does not stop at a deleted row. Example: property 1 is deleted and property 2 is live. The removal takes the endorsement off property 2. Then `Include Endorsement` stops at property 1 and does not add it again. Nobody saw this on a case. Checkpoint 3 of slice 18 tests it on dev. We found no form of the condition that prevents it. A condition by column name reads the deleted rows. A condition by column number is false for the whole table when one of its rows is deleted. The conditions on the rules that add an endorsement in our exports of real schemes test no deletion.
- Does the later version of the package behave in the same way?
