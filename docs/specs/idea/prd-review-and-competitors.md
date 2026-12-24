---
type: Reference
title: PRD Review and Competitors
description: Draft. A review of the PRD "AI Submission Intake & Quotation Data Ingestion", Heron Data in depth, an assessment of "Heron first" for slice 5, Nic's direction for slice 5, and suggestions mapped to the slices of the build. Other vendors are in the Competitors Appendix.
tags: [reference, idea, ingestion, slice-5, competitors]
timestamp: 2026-11-27T00:00:00Z
---

# PRD Review and Competitors

Status: draft. Nic asked for this review on 2026-11-27. Nic keeps it in draft while the team collects more context. Nothing here is planned yet. Do not change the rules, the brief, or the slice 5 spec from this document until Nic approves.

- [Summary](#summary)
- [Direction for slice 5](#direction-for-slice-5)
- [PRD analysis](#prd-analysis)
- [Heron Data](#heron-data)
- [Heron first](#heron-first)
- [Suggestions mapped to slices](#suggestions-mapped-to-slices)
- [Open questions](#open-questions)
- [Sources](#sources)

Inputs:

- The PRD: `inputs/assist-prd.pdf`, 7 pages, title "AI Submission Intake & Quotation Data Ingestion (WIP)", exported on 2026-11-27.
- The Slack DM from the PM on the parent Favro card, as Nic gave it in the task.
- The build state: [Rewrite Brief](../../rewrite-brief.md), the specs in `done/`, `doing/`, and `idea/`, [Core Requests](../../core-issues/README.md), and `design/README.md`.
- Web research on 2026-11-27. A small model summarised each page. Check a quotation against its page before you publish it.

Data rules that this document follows: it names no customer from the PRD and no person. It describes customers by count and by kind.
One exception: the phase name "Phase 1: Demo to NBS" comes from the task, and a public Heron case study names the same company.

## Summary

1. The PRD is a strategy paper, not a requirements document. It has no requirements list, no success measure with a number, no phases, and an empty "Key Decisions" section.
2. The PRD does not contain "Phase 1: Demo to NBS". The phase name comes from the task. This document proposes a scope for it.
3. The PRD recommends options B and C: partners extract and map, and SchemeServe gives APIs and metadata. The brief builds native ingestion in slice 5. The two can fit, because the PRD allows SchemeServe's own ingestion later "behind the same integration interfaces".
4. The PRD does not name Heron. The Slack DM does. "Heron first" is option B with Heron as the first partner.
5. Heron publishes a full API reference, but its insurance documentation is marked "coming soon". The output of an insurance parser is a free-form `result` object with its own JSON schema. No public insurance schema exists.
6. Heron's own engineers map the fields for each scheme. No Heron page describes self-service mapping by a customer. This is the gap that "remap and tune per scheme" can fill.
7. The smallest "Heron first" step for Assist is a file drop of a Heron result as a structured source. It needs no credential and breaks no product rule.
8. Three intake shapes conflict with product rules: a webhook that holds submissions on a server, a partner write with a shared credential, and any write on live.
9. Core stores nothing when a quote fails validation. A real submission rarely answers every required question. The facts review needs a control for each required question with no answer.
10. No competitor that this review found maps an extracted fact to a question of one scheme and then quotes it with the scheme's own rules, rating, and validation. That is Assist's position. The [Competitors Appendix](competitors-appendix.md) holds the evidence.

## Direction for slice 5

Nic gave this direction on 2026-11-27. The build of slice 5 starts soon.

1. Mapping is the key to submission ingestion. SchemeServe holds all the data that the mapping needs: the scheme configuration, the logs of every write, and the case records. Nic believes this gives Assist the potential to disrupt the market.
2. Labs holds all the scheme data that slice 5 needs for its tests.
3. Test slice 5 directly against what the Arden logs show. The logs show what Heron wrote to SchemeServe for each submission.
4. Focus on the cases where Heron's mapping is still missing or wrong. Nic has support examples of these cases. The client gave 4 example emails that Heron received.
5. Generate from scheme may need to move forward. This document assumes that it means the synthetic submissions that slice 13 generates from a scheme. Nic must confirm this.

The test data for this comes from Nic. He exports the Arden records and the support examples to `inputs/`. The agent makes no API call and copies no client data into the docs.

## PRD analysis

### What the PRD is

The PRD asks one question: "What role should SchemeServe play in AI-powered submission intake?"
It gives three strategic options, a decision matrix, six considerations, a recommendation, four possible vendors, and four competitors.
It is marked WIP. Its section numbers repeat: two sections have the number 9.

### Goals

The PRD lists six product goals (section 3):

1. Reduce manual data entry for users of the hosted quotation journey.
2. Support customers that already invest in AI.
3. Do not lock customers into one AI vendor.
4. Minimise engineering effort.
5. Position SchemeServe as an open platform.
6. Enable future AI capabilities without a significant redesign.

The hypothesis: automated intake and pre-fill lets brokers complete quotes faster, with fewer errors, and process more new business submissions each day.

### Users

| User in the PRD | Wants | Can use Assist today |
|---|---|---|
| Broker in the hosted quotation journey | Submission documents fill the quote automatically. | No. Assist is open to `Administrators` and `AdmSuperUsers` only. |
| API customer with its own broker portal | Keep its chosen AI provider and its workflows. | Not applicable. This user never opens Assist. |
| Operations user, an administrator | Confidence that AI answers are validated before they become part of a quote. | Yes. Slice 5 gives the facts review and the dry run by Core's validation. |
| SchemeServe product team | Customer value for minimal engineering effort. | Not applicable. |

Only the third user story matches the user of slice 5. The other three describe a platform strategy.

### Requirements

The PRD has no requirements section. These requirements are implied by its text:

| Implied requirement | PRD source | State in the build |
|---|---|---|
| Accept PDF, Excel, and Word. | Section 1 | Slice 5 has text, then PDF and DOCX in phase 6. Excel is not in any slice. |
| Give partners the submission documents and the quotation metadata. | Sections 5 and 8 | Not built. Slice 9 has a specification export. Slice 1 already parses every field that a partner needs. |
| Take back completed answers with confidence scores. | Section 8 | Not built. Core already has the routes: `:initialise`, `:validate-all`, and `POST /quote/`. |
| SchemeServe keeps quote creation, business rules, rating, audit, and policy administration. | Section 8 | Matches the loop contract. Core does each of these. |
| Validate AI answers before they become part of a quote. | Section 2 | Slice 5, phase 1: the dry run is the gate. |
| Show the user why to trust an answer. | Consideration 4 | Slice 5: each fact has a quotation from the submission. |
| Handle schemes with very different fields. | Consideration 3 | Slice 5 maps to the published set of the open scheme. No mapping is kept per scheme. |
| Handle poor scans. | Consideration 2 | Out of scope in slice 5: no OCR of pages that are images only. |
| No vendor trains on customer data without consent. | Consideration 5 | Matches the data rules. No contract check exists for a partner. |
| Process a submission in 30 to 60 seconds. | Consideration 6 | Not measured. One GLM 5.3 call can run for more than 5 minutes. |
| Enter many properties at once. | Section 4, two customers | Not in any slice. Core accepts table rows as `_Row#<n>` names. |
| Save a quote before it is complete. | Section 4, one customer | Not possible through the API. See [Gaps](#gaps). |

### Success measures

The PRD gives no measure with a number, except the processing time of 30 to 60 seconds.
It names three outcomes without a target: faster quotes, fewer errors, and more submissions for each broker each day.
It gives no baseline for any of them.

The build has measures that the PRD can use. E3 scores accepted proposals, facts mapped, and quotation checks passed.
The results to beat are in the brief: 0 of 16 mappings accepted in the experiment.

### Phases and "Phase 1: Demo to NBS"

The PRD has no phases, no dates, and no demo scope. The words "Phase 1" and "demo" do not occur in it.
The PRD lists the demo client in the group "API customer (existing AI)" with a question mark. It rates the AI opportunity of that group as Low.
The PRD also records that this client builds its own ingestion tool.
A public Heron case study, dated 2026-07-27, says that the same company runs Heron on its schemes [H12]. The PRD row is probably out of date.

A proposed scope for the demo is in [Suggestions mapped to slices](#a-proposed-scope-for-phase-1).

### Customer landscape

The PRD lists ten customers that asked for ingestion (section 4). In counts:

- Eight have the highest importance mark. Two have the second mark.
- Five are marked as "building it themselves". One of these uses a vendor. One uses AI coding tools.
- A sixth says in a survey that it builds a tool. The PRD does not mark it.
- Two ask for bulk entry of many properties. One of them names schedules of values.
- One has a very large MultiPage question set, loses its progress when the quote screens fail, and asks for a save before the quote is complete.
- The PRD rates the AI opportunity High for the hosted journey group only. It names three customers in that group.

So at least half of the customers that ask already build or buy an answer. They need platform support, not a SchemeServe extraction model.

### Gaps

1. **No requirements, no acceptance criteria, no phases, no decisions.** Section 10 is empty.
2. **No Heron.** The vendor table has four vendors. Heron is not one of them. The Slack DM says that a client rates Heron best in class.
3. **The "integration framework" is not defined.** The PRD does not say which metadata a partner gets, the format of the answers, how a partner signs in, or who applies the answers.
4. **No link to the existing API.** Core already gives the three parts: `GET /quote/schemes/{id}:initialise`, `POST /quote/{requestId}:validate-all`, and `POST /quote/`. The create and validate routes allow guest access (`SchemeServe.QuoteApi/Controllers/QuoteController.cs:33`, `ValidationController.cs:30`, `:117`).
5. **No answer for an incomplete submission.** Core returns the validation errors and creates no record when an answer set is not valid (`SchemeServe.QuoteApi/BLL/CaseRecordCreationService.cs:598-605`). A partner cannot store a part-filled quote for a person to complete.
6. **No owner for the mapping of each scheme.** Consideration 3 says the mapping "could be complex". The PRD does not say who builds it, who tunes it, or where it is kept. The Slack DM reports months of work for each scheme.
7. **No partner certification criteria.** Option B "requires robust partner certification". The PRD gives no test. A pass rate on `:validate-all` for a fixed set of submissions is one possible test.
8. **No audit detail.** "Audit" is in SchemeServe's list. The PRD does not say what is recorded: the source file, the origin of each answer, or the person who signed off.
9. **No data protection analysis.** One line covers vendor training. Nothing covers the location of data, retention, or the contract between a client and a partner.
10. **No commercial model.** A comment suggests a share of partner revenue. The PRD gives no price for SchemeServe's own feature.
11. **The decision matrix does not match the options table.** Option C scores High for customer value. Its own cons say "less direct customer value for hosted UI users", the only group with a High opportunity. Option B scores Limited for API customers. Its own pros say it "supports bespoke quotation journeys".
12. **No renewals or adjustments.** The PRD covers new business only. Slice 5 covers all three.
13. **No bulk or spreadsheet requirement**, although two customers ask for it and section 1 names Excel.
14. **The note on the "Network vision" has no explanation.**

### Conflicts with the brief and the product rules

| # | The PRD or the Slack DM says | The brief or a product rule says | Kind | A way to fit them |
|---|---|---|---|---|
| C1 | Options B and C: SchemeServe does not build AI ingestion now. | Submission ingestion is in the first release, on Workers AI. | Scope, not a rule | Treat slice 5 as the "own capability behind the same interfaces" of PRD section 8. Make the source of facts replaceable. |
| C2 | The main user is a broker in the hosted journey. | Only `Administrators` and `AdmSuperUsers` may open Assist. | Product rule | Keep Assist for staff. A broker upload belongs to the hosted journey in the Mono repo, on the same Worker API, later. |
| C3 | "Give companies a way to remap and tune their own mapping." | The same access rule. | Product rule | Phase 1: SchemeServe staff tune the mapping in Assist. Client access needs a decision by Nic. |
| C4 | Partners "return completed answers and apply them". | Only the person's Confirm writes. Every write uses the person's own token. No shared service credential. | Product rule, inside Assist only | A partner that calls the public API is outside Assist, and no Assist rule applies. Inside Assist, a partner result is a proposal that waits for Confirm. |
| C5 | A partner pushes results, or forwards email, to SchemeServe. | Do not persist case or client data. The Worker never calls SchemeServe. | Product rule | The partner keeps the queue. Assist reads one result when a person opens it. No inbox on the Worker. |
| C6 | A demo and later use by a client on its real schemes. | Live is read-only. Real submissions run on labs only. | Product rule | Demo on labs with a copy of the scheme. On live, Assist can map and validate, and it cannot write. |
| C7 | Answers come back "with confidence scores". | Evidence is a quotation that code finds in the submission. Clef gives a score only for an option choice. | Design difference | Keep the quotation as the evidence. Show a partner's confidence only when the partner sends one. Heron's public schema has none [H3]. |
| C8 | A third-party vendor does the extraction. | Use Workers AI through `env.AI` only. Send no request to an unknown API base. | Model rule, if Assist calls the vendor | A file drop of the vendor's result calls no vendor API. A direct call needs a vendor key in the browser or on the Worker. Both break a rule. |
| C9 | Process in 30 to 60 seconds. | Do not cap reasoning or effort. One call can take more than 5 minutes. | Target against the time of the model | Measure the time in E3. Slice by pages and run units in parallel under the limit of 20 requests each minute. |

### Nic's decisions on the conflicts, 2026-11-27

| # | Decision |
|---|---|
| C1 | Build both. Slice 5 keeps its own extraction on Workers AI. The source of facts is replaceable, so a partner result can feed the same facts review, dry run, and Confirm. |
| C2, C3 | Brokers may use Assist. Core's permission model controls what each user can do. The Worker role check (`Administrators`, `AdmSuperUsers`) must change. The new access rule is not written yet. |
| C4, C5, C8 | No intake route from Heron is decided. Heron's writes to SchemeServe appear in the Arden logs. The client gave 4 example emails that Heron received. Nic has support examples where Heron's mapping is still wrong. Heron built against a legacy version of the Core APIs. |
| E3 | The 4 emails become E3 cases. The expected answers come from Heron's writes in Arden and from the support corrections. E3 scores Assist's extraction against both. Nic exports the logs to `inputs/`. The agent makes no API call. |
| C6 | The demo runs full loops on dev and on labs. Live stays read-only. |
| C7 | Show both where they apply: the evidence quotation, and a confidence score. |
| Profiles | The mapping profile for each scheme stays in browser storage for Phase 1, with export and import. |
| C9 | Do not cap the model. Slice by pages and run units in parallel. E3 records the times. Nic sets a time target from the measures. |

## Heron Data

The vendors other than Heron are in the [Competitors Appendix](competitors-appendix.md). VM means the only source is the vendor's own page or press release. TP means trade press or a customer states it.

- **What it does.** Heron takes a submission by email, classifies and splits the files, extracts structured risk data, checks it against the appetite, and writes it to the policy admin system [H13] VM. It started in bank data for small business lending. Its API reference still reflects that [H11].
- **Who buys it.** MGAs and carriers. Heron claims more than 200 customers and 60,000 submissions each day [H13] VM. It raised a Series A of about $16M in July 2025 [H17] TP, not opened.
- **Mapping per scheme.** Heron's forward deployed engineers "set up the connection and map the fields. Nobody on your side writes code" [H14] VM. In the UK case study, a Heron deployment engineer did the work with the client's platform provider, and each scheme took less time than the scheme before it [H12] VM. No page describes self-service mapping by a customer.
- **Correction.** A user changes a file's type in the dashboard, and Heron reads the file again. Heron says that it "learns the correction for the next submission" [H13] VM. The API stores each correction as a patch with the original value and a reason [H3].
- **Human in the loop.** Each value links to its source document and page. A value that Heron cannot reconcile is held for an underwriter [H14] VM. An appetite check returns pass, review, or decline with the reason. A check that cannot run gives review, not pass. New checks run in a test period first [H15] VM.
- **Integration.** Email forward, with one address for each line of business [H12] VM. A public REST API, webhooks, and a read-only MCP server in beta [H2] [H7] [H10]. See [Heron first](#heron-first).
- **Pricing.** Not public. The CEO said in July 2025 that customers pay for each document, and that the price scales with volume and service level [H16] TP.
- **UK evidence.** One UK MGA with more than 40 products reports about half the underwriting time for each case, and 25% to 40% more cases for each underwriter each day [H12] VM. The case study gives no accuracy figure.


## Heron first

### What "Heron first" can mean

| Shape | How it works | Assist's part | Product rules |
|---|---|---|---|
| H-A. Partner to platform | Heron maps its output to the scheme and calls the SchemeServe API with the client's API user. | None in the data path. Assist gives the mapping pack, checks a partner answer set, and lets staff review a case after the write. | No Assist rule applies. This is a platform matter. |
| H-B. Heron result as a source in Assist | A person drops a Heron result file. Code maps its fields to questions. The facts review, the dry run, and Confirm follow as in slice 5. | The whole loop, with no extraction model. | No conflict. |
| H-C. Assist reads Heron by API or webhook | The browser or the Worker reads a submission from Heron by its id, or Heron pushes it. | The whole loop, plus a connection. | Conflicts C5 and C8. A Heron API key is one key for a whole account [H2]. |

The public case study suggests that H-A already runs for one client. It says that "clean data lands in the portal", and that Heron's engineer worked with the client's platform provider [H12] VM.
The case study does not name the provider or the route.
Nic manages the team that owns the Core APIs, so he can confirm how that integration writes. This is the first open question.

### What Heron exposes publicly

| Area | Fact | Source |
|---|---|---|
| Insurance documents | The introduction lists submission intake for commercial insurance as "documentation coming soon!". Every worked example is for lending. | [H1] |
| Base and sign-in | `https://app.herondata.io/api`. An `x-api-key` header on each request. An OpenAPI file is public. | [H2] [H11] |
| Submission | Heron calls a submission an "end user". `POST /end_users` with your own `end_user_id`. It returns a `heron_id`. | [H2] |
| File upload | `POST /end_users/{heron_id}/files/v2`, multipart, with an optional `file_class` and `reference_id`. Heron classifies a file with no class. | [H2] |
| Start | `POST /end_users/{heron_id}/start_workflow` after the last upload. | [H2] |
| Result of a file | `GET /api/end_user_files/{heron_id}/parsed_results`. Each item has `parser_id`, `parsing_status` (`succeeded`, `failed`, `processing`), `result`, `result_schema`, `bounding_boxes`, `field_validations`, and `patches`. | [H3] |
| Shape of the result | `result` is a free-form object. `result_schema` is "the output JSON schema the results conform to". The schema is set for each parser, so it differs for each customer and scheme. | [H3] |
| Evidence | A bounding box has `json_pointer`, `page_num`, `value`, and `bounding_box`. It links one field of the result to a place on a page. | [H3] |
| Corrections | A patch has `op`, `path`, `value`, `original_value`, `source`, and `correction_reason`. `result` is "final output result after applying patches". | [H3] |
| Result of a submission | `GET /api/submission_parsers/{end_user_heron_id}` gives a `result` object, a `status`, and the parser's `name` and `slug`. | [H4] |
| Configurable schema | Entities and attributes: `GET /api/end_user_entities`. An attribute has a name, a description, a type, and a `reconciliation_strategy` (`sort_order`, `llm`, `comparison`, `concatenate_lists`). Routes exist to create and update attributes. | [H5] [H11] |
| Reconciled values | `GET /api/end_users/{end_user_heron_id}/entities`. Each attribute has a `selected_source` and every candidate source with its value. | [H6] |
| Webhooks | Topics include `end_user.processed`, `end_user.review_required`, and `end_user.reviewed`. The payload holds `heron_id`, `end_user_id`, and `status` only. | [H7] |
| Webhook security | A `Heron-Signature` header: HMAC SHA256 of the payload with a shared secret, in base64. | [H7] |
| Webhook delivery | Best effort. Three retries after a non-2xx reply, at 1, 5, and 15 minutes. | [H8] |
| Rate limit | 500 requests each minute for one environment, with `Retry-After` on a 429. | [H9] |
| MCP | A read-only server in beta. Each user signs in with their own Heron account. Seven tools read submissions, documents, and policy decisions. | [H10] |
| Confidence | The public schemas have no confidence field. | [H3] [H6] |

### What it means for slice 5

The evidence contract of slice 5 already separates the facts from their source. Shape H-B changes these parts:

| Part of slice 5 | Today | With a Heron result |
|---|---|---|
| `domain/ingest/submission.ts` | A submission is text with a name, a size, and a kind. | A new kind, `partner-result`: the JSON of a parsed result, with its `result_schema`. |
| `domain/ingest/facts.ts` | A fact has a source `submission` and a quotation. | A fact has a source `partner`, the `json_pointer` of its field, and the page from the bounding box. |
| The quotation check | Code keeps a fact only when its quotation is in the submission text. | Code keeps a fact only when its value equals the value at its `json_pointer`. When the person also drops the original file, the quotation check can run too. |
| The model call | GLM 5.3 extracts facts and dispositions. | No extraction call. Code maps each field to a question with the mapping profile of the scheme. Clef still proposes an option for a value that fits no option. |
| `check-mapping.ts`, `in-play.ts`, the dry run, Confirm | As specified. | No change. This is the value that Assist adds to any source. |
| The attach step | Uploads the submission file. | Uploads the original file when the person gives it. Otherwise it is off. |
| E3 | Scores GLM 5.3 on synthetic submissions. | A second score for the code mapping of a partner result. A later comparison of the two sources on the same synthetic submissions. |

Three consequences:

1. **The mapping becomes data.** With a model, the mapping is made again for each submission. With a Heron result, the field names are stable, so a table from field to question can be kept for each scheme. That table is the mapping profile in suggestion 4.
2. **Core's validation is the common gate.** A fact from Heron and a fact from GLM 5.3 pass the same checks and the same dry run. This lets Assist "test our own quality later" on equal terms.
3. **The work for phase 1 is small if Heron's fields already use question names.** If Heron already writes to the portal, its output may already use each `FormName`. Then the profile is nearly an identity table.

For shape H-A, slice 5 does not change. Assist adds tools around the partner: the mapping pack (suggestion 3) and the check of a partner answer set (suggestion 6).

### What remains unknown

1. How Heron writes to SchemeServe today for the client in the case study: the route, the account type, and who made the field mapping.
2. The `result_schema` of an insurance parser for a real scheme. No public example exists.
3. If Heron's output for a scheme uses the scheme's `FormName` values, Heron's own names, or ACORD-style names.
4. If a confidence value exists in the product. The public schemas have none.
5. If Heron's dashboard can export a parsed result as a file, and in which format.
6. If the client's contract lets SchemeServe staff read a Heron result, and where Heron keeps the data.
7. If the Heron API allows a call from a browser. No page states a CORS policy.
8. The price. Only "per document" is public [H16].
9. If a customer can change a field mapping without Heron's engineers. No page says so.
10. If the client in the Slack DM is the company in the public case study. The task withheld the client's name.

## Suggestions mapped to slices

Sizes: S is about one day. M is a few days inside an existing phase. L is a phase or a slice of its own.
The rank is by value to "Phase 1: Demo to NBS", with the scope proposed below.

| Rank | Suggestion | Slice | Spec file it changes | Change | Reason | Size | Conflict with a product rule |
|---|---|---|---|---|---|---|---|
| 1 | Accept a partner result file as a source | 5, a new phase after phase 1 | `docs/specs/doing/slice-5-ingestion-and-quotes.md` | Add the submission kind `partner-result` and the fact source `partner`. Code maps fields to questions, then the facts review and the dry run run unchanged. | Slack DM: "make it work with Heron first". Heron's result shape [H3]. | M | None for a file drop. A direct API read conflicts (C5, C8). |
| 2 | A control for each required question with no answer | 5, phase 1 | `slice-5-ingestion-and-quotes.md`, the evidence contract and A4 | Show each required question in play with no fact as a row with the question's own control. The person completes it, and the dry run turns Valid. | Core creates no record for an invalid set (`CaseRecordCreationService.cs:598-605`). A real presentation leaves questions open. The demo stops without this. | M | None. |
| 3 | Mapping pack export for a partner | 9, moved forward as one task of slice 5 | `slice-5-ingestion-and-quotes.md`. Later the slice 9 spec. | Export one file for a scheme: each `FormName`, its text, type, options, default, trigger, required flag for each quote type, and the naming of composite parts and table cells. | PRD section 8: partners "receive quotation metadata". Heron's engineers map fields with the platform provider [H12]. | S | None. It holds scheme configuration only. |
| 4 | Mapping profile for each scheme: remap and tune | New. Phase 1 needs only the first part. | New spec `docs/specs/idea/mapping-profile-per-scheme.md`. Also `slice-5-ingestion-and-quotes.md`: `set-behaviour.ts`, `resolve.ts`. | Keep a table for each scheme: source field or label to question, value to option, a rule for each implicit gate, and labels to ignore. Code applies it before any model. A correction in the facts review can become a proposed profile rule with its own Confirm. | Slack DM: months of work for each scheme, and "remap and tune their own mapping". Cytora lets the customer own the schema [W1]. Heron's engineers own it [H14]. | L. M for a profile in browser storage with export and import. | Shared storage needs a decision. The brief keeps job state in the browser "for now". Client access conflicts with the access rule (C3). A profile must hold no value from a case. |
| 5 | Appetite and referral preview before the quote | 5, phase 2 | `slice-5-ingestion-and-quotes.md`. It uses the rule test of slice 3 and the consequences block of slice 4. | Run the rule test on the mapped answers at Quotation. Show the referrals, declines, and endorsements that the rules would give, marked as Assist's reading. | Heron Checks give pass, review, or decline with a reason before any keying [H15]. Sixfold does the same from guidelines [W8]. Assist can use the scheme's real rules. | M | None. |
| 6 | Check a partner answer set | 5, phase 1 | `slice-5-ingestion-and-quotes.md` | Accept a file of `{questionName, value}` answers. Run the same checks and the dry run. Show Core's message for each invalid question. | PRD option B needs "robust partner certification" and gives no test. This is the test. | S | None. On live, only the validation check is sent, as decided. |
| 7 | Mapping report on the case record | 5, phase 3 | `slice-5-ingestion-and-quotes.md`, the attach step | Add an optional step: attach a report of the facts, their sources, the dispositions, and each answer that the person changed. Not visible to agents and clients by default. | PRD user story 3 and "audit" in section 8. Competitors keep an audit trail [W16] [W25]. Assist keeps no case data, so the record must hold it. | S to M | None. The write is a business write after Confirm, to the record. Check that the report holds only what the submission and the record already hold. |
| 8 | A page locator for each fact | 5, phase 6 | `slice-5-ingestion-and-quotes.md`. `design/README.md`: the evidence row already has a locator field. | Keep the page number with each quotation from a PDF or DOCX. A click opens the document at that page. | Click to source is the most common review pattern [W2] [W38]. Heron links each value to its page [H14]. PRD consideration 4. | M | None. Unknown: if `toMarkdown` keeps page breaks. |
| 9 | Time for each submission in E3, with a target | 5, E3 | `docs/specs/doing/model-analysis.md`, `slice-5-ingestion-and-quotes.md` | Record the time from drop to facts review for each submission. Set a target with Nic. Slice by pages when one call is too slow. | PRD consideration 6: 30 to 60 seconds. Heron reports about two minutes for a large case [H12]. | S | None. Do not lower the reasoning effort to meet it. |
| 10 | Search for the client before the quote | 5, phase 2 | `slice-5-ingestion-and-quotes.md`, story 9 | Run the slice 4 client search with the client name from the facts. Show the matches before the person picks. | Heron sells this as "submission clearance" [H13]. Core names a new client `TEMP` when no name answer exists. | S | None. The name stays in browser memory. |
| 11 | Compare a partner source with Assist's own extraction | 5, E3 | `model-analysis.md` | Run the same synthetic submissions through both sources. Score both with the E3 scorer. | Slack DM: "test our own quality later". | M | Needs a Heron account from a client. Synthetic submissions only. |
| 12 | Several files as one submission | 5, after phase 6 | `slice-5-ingestion-and-quotes.md` | Accept an email file with its attachments, or several files. Keep the file name with each fact. Show a conflict between two files as a conflict of two facts. | A UK MGA cross-references up to ten documents for one submission [H12]. Email is the main intake of Heron, Federato, and Send [H13] [W17] [W20]. | M | None. |
| 13 | Spreadsheet schedule to table rows | 5, a new phase, or new | `slice-5-ingestion-and-quotes.md` | Read an XLSX or CSV schedule with code. Map columns to the child questions of a table with the profile. Write rows as `_Row#<n>`. | PRD section 4: two customers need bulk entry of properties. Section 1 names Excel. | M to L | None. |
| 14 | Core request: store an incomplete quote | Core, new R15 | `docs/core-issues/README.md` and a new stub | A route that saves a part-filled answer set as a Draft record, so a person completes it in the quote screens. | PRD section 4: one customer asks to save before the quote is complete. Heron plans to return submissions "ready to complete" [H12]. | L, in Core | Not in Assist's scope. |
| 15 | Access for a client's own staff | New, after slice 13 | `docs/rewrite-brief.md`, the Decisions table | Let named users of a client open the mapping profile and the ingestion loop for their own schemes. | Slack DM: "give companies a way to remap and tune". | L | Yes: the access rule (C3). Needs a decision by Nic. |
| 16 | Broker upload in the hosted journey | Not Assist. The Mono repo, later. | None in this repo | A drop zone in the quote screens calls the same Worker task and fills the form. The broker's own submit is the sign-off. | PRD user story 1. One vendor video in the PRD shows this pattern. | L | Yes inside Assist (C2). No conflict as a Mono feature, if the Worker access check gains a second role. |
| 17 | An inbox or a webhook for partner results | Not recommended | None | Hold incoming results on the Worker until a person opens them. | Heron pushes `end_user.processed` [H7]. | L | Yes: C5. The partner keeps the queue. |
| 18 | Test quotes for a built scheme | 11, with the synthetic submissions of slice 13 | The slice 11 spec, when it is written | After a build, generate synthetic answer sets and run each through the dry run. Show the pass rate beside the coverage. | SSP ships automated tests with a generated product [S44]. Duck Creek adds deterministic validation [S47]. | M | None. No value for the demo. |

### A proposed scope for phase 1

The PRD gives no scope, so this is a proposal for Nic and the PM to correct.

Goal: show that SchemeServe makes a Heron result safe to quote, and that a scheme's mapping can be tuned without an engineer.

1. Open one of the client's schemes on labs. Export the mapping pack (suggestion 3).
2. Drop a Heron result for a synthetic submission. Assist maps each field with the profile and shows the facts review (suggestions 1 and 4, first part).
3. Complete the required questions that the submission does not answer (suggestion 2).
4. See the dry run by Core's validation, then the referrals that the scheme's rules would give (suggestion 5).
5. Change one mapping in the profile. Run the same result again and see the new mapping (suggestion 4).
6. Confirm. Assist creates the quote on labs, attaches the file, and reads the record back (slice 5, phases 2 and 3).
7. Optional: drop the same submission as a document. Assist's own extraction gives the same facts review (slice 5, phase 1, after E3).

The demo needs slice 5 phases 1 to 3, and suggestions 1 to 4 in their small forms.
A person from SchemeServe runs it, because the client's users cannot open Assist.

## Open questions

For Nic:

1. How does Heron write to SchemeServe today for the client in the public case study? Which route, which account type, and who mapped the fields?
2. Is the client in the Slack DM the demo client? If so, the PRD row for that client is out of date.
3. Where does a mapping profile live, when two people must share it: browser storage with a file export, a record in SchemeServe, or storage on the Worker? The profile holds scheme configuration only.
4. May a client's own staff open Assist for their own schemes? This changes the access rule.
5. Which environment and which scheme does the demo use? Real submissions are allowed on labs only.
6. Is a partner result a new phase of slice 5, or a slice of its own?

For the PM:

7. What is the scope and the date of "Phase 1: Demo to NBS"? The PRD does not contain it.
8. What does the client want from SchemeServe that Heron does not give? Candidates: faster mapping for each scheme, validation, referral preview, or a save of an incomplete quote.
9. Can the client share one Heron result file and its `result_schema` for a scheme, with synthetic data?
10. Which success measures apply, with numbers: time for each submission, share of answers filled, share of quotes with no manual change?
11. Does the 30 to 60 second target apply to staff use, or only to a broker in the hosted journey?
12. Does the PRD need a requirement for bulk property schedules and for an incomplete quote? Three customers in section 4 ask for one or the other.
13. What must the audit hold: the source file, the origin of each answer, and the person who signed off?

For Heron, through the client:

14. Is there insurance API documentation, and a sample `result_schema`?
15. Can a customer or a platform partner edit a field mapping, or only Heron's engineers?
16. Does the product give a confidence value for each field?
17. Where is data kept, and for how long?

## Sources

Heron. Opened on 2026-11-27 unless marked.

- [H1] https://docs.herondata.io/get-started/introduction.md
- [H2] https://docs.herondata.io/get-started/quickstart.md
- [H3] https://docs.herondata.io/api-reference/enduserfiles/get-parsed-results-from-uploaded-files.md
- [H4] https://docs.herondata.io/api-reference/parsedendusersubmission/get-parsed-submissions-for-an-end-user.md
- [H5] https://docs.herondata.io/api-reference/enduserentity/get-the-definitions-for-all-end-user-entities.md
- [H6] https://docs.herondata.io/api-reference/enduserentity/get-the-materialised-end-user-entities-for-an-end-user.md
- [H7] https://docs.herondata.io/api-reference/webhooks.md
- [H8] https://docs.herondata.io/faqs/webhooks.md
- [H9] https://docs.herondata.io/api-reference/rate-limits.md
- [H10] https://docs.herondata.io/integrations/mcp.md
- [H11] https://docs.herondata.io/llms.txt
- [H12] https://www.herondata.io/case-study/nbs
- [H13] https://www.herondata.io/insurance/email-submission-clearance
- [H14] https://www.herondata.io/insurance/pas-syncs
- [H15] https://www.herondata.io/insurance/underwriting-appetite-checks
- [H16] https://alleywatch.com/2025/07/heron-data-ai-document-workflow-automation-business-process-automation-smb-lending-johannes-jaeckle/
- [H17] https://www.insightpartners.com/ideas/heron-raises-16m-series-a-to-bring-the-ai-revolution-from-silicon-valley-to-american-businesses/ (search result only, not opened)

The W and S sources are in the [Competitors Appendix](competitors-appendix.md#sources).

Internal:

- `inputs/assist-prd.pdf`, read in full on 2026-11-27.
- [Rewrite Brief](../../rewrite-brief.md), [Spec: Slice 5](../doing/slice-5-ingestion-and-quotes.md), [Spec: Model Analysis](../doing/model-analysis.md), [Core Requests](../../core-issues/README.md), and `design/README.md`.
- `../SchemeServe.Core` at commit `e4dafc793`: `SchemeServe.QuoteApi/Controllers/QuoteController.cs:33`, `ValidationController.cs:30`, `:117`, and `BLL/CaseRecordCreationService.cs:598-605`.
