---
type: Reference
title: "R21: Rating POST deletes a rating of another record type or date"
description: A Core request stub. POST /ratings deletes the newest live rating with the same scheme, insurer, and risk group, outside its transaction. It does not compare the record type or the effective dates, so an import of a First Premium and a Renewal keeps only the last.
tags: [api, reference]
timestamp: 2026-12-18T00:00:00Z
---

# R21: Rating POST deletes a rating of another record type or date

Status: stub. Nic has not raised it with the Core team yet.

## Problem

`POST /ratings` makes a new rating. Then it deletes the newest live rating with the same scheme, insurer, and risk group.
It does not compare the record type or the effective dates.

A scheme can have a First Premium, an Adjustment, and a Renewal rating for one insurer and risk group. It can also have two date versions of one record type.
A post of each of these ratings deletes the one before it. Only the last post stays live.
So no caller can make the ratings of such a scheme through the API.

## Evidence

Core at `origin/master` `220c49b84`, 2026-12-18. The lines are the same at `2d781fe04`. `RA` is `SchemeServe.RatingsApi`.

| File and line | What it shows |
|---|---|
| `RA/BLL/RatingsService.cs:35` | `Create` finds the previous rating before the transaction. |
| `RA/BLL/RatingsService.cs:46` | The new rating commits. |
| `RA/BLL/RatingsService.cs:55-58` | The previous rating is deleted, outside the transaction. |
| `RA/DAL/RatingsDb.cs:341-345` | The query: `SchemeId`, `InsurerId`, `RiskGroupId`, and `DeletedById = 0`, newest first. No `RecordType` and no effective dates. |
| `RA/BLL/DraftRatingsService.cs:34-60` | `POST /ratings/drafts` deletes no draft. Before commit `44166ab46`, it deleted an older draft. |

No branch fixes it. `origin/simon/new-ratings-engine` does not change `RatingsService.cs` or `RatingsDb.cs`.
Nobody called the route to prove it. The evidence is a read of the code.

## Second fault

The delete runs after the commit, outside the transaction. If the delete fails, two ratings for one slot stay live.

## Proposed change

The delete also matches the record type.
The Core team chooses the rule for the effective dates:

- Replace only a rating with the same effective dates.
- Or replace each rating whose dates overlap the dates of the new rating.

The delete runs in the same transaction as the write.
A caller can also ask for no delete, for example with a query flag, so that an import can add a rating with no replace.

## Effect on Assist

- [Slice 12](/docs/specs/doing/slice-12-ratings.md) Part A posts only the First Premium ratings until R21 is on the target. A First Premium post is the first write to its group, so it deletes nothing that the import needs. The import gives mapped rating files for the other ratings.
- [Slice 15](/docs/specs/doing/slice-15-system-id-change.md) posts a changed rating of the same scheme. A scheme with more than one rating in one slot is at risk there too.

## Related

- [Core requests](/docs/core-issues/README.md) lists R1 to R21.
