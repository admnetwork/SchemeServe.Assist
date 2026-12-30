---
type: Reference
title: "R27: The rating post refuses content that SchemeServe already holds"
description: A Core request stub. POST /ratings refuses an item with an empty value and a condition with the name Value. SchemeServe holds and returns live ratings with both, so a copy of such a rating by the API is not possible.
tags: [api, reference, rating]
timestamp: 2026-12-30T00:00:00Z
---

# R27: The rating post refuses content that SchemeServe already holds

Status: stub. Not raised yet. A test on dev proved the refusal of an empty value (2026-12-30).

## Problem

`GET /ratings/{id}` returns a live rating of a labs scheme. `POST /ratings` refuses the same content for the copy of the scheme on dev. So the API cannot write a rating that it can read.

The admin site takes the same content. On 2026-12-30, Nic uploaded the rating file of this rating to scheme 91523 on dev, and the monolith accepted it. The file has every table, with the empty items and the `Value` conditions. The code of that upload is not in the Core repository.

Assist then read the three uploaded ratings of scheme 91523 with `GET /ratings/{id}`, and a script compared them with the labs ratings. All 5,452 items agree, apart from the new ids of the scheme, the insurer, and the risk groups. Each empty value is still empty. So SchemeServe can hold this content, and only the post refuses it.

There are two causes:

1. **An empty value.** The model marks `Value` as required. The post gave a 400 and wrote nothing. The message "The Value field is required." came 7 times. Assist left one table with an empty item out of the post.
2. **The condition name `Value`.** The check of the names does not know it. The rating uses it to test a value that an outside service gave, such as the answer of Flood Re.

[R23](/docs/core-issues/r23-rating-post-index-level-names.md) is a third cause: the names with `_IndexLevel<n>`.

## Why the content is correct

The First Premium rating of the test has 8 empty items. They have a purpose:

- An action sets the age rate of a person below 18 to empty.
- An action sets the type of cover to empty when the sum insured is 0.
- An action sets an override of the commission to empty.
- A condition tests that an answer is empty.

A value of 0 or a missing item can change the price. A value of one space does not help, because the check refuses it too.

## Evidence

Core at commit `e08358c00`. `RA` is `SchemeServe.RatingsApi`.

| File and line | What it shows |
|---|---|
| `RA/Models/Rating.cs:182`, `:184` | `Name` and `Value` of an item have `[Required]`. This attribute refuses an empty text and a text of spaces. |
| Commit `b9b035051`, 2025-01-14, "[RatingsApi] Fixes for Ratings POST" | This commit added `[Required]` to `Name` and `Value`. Before it, the model had no such rule. |
| `RA/BLL/RatingsService.cs`, `Create` | Core validates the rating, then writes it to the database itself. It does not call the monolith. |
| `RA/Models/DraftRatings.cs:181-183` | The model of a draft rating does not have `[Required]` on the same fields. |
| `RA/BLL/RatingsService.cs:128-130` | A condition name must be in the enum `ConditionNames`. If not, the post gives "is not a valid Output Condition". |
| `RA/Models/RateTableRowItem.cs:18` | The stored item has a plain text value, with no rule against an empty text. |

## What nobody proved

- The refusal of the condition name `Value` comes from the source and from the names that Assist knows. No post with this name was sent.
- Nobody read the code of the admin upload.

## Requested change

1. Accept an empty `Value` in `POST /ratings`, for example with `[Required(AllowEmptyStrings = true)]`. A missing value can still give a 400.
2. Accept each condition name that the rating engine knows, `Value` included.
3. A test reads a live rating with `GET /ratings/{id}` and posts the same content. The post must accept it.

Point 3 also covers R23.

## What Assist does until then

Assist gives a rating file with every table, and the person uploads it in the admin site.
Slice 19 adds a clear text before the Confirm, so that nobody expects a post (`design/DIFFERENCES.md`, row P19).

## Related

- [R21](/docs/core-issues/r21-rating-post-deletes-other-ratings.md), a rating post deletes another live rating.
- [R23](/docs/core-issues/r23-rating-post-index-level-names.md), the names with `_IndexLevel<n>`.
- [Core requests](/docs/core-issues/README.md).
