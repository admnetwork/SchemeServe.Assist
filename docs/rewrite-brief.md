---
type: Reference
title: Rewrite Brief
description: Decisions and the load-act-apply contract of the SchemeServe Assist rewrite. It also gives what carries over from ss-intent-assistant, what is dropped, the slice order with the results, and the open decisions.
tags: [architecture, reference, stack]
timestamp: 2026-12-27T00:00:00Z
---

# Rewrite Brief

- [Status](#status)
- [Decisions](#decisions)
- [The loop contract](#the-loop-contract)
- [Where the code runs](#where-the-code-runs)
- [Carry over](#carry-over)
- [Drop or redo](#drop-or-redo)
- [Model limits](#model-limits)
- [Deployment](#deployment)
- [Underwriter needs](#underwriter-needs)
- [Slice order](#slice-order)
- [Open decisions](#open-decisions)
- [Sources](#sources)

## Status

Draft, 2026-11-25. Nic gave the decisions below in a question and answer session.
The code layout and the underwriter features are proposals.
This brief replaces `START-HERE.md`, `APPLICATION.md`, and `DELIVERY.md` from 2026-10-31.
The originals are in `ss-intent-assistant` git history under `next-iteration/`.

## Decisions

| Topic | Decision |
|---|---|
| Scope of the first release | Full scheme builds, cases, and submission ingestion, as one joined-up product. Scheme copy, synthetic submissions, and voice stay in. |
| Parked | Claims. Payments were parked until 2026-12-24. They are now slice 16 (Nic). |
| Removed | Agent access to product capabilities and bounded agent delegation. They conflict with the rules below. |
| Product rules | All of the experiment's rules stay: the browser makes every SchemeServe call, only `Confirm` writes, no case or client data is persisted. Live was read-only until 2026-12-23. Now the deployment is the gate, and only local dev blocks writes to live (Nic). |
| Session cookie | Under a SchemeServe hostname the browser sends `ss_access` to the Worker. The Worker may check it for access. It never calls SchemeServe with it, never stores it, and never forwards it. This follows the pattern of the other Workers. |
| Fixtures | The two Acturis workbooks may be committed as test fixtures. The real broker presentations are never committed. A fixture made from one must have every identifying feature removed first. |
| Slices | Nic tests in the UI early and often. Each slice ends with a feature that he can use in the UI. |
| Model measures | New measures are needed. Every model that the experiment measured is retired. |
| Model use | Workers AI only, behind one adapter. Remove self-imposed caps on tokens, reasoning, and effort. Use code and API calls to build a curated context. |
| Later model | Claude through Azure Foundry, when Nic has access. The adapter must allow it. |
| Sign-in | Two modes: the `ss_access` session under a SchemeServe hostname, and the tool's own login with an environment choice elsewhere. |
| Code home | This repository. The Worker package copies into the Workers repo for deployment. |
| UI | Standalone first. A Mono remote comes later and calls the same API. |
| UI design | A new design around the loop. Nic accepted the handoff on 2026-11-25. See `design/README.md`. |
| Harness | The template, installed without changes. Harness ideas are parked in the template's `docs/intent/`. |
| Real scheme builds | Nic uses the experiment for current builds. The rewrite does not wait for them. |
| Agent sessions | They read `../SchemeServe.Core`. They do not call the SchemeServe APIs. For the database, the agent drafts a query and Nic runs it. |
| Access | `Administrators` and `AdmSuperUsers` may open Assist, for now. The Worker checks this on the server. |
| Test runner | vitest. The Mono repo uses it too. |
| Job and ledger state | Browser storage, for now. The experiment never fully solved the copy ledger and the change of ids between environments. Slice 7 designs them again as the import map and does not port them. |
| Workers AI approval | Nic has approval. The open note in the Workers repo is out of date. |
| Remote | None yet. Nic adds one when he needs it. |
| Commit trailer | None, as in the experiment. |
| Rule test | In scope, in slice 3. Assist works out what the rules would do on a case. It asks the person for a fact that the case does not hold. |

## The loop contract

Every workflow is one loop. One loop produces one proposal.

| Stage | What it does | Who does it |
|---|---|---|
| Load | Reads context with plain API calls. Records each source: what, where, when, and size. | Browser, with the person's token. |
| Act | Turns the context into a proposed change. Uses code where code can do it, and a model where it cannot. | Worker. It makes no SchemeServe call. |
| Apply | Writes the changes of the `Confirm` in order. Reads the record again and compares it with the intent. | Browser, after `Confirm`. |

A proposal has four parts. Each workflow fills the same parts. The UI shows them in the same places.

1. **Context.** The sources that were read, and what was not read.
2. **Action.** The method (code or model), the coverage of each unit of a sliced job, the evidence, the open questions, and the blocking issues.
3. **Change.** Ordered steps. Each step has an operation, a target, before and after values from the record, a destination binding, and its check results.
4. **Result.** Per step: done, failed, held, or not run. Then the read-back and the side effects.

The experiment had at least eight separate `Confirm` surfaces. The rewrite has one step runner and one `Confirm` surface.
The experiment's `runSteps` runner and typed step plan are the model for it.

## Where the code runs

The browser makes every SchemeServe call, so Load and Apply are browser code. Act is Worker code.
Both sides need the same domain logic. The experiment had no build step, so it mirrored limits and types by hand.
The rewrite has a build step. One TypeScript domain library serves both sides.

Proposed layout inside `ss-assist-app/`:

| Part | Holds |
|---|---|
| `domain` | Pure code: operations, apply, validators, diff, step plans, compare, evidence checks. No network. |
| `client` | The SchemeServe API client, the session, the environment binding, the write allowlist. Browser only. |
| `worker` | Routes, the model adapter, the access check, document conversion. |
| `ui` | The React workspace. |

The Worker receives scheme data, transcripts, attachment text, and a case's answers for the length of one request.
It stores none of the case or client data.
Job and ledger state lives in browser storage for now. It holds ids and scheme configuration only.
A sliced model job that outlasts one request may still need a Durable Object. Decide that in the slice that needs it.

## Carry over

These designs worked in the experiment. Carry over the design, not the code.
Paths are in `../ss-intent-assistant`. Read them as a reference.

Do not port the domain code. It is about 6,600 lines, and many of its rules are guesses.
The experiment inferred its checks from one finished scheme, because it could not read the API source.
Its own rules document records unknowns and one rule that was later reversed.

Build the domain library from the contract instead:

- Take the types from Core's question-set models.
- A fail check is something that Core rejects at save or publish. Cite the file and line.
- A warn check is an underwriter convention. Name its source.
- Use the experiment's 16 fail rules and 17 warn rules as a list of candidates. Keep one only if Core or a convention supports it.
- Add an operation only when a slice needs it.

Scheme side:

- One pipeline for a model's proposal and a person's edit: small operations, apply to the record, check, diff. See `src/operations.ts` and `evaluate()` in `src/routes/apply.ts`.
- The candidate checks: `src/rules/`. The rules in words: `docs/scheme-rules.md`.
- Before and after from the record: `src/diff.ts`.
- Save, then read back and compare: `runConfirm` in `public/save.js`.
- Ordered steps that pass produced ids to later steps: `public/steps.js`, `public/config.js`.
- The copy plan and run split: `public/copy-scheme.js`, `public/copy-run.js`. Use them as a reference only. Nic's view is that the ledger and the id mapping between environments were never fully solved.
- Compare and shared rule equality: `public/compare.js`, `public/rule-match.js`.
- The slicing that worked for builds: the plan call sees titles only. Each page call sees a name index and its own section of the specification.
- The model adapter interface and the fake binding: `src/model.ts`, `src/decision.ts`, `test/fake-ai.ts`.

Case side:

- The typed step plan, `validatePlan`, and the step states: `public/case.js`, `public/case-steps.js`.
- The "200 is not success" checks on quote and status.
- `quoteAnswers`, which builds both the dry-run body and the write body.
- The naming rules for table cells and composite parts: `docs/api-shape.md`.
- The evidence contract for submissions: facts, dispositions, and the quote check in `src/case/mapping.ts`.
- The step opt-out cascade.
- The deterministic Replay writer for test submissions: `public/submission.js`.
- The document viewer for templates and produced documents: Markdown, CSV, QSD, JSON, HTML, and PDF. See `public/doc.js` and `docs/documents-panel.md`.

## Drop or redo

| Item in the experiment | Why it existed | In the rewrite |
|---|---|---|
| `public/index.html`, 9,199 lines, about 110 components | No build step | React components with Vite. |
| 8,874 lines of hand-written `.d.ts` shims, and limits mirrored between `src/` and `public/` | No build step | One domain library. |
| Page tests that read source text without a DOM | No build step | Component and browser tests. |
| `docs/api-shape.md` (2,064 lines) and `docs/open-checks.md` (502 lines) of probed contracts | No access to the API source | Answer from Core. See [Core Contract Questions](core-contract-questions.md). |
| Trailing-slash rules, dry-run discovery rounds, placeholder-option heuristics | Contracts were probed | Read the contract in Core, then write the simple code. |
| The insurer readiness gates, about 1,500 lines, never opened | The create contract was unknown | Read the contract first. Build only what it needs. |
| Guards added after incidents: revision checks on every call, stale-reply counters, write locks across both modes | Each fixed one failure | Keep the binding check and the write allowlist. Design the rest once, in the client. |
| Tests: 82,441 lines for about 50,700 lines of code | Guards and source-string tests | Test the domain library hard. Test each loop once in a browser. |
| The domain code: operations, apply, diff, and checks, about 6,600 lines | Checks were inferred from one scheme and from probes | Build a new library from Core's contract. See [Carry over](#carry-over). |
| Build mode and Case mode as separate workspaces | Grew that way | One workspace. A scheme and a case can be open together. |
| Fluid panels | Approved, never built | The new design decides the panels. |

Do not port the parts that never ran against a real API until their contract is read in Core:
insurer creation, the deterministic target updates, and the rule update.

## Model limits

Nic's instruction: do not limit a model artificially. Slice large jobs well. Use code to curate the context.

Remove these self-imposed limits. The experiment's values are in `src/model.ts`, `src/prompt.ts`, and the route files.

- Output caps of 8,192, 32,768, and 65,536 tokens.
- Reasoning and thinking settings that were turned down or off.
- The early refusal at an estimated 3.5 characters for each token.
- Character caps on the transcript, the attachment, the grounding, the read-back, and the case answers.
- The curated-slice budgets: 32,000 characters, 12 pages, 200 rows.
- The gap parts of 60 units and 7,500 output tokens.
- The silent cut of a case's answers at 24,000 characters.

Keep these, because the platform sets them:

- Each model's context window.
- SchemeServe rate limits: the pacing between writes and the retry on 429. Check the real limit in Core.

Two cautions:

1. Some limits were reactions to real failures. Thinking used the whole output cap. A rating call for 13 groups timed out. A call that did not stream stopped at about 235 seconds, so every model call streams. Slicing stays where it helps the quality, the check of each unit, or parallel work.
2. Every model that the experiment measured was retired on 2026-11-20. The current defaults are not measured. The first model task is an evaluation set, not a prompt.

Measure by coverage, not by difference count. The best measured build kept 42 of 76 questions, with a simulated `Confirm`.
No submission mapping reached an accepted proposal in 16 attempts.
These are the two results that the rewrite must beat.

## Deployment

The standalone app deploys through `../SchemeServe.CloudFlare.Workers`. Its rules differ from the experiment's.

| Concern | Workers repo rule |
|---|---|
| Folder | `workers/ss-assist-app`, deployed as `ss-assist-ui-dev`, `-labs`, `-beta`, `-live`. A deployed Worker name is `api` or `ui`, never `app`. |
| Packages | npm with a committed `package-lock.json`. Each folder stands alone. No pnpm. |
| Config | `wrangler.toml` only. A repo test rejects other formats. Each environment needs application logs enabled. Invocation logs are off, because they record the `ss_access` cookie. |
| Routes | `*.<env>.schemeserve.com/apps/assist` and `/apps/assist/*`. `workers_dev` and `preview_urls` are false. |
| Deploy | CircleCI, from `main` only. Dev deploys automatically after a merge. Labs, beta, and live each need an approval. Live also waits for labs. |
| Account | One Cloudflare account for all four environments. Workers AI use is shared with every other Worker. |
| Access | The Worker must enforce access on the server. The launcher's check only changes what it shows. |
| Launcher | Add an entry to `workers/schemeserve-apps/app_manifest.json`. |
| Examples | `the-codex` for TypeScript, Workers AI, and a Vite UI. `biscuits` for one Worker that serves UI and API. |

No Worker in that repo uses Durable Object job state with assets and Workers AI together. Expect hand-written migrations.
Someone with dashboard access must create the four Builds connections.

The embedded version is a federated React remote in `../SchemeServe.Frontend.Mono`.
It must live in that repository, because it builds against private workspace libraries.
It calls the Worker's API with `fetch`. `apps/ardenlogs` is the example to copy.
It deploys through Azure DevOps, separately from the Worker.

## Underwriter needs

Nic's direction on 2026-11-25: the needs of the internal underwriters are critical, and so is help with a client's panel of insurers.

Nic's priorities, also 2026-11-25:

- Bulk moves for new products come first: copy rules and other configuration to a new scheme, and add an insurer across many schemes.
- Any-insurer rules are key to those moves.
- Edit and disable of a rule in place is a much lower priority.
- Nic manages the team that owns the Core APIs. He raises a Core change in Favro when one is needed. None is raised yet.

Sources: the session of 2026-11-23 with James (Bespoke schemes) and Ben (DOA schemes), and a reading of `../SchemeServe.Core` at commit `247c7db`.
Core calls the legacy library for rule execution, rating, and referrals. That library has no source in the repository, so some answers stop there.

### What the API allows today

| Area | The API can | The API cannot |
|---|---|---|
| Rules | List a scheme's rules in priority order. Read one rule with its conditions and actions. Create a rule. Change the rows of a rule's existing conditions, actions, and parameters. | Save a change to a rule's insurer, enabled flag, priority, record type, or status: `PATCH` does not write the rule row. `DELETE` a rule. List the condition and action types. Import or copy rules. |
| Rule runs | Nothing without side effects. | Run rules as a test. Say which rules fired. `:validate-all` checks the question set only. |
| Endorsement library | Full create, read, update, and `DELETE`. Change an endorsement's insurer. | - |
| Endorsements on a case | List them. | Add or remove one. Tell an automatic one from a manual one. |
| Referrals | List them, with cleared ones. | Clear one. Run rules again without a new referral. |
| Insurers | Create, read, update, and `DELETE`. Attach to a scheme and detach, through `PATCH /schemes/{id}`. | Check that a name is unique. |
| Quotes across insurers | The platform picks the cheapest rates on a first premium quote. | Return a quote for each insurer, or name the insurer that won. |

**Any-insurer rules.** These are key. Whether the API can create one depends on the build.
On Core `master`, `InsurerId` must be 1 or more, so a 0 is rejected.
A fix that allows 0 exists on the branch `simon/fixed-Rules-validation` (commit `cc6b06df4`, 2026-11-05). It is not merged.
Nic reported that dev accepts 0, so dev probably runs that fix. Labs, beta, and live are unknown.
Question 21 in [Core Contract Questions](core-contract-questions.md) has the detail and the check to run.

What this means for a bulk move: a copy of rules writes to one environment. That environment must run the fix, or the API refuses each any-insurer rule.
This is not a new requirement. It is the same any-insurer limit, stated for each environment.
Where the fix is absent, Assist can offer one rule for each insurer on the scheme in place of the any-insurer rule. The person must choose that, because it multiplies the rules.

The underwriters also copy and move rules in the admin screens. Core has no route for that, so those screens use another path.

### Needs, and what Assist does about each

| Need, in their words | Today | Assist, with today's API | Needs a Core change |
|---|---|---|---|
| See all the rules. "121 Accelerant rules" spread over four selectors: scheme, insurer, record type, status. Private clients has 588. | Several browser tabs. | **Rules view.** One list of every rule of a scheme, in run order, with conditions and actions in words. The person can group and filter it by insurer, record type, and status. Search. Read-only, so it also works on live. | No. |
| Know that a change will not break a live scheme. | Memory and care. | **Checks in the rules view.** See the list below. | No. |
| "Rule testing functionality would be amazing." Today a rule must be switched on, in live, and run on a real case. | The formula tester in the admin screens, one formula at a time. | **Rule test on a case.** Assist reads the rules and works out what would fire on a chosen case, in the browser. See [Rule test on a case](#rule-test-on-a-case). | Not for this. R1 would give a true platform run later. |
| Start a variant scheme with the right rules. James makes one rule and copies it. Ben makes a baseline and pastes it to each scheme. Document names differ between schemes. | Copy and import in the admin screens. Import fails from beta to live. Ids break between sites. | **Copy rules as a proposal.** Create the rules on the destination with `POST /rules`. Map documents by name. Map endorsements, lookups, and insurers by id, and show every mapping for sign-off. | Any-insurer rules need the fix in R3 on the destination environment. |
| Move a rule from one insurer to any insurer. Tidy rules. Reorder them. | Create it again by hand. | Assist can create the new rule. Since R2 item 1 (2026-12-18), a patch can disable, reorder, or move a rule. No route removes a rule. | Yes. R2, items 2 to 4. |
| Keep one list the same in many schemes. Ben updates user and assignee lists in three rules pages on every scheme when staff change. | By hand, scheme by scheme. | **One change across schemes.** Find the list in every scheme, show each place, and write all of them after one `Confirm`. A list in a lookup uses the lookup write. A list in a condition's test value uses `PATCH`, which does save that row. | No. |
| Endorsements that stay right. Bespoke puts a remove rule before every add rule. Order matters. Each automatic endorsement has a manual twin (084A, 084M). | By hand. | **Twins and order.** Create the manual twin of each automatic endorsement in the library. Check that every add has a remove before it in run order. | No. |
| Change insurer on a case and clear the old insurer's endorsements, but keep the manual and bespoke ones. Ben wipes all of them in the rating file. | A wipe that also removes manual ones. | Show a case's endorsements, and mark the manual ones by their identifier convention. Assist cannot remove one. | Yes. R4. |
| Issue documents after a referral is cleared. Running the rules again throws the referral again. | Bespoke issues documents by a status change: User Saved for first premium, Invited for renewal. Invited is the admin screens' name for Pending. | **Follow the scheme's convention on cases.** A case proposal issues documents by a status step. It does not run the rules again. | A real fix needs R5. |
| Send documents to the right person. Rules at Quotation send only when the user is an agent. A hidden question holds the broker's email. | A pattern that James builds for each client. | **Starter rule set.** Offer this pattern as a proposal on a new scheme. Check for two rules that send documents at the same status to the same kind of user. | No. |
| Error messages that name the rule. | Read the activity log. | Nothing. | Yes. R6. |

Checks in the rules view. Each is a warning with its source, not a block:

- The same rule filed under two record types. James's convention is one rule under "Any type" with a formula on the record type.
- An add-endorsement action with no remove action for the same endorsement earlier in run order.
- An automatic endorsement with no manual twin in the library, where the scheme uses twins.
- A rule that names an endorsement, lookup, document, or insurer that does not exist on the scheme.
- Two document rules that can both fire at one status.
- An insurer on the scheme with far fewer rules than the others.

### Rule test on a case

In scope. Nic decided on 2026-11-25 not to park it.

Where it came from: James asked for a rule tester. He said: "even if it just points at a case and tells you what you're going to get".
He wants to test the rules that set answers, refer, decline, and change rates.
Today he must switch a rule on, in live, and run a real case.

The platform cannot run rules as a test. So Assist reads the rules and works out the result itself.
This is Assist's reading of the rules. It is not a platform run. The screen must say so.

How it works:

1. **Load.** The scheme's rules, the case record and its answers, and any lookup that a condition names.
2. **Act.** Code, not a model. Take the rules in run order. Evaluate each condition against the working answers. When every condition of a rule is true, apply its actions to the working state. A set answer changes an answer for the rules after it. A refer, a decline, an endorsement, a rate change, or a document goes into the result.
3. **Ask.** When a condition needs a fact that the case does not hold, ask the person. Example: "This rule checks if the user is an agent. Which do you want to test?" The answer applies to the whole test.
4. **Show.** For each rule: fired, did not fire, or not evaluated, with the reason. Then the combined result: answers set, referrals, declines, endorsements added and removed, rates and fees set, documents and emails that would be produced.

The person can also test a rule that is switched off, or a rule that is still a proposal. That is the test before go-live that James asked for.

Run order, from the grounding corpus: any insurer and any type first, then any insurer and a named type. Then a named insurer and any type, then a named insurer and a named type. Within one group the experiment recorded priority, then rule id.

What it needs first:

- The formula language. Formulas are C#-style expressions with references in square brackets, such as `[MP_BuildingSI_Cover]` and `[Record.InceptionDate]`. Assist needs an evaluator for the subset that rules use.
- The list of condition types and action types, with the parameters of each. The grounding corpus has tables of both ids.
- The mix of condition types on real schemes, to choose which types to support first. Query C gives this.

Limits to state on the screen:

- It does not run the rating file, so it cannot give a premium. It reports "sets rate X to Y".
- A condition type that Assist does not support shows "not evaluated". It never shows a guess.
- It can differ from the platform. The check below measures by how much.

**Check against history.** Run the test on cases that the platform has already rated. Compare the referrals and endorsements that Assist predicts with the ones on the case record. Show the agreement for the scheme beside every test result. A low score tells the person not to trust the test for that scheme.

The same result feeds the consequences block of a case proposal: the documents and emails that a status step would produce, marked as Assist's reading.
Each document in that block opens its template in the document viewer, so the person can see it before `Confirm`.
The experiment had the viewer. It never had the list: its plan called that the automation preview, and Nic skipped that phase on 2026-10-14.

### The panel of insurers

Nic agreed with this understanding on 2026-11-25: one client offers its schemes through several insurers and wants the best result for each quote.
Every insurer on a scheme needs its own set of everything that carries an insurer id.
The client is adding a new insurer across many schemes now, by hand.

| Per insurer | Where it lives | Assist can write it |
|---|---|---|
| The insurer on the site | `POST /insurers` | Yes. Assist must check for a duplicate name, because the API does not. |
| Membership of the scheme | `PATCH /schemes/{id}`, add and remove on the insurers path | Probably. The experiment saw a 500 on this route with a partial write. Read the code path first. |
| Rating file | One for each insurer, risk group, and record type | Upload contract not yet read. |
| Rates and commission | `SchemeRates` by insurer | No. Service access only. |
| Rules | `InsurerId` on each rule | Create only. |
| Endorsements | `InsurerId` on each library entry | Yes. |
| Modifier values | `InsurerValues` on each modifier in the question set | Yes, through the set save. |
| Risk group default insurer | `DefaultInsurer` | Through the set save. Somebody must check this. |

Proposed features:

1. **Add an insurer across schemes.** This is the first feature. One proposal covers many schemes. Create or pick the insurer, and attach it to each scheme. Then copy another insurer's endorsements, rules, and modifier values with the ids mapped. The proposal shows each scheme as a group and lists what it cannot copy, such as rates. A failure on one scheme does not stop the others.
2. **Panel view.** Later. A grid for one scheme: insurers across, the rows above down. Each cell shows a count and a state: complete, partial, or missing. A simple form of it is the read-back of feature 1.
3. **Compare insurers.** Later. Show two insurers' rules and endorsements side by side, with the differences marked.
4. **Which insurer won.** Later, and not possible today. The quote response names no insurer. See R7.

Adding an insurer is a copy inside one scheme with an id mapping. It is a smaller form of the scheme copy, so it comes first.

No route attaches an insurer to an existing scheme today. `PATCH /schemes/{id}` always gives 500, so feature 1 waits for [R12](/docs/core-issues/r12-scheme-patch-not-implemented.md). A scheme copy is not affected: `POST /schemes/` takes the insurer ids of the new scheme in its body. The experiment did this on dev on 2026-10-21.

### Requests for Core

These are the backend changes that the needs above depend on. None is in Assist's scope.

| Id | Change | Unlocks |
|---|---|---|
| R1 | A rule run with no side effects on a case record. It returns the rules that fired, the referrals, the endorsements, and the documents and emails that would be produced. | The rule tester. The consequences block on every case proposal. A safe test before a rule goes live. |
| R2 | `PATCH /rules/{id}` saves the rule row. Add a `DELETE` or a working disable. Checked in Core `247c7db` on 2026-11-26: `RulesData.Update` (`RulesApi/DAL/RulesData.cs:67-78`) builds the row and never writes it, so `Enabled`, `Priority`, `InsurerId`, status, and record type do not change. It writes the values of the existing conditions, actions, and parameters (`:179-195`), so an edit of those values works today. It cannot add or remove a condition or an action. `DELETE /rules/{id}` always gives 404 (`RulesApi/Controllers/RulesController.cs:110-113`). The row write is done: `220c49b84`, 2026-12-18, on every environment. See [R2](/docs/core-issues/r2-rule-patch-skips-row.md). | Move, reorder, disable, and tidy rules. |
| R3 | Merge the existing fix that accepts `InsurerId` 0 on `POST /rules`, and deploy it to every environment. Checked on 2026-11-26: `RuleBase.InsurerId` has `[Range(1, double.MaxValue)]` on master (`RulesApi/Models/Rule.cs:24`). Done: Simon merged PR #611 to master as `73a86e308` on 2026-11-26. See [R3](/docs/core-issues/r3-rule-post-insurer-zero.md). | Copy a whole rule set through the API. This is the one request that the bulk moves depend on. |
| R4 | A flag on a case record's endorsement: automatic or manual. A removal that keeps manual ones. | Change insurer on a case without loss of manual endorsements. |
| R5 | Generate documents without a new referral after a referral is cleared. | Remove the status workaround. |
| R6 | Name the rule in an error and in the referral text. | Faster fault finding. |
| R7 | Return the insurer that a quote selected, and the result for each insurer. | "Best foot forward" on the panel. |
| R8 | A route that lists condition and action types. | Rules in words without a database query. |

R9 and later requests are in [Core requests](core-issues/README.md).

R1 gives the most value. It serves the underwriters' first request, the CEO's request to see documents and emails before `Confirm`, and the dry run that the case flows lack.

## Slice order

Nic approved this order on 2026-11-25, including the two changes after his note on underwriter needs:
the rules view is slice 3, and the insurer work is a slice of its own.
On 2026-11-27 Nic joined slices 5 and 6 as slice 5, with ingestion first.
On 2026-11-27 Nic also made slice 7 the scheme export and import, and cut slices 9 and 10 to what it leaves.
On 2026-12-03 Nic dropped slice 9 because of the auth and security issues of a read from a second environment. The bundle compare is part of slice 11. The numbers of the later slices stay.
On 2026-12-03 Nic added slice 2a for the feedback of the first user who is not an AdmSuperUser.
On 2026-12-04 Nic added slice 14, usage and cost logging, for the CTO's request. It gates the deploy to labs and beta, so its work comes before that deploy. The number gives no order.
On 2026-12-14 Nic added slice 15, the system id change, because scheme builders change system ids often.
On 2026-12-24 Nic added slice 16, payments. On the same day he approved the spec and the plan of slice 13.
On 2026-12-26 Nic put slice 18 before the rating generator of slice 12 part B, because the rules inform the ratings.
On 2026-12-30 Nic added slice 19. V1 matches its designs first, with the logic split from the view. The V2 build from a specification comes after it, as its own slice.
Each slice ends with a feature that Nic can use in the UI on dev.
Scheme work and case work alternate, so the product joins up early.

| Slice | Outcome | Why here |
|---|---|---|
| 0. Skeleton | The package in Workers repo form. Worker and React shell. Both sign-in modes. The session and environment binding. The model adapter with a fake. The proposal contract and the workspace frame. A deploy to dev by copy. | Everything depends on it. |
| 1. Domain library | A new, small library built from Core's contract: question-set types, the parser, the name index, and the first checks. It is not a port of the experiment's code. In the UI: open a scheme and see its pages, questions, and check results as context. No writes. Also E1, the evaluation of one change, which gates slice 2. | Needs no model in the UI. Gives the first thing to test in the UI. Later slices add operations and checks as they need them. |
| 2. Scheme edit | The apply and diff pipeline with its first operations, on the one-change shape from E1. Load a question set, propose one change, `Confirm`, read back, Publish. | The loop that ran on dev first. Nic moved apply and diff here from slice 1 on 2026-11-25, because slice 1 has no operation. |
| 2a. Feedback from user | Fix what James found on dev on 2026-12-03. For proposals: coverage of multi-page columns and a column update, the list of planned changes, the history lines, and the previous proposal. For the page: the context refresh, the model time, the import page, the session warning, and the layout. Also the rules check of two document rules, Clarity, and R9. See [the spec](specs/doing/slice-2a-feedback-from-user.md). | Most items are slice 2 follow-ups. The first user outside the build team found them. |
| 3. Rules view and rule test | Every rule of a scheme in one view, with the checks. Then open a case, read-only, and test the rules on it. | The underwriters' first two requests. Needs only reads, so it also works on live. |
| 4. Case status | Find a case. Show its records and answers as context. Then one status change with read-back. | The smallest full case loop. Slice 3 already opens a case. |
| 5. Ingestion and quotes | A text submission mapped to answers, with the facts review and a dry run by Core's validation. Then a new business quote, the file attach, an adjustment, and a renewal, each after one `Confirm`. Then PDF and DOCX. E3 gates the model. See [the spec](specs/doing/slice-5-ingestion-and-quotes.md). | Closes the gap the experiment never closed. Nic joined the old slices 5 and 6 on 2026-11-27, with ingestion first. |
| 6. None | The old slice 6 is part of slice 5. The numbers of the later slices stay. | - |
| 7. Scheme export and import | Export a whole scheme or a cut by kind, risk group, or insurer to files, signed in to the source environment only. Import the files on dev, labs, or beta as a new scheme, with insurers created or mapped. No second sign-in. See [the spec](specs/doing/slice-7-scheme-export-import.md). Manual twins, one change across schemes, and the starter rule set move to a later slice. | The bulk move for a new product, and the only route today to give a scheme a new insurer. Nic changed this row on 2026-11-27. |
| 8. Insurer across schemes | Add an insurer to many schemes by copy from another insurer. The panel view and the comparison come later. | A client does this by hand now. A small copy with an id mapping, before the large one. |
| 10. Copy gaps | What slice 7 leaves: rating lookups over the size limit, the template cases that slice 7 blocks, and import into an existing scheme. See [the spec](specs/doing/slice-10-copy-gaps.md). Replace of a matched rule waits for Core R2. | Slice 7 does the main copy. Needs contract answers first. |
| 11. Build from specification | A bulk endorsement load from a readable endorsement file. A build of the question set from a written specification, with tables or in plain language, and a check of each question against its words. A deterministic import for Acturis data-capture workbooks. A bundle compare. Built on 2026-12-27. See [the spec](specs/doing/slice-11-build-from-specification.md). | The hardest model work. An approved answer key measures it. |
| 12. Gaps and rating | Close gaps on top of slices 7 to 11. Part A: every live rating and every rate of a scheme in the bundle, mapped on import. Until Core R21 is on the target, the import posts the First Premium ratings and gives mapped rating files for the others. An AdmSuperUser import writes the rates. Part B: the rating generator. The model reads the rate tables of a specification, and code builds the ratings. See [the spec](specs/doing/slice-12-ratings.md). | Composition of earlier slices. Core and database access make the rating draft much better than the experiment's CSV draft. |
| 13. Chat, voice, and generation | Writes on live. A chat that starts any action except a write. Reports, voice, and author notes. A product specification and synthetic submissions. Removal of personal data. Excel tables, and "Get quote" after Publish. Built on 2026-12-27, except Tasks 19 and 41. The chat is on for dev only. See [the spec](specs/doing/slice-13-chat-and-generation.md), [Chat](chat.md), and [the result](#the-result-of-slice-13). | Nic approved the spec and the plan on 2026-12-24. It uses the proposals, the rules view, and the ingestion of the earlier slices. |
| 14. Usage and cost logging | One usage event for each model call and each job: tokens, neurons, duration, outcome, site, user, job, workflow, and input size. The Worker writes each event to Arden through the logs sink, with its own System token. Core counts the SchemeServe calls of a job by the job's correlation id. An AdmSuperUser-only usage page in Assist reads Arden and gives the cost for each site, workflow, and job, with a CSV export. See [the spec](specs/doing/slice-14-usage-cost-logging.md). | The CTO blocks the deploy to labs and beta until SchemeServe can monitor the usage cost. Nic added it on 2026-12-04. It comes before the labs deploy. |
| 15. System id change | Change the system ids of questions and columns. One proposal updates each reference in the set, the rules, the ratings, the rates, the email templates, and the endorsements. A failed write continues from the failed step. See [the spec](specs/doing/slice-15-system-id-change.md). | Scheme builders do this often, during the build and on schemes in use. Nic added it on 2026-12-14. |
| 16. Payments | An own provider layer in place of Spreedly, with Opayo and Stripe behind it, and a first test payment on dev. See [the idea](specs/idea/slice-16-payments.md). | Nic added it on 2026-12-24. A broker can have to prove a payment before a case goes on cover. It has no spec yet. |
| 17. Faster export and import | An export that can leave out old rules, continues after a failure, and finds the fastest safe pace. An import that writes only the difference to a scheme that exists. See [the idea](specs/idea/slice-17-faster-export-import.md). | Nic asked for the stub on 2026-12-24. It has no spec yet. |
| 18. Rules, warnings, and endorsements from a specification | The referral rules, decline rules, warnings, and endorsements of a specification, on top of the question set of slice 11. See [the spec](specs/doing/slice-18-rules-from-specification.md). | Nic expected them in the build on 2026-12-25. It comes before slice 12 part B. Nic approved the spec on 2026-12-26. |
| 19. V1 matches its designs | Match each panel of the current UI to its accepted design, from the recorded test loop. Before each match, move the logic out of the view, so that a second UI can use it. See [the spec](specs/doing/slice-19-v1-design-match.md). | Nic asked for it on 2026-12-30. The panels are far from the designs, and V2 needs the logic apart from the view. |
| Maybe. Page and risk group edit modes | Edit pages and risk groups in place, as the Mono question set editor does. See [Question Set Editor Review](question-set-editor-review.md). | Only if time allows. Nic's choice on 2026-11-26. |

### The result of slice 13

The phases came in this order:

1. **Writes on live.** Only local dev blocks a write to live.
2. **The chat.** It reads, explains, and opens views and proposals. Only `Confirm` writes. The person chooses real data or hidden personal data.
3. **Reports.** "Report a problem" and "Give feedback" make a report to copy or download.
4. **Voice and notes.** Speech gives text in the message box. An author can save a note that says why an item is as it is.
5. **The product specification.** One document for the account, for one insurer, or for the build of a new scheme.
6. **Synthetic submissions.** Made-up answer sets and broker presentations, with a check of many sets.
7. **Removal of personal data.** A clean copy of a submission before the mapping. The rows of a lookup follow the data choice.
8. **Tables and "Get quote".** One Excel file with the tables of a scheme, and a quote directly after a Publish.

These parts are open:

- **Task 19.** Ben and Nic set the pass marks of the chat, and Nic picks the effort of Fast. The code has `high`.
- **Task 41.** The scenario file for QA waits for the changes that Nic brings.
- **The manual checks of Nic.** [The plan](specs/doing/slice-13-chat-and-generation-plan.md) lists them for each task and checkpoint.
- **The chat on labs, beta, and live.** It stays off until Checkpoint B3 of the plan.

## Open decisions

None on 2026-11-25.

The insurer id fix (R3) is on Core master since 2026-11-26. Nic deploys a branch of a service to dev and labs when a test needs it. Dev, labs, beta, and live run R3 and R2 item 1 since the master deploy of 2026-12-18.
The design handoff arrived and Nic accepted it. `design/README.md` records it and lists where the build differs from the artboards.

## Sources

- Nic's answers, 2026-11-25, in session and written into this brief.
- The session of 2026-11-23 with the underwriters, read in full from the transcript in `inputs/zoom-rec/`.
- A reading of the rules, endorsement, referral, insurer, and scheme code in `../SchemeServe.Core` at commit `247c7db`.
- Two read-only inventories of `../ss-intent-assistant`, made on 2026-11-25. Statuses come from its docs. No test or run checked them again.
- Read-only surveys of `../SchemeServe.CloudFlare.Workers` and `../SchemeServe.Frontend.Mono`, made on 2026-11-25.
- The 2026-10-31 analysis pack, for the lessons in its evidence tables.
