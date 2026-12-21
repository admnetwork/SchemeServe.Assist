---
type: Reference
title: "R23: The rating post refuses _IndexLevel names"
description: A Core request stub, to look at later. POST /ratings refuses a rating name of the form Commission_<risk group id>_IndexLevel<n>, because its name check holds only Commission_<risk group id>. Assist lets the person strip such a table before the post, or upload the rating file.
tags: [api, reference, rating]
timestamp: 2026-12-21T00:00:00Z
---

# R23: The rating post refuses _IndexLevel names

Status: stub. Not raised yet. Nic and Ben must find more before the request goes to the Core team.

## Problem

An import of the ratings of a labs scheme into scheme 88393 on dev posted a rating with the name `Commission_104908_IndexLevel0` in a table. Core refused the post with a 400: "Commission_104908_IndexLevel0 is not a valid Question for Scheme 88393 in Table 3, Row 0, Column 2".

SchemeServe uses names of the form `<base>_IndexLevel<n>`, where `<base>` is a rate name of a risk group, such as `Commission_<risk group id>`. Core's post check does not know these names.

## Evidence

Core at `origin/master`, 2026-12-21. `RA` is `SchemeServe.RatingsApi`.

| File and line | What it shows |
|---|---|
| `RA/BLL/RatingsService.cs:108-112` | For each risk group, the name list holds only `Basic_<id>`, `Net_<id>`, `Commission_<id>`, and `CommissionFromInsurer_<id>`. |
| `RA/BLL/RatingsService.cs:132-140`, `:150-158` | The check compares the whole parameter, cut at `|`, with each name in the list, with no case. A name with an `_IndexLevel<n>` end is not equal to any name. |

## Open questions

- Ben says that in about 99% of ratings, no table needs the `<n>` value. Which ratings need it, and what does the engine do with it?
- The names may be specific to one client. Must Core accept them for each scheme?
- Which other reserved names does the engine accept that the post check refuses?

## What Assist does until then

Assist does not treat a table with an `_IndexLevel<n>` name as historic data (slice 12, Task 10d). The proposal shows the table. The person chooses one of two actions:

1. Strip the table, then Assist posts the rest of the rating.
2. Keep the table. The rating goes in the rating files when a file can hold it, and the person uploads it in the admin site.
