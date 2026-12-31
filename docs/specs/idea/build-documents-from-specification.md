---
type: Guide
title: "Spec: Build the documents of a scheme from a specification"
description: Draft spec. Build the Statement of Fact and the Policy Schedule of a written specification as HTML templates, with the rules that produce them. Code writes the file from the question set, and the import writes it when the person approves.
tags: [spec, build, specification, documents, templates, rules, write]
timestamp: 2026-12-31T00:00:00Z
---

# Spec: Build the documents of a scheme from a specification

Status: draft for Nic, 2026-12-30. It has no slice number yet. [The plan](build-documents-from-specification-plan.md) has the tasks and their state.
Depends on: [Slice 11](../doing/slice-11-build-from-specification.md) for the question set. [Slice 18](../doing/slice-18-rules-from-specification.md), Task 9, for rules in the built bundle. [Slice 7](../doing/slice-7-scheme-export-import.md) for the import of templates.

- [Objective](#objective)
- [Is it simple?](#is-it-simple)
- [What exists](#what-exists)
- [Evidence](#evidence)
- [The design](#the-design)
- [Out of scope](#out-of-scope)
- [Success criteria](#success-criteria)
- [Risks](#risks)
- [Tasks](#tasks)
- [Decisions](#decisions)

## Objective

"Build from a specification" makes the question set today. Slice 18 adds rules, endorsements, and warnings.
This work adds two documents: the Statement of Fact and the Policy Schedule.
Nic can then run one specification through all of the parts, and say what is wrong with each part.

The users are the internal underwriters, such as James and Ben, and Nic.

## Is it simple?

Nic expects that most of it is simple through the API. That is correct for the write. Three points are not simple:

1. **The API accepts a template with faults.** A wrong system id prints an empty text or 0.00, with no error. A formula with wrong syntax stops the document, so no PDF comes.
2. **SchemeServe makes no document by itself for a referred quote.** The same is true for a premium of zero. A build with no ratings has a premium of zero.
3. **No API route gives a preview.** Only a document on a case proves the template.

## What exists

| Part | State |
|---|---|
| Upload, create, attach, and read-back of a template | Built. `createDocumentTemplate` and `attachTemplateFile` in `src/client/library.ts:393-416`, and `templatesStep` in `src/jobs/import/import-steps.ts:1011`. Nic imported a scheme with its templates on dev on 2026-12-01. |
| The template record of a bundle, with the file as base64 | Built. `src/domain/bundle/templates.ts`. |
| The match of a rule to a template by its document name | Built. `src/domain/rules/document-actions.ts` and `src/domain/bundle/mapping.ts`. |
| Templates and rules in a built bundle | Missing. `builtBundle` gives no templates and an empty list of rules. Slice 18 Task 9 adds the rules. |
| Code that writes the file of a template | Missing. This is the main work. |

## Evidence

Paths with `DTA` and `DA` are `SchemeServe.DocumentTemplatesApi` and `SchemeServe.DocumentsApi` in Core at `e08358c00`.
Core has no source for the token engine. It is in the package `admSchemeServeDBLib`. An agent read a decompiled copy of version `4.0.0-ci-2026-08-07.1` on 2026-12-30.
Core uses a later build, as [Rule Engine](../../rule-engine.md) says. The rows for the package name the class.
The agent also read the 180 templates in four exported bundles: 96 are QSD and 84 are PDF.

### The template

| Fact | Source |
|---|---|
| The types are PDF, DOC, DOCX, and QSD. | `DTA/Models/DocumentTemplate.cs:44-50` |
| Only a QSD file gets the values of the case. SchemeServe copies each other type as it is. | `DA/MessageHandlers/CreateDocumentMessageHandler.cs:68`, `:103` |
| A QSD file is HTML text. SchemeServe replaces its tokens, then converts the result to PDF. | The same file, and `SchemeServe.TemplateTransformApi/BLL/TemplateTransformer.cs:170` |
| The 96 real QSD files are parts of a page, with no `<html>` element. The converter adds the page and a SchemeServe style sheet. | `SchemeServe.HtmlToPdfApi/BLL/HtmlWrapper.cs:19`, exported bundles |
| The record has the scheme, the insurer (0 is any insurer), the name, the margins, page numbers, and "enabled". | `DTA/Models/DocumentTemplate.cs:60-102` |
| Core sends the title, the margins, the orientation, and the page numbers to the converter. It does not send a header, a footer, or a watermark image. | `DA/BLL/DocumentsService.cs:252-264` |

### When SchemeServe makes a document

| Fact | Source |
|---|---|
| A rule with the action `Generate Document` names the template by its name. The rule has the record type and the status. | `GenerateDocumentWrapper`, exported rules |
| A template can also have its own type and status for automatic generation. It holds one status only. | `DocumentTemplates.GetForAutoGeneration`, `DTA/Models/DocumentTemplate.cs:99-101` |
| Of the 96 real QSD templates, 25 have that setting. The property owners scheme uses rules only. | Exported bundles |
| No document comes when the case has a referral or no insurer, or a premium of zero that is not an adjustment. A scheme setting allows a premium of zero. | `Endorsement.ShouldGenerateDocuments`, `Endorsement.IsNonMtaZeroPremium` |
| The rules run first, and the documents come after them. So the document shows the endorsements that the same run added. | `Endorsement.SetStatus` |
| The action sends an email when the rule has no `SendEmail` value. | `GenerateDocumentWrapper.SendEmail` |
| A person can also add a document to a case, for each status. | `DocumentTemplates.GetForCaseNewDocumentList`, `DA/BLL/DocumentsService.cs:53` |

Decision: use rules. A rule can use one template at two statuses, and the rules view of Assist shows it.

### The tokens

In this table, `MP` is the system id of the property question, and `X` is another system id. The engine is `DocumentParser`, with `TemplateTools` and `AdmScriptCaller`.
The table is our reading of the code of the engine. No form is proved on dev until Task 1 of the plan has its result.

| Need | Syntax |
|---|---|
| A choice or a number | `##[X_Value]##` |
| Free text | `[X]`. A formula loses each word in brackets of the answer, because the engine reads its result again. |
| Money | `##[Policy_X_Cover].ToString("C2")##`. "C0" rounds the pence. By our reading, `Policy_` gives the value of the whole policy, also after an adjustment. Without it, an adjustment of a rated sum gives the change. |
| A percentage | `##[X_Value]##%` |
| A date | `##[X_DateValue].ToString("dd MMMM yyyy")##` |
| A tick box | `##IF([X_Value]='checked','Yes',[X_Value])##`. The token test does not have it, because the test scheme has no tick box. |
| A term choice, a client name, and a client phone number | `[X]`. The token test does not have a term choice. |
| A contact name | One formula for each of `Title`, `Firstname`, and `Surname`, as for an address |
| A part of an address | `##[X_Postcode_Value]##`, and the same for `AddressLine1`, `AddressLine2`, `TownCity`, and `County` |
| A block for each property | `[GroupBy Field="MP"]` ... `[/GroupBy]`, with `##[MP_RowNumber]##` and `[MP_X]` inside |
| A normal table, such as the claims | `[X]` writes the full table with its headings. `GroupBy` also works. |
| A condition on a value | `##IF([X_Value]='Yes','Insured','Not insured')##` |
| A condition on a row | `style="display:##IF([X_Value]='','none','')##"` on the element |
| Premium of this record | `##[TotalPremiumNet_Result].ToString("C2")##`, and the same for `IPT`, `PolicyFee`, and `TotalPremium`. The commission is `£[TotalCommission_1]`. `[TotalPremium]` and `[Commission]` give the whole policy. |
| Endorsements | `[Underwriting.Memorandum.Policy]` for the policy. `[Underwriting.Memorandum.MP]` in the block for one property. |
| Insurer and broker account | `[InsurerFullName]`, `##[Agent.Name]##`, `##[Agent.AccountRef]##`. When a question asks for the broker name or the broker reference, the documents print the answer, and the fact of the account is off. |
| Policy | `[PolicyReference]`, `[SchemeName]`, `[ExpiryDate]`, `[CurrentDate]`, `##[Record.Type]##`, `##[Record.Status]##` |
| Start of the term | `##[Policy.InceptionDate].ToString("dd MMMM yyyy")##`. `[InceptionDate]` is the date of the record, so on an adjustment it is the date of the change. |

Limits that the writer must obey:

- A formula must be on one line. The pattern for `##` does not match a line break.
- In a block, the engine finds a column name with one underscore in it, and not with two. Code refuses such a column.
- The endorsements of one property need a multi-page question with a key column. Slice 11 gives it one.
- Text from the specification can hold `[` or `##`. Code writes these characters as HTML entities, so that the engine does not read them.
- In a block, the engine reads the result again in each case. So an answer such as "Keys at [front desk]" loses the words in brackets.
- A name that starts with `Policy_`, `Case_`, `MtaDiff_`, `PreviousAnswer_`, or `RiskGroup_` has another meaning in a formula. Code refuses it.
- A money question whose system id has `Policy_` in it has no safe token. Code refuses it. A system id that has the form of a claim excess, such as `Excess_1_`, is refused too.
- `DisplayIf` exists in the engine, but no real template uses it. The engine runs it before the property blocks. Do not use it.
- The engine also obeys `GroupBy` and `DisplayIf` in angle brackets. Assist writes none, and the check refuses a file that has one.
- `[Net_<risk group id>_Result]` needs an id that Publish creates after the template step. Do not use it.

The house rule is to put `GroupBy` around a complete table, because the editor of SchemeServe can move a marker that is between rows.
One real scheme has `<groupby field="MP">` around one table row. So the engine allows a row for each property, but the editor is a risk.

## The design

### Load

The input is the accepted question set of the build, the endorsements of slice 18, and the document sections of the specification.
In the test specification, these are sections 9 to 11. The build needs no new read from SchemeServe.

### Act

Code writes both documents. It uses one standard layout for each, with the house rules for titles and blocks.

| Part | Made by |
|---|---|
| Statement of Fact: a table for each page of the question set, with one row for each question | Code. The label is the text of the question. A row with no answer hides itself. |
| Statement of Fact and schedule: the block for each property | Code, from the columns of the property question |
| Schedule: heading, insured, broker, period, premium, and endorsements | Code, with standard tokens |
| Schedule: covers | Code, from the cover questions that the listed items name |
| Schedule: limits | Code proposes the standard limit of each cover, with the words of the specification. The person uses or changes it. The document says "Wording needed" until then. |
| Schedule: special excesses | A person writes them. The specification names them and gives no values. |
| Standard excesses | Code. It copies the table of the specification as static text. |
| A listed item that code cannot match, such as "Material disclosures" | The person picks the question from a list in the review. Code puts the likely questions first. |
| Notices and legal text | The specification or a person. The model never writes it. |

Code leaves out the calculation pages, questions that never show, helper columns, and questions with `excludeOnDocuments`.
Each item that sections 9 to 11 ask for gets a state: built, needs a decision, or not built with a reason. The counts add up, as in slice 18.
The number of matches that are not certain is a count of its own, because "built" alone looks better than it is.
Each text of these sections gives at least one item, so no text disappears.

**Format.** The file is QSD, so it is plain UTF-8 text. The browser writes it, and it needs no new dependency. A DOCX file cannot show an answer, so it is not an option.

**The check.** Code reads its own file again before the proposal is ready:

1. Each token is in the closed list of the writer, and each system id is in the question set.
2. The suffix agrees with the type of the question.
3. Each `##` and each `GroupBy` has its pair, and each formula is on one line.

**The rules.** Code adds rules with the action `Generate Document`. Each rule is for any insurer and has record type `All`. `SendEmail` is always a set value.

| Document | Status |
|---|---|
| Statement of Fact | `Quotation`, and `On Cover` |
| Policy Schedule | `On Cover`. Record type `All` includes adjustments and renewals. |

These are the defaults when the specification does not say when. Code reads the statuses from the specification first.
When code does not understand all of the text, such as "never at quote", it uses the default and asks the person to decide.
A rule sends no email. In the engine, an email of another rule at the same status can have these documents too.
The person can choose other statuses, or one record type. A document with no status has no rule, and a person adds it to a case by hand.
The condition of each rule is `Always Run`. The rules come after the other rules of the bundle.

### Review

The review has a "Documents" part with two entries. Each entry shows:

- The preview, with two made-up properties and made-up answers. The mark "Made-up answers" is always on it.
- A download of the file.
- Each match that is not certain, with a way to say that it is correct or to change it.
- The questions that Assist chose as covers, and each section that the build cannot fill. The person can add a question or leave one out.
- The list of the items with their states, and each notice with the mark "Wording needed".

The person can change the name, a label, and a notice. The person can leave out a row or a document.
The page shows no token and no system id, so the source text is only in the download.
The security policy of the page refuses the styles in the file (`style-src 'self'` in `src/worker/headers.ts`). So React draws the preview from the same layout data as the file.
A test fills the tokens of the file and compares its text with the preview. The preview does not prove the page breaks or the engine.

### Apply

The templates and their rules go in the built bundle. The import shows the exact change and writes it after one `Confirm`.
The order of the import stays as it is: lookups, endorsements, templates, question set, then rules (`src/domain/bundle/batch.ts:10`).

- The template needs the scheme first, and its insurer when it is not 0. Core does not check the system ids in the file.
- The rule needs the template first, because it names the template.
- The insurer must be on the scheme before a quote can produce a document.
- The two files have no id that only Publish gives. They print questions by system id, and a new scheme keeps each system id. So the templates can come before Publish.
- A token with a risk group id cannot work in this order, because Publish creates that id after the template step. The writer has no such token, and the check of the file refuses it.

The answer 202 of `:uploaddocument` is not a problem. Core moves the file and updates the record before it answers (`DTA/BLL/DocumentTemplateService.cs:189-253`).
Only the first upload to FileUploadsApi is asynchronous. The import already uploads first, and then reads back that the file is in storage.

### Core requests

- No open Core request blocks this work. R3 is done in Core, so a rule can be for any insurer.
- [R2](../../core-issues/r2-rule-patch-skips-row.md) means that Assist cannot delete a wrong rule. The review before `Confirm` is the protection.
- R5 is the request to generate documents after a person clears a referral. It has no page yet. It affects each referred quote.

## Out of scope

- Quote summary, debit note or invoice, renewal invitation, and cancellation confirmation.
- The bordereau.
- Emails to the broker or the client, logos, and the style of one client.
- A change to a template on a scheme that exists.
- The wording of a policy, a notice, or an endorsement.

## Success criteria

1. Nic builds the test specification and sees both documents in the review, with no work in the admin screens.
2. Each item of sections 9 to 11 for these two documents has a state, and the counts add up.
3. The preview shows two properties, and each one has the 13 listed fields or a reason for a missing field.
4. After the import on dev, Nic adds each document to a case. The PDF shows the answers of that case, with no token and no wrong 0.00.
5. The schedule shows a policy endorsement one time, and an endorsement of one property only at that property.
6. With a premium above zero and no referral, a quote produces the Statement of Fact by itself. Cover produces both documents.
7. An adjustment on cover gives a new schedule with the new sums insured.

**How Nic tests.** Add the document to a case by hand first. This works with no ratings and on a referred case.
For criterion 6, add one simple rating by hand, or allow a premium of zero on the test scheme.

## Risks

| Risk | Impact | Action |
|---|---|---|
| The engine on dev is not the same as the copy that the agent read. | High | Task 1 tests each token form on dev before the writer. |
| A wrong name prints an empty text, and nobody sees it. | High | The check of the file refuses each unknown name. |
| Nic tests with no ratings and gets no document. | High | The review and the import result say why, and how to add a document by hand. |
| The premium on an adjustment is the change and not the full premium. | Medium | Task 1 reads an adjustment. The label then says which one it is. |
| A notice with no wording goes to a client. | High | The mark is in the document text and in the import proposal. |
| A person opens the template in the editor, and the editor moves a marker. | Medium | Put `GroupBy` around a complete table. Task 1 opens and saves the file one time. |

## Tasks

The size is S (less than one session), M (one session), or L (more than one session).

| Order | Task | Size |
|---|---|---|
| 1 | Write one small QSD file by hand with each token form. Nic adds it to a scheme on dev and makes the PDF for a quote and an adjustment. | S |
| 2 | The layout data, the QSD writer, and the check of the file. | M |
| 3 | The Statement of Fact from the question set. | M |
| 4 | The Policy Schedule, with covers, excesses, premium, and endorsements. | M |
| 5 | The items of the document sections: the match in code, and the states. | M |
| 6 | The review, the preview, and the changes of the person. | M |
| 7 | Templates and document rules in the built bundle, and the import proposal. It needs slice 18 Task 9. | M |
| 8 | Nic tests on dev. Then update the docs and [the brief](../../rewrite-brief.md). | S |

The total is six M and two S, about half of slice 18 by the number of tasks. Tasks 2 to 6 do not need slice 18 Task 9.
Task 5 can come last, because code can build both documents without it.

## Decisions

Each of these is decided by the manager (2026-12-30), and Nic can change it.

1. A document with "Wording needed" can go in the import. The mark prints in the document, and the import proposal names each notice with no wording.
2. The Statement of Fact shows one block for each property, not one row. The specification asks for a row, but 13 columns are too narrow on a page.
3. A document rule sends no email.

Nic gave this rule on 2026-12-31: Assist uses a sensible default, and the person can change it. The manager applied it to these points. Nic did not answer them himself.

4. The Statement of Fact has no referral notes by default, because the client gets this document and the notes are internal. A switch in the layout data puts them in. Assist lists the item as not built, with the reason "off", until a person switches it on.
5. The Policy Schedule has no commission by default, for the same reason. The specification asks for it "if shown". The manager decided this on 2026-12-31. The review has a switch.
6. Task 5 makes no model call (the manager, 2026-12-31). In the test specification, code finds no match for 1 of the 63 items, and that does not justify a call. The person picks the question from a list in the review, and code puts the likely ones first. Look at this again when a second specification has many items with no match.
7. The question of a warning is a prompt for the broker, so the Statement of Fact does not print it by default (the manager, 2026-12-31). One switch prints all of them. In a table question, the column has `excludeOnDocuments`, because SchemeServe prints such a table as a whole.
8. The cover summary has one line that points to the property schedule, when each property has its own covers (the manager, 2026-12-31).
9. The documents keep "Cover starts" and the policy start date of the questions. They can be different after an adjustment (the manager, 2026-12-31).
