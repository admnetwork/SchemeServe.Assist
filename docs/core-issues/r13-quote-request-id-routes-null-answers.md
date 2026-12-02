---
type: Reference
title: "R13: Quote routes with a request id fail on a null answer list"
description: A Core request. At 247c7db, POST /quote/{requestId}, /quote/{requestId}/adjustment, and /quote/{requestId}/renewal built a request whose answer list was never created, then added to it. They probably threw a NullReferenceException on every call. Core master fixed it in 0a382949a on 2026-11-30.
tags: [api, reference]
timestamp: 2026-12-02T00:00:00Z
---

# R13: Quote routes with a request id fail on a null answer list

Status: fixed on Core master. Core commit `0a382949a`, "[QuoteApi][SCH-9420] Fix for NullReferenceException on new requestId endpoints", 2026-11-30, creates the list in the three models (`NewQuoteRequest.cs:11`, `AdjustmentRequest.cs:10`, `RenewalRequest.cs:8` at HEAD). Which environments run the fix is unknown. No call confirmed the defect. The finding came from the source only.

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
