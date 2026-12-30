---
type: Reference
title: "R22: Administrators cannot write a rate"
description: A Core feature request stub. POST /rates and PATCH /rates/{id} are ServiceAuthorise, so only an AdmSuperUser can write the Rates & Fees values of a scheme through the API.
tags: [api, reference]
timestamp: 2026-12-18T00:00:00Z
---

# R22: Administrators cannot write a rate

Status: stub. A feature request. Nic has not raised it with the Core team yet.

## Problem

The Rates & Fees panel of a scheme shows its rates, such as the Insurer Commission of each risk group.
Through the API, only a user with the `Service` permission can write a rate.
`AdmSuperUsers` has it. `Administrators` has read access only.
So an Administrator cannot copy the rates of a scheme to another site with Assist. The admin screen can write them.

## Evidence

Core at `origin/master` `220c49b84`, 2026-12-18. `RA` is `SchemeServe.RatesApi`.

| File and line | What it shows |
|---|---|
| `RA/Controllers/RatesController.cs:73` | `POST /rates` is `ServiceAuthorise`. |
| `RA/Controllers/RatesController.cs:91` | `PATCH /rates/{id}` is `ServiceAuthorise`. |
| `BaseApi/PermissionsJson/Administrators.json:1135-1145` | `/rates`, `/rates/deleted`, and `/rates/{id}` are read only (`R`). |
| `BaseApi/PermissionsJson/AdmSuperUsers.json:1` | `CRUDS` on `GLOBAL`, so an AdmSuperUser passes `ServiceAuthorise`. |

## Proposed change

`POST /rates` and `PATCH /rates/{id}` accept a user with create or update access to the scheme.
`Administrators.json` gives `C` and `U` on `/rates` and `/rates/{id}`.
The Core team chooses the change.

## Effect on Assist

- [Slice 12](/docs/specs/doing/slice-12-ratings.md) Part A writes the rates of an import for an AdmSuperUser. For an Administrator, it gives a list of values to type in.

## Related

- [Core requests](/docs/core-issues/README.md) lists R1 to R22.
- [R21](/docs/core-issues/r21-rating-post-deletes-other-ratings.md), the rating post defect.
