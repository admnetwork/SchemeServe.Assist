---
type: Guide
title: "Spec stub: Slice 12, rating generator"
description: A stub for the rating part of slice 12 that carries over the experiment's rating file generator. It builds from Core's structured rating model, reads real ratings as examples, checks a draft against the convert route, and writes a draft rating through the API after Confirm.
tags: [spec, idea, rating, model]
timestamp: 2026-11-26T00:00:00Z
---

# Spec stub: Slice 12, rating generator

Status: idea. Nic asked for this on 2026-11-26. It is the rating part of slice 12. Not planned yet.
Sources: the experiment's `src/rating.ts` and `src/routes/rating.ts` in `../ss-intent-assistant`, as a design reference only. `../SchemeServe.Core` at commit `247c7db`. `RA` is `SchemeServe.RatingsApi`.

## Why

The experiment drafted First Premium rating files as CSV from the rating section of a specification.
It could not read Core, so it took its vocabulary and its rules from the grounding corpus and from one finished scheme.
It never uploaded or saved a file. The person downloaded the CSV when the checker passed, and uploaded it by hand.
Nic's view: with Core and database access, Assist can do this much better.

## What the experiment did

Carry over the design, not the code.

- One CSV for each insurer and upload slot: First Premium Main, and one slot for each add-on risk group.
- Each file is a list of blocks. A block is a header row and value rows.
- A checker resolves each name in a header or a cell against a name index from the question set.
- Six drafted actions: `SetCover`, `SetRate`, `SetFee`, `SetMinNet`, `SetRateFromLookup`, `ApiRequest`. Twelve more known actions were refused by name, because the corpus had no worked example.
- Large schemes were sliced: one model call for each insurer and slot, then for each batch of risk groups. A whole-draft call on a large scheme ran past the provider's time limit on 2026-10-15.

## What Core gives now

| Fact | Detail | Source |
|---|---|---|
| Structured model | A rating is one scheme, insurer, risk group, and record type, with effective dates. It holds tables with a run index. A table holds rows. A row holds conditions and actions, each with a name, a parameter, a value, and a column index. A condition can also have a range minimum and maximum. | `RA/Models/Rating.cs:15-175` |
| Tables in the database | `RateTableCollections`, `RateTables`, `RateTableRows`, `RateTableRowConditions`, `RateTableRowActions`. Rows, tables, conditions, and actions carry a `Deleted` flag. | `RA/Models/Dbo.cs:13-100` |
| Routes | Prefix `ratings`. List, read, create, update, and delete for ratings, and the same under `ratings/drafts`. Administrator access. | `RA/Controllers/RatingsController.cs:23-24`, `DraftRatingsController .cs:24`, `BaseApi/Controllers/CrudController.cs:150`, `:188`, `:218` |
| CSV to model | `POST /ratings/convert` with `text/csv` returns a `RatingInput`. It writes nothing. | `RatingsController.cs:68-74` |
| Model to CSV | `GET /ratings/{id}/file` returns the CSV of a saved rating. | `RatingsController.cs:34-66` |
| Record types | `First Premium`, `Adjustment`, `Renewal`. | `RA/Models/RatingScheme.cs:12-18` |

The rating engine is in the legacy library, which has no source here. So Core gives the shape of a rating, but not what each action does at run time.

## What could be better

These are candidates. The spec for this slice chooses from them.

1. **Vocabulary from real data.** Count the condition and action names on real ratings, as query D did for rules. Draft only the names that real schemes use, with their real parameter forms.
2. **Real examples.** Read the ratings of a similar scheme through the API, and give the model a curated slice of them as examples. The experiment had only the corpus.
3. **A check by Core.** Send each drafted CSV to `POST /ratings/convert`. A CSV that Core cannot convert is a blocking issue. The experiment's checker could only guess.
4. **A structured draft.** The model drafts `RatingInput` JSON, or code builds it from a draft table. Code checks every name against the question set and the scheme's insurers and risk groups.
5. **A write after Confirm.** Save the result as a draft rating through `ratings/drafts`, so that a person can review it in the admin screens. A write to `ratings` waits for a later decision.
6. **All record types.** Adjustment and renewal ratings, and not First Premium only.
7. **Compare.** Read back the saved draft and compare it with the intent, as the scheme edit does. Compare a draft with the live rating of the same slot.

## Relation to other slices

- Slice 12, "Gaps and rating", holds this work. Nic first placed it after slice 13, then kept it in slice 12 on 2026-11-26.
- The bundle compare of slice 11 gives the measure. Slice 11, build from specification, also gives the slicing. Slice 9 was dropped on 2026-12-03.
- The [Panel of insurers](../../rewrite-brief.md#the-panel-of-insurers) row "Rating file: upload contract not yet read" is answered in part by the routes above.

## Queries for Nic to run

Read-only. Each query returns counts or names only. None returns a value from a cell. Run each on dev first.

Query R1 must prove which condition names real ratings use, and how often.

```sql
SELECT c.ConditionName, COUNT(*) AS Uses, COUNT(DISTINCT t.RateTableCollectionId) AS Ratings
FROM RateTableRowConditions c
JOIN RateTableRows r ON r.RateTableRowId = c.RateTableRowId
JOIN RateTables t ON t.RateTableId = r.RateTableId
JOIN RateTableCollections rc ON rc.RateTableCollectionId = t.RateTableCollectionId
WHERE c.Deleted = 0 AND r.Deleted = 0 AND t.Deleted = 0 AND rc.DeletedById = 0
GROUP BY c.ConditionName
ORDER BY Uses DESC;
```

Query R2 must prove the same for action names, and which actions use a parameter.

```sql
SELECT a.ActionName,
       COUNT(*) AS Uses,
       SUM(CASE WHEN a.ActionParameter IS NULL OR a.ActionParameter = '' THEN 0 ELSE 1 END) AS WithParameter,
       COUNT(DISTINCT t.RateTableCollectionId) AS Ratings
FROM RateTableRowActions a
JOIN RateTableRows r ON r.RateTableRowId = a.RateTableRowId
JOIN RateTables t ON t.RateTableId = r.RateTableId
JOIN RateTableCollections rc ON rc.RateTableCollectionId = t.RateTableCollectionId
WHERE a.Deleted = 0 AND r.Deleted = 0 AND t.Deleted = 0 AND rc.DeletedById = 0
GROUP BY a.ActionName
ORDER BY Uses DESC;
```

Query R3 must prove the size of real ratings: tables, rows, and items for each rating, by record type. It tells the slice how to slice the model calls.

```sql
SELECT rc.RecordType,
       COUNT(DISTINCT rc.RateTableCollectionId) AS Ratings,
       COUNT(DISTINCT t.RateTableId) AS Tables,
       COUNT(DISTINCT r.RateTableRowId) AS Rows,
       MAX(x.RowsInRating) AS MaxRowsInOneRating
FROM RateTableCollections rc
JOIN RateTables t ON t.RateTableCollectionId = rc.RateTableCollectionId AND t.Deleted = 0
JOIN RateTableRows r ON r.RateTableId = t.RateTableId AND r.Deleted = 0
JOIN (SELECT t2.RateTableCollectionId, COUNT(*) AS RowsInRating
      FROM RateTables t2 JOIN RateTableRows r2 ON r2.RateTableId = t2.RateTableId
      WHERE t2.Deleted = 0 AND r2.Deleted = 0
      GROUP BY t2.RateTableCollectionId) x ON x.RateTableCollectionId = rc.RateTableCollectionId
WHERE rc.DeletedById = 0
GROUP BY rc.RecordType;
```

Query R4 must prove how the parameter of each action name is formed, from up to five distinct parameter forms for each name. Nic checks the result before he saves it. A parameter is a question or table name, not client data, but a result row with client data must be removed.

```sql
SELECT ActionName, ActionParameter
FROM (SELECT a.ActionName, a.ActionParameter,
             ROW_NUMBER() OVER (PARTITION BY a.ActionName ORDER BY MIN(a.RateTableRowActionId)) AS n
      FROM RateTableRowActions a
      WHERE a.Deleted = 0 AND a.ActionParameter IS NOT NULL AND a.ActionParameter <> ''
      GROUP BY a.ActionName, a.ActionParameter) p
WHERE n <= 5
ORDER BY ActionName, n;
```

The column names come from `RA/Models/Dbo.cs:13-100`. The column `DeletedById` on `RateTableCollections` comes from the same file. If a query fails on a column name, the database differs from the model. Nic notes it, and the agent reads the table definition again.

## Open questions

1. Answered on 2026-11-26. This stub is the rating part of slice 12.
2. Does a draft rating under `ratings/drafts` show in the admin screens, and how does a person turn it into a live rating? Core has no publish route for drafts. The agent reads the admin path when the slice starts.
3. Which source drives the generator: a specification document, an Acturis workbook, another scheme's rating, or all three?
4. Who checks the first drafts: an underwriter, or Nic?
5. Can the legacy engine's behaviour for each action be learned from a test case in place of source? R1 and a dry run on a case might show it.
