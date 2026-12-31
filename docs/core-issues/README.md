---
type: Reference
title: Core Requests
description: The index of backend changes that Assist asks of SchemeServe.Core, R1 to R28, with a link to the detail of each.
tags: [api, reference]
timestamp: 2026-12-01T00:00:00Z
---

# Core Requests

Each request is a backend change that an Assist feature depends on. None is in Assist's scope.
R1 and R4 to R8 have their detail in the [Rewrite Brief](/docs/rewrite-brief.md#requests-for-core) table.
R2, R3, and each request from R9 on have their own file in this directory.
Give the next request the next free number.

| Id | Change | Detail | Status |
|---|---|---|---|
| R1 | A rule run with no side effects on a case record. | Rewrite Brief | - |
| R2 | `PATCH /rules/{id}` saves the rule row. A delete or a working disable. | [R2](/docs/core-issues/r2-rule-patch-skips-row.md) | Item 1 done on master, `220c49b84` (SCH-8237), 2026-12-18. Dev, labs, beta, and live run it. Items 2 to 4 open. |
| R3 | Accept `InsurerId` 0 on `POST /rules` on every environment. | [R3](/docs/core-issues/r3-rule-post-insurer-zero.md) | Done on master, `73a86e308`, 2026-11-26. Dev, labs, beta, and live run it. |
| R4 | An automatic or manual flag on a case record's endorsement. | Rewrite Brief | - |
| R5 | Generate documents without a new referral after a referral is cleared. | Rewrite Brief | - |
| R6 | Name the rule in an error and in the referral text. | Rewrite Brief | - |
| R7 | Return the insurer that a quote selected. | Rewrite Brief | - |
| R8 | A route that lists condition and action types. | Rewrite Brief | - |
| R9 | `GET /rules` leaves out deleted conditions, actions, and parameters. | [R9](/docs/core-issues/r9-rules-list-deleted-children.md) | Stub. Not raised yet. |
| R10 | `GET /cases/caserecords/` accepts a `SortBy` that names a column of its table variable. | [R10](/docs/core-issues/r10-case-records-sort-duplicate-column.md) | Stub. Not raised yet. |
| R11 | `:setstatus` honours `sendAllEmailsTo`, `action`, and `reRunRating`. | [R11](/docs/core-issues/r11-setstatus-ignores-email-redirect.md) | Stub. Not raised yet. |
| R12 | `PATCH /schemes/{id}` works, so that Assist can add an insurer to an existing scheme. | [R12](/docs/core-issues/r12-scheme-patch-not-implemented.md) | Stub. Not raised yet. |
| R13 | The quote routes with a `{requestId}` create their answer list before they add to it. | [R13](/docs/core-issues/r13-quote-request-id-routes-null-answers.md) | Fixed on Core master in `0a382949a`, 2026-11-30. Deployment for each environment unknown. |
| R14 | `POST /clients` keeps the `AgentId` of the body for a master user. | [R14](/docs/core-issues/r14-client-post-overwrites-agent.md) | Stub. Not raised yet. |
| R15 | A choice default is stored as plain text, so that Core's options check accepts it. | [R15](/docs/core-issues/r15-default-html-entity.md) | Stub. Not raised yet. Assist works around it (Task 9q). |
| R16 | `GET /insurers/` passes its `Search` text as a SQL parameter. Security. | [R16](/docs/core-issues/r16-insurer-search-sql-text.md) | Done on master, `96789ef9a` (SCH-9476), 2026-11-30. Assist sends no search to the route. |
| R17 | The data lookup `contains` routes pass the route value as a SQL parameter. Security. | [R17](/docs/core-issues/r17-data-lookup-contains-sql-text.md) | Stub. Not raised yet. Nic raises it. Assist does not call the routes. |
| R18 | `POST /sites/defaultsetting` passes the `Key` as a SQL parameter. Security, admin-only route. | [R18](/docs/core-issues/r18-default-setting-key-sql-text.md) | Stub. Not raised yet. Low priority. |
| R19 | A paged search on any part of a value in a data lookup, and a fixed row order for the paged read. | [R19](/docs/core-issues/r19-data-lookup-paged-search.md) | Stub. Not raised yet. Nic raises it after R17. Assist filters only the rows it has read (Task 9af). |
| R21 | `POST /ratings` deletes only a rating of the same record type and dates, in its transaction. | [R21](/docs/core-issues/r21-rating-post-deletes-other-ratings.md) | Stub. Not raised yet. Until R21 is on the target, Assist posts only the First Premium ratings of an import. |
| R22 | Administrators can write a rate (`POST /rates`, `PATCH /rates/{id}`). Feature request. | [R22](/docs/core-issues/r22-rate-write-for-administrators.md) | Stub. Not raised yet. An AdmSuperUser can write rates now. |
| R24 | Core checks the first row of a table, and a lookup column in a table with no rows does not fail. Both apply to `validate-all` and `POST /quote`. | [R24](/docs/core-issues/r24-empty-table-lookup-column-fails.md) | Ready to raise, early. Nic raises it. Since `892c59cc9` (2026-11-30), a table with one row and a required column fails. It can refuse Heron submissions that come through `POST /quote`. It also blocks a quote of scheme 89660 on dev. |
| R25 | A lookup answer with the character "/" passes the check of a quote. | [R25](/docs/core-issues/r25-lookup-answer-with-slash.md) | Ready to raise. Nic raises it. It blocks a default answer of scheme 2313 on labs. 4 of the 6 lookups of the Acturis workbooks have such answers. |
| R26 | `POST /quote/{id}:proceed` checks the present status before it sets Pending. Possible security gap. | [R26](/docs/core-issues/r26-proceed-no-status-check.md) | Stub. Not raised yet. Not proved with a call. |
| R27 | `POST /ratings` accepts an empty value and the condition name `Value`, as live ratings hold them. | [R27](/docs/core-issues/r27-rating-post-refuses-empty-value.md) | Stub. Not raised yet. The empty value is proved on dev. |
| R28 | `POST /datalookups/fromfile` creates a lookup of millions of rows, or a route adds rows in parts. | [R28](/docs/core-issues/r28-large-lookup-fromfile-500.md) | Stub. Not raised yet. The Arden log of three 500s on dev is not read yet. Until then, the person uploads such lookups by hand. |
