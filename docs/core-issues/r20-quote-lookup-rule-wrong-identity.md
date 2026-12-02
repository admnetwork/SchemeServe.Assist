---
type: Reference
title: "R20: A quote lookup rule calls DataLookups with the identity of another tenant"
description: A Core request, security. QuoteApi registers CaseRecordCreationService as a singleton, so the LoggedInUserService inside it keeps the first caller of each pod. A lookup rule then calls DataLookups with that caller's token, and POST /quote gives a 500 with 401 or 403.
tags: [api, reference, security]
timestamp: 2026-12-02T00:00:00Z
---

# R20: A quote lookup rule calls DataLookups with the identity of another tenant

Status: stub. Not raised yet. Nic raises it with the Core team. Priority: high. It is a cross-tenant identity defect in live, and it gives 500 errors to an API customer.

## Problem

SchemeServe.QuoteApi registers `CaseRecordCreationService` as a singleton. Its dependencies include a `LoggedInUserService`, which is scoped. The container makes the singleton once for each pod, so that one `LoggedInUserService` stays for the life of the pod. Its `GetCallingUser()` keeps the first user that it reads, and returns that user to every later request on the pod.

A rule with a lookup test calls `RuleEvaluationService.IsLookupMatch`. That method gets the user from this kept service, then calls `GET /datalookups/{id}/column/{position}/contains/{value}` with `AsSystemAccessGroupMasterUser()`. The call therefore goes with the token and the correlation ID of the first caller on the pod, not the caller of the current request.

- When the first caller belongs to another master account, DataLookups returns 403.
- When the token of the first caller is more than 24 hours old, DataLookups returns 401. Every lookup on that pod then fails until the pod restarts.
- `IsLookupMatch` catches a 404 only. A 401 or a 403 goes up, and the client gets a 500.

A retry often succeeds, because the load balancer sends it to another pod.

The defect came in with commit `ab4ed615c`, 2026-05-28 (SCH-4651, "FP endpoint"), which added the singleton registration.

## Evidence

### Code

Core at commit `96789ef9a`, master, 2026-11-30.

| File and line | What it shows |
|---|---|
| `SchemeServe.QuoteApi/Startup.cs:28` | `services.AddSingleton<CaseRecordCreationService>()`. Lines 30 and 31 register `ValidationService` and `RuleEvaluationService` as scoped. |
| `SchemeServe.QuoteApi/BLL/CaseRecordCreationService.cs:33`, `:40` | The singleton takes `ValidationService` in its constructor. |
| `SchemeServe.QuoteApi/BLL/ValidationService.cs:24` | `ValidationService` takes `RuleEvaluationService`. |
| `SchemeServe.QuoteApi/BLL/RuleEvaluationService.cs:22-25` | `RuleEvaluationService` takes `ILoggedInUserService`. |
| `SchemeServe.BaseApi/Startup.cs:234` | `ILoggedInUserService` is scoped. |
| `SchemeServe.BaseApi/Services/LoggedInUserService.cs:38-48` | `GetCallingUser()` makes `_user` once, from the current `HttpContext`, and returns the same object after that. |
| `SchemeServe.BaseApi/Models/LoggedInUser.cs:118-119` | The user takes the `Authorization` header and the correlation ID from that first request. |
| `SchemeServe.QuoteApi/BLL/RuleEvaluationService.cs:253-306` | `IsLookupMatch` calls `GetCallingUser()`, then `AsSystemAccessGroupMasterUser().DataLookupsApi.DataLookupPositionContains(...)`. It catches an `ApiException` with status 404 only. |
| `SchemeServe.Libs/SchemeServe.Core.Router/SchemeServeApi.cs:264-283` | `AsSystemAccessGroupMasterUser()` makes its token from the kept user's token, and `Create` reuses the kept correlation ID. |
| `SchemeServe.Libs/SchemeServe.Core.Auth/Authentication/Jwt/JwtToken.cs:201-211` | The system master token keeps the expiry of the source token and sets the AccountId to the source MasterAccountId. |
| `SchemeServe.DataLookupsApi/Controllers/DataLookupsController.cs:259-271` | The contains route returns 403 when the access check fails. |
| `SchemeServe.Libs/SchemeServe.Core.Auth/Authorisation/CrudOperationAuthHandler.cs:27-55` | The access check passes a system caller only when its MasterAccountId is the lookup's MasterAccountId or SharedToMasterAccountId. |
| `SchemeServe.QuoteApi/BLL/CaseRecordCreationService.cs:2684` | The quote routes run validation, and so the rules, through the singleton. |
| `SchemeServe.BaseApi/Program.cs:55-58` | The service provider sets `ValidateOnBuild` only. `ValidateScopes` is not set, so the container does not refuse a scoped service inside a singleton. |

### Production logs (Arden, live)

| Time (local) | Request | DataLookups call |
|---|---|---|
| 28/10/2026 15:08:58 | An API customer's `POST /quote` on scheme 4577, site 6805, succeeds. | Lookup 4640 runs as site 6805 and the customer's API-key user. This is correct. |
| 24/11/2026 12:10 and 14:28 | Requests with site 6805 answer values. | Lookup 4640 runs as site 51433 (QuotesApi, our test site), user 3855889, and gets 401 in 1 to 2 ms. |
| 24/11/2026 15:16 | User 3855889 on site 51433 runs its own `POST /quote` on scheme 11041, then `POST /cases` and `/quote/adjustment`. | - |
| 25/11/2026 10:43:03 | The customer's `POST /quote` on scheme 4577, site 6805. It gives a 500 after 9.07 s. Correlation `71267367-31f7-4f40-8176-b7f4b8fe3d8a`. | At 10:43:12, lookup 4640 runs as site 51433, user 3855889, with correlation `c38b35d2-76a5-4b6b-91e7-7cead5777480`, and gets 403. The 500 body has "Forbidden Status: 403" from `DataLookups_PositionLookupContainsAsync`. |

The customer's own error list, from 26/10 to 02/11/2026, holds 2 "lookup 403", 14 "lookup 401" (all 14 in a row, over four days), and 2 "500 null master token" on schemes 4577 and 14867. The correlation IDs are in that list, which Nic holds.

The lookup value in the failed call was a valid occupation. With the correct identity, the call gives 404 ("not in the lookup"), and the rule is false. The request body is not the cause.

### "500 null master token"

This is an inference. The exact text is not in Core. Two paths can give it on the same chain:

- The kept user has no MasterAccountId claim, for example when the first request on the pod used machine-key authentication. `GetSystemMasterUserToken` then makes a claim with a null value, which throws (`JwtToken.cs:208`).
- The kept token could not be decoded, so its `Value` is null, and `new JwtToken(null)` throws (`JwtToken.cs:42`, `:203`).

Neither exception is an `ApiException`, so the client gets a 500.

## Effect

- POST /quote, and the other quote routes that go through `CaseRecordCreationService`, fail with a 500 on some pods for any scheme with a lookup rule. Which pods fail depends on the first caller after each pod starts.
- One tenant's answer values go to DataLookups under the identity of another tenant, and the logs record them under that tenant.
- When the kept tenant owns the lookup that a rule names, the read succeeds with another tenant's credentials, and the rule result depends on that tenant's data.
- The kept path sends GET requests only. The trace found no write on this path.
- The trace found no other singleton that takes `ILoggedInUserService`. It did not fully rule out a chain of the same kind in other APIs.

## Proposed change

1. Register `CaseRecordCreationService` as scoped (`SchemeServe.QuoteApi/Startup.cs:28`). It has no state of its own. This is the smallest correct fix.
2. Pass the per-request `ILoggedInUser` into `IsMatch` and `IsLookupMatch`. `SaveAndValidate` already gets it. Then remove `ILoggedInUserService` from `RuleEvaluationService`.
3. Set `options.ValidateScopes = true` in `SchemeServe.BaseApi/Program.cs`, so that each API refuses a scoped service inside a singleton when it starts. This finds any other chain of the same kind.
4. In `IsLookupMatch`, handle a 401 or a 403 from DataLookups. Log the caller and the lookup id, and give a clear error, not a 500. Ship this only with change 1 or 2, because alone it hides the defect.

## Related defects found on the same trace

- `SchemeServeApi.internalRouterConfig` is static (`SchemeServeApi.cs:70`), and each new router overwrites it. `Create` therefore uses the routes of the last router that the process made. A routes override from one user can apply to the sub-calls of another user. Make it a field of the instance.
- The `CacheService` singleton keeps the question set validation data with the question set id as the only key. It checks access only when the data is not in the cache.

## How this was found

An API customer reported 500 errors on `POST /quote` to Nic on 2026-12-02. Nic gave Assist one failed body, the customer's error list, and Arden screens. The body read cleanly in the Assist quote request input. Arden showed that the failed DataLookups call ran as another site. A read-only trace of Core then found the singleton chain.

## Effect on Assist

- None on Assist's own calls. The Assist check uses the validation route, which gets a scoped `ValidationService` and does not run this path.
- A Confirm of a new business quote from Assist goes through `POST /quote` and can get this 500 on an affected pod.

## Related

- [Core requests](/docs/core-issues/README.md).
- [R17](/docs/core-issues/r17-data-lookup-contains-sql-text.md), a separate defect in the same DataLookups contains route.
