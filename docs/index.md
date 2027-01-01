---
okf_version: "0.1"
---

# Docs Index

Catalog of all pages in this wiki. Read this first when answering a query, then drill into the relevant pages. See `documentation-system.md` for the format (OKF) and `update-docs`/`query-docs` for how to add to or search this index.

## Project

* [Rewrite Brief](rewrite-brief.md) - Decisions and the load-act-apply contract of the SchemeServe Assist rewrite. It also gives what carries over from ss-intent-assistant, what is dropped, the slice order with the results, and the open decisions.
* [Acturis Conventions](acturis-conventions.md) - The named conventions of the Acturis build, each with its source and the strength of its evidence. They are defaults that the person can change. It also lists the questions that Nic answered.
* [Rule Engine](rule-engine.md) - How the SchemeServe rule engine runs a rule on a case. Each fact names its class in the package. The page also says what the rule test does.
* [SchemeServe Rules](schemeserve-rules.md) - The rules that a specification build uses, their sources in the files of Jess, and the differences from Core.
* [Model Results](model-results.md) - The measured results of each evaluation set run and of the chat and speech probes. Each record has the model, the method, the measures, the duration, and the choice for each task. No case or client data.
* [Model Quality](model-quality.md) - How Assist proves the quality of a model task. An expert approves an answer key, code scores each run against it, and corrections become new cases.
* [Usage Logging](usage-logging.md) - How Assist measures the cost of each model call and conversion. Assist sends it to Arden and shows it on the usage page. It gives the rules of the one outbound call of the Worker. It also gives the source of each figure, and the way to count lost records.
* [Chat](chat.md) - How the chat of Assist works, from the question of the person to the answer. It gives the tools, the boundary that stops a write, the data choice, and the steps to add a read tool.
* [Core Contract Questions](core-contract-questions.md) - SchemeServe API contract questions that the experiment could only probe or guess. The SchemeServe.Core source now answers them. The page groups them by the slice that needs them.
* [Design Handoffs](../design/README.md) - Outside `docs/`. The Claude Design briefs and handoffs, the list of artboards, the frame and its components, and each place where the build differs from the artboards.
* [Question Set Editor Review](question-set-editor-review.md) - A read-only review of the Mono question set editor. It recommends to borrow, adapt, or leave out each feature. It also gives the full contract of its main risk group insurer edit in Mono and Core.
* [Deferred checks](deferred-checks.md) - The manual checks that Nic chose not to do yet, mostly unhappy paths. Each one names its slice, its task, and what it would prove. A deferred check does not block its slice.

## Specs and plans

* [Spec: Slice 0, the skeleton](specs/done/slice-0-skeleton.md) - The Worker package, both sign-in modes, the session and environment binding, and the model adapter. Also the proposal contract, the workspace frame, an echo loop, and a deploy to dev by copy.
* [Plan: Slice 0, the skeleton](specs/done/slice-0-skeleton-plan.md) - Ordered tasks with acceptance criteria and checkpoints for slice 0. The package, the access check, both sign-in modes, the frame, the echo loop, and the deploy by copy.
* [Spec: Model Analysis](specs/doing/model-analysis.md) - Which model does which task in Assist, and how Clef decision calls fit beside GLM 5.3 generative calls. Also the evaluation sets for each task, and the platform limits that shape slicing. Draft for Nic's review.
* [Spec: Slice 1, the domain library](specs/done/slice-1-domain-library.md) - Question-set types from Core's contract, and a parser for the Core response. Also the name index and the first checks. In the UI, open a scheme and choose the saved or the published question set. Then see its pages, questions, and check results. No writes.
* [Plan: Slice 1, the domain library](specs/done/slice-1-domain-library-plan.md) - Ordered tasks with acceptance criteria and checkpoints for slice 1. Question-set types and parser, find and open a scheme, the question-set tree, the check runner, the fail and warn checks, E1, and the docs.
* [Spec: Slice 2, scheme edit](specs/done/slice-2-scheme-edit.md) - The first write. GLM 5.3 proposes one change to a question set from words. Code applies, checks, and diffs it. One `Confirm` saves, reads back, and publishes, with Publish as a step that the person can leave out.
* [Plan: Slice 2, scheme edit](specs/done/slice-2-scheme-edit-plan.md) - Ordered tasks with acceptance criteria and checkpoints for slice 2. The new checks, the five operations, apply, diff, read-back, the write routes, the act task, the proposal in the UI, `Confirm` with save, and Publish.
* [Spec: Slice 3, rules view and rule test](specs/done/slice-3-rules-view.md) - Every rule of a scheme in one read-only view. The rules are in run order, in words, with six warn checks. Then a rule test that works out in the browser what the rules would do on one case. Then a model that turns a typed request into view actions and code comparisons. No write.
* [Plan: Slice 3, rules view and rule test](specs/done/slice-3-rules-view-plan.md) - Ordered tasks with acceptance criteria and checkpoints for slice 3. The rules view and its six checks, the formula subset and the rule test, requests in words with E5, and the docs.
* [Spec: Slice 4, case status](specs/done/slice-4-case-status.md) - Find a case by the open scheme's list, a client name search, or a case id. Show its records, answers, and referrals as context. Then one status change with a consequences block from the rule test, one `Confirm`, and a read-back. Then a model that turns a typed request into a find or a status proposal.
* [Spec stub: Scheme context and checks design](specs/idea/scheme-context-design.md) - A stub to revisit the design of the open-scheme view after slice 1. Part 1 is Context and part 2 is Checks. It lists what the build added or changed beside design A02 and B02, and the questions for a design pass.
* [Plan: Slice 4, case status](specs/done/slice-4-case-status-plan.md) - Ordered tasks with acceptance criteria and checkpoints for slice 4. Open a case as a workspace subject, the find panel, and the status proposal with its warnings and consequences block. Then `Confirm` and read-back, E6 with GLM 5.3 and Clef, requests in words, and the docs.
* [Spec: Slice 5, ingestion and quotes](specs/doing/slice-5-ingestion-and-quotes.md) - Map a broker submission to the answers of the open scheme. It has a facts review and a dry run by Core's validation. Then write it after one `Confirm` as a new business quote, an adjustment, or a renewal. Attach the submission file to the case record. Text first, then PDF and DOCX.
* [Plan: Slice 5, ingestion and quotes](specs/doing/slice-5-ingestion-and-quotes-plan.md) - Ordered tasks with acceptance criteria and checkpoints for slice 5. The validation check and a manual answer form first, then the evidence contract, E3, and the facts review. Then new business, the attach, adjustment, renewal, PDF and DOCX, and the docs.
* [Slice 5, Follow Ups](specs/done/slice-5-follow-ups.md) - The follow-up tasks of slice 5, 9b to 9af and 18b to 18g. They came from reviews, E3 runs, and real submissions after the slice 5 plan was approved. Each task has its own card under this card.
* [Plan: Slice 5, Follow Ups](specs/done/slice-5-follow-ups-plan.md) - One task for each follow-up task of slice 5 (9b to 9af and 18b to 18g). Each one thus has a Favro card. The record of each task stays in its section of the slice 5 plan.
* [Spec: Slice 5, quote request input](specs/done/slice-5-quote-request-input.md) - Drop or paste a JSON body into the submission box. It is the body of a POST /quote/, /quote/adjustment, or /quote/renewal call. Code reads it with no model call. The check, the proposal, one `Confirm`, and the read-back then run as for any submission. For a quick test of new scheme rates without Postman.
* [Plan: Slice 5, quote request input](specs/done/slice-5-quote-request-input-plan.md) - Ordered tasks with acceptance criteria for the quote request input. New business from a dropped or pasted body first, then the issues that block `Confirm`. Then the client and agent reads, Run again, and the adjustment and renewal bodies.
* [Spec: Slice 5, ingestion end-to-end tests](specs/doing/slice-5-ingestion-e2e-tests.md) - Playwright tests for submission ingestion. A replay tier gives the same result on every run and catches regressions across PDF layouts. A live tier runs the real model N times on one submission and fails on any change in the decisions.
* [Plan: Slice 5, ingestion end-to-end tests](specs/doing/slice-5-ingestion-e2e-tests-plan.md) - Ordered tasks with acceptance criteria for the ingestion e2e tests. A walking skeleton that reaches the transcript snapshot first, then the decision signature and the recorder. Then the live tier, the replay tier, the real corpus, and the synthetic layout entries.
* [Spec: Slice 7, scheme export and import](specs/doing/slice-7-scheme-export-import.md) - Export a whole scheme or a logical cut of it to files. The person signs in to the source environment only. Then import the files on dev, labs, or beta as a new scheme. Or open them as the start of a new-scheme proposal. Cuts by kind, risk group, and insurer, in batches for very large schemes. No second sign-in.
* [Plan: Slice 7, scheme export and import](specs/doing/slice-7-scheme-export-import-plan.md) - Ordered tasks with acceptance criteria and checkpoints for slice 7. The bundle format and a question-set export first, then rules, endorsements, lookups, and batches. Then the import proposal with the mapping review, the import write and later batches, templates, and the docs. Id switching between environments applies to every task.
* [Spec: Slice 10, copy gaps](specs/doing/slice-10-copy-gaps.md) - Close what slice 7 leaves. Import the rules of a bundle into an existing scheme, with the endorsements, lookups, and templates that they need. Create large lookups through a file upload. Resolve the template cases that slice 7 blocks.
* [Plan: Slice 10, copy gaps](specs/doing/slice-10-copy-gaps-plan.md) - Ordered tasks for slice 10, with the status of each task and the known limits. Replace of a matched rule waits for Core R2.
* [Slice 10, dev probes](specs/doing/slice-10-probes.md) - The probe sheet for the rule PATCH, endorsement PATCH, and lookup file routes. Nobody ran the probes. The plan records what the Core source proves instead.
* [Spec: Slice 12, ratings in the bundle and the rating generator](specs/doing/slice-12-ratings.md) - Part A puts every live rating and every rate in the bundle. It maps them on import. Until Core R21 is on the target, the import posts only the First Premium ratings. It gives mapped rating files for the others. An AdmSuperUser import writes the rates. Part B builds the ratings of a specification. The model reads each rate table, and code builds and checks the rating.
* [Spec: Slice 13, chat, voice, and generation](specs/doing/slice-13-chat-and-generation.md) - A chat that starts any action except a write. The person can hide personal data. Also writes on live, reports, voice, and author notes. A product specification and synthetic submissions. Removal of personal data, Excel tables, and Get quote.
* [Plan: Slice 13, chat, voice, and generation](specs/doing/slice-13-chat-and-generation-plan.md) - 49 ordered tasks with acceptance criteria and checkpoints for slice 13. It names the open tasks, the open points for Nic, and the manual checks.
* [Spec stub: E1 with harder requests](specs/idea/e1-hard-requests.md) - A stub for an evaluation set of harder one-change requests, in the words that underwriters use. It lets Assist measure accuracy where E1 is saturated.
* [Spec stub: Targeted unit test review](specs/idea/targeted-test-review.md) - A stub to continue the review of the unit tests. A finder script replaces a full read. It records where the first review stopped, the target lists, and the order of the next steps.
* [Spec stub: Client style](specs/idea/client-style.md) - A stub for a style that an underwriter builds up for one client, between the house style and one scheme. Pick it up when people start to use Assist.
* [Spec: Add a value to a data lookup](specs/idea/add-lookup-row.md) - One small task. A decision on a lookup question can add one row to the lookup.
* [Spec: Change the answer of any question](specs/idea/change-any-answer.md) - The submission review and the by-hand form list every question in play with its answer and its source. The person can change any answer, also one that a fact, a default, Clef, or a convention gave.
* [Plan: Tests that we can trust](specs/doing/test-trust-plan.md) - Ordered tasks to build each model fake from a real reply and to stop guessed forms. A script then breaks the source to find missing tests.
* [Spec: Open or find is also the chat](specs/idea/open-or-find-chat.md) - Draft. One box finds a scheme or a case, and also takes a question for the chat. The data question comes first.
* [Slice 17: Faster export and import](specs/idea/slice-17-faster-export-import.md) - The idea for a faster and safer scheme export and import. It has the measured causes, and why the streaming of model calls does not help. It also has the direction from Nic, and the questions before the spec.
* [Slice 18: Rules, warnings, and endorsements from a specification](specs/doing/slice-18-rules-from-specification.md) - Approved spec. It builds the referral rules, decline rules, warnings, and endorsements of a specification, and records how the SchemeServe rule engine runs a rule.
* [Plan: Slice 18](specs/doing/slice-18-rules-from-specification-plan.md) - Approved plan. 16 tasks in five phases, with a check of the rule engine on dev first.
* [Unit Test Review](reviews/unit-test-review.md) - Findings of the review of the unit tests of ss-assist-app on 2026-12-24. The review stopped early. This page says what is proven, what is judged, and where to continue.
* [Unit Test Review Ledger](reviews/unit-test-review-ledger.md) - One row for each test file of ss-assist-app. Each row has the verdict of the review and how the reviewer read the file.

## Core requests

* [Core Requests](core-issues/README.md) - The index of backend changes that Assist asks of SchemeServe.Core, R1 to R28, with a link to the detail of each.
* [R2: Rule PATCH does not save the rule row](core-issues/r2-rule-patch-skips-row.md) - A Core request. Since 220c49b84 on 2026-12-18, PATCH /rules/{id} saves the rule row on every environment. A patch still cannot change a parameter value. DELETE /rules/{id} always gives 404.
* [R3: Rule POST refuses insurer 0](core-issues/r3-rule-post-insurer-zero.md) - A Core request. POST /rules refuses InsurerId 0, the value of a rule under any insurer. The fix is written on a branch and not merged.
* [R9: Rules list returns deleted children](core-issues/r9-rules-list-deleted-children.md) - A Core request stub. GET /rules returns deleted conditions, actions, and parameters with no marker, so the list queries must leave them out.
* [R11: Status change ignores the email redirect](core-issues/r11-setstatus-ignores-email-redirect.md) - A Core request stub. POST /quote/{id}:setstatus accepts sendAllEmailsTo, action, and reRunRating, and reads none of them. So a status change on labs or beta emails the scheme's own recipients.
* [R10: Case records list fails on a sort column](core-issues/r10-case-records-sort-duplicate-column.md) - A Core request stub. GET /cases/caserecords/ returns 500 when SortBy names a column that its table variable already has, such as EndorsementId.
* [R12: Scheme PATCH always fails](core-issues/r12-scheme-patch-not-implemented.md) - A Core request stub. PATCH /schemes/{id} always returns 500 NotImplementedException after it writes the scheme row, so no route adds an insurer to an existing scheme.
* [R13: Quote routes with a request id fail on a null answer list](core-issues/r13-quote-request-id-routes-null-answers.md) - A Core request. At 247c7db, POST /quote/{requestId}, /quote/{requestId}/adjustment, and /quote/{requestId}/renewal built a request whose answer list was never created, then added to it. They probably threw a NullReferenceException on every call. Core master fixed it in 0a382949a on 2026-11-30.
* [R14: Client POST replaces the agent with the caller's account](core-issues/r14-client-post-overwrites-agent.md) - A Core request stub. POST /clients sets the client's account from AgentId, then replaces it with the caller's account. So a master user cannot create a client for an agent.
* [R15: A choice default stored with an HTML entity fails Core's own options check](core-issues/r15-default-html-entity.md) - A Core request stub. The 2313 set on labs stores the default of two DropDown questions with an HTML entity in place of the pound sign. The options have the sign itself, as in "£2,500". :initialise sends the stored default, and `:validate-all` refuses it.
* [R21: Rating POST deletes a rating of another record type or date](core-issues/r21-rating-post-deletes-other-ratings.md) - A Core request stub. POST /ratings deletes the newest live rating with the same scheme, insurer, and risk group, outside its transaction. It does not compare the record type or the effective dates, so an import of a First Premium and a Renewal keeps only the last.
* [R22: Administrators cannot write a rate](core-issues/r22-rate-write-for-administrators.md) - A Core feature request stub. POST /rates and PATCH /rates/{id} are ServiceAuthorise, so only an AdmSuperUser can write the Rates & Fees values of a scheme through the API.
* [R24: Core does not check the first row of a table, so a quote with one row fails](core-issues/r24-empty-table-lookup-column-fails.md) - A Core request. Core skips _Row#0 of a table when it finds the rows to check, since 892c59cc9 (2026-11-30). A table with one row and a required column then fails with "This question is required", although the row has the answers. A lookup column in a table with no rows fails too, with "Value not found in DataLookup <id>".
* [R25: A lookup answer with a slash fails validation](core-issues/r25-lookup-answer-with-slash.md) - A Core request stub. An answer with the character "/" on a lookup question fails the check of a quote, also when the lookup holds the answer. Core puts the answer in the URL path of the lookup route.
* [R26: The proceed route shows no check of the present status](core-issues/r26-proceed-no-status-check.md) - A Core request stub. POST /quote/{id}:proceed sets a case record to Pending for each group down to Clients, and the Core source shows no check of the status before.
* [R27: The rating post refuses content that SchemeServe already holds](core-issues/r27-rating-post-refuses-empty-value.md) - A Core request stub. POST /ratings refuses an item with an empty value and a condition with the name Value. SchemeServe holds and returns live ratings with both, so a copy of such a rating by the API is not possible.

## Architecture & Structure

* [AI Workflow](ai-workflow.md) - How the `.agent/` skills, commands, and hooks work together to drive AI-assisted development from spec to shipped PR.
* [Documentation System](documentation-system.md) - How `docs/` is structured using OKF, how to query existing docs, and how to add or update a doc.
* [Harness Maintenance](harness-maintenance.md) - Why the harness drifts from the project it lives in. It explains the two tiers of drift, and when to check each one.

## Coding

* [Coding Standards](coding-standards.md) - Baseline coding standards for this project — principles, rule levels, and stack-specific conventions.
* [Testing Patterns](testing-patterns.md) - Testing patterns for this project — where tests live, mocking, fixtures, and the Prove-It pattern for bug fixes.

## Quality & Review

* [Security Checklist](security-checklist.md) - Security review checklist for this project — rendering, auth, untrusted data at boundaries, secrets, and dependencies.
* [Performance Checklist](performance-checklist.md) - Performance review checklist for this project — re-render/recompute discipline, request patterns, list handling, and bundle/artifact impact.

## Git & Workflow

* [Trunk-Based Development](trunk-based-development.md) - Rules and workflow for integrating code frequently into trunk via short-lived branches.

<!-- Add sections here as project-specific docs are written (architecture, data patterns, UI conventions, etc.) — see update-docs. -->
