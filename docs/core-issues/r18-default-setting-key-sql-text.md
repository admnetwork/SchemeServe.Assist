---
type: Reference
title: "R18: The default site setting create puts the key into the SQL"
description: A Core request, security, low priority. POST /sites/defaultsetting adds the body Key to a SQL statement as text, not as a parameter. Only admin users can call the route.
tags: [api, reference, security]
timestamp: 2026-11-30T00:00:00Z
---

# R18: The default site setting create puts the key into the SQL

Status: stub. Not raised yet. Priority: low (Nic, 2026-11-30). It is the same class of defect as [R16](/docs/core-issues/r16-insurer-search-sql-text.md), but only admin users can call the route.

## Problem

SchemeServe.SitesApi checks for a duplicate key before it creates a default site setting. That check adds the `Key` of the request body to its SQL text, between single quotes. The key is not a parameter. A `'` in the key changes the statement that the database runs.

The route has `AdmOnlyAccess`, so only an admin user can send the key. This limits the exposure, but the defect class is the same.

## Evidence

Core at commit `96789ef9a`, master, 2026-11-30.

| File and line | What it shows |
|---|---|
| `SchemeServe.SitesApi/Controllers/SiteSettingsController.cs:103` | `POST /sites/defaultsetting`, with `CreateAuthorise` and `AdmOnlyAccess`. It calls `CanCreateDefaultSetting` with the body. |
| `SchemeServe.SitesApi/BLL/SiteSettingsService.cs:41-42` | `CanCreateDefaultSetting` passes `input.Key` to `AnySettingHasMatchingKeyname`. |
| `SchemeServe.SitesApi/Models/SiteSetting.cs:13` | `Key` is a plain `string` with no validation attribute. |
| `SchemeServe.SitesApi/DAL/SiteSettingsDb.cs:63-75` | `CountSettingsWithMatchingKeyname` adds `SettingKey = '{keyname}'` to the `WHERE` text and sends an empty `DbParams`. |

## Proposed change

Pass the key as a parameter, for example `@Keyname`, and use `SettingKey = @Keyname`.

## How this was found

The same wider search of Core that found [R17](/docs/core-issues/r17-data-lookup-contains-sql-text.md).

## Effect on Assist

None. Assist does not create site settings.

## Related

- [Core requests](/docs/core-issues/README.md).
- [R16](/docs/core-issues/r16-insurer-search-sql-text.md) and [R17](/docs/core-issues/r17-data-lookup-contains-sql-text.md), the same class of defect.
