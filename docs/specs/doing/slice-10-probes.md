---
type: Guide
title: "Slice 10: dev probes of the three new write routes"
description: Four requests that Nic sends on dev in Postman. Tasks 8, 9, and 10 build on the routes. Each probe gives the request, the check read, the meaning of each result, and a blank for the result.
tags: [plan, slice-10, probes, rules, endorsements, lookups, write]
timestamp: 2026-12-04T00:00:00Z
---

# Slice 10: dev probes of the three new write routes

Plan: [Task 1](slice-10-copy-gaps-plan.md#task-1-dev-probes-of-the-three-new-write-routes).
Nic sends every request. Use Postman, because request 3a needs a binary body. An agent wrote this sheet and sent no call.
Record each result in the plan, under "Found in the probes".

Core source: `../SchemeServe.Core` at `96789ef9a` (2026-11-30). In the citations, `RA` is `SchemeServe.RulesApi`, `EA` is `SchemeServe.EndorsementsApi`, `DLA` is `SchemeServe.DataLookupsApi`, `FUA` is `SchemeServe.FileUploadsApi`, and `BA` is `SchemeServe.BaseApi`.

## Rules for every probe

- Use dev only: `https://api.dev.schemeserve.com` (`ss-assist-app/src/domain/environments.ts:7`). Never use live.
- Use a test scheme on dev. Use no real case and no real client. No probe reads or writes a case.
- Send your own token: `Authorization: Bearer <your dev token>`. Do not paste a token into this file.
- To get a dev token, send `POST https://api.dev.schemeserve.com/auth/token` with your dev credentials, as Assist does (`ss-assist-app/src/client/auth.ts:102`). Or copy the `Authorization` header from a dev SchemeServe request in DevTools.
- The route prefixes are the prefixes that the Assist client uses: `/rules`, `/endorsements`, `/fileuploads`, `/datalookups` (`SchemeServe.Libs/SchemeServe.Core.Common/RoutePrefixes.cs:36`, `:41`, `:44`, `:67`). The PATCH routes and `POST /datalookups/fromfile` are not in the write allow list yet (`ss-assist-app/src/client/allowlist.ts:41`, `:47-65`). Tasks 8 to 10 add them.
- For a PATCH, send `Content-Type: application/json`. Assist sends that type (`ss-assist-app/src/client/api.ts:213-223`). Core also has a formatter for `application/json-patch+json` (`BA/Startup.cs:116`, `:497-511`). No dev call proves `application/json` on a PATCH yet. If Core refuses it, send the request again with `application/json-patch+json`.
- The PATCH body is a JSON Patch list. Core accepts `add`, `remove`, `replace`, and `test` only (`BA/Extensions/JsonPatchDocumentExtension.cs:75-86`). A bad path gives 400, because Core maps `JsonPatchException` to 400 (`BA/Middleware/ExceptionWriter.cs:141-144`).
- Before each write, read the record and write down the old value. After the probe, put the old value back if the write changed it.

## Probe 1: replace a condition parameter value on a rule

**Purpose.** Proves the path form `/conditions/{i}/parameters/{j}/value` for Task 8 (replace a paired rule).

**Preconditions.**

1. Nic names a test rule on the dev test scheme. The rule has at least one condition with at least one parameter, and at least one action. A rule with no action or no condition can give 500 (see Probe 2).
2. Read the rule: `GET /rules/{id}`. Write down `conditions[0].parameters[0].name` and `.value`.
3. Choose a new value that is valid for that parameter. For a `QuestionName` parameter, use the name of another question of the test scheme.

**Request.**

```http
PATCH https://api.dev.schemeserve.com/rules/{id}
Authorization: Bearer <your dev token>
Content-Type: application/json

[{ "op": "replace", "path": "/conditions/0/parameters/0/value", "value": "<new value>" }]
```

Core: `BA/Controllers/CrudController.cs:188-212` calls `RA/BLL/RulesService.cs:71-77`. The service checks the paths against `RuleInput` (`RA/Models/Rule.cs:29-42`, `RA/Models/RuleCondition.cs:32-43`), then applies them to the `Rule` that it read (`JsonPatchDocumentExtension.cs:29-36`, `:88-95`).

**Side effect.** `RulesData.Update` writes each condition, action, and parameter of the rule again (`RA/DAL/RulesData.cs:74-75`, `:179-215`). So `modifiedLastDate` of these rows can change when no value changes.

**Follow-up read.** `GET https://api.dev.schemeserve.com/rules/{id}`. Compare `conditions[0].parameters[0].value` with the new value. Also check that the other parameters and the conditions did not change.

**Results.**

| Result | Meaning |
|---|---|
| 200, and the read shows the new value | The path form works. Task 8 can write parameter values with it. Put the old value back with the same request. |
| 400 with "The target location specified by path segment '0' was not found" | Core cannot step into `parameters`. Task 8 cannot use this path. See the note below. |
| 400 with another message | Record the message. The path or the value is not accepted. |
| 200, and the read shows the old value | Core accepted the patch and did not save it. Task 8 cannot use this path. |
| 400 or 415 that names the body or the media type | Send the request again with `Content-Type: application/json-patch+json`. If that works, Tasks 8 and 9 must send that type (`ss-assist-app/src/client/api.ts:213-223`). |
| 403 | Your user has no update access to Rules (`UpdateAuthorise` on `BA/Controllers/CrudController.cs:188`). |
| 404 | The id is not a rule of your account (`BA/Controllers/CrudController.cs:196-206`). |
| 500 | Record the message and the correlation id. Check that the rule has a condition and an action. |

**Note from the Core source.** The likely result is a 400, or a 200 with no change. On the read, `Parameters` of each condition is a lazy LINQ query, not a list (`RA/DAL/RulesData.cs:257-259`, `:264-265`, `RA/Models/RuleCondition.cs:78`). The JSON Patch library can step into a list only. If the step works, the save enumerates the query again and gets new objects with the old values (`RulesData.cs:67-78`, `:179-215`). This probe gives the answer. The note is not proof.

Result:

## Probe 2: replace `enabled` on a rule

**Purpose.** Confirms R2 on dev: `PATCH /rules/{id}` does not write the rule row ([R2](../../core-issues/r2-rule-patch-skips-row.md)).

**Preconditions.**

1. Use the test rule of Probe 1, or another test rule on the dev test scheme. The rule has at least one condition and at least one action. `Rule.Conditions` and `Rule.Actions` stay null when the rule has none (`RA/Models/Rule.cs:71-72`, `RA/DAL/RulesData.cs:231-246`). The save then reads them and can fail with 500 (`RulesData.cs:74-75`).
2. Read the rule. Write down `enabled`.

**Request.** Set the opposite of the current value. The body below is for a rule with `enabled: true`. For a rule with `enabled: false`, send `true`.

```http
PATCH https://api.dev.schemeserve.com/rules/{id}
Authorization: Bearer <your dev token>
Content-Type: application/json

[{ "op": "replace", "path": "/enabled", "value": false }]
```

**Side effect.** `RulesData.Update` writes each condition, action, and parameter of the rule again (`RA/DAL/RulesData.cs:74-75`, `:179-215`). So `modifiedLastDate` of these rows can change when no value changes.

**Follow-up read.** `GET https://api.dev.schemeserve.com/rules/{id}`. Compare `enabled`. The 200 body of the PATCH is also a new read of the rule (`RA/BLL/RulesService.cs:76`).

**Results.**

| Result | Meaning |
|---|---|
| 200, and `enabled` did not change | R2 is confirmed on dev. `RulesData.Update` never writes the rule row (`RA/DAL/RulesData.cs:67-78`). This is the expected result while R2 is open. |
| 200, and `enabled` changed | The R2 fix is on dev. Put the old value back. Tell the Core team and update R2. |
| 400 | Record the message. The path is refused. |
| 400 or 415 that names the body or the media type | Send the request again with `Content-Type: application/json-patch+json`. If that works, Tasks 8 and 9 must send that type (`ss-assist-app/src/client/api.ts:213-223`). |
| 403 | Your user has no update access to Rules (`UpdateAuthorise` on `BA/Controllers/CrudController.cs:188`). |
| 404 | The id is not a rule of your account (`BA/Controllers/CrudController.cs:196-206`). |
| 500 | Record the message and the correlation id. Check that the rule has a condition and an action. |

Result:

## Probe 3: create a lookup from an uploaded `.json` file

**Purpose.** Proves Task 10: FileUploadsApi accepts a `.json` file, and `POST /datalookups/fromfile` makes a lookup from it within Core's 10 status checks.

**Preconditions.**

1. Save the synthetic file below as `assist-probe-lookup.json`. It holds no real data.
2. Your dev user has access to FileUploads and DataLookups (`FUA/Controllers/FileUploadsController.cs:41`, `DLA/Controllers/DataLookupsController.cs:22`).

**The file.** Core reads the file as `DataLookupInput` with System.Text.Json, case-insensitive names, and enums as strings (`DLA/BLL/DataLookupService.cs:84-92`). The shape is `DataLookupInput` (`DLA/Models/DataLookup.cs:16-34`). A column is `DbColumnData`: `position`, `name`, `dataType` (`SchemeServe.Libs/SchemeServe.Core.Data/DataStructures/DbColumnData.cs:7-13`). `dataType` is a `SqlDbType` name. A row is `Row`: `rowNumber`, `items` (`DLA/Models/Row.cs:5-14`).

```json
{
  "displayName": "Assist probe lookup 2026-12-04",
  "organiseDirectory": null,
  "columns": [
    { "position": 0, "name": "Code", "dataType": "NVarChar" },
    { "position": 1, "name": "Label", "dataType": "NVarChar" }
  ],
  "rows": [
    { "rowNumber": 1, "items": ["A1", "Alpha"] },
    { "rowNumber": 2, "items": ["B2", "Beta"] }
  ]
}
```

Each row must have one item for each column. Core drops a row with fewer items and gives no error (`DLA/DAL/DataLookupDb.cs:352-361`).

**Request 3a: upload the file.** Core reads the raw request body as the file and takes the name from the `file-name` header. It does not read a multipart form (`FUA/Controllers/FileUploadsController.cs:37-64`). In Postman, set Body to "binary" and choose the file.

```http
POST https://api.dev.schemeserve.com/fileuploads/upload
Authorization: Bearer <your dev token>
Content-Type: application/octet-stream
file-name: assist-probe-lookup.json

<the bytes of assist-probe-lookup.json>
```

The answer is 202 with a `TraceIdentifier` body: `correlationId`, `correlationUri`, `messageId`, `messageUri` (`FUA/Controllers/FileUploadsController.cs:62-64`, `BA/Models/TraceIdentifier.cs:6-24`). Copy `correlationId` and `messageId`.

**Request 3b: make the lookup from the file.** The body is `DataLookupUploadFile` (`DLA/Models/DataLookup.cs:106-112`, `DLA/Controllers/DataLookupsController.cs:34-38`).

```http
POST https://api.dev.schemeserve.com/datalookups/fromfile
Authorization: Bearer <your dev token>
Content-Type: application/json

{ "fileUploadCorrelationId": "<correlationId from 3a>", "fileUploadMessageId": "<messageId from 3a>" }
```

Core checks the upload status up to 10 times, with no wait between the checks (`DLA/BLL/DataLookupService.cs:30`, `:49-73`).

**Follow-up read.** Take `dataLookupId` from the 200 body. Then send `GET https://api.dev.schemeserve.com/datalookups/{dataLookupId}?Skip=0&Size=10&SortDirection=ASC` (the read form of `ss-assist-app/src/client/data-lookups.ts:170`). Check the name, the two columns, and the two rows with their values.

**Results.**

| Result | Meaning |
|---|---|
| 3a 202, 3b 200, and the read shows 2 columns and 2 rows | The route works for a `.json` file. Task 10 can use it. |
| 3a is not 202 | Record the status and the message. The upload failed. Do not send 3b. |
| 3b 400 "File hasn't finished uploading yet. Try again shortly" | This is unlikely. The upload sets the status to Complete before it answers 202 (`FUA/BLL/FileUploadsService.cs:88-91`). The status was not Complete after 10 checks (`DataLookupService.cs:72`). Core made no lookup before this check. Wait a few seconds and send 3b again. Record how many sends it took. If it happens often, Task 10 needs a retry. |
| 3b 404 "No file upload found with corresponding CorrelationId/MessageId" | The ids are wrong, or Core did not find the status row (`DataLookupService.cs:57-64`). Check the copy of the ids. |
| 3b 400 validation error that names `FileUploadCorrelationId` or `FileUploadMessageId` | An id is empty or missing. Both fields are `[Required]` (`DLA/Models/DataLookup.cs:108-111`), and `[ApiController]` refuses the body before the service runs. |
| 3b 400 "DisplayName cannot be null." or "Column names cannot contain the ']' character." | Core read the file, and the body failed a check (`DataLookupService.cs:97-107`). Check the file. |
| 3b 500 with a JSON error | Core could not read the file as `DataLookupInput`. Record the message. Task 10 must change the file shape. |
| 3b 200, and the read shows fewer rows or wrong values | Record what changed. Task 10 must check the read-back of each row. |

The probe lookup stays on dev. Its name starts with "Assist probe". When the probe is done, delete it in the SchemeServe UI, or send `DELETE https://api.dev.schemeserve.com/datalookups/{dataLookupId}` (`BA/Controllers/CrudController.cs:218-219`).

Result:

## Probe 4: replace the title of an endorsement

**Purpose.** Proves Task 9 (update a matched endorsement).

**Preconditions.**

1. Nic creates or names a test endorsement on the dev test scheme.
2. Read it: `GET /endorsements/{id}`. Write down `title`.

**Request.**

```http
PATCH https://api.dev.schemeserve.com/endorsements/{id}
Authorization: Bearer <your dev token>
Content-Type: application/json

[{ "op": "replace", "path": "/title", "value": "<old title> (probe)" }]
```

Core: the base `CrudController.Patch` runs (`EA/Controllers/EndorsementsController.cs:15`, `BA/Controllers/CrudController.cs:188-212`). The service applies the patch to the endorsement it read and saves the row (`EA/BLL/EndorsementLibsService.cs:62-68`, `EA/DAL/EndorsementLibsData.cs:67-71`). `title` is a field of `EndorsementLibsInput` (`EA/Models/EndorsementLibs.cs:39-58`). Core does not check `MaxLength(4000)` on a patch, so keep the title short.

**Follow-up read.** `GET https://api.dev.schemeserve.com/endorsements/{id}`. Compare `title`. Check that `body`, `identifier`, and `type` did not change. Then put the old title back with the same request.

**Results.**

| Result | Meaning |
|---|---|
| 200, and the read shows the new title | The route works. Task 9 can use it. |
| 200, and the read shows the old title | Core did not save the patch. Task 9 cannot use this route. Record it. |
| 400 or 415 that names the body or the media type | Send the request again with `Content-Type: application/json-patch+json`. If that works, Tasks 8 and 9 must send that type (`ss-assist-app/src/client/api.ts:213-223`). |
| 400 | Record the message. The path or the value is refused. |
| 403 | Your user has no update access to Endorsements: `AdministratorAccess("Endorsements")` (`EA/Controllers/EndorsementsController.cs:14`) and `UpdateAuthorise` (`BA/Controllers/CrudController.cs:188`). |
| 404 | The id is not an endorsement of your account (`CrudController.cs:196-206`). |

Result:
