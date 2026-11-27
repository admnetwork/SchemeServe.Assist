---
type: Reference
title: "R14: Client POST replaces the agent with the caller's account"
description: A Core request stub. POST /clients sets the client's account from AgentId, then replaces it with the caller's account. So a master user cannot create a client for an agent.
tags: [api, reference]
timestamp: 2026-11-27T00:00:00Z
---

# R14: Client POST replaces the agent with the caller's account

Status: stub. Nic has not raised it with the Core team yet. No call has confirmed it. The finding comes from the source only.

## Problem

`POST /clients` takes an `AgentId`. The translation sets the client's `AccountId` from it.
The data layer then sets `AccountId` to the caller's account before the insert.
So the `AgentId` in the body has no effect. A client created by a master user belongs to the master account, not to the agent.

## Evidence

Core at commit `e4dafc793`, master, 2026-11-26. `CL` is `SchemeServe.ClientsApi`.

| File and line | What it shows |
|---|---|
| `CL/Models/Client.cs:34-42` | `ClientInput` has `AgentId`. |
| `CL/BLL/ClientTranslationService.cs:18-23` | `ToDbo(Input)` sets `dbo.AccountId = input.AgentId`. |
| `CL/DAL/ClientsData.cs:38-44` | `Create` calls `ToDbo`, then sets `dbo.AccountId = user.AccountId`, then inserts. |

## Proposed change

Keep the `AgentId` from the body when the caller is a master user and the agent is permitted.
Use the caller's account only when the body has no agent, or when the caller is an agent.
The Core team chooses the change.

## Effect on Assist

None now. Slice 5 does not call `POST /clients`. A new business quote with no `ClientId` lets `POST /quote/` create the client with the quote's agent (`QA/BLL/CaseRecordCreationService.cs:643`, `:1121-1227`).
A later feature that creates a client before a quote would need this fix.

## Related

- [Core requests](/docs/core-issues/README.md) lists every request.
- [Spec: Slice 5, ingestion and quotes](/docs/specs/doing/slice-5-ingestion-and-quotes.md#facts-from-core).
