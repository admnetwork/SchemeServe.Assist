---
type: Reference
title: "R25: A lookup answer with a slash fails validation"
description: A Core request stub. An answer with the character "/" on a lookup question fails the check of a quote, also when the lookup holds the answer. Core puts the answer in the URL path of the lookup route.
tags: [api, reference, validation, quote]
timestamp: 2026-12-23T00:00:00Z
---

# R25: A lookup answer with a slash fails validation

Status: stub. Not raised yet.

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

The review of slice 11 Task 12 showed the fault on 2026-12-23, with a small local app that has the same route. There is no test with the deployed route.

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
