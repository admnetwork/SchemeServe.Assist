---
type: Reference
title: Core Contract Questions
description: SchemeServe API contract questions that the experiment could only probe or guess. The SchemeServe.Core source now answers them. The page groups them by the slice that needs them.
tags: [api, reference]
timestamp: 2026-12-02T00:00:00Z
---

# Core Contract Questions

- [How to use this page](#how-to-use-this-page)
- [Session and access](#session-and-access)
- [Question sets and risk groups](#question-sets-and-risk-groups)
- [Cases and quotes](#cases-and-quotes)
- [Rules, endorsements, and lookups](#rules-endorsements-and-lookups)
- [Ratings](#ratings)
- [Templates and documents](#templates-and-documents)
- [Schemes and insurers](#schemes-and-insurers)
- [Rule runs and panels](#rule-runs-and-panels)
- [Edit lock](#edit-lock)
- [Queries for Nic to run](#queries-for-nic-to-run)

## How to use this page

The experiment recorded these questions in `../ss-intent-assistant/docs/open-checks.md` and `docs/api-shape.md`.
It could not read the API source, so it probed the API or guessed.
An agent session can now read `../SchemeServe.Core`.

Answer a question before the slice that depends on it. Write the answer under the question.
Cite the file and line. Say whether the behaviour is documented, implemented, or still unknown.
Remove nothing: an answered question stays here as the contract note.

Questions 1, 3, 6, 7, 8, 9, 20, 21, and 22 have answers from 2026-11-25. Questions 2 and 33 have partial answers from 2026-11-25. Questions 45, 46, and 47 have answers from 2026-11-26. Slice 2 added the save half of questions 6 and 7, and the read half of question 6, on 2026-11-26. Slice 3 added partial answers to questions 4, 40, 41, 43, and 44 on 2026-11-26. Query D1 and the saved rules list of scheme 71616 give a partial answer to question 42. Slice 3 also added a note to question 47 in [Rule runs and panels](#rule-runs-and-panels), the case record question, not the edit lock question. It also added the saved rules lists to the result of query D2. All answers cite Core at commit `247c7db`. Slice 4 added notes to questions 10 and 21, an answer to question 16, and questions 48 to 52 on 2026-11-27. The slice 4 answers cite Core at commit `e4dafc793`. Each file that they cite is the same at `247c7db`, except `SchemeServe.RulesApi/Models/Rule.cs` (question 21). Slice 5 added notes to questions 15, 26, and 30, a note under [Ratings](#ratings), and questions 53 to 58, on 2026-12-02. The other questions have no answer yet.

## Session and access

Needed by slice 0.

1. Which CORS methods, headers, and exposed headers does each environment allow?
    - **Answer: any origin, any method, and any header. Implemented.** Each API service has one default CORS policy: `AllowAnyMethod().AllowAnyOrigin().AllowAnyHeader()` (`SchemeServe.BaseApi/Startup.cs:295-301`). The policy is in the shared base, so it does not change by environment in the source.
    - No exposed headers. A search of Core found no `WithExposedHeaders`. So the browser can read only the CORS-safelisted response headers.
    - Still unknown: whether a gateway in front of an environment adds or changes CORS headers.
2. Do labs and beta need a PIN or another step at sign-in? How does token refresh work there?
    - **Partial answer from slice 0. Implemented.** `POST /auth/token` skips 2FA, the PIN, and the password change step. It calls `GetToken` with `old` set to `true` (`SchemeServe.AuthApi/Controllers/AuthorisationController.cs:64`, `:83`). The `old` branch returns the full token (`SchemeServe.AuthApi/Services/JwtTokenServiceWithSitesApiAccess.cs:95-104`) before the password check (`:106`), the 2FA check (`:111-118`), and the PIN token (`:128`).
    - The login query joins the account that the user typed for an `AdmSuperUsers` user, and the user's own account for other users (`SchemeServe.BaseApi/Auth/DAL/UserData.cs:66-76`).
    - Assist uses own login with `/auth/token` on local dev only. The spec blocks other use before the change to `/auth/login`.
    - Still unknown: the `/auth/login` steps on labs and beta, and how token refresh works there.
3. Why does a collection route answer 307 without a trailing slash?
    - **Answer: a courtesy redirect at the root of each service. Implemented.** The middleware checks whether the request path equals `/` and the service's route prefix. If it does, the middleware answers 307 with `Location` set to the path, a `/`, and the query string (`SchemeServe.BaseApi/Middleware/CourtesyRedirect.cs:29-32`). It does not call the next handler.
    - Each service passes its prefix to the base `Startup` (`SchemeServe.BaseApi/Startup.cs:74-80`). The prefixes are constants in `SchemeServe.Libs/SchemeServe.Core.Common/RoutePrefixes.cs`, for example `SchemesApi = "schemes"` at line 69.
    - So only the root of each service redirects, such as `/schemes` to `/schemes/`. A deeper path without a trailing slash does not get this redirect.
4. Which roles can read the insurer, lookup, and template lists?
    - **Partial answer from slice 3, the insurer read. Implemented.** `GET /insurers/{id}` returns one insurer, with its name in `name` (`SchemeServe.InsurersApi/Controllers/InsurersController.cs:61-65`, `SchemeServe.InsurersApi/Models/Insurer.cs:39`). The route has `ReadAuthorise` and `UserAccess("Insurers")` (`InsurersController.cs:61`).
    - `Administrators` has `R` on `/insurers/{id}`, as part of `RUD`, and `CR` on `/insurers` (`SchemeServe.BaseApi/PermissionsJson/Administrators.json:888-893`).
    - Assist reads the name of each insurer of the scheme with this route, for the rules view and for `[RiskGroup_N.Insurer.Name]` in the rule test. See `getInsurer` in `ss-assist-app/src/client/rules.ts`.
    - Still unknown: the lookup and template lists, and the access of `AdmSuperUsers`. `AdmSuperUsers.json` has no insurer route.
5. How is a tenant Admin hostname built?

Note from slice 0: Core gives a guest token from the `Origin` header. Implemented.

- The guest step runs only when a request has no token, no machine key, and no integer site id, and the path is not `/auth/refresh`.
- If the `Origin` or the `Host` contains `localhost`, Core uses `acme.dev.schemeserve.com` as the origin (`SchemeServe.BaseApi/Middleware/OriginHeaderAuthentication.cs:67-74`).
- If Core finds no token for the origin, it answers 404 "site-id or origin not found" (`:105-109`).
- So a sign-in from `http://127.0.0.1` gets 404. Local dev serves the page on `localhost` for this reason.

## Question sets and risk groups

Needed by slices 1, 2, and 7.

Answers cite Core at `247c7db46`. `QSA` is `SchemeServe.QuestionSetsApi`. `SER` is `QSA/BLL/QuestionSetSerializerService.cs`. `QSD` is `QSA/DAL/QuestionSetsData.cs`. `QCT` is `QSA/Models/SchemeServeObjects/QuestionControlTypes.cs`.

6. Does the set save keep question ids, column ids, unknown fields, and order? Is there a concurrency token?
    - **Answer: no ids, no unknown fields, order kept, no token. Implemented.**
    - Question ids: the read does not set `QuestionId` (`SER:622-674`), and the save does not write it, because `QuestionFromXml` has no `QuestionId` property (`QSA/Models/SchemeServeObjects/QuestionFromXml.cs:21-111`). `formName` is the key. A column has no id. Its reference name is `<question>_<column>` (`SER:298-300`). A column with no form name gets a generated `TEMPID` name on read (`SER:829-833`).
    - Unknown fields: the body uses the default Newtonsoft settings, which ignore an unknown member (`SchemeServe.BaseApi/Startup.cs:324-327`). The save writes only mapped properties (`SER:966-1003`). So Core drops an unknown field without an error.
    - Order: the save keeps the list order (`SER:941`, `:952`, `:1097`). Exceptions: Core appends the calculation page if it is missing (`SER:933-936`). The read turns `YesNo` and `YesNoDropDown` into `Radio` and `DropDown` (`SER:589-603`, `:744-758`), and an unknown control type into `Text` (`SER:581-587`).
    - Concurrency: none. The save copies the current blob to a timestamped backup, then overwrites it (`QSD:386-404`). The last save wins.
    - The read also changes the set: it removes a trigger or a validator whose target is missing (`SER:139`, `:289-368`). So a set read and saved again loses those items without an error.
    - Save half, from slice 2 (plan Task 1), 2026-11-26. This replaces an earlier line that said both defects below give 500 after the write. That line was wrong for the modifier defect.
    - The save path is `CreateQuestionSet` (`QSD:123-131`). In order:
      1. `QuestionSetsService` validates the input first. A failure gives 400 with a JSON object of form name to a list of errors (`QSA/BLL/QuestionSetsService.cs:341-472`, the throw at `:470`). The validation also gives the text `" "` to a question that is not a `Spacer` and has empty text (`:459-463`).
      2. Core converts the set to XML and parses the XML into a `TemplateParser` (`QSD:125-126`, `SER:903-910`).
      3. Core writes the file `qbuilding.xml`, after a copy of the old file to a backup (`QSD:128`, `:386-404`).
      4. Core reads the saved set again and returns it (`QSD:130`). So the response shows each change that the save and the read make.
    - Modifier insurer values fail at save, before the write. The save writes `InsurerId` and `Value` as attributes of the modifier element, not of each `InsurerValue` element (`SER:1379-1389`). The parse of step 2 maps each attribute of that element to a property of `QuestionFromXml`. `QuestionFromXml` has no `InsurerId` property, so the parser throws an `ArgumentException` (`QSA/Models/SchemeServeObjects/TemplateParser.cs:280-284`). The exception writer gives 500 for it (`SchemeServe.BaseApi/Middleware/ExceptionWriter.cs:145-149`). Core does not write the file.
    - A rule with the test type `NotContains`, `Email`, or `DataType` fails after the write. The save writes the test type as its display name: `NOT_CONTAINS`, `EMAIL`, or `DATATYPE` (`SER:1285`, `:1307`, `:1432`). The read of step 4 has no case for these names and throws "Unhandled Test Type" (`SER:455-536`, the throw at `:536`). So Core writes the file, then answers 500. Each later read of the saved set fails until someone repairs the file.
    - Read half, from slice 2 (plan Task 20), 2026-11-26. Core cannot read a set whose modifiers hold insurer values. For an `InsurerValues` element with a child, the parser calls `Add` on the `InsurerValues` dictionary (`TemplateParser.cs:359-368`). The constructor of `QuestionFromXml` does not create that dictionary (`QSA/Models/SchemeServeObjects/QuestionFromXml.cs:9-19`, `:61`), so the call throws. Every read of a set goes through this parser (`QSD:107`, `:215`, `:221`, `:361`, `:374`). So a set that Assist loads never holds insurer values, and a scheme whose file holds them fails at open with Core's error.
    - Assist guards both save defects with the fail checks `rule-test-type` and `modifier-insurer-values`. See [Slice 2, the new checks](specs/done/slice-2-scheme-edit.md#the-new-checks).
7. `POST /riskgroups` and `riskGroups[]` in the set save: which one does publish write? Are existing ids kept? Does a rename keep the id? Does the save apply `defaultInsurer` on an existing group?
    - **Answer: publish writes the groups, matched by name. Implemented.**
    - The save writes only the template XML. Publish writes the risk groups through the RiskGroupsApi POST, PATCH, and DELETE calls (`QSD:467-531`). Those three routes are service-only (`SchemeServe.RiskGroupsApi/Controllers/RiskGroupsController.cs:157-173`), so Assist cannot call them.
    - Publish matches a group by `Name` (`QSD:478`). The save writes `Id` as `RISKGROUP_ID_n` (`SER:1331-1334`), but the parser does not read it (`QSA/Models/SchemeServeObjects/TemplateParser.cs:143-154`).
    - A rename posts a new group and deletes the old one, unless the old one is `Main` (`QSD:525-531`). So a rename does not keep the id.
    - `defaultInsurer`: the save writes it (`SER:1330`), the parser reads it (`QSA/Models/SchemeServeObjects/TemplateParser.cs:153`), and publish sends a PATCH when it differs (`QSD:906-909`). So yes, on publish.
    - Publish builds commission rates for a new group but never posts them (`QSD:503-518`).
    - The read returns risk groups only to a master user of the owning account (`SER:144-153`). `IsMasterUser` is false for a sub-account user (`SchemeServe.BaseApi/Models/LoggedInUser.cs:322`). Every other user gets an empty list.
    - Save half, from slice 2, 2026-11-26. The save changes no risk group record. It writes each risk group, with its `defaultInsurer` and its report name, into the XML only (`SER:1330-1337`), and the save path calls no risk group route (`QSD:123-131`). A null report name is written as the name (`SER:1337`). The body needs at least one risk group (`QSA/Models/QuestionSets/QuestionSetInput.cs:21-22`).
    - So a change to `defaultInsurer` reaches the risk group record only at Publish. Publish takes the first record with the same name, with an exact match (`QSD:478`), and patches it (`QSD:484-485`, `:906-909`). Publish also deletes each record, except `Main`, that no risk group of the set matched by name (`QSD:523-532`). So a save with an empty or partial list, followed by a Publish, deletes risk groups.
    - Assist uses this for `risk-group.set-insurer`: Publish is required for that change, and after Publish Assist reads `GET /riskgroups/scheme/{id}` and compares the first record with the name. See [Slice 2, additions from the Mono editor review](specs/done/slice-2-scheme-edit.md#additions-from-the-mono-editor-review).
8. Does the save read a modifier's target from `formName` or from `questionName`?
    - **Answer: from `formName`. Implemented.** `RiskGroupModifier` has no `questionName` property (`QSA/Models/QuestionSets/RiskGroupModifier.cs:31-40`). The save writes `Name={formName}_{riskGroup}` and `QuestionName={formName}` (`SER:1351-1360`). The parser copies `QuestionName` into `FormName` (`QSA/Models/SchemeServeObjects/TemplateParser.cs:240-242`). Publish builds the target as `{formName}_{riskGroup}` (`QSD:682-686`).
9. What is the full `QuestionControlType` enum? What is the `Field` data type?
    - **Answer. Implemented.** The save accepts the values in `QuestionControlType.All` (`QCT:519-590`), matched without regard to case (`QCT:628-637`). An unknown value gives 400, "Cannot identify X as a QuestionControlType" (`QCT:685-699`). `Label`, `TableLoad`, and `TableDiscount` exist but are not in `All` (`QCT:304`, `:339-340`). Publish refuses `TotalLoad`, `TotalDiscount`, `TableLoad`, and `TableDiscount` on a page with 500 (`QSD:641-644`, `QCT:150-156`). Slice 1 Task 6 copies the list into `ss-assist-app/src/domain/question-set/control-types.ts`.
    - `Field` is a value of `Rule.DataTypes`: String, Decimal, Boolean, Date, Field, Lookup (`QSA/Models/QuestionSets/Rule.cs:60-68`). The question-set read never sets `Field` (`SER:448`, `:524`, `:531`, `:881-899`). In QuoteApi, `Field` compares an answer with the answer that `TestField` names (`SchemeServe.QuoteApi/BLL/RuleEvaluationService.cs:172-179`).

## Cases and quotes

Needed by slices 4, 5, and 6.

10. Does `:setstatus` use `sendAllEmailsTo`, `action`, and `reRunRating`? The dev code appeared to ignore them.
    - **Answer: no.** The service reads only `status` and `autoRenew` (`SchemeServe.QuoteApi/BLL/CaseRecordCreationService.cs:2449-2496`). It always calls the legacy status change, which runs the rules and sends documents and emails unless the record is referred or declined (`:2481-2485`). See [R11](/docs/core-issues/r11-setstatus-ignores-email-redirect.md).
    - Correction from slice 4, 2026-11-27. Core shows only the name of the call, `SetStatusNoDocumentsIfReferredOrDeclined` (`CaseRecordCreationService.cs:2481`). The call is in the package `admSchemeServeDBLib` (`SchemeServe.QuoteApi/SchemeServe.QuoteApi.csproj:26`, `using Monolith = Adm.DB.Objects` at `CaseRecordCreationService.cs:25`). Core has no source for it, and no source for the rule run. So "runs the rules" and "unless the record is referred or declined" come from the name, not from code. Assist says that documents and emails may not go out while the record is referred or declined, except emails marked "(Even if Referred)".
    - Nic's statements of 2026-11-27. These are not Core facts, because the code is not in Core:
      - The platform runs the rule set when it writes a status change, for example a change to User Saved.
      - Referred is a status that rules apply. So a change to it does not run the rules.
      - The rules filed under On Save Questions run when a status change is written.
      - On a referred case, an email action marked "(Even if Referred)" still sends.
    - The readings `REFERRED_OR_DECLINED_SENDS` and `ON_SAVE_QUESTIONS_ON_STATUS_CHANGE` in `ss-assist-app/src/domain/rules/readings.ts` record how Assist uses these statements. Question 49 has the result of one status change on dev.
11. Does `:validate-all` enforce required questions for each `quoteType`?
    - **Answer: yes. Implemented.** Validators are filtered by `quoteType` and `quoteStage` through page and question flags such as `ShowOnFirstPremiumQuote` and `ShowOnMtaQuote` (`SchemeServe.QuoteApi/DAL/ValidationData.cs:72-96`). A required question gets the rule "This question is required" (`:110-113`). The route writes no case record. It saves the request and the response as blobs (`QuoteApi/BLL/ValidationService.cs:115-138`). See [Slice 5](specs/doing/slice-5-ingestion-and-quotes.md#facts-from-core).
12. Is `RowCount` what makes `POST /quote` keep table rows? What is stored for default row cells that are sent without it?
    - **Answer: no. Implemented.** `POST /quote` needs no `RowCount`. The service counts the rows from the highest `_Row#` index and writes `_RowCount` and `_DeletedRowCount` itself (`QuoteApi/BLL/CaseRecordCreationService.cs:1259-1275`, `:1501-1521`). A table with no `_Row#` names in the request loses its earlier rows (`:1279-1310`). The `:initialise` defaults use `_Row#0` since Core commit `892c59cc9` of 2026-11-30 (`QuoteApi/BLL/ValidationService.cs:81`). An older Core uses `_Row0`, so Assist renames that form before it sends it.
    - The experiment saw the `_Row<n>` form dropped on a dev write on 2026-10-13 (`ss-intent-assistant/docs/api-shape.md:1039-1046`). Core reads only the `_Row#` index, so this agrees. The experiment sent `RowCount` with the `#` form and did not test the `#` form without it. Confirmed on dev on 2026-11-27: two quotes with `_Row#0` cells and no `RowCount` stored `MP_RowCount` 1 and `MP_DeletedRowCount` 0, with every cell as sent.
    - The validation check lists each multi-page cell in both forms, and a `_Row<n>` cell passes the required check with no answer. Only the `#` form gives a true check. Seen on dev, 2026-11-27, before Core commit `892c59cc9`. Question 53 has the form that Core uses now.
13. What is the read shape of an automation: trigger, status, document templates, and email templates?
14. Where can system referral reasons be read when `referred` is true and `/referrals` is empty?
    - **Answer.** `/referrals` returns only the referrals at or below the signed-in user's `ReferralAuthLevel` (`SchemeServe.CasesApi/DAL/CaseRecordsData.cs:150`, `CaseRecordsDb.cs:510-511`). `referred` counts every referral that is not deleted, at any level (`CaseRecordsDb.cs:70`). So an empty list can mean that the user's level is too low. A dev record with `referred` true gave an empty list on 2026-11-26. With a token of a higher referral level, the same record gave one referral at level 9, created by user id 1. So rule referrals are in the same table, and the level filter hid them.
15. Is there a readable `RenewableFromDate`?
    - **Partial answer from slice 5: not in the source.** `RenewableFromDate`, `OkForAdjustment`, and `OkForRenewal` are in the legacy library `admSchemeServeDBLib`, which has no source in Core ([Slice 5, Facts from Core](specs/doing/slice-5-ingestion-and-quotes.md#facts-from-core), row "Not in source"). A refused renewal gives 400 "Case record cannot be renewed until {RenewableFromDate}" (`CRCS:262` at `247c7db`). Question 54 lists when Core refuses a renewal.
16. Which client fields does `GET /clients` search?
    - **Answer from slice 4: `FullTextSearch` and `Name`. Implemented.** With a `search` text, Core adds `C.FullTextSearch LIKE @Search OR C.Name LIKE @Search`, with `@Search` set to `%text%` (`SchemeServe.ClientsApi/DAL/ClientsDb.cs:60-64`). So `%`, `_`, and `[` in the text are `LIKE` wildcards. Assist escapes them before it sends a search.
    - With an empty or missing `search`, the controller calls `GetList`, not `Search` (`SchemeServe.ClientsApi/Controllers/ClientsController.cs:39-46`). So an empty search returns a page of every client that the user can see, not an empty list. The account filter is at `ClientsDb.cs:51-58`.
    - One client: `GET /clients/{id}`. The controller is a `CrudController` with the route prefix `""` and `AgentUserAccess("Clients")` (`ClientsController.cs:16-18`). The base `GetSingle` returns 404 when the client is not found, and checks read access before it reads the client (`SchemeServe.BaseApi/Controllers/CrudController.cs:48-73`). Assist reads the client once when a case opens, to show the name in the summary card. The name stays in React state only.
17. What is the stored form of a CheckBox answer?
    - **Partial answer from dev, 2026-11-27.** An unticked CheckBox is stored as an empty value. The form of a ticked one is still unknown.
    - **From the source, 2026-12-24.** Core sets a ticked default as "checked" (`SchemeServe.QuoteApi/DAL/ValidationData.cs:263` and `:275`). It stores the sent text with no change, and it does not check the text of a CheckBox (`ValidationData.cs:320-359`, `BLL/CaseRecordCreationService.cs:505-516`). So Assist sends "checked" for a ticked box and an empty value for a box that is not ticked. No record from dev has proved the ticked form yet.
    - **Known limit of Core.** A rule with the value type Boolean reads the answer with `bool.TryParse` (`BLL/RuleEvaluationService.cs:315`), so it reads "checked" as false. Such a rule cannot see a tick. The text "Yes" had the same result. A rule on a tick box needs the value type String and the value "checked".
18. Can `GET /emails` filter by case record?
19. Is the email redirect honoured? A status step in the experiment could email the scheme's own recipients.
    - **Answer: no**, for `:setstatus`. See question 10 and [R11](/docs/core-issues/r11-setstatus-ignores-email-redirect.md).

Questions 48 to 51 come from slice 4, 2026-11-27. The dev results come from Nic's saved Postman export of 2026-11-26/27 in `inputs/`, "Assist slice 4 - case reads and one status change". This page copies no value from it.

48. Does `GET /cases/caserecords/` apply the date filter? How do `Statuses` and `Types` bind?
    - **Answer: yes. Implemented, and seen on dev.** Request 3 of the export sent `DateType=CreatedDate&StartDate=2026-11-20&EndDate=2026-11-26` on one scheme. It returned 73 records. Request 1, the same scheme with no filter, returned 139. So Core applies the filter.
    - `StartDate` gives `>=` on the date column (`SchemeServe.CasesApi/DAL/CaseRecordsDb.cs:321-325`). Core sets the time of `EndDate` to 23:59:59 and gives `<=` (`CaseRecordsDb.cs:327-332`). So `EndDate` includes the whole day.
    - The date column comes from `DateType`: `CreatedDate`, `ModifiedLastDate`, `InceptionDate`, or `RenewalDate`, which reads `RenewalDueDate` (`CaseRecordsDb.cs:312-319`). The default is `CreatedDate`, the first value of the enum (`SchemeServe.CasesApi/Models/CasesSearch.cs:11`), because `DateType` has no initial value (`SchemeServe.CasesApi/Models/CaseRecordsSearch.cs:51`). The date filter applies only when a date is sent, because both dates default to the SQL minimum (`CaseRecordsSearch.cs:49-50`).
    - `Statuses` and `Types` are lists (`CaseRecordsSearch.cs:47-48`). The list binder takes repeated keys, and splits each value at commas (`SchemeServe.BaseApi/Middleware/CommaSeparatedListModelBinder.cs:47-68`). For an enum it parses each item with `EnumExtensions.TryParse` (`:84-92`). That parse accepts the member name, the `Display` name, and the `Description`, with an exact match first and then a match that ignores case (`SchemeServe.Libs/SchemeServe.Core.Common/Extensions/Enum.cs:45-93`). So `On Cover` and `OnCover` are the same filter. An unknown item gives a binding error (`CommaSeparatedListModelBinder.cs:70-75`, `:91`). The controller has `[ApiController]` (`SchemeServe.CasesApi/Controllers/CaseRecordsController.cs:15`), so the request probably gets 400.
49. What does `POST /quote/{caseRecordId}:setstatus` return, and does a status change make a new record?
    - **Answer: the same record, with its new status. Seen on dev.** The route returns a `CaseRecordResponse` (`SchemeServe.QuoteApi/Controllers/QuoteController.cs:198-205`, `SchemeServe.QuoteApi/Models/CaseRecordCreation/CaseResponse.cs:17-40`).
    - Folder 2 of the export, one status change on a dev test record: the record was referred, at Quotation, and the target was User Saved.
      - The reply had the 16 fields of `CaseRecordResponse`. `recordStatus` was the display text `User Saved`, with a space. `referred` stayed true.
      - The read-back of the same record id gave the status `User Saved` and `referred` true.
      - The case history after the change held the same records as before it. So the change made no new record.
    - So a status change to User Saved on a referred record applies. The referral stays.
    - The target status list is the enum at `CaseResponse.cs:53-66`. Core writes `More Info`, `On Cover`, and `User Saved` from the `Display` name (`SchemeServe.QuoteApi/BLL/CaseRecordCreationService.cs:2458-2471`).
50. What body does Core send for an error?
    - **Answer: it depends on the exception and on the host environment. Implemented.** Core registers three exception handlers in this order (`SchemeServe.BaseApi/Startup.cs:818-820`). Each handler is tried until one handles the exception.
      1. `BadRequestExceptionWriter` handles a `BadRequestException` only (`SchemeServe.BaseApi/Middleware/BadRequestExceptionWriter.cs:27-30`). It answers 400 with a ProblemDetails body, with `Title` set to the exception message (`:34`, `:58-68`). It adds the exception `Data` as `errors` when it has items (`:70-73`). It adds a `Stacktrace` for an `AdmSuperUsers` user, or when the host environment is Development (`:75-87`).
      2. `ExceptionWriterWithStacktrace` handles every other exception when the host environment is not Production (`SchemeServe.BaseApi/Middleware/ExceptionWriter.cs:78-81`, `:130`). It writes an `Error` body with `Message`, `Data`, and `Stacktrace` for every user (`ExceptionWriter.cs:152-160`).
      3. `ExceptionWriterNoStackTrace` handles the rest (`ExceptionWriter.cs:56`). It removes `Data` and `Stacktrace` unless the user is an `AdmSuperUsers` user (`ExceptionWriter.cs:36-51`).
    - The status code of an `Error` body comes from the exception: an `ISchemeServeException` gives its own code, and every other exception gives 500 (`ExceptionWriter.cs:135-150`).
    - Still unknown: which host environment name dev, labs, beta, and live use. If an environment is not Production, its `Error` body holds a stack trace for every user.
    - Assist shows only the `title` of a ProblemDetails body or the `Message` of an `Error` body, up to 500 characters, as "SchemeServe said: <text>". It never shows a stack trace.
51. Can a 4xx from `:setstatus` come after the status changed?
    - **Answer: yes, it can. Inferred from the code.** The service writes the status in the legacy call (`CaseRecordCreationService.cs:2481-2485`). Then it saves a debug log, sets `autoRenew` when sent, and builds the reply (`:2487-2495`). An exception in those steps after the write gives its own status code when it is an `ISchemeServeException` (`ExceptionWriter.cs:137-139`), or 500. So a 4xx or a 5xx does not prove that the status did not change. No saved response shows this case.
    - The On Cover guard runs before the write (`CaseRecordCreationService.cs:2473-2479`). An Administrator skips it (`:2502-2505`).
    - Assist reads the record again after every 4xx and 5xx, and judges the outcome from that read.

Questions 53 to 57 come from slice 5, 2026-11-27 to 2026-12-01. They collect the Core facts of [Slice 5, Facts from Core](specs/doing/slice-5-ingestion-and-quotes.md#facts-from-core) and of the task sections of the slice 5 plans. `QA` is `SchemeServe.QuoteApi`. `CRCS` is `QA/BLL/CaseRecordCreationService.cs`.

- The spec facts cite Core at commit `247c7db`. The plan tasks name no commit.
- Core commit `2edd4fbd1` (SCH-9277) added 9 lines to `CRCS` after line 322, after `247c7db`. So a `CRCS` line after 322 moved by 9. For example, the spec cites `:643` and `:1121-1227` for the client create at `247c7db`, and Task 20 cites `:652` and `:1130-1236` at `2edd4fbd1`. Each fact keeps the citation of its source. A bullet with lines at `2edd4fbd1` says so. These lines are the same at the Core HEAD `96789ef9a`.
- The dev results come from Nic's saved dev responses of 2026-11-27 in `inputs/`, cited by request number. This page copies no case or client value from them.

53. Which routes give a dry run of a quote, and how near is it to the write?
    - **Answer: `:initialise`, then `:validate-all`. Implemented, and seen on dev.**
    - `GET /quote/schemes/{id}:initialise?quoteStage=&quoteType=` returns the default request with a `requestId` (`QA/Controllers/ValidationController.cs:30`). Its table and multi-page cells use `_Row#0` (`QA/BLL/ValidationService.cs:81`, `QA/Models/SchemeServeObjects/TableChild.cs:5`). Before `892c59cc9` (2026-11-30) they used `_Row0`.
    - A default can be a token or a placeholder, not a value. On scheme 71616, `Start_Date` is `Today`, and a dropdown cell is `- Select -`. Sent as it is, `Today` fails with "Please enter a valid date value" (dev responses of 2026-11-27, request 2).
    - `POST /quote/{requestId}:validate-all` takes `schemeId`, `questionSetId`, and the answers. It returns `Status` Valid or Invalid, and `Questions[]` with `IsValid` and `ValidationError`. A `requestId` that does not exist gives 404. `questions` and `pages` are objects keyed by name, not lists (`ValidationController.cs:117`, `:168`, `QA/Models/Validation/QuoteRequest.cs:19-27`, `QA/Models/Validation/QuoteResponse.cs:35-37`, `ValidationService.cs:250-260`).
    - The check writes no case record. It saves the request and the response as blobs (`ValidationService.cs:115-138`, `QA/DAL/QuoteBlobService.cs:34-58`). Question 11 has the filter by `quoteType` and `quoteStage`.
    - The check parses a date with the invariant culture. Send `yyyy-MM-dd` (`QA/BLL/RuleEvaluationService.cs:192-196`).
    - The check keeps the request saved at `:initialise`. Its cells now have the same `_Row#0` names as the answers sent, so the reply lists each multi-page cell once. Before `892c59cc9`, the saved cells were `_Row0`, and the reply listed each cell in both forms (dev responses of 2026-11-27, requests 3 and 6). Question 12 has the effect on the required check.
    - The check always reads and validates row `_Row#0` of a multi-page, also when the request has no rows. It never reads row `_Row#0` of a table. For a table with no later row, it checks the column name with no row (`QA/BLL/InternalValidationServiceDataProcessor.cs:50-129`, `QA/BLL/RuleEvaluationService.cs:33-83`). Source: Core at `8274e3ec7`. [R24](/docs/core-issues/r24-empty-table-lookup-column-fails.md) has the dev results for a table. No test on an environment proved the multi-page part.
    - The check predicts the write. Request 6 and the `POST /quote/` with the same answers gave the same 19 errors, with the same names (dev responses of 2026-11-27, requests 6 and 8).
    - The answers decide which required questions are in play. On scheme 71616, a `Start_Date` later than `2025-05-01` shows `RolloverYN`, a required Radio. Its `Yes` shows four more questions (question set of scheme 71616, question triggers of `RolloverYN`, dev response of 2026-11-27, request 6).
    - A trigger inside a multi-page names the cell without a row, so it acts on the cells of the same row. Trigger tests seen on scheme 71616: `EQUAL`, `REGEX`, `MULTI_CONTAINS`, and `GREATER_THAN` on a date (question set of scheme 71616, question triggers of `MP`, dev responses of 2026-11-27, requests 6a and 6b).
    - A Decimal trigger reads an answer that is not a number as 0 (`QA/BLL/RuleEvaluationService.cs:380-384`). It reads no data lookup (`IsDecimalMatch`, `:378-416`). So a Decimal `EQUAL` 0 trigger is true for a text answer. Found in slice 5 plan Task 9ab.
    - A `FileLookup` question has no options in the question set. It names a data lookup in `fileLookup`. Assist reads the lookup to get the options (question set of scheme 71616, `MP` columns `PropertyType` and `ResidentialOccupancy`).
54. What do the new business, adjustment, and renewal routes take and return?
    - **Answer. Implemented, and seen on dev for new business.**
    - New business: `POST /quote/` with `SchemeId`, `Answers`, `InceptionDate?`, `ExpiryDate?`, `ClientId?`, and `AgentId?`. It has no quote type and no insurer field (`QA/Controllers/QuoteController.cs:33-38`, `QA/Models/CaseRecordCreation/NewQuoteRequest.cs:10-20`).
    - Adjustment: `POST /quote/adjustment` with `CaseId`, `InceptionDate?` (the effective date), `ExpiryDate?`, and the answers that change. Core refuses it when an adjustment is in progress, the case is not On Cover, the record expired, an adjustment was made today and the site forbids a second, or the client is a bad client (`QuoteController.cs:61-68`, `AdjustmentRequest.cs:14-17`, `CRCS:182-225`, `:399-413`, `:488-502`).
    - Core reads `ExpiryDate` on an adjustment. With none, it uses the expiry of the policy (`CRCS:422` at `2edd4fbd1`). It sets the expiry on the new record (`CRCS:2301-2304` at `2edd4fbd1`). Found in quote request input plan Task 25.
    - Renewal: `POST /quote/renewal` with `CaseId` and the answers. The model has no date field. The inception is the renewal date. The scheme must be `Renewable`. Core refuses it when the record is not on cover or the renewable date is in the future (`QuoteController.cs:91-98`, `RenewalRequest.cs:13`, `CRCS:249-273`, `:421`).
    - New business, adjustment, and renewal each save a record at Quotation (`CRCS:661`, `:712`, `:808-813`).
    - Core binds a JSON body with Newtonsoft (`SchemeServe.BaseApi/Startup.cs:324-328`) and sets no contract resolver there. With the Newtonsoft defaults, a key name of the body matches its property with no regard to case. A string of digits binds to an integer field such as `SchemeId`. These two points are library defaults, not Core code. So a change of the serializer settings can change them. Assist reads a quote request body with the same rules (quote request input plan, Task 21).
    - An answer is `{questionName, value}`. Core matches the name with the question `FormName` with no regard to case. A missing answer falls back to the earlier answer, then to the default (`QA/Models/Answer.cs:15-16`, `CRCS:490`, `:498-507`).
    - A composite question takes parts named `<FormName>_<Part>`, for example `_AddressLine1`, `_TownCity`, `_Postcode`, `_Title`, `_Firstname`, `_Surname`, and `_Email` (`CRCS:539`, `:1144-1179`, `:2128`).
    - The inception date defaults to now in GMT Standard Time. A request date that differs from an `InceptionDate` answer gives 400 (`CRCS:384`, `:517-519`).
    - The reply is a `CaseResponse` with `CaseRecord` and `ValidationErrors`. `CaseRecord` has the ids, `RecordType`, `RecordStatus`, the dates, `TotalPremium`, `PolicyFee`, `CommissionToAgent`, `Tax`, `Currency`, and `Referred` (`QA/Models/CaseRecordCreation/CaseResponse.cs:9-37`).
    - A 200 is not success. Validation errors return 200 with no `CaseRecord`. A referred quote shows the figures as 0. A decline shows only as `RecordStatus` `Declined` (`CRCS:602-605`, `:2432`, `:2440-2446`).
    - Side effects: rating, the payment flow, and the rules run. Core saves the record as Draft, then Quotation. Notifications go out when the scheme sets `EmailOnCreation`, with no redirect. A rating error adds a referral and throws after the save (`CRCS:686-813`, `:792-794`, `:2156-2210`).
    - Seen on dev, 2026-11-27: two new business quotes on scheme 71616 after two `Valid` checks. Both were created at Quotation, not referred, with figures. Core stored each answer sent with the same value, and a date as sent (dev responses of 2026-11-27, requests 8a to 11b).
    - Core stores the question's own `FormName`, so a name can come back in another case: `PolicyholderType` sent, `PolicyHolderType` stored. Core stores a placeholder as sent, for example `- Select -` (dev responses of 2026-11-27, requests 10a and 10b).
    - Not in the source: the date formats that the legacy `SetValue` accepts, and how `InitiateAdjustment` merges answers. `admSchemeServeDBLib` has no source in Core.
    - A defect at `247c7db`: the three `POST /quote/{requestId}...` create routes call `.Answers.AddRange` on a list that is never created. They probably throw (`NewQuoteRequest.cs:11`, `AdjustmentRequest.cs:10`, `RenewalRequest.cs:8`, `CRCS:78`, `:107`, `:134`). Core commit `0a382949a` (SCH-9420, 2026-11-30) fixed it on master: at HEAD the three models create the list (`NewQuoteRequest.cs:11`, `AdjustmentRequest.cs:10`, `RenewalRequest.cs:8`). Which environments run the fix is unknown. See [R13](/docs/core-issues/r13-quote-request-id-routes-null-answers.md). Assist uses the routes without `{requestId}`.
55. Which agent and which client does a new quote use?
    - **Answer. Implemented.**
    - With no `AgentId`, Core uses the caller's account. A master user may name any permitted agent. Other users may name only their own account (`CRCS:143-153`, `:381`). The dev quotes of question 54 confirm the caller's account with no `AgentId`.
    - `ViaAgent` on the scheme says that the scheme sells through agents (`SchemeServe.SchemesApi/Models/Schemes/Scheme.cs:93`). On dev, scheme 71616 has `viaAgent` true and `renewable` true (dev response of 2026-11-27, request 1).
    - With a `ClientId`, Core updates that client from the answers (`CRCS:636`, `:843` at `247c7db`).
    - With no `ClientId`, Core creates the client from the `Client.*` answers: address, business description, contact name, date of birth, email, mobile, phone, and company name (`CRCS:652`, `:1130-1236` at `2edd4fbd1`). The email address goes to the client by a second call (`CRCS:1226-1234` at `2edd4fbd1`).
    - The name rule (`CRCS:1170-1222` at `2edd4fbd1`): when the question set has a `Client.ContactName` question, the name is "Title Firstname Surname", also for a business. Core then does not use the company name. When that question has no answer, the name holds only spaces. With no contact name question, the name is the company name. With no name, it is `TEMP`.
    - Core reads the date of birth with `DateTime.TryParse` and the culture of its server (`CRCS:1178-1184` at `2edd4fbd1`).
    - `POST /clients` is the `Post` of `CrudController` (`SchemeServe.BaseApi/Controllers/CrudController.cs:150-182`). It has no validation and no duplicate check. The data layer sets only a unique client reference (`SchemeServe.ClientsApi/DAL/ClientsData.cs:38-44`, `:94-113`).
    - A defect: `POST /clients` replaces `AgentId` with the caller's account (`SchemeServe.ClientsApi/BLL/ClientTranslationService.cs:21`, `ClientsData.cs:41`). See [R14](/docs/core-issues/r14-client-post-overwrites-agent.md). Assist does not call `POST /clients`.
56. Does `GET /agents/{id}` tell a record that does not exist from a record that the caller may not see?
    - **Answer: no. Implemented.** The route is the `GetSingle` of the base controller (`SchemeServe.AgentsApi/Controllers/AgentsController.cs:57`). The base gives 404 also for a record that the caller may not see (`SchemeServe.BaseApi/Controllers/CrudController.cs:54-59`). `GET /clients/{id}` uses the same base (question 16).
    - So the note of the quote request input says that the record does not exist on the environment, "or you cannot see it".
57. How does Assist upload a file and attach it to a case record?
    - **Answer. Implemented, and seen on dev.**
    - Upload: `POST /fileuploads/upload` with the raw file and a `file-name` header. It returns 202 with `correlationId` and `messageId`. It checks no extension and no size (`FileUploadsApi/Controllers/FileUploadsController.cs:41-64`, `BLL/FileUploadsService.cs:66-67`, `:198-210`).
    - Attach: `POST /documents` with `CorrelationId`, `MessageId`, `CaseRecordId`, `DocumentTemplateId` 0, and `VisibleToAgentsAndClients`. It returns 200 with the document. It returns 503 "not yet available" while the upload is not ready (`DocumentsApi/Controllers/DocumentsController.cs:90-96`, `Models/Document.cs:30-37`, `BLL/DocumentsService.cs:65-98`, `:202-212`).
    - Seen on dev, 2026-11-27: the upload gave 202. `POST /documents` gave 200 at once, with no 503. `fileExtension` is `txt`, with no dot. The reply holds a signed `fileUrl`. Assist never logs, stores, or shows it (dev responses of 2026-11-27, requests 12 and 13).

## Rules, endorsements, and lookups

Needed by slices 3, 7, 8, and 10.

20. Does `PATCH /rules/{id}` with `replace /enabled` persist? Two earlier answers disagree.
    - **Answer: no. Implemented.** `RulesData.Update` builds the rule row and never writes it. It updates only the rows of existing actions and conditions (`SchemeServe.RulesApi/DAL/RulesData.cs:67-78`). A change to `enabled`, `priority`, `insurerId`, record type, or status is lost without an error.
    - Delete and undelete on the rules controller return 404 (`Controllers/RulesController.cs:109-118`). No PUT exists.
    - Still unknown: whether a deployed environment runs different code. The experiment recorded that dev "changed" on 2026-11-05.
21. Does `POST /rules/` accept `insurerId: 0` as any insurer for every action type?
    - **Answer: it depends on the build.**
    - On `master` at `247c7db`: no. `RuleBase.InsurerId` carries `[Range(1, double.MaxValue)]` (`SchemeServe.RulesApi/Models/Rule.cs:24`). The controller has `[ApiController]` and nothing turns off automatic model validation, so a 0 gets a 400 before the service runs.
    - A fix exists and is not merged: commit `cc6b06df4`, "Fixed Rules Validation for InsurerId", 2026-11-05, on `origin/simon/fixed-Rules-validation`. It changes the range to start at 0. It is the only commit on that branch, and the branch is 97 commits behind `master`.
    - Nic reported on 2026-11-05 that dev accepts `InsurerId: 0`. So dev probably runs that fix. Labs, beta, and live are unknown.
    - No request in the experiment's captures shows a rule created with 0. Query A shows how the admin screens store these rules.
    - To be sure for an environment: Nic sends one `POST /rules` with `insurerId: 0` there, then reads the rule back.
    - Note from slice 4, 2026-11-27: `master` now accepts 0. Commit `73a86e308`, "[RulesApi] Allows InsurerId 0 in line with monolith (#611)", 2026-11-26, changes the range to `[Range(0, double.MaxValue)]` (`SchemeServe.RulesApi/Models/Rule.cs:24` at `e4dafc793`). Which environments run this build is still unknown. [R3](/docs/core-issues/r3-rule-post-insurer-zero.md) still says that the fix is not merged.
22. What is the full list of `conditionTypeId` and `actionTypeId`?
    - **Answer: not in the source.** Both ids point at `[dbo].[MethodWrappers]`, where `Type` 0 is a condition and 1 is an action (`Models/MethodWrapper.cs:12-17`, `DAL/RulesData.cs:40-44`). No enum and no list route exist. A rule read returns the names. Query B below lists them.
    - The condition operators are an enum: `Equal_To`, `Greater_Than`, `Contains`, `Less_Than`, `Less_Than_Or_Equal_To`, `Not_In_File`, `Not_Contains`, `Not_Equal_To`, `Greater_Than_Or_EqualTo`, `Regular_Expression`, `Contained_In_List`, `In_File`, `In_Sanctions_Data` (`Models/RuleCondition.cs:15-29`).
    - Execution order is inside the legacy library. The list route sorts by `Priority`.
    - The rest of this question is still open: How does Set Cover (36) use `QuestionName` and `QuestionName1`? How are priority and parameters normalised? What is the execution order?
23. Are rule operators case-sensitive? In which direction does a validator fire?
24. Does `PUT /datalookups/{id}` take the same body as POST? How do `Date` cells and column types read back?
25. Is a lookup that was created inline usable by `IN_LOOKUP` at quote time? Which column does index 1 read?
26. For a lookup over 250,000 rows: are the paging arguments `Size` and `Skip`? Is `Skip` a row offset? Is `/file` CSV or zip?
    - **Partial answer from slice 5: `Size` and `Skip` give one page. Implemented.** See question 58. Whether `Skip` counts rows, and the form of `/file`, are still unknown.
27. Can a 408 or a 5xx follow a write that landed? Is anything unique on rules, endorsement identifiers, or lookup names?
52. Does `GET /rules` filter by `CaseRecordStatus`? Found by slice 4, 2026-11-27.
    - **Answer: not as intended. A Core defect. Implemented.** The search declares `filterCaseRecordType` and `filterCaseRecordStatus` (`SchemeServe.RulesApi/DAL/RulesDb.cs:125-126`). The status branch assigns its clause to `filterCaseRecordType` (`RulesDb.cs:150`), not to `filterCaseRecordStatus`. So a status filter replaces the record type filter, and `filterCaseRecordStatus` stays empty (`RulesDb.cs:184-185`). A request with both filters gets the status filter only.
    - Assist does not send this query parameter. The rules view reads every rule of the scheme and filters in the browser.
58. How do the data lookup reads page and search, and who owns a lookup? Found by slice 5 plan Tasks 9u and 9af, 2026-11-30 and 2026-12-01.
    - **Answer. Implemented.** Paths are in `SchemeServe.DataLookupsApi`.
    - A data lookup belongs to the account, not to a scheme (`Models/DataLookup.cs:41-42`). The list item and the lookup have `RowCount` (`Models/DataLookup.cs:57`, `:77`).
    - `GET /datalookups/{id}?Size=&Skip=` gives one page of rows (`Controllers/DataLookupsController.cs:105-128`). With no query string, Core sends up to 100,000 rows (`Models/DataLookupPageOptions.cs:9-10`). So Assist always sends `Size` and `Skip`.
    - The paged read has no stable row order. Core orders a page by the `OrderBy` column, or by a `ROW_NUMBER` with no defined order (`DAL/DataLookupDb.cs:143-170`). So two pages can give one row twice and miss another.
    - `GET /datalookups/{id}/column/{column}/contains/{value}` searches one column on the server (`DataLookupsController.cs:203-240`), with `AllowPartialMatch` and `IgnoreCase` (`Models/DataLookupOptions.cs:7-10`). With `AllowPartialMatch`, it matches the start of a value only: `LIKE '{value}%'`. Otherwise it needs an exact match (`DAL/DataLookupDb.cs:213-220`). It has no paging. With `ReturnOnFirstMatch` false, the default, it gives every row that matches. With `ReturnOnFirstMatch` true, it gives `TOP 1` (`DataLookupDb.cs:243`, `Models/DataLookupOptions.cs:8`).
    - The search puts the text into the SQL with no parameter (`DataLookupDb.cs:215`, `:219`). The only check refuses `]` (`BLL/DataLookupService.cs:187-189`). Assist does not use this route (Nic, 2026-12-01).

## Ratings

Needed by slices 8, 10, and 12.

28. What is the body of `POST /ratings/`: parsed tables inline, or under `tables`? What does `POST /ratings/convert` return on 200? Does a main rating use risk group 0?
    - **Answer from slice 15 Task 7, 2026-12-16.** The answer cites Core at `66035be9b`. `RA` is `SchemeServe.RatingsApi`. `RS` is `RA/BLL/RatingsService.cs`. `RM` is `RA/Models/Rating.cs`. `RDB` is `RA/DAL/RatingsDb.cs`. `RTS` is `RA/BLL/RatingTranslationService.cs`. `RSC` is `RA/Models/RatingScheme.cs`.
    - The body is `RatingInput`, with the tables under `tables` (`RM:27-35`). Each table has `rows` (`RM:69-76`). Each row has `conditions` and `actions` (`RM:93-102`). Each item has `name`, `parameter`, `value`, and `columnIndex` (`RM:180-186`). A condition also has `rangeMin` and `rangeMax` (`RM:163-167`). The top level has `schemeId`, `insurerId`, `riskGroupId`, `recordType`, `effectiveFromDate`, and `effectiveToDate` (`RM:15-25`, `:33`). `tables` needs one table or more, and each table needs one row or more (`RM:34`, `:75`).
    - The post gives 200 with the new rating, read again (`SchemeServe.BaseApi/Controllers/CrudController.cs:149-182`, `RS:60`). It does not replace a rating in place. It makes a new rating with a new id. Then it deletes the newest live rating with the same scheme, insurer, and risk group (`RS:35`, `:55-58`, `RDB:309-345`).
    - The post checks the whole rating before it writes (`RS:33`, `:63-164`). The insurer must be on the scheme. A risk group above 0 must be on the scheme. Each `name`, up to the first `:`, must be a known condition or action name, with case (`RS:127-131`, `:145-149`, `:462-543`). For the names that refer to a question, the part of `parameter` before the first `|` must be a name of the last saved set. This check ignores case (`RS:83-119`, `:133-140`, `:151-158`, `:432-460`). `RM:182` and `:184` mark `name` and `value` as required. The controller has `[ApiController]`, so a null or empty `name` or `value` gives 400 before the service runs. The post checks only that `value` is not empty. It does not check the `[Name]` placeholders of a formula. An error gives 400 and writes nothing.
    - `POST /ratings/convert` takes the CSV text with `Content-Type: text/csv` (`RA/Controllers/RatingsController.cs:68-74`). On 200 it gives a `RatingInput` with `tables` only (`RS:220-342`). `schemeId`, `insurerId`, and `riskGroupId` are 0, and `recordType` is `FirstPremium`, the first value of the enum (`RSC:11-18`). The caller must set these four fields before the post. The convert does not check names against the set. A bad cell gives 400 (`RS:267-270`, `:329-332`).
    - Convert limits: it deletes each `"` and each empty cell (`RS:239`). So an empty cell moves the next cells to the wrong columns. A header keeps only the text between the first and the second `:` as `parameter` (`RS:295-301`).
    - Yes, a main rating uses risk group 0. The post sets the main flag only from `riskGroupId` 0 (`RA/DAL/RatingsData.cs:42`, `RTS:19`). The post skips the risk group check for 0 (`RS:74`). The list puts a rating under `main` when its risk group is 0 or its stored flag is true (`RTS:49`, `:103-106`). So the list also puts under `main` a rating with a risk group above 0 and a stored flag of true. A list filter by risk group always adds 0 (`RDB:105-110`). `GET /ratings/{id}` gives `isMainRiskGroup` from the stored flag only (`RTS:38`).
    - From a read to a post body, for `GET /ratings/{id}` (`RA/DAL/RatingsData.cs:72-87`):
      - Keep `schemeId`, `insurerId`, `riskGroupId`, `recordType`, `effectiveFromDate`, and `effectiveToDate` (`RM:15-25`, `:47`). The read gives `recordType` as the enum name, for example `FirstPremium` (`RSC:11-18`). The post accepts this name.
      - Keep `name`, `parameter`, `value`, and `columnIndex` of each condition and action. Keep `rangeMin` and `rangeMax` of each condition. The read leaves out a range of 0, and the post then uses 0 (`RM:174-177`).
      - Drop `ratingId`, `isMainRiskGroup`, `masterAccountId`, and each audit field (`RM:44-65`). Drop `runIndex` of each table (`RM:88`). The post gives each table its `runIndex` from its place in the list, from 0 (`RA/DAL/RateTableSubRecordDataService.cs:32-44`).
      - Sort the tables by `runIndex` first. The read lists the tables in the order of their table ids, not by `runIndex` (`RDB:295-297`, `RTS:54-84`). The read lists the rows in the order of their row ids. The post writes them in the list order (`RA/DAL/RateTableRowSubRecordDataService.cs:36-45`).
      - No field that the post needs is missing from the read.
    - The post can rebuild the rating content exactly from the read, with these limits. Assist must block a rating that fails one of them:
      - The `runIndex` values must be 0 to n-1, with no gap. Otherwise the post changes them.
      - `isMainRiskGroup` must be true only when `riskGroupId` is 0. Otherwise the post changes the flag.
      - The scheme must have no other live rating with the same scheme, insurer, and risk group, of any record type. The delete step does not compare the record type (`RDB:341-345`). This is a Core defect. The list keys the ratings by record type (`RSC:24-28`). So one live rating for each record type, with the same scheme, insurer, and risk group, is a usual setup. So with two such ratings, a post can delete the wrong one. Two posts in sequence delete the first new rating.
      - Each `name` and each `value` must not be empty. Otherwise the post gives 400.
      - Each `name` must be a known name, and each question reference must be in the last saved set. Otherwise the post gives 400. So a rating with an old reference to a missing question cannot post until that reference changes too.
      - `rangeMin` and `rangeMax` come back with 4 decimal places (`RDB:245-246`). A stored value with more decimal places changes.
      - A table or a row with no condition and no action does not come back in the read (`RDB:251-297`). The post cannot rebuild it.
    - Other points for Task 8:
      - The rating id changes. A record that holds the old id must use the new id from the post response.
      - The delete runs after the commit, outside the transaction (`RS:40-58`). If the delete fails, the old rating and the new rating both stay live. Before a second attempt, Assist must read the ratings list again.
      - A question name can also be in `value`, for example in the lookup actions (`RS:502-516`). A `name` can also hold text after `:`, because the post splits it (`RS:127`, `:145`).
    - Open: the code cannot show if stored ratings meet the first three limits. Query E below counts them.
29. Does a rating upload refuse an unknown question name? Does `NOT_USED` rate as any?

Note from slice 5, quote request input plan Task 24: a rate has the key `SchemeId` (`SchemeServe.RatesApi/Models/Rate.cs:13`). So a rate change does not publish a new question set, and "Run again" can keep the same question set.

## Templates and documents

Needed by slices 10 and 13.

30. After `:uploaddocument` answers 202, when are the history and the file available?
    - **Partial answer from slice 5, for the upload and attach routes.** `POST /documents` answers 503 "not yet available" while the upload is not ready (`SchemeServe.DocumentsApi/BLL/DocumentsService.cs:202-212`). On dev, 2026-11-27, the attach gave 200 at once after the 202 of the upload, with no 503 (dev responses of 2026-11-27, requests 12 and 13). See question 57. `:uploaddocument` itself is still unknown.
31. Does `fileExtension` include the dot? Is there a metadata PATCH?
    - **Partial answer from dev, 2026-11-27.** No dot: an uploaded `.txt` file attached with `POST /documents` gave `fileExtension` `txt`. The metadata PATCH is still unknown.
32. What is the QSD token syntax?

## Schemes and insurers

Needed by slices 8 and 10.

33. `PATCH /schemes/{id}` answered 500 `NotImplementedException`, yet `policyLengthInMonths` changed. Is that a partial write? Is there a supported way to write scheme settings, or to add an insurer to an existing scheme?
    - **Partial answer. Implemented.** The service applies the patch, saves the scheme, saves the settings, and then adds or removes scheme insurers for operations whose path contains "insurers" (`SchemeServe.SchemesApi/BLL/SchemesService.cs:105-129`). The scheme is saved before the insurer step, so a failure after it leaves a partial write.
    - The remove branch reads the operation's `value`. A standard JSON Patch remove has none.
    - Still unknown: where the `NotImplementedException` came from. Read the full path before slice 8.
34. Does `GET /schemes/?IncludeOwnedSchemes=true` use the flag? Are hidden schemes left out?
35. For `POST /insurers/`: which fields are required, with which lengths and characters? Is there a uniqueness or idempotency rule? How does an unfiltered `GET /insurers/` page past 100?

## Rule runs and panels

Needed by slices 3, 5, and 8. Found on 2026-11-25. Questions 41 to 44 are for the rule test in slice 3.

36. Is there any way to run a scheme's rules on a case record with no side effects? Core has none. `:validate-all` checks the question set only. Rule execution is inside the legacy library.
37. What does the formula tester in the admin screens call? Core has no such route.
38. How do the admin screens copy, import, and move rules? Core has no route for these.
39. After a first premium quote, where can the selected insurer be read? The quote response has no insurer. The experiment read insurer values from the case record totals.
40. Which record types and statuses can a rule be filed under? The rules API takes free strings. The underwriters use "Any type" and "Invited", which are not in the quote API's lists.
    - **Partial answer from slice 3, the case label check. Implemented.** The rule test matches the rule labels with the case labels, so both must use the same text.
    - The rule selectors are free strings (`SchemeServe.RulesApi/Models/Rule.cs:37-38`). Query A shows the stored rule values: `All`, `First Premium`, `Adjustment`, and `Renewal` for the record type, and `Quotation`, `Pending`, `On Cover`, `Cancelled`, `Lapsed`, `NTU`, and `Draft` for the status.
    - The case record gives `status` and `type` as free strings from the case record table (`SchemeServe.CasesApi/Models/CaseRecord.cs:14-21`).
    - Core stores the case labels with spaces, in the display form. `:setstatus` writes `On Cover`, `More Info`, and `User Saved` from the `Display` name of the enum (`SchemeServe.QuoteApi/BLL/CaseRecordCreationService.cs:2458-2471`, `SchemeServe.Libs/SchemeServe.Core.Common/Extensions/Enum.cs:13-27`). The quote response removes the spaces before it parses the stored type and status (`CaseRecordCreationService.cs:2429-2432`). The quote controller compares the stored type with `First Premium`, `Adjustment`, and `Renewal` (`SchemeServe.QuoteApi/Controllers/QuoteController.cs:212`, `:270-282`).
    - So the case labels and the rule labels use the same text, for example `First Premium` and `On Cover`. The rule test compares them with exact case. The `EXACT_CASE_SELECTORS` reading in `ss-assist-app/src/domain/rules/readings.ts` records this as an assumption, because question 23 on case is open.
    - Still open: no saved case response confirms the labels on dev. Spec open question 2 in [Slice 3](specs/done/slice-3-rules-view.md#open-questions) asks Nic to save one. `Any type` is stored as `All` (query A). No source shows where `Invited` is stored.

41. What is the grammar of a rule formula, and which functions and references can it use? The grounding corpus calls it C#-style, with references in square brackets and suffixes such as `_Value`, `_Cover`, `_DateValue`, and `_RowCount`. The evaluator is inside the legacy library. Sources to read: the Help Centre formula pages, and the grounding corpus.
    - **Partial answer from slice 3. Not in the source.** The formula evaluator is in the legacy library `admSchemeServeDBLib`, a package with no source in Core (`SchemeServe.QuoteApi/SchemeServe.QuoteApi.csproj:26`). `QuoteApi/BLL/RuleEvaluationService.cs` evaluates question-set validators and triggers, not scheme rules.
    - Assist reads a subset of the language. The subset comes from the grounding corpus and from the formulas in the saved `GET /rules?Schemes=71616` response from dev, 2026-11-26. The subset reads 795 of the 797 formulas of that scheme. [Slice 3, the formula subset](specs/done/slice-3-rules-view.md#the-formula-subset) lists each form with its count.
    - Since slice 19, the subset also reads `[<Name>_RowCount]`. Core counts the rows that are not deleted and stores the count as the answer `<Name>_RowCount` (`SchemeServe.QuoteApi/BLL/CaseRecordCreationService.cs:1259-1275`, `:1521-1550`). The grounding corpus uses the suffix in a formula (`02-SchemeServe-Build-Configuration-Standards-v23.md:458`, `:468`).
    - Core also stores the total of each numeric column as the cover of `<Table>_<Column>_Total` (`CaseRecordCreationService.cs:1475-1521`, `:1985-2031`, `:2128-2135`). A cell with no number counts as 0. Assist reads a reference to that name as the total. This is an assumption, because no source says what a reference with no suffix reads (readings `COLUMN_TOTAL_REFERENCE` and `BARE_QUESTION_REFERENCE`).
    - Forms in use on scheme 71616 that the corpus does not list: `[RiskGroup_N.Insurer.Name]`, a bare question reference, `[Record].HasEndorsement("X")`, and `Policy.*` and `Agent.*` references.
    - A `Formula` condition holds the formula in the parameter `FormulaOne` (query D1). The test value is `True` or `true` on 790 of the 797 formula conditions. This supports the reading that the condition compares the formula result with the test value.
    - Still unknown: how the platform compares a number with a text, whether it ignores case, how it orders text and dates, and whether `+` joins two texts. The rule test handles each one in a different way. The readings are in `ss-assist-app/src/domain/rules/readings.ts`.
      - A number or a text: Nic decided the rule on 2026-11-26 (`FORMULA_TWO_READINGS`). See [Slice 3, two readings, one outcome](specs/done/slice-3-rules-view.md#assists-reading-of-the-rules).
      - Case of text: the rule test works out two readings, exact case and case ignored. When they differ, the comparison is not evaluated (`FORMULA_TWO_READINGS`). Question 23 stays open.
      - Order of text and dates: assumptions (`FORMULA_TEXT_ORDER`, `FORMULA_DATES`).
      - `+` on two texts: still open. Assist does not join two texts (`FORMULA_ARITHMETIC`).
42. What are the parameters of each condition type and action type? The grounding corpus has tables of the type ids (`inputs/02-SchemeServe-Build-Configuration-Standards-v23.md`, "Rule Condition Type IDs" and "Rule Action Type IDs"). Query B confirms them.
    - **Partial answer from query D1 and the saved rules list of scheme 71616, 2026-11-26.** The parameter names of each type in use on scheme 71616 are in the D1 table under [Queries for Nic to run](#queries-for-nic-to-run). A type stores a row for a parameter that it does not use, with an empty value.
    - The saved `GET /rules?Schemes=71616` response from dev, 2026-11-26, gives each parameter as `name`, `value`, and `parameterValueId` (`SchemeServe.RulesApi/Models/ParameterValue.cs:16-20` for `name` and `value`, `:51-54` for `parameterValueId`, `SchemeServe.RulesApi/DAL/RulesDb.cs:280-288`).
    - Still unknown: the parameters of `Set Rate`, `Set Excess`, `Send Email`, and the other types that scheme 71616 does not use. No source gives the purpose of `TestValueHidden`. See the note under query D1.
43. In which order do rules run? The grounding corpus gives the order of the four scopes. The experiment recorded priority, then rule id, within a status, and that rating runs before the rules. Core sorts the list by priority only.
    - **Partial answer from slice 3. Not in the source.** Core sorts the list by `Priority` only, and gives no order for two rules with the same priority (`SchemeServe.RulesApi/DAL/RulesDb.cs:187`). The rule engine is in the legacy library (question 41).
    - Assist's reading: at one status, the rules run in the four scope groups of the corpus, then by priority from low to high, then by rule id. The readings `SCOPE_GROUPS`, `PRIORITY_IN_GROUP`, and `TIES` in `ss-assist-app/src/domain/rules/readings.ts` record it.
    - An underwriter observed on 2026-11-26 that rules run in the order that the admin "Editing Rules" screen shows. No Core source confirms the order by rule id, so `TIES` is an assumption.
    - Still unknown: whether rating runs before the rules, and whether the platform rates again between two rules. The `MATRIX_AFTER_ACTIONS` reading makes a matrix value unknown after an action that can change it.
44. Which facts can a rule read that a case record does not hold? Known so far: the kind of user, agent and client groups, claims figures, and sanctions data.
    - **Partial answer from slice 3. Implemented for the reads.** The rule test reads these facts from routes other than the case record:
      - Cover, result, and rate, and the insurer of each risk group: `GET /cases/caserecords/{id}/matrix` (`SchemeServe.CasesApi/Controllers/CaseRecordsController.cs:97-111`, `SchemeServe.CasesApi/Models/MatrixRiskGroup.cs:10-14`, `SchemeServe.CasesApi/Models/MatrixQuestions.cs:13-27`). The answers route has no cover, result, or rate (`SchemeServe.CasesApi/Models/Answer.cs:8-44`).
      - The name of a risk group's insurer, for `[RiskGroup_N.Insurer.Name]`: `GET /insurers/{id}` (question 4).
      - The endorsements of the case, for `.HasEndorsement`: `GET /cases/caserecords/{id}/endorsements` (`CaseRecordsController.cs:76-90`). Deleted rows are in the list (question 45).
      - Whether the case is referred: `referred` on the case record (`SchemeServe.CasesApi/Models/CaseRecord.cs:79`). A rule can need it for an email action without "(Even if Referred)".
    - Facts that Assist cannot read: `Agent.*` references, which the rule test asks the person for, and the data of `In_File`, `Not_In_File`, and `In_Sanctions_Data`, which the rule test does not evaluate. No source gives the list form of `Contained_In_List`.
45. Is `totalItemCount` of `GET /cases/caserecords/{id}/endorsements` the count of all endorsements on the case?
    - **Answer: no. Implemented.** The query sets the count from `@@ROWCOUNT` after the paged select (`SchemeServe.CasesApi/DAL/CaseRecordsDb.cs:106-113`). So the count is the number of rows on that page. A full page of 100 gives 100, also when more endorsements exist.
    - Assist reads the next page until a page has fewer than 100 rows. It does not compare the count with a total. See `getCaseEndorsements` in `ss-assist-app/src/client/cases.ts`.
    - The query does not filter deleted rows (`CaseRecordsDb.cs:106`). An item with a `deletedDate` is deleted.
46. How are the rows of a table or multi-page question numbered, and how does a rule count them?
    - **Answer: implemented.** Rows start at 0 (`SchemeServe.QuoteApi/BLL/MultiRowIterator.cs:112`). A cell answer has the name `<Parent>_<Child>_Row#<n>`.
    - Core stores the count of rows that are not deleted in the answer `<Parent>_RowCount`, and the count of deleted rows in `<Parent>_DeletedRowCount` (`QuoteApi/BLL/CaseRecordCreationService.cs:1236-1239`, `:1436-1445`, `:1500-1518`).
    - A row is deleted when its answer `<Parent>_DeletedTableRow_Row#<n>` is true (`CaseRecordCreationService.cs:1312-1321`, `:1460-1466`).
    - The platform reads `<Parent>_RowCount`, adds `<Parent>_DeletedRowCount`, and walks rows 0 to that total less 1. It skips the deleted rows (`MultiRowIterator.cs:83-87`, `:100-115`).
    - In `/matrix`, Core keys a multi-row question by the text of the cell name before the first "_", and the cell by the text after it (`SchemeServe.CasesApi/Models/Matrix.cs:79`, `:115`). So Assist cannot match a parent name or a child name that holds "_" in the matrix.
47. How does Assist find the case record of a case id that the SchemeServe case screen shows?
    - **Answer: implemented.** `GET /cases/caserecords/?Cases=<id>` filters on the policy id, which is the case id (`SchemeServe.CasesApi/Models/CaseRecordsSearch.cs:57`, `SchemeServe.CasesApi/DAL/CaseRecordsDb.cs:288-291`). The list holds only the records of the signed-in site (`CaseRecordsDb.cs:227-230`).
    - Each item is a `CaseRecord` (`SchemeServe.CasesApi/Models/CaseRecord.cs:69-117`). `caseRecordId` is the `EndorsementId`, and `caseId` is the `PolicyId` (`SchemeServe.CasesApi/BLL/CaseRecordsTranslationService.cs:37`, `:39`).
    - `totalItemCount` counts the whole list (`CaseRecordsDb.cs:339`).
    - `SortBy=EndorsementId` gives a 500 on this route. Seen on dev, 2026-11-26. The table variable already has an `EndorsementId` column (`CaseRecordsDb.cs:216-218`). Core adds the `SortBy` column to it again (`CaseRecordsDb.cs:208-211`), so the SQL fails on a duplicate column. See [R10](/docs/core-issues/r10-case-records-sort-duplicate-column.md).
    - With no `SortBy`, Core sorts by `ORDER BY 1`, the first column (`SchemeServe.Libs/SchemeServe.Core.Data/DataMapper/Db.cs:418-424`). The first column is `EndorsementId`, so the default order is by case record id.
    - Assist sends no `SortBy` and no `SortDirection`. It reads every page, keeps the items of that case id, and takes the largest `caseRecordId`. See `getLatestCaseRecord` in `ss-assist-app/src/client/cases.ts`.
    - Note from slice 3, 2026-11-26: a case id sent as a case record id gives 403, not 404. Nic saw this on dev, when the Test tab sent the case id to `GET /cases/caserecords/{id}`. Core reads the record by id with no site filter (`SchemeServe.CasesApi/DAL/CaseRecordsDb.cs:78-92`). Then Core checks access, and the check fails for a record of another site (`SchemeServe.BaseApi/Controllers/CrudController.cs:48-58`, `SchemeServe.Libs/SchemeServe.Core.Auth/Authorisation/CrudOperationAuthHandler.cs:43-47`). So the id probably named a case record of another site. This is inferred from the 403. No saved response shows the record. So the Test tab takes the case id and reads the case record list first.

## Edit lock

Needed by slice 2, Tasks 19 and 21. Found on 2026-11-26 at Core commit `247c7db`.

47. Can Assist read the edit lock of a scheme with no side effect, and what does the lock hold?
    - **Answer: no read-only route exists. Implemented.** The lock API has three routes, and each one is a `POST` (`SchemeServe.InterfaceAccessApi/Controllers/InterfaceAccessController.cs:12`, `:23`, `:43`, `:63`). The service prefix is `interfaceaccess` (`SchemeServe.Libs/SchemeServe.Core.Common/RoutePrefixes.cs:50`). The `GET` routes of the same service read the lock configuration, not the lock (`SchemeServe.InterfaceAccessApi/Controllers/InterfaceAccessConfigurationController.cs:20`, `:38`, `:86`).
    - `POST /interfaceaccess/access` with `interfaceName` and `objectId` is a take, not a read (`InterfaceAccessService.cs:26-76`). The Mono editor sends `interfaceName` `question-set-editor` and the scheme id (`../SchemeServe.Frontend.Mono/apps/questionseteditor/src/App/index.tsx:297-301`).
      - No lock, or an expired lock: Core deletes the expired row and creates a new lock for the caller (`InterfaceAccessService.cs:46-58`, `:73`). The answer is 200 with the new lock.
      - The caller holds the lock: Core extends the expiry (`:63-69`). The answer is 200.
      - Another user holds the lock: Core writes nothing and answers 423 with that lock (`:59-61`, `InterfaceAccessController.cs:35-38`).
      - No configuration row for the interface name: Core answers 200 with no body, and no lock applies (`InterfaceAccessService.cs:28-32`, `InterfaceAccessController.cs:30-33`).
    - The lock body holds `accessId`, `interfaceName`, `objectId`, `ownerId`, and `interfaceAccessExpiry` (`SchemeServe.InterfaceAccessApi/Models/InterfaceAccessRequest.cs:18-25`). It holds the owner's user id only. It holds no name and no start time.
    - The lock expires. Its length comes from `InterfaceAccessRestrictionDurationMinutes` in the configuration (`Models/InterfaceAccessConfiguration.cs:18`, `InterfaceAccessService.cs:38`). The data layer sets the expiry to now plus that length on create and on update (`DAL/InterfaceAccessData.cs:40`, `:67`).
    - The lock belongs to a user, not to a browser session. Core keys it by interface name and object id, and stores the user id as the owner (`DAL/InterfaceAccessData.cs:37`, `:48`). So Core cannot tell the same user in Assist from that user in the Mono editor in another tab.
    - Access: the controller uses `ClientAccess("InterfaceAccess")` (`InterfaceAccessController.cs:12`). `Administrators` has `C` on `/interfaceaccess/access`, `U` on `:refresh`, and `D` on `:release` (`SchemeServe.BaseApi/PermissionsJson/Administrators.json:946-963`). Core also checks that the caller may see the scheme (`InterfaceAccessService.cs:41`, `:195-196`).
    - Routes for Task 21:
      - Take: `POST /interfaceaccess/access`, `CreateAuthorise` (`InterfaceAccessController.cs:23-41`).
      - Refresh: `POST /interfaceaccess/access/{accessId}:refresh`, `UpdateAuthorise` (`:43-61`). It answers 404 for a bad id and 423 when another user holds the lock.
      - Release: `POST /interfaceaccess/access/{accessId}:release`, `DeleteAuthorise` (`:63-76`). It answers 202, or 404 when the id is bad or another user holds the lock (`InterfaceAccessService.cs:141-149`).
      - The `accessId` encodes the interface name, the object id, and the owner id (`InterfaceAccessService.cs:157-158`, `../SchemeServe.Frontend.Mono/apps/questionseteditor/src/actions/index.js:62`).
    - The Mono editor takes the lock when it opens a scheme, and refreshes it when less than 30 seconds remain (`App/index.tsx:378-395`). It defines a release but never calls it (`App/index.tsx:311-316`). So a lock stays until it expires after the editor closes.
    - Effect on Task 19: Assist cannot read the lock without a write to the lock store. A check before Confirm would take the lock for the signed-in user, or extend it. Task 19 needs a decision before code. One option is to merge Task 19 into Task 21: take the lock after Confirm, stop on 423, and release it on every path.
    - Outcome, 2026-11-26: Nic chose that option. Task 21 replaced Task 19. Assist takes the lock after Confirm, just before the read of the saved set, and releases it on every path. See plan Task 21 in [Plan: Slice 2](specs/done/slice-2-scheme-edit-plan.md#task-21-take-the-edit-lock) and the known limits in [Slice 2](specs/done/slice-2-scheme-edit.md#known-limits).

## Queries for Nic to run

An agent session does not query the database. Nic runs these on dev and saves the results in `inputs/`.
All are read-only. Run each query with its `DECLARE` line as one script, because a client such as DBeaver sends each statement alone. Check the column names against `SchemeServe.RulesApi/Models/Rule.cs:44-64` before you run them.

**Query A: how rules are filed.** It must prove which `InsurerId` means any insurer, and which strings the record type and status hold.

```sql
DECLARE @SchemeId int = 0; -- set the scheme id
SELECT InsurerId, EndorsementType, EndorsementStatus, Enabled, COUNT(*) AS Rules
FROM dbo.Rules
WHERE SchemeId = @SchemeId AND DeletedById = 0
GROUP BY InsurerId, EndorsementType, EndorsementStatus, Enabled
ORDER BY InsurerId, EndorsementType, EndorsementStatus;
```

Result on dev, scheme 71616, 2026-11-25. Raw rows: `inputs/core-contract-queries-2026-11-25.json`.

- The scheme has 1,003 rules. 237 are disabled.
- `InsurerId` 0 holds 114 rules. The other rules sit under six insurer ids, from 3 to 379 rules each. So 0 is the stored value for "any insurer". This shows how dev stores such rules. It does not prove that `POST /rules` accepts 0. See question 21.
- `EndorsementType` holds the record type: `All`, `First Premium`, `Adjustment`, `Renewal`. `All` is the "Any type" filing.
- `EndorsementStatus` holds the status: `Quotation`, `Pending`, `On Cover`, `Cancelled`, `Lapsed`, `NTU`, `Draft`.

Use a scheme with rules under "Any insurer" and "Any type". The Accelerant golf scheme on dev is one.

**Query B: the rule type catalogue.** It must list every condition type and action type with its id.

```sql
SELECT MethodWrapperId, Name, Type
FROM dbo.MethodWrappers
ORDER BY Type, Name;
```

Result on dev, 2026-11-25: 69 types, 35 conditions (`Type` 0) and 34 actions (`Type` 1). No other `Type` value occurs. Raw rows: `inputs/core-contract-queries-2026-11-25.json`.

- Conditions include `Formula` (52), `Get Answer` (4), `Get Multipage Child (by name)` (54), `Get Table Column` (16), `Table Row Count` (27), `Always Run` (33), `Agent` (39), and `Sales Type` (40).
- Actions include `Refer` (6), `Decline` (32), `Set Answer` (42), `Set Rate` (7), `Set Fee` (8), `Set Excess` (11), `Include Endorsement` (3), `Remove Endorsement` (70), `Generate Document` (23), and `Send Email` (10).
- The id is `MethodWrapperId`. Use the raw file for the full list.

`Type` 0 is a condition. `Type` 1 is an action.

**Query C: which condition types a scheme uses.** It must show the mix of condition types and operators on a real scheme. The rule test in the rewrite brief supports the most used types first.

```sql
DECLARE @SchemeId int = 0; -- set the scheme id
SELECT mw.Name AS ConditionType, c.Operator, COUNT(*) AS Conditions
FROM dbo.RuleConditions c
JOIN dbo.Rules r ON r.RuleId = c.RuleId
JOIN dbo.MethodWrappers mw ON mw.MethodWrapperId = c.MethodWrapperId
WHERE r.SchemeId = @SchemeId AND r.DeletedById = 0 AND c.DeletedById = 0
GROUP BY mw.Name, c.Operator
ORDER BY Conditions DESC;
```

Result on dev, scheme 71616, 2026-11-25: 2,070 conditions in 33 type and operator pairs. Raw rows: `inputs/core-contract-queries-2026-11-25.json`.

| Condition type | Conditions | Share |
|---|---|---|
| `Get Multipage Child (by name)` | 873 | 42% |
| `Formula` | 796 | 38% |
| `Get Answer` | 257 | 12% |
| `Get Table Column` | 63 | 3% |
| `Always Run` | 42 | 2% |
| Five other types | 39 | 2% |

- Three types cover 93% of the conditions. The rule test in slice 3 supports these three first, with `Always Run`.
- `Equal_To` is the most used operator. Others in use: `Contains`, `Not_Contains`, `Greater_Than`, `Greater_Than_Or_EqualTo`, `Less_Than`, `Less_Than_Or_Equal_To`, `Not_Equal_To`, `Regular_Expression`, `In_Sanctions_Data`, `In_File`.
- `In_Sanctions_Data` and `In_File` need data that Assist cannot read. The rule test shows "not evaluated" for them.

**Query D: the parameters of each condition and action type.** It must prove three things on one scheme:

1. The parameter names that each condition type and action type uses. The rule-in-words text and the rule test in slice 3 read the parameters by name.
2. Whether a live rule holds deleted conditions, actions, or parameters. The list route does not filter them (`SchemeServe.RulesApi/DAL/RulesDb.cs:209-228`, `:247-266`, `:280-288`). If deleted rows occur, Assist must ignore them, and needs a field in the response to do so. Slice 3 found no such field. See the D2 result below.
3. How many conditions and actions each rule has, to size the rule detail view.

It returns names and counts only, never a parameter value, because a value can hold an email address or other personal data.
`ParameterValues.ObjectId` is the condition id or the action id. `ParameterValues.Type` is 0 for a condition and 1 for an action (`SchemeServe.RulesApi/DAL/RulesData.cs:40-44`, `Models/ParameterValue.cs:33-48`).

Each query stands alone and has no `DECLARE`. DBeaver shows only the first result of a batch, and a `DECLARE` gives no result. Set the scheme id in each query. Run each one on its own with Execute statement (Ctrl+Enter).

D1: parameter names for each type. `Deleted` counts the rows of each name that have the `Deleted` flag.

```sql
SELECT 'Condition' AS Kind, mw.Name AS TypeName, p.Name AS ParameterName,
       COUNT(*) AS Uses, SUM(CASE WHEN p.Deleted = 1 THEN 1 ELSE 0 END) AS Deleted,
       SUM(CASE WHEN p.Value IS NULL OR p.Value = '' THEN 1 ELSE 0 END) AS EmptyValues
FROM dbo.ParameterValues p
JOIN dbo.RuleConditions c ON c.RuleConditionId = p.ObjectId AND p.Type = 0
JOIN dbo.Rules r ON r.RuleId = c.RuleId
JOIN dbo.MethodWrappers mw ON mw.MethodWrapperId = c.MethodWrapperId
WHERE r.SchemeId = 71616 AND r.DeletedById = 0 AND c.DeletedById = 0
GROUP BY mw.Name, p.Name
UNION ALL
SELECT 'Action', mw.Name, p.Name,
       COUNT(*), SUM(CASE WHEN p.Deleted = 1 THEN 1 ELSE 0 END),
       SUM(CASE WHEN p.Value IS NULL OR p.Value = '' THEN 1 ELSE 0 END)
FROM dbo.ParameterValues p
JOIN dbo.RuleActions a ON a.RuleActionId = p.ObjectId AND p.Type = 1
JOIN dbo.Rules r ON r.RuleId = a.RuleId
JOIN dbo.MethodWrappers mw ON mw.MethodWrapperId = a.MethodWrapperId
WHERE r.SchemeId = 71616 AND r.DeletedById = 0 AND a.DeletedById = 0
GROUP BY mw.Name, p.Name
ORDER BY 1, 2, 3;
```

D2: deleted conditions and actions under live rules. The list route returns these rows.

```sql
SELECT 'Condition' AS Kind, COUNT(*) AS DeletedRows, COUNT(DISTINCT c.RuleId) AS Rules
FROM dbo.RuleConditions c
JOIN dbo.Rules r ON r.RuleId = c.RuleId
WHERE r.SchemeId = 71616 AND r.DeletedById = 0 AND c.DeletedById > 0
UNION ALL
SELECT 'Action', COUNT(*), COUNT(DISTINCT a.RuleId)
FROM dbo.RuleActions a
JOIN dbo.Rules r ON r.RuleId = a.RuleId
WHERE r.SchemeId = 71616 AND r.DeletedById = 0 AND a.DeletedById > 0;
```

D3: conditions and actions for each live rule, as a distribution.

```sql
SELECT Conditions, Actions, COUNT(*) AS Rules
FROM (
  SELECT r.RuleId,
         (SELECT COUNT(*) FROM dbo.RuleConditions c WHERE c.RuleId = r.RuleId AND c.DeletedById = 0) AS Conditions,
         (SELECT COUNT(*) FROM dbo.RuleActions a WHERE a.RuleId = r.RuleId AND a.DeletedById = 0) AS Actions
  FROM dbo.Rules r
  WHERE r.SchemeId = 71616 AND r.DeletedById = 0
) t
GROUP BY Conditions, Actions
ORDER BY Rules DESC;
```

Run it on dev, scheme 71616, so that the result matches queries A to C. Save the three result sets in `inputs/`.

Result on dev, scheme 71616, 2026-11-26. Raw rows: `inputs/core-contract-query-d-2026-11-26.json`.

D1, parameter names. No parameter row has the `Deleted` flag. A type stores a row for a parameter it does not use, with an empty value. So the rule-in-words text and the rule test skip an empty parameter.

| Kind | Type | Parameters with a value on most uses | Parameters that are always or mostly empty |
|---|---|---|---|
| Condition | `Formula` | `FormulaOne` (796) | `QuestionName`, `QuestionName1`, `QuestionName2`, `ColumnName` |
| Condition | `Get Multipage Child (by name)` | `QuestionName` (873), `ColumnName` (873) | `FormulaOne`, `ColumnIndex` |
| Condition | `Get Answer` | `QuestionName` (257), `TestValueHidden` (16) | `FormulaOne`, `ColumnName`, `ColumnIndex` |
| Condition | `Get Table Column` | `QuestionName` (63), `ColumnIndex` (63) | `ColumnName` |
| Condition | `Get Multipage` | `QuestionName` (13), `ColumnIndex` (13) | - |
| Condition | `Get Table Column (by name)` | `QuestionName` (2), `ColumnName` (2) | `FormulaOne` |
| Condition | `Table Row Count` | `QuestionName` (16) | `FormulaOne`, `ColumnName` |
| Condition | `Get Cover`, `Get Result` | `QuestionName` | - |
| Condition | `Always Run` | - | `QuestionName`, `ColumnName`, `FormulaOne` |
| Action | `Refer` | `Reason` (762), `AuthLevel` (762) | `Fee`, `QuestionName`, and five others |
| Action | `Decline` | `Reason` (106) | `AuthLevel` (91 of 91 empty) |
| Action | `Set Answer` | `QuestionName` (140), `AnswerValue` (140) | `AuthLevel`, `Fee`, `Rate`, `Reason` |
| Action | `Include Endorsement` | `EndorsementValue` (36) | `Fee`, `QuestionName`, `Reason` |
| Action | `Remove Endorsement` | `EndorsementValue` (43) | - |
| Action | `Set Cover` | `QuestionName` (13), `Cover` (13), `QuestionName1` (9 of 13) | - |
| Action | `Set Fee` | `QuestionName` (7), `Fee` (7) | - |
| Action | `Set Risk Group Commission` | `RiskGroup` (29), `Commission` (29) | - |
| Action | `Set Risk Group Insurer Commission` | `RiskGroup` (8), `Commission` (8) | `AuthLevel`, `Reason` |
| Action | `Generate Document` | `DocumentName`, `EmailTemplateSystemName`, `SendEmail`, `Visible` (5 each) | `AuthLevel`, `Reason` |

- A `Formula` condition holds its formula in `FormulaOne`. The condition's own `testValue` and `operator` probably then compare the result. The parameter shape supports this, but no source confirms it. The slice 3 spec lists it as an open question.
- `Get Answer` has `TestValueHidden` on 16 uses. No source gives its purpose. In one saved bundle of a real scheme, read on 2026-12-31, it has the same text as the test value in 62 of 62 uses. 55 uses are on `Get Answer`, and 7 are on `Get Multipage Child (by name)`. The operator is `Equal_To` or `Not_Equal_To`. So the rule test evaluates the condition when the two texts are the same. When they differ, the condition stays not evaluated (reading `GET_ANSWER`).
- This scheme uses no `Set Rate`, `Set Excess`, or `Send Email` action. Their parameter names need another scheme.

D2, deleted children under live rules: 1 condition on 1 rule. No action. So the list route can return a deleted condition.

Slice 3 found that Assist cannot find that condition. Nic saved `GET /rules?Schemes=76344` and `GET /rules?Schemes=71616` from dev on 2026-11-26.

- No condition, action, or parameter in either response has an audit field. The keys of a condition are `conditionId`, `conditionTypeId`, `conditionTypeName`, `operator`, `testValue`, and `parameters`. The keys of an action are `actionId`, `actionTypeId`, `actionTypeName`, and `parameters`. The keys of a parameter are `name`, `value`, and `parameterValueId`.
- This matches Core. The list item types have no audit field (`SchemeServe.RulesApi/Models/RuleCondition.cs:71-79`, `SchemeServe.RulesApi/Models/RuleAction.cs:47-55`). The child queries do not filter deleted rows (`SchemeServe.RulesApi/DAL/RulesDb.cs:209-228`, `:247-266`, `:280-288`).
- The 71616 response holds 1,003 rules and 2,071 conditions. Query C counts 2,070 live conditions. So the list returns the deleted condition, with no marker.
- Assist shows every condition in the list. The `NO_DELETED_MARKER` reading in `ss-assist-app/src/domain/rules/readings.ts` says so, and the Debug view lists it. [R9](/docs/core-issues/r9-rules-list-deleted-children.md) asks Core to leave deleted children out.

D3, conditions and actions for each live rule:

- 488 rules have 2 conditions and 1 action. 229 have 1 and 1. 187 have 3 and 1. Together these are 904 of 1,003 rules.
- The most conditions on one rule is 6. The most actions is 9.
- 1 rule has no condition and no action.

**Query E: ratings that a post cannot rebuild exactly.** Found by slice 15 Task 7, 2026-12-16. It must prove how many live ratings fail each limit of question 28. It gives counts only.

It reads the tables that `RA/DAL/RatingsDb.cs:220-300` reads. Check the column names against `RA/Models/Dbo.cs:13-100` before you run it. Run it as one statement.

```sql
SELECT 'Scheme, insurer, and risk group with more than one live rating' AS Finding, COUNT(*) AS Groups
FROM (
    SELECT SchemeId, InsurerId, RiskGroupId
    FROM dbo.RateTableCollections
    WHERE DeletedById = 0
    GROUP BY SchemeId, InsurerId, RiskGroupId
    HAVING COUNT(*) > 1
) dup
UNION ALL
SELECT 'Main flag does not match risk group 0', COUNT(*)
FROM dbo.RateTableCollections
WHERE DeletedById = 0
  AND MainRiskGroupsOnly <> CASE WHEN RiskGroupId = 0 THEN 1 ELSE 0 END
UNION ALL
SELECT 'Run index is not 0 to n-1 in table id order', COUNT(DISTINCT rt.RateTableCollectionId)
FROM (
    SELECT RateTableCollectionId, RunIndex,
           ROW_NUMBER() OVER (PARTITION BY RateTableCollectionId ORDER BY RunIndex, RateTableId) - 1 AS Expected
    FROM dbo.RateTables
) rt
JOIN dbo.RateTableCollections c
    ON c.RateTableCollectionId = rt.RateTableCollectionId AND c.DeletedById = 0
WHERE rt.RunIndex <> rt.Expected;
```

The first count gives groups, not ratings. The other two counts give ratings. Expect the first count to be above 0, because one rating for each record type is a usual setup. The third count finds gaps in `runIndex` only.

If all three counts are 0, the limits do not occur. Otherwise, Nic adds the scheme ids to find the schemes.
