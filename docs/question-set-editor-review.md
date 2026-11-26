---
type: Reference
title: Question Set Editor Review
description: A read-only review of the Mono question set editor, with a borrow, adapt, or leave-out recommendation for each feature, and the full contract of its main risk group insurer edit in Mono and Core.
tags: [reference, api, slice-2]
timestamp: 2026-11-26T00:00:00Z
---

# Question Set Editor Review

- [Summary](#summary)
- [Sources](#sources)
- [Question search](#question-search)
- [Main risk group insurer](#main-risk-group-insurer)
- [Page list, Edit pages, and Edit risk groups](#page-list-edit-pages-and-edit-risk-groups)
- [Question rows](#question-rows)
- [Drag to reorder](#drag-to-reorder)
- [Version choice and Compare](#version-choice-and-compare)
- [Code view](#code-view)
- [Get quote](#get-quote)
- [Other features seen](#other-features-seen)
- [Open questions for Nic](#open-questions-for-nic)

Plan task: [Slice 2, Task 14](specs/doing/slice-2-scheme-edit-plan.md). The review changed no file in the Mono repo or in Core. It copies no code.

## Summary

| Feature | Recommendation | Where it fits in Assist |
|---|---|---|
| Question search | **Adapt.** Same match rule, for navigation in the question-set tree only. | Slice 2 or a small later task. Proposals keep exact, case-sensitive names. |
| Main risk group insurer | **Borrow the design.** Pick from the scheme's insurers by name. Write `defaultInsurer` in the set. Save, then Publish writes the record. | A new operation in the panel-of-insurers slice. Needs Publish, which slice 2 adds. |
| Page list with Edit pages and Edit risk groups | **Leave out** the edit modes. **Adapt** a read-only risk group list. | Part 1 of the open-scheme view. |
| Question rows | **Borrow** the copy button and the icons for required, triggers, and links. **Adapt** the form name of a column. | The question-set tree. |
| Drag to reorder | **Leave out.** | Not a load-act-apply task. A "move question" operation can come later. |
| Version choice with Compare | **Adapt.** Compare as a diff of two versions. Leave out "revert". | Part 1 context. The diff of a proposal already exists. |
| Code view | **Leave out** the editor. **Adapt** only as a read-only debug view. | Debug mode. |
| Get quote | **Borrow.** One link that opens a new quote for the scheme. | After Publish. |

The editor solves the insurer edit with one design decision: it never calls the risk group API. It puts the insurer id on the group in the question set, and Publish writes the record with Core's own service permission. The experiment did not know this path, so it could not confirm that a save changes an existing group.

## Sources

- Mono: `../SchemeServe.Frontend.Mono` at `9ac8b7d6f`. Paths below start at `apps/questionseteditor/src/` unless they name another folder. `QSE` is that folder.
- Core: `../SchemeServe.Core` at `247c7db46`. `QSA` is `SchemeServe.QuestionSetsApi`. `SER` is `QSA/BLL/QuestionSetSerializerService.cs`. `QSD` is `QSA/DAL/QuestionSetsData.cs`. These match [Core Contract Questions](/docs/core-contract-questions.md).
- Routes: `libs/xhr/endpoints.js` in Mono maps the names that the editor uses to Core routes.

| Mono name | Core route | Mono line |
|---|---|---|
| `SCHEME_QUESTION_SETS` | `GET` and `POST questionsets/scheme/{schemeId}` | `endpoints.js:52` |
| `SCHEME_QUESTION_SET_FILE` | `GET questionsets/scheme/{schemeId}/{file}` | `endpoints.js:43` |
| `SCHEME_QUESTION_SET` | `GET questionsets/{questionSetId}` | `endpoints.js:49` |
| `SCHEME_QUESTION_SET_PUBLISH` | `POST questionsets/scheme/{schemeId}:publish` | `endpoints.js:46` |
| `INSURERS` | `GET insurers/` | `endpoints.js:119` |
| `INTERFACE_ACCESS` | `POST interfaceaccess/access`, with refresh and release | `endpoints.js:122-124` |

## Question search

### What it does

The page header has a search box with the placeholder "Search for a question..." (`QSE/App/App.jsx:755-765`, text in `apps/questionseteditor/locales/en/questionseteditor.json:444`). A non-empty term switches the view to the page editor and filters it (`App.jsx:377-390`). Clear returns to the earlier view (`App.jsx:395-399`).

### How it matches

The matcher is `searchQuestions` (`QSE/utils/index.jsx:1536-1625`).

- The match is a substring match. Both sides go to lower case, so case has no effect.
- It tests three fields of each question: `controlType`, `formName`, and `text`.
- It tests the same three fields of each column. For a column form name, it also tests the full name `<question>_<column>` (`utils/index.jsx:1583-1596`, prefix rule at `utils/index.jsx:113-114`).
- It searches every page in the set, which includes the calculation page.
- It does not search page titles, options, help text, info text, triggers, validators, or risk groups.
- The term is not trimmed. A single space matches every text that holds a space.
- It records which fields matched (`matchedProperties`), but no component reads that list.
- `controlType` is the raw Core value, for example `DropDown`, not a display label.

### How it shows results

- The page editor gets only the pages that hold a match, and each page holds only its matching questions (`QSE/components/PageEditor/PageEditor.jsx:337-347`).
- A question that does not match but has a matching column stays, with only the matching columns.
- Pages and questions open in full (`PageCards/PageFullCard/index.jsx:283`, `Questions/Question/index.jsx:355`).
- The question text shows as plain text with the HTML tags removed (`QuestionCards/QuestionFullCard/index.jsx:77-80`). The match is not marked.
- The side bar, the edit buttons, the version choice, and Compare are locked while a term is present (`components/SideBar/SideBar.jsx:188-190`, `App.jsx:602`, `:784`, `:893`).

### Recommendation: adapt

Assist's question-set tree has no search today (`ss-assist-app/src/ui/QuestionSetTree.tsx`). Large sets make the tree hard to scan, so a filter helps Nic check a proposal's context.

Use the same rule in the tree:

1. Case-insensitive substring match on text, form name, and control type.
2. For a column, also match the full name `<question>_<column>`.
3. Match the plain text that the tree already shows (`plainText`), and match both the raw control type and the label from `controlTypeLabel`.
4. Trim the term. Keep pages and parent questions of a match, so the tree keeps its shape.
5. Show which field matched. The editor computes this but does not show it.

Do not use this rule in proposals or checks. A proposal names a question by its exact form name, because Core compares names with the default ordinal comparer (`ss-assist-app/src/domain/question-set/names.ts:6-8`). A loose match there could point a change at the wrong question. Search stays a navigation aid in the Load step. It never selects a target for Act.

## Main risk group insurer

### What the editor edits

The edit is in the General tab of the Edit risk group dialog (`QSE/components/RiskGroupEditor/RiskGroups/EditRiskGroupModal/GeneralTab/GeneralTab.jsx`).

| Field | Control | Main group | Line |
|---|---|---|---|
| `name` | Text | Locked | `GeneralTab.jsx:41-61` |
| `reportName` | Text | Locked | `GeneralTab.jsx:62-80` |
| `defaultInsurer` | Select, clearable | **Editable** | `GeneralTab.jsx:81-111` |
| `colour` | Colour picker | Editable | `GeneralTab.jsx:113-158` |
| `isAddOn` | Check box | Editable | `GeneralTab.jsx:162-173` |
| `reportName_Active` | Check box, "include items on bordereaux" | Editable | `GeneralTab.jsx:177-188` |
| `reportName_AsTotal` | Check box, "include totals on bordereaux" | Editable | `GeneralTab.jsx:192-203` |

For the Main group, the insurer is the only business field that the person can change.

The editor does not edit `insurerValues` on any modifier. No file in the editor names that field. When the dialog opens, it rebuilds each modifier from a fixed list of fields: `cancellationCalculation`, `formName`, `id`, `isFee`, `isRate`, `text`, and `type` (`EditRiskGroupModal/index.jsx:79-98`). So a group that the person edits loses its modifiers' `insurerValues`. A group that the person does not open keeps them. This side effect avoids a Core save defect, because a modifier with `insurerValues` makes the save fail (`SER:1385-1386`, see [Core Contract Questions](/docs/core-contract-questions.md) item 6). The code does not say whether this is intended.

### How it presents the choice of insurer

1. On load, the editor reads `GET insurers/?schemes={schemeId}` (`QSE/App/index.tsx:203-219`). It reads the scheme's insurers only, not every insurer on the site.
2. Each option has the label `name` and the value `insurerId` (`GeneralTab.jsx:22-29`).
3. The select shows the option whose value equals the group's `defaultInsurer` (`GeneralTab.jsx:105-109`).
4. Clear sets `defaultInsurer` to `undefined` (`GeneralTab.jsx:96-100`). The JSON body then has no field, and Core reads 0, which means no insurer (`QSA/Models/QuestionSets/RiskGroup.cs:20`).
5. The check is only "must be a number" (`QSE/validations/riskgroup/index.ts:27`). Nothing checks that the id is on the scheme.

Two limits:

- The insurer read sends no page size and does not set `fetchAll`, unlike the document and lookup reads (`App/index.tsx:179`, `:225`). Core's default page size is 20 (`SchemeServe.Libs/SchemeServe.Core.Data/DataStructures/PageOptions.cs:26`, `:38`). A scheme with more than 20 insurers shows a short list.
- A group whose insurer is not in the list shows an empty select. If the person does not touch it, the old id stays in the set. The experiment saw such groups on dev.

### Which API calls save it

Confirm in the dialog changes only the editor's store (`RiskGroupEditor/index.jsx:175-238`, reducer at `QSE/reducers/dataReducers/index.js:432-442`). No API call happens until Save.

1. **Save.** `apiSave` refuses a set with no group named `Main` (`QSE/components/SaveControls/index.jsx:266-273`). It then sends the whole set to `POST questionsets/scheme/{schemeId}` (`SaveControls/index.jsx:276-280`). `getSaveReadyScheme` builds the body. For each group it removes `id`, `isDirty`, and `taxes`, sets `position` to the list order, and adds the group suffix to each modifier form name (`QSE/utils/index.jsx:888-910`). `defaultInsurer` passes through as it is.
2. **Read-back.** After a save, the editor reads the latest saved set and the version list again (`SaveControls/index.jsx:298-311`).
3. **Publish.** A separate button, with a confirmation dialog, sends `POST questionsets/scheme/{schemeId}:publish`, with `questionSetId` or `questionSetFileName` as the query (`SaveControls/index.jsx:413-427`). Then it reads the set again.

The editor never calls `POST /riskgroups` or `PATCH /riskgroups/{id}`.

### The Core contract

**Save.** Route `POST questionsets/scheme/{id}/`, `CreateAuthorise` (`QSA/Controllers/QuestionSetsController.cs:164-167`). The model field is `RiskGroup.DefaultInsurer`, an `int` (`QSA/Models/QuestionSets/RiskGroup.cs:20`). The save writes it as the `DefaultInsurer` attribute of the `RiskGroup` element in the template XML (`SER:1330`). The save does not touch the risk group record. It adds a `Main` group when the set has none (`SER:1397-1400`).

**Read.** The parser reads `DefaultInsurer` from the XML, with 0 as the default (`QSA/Models/SchemeServeObjects/TemplateParser.cs:153`). The read then matches each group to a record by name. It takes the id and the three report fields from the record, but it keeps `DefaultInsurer` from the XML (`SER:159-195`, override at `SER:175-182`). So a saved set shows the new insurer at once, before Publish. The read returns groups only to a master user of the owning account (`SER:144-153`).

**Publish.** Route `POST questionsets/scheme/{id}:publish`, `UpdateAuthorise` (`QSA/Controllers/QuestionSetsController.cs:192-196`). `PublishTemplateToDatabase` does this (`QSD:467-549`):

1. It reads the scheme's risk group records (`QSD:471`).
2. For each group in the set, it finds a record with the same `Name` (`QSD:478`).
3. If one exists, it builds a patch with a `replace` for each field that differs, which includes `/defaultInsurer` (`QSD:906-909`), and sends `PATCH /riskgroups/{id}` (`QSD:484-485`).
4. If none exists, it posts a new record that carries `DefaultInsurer` (`QSD:491-492`, model at `QSD:914-928`).
5. It deletes every record, except `Main`, that the set does not name (`QSD:525-531`).

The patch does not include `reportName_AsTotal` (`QSD:872-912`). The post does (`QSD:922`).

**The risk group API.** `POST /riskgroups`, `PATCH /riskgroups/{id}`, and `DELETE /riskgroups/{id}` are `ServiceAuthorise` (`SchemeServe.RiskGroupsApi/Controllers/RiskGroupsController.cs:157-177`). `Administrators` has only read on the risk group routes (`SchemeServe.BaseApi/PermissionsJson/Administrators.json:1224-1236`). The record model has `DefaultInsurer` as an `int` (`SchemeServe.RiskGroupsApi/Models/RiskGroup.cs:19`). The API does not check the id against the scheme's insurers. `GET /riskgroups?insurers=` filters on `DefaultInsurer` (`SchemeServe.RiskGroupsApi/DAL/RiskGroupDb.cs:162`).

**Why Publish can write and the person cannot.** Publish calls the risk group API through `user.Router`. The question sets API adds its own system permissions to the token of that call (`SchemeServe.BaseApi/Models/LoggedInUser.cs:262-266`). Those permissions include post, patch, and delete on risk groups (`QSA/Startup.cs:53-65`). So the person's token reaches Publish, and Publish writes the record with the API's service claim.

No Core code outside the question sets API and the risk group API reads `DefaultInsurer`. The quote path that uses it is outside Core.

### Why it works where the experiment struggled

The experiment's notes show four problems. The editor's code answers each one.

| Experiment problem | What the editor does | Evidence |
|---|---|---|
| Two shapes: `POST /riskgroups` and `riskGroups[]` in the save. Which one writes? | It uses only the set save and Publish. | `SaveControls/index.jsx:276-280`, `:419-425`. Core: `QSD:467-531`. |
| Does the save change `defaultInsurer` on a group that exists? | The save writes the XML. The read shows it. Publish patches the record. | `SER:1330`, `TemplateParser.cs:153`, `QSD:906-909`. |
| The insurer id is environment-specific, so the model must not choose it. | The person picks a name from the scheme's list. The value is the id from the same list. | `GeneralTab.jsx:22-29`. |
| The default `Main` group has `defaultInsurer` 0. | Clear sends no value, so Core stores 0. The select shows nothing for 0. | `GeneralTab.jsx:96-100`, `RiskGroup.cs:20`. |

The editor also keeps two guards that matter for Publish. It locks the name of `Main`, because a rename posts a new group and Publish never deletes `Main` (`QSD:525-531`). It refuses a save with no `Main` group.

### What Assist would need

Design, in Assist's own terms. This is not slice 2 scope. The spec puts risk groups out of scope ([Slice 2 spec](specs/doing/slice-2-scheme-edit.md), "Objective").

1. **Load.** Read every page of `GET /insurers?schemes={schemeId}`, with the page size and `totalItemCount`. Keep `insurerId` and `name` in memory. If the list is short or not read, block the operation and say why. Do not show a short list as complete.
2. **Act.** Add an operation, for example `risk-group.set-insurer`, with `riskGroup` (the exact name) and `insurerId`. The model may give an insurer name from the request. Code resolves the name against the loaded list, the same as the lookup rule in the slice 2 spec. The model never gives an id. No match or more than one match blocks the proposal until the person picks.
3. **Checks.**
   - The group exists in the set.
   - The id is in the scheme's insurer list.
   - The change does not rename `Main`.
   - Each modifier has no `insurerValues`, which the slice 2 check `modifier-insurer-values` already covers.
   - Warn when another group holds an insurer that is not on the scheme.
4. **Apply.** Show the before and after insurer names, from the set and the list, never from model text. Step 1 saves the set. Step 2 publishes. The person can leave out Publish, but the proposal must then say that the record, and so the quote, keeps the old insurer until a Publish. Assist uses only the two write routes that slice 2 adds. It needs no new route in `WRITE_ROUTES`.
5. **Read-back.** After the save, check `defaultInsurer` on the group in the saved set. After Publish, read `GET /riskgroups/scheme/{schemeId}` and check the record's `defaultInsurer`. `Administrators` may read that route.

This operation is also the "risk group default insurer" row of the panel of insurers ([Rewrite Brief](/docs/rewrite-brief.md), "The panel of insurers"). That row says "to be confirmed". This review confirms it: the write is through the set save, and the record changes on Publish. Feature 1 there, "add an insurer across schemes", can reuse the same operation and checks for each scheme.

## Page list, Edit pages, and Edit risk groups

### What it does

The side bar lists pages in three groups: quotation, post-quotation, and additional (`QSE/components/SideBar/SideBar.jsx`). Two buttons below the list switch the main area to the page editor or the risk group editor (`SideBar.jsx:363-387`, `:389-400`). The page editor adds, edits, and deletes pages and their triggers. The risk group editor adds, clones, edits, deletes, and reorders groups (`RiskGroupEditor/index.jsx:42-272`). A delete of a group that questions still use first asks for a replacement group (`RiskGroupEditor/index.jsx:105-125`).

### Recommendation: leave out the edit modes, adapt a risk group list

Assist does not edit through forms. A person describes a change, and a proposal carries it. The edit modes have no place in that loop.

A read-only list of risk groups is useful in part 1 of the open-scheme view. Show each group's name, its insurer name, its add-on flag, and its modifier count. Mark a group whose insurer is not on the scheme. This gives the context for the insurer operation above. The "questions that use this group" lookup is a useful design for a later warn check before a group delete.

## Question rows

### What it does

Each question row shows the text, the control type, and the system id with a copy button (`QuestionCards/QuestionFullCard/index.jsx:74-100`). The system id is the form name, or `<parent>_<column>` for a column (`QSE/utils/index.jsx:1830-1847`). The row has icons with tool tips (`QuestionCards/QuestionCardTooltips/index.jsx`):

| Icon meaning | Line |
|---|---|
| Required | `:167` |
| Read only | `:151` |
| Has help text | `:33` |
| Has validators | `:81` |
| Has triggers (this question shows or hides on a rule) | `:65` |
| Has a hidden trigger | `:49` |
| Used in another question's trigger (the link icon) | `:200` |
| Is a charge source | `:97` |
| Key, sum, and matrix flags of a column | `:113-199` |

### Recommendation: borrow, and adapt the column name

Assist's tree shows text, form name, and type (`ss-assist-app/src/ui/QuestionSetTree.tsx:23-46`). It has no copy button and no icons.

- **Borrow the copy button.** Nic types form names in requests. A copy removes typing errors.
- **Adapt the column name.** Show and copy the full name `<question>_<column>`, because triggers and the name index use that name.
- **Borrow three icons:** required, has triggers, and used in a trigger. The last one matters most for Assist, because `remove-question` has side effects on triggers and validators. Add "has validators" too. Compute each from the set in the domain layer, the same way the checks read triggers. Leave out the column flags and the charge icon for now.

## Drag to reorder

### What it does

Questions move by drag within a page, between pages, and inside a table or multi-page question (`QSE/components/MainEditor/index.jsx:229-260`, `:406-430`, list at `MainEditor/MainEditor.jsx:139-145`). Risk groups and charges also reorder by drag.

### Recommendation: leave out

A drag is a direct edit. Assist applies only a confirmed proposal. A move, if Nic needs it, is a later operation, for example `move-question` with `formName`, `page`, and `after`. It would reuse the `after` rule of `add-question`.

## Version choice and Compare

### What it does

- A select in the header lists the saved versions, newest first, from `GET questionsets/scheme/{schemeId}` (`App/index.tsx:276-295`). The label is the user and the time, or "Latest" for `qbuilding.xml` (`QSE/utils/index.jsx:535-555`). A green dot marks a published version (`App.jsx:499-518`).
- A switch with unsaved changes asks first (`App.jsx:351-358`).
- Compare opens a second select and a line diff of two versions (`App.jsx:887-911`). The diff is of a formatted JSON form of the pages and risk groups (`ComparisonEditor/SourceComparison/index.jsx:14`, `:284-305`). Large hunks split into parts of 250 lines (`SourceComparison/diffUtils.js:6-69`). The visual compare says "not supported" (`ComparisonEditor/VisualComparison/index.jsx`).
- In Compare, a button makes the other version the working copy (`App.jsx:842-877`). The person must then save it.

### Recommendation: adapt

Assist already lets Nic choose the saved or the published set. A compare of two versions helps after a Confirm, and when Nic asks what changed since the last publish.

- Adapt Compare as a read-only, structured diff by page and question, not a JSON line diff. Assist's proposal diff is already structured, so the same diff code can compare two versions.
- Borrow the published mark on each version.
- Leave out "revert to this version". It is a write that no proposal carries. It could be a later operation with its own Confirm.

## Code view

### What it does

Two buttons switch between the visual view and a JSON editor of the set (`App.jsx:586-660`, editor in `QSE/components/SourceEditor/index.jsx`). The person can edit the JSON. Save then checks it against the editor's schema and sends it (`SaveControls/index.jsx:381-405`).

### Recommendation: leave out, with one exception

A JSON edit bypasses the operations and the checks. Assist must not offer it. A read-only JSON view of the loaded set, in debug mode only, helps when a check result looks wrong. Assist's debug mode is the right place for it.

## Get quote

### What it does

The save bar has a "Get quote" button. It opens `/getquote/questions.aspx?SchemeId={schemeId}&NewClient=true` in a new tab (`App.jsx:1000-1013`). It makes no API call.

### Recommendation: borrow

After Publish, a link to a new quote lets Nic test the change at once. Build the link from the active environment's site host, never from a typed value. Show it only after Publish, because a quote uses the published set. Show it only on dev, labs, and beta, because Assist makes no change on live.

## Other features seen

| Feature | What it does | Recommendation |
|---|---|---|
| Edit lock | The editor takes a lock through `POST interfaceaccess/access` and checks it every 10 seconds. It refreshes the lock when less than 30 seconds remain (`App/index.tsx:297-328`, `:380-395`). A 423 status shows "This question set is currently being edited" (`App.jsx:572-575`). | **Open question.** Core's save has no concurrency token, so the last save wins. Assist could read the lock state before Confirm and block when another person holds it. |
| Lookup id warning | On load, it warns about lookup ids that are not in the data lookup list (`App.jsx:520-525`, `:955-975`). | Already planned. The slice 2 lookup design checks `fileLookup` against the full list. |
| Bulk add, import, export | Many questions at once, and file import and export. | Leave out. Assist proposes one change for each request in slice 2. |
| Tax and policy fee | Dialogs that change the calculation page. | Leave out for now. |
| Unsaved-change guard | A warning before the page closes with unsaved changes (`App.jsx:404-417`). | Not needed. Assist holds no unsaved edits. |

## Open questions for Nic

1. **Insurer operation slice.** Should `risk-group.set-insurer` come with the panel-of-insurers slice, or earlier as a small slice after slice 2?
2. **Publish for an insurer change.** The record, and so the quote, changes only on Publish. Should Assist make Publish required for this operation, or keep it optional with a clear warning?
3. **Who reads `DefaultInsurer` at quote time?** No Core code reads it outside the question sets and risk group APIs. Which system reads it: the record, or the template XML? The answer decides whether the saved set alone has any effect.
4. **Edit lock.** Should Assist read the `interfaceaccess` lock before Confirm, so it does not overwrite a person who has the editor open? That route is not yet in Assist's allowlist.
5. **Modifier insurer values.** The editor drops `insurerValues` from a group that the person edits. Was that intended in Mono, or a gap? Assist's check fails such a set today. Should Assist offer a proposal that removes them, so the save can work?
6. **Search scope.** Should the tree search also match page titles and options? The editor does not, but an underwriter may search by an option value.
