---
type: Reference
title: "R25: A lookup answer with a slash fails validation"
description: A Core request stub. An answer with the character "/" on a lookup question fails the check of a quote, also when the lookup holds the answer. Core puts the answer in the URL path of the lookup route.
tags: [api, reference, validation, quote]
timestamp: 2026-12-23T00:00:00Z
---

# R25: A lookup answer with a slash fails validation

Status: ready to raise. Not raised yet. Nic raises it.

## Problem

A question or a column uses a lookup, and the lookup holds an answer with the character "/", for example `Cafe/Bar`.
When a quote sends that answer, Core refuses the quote with "Value not found in DataLookup <id>".
The answer is correct, so Core must accept it.

## Cause

Core at `8274e3ec7`. `QA` is `SchemeServe.QuoteApi`. `DL` is `SchemeServe.DataLookupsApi`.

| File and line | What it shows |
|---|---|
| `QA/DAL/ValidationData.cs:337-341`, `:415-445` | A question or a column of type `TextValidationFromLookup` or `FileLookup` gets a `Contains` lookup rule. |
| `QA/BLL/RuleEvaluationService.cs:267-275` | The rule sends the answer to `DataLookupPositionContains`. |
| `SchemeServe.Libs/SchemeServe.Core.Router/BLL/OpenApiPartials.cs:66-69` | The call goes to the route `PositionLookupContains`. |
| `DL/Controllers/DataLookupsController.cs:245` | The route is `{id}/column/{position:int}/contains/{value}`. The answer is one segment of the URL path. |
| `QA/BLL/RuleEvaluationService.cs:275`, `:295-301` | No row, or a 404, makes a `Contains` rule fail. |

A "/" in a path starts a new segment, so the route does not match. ASP.NET Core does not decode `%2F` in a path, so an escaped "/" reaches the search as `%2F`, and no row matches.

## Evidence

The review of slice 11 Task 12 showed the fault on 2026-12-23, with a small local app that has the same route. There is no direct call of the deployed route.

Two runs of `validate-all` on 2026-12-30 show the refusal on deployed systems:

| Environment | Question | Lookup | Reply |
|---|---|---|---|
| labs, scheme 2313 | `CurrentInsurer` | 1428, 47 rows | "Value not found in DataLookup 1428 for CurrentInsurer" |
| A scheme copy, from a saved review | `CurrentInsurer` | 10795 | "Value not found in DataLookup 10795 for CurrentInsurer" |

On labs, the scheme default of the question is "Other / Unknown". Lookup 1428 holds a row with exactly the same characters. The submission named no current insurer, so the refused answer was most likely this default. The request body was not saved, so this is not proved.

The effect: a scheme default can block the quote. The person cannot choose the correct answer "Other / Unknown". Only an insurer name that is not true passes the check.

To prove it, send `validate-all` for scheme 2313 on labs two times. First send `CurrentInsurer` as "Other / Unknown". Then send it as "Allianz". Only the first one must fail.

The two Acturis workbooks have such answers in 4 of their 6 lookups:

| Lookup | Rows | Rows with "/" |
|---|---|---|
| Property Owners - Previous commercial occupant type | 975 | 67 |
| Property Owners - Occupant Type | 975 | 67 |
| Commercial Combined Package - Trade | 1,782 | 60 |
| Commercial Combined Package - Make and model of safe | 3,063 | 67 |

## Requested change

1. The check sends the answer in the query string or in a request body, not in the path.
2. The `contains` routes accept each character that a lookup can hold. `DL/BLL/DataLookupService.cs:174-177` throws for the character "]". [R17](/docs/core-issues/r17-data-lookup-contains-sql-text.md) asks for the removal of that guard.

## What Assist does until then

- The build of an Acturis workbook makes a lookup of a long list, also when an answer has "/". The person can choose Text for the question. [Acturis conventions](/docs/acturis-conventions.md) gives this limit under `power-list-lookup`.
- A list with "]" in an answer becomes Text, and the build reports it.

## Related

- [R24](/docs/core-issues/r24-empty-table-lookup-column-fails.md), an empty answer on the same route.
- [Core requests](/docs/core-issues/README.md).
