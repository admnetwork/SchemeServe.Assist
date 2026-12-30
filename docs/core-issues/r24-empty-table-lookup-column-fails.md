---
type: Reference
title: "R24: A lookup column in a table with no rows fails validation"
description: A Core request stub. A visible table has a lookup column, and the request has no rows for it. Then the check route and POST /quote fail with "Value not found in DataLookup <id>". Core checks the bare column name with an empty value. The lookup route gives a 404 for an empty value. The column default does not help, because Core skips _Row#0 when it finds the rows.
tags: [api, reference, validation, quote]
timestamp: 2026-12-21T00:00:00Z
---

# R24: A lookup column in a table with no rows fails validation

Status: stub. Not raised yet.

## Problem

Scheme 89660 on dev has a table `Cover_Away_from_Premises` with the lookup column `Location` (DataLookup 12758) and the column default `UK`.
A new business request with no cells for the table fails.
`POST /quote/{requestId}:validate-all` gives `status: Invalid`, and `POST /quote` gives this validation error and no case:

```
Cover_Away_from_Premises_Location: Value not found in DataLookup 12758 for Cover_Away_from_Premises_Location
```

The person did not ask for cover away from the premises, so the request has no rows for the table.
It is correct to send no rows. Core must not refuse the quote for this.

## Cause

Core at `origin/master` `cc0986700`, 2026-12-18. `QA` is `SchemeServe.QuoteApi`.
Two defects work together.

### 1. An empty lookup value fails

| File and line | What it shows |
|---|---|
| `QA/DAL/ValidationData.cs:337-340`, `:415-445` | A column of type `TextValidationFromLookup` or `FileLookup` gets a `Contains` lookup rule on `{table}_{column}`, with `TestIsMultiRow`. |
| `QA/BLL/RuleEvaluationService.cs:144-146` | A missing answer gives the value `""`. |
| `QA/BLL/RuleEvaluationService.cs:267-275` | Core calls `DataLookupPositionContains` first. Only after the call returns does an empty value pass (`string.IsNullOrEmpty(answer) \|\| ...`). |
| `SchemeServe.DataLookupsApi/Controllers/DataLookupsController.cs:245` | The route is `{id}/column/{position}/contains/{value}`. An empty value gives `.../contains/`, which matches no route. |
| `QA/BLL/RuleEvaluationService.cs:295-301` | A 404 makes a `Contains` rule fail. |

The dev request logs show `GET /datalookups/12758/column/1/contains/` with a 404 for each check on 2026-12-21.
`GET /datalookups/12758` gives 200 at the same time, so the lookup exists.

### 2. Core skips row 0, so the column default has no effect

| File and line | What it shows |
|---|---|
| `QA/BLL/ValidationService.cs:74-87` | `:initialise` saves a column default as `{table}_{column}_Row#0`. |
| `QA/BLL/InternalValidationServiceDataProcessor.cs:96-99` | `GetMultiRowIndexes` takes a name as a row only when it does not contain `_Row#0`. Only a MultiPage gets `_Row#0` (`:84-93`). |
| `QA/BLL/InternalValidationServiceDataProcessor.cs:52-67` | A table with no row index gets one check on the bare name, with no suffix. |
| `QA/BLL/CaseRecordCreationService.cs:1269-1276`, `:1367-1370` | `POST /quote` uses a column default only for a row that the request sends. |
| `QA/BLL/CaseRecordCreationService.cs:613-618`, `:2677-2705` | `POST /quote` checks the answers of the case record in `Mode.ReturnAll`, so it takes the same path. |

A bare `{table}_{column}` answer in the body does not help. `POST /quote` with `Cover_Away_from_Premises_Location = UK` gave the same error (2026-12-21).

### When it started

Until `99d2c9865` (SCH-9786, 2026-12-14), `ValidationData.cs` tested the type of the table, not the type of the column, so no table column got the lookup rule.
That commit gave each lookup column the rule. It did not change `IsLookupMatch` or `GetMultiRowIndexes`.

The row 0 work of 2026-12-07 to 2026-12-10 (`3293d7914`, `62ab1eabe`, `46427ee66`) makes `POST /quote` write row 0 of a table.
It removed the MultiPage `_Row#0` skip in `EvaluateValidation`. `GetMultiRowIndexes` still leaves out `_Row#0`, so Core writes row 0 of a table but does not check it.
A body with table rows 0 and 1 passes, because Core checks only row 1 (`POST /quote`, 2026-12-21).

### The same fault outside a table

The source shows two more cases. No test on an environment proved them. Core at `8274e3ec7`, which has the same code.

- A visible lookup question outside a table, with an empty answer or no answer. Core adds the rule also when the question is not required (`QA/DAL/ValidationData.cs:110-115`, `:337-341`). It checks the question one time with the value `""`, so defect 1 makes it fail.
- A visible MultiPage with a lookup column and no rows. Core always gives a MultiPage the row `_Row#0` (`QA/BLL/InternalValidationServiceDataProcessor.cs:84-93`), so it checks row 0 with the value `""`. An empty cell in a row that the request sends fails in the same way.

Requested change 1 corrects both cases.

## Requested change

1. `IsLookupMatch` passes an empty value before it calls the DataLookups API.
2. `GetMultiRowIndexes` includes `_Row#0` for a table, as `POST /quote` now writes it. A table with no rows gets no column check.

## Open questions

- Does the SchemeServe form always send a row for each visible table? That would explain why nobody saw this before.

## What Assist does until then

Nothing. Assist cannot send an answer that gets past the check without adding a table row that the person did not ask for.
The check and the quote show the platform message as it is.
