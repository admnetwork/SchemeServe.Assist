---
type: Reference
title: "R13: Quote routes with a request id fail on a null answer list"
description: A Core request stub. POST /quote/{requestId}, /quote/{requestId}/adjustment, and /quote/{requestId}/renewal build a request whose answer list is never created, then add to it. They probably throw a NullReferenceException on every call.
tags: [api, reference]
timestamp: 2026-11-27T00:00:00Z
---

# R13: Quote routes with a request id fail on a null answer list

Status: stub. Nic has not raised it with the Core team yet. No call has confirmed it. The finding comes from the source only.

## Problem

Three quote routes take a `requestId` from an earlier validation and create a record from the saved request.
Each one builds a new request object, and does not set its `Answers` list.
The model gives `Answers` no starting value.
Each route then calls `Answers.AddRange` on it, so the call probably throws a `NullReferenceException`.

## Evidence

Core at commit `e4dafc793`, master, 2026-11-26. `QA` is `SchemeServe.QuoteApi`. `CRCS` is `QA/BLL/CaseRecordCreationService.cs`.

| File and line | What it shows |
|---|---|
| `QA/Controllers/QuoteController.cs:47-54` | `POST /quote/{requestId}` calls `CreateQuotationFromRequestId`. |
| `QA/Models/CaseRecordCreation/NewQuoteRequest.cs:8-12` | `NewQuoteRequestWithAnswers.Answers` has no starting value and no constructor sets it. |
| `CRCS:69-78` | The new request is built with dates, client, agent, and scheme, and no `Answers`. Then `newQuoteRequest.Answers.AddRange(quote.Answers)`. |
| `QA/Models/CaseRecordCreation/AdjustmentRequest.cs:8-10` | The same for `AdjustmentRequestWithAnswers`. |
| `CRCS:103-107` | The same pattern for the adjustment. |
| `QA/Models/CaseRecordCreation/RenewalRequest.cs:6-8` | The same for `RenewalRequestWithAnswers`. |
| `CRCS:130-134` | The same pattern for the renewal. |

## Proposed change

Give `Answers` a starting value of an empty list in the three models, or set it in each object initializer.
The Core team chooses the change.

## Effect on Assist

None now. Slice 5 uses `POST /quote/`, `/quote/adjustment`, and `/quote/renewal`, which take the answers in the body.
A route that creates the record from the exact request that `:validate-all` checked would let Assist prove that the dry run and the write used the same body.

## Related

- [Core requests](/docs/core-issues/README.md) lists every request.
- [Spec: Slice 5, ingestion and quotes](/docs/specs/doing/slice-5-ingestion-and-quotes.md#facts-from-core).
