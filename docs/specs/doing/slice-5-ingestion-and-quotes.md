---
type: Guide
title: "Spec: Slice 5, ingestion and quotes"
description: Map a broker submission to the answers of the open scheme, with a facts review and a dry run by Core's validation. Then write it after one Confirm as a new business quote, an adjustment, or a renewal, and attach the submission file to the case record. Text first, then PDF and DOCX.
tags: [spec, slice-5, ingestion, quotes, cases, write, model]
timestamp: 2026-11-27T00:00:00Z
---

# Spec: Slice 5, ingestion and quotes

Status: approved by Nic, 2026-11-27. On 2026-12-24 Nic set the intent that an evaluation must prove high quality, also on real submissions. Read [Model Quality](../../model-quality.md) before a change to E3.
Source: slices 5 and 6 in [Rewrite Brief](../../rewrite-brief.md#slice-order). Nic moved ingestion before the quote slice on 2026-11-26 and joined them. Core facts cite `../SchemeServe.Core` at commit `247c7db`. R13 and R14 were checked again at `e4dafc793`.
Design: the S artboards in `design/handoff/assist-main-screen/`, from `design/PROMPT-ingestion-quotes.md`, received on 2026-11-27. The build follows [design/README.md](../../../design/README.md#the-ingestion-handoff) for the layout, and [the differences](../../../design/README.md#where-the-build-differs-from-the-artboards) where an artboard shows what the platform cannot do.
Depends on: [Slice 4](slice-4-case-status.md) for the open case, the client search, and the status write. [Slice 2](../done/slice-2-scheme-edit.md) for the Confirm surface and the step runner. [Model Analysis](model-analysis.md) for E3.

- [Objective](#objective)
- [Decisions for this slice](#decisions-for-this-slice)
- [Assumptions to confirm](#assumptions-to-confirm)
- [Facts from Core](#facts-from-core)
- [The evidence contract](#the-evidence-contract)
- [Tech stack](#tech-stack)
- [Commands](#commands)
- [Project structure](#project-structure)
- [Module structure](#module-structure)
- [The loop](#the-loop)
- [Code style](#code-style)
- [Testing strategy](#testing-strategy)
- [Boundaries](#boundaries)
- [Success criteria](#success-criteria)
- [Risks](#risks)
- [Open questions](#open-questions)
- [Follow-ups](#follow-ups)

## Objective

A broker sends a submission. Today a person reads it and types each answer into the quote screens.
Assist reads the submission, maps each fact to a question of the scheme, and shows the evidence for each answer.
Core's own validation checks the answers before the person sees Confirm. Only Confirm writes.

The user is a SchemeServe staff member in `Administrators` or `AdmSuperUsers`. Agent sign-in comes later in the build.

The experiment never closed this gap. Its mapping got 0 of 16 attempts accepted in two batches, and its signed-in dry run never ran (`ss-intent-assistant/docs/submission-mapping-results.md:203-213`). It never wrote a quote from a submission and never uploaded a submission to a case.

User stories, phase 1, map a text submission:

1. With a scheme open, I paste or drop a text submission (`.txt` or `.md`). Assist shows it as a source with its size.
2. Assist extracts the facts. Each fact has a label, a value, and a quote from the submission. Code drops a fact whose quote is not in the submission.
3. Each fact has a disposition: mapped to a question, not mapped, needs clarification, not relevant, or replaced by a later fact.
4. The facts review shows each fact with its quote and its disposition. A mapped fact shows the question text, the value, and any conversion, such as a full name split into title, first name, and surname.
5. I can change a mapped value, remove a mapping, or answer a clarification. Code checks my change as it checks the model's.
6. Assist runs the dry run: `:initialise` and `:validate-all` with the answers. The result shows Valid, or each invalid question with Core's message.
7. Confirm stays blocked while a fact is not resolved or the dry run is not Valid. Phase 1 writes nothing.

User stories, phase 2, new business:

8. With the dry run Valid, the proposal has one step: create a new business quote with these answers.
9. I pick an existing client with the slice 4 client search. With no pick, Core creates the client from the `Client.*` answers. A business or a charity becomes the client by its company name.
10. When the scheme sells through agents, I pick the agent. Otherwise Assist sends no agent, and Core uses my account.
11. After Confirm, Assist sends the quote and reads the new record and its answers. The result shows the case id, the record id, the status, the premium, and the referred mark. Each answer that Assist sent is compared with the stored answer.

User stories, phase 3, attach the file:

12. The proposal has a second step that depends on the quote: attach the submission file to the new case record.
13. I can turn the attach step off. The quote step does not depend on it.

User stories, phase 4, adjustment:

14. With an On Cover case open, I add a submission that changes the risk. Assist maps it against the case's current answers and proposes only the answers that change, with before from the record and after from the submission.
15. I set the effective date. The dry run uses `quoteType=Adjustment`. Confirm sends the adjustment and reads the new record back.

User stories, phase 5, renewal:

16. With a case open on a renewable scheme, I add a renewal submission. Assist proposes the changed answers. The dry run uses `quoteType=Renewal`. Confirm sends the renewal and reads the new record back.

User stories, phase 6, PDF and DOCX:

17. I drop a PDF or a DOCX. The browser reads a PDF with pdf.js, and the Worker converts a DOCX to text for one request and stores nothing. The text becomes the source, and phases 1 to 5 run on it as before. See "PDF transcript" under the decisions.

Out of scope: the "Get quote" link after Publish (moves to a later slice), a client create by `POST /clients`, a change to the client record, agent sign-in, a cancellation, a payment, a status change after the quote (slice 4 already offers it), OCR of image-only pages, voice input, and synthetic submission generation.

## Decisions for this slice

Nic's answers on 2026-11-26:

| Topic | Decision |
|---|---|
| Order | Ingestion comes before the quote slice. The two join as slice 5, "Ingestion and quotes". The brief's slice order changes. |
| Gate | Core's validation is the gate: `:initialise`, then `:validate-all`. No quote is needed to prove the mapping. |
| Writes | All of them, after Confirm: new business, the file attach, adjustment, and renewal. |
| Phases | 1. Text submission, mapping, facts review, dry run, no write. 2. New business. 3. Attach the file. 4. Adjustment. 5. Renewal. 6. PDF and DOCX. Each phase ends with a UI checkpoint. |
| Client | Pick an existing client with the slice 4 search, or let Core create it from the answers. The insured can be a person, a business, or a charity. The question set decides which. Core always stores it as the client. |
| Agent | An agent sells on behalf of our user. Assist asks for one only when the scheme needs it. Agent sign-in comes later. |
| Model gate | E3 gates the model in the UI. Nic accepts the E3 result before the UI calls the model, as for E6. |
| Numbering | Renumber. This is slice 5. The "Get quote" link moves to a later slice. |
| E2 | E3 alone gates the model. E2 is not built. E3 scores Clef's option choice on its own. |
| Clef | Clef proposes the option for a value that fits no option, and the Yes or No of an implicit gate. Above a threshold from E3, the control shows Clef's choice preselected. The person always decides. |
| Sign-off effort | The goal of the facts review: the person signs off with the least clicking, scrolling, and searching. The design pass works to this goal. |
| Live | Assist may send the validation check (`:validate-all`) on live. It is not a business write. It saves a copy of the request and the response on the platform. Nothing else is sent on live. Nic may open more of live later, when Assist has earned trust. |
| Design | A Claude Design pass first, for the submission drop, the facts review, the dry run result, and the quote proposal. Domain and E3 tasks start before the artboards arrive. |
| Real submissions | The files in `inputs/DataIngestionExamples/` may be used on labs, writes included. On dev, Assist uses synthetic submissions only. |
| Synthetic submissions | The agent writes them from the real files, with every identifying feature removed, and stretches them to fit the schemes on dev. |
| Core stubs | Raise R13 and R14 for the two defects in [Facts from Core](#facts-from-core). |
| Agent picker | Offered on every scheme. It is optional. |
| Attach visibility | The attached file is visible to agents and clients by default. The person can untick it. |

### Small mapping units

Nic decided on 2026-11-27, after the first real E3 run failed. That run sent one map-submission call for each case. Each call held the whole curated context of dev scheme 71616: 11 pages in scope for new business with 336 question entries, and the 2511 options of the trade lookup 10834. A column of a multi-row question is one entry. GLM 5.3 ran at the maximum reasoning effort. Each call failed after about 235 seconds with a Workers AI time-out. The job fit the window, but one call took too long.

1. Code slices the curated context into units of whole pages. A unit holds at most 120 questions in play, and it must fit the window of the model. The number comes from the [E3 runs of 2026-12-25](../../model-results.md#e3-the-size-of-a-unit-and-the-effort-2026-12-25), on one question set. Before, it was 40, and that number came only from the time limit of a call that does not stream. A page with more than 120 questions is a unit of its own, and a column of a multi-row question counts as one question. Code never splits a page and never drops a page. Units stay for two other reasons: they run at the same time, and a failed unit does not lose the other pages.
2. Each unit gets the whole submission and maps only to the questions of its own pages. The decision "Extract once" below changes what a unit gets.
3. The window check and the output reserve stay. A unit must fit both.
4. Units run in parallel, at most 4 at one time. The E3 runner keeps `--interval-ms` between the starts of two calls, and up to 4 calls can be in flight.
5. A FileLookup or a choice list with more than 255 options goes into the context as a long list, with no options. The prompt tells the model to give the value as the submission writes it. Code matches the value against the full list, with no regard to case or white space. A match maps to that option. No match gives a misfit with no Clef call, because Clef takes at most 255 options. Code never filters the list. The rows of such a lookup stay in the browser and the E3 runner. Since slice 13 Task 49, a value with no match goes to the model with the full list, but only with "Use real data".
6. The coverage lists every page once. `joinUnits` joins the units. A failed unit leaves its pages not covered. Nothing is cut silently. The browser job runner calls a failed unit once more after a wait, when the kind of the failure is `unavailable`, `rate-limited`, `failed`, or `bad-reply` (Task 9o, Nic, 2026-11-29). The first retry of a job waits 5 s, and each later retry waits 2 s more, up to 15 s. The wait and the retry count in the limit of 4. The model adapter still does not retry. A unit that fails again shows as failed, with "Try this unit again". The failure line shows the Workers AI error code as "platform error <code>" when the act route gave one. The adapter keeps only the HTTP status and the code, as numbers, and never the platform text.
7. Merged units can give one fact more than one disposition. The rule is in "Extract once" below. It replaces the first rule of 2026-11-27, which matched the facts of two units by their quote and value.

### Extract once

Nic decided on 2026-11-27, after the review of Task 9b. This replaces the match of facts by their quote and value.

1. **Extract.** A new model task, `extract-facts`, gets the submission alone, with no question set. It gives the list of facts: a quote, a value, and an optional short label. It uses `response_format` with strict on. Code gives each fact its id, `fact-1` and on. Code drops a fact whose quote, with white space folded, is not in the submission, and reports the place, the quote, and the value of each dropped fact (Task 9j).
2. **Map.** Each unit gets the fixed list of facts with their ids, the whole submission, and its own pages, in that order. The facts and the submission are the same for each unit of a job, so they come first and cached input applies to them (model analysis, rule 4). `sliceForModel` counts the fact list in each unit, as the act route does. It gives dispositions only for the facts that its pages take. It gives no `not mapped`. Code drops a disposition with a fact id that code did not give, a replacement that names such an id, or a destination outside the pages of the unit. Code reports each drop. A client destination belongs to the unit that holds the question of its Client type. A cover date belongs to the unit that holds the date question. When no page asks the date, the first unit takes the cover date.
3. **Join.** `joinUnits` merges the dispositions by fact id. A fact that no unit takes gets `not mapped` from code. The order of the states stays:
   1. `mapped` and `needs clarification` come first.
   2. Then `replaced`, then `not mapped`, then `not relevant`.
   3. One change: `replaced` from any unit wins over `mapped` and over `needs clarification` (review O1, and the coordinator's decision of 2026-11-27). A replaced fact is out of date, so a mapping of it or a question about it has no use.
   4. Two `replaced` claims that name different later facts both stay, so the check blocks Confirm (review O2). The same replacement is kept once. For `not mapped` and `not relevant`, the first claim stands.
   5. The same destination with the same value is kept once.
   6. A clarification with no destination from one unit, next to a mapping from another unit, does not block (review O2). The mapping wins, and the join reports the clarification.
   7. Two other dispositions of the first group are both kept. The check reports more than one disposition for the fact, and the issue blocks Confirm.
4. **E3.** The runner sends the extract call of each case once, then the units of the case with its facts. It scores the units that are done. It lists each failed unit with its pages and its error kind. An expected item on the pages of a failed unit scores as not covered, not as wrong, and the summary counts it apart (review R2). The totals also count each kind of join report: unknown fact, outside the pages, unknown replacement, and clarification set aside.

### Never-show questions and pages

Nic decided on 2026-11-27. Code leaves out of the curated context each question, column, and page whose Show triggers can never hold. A rule that code cannot evaluate keeps its target in the context.

Nic decided on 2026-11-27 to keep this rule as a named underwriter convention, the NEVERSHOW convention. Underwriters use a Show trigger such as `Start_Date` EQUAL `NEVERSHOW` to hide a question or a page for good. Core's date check backs the convention:

- Core's trigger compares the raw text of the answer (`QuoteApi/BLL/RuleEvaluationService.cs:141-143`, `:424`). A request can send any text to a date question, so the trigger alone does not prove that the text never comes.
- Core's check refuses text that is not a date in a date question, with "Please enter a valid date value" (`QuoteApi/DAL/ValidationData.cs:531-537`). So a request that passes the check never holds that text.
- The assumption: the context serves a quote that must pass Core's check. With that assumption, the rule never holds.

The facts from Core:

1. A String EQUAL rule compares the answer with the test value with no regard to case (`QuoteApi/BLL/RuleEvaluationService.cs:420-426`). With no answer, the answer is the empty text (`:141-143`).
2. A trigger holds only when each of its rules holds (`QuoteApi/BLL/InternalValidationServiceDataProcessor.cs:345-365`). A Show trigger that does not hold hides its target (`:367-376`).
3. The Show triggers of one question join with OR, and a Hide trigger joins with AND (`:215-225`, `:245-255`). So code leaves out only a target whose triggers are all Show triggers, each with a rule that never holds. A page with a Hide trigger stays.
4. The rule that code proves: a String EQUAL rule on a date question (`DatePicker`, `InceptionDate`, `ExpiryDate`, or `Client.DOB`), with a test value that is not empty, has no digit, and is not a date word (`[Now]` or `today`, `:20`). A valid answer of a date question is empty or a date, and a date has a digit. An example is `Start_Date` EQUAL `NEVERSHOW`.
5. A column of a multi-row question that never shows goes out too (`InternalValidationServiceDataProcessor.cs:337-343`).
6. The coverage lists a page that never shows as "never shown", not as "not covered".

On set 175267 for new business, code leaves out 3 pages (`Page8`, `Page9`, and `Page11`) and 119 other questions and columns. The context falls from 336 to 173 question entries. The units are: `Page1` with 22, `Page6` with 91, `Page5`, `Page2`, `Page4`, and `Page3` with 27, and `Page7` and `PageCalculation` with 33.

### Clef threshold

Nic decided on 2026-11-27, after the second E3 run: the Clef threshold is 0.80. At or above 0.80, the control shows Clef's option preselected. Before, the threshold was the sample value 0.85. `CLEF_THRESHOLD` in `domain/ingest/resolve.ts` holds it.

The evidence is the Clef score of E3 on 30 items: 18 misfits and 12 gates. One misfit had no Clef call, because its list has more than 255 options. It counts as not correct. Clef gave the right answer on 12 of 12 gates.

| Threshold | Preselected | Correct when preselected | Wrong and preselected |
|---|---|---|---|
| 0.80 | 17 | 16 | 1 |
| 0.85 | 15 | 15 | 0 |
| 0.90 | 12 | 12 | 0 |

At 0.80, Clef preselects 2 more items than at 0.85, and 1 of the 17 is wrong. The person always decides, and a preselected option stays editable. Clef-flash was worse than Clef on accuracy, and preselects fewer items at each threshold from 0.60. So Clef stays the model (model analysis, Clef rule 6). [Model Results](../../model-results.md#e3-run-2-small-units-2026-11-27) holds the full tables.

### Scheme conventions

Nic decided on 2026-11-30 (Task 9u): a pattern of the underwriters, such as the Heron answers on pub cases, stays a decision, prefilled like a Clef choice. A convention is a row of scheme configuration: a question name, a value, a condition, and a basis. It holds no case or client data.

1. Code checks each row against the set before use (`checkConventions` in `domain/ingest/conventions.ts`). The value must be an option of a choice question, after the HTML entity rule of Task 9q, or valid for the control type: a number, a `yyyy-MM-dd` date, `checked` for a tick, or text. A FileLookup value needs the options of its lookup. Code does not use a row with an unknown question, an unknown condition, a value that is not valid, or a second row for the same question. The source row counts these rows as "convention rows not used".
2. The only condition is `no-answer`: no fact, no default, no case answer, and no answer of the person, of Clef, or of code gives the question a value.
3. A Required, Invalid, or misfit decision with one part can show a convention. A conflict, a gate, and a derive decision never show one. A decision with a value that code derived, or with a proposal of Clef, shows no convention, because that value comes from the submission. The value must be an option of the decision's own control.
4. The row shows "Convention: <value>. Basis: <basis>" and the state "Convention. Not accepted yet." An option list shows the value with a dashed outline. Another control shows an Accept button. The value goes into the draft, with the source `convention`, only when the person accepts it. "Accept the N choices Clef made" does not accept a convention. "Accept the N conventions" does. A convention never overwrites an answer.
5. The context lists "Conventions: <source>" with the count of rows. "Copy the review as text" names the convention and its basis.
6. A basis names no product, because the person must not see the name of another product (Nic, 2026-11-30, Task 9x). Each basis starts "Convention for this scheme: " and can give a count of recent cases. A test checks each local file against a deny list of product names.

Sources (`ui/ingest/convention-sources.ts`):

- The local file `ss-assist-app/dev-conventions/<schemeId>.json` is a JSON array of objects with the text fields `question`, `value`, `condition`, and `basis`. A build reads it only when the build-time flag `VITE_ASSIST_LOCAL_CONVENTIONS` is `1`. Vite puts the value of the flag in the code at build time, so a build without the flag holds no row. To turn it on for `pnpm dev` or for a local `pnpm build` that wrangler serves, put this line in `ss-assist-app/.env.local`. Git ignores the file. Do not commit it.

  ```
  VITE_ASSIST_LOCAL_CONVENTIONS=1
  ```

  The source reads the file of any scheme in the folder. Task 9x has files for 2313 (pubs), 7452 (professional indemnity), and 15070 (household). `dev-conventions/README.md` says how the rows were made. The files are candidates for upload to the scheme lookup.

- The scheme lookup is a data lookup named `AssistConventions <schemeId>`, with the columns Question, Value, Condition, and Basis in that order. A data lookup belongs to the account, not to a scheme (`DataLookupsApi/Models/DataLookup.cs:41-42`), so the name holds the scheme id. The browser finds the one lookup with that name and reads it with the lookup reader. The lookup reader keeps no column names, so code reads the columns by position. The source is off on each environment until Nic switches it on in `LOOKUP_CONVENTION_ENVIRONMENTS`. When the build flag is on, the local file replaces the lookup.

### Mapping effort

The `extract-facts` and `map-submission` tasks run at the effort `high` on GLM 5.3 (measured 2026-12-25, confirmed by Nic on 2026-12-26). The act route sends it on these two tasks only. Every other act task sends no effort, so the model default `max` applies. A body cannot set the effort, and the route gives 400 for `effort` or `reasoning_effort` in a body.

The reason is the measure. With streams, `high` gives the same quality as `max`, with about 5 times less waiting time and about 4 times less cost. `max` has one run only. The time limit of about 235 s was the first reason (T9d, Nic, 2026-11-27). It is not the reason now, because a streamed call does not have that limit. At `low`, E3 found fewer destinations than at `high`. E3 must run with `--effort high` to match the act route. Model Results holds the tables of [2026-12-25](../../model-results.md#e3-the-size-of-a-unit-and-the-effort-2026-12-25) and of [2026-11-27](../../model-results.md#e3-at-the-effort-high-and-low-2026-11-27).

### PDF transcript

Nic decided on 2026-11-27 (T18b) that the browser reads a PDF with pdf.js, not the Worker with `env.AI.toMarkdown()`. `toMarkdown` gave one glyph for a ticked and an empty box, ran labels and values together, and merged table cells. The PDF never goes to the Worker. The Worker convert route stays for DOCX only. `pdfjs-dist` 6.5.438 is pinned, and Vite emits its worker script as an asset of the app, from the app's own origin.

Nic decided on 2026-11-27, after two reviews of code layout rules, that the text of a PDF is a faithful transcript. The reviews found layouts where rules that guessed labels, column headers, pairs, and tables gave a wrong tick or a wrong pair with no warning. So code makes no such claim. The model reads the transcript.

Nic decided on 2026-11-27, after the third review, that the transcript is in layout mode, as `pdftotext -layout` writes it. With " | " between runs, close Yes and No headers ran together, and the model could not tell which column a box was under.

- Each page starts with a "Page N" marker line. The lines follow in reading order: the items within 0.3 text heights of one baseline, in x order. A blank line separates pages.
- Each page has a character grid. The character width is the 10th percentile of the points per character of the text items of the page (Nic, 2026-11-27, round 4 of the review). A low percentile gives each item at least as many columns as it has characters, so that an item of narrow letters seldom pushes the item after it. The column of an item is round((x - left) / width), where left is the x of the leftmost item of the page.
- A tick box joins the nearest text line whose baseline is within 0.5 of the text height of the box. When a second line is less than 0.1 text heights further away, the page is not read.
- A box between two lines of one wrapped label joins the upper line (Task 9m, Nic approved the risk on 2026-11-29). This rule applies only to a box that is near no line, or as near two lines. All of these must be true: the two lines are adjacent, and their baselines are at most 1.3 text heights apart; the box is within 0.1 text heights of the midpoint of the two baselines; neither line has a box of its own; and on each line the text item nearest left of the box has the same x, within one character width of the page (the label column, review R3). The two lines of an attached pair then count as lines with a box. So a line that two pairs share, such as an option of a tight list with a midpoint box above it and below it, makes the page not read (review R2). Any other case is not read, as before. Risk: two short options of a tight list, with one shared box between them, look the same. Task 9n first moved the box to the last line of the label block. The re-review found that the block rule could attach the boxes to the next question, so that change was dropped (2026-11-29). Rule 11 of extract-facts tells the model to copy a value where the transcript writes it, also in the middle of a label that wraps, with the rest of the label as a quoteMore piece. Task 9p extends the rule from tick marks to any value, such as an amount on the first line of a wrapped label. Rule 11 is the one exception to rule 3, which says not to quote the label between the pieces: here a quoteMore piece holds the rest of the label.
- Each item starts at its column, after spaces. So a line in a right column stays indented, and a box stands under the column of its header. An item that touches the item before it joins it with no space. An item whose column is the end of the line so far gets one word space. An item whose column is before the end of the line so far is pushed, with one space.
- The guard of the columns (Nic, 2026-11-27, rounds 4 and 5 of the review): on a page with a tick box, the page is not read with the reason `column-shift` when an item of a line with a box lands right of its own column, by a word space too, or when an item of a line with no box, such as a header line, is pushed. With single-letter headers "Y" and "N" 3 columns apart, a box one column late stands under N. On a page with no box, a late item stays, because no tick can move. A line with no box below the last line with a box, whose items all have a height below 0.85 times the median text height of the page, is measured again with its own character width, the 10th percentile of its own items (Task 9m). When the line is in place on that grid, a pushed item does not refuse the page. A line in the body height, such as a "Yes No" header line, and a small-font column header over the boxes (review R4) keep the refusal. The transcript keeps the text of the line on the grid of the page. A line with a box keeps the grid of the page. Example: a footer in a smaller font, whose long first item pushes the next item on the grid of the page. An inline row "box Yes box No" reads only when each word stands far enough after its box for "[x]" and a space; a tighter row is not read.
- The column is at most 300, so that a page with a wide layout or a tiny character width cannot make a long line and blow the 200,000 character limit. On a page with a tick box, an item past column 300 makes the page not read with the reason `column-cap`. On a page with no box, the item stays at column 300, and no text is dropped.
- Each tick box glyph is `[x]` or `[ ]` where it stands, from a maintained glyph map (`src/domain/ingest/pdf-glyphs.ts`). Tick marks are not a value (Task 9t). Rule 12 of extract-facts gives the option word that the marked box stands for as the value, and keeps the marks in the quote. A mapped or misfit value of tick marks only never goes to Clef or to the body: on a choice question it is a misfit with every option for the person, and on any other question it blocks. A mark is "[x]", "[ ]", "[]", "(x)", "( )", or a box or tick sign (☐, ☑, ☒, ✓, ✔) alone or in brackets. White space alone and marks with words, such as "[x] Yes", are not marks only. Code proves the column of a marked box (Task 9v, Nic, 2026-11-30). When the value of a tick box fact is not in its quote, code reads the header line above the boxes, at most 18 lines with text up, on the same page. A blank line does not count and does not stop the search, because a transcript in layout mode puts a blank line between rows. The marked box must stand under one option word (Yes, No, Y, N, N/A), and that word must be the fact value. Code also proves the column by order (Task 9v follow-up, Nic, 2026-11-30). When the header holds exactly N option words, and each box line from the header down to the fact's line has exactly N boxes, box i stands for option word i from left to right. Either proof is enough. Follow-up 2 (2026-11-30) adds three cases. A quote at more than one place is proven when each place gives a proven reading and all readings are the same word. The header search crosses one page marker when only repeated page lines (text on at least 3 pages, with digits ignored, such as a page footer) stand between the header and the box lines, and then only the order proof applies. A quote piece that wraps over more lines is read on the one line of the piece that holds boxes. Then the answer goes to the body. Otherwise the decision preselects the model's value with the note "Code cannot prove which column the marked box stands for." The person's accept gives the person's answer. A box is attached to nothing. A Yes and No column table comes out as its own lines, with each box under its header, such as `Statement` with `Yes` and `No` over the line `Any losses in the last 5 years` with `[ ]` and `[x]`. An inline row comes out as `Intruder alarm` followed by `[x] Yes [ ] No`.
- Invisible text (Task 18e). pdf.js gives text in render mode 3 or 7 like visible text. An item whose font the page content draws only in such a mode is invisible. An invisible item that lies on a visible printed item of its line is left out, because the page shows the visible text there. An invisible item on no visible text stays, such as the text layer of a scan.
- Bold text is plain text. Quotes fold each run of spaces to one space, so `quoteMatcher` and `findQuote` read the layout mode.
- A page is not read for these reasons only: `no-text`, the page has no text layer; `unknown-glyph`, a box-like glyph that the map does not know; `rotated-text`, text that is rotated, sheared, upside down, or mirrored; `box-own-line`, a tick box more than half a text height from every text line; `box-between-lines`, a tick box as near two text lines; `column-shift` and `column-cap`, as above; `form-field`, a form field value that code cannot place (Task 18d). An entry of b or c under 1e-6 of a counts as 0, and an italic shear (b 0, c at most 0.35 of d) reads, because the text stays on its baseline from left to right. Code never moves a box to another line. The source row and a note before the decisions name each page not read. The list of pages not read is the input of the vision fallback (T18c).
- The limits stay: 10 MiB for each file and 200,000 characters of text. Text over the limit is refused, never cut.

- Form fields (Task 18d, Nic, 2026-11-30). A fillable PDF keeps the answers as AcroForm field values, not in the page text. pdf.js gives them only from `page.getAnnotations()`. The browser reads the visible widgets of each page and gives each value as a text item at its widget, in the font name `Assist form field`. The layout then reads them like printed text, with the same rules and the same character checks, so a value stands beside its label.
  - A text field gives its value, and a combo box gives the display value of each selected option, joined with ", ". A value has no control character: Assist removes the C0 and C1 control characters other than tab, and the bidi controls U+202A to U+202E and U+2066 to U+2069. In a field that is not multi-line, Assist removes each line break. pdf.js removes the first one only.
  - The item is where pdf.js draws the value. When the appearance of the field has text, pdf.js gives it with its position. That text is what the page shows, so Assist writes it at that position, also when it differs from the value, such as a formatted amount or "15%" (second review, 2026-11-30). With no such text, a single line is centred in the rectangle, at the x of its alignment (/Q), and multiple lines start at the top, one line under the other. The font size of /DA is the text height. An automatic size is (height - 2) / 1.35 for one line, and (height - 2) / n / 1.35 for multiple lines, where n is the larger of round((height - 2) / 16.2) and the count of lines. The width of a value is an estimate of its text, 0.5 font sizes for each character.
  - A check box gives `[x]` when its value is its export value, else `[ ]`. Each button of a radio group gives a box, ticked for the button whose value is the group value. The box takes the rectangle of the widget, and the tick box rules apply.
  - An empty field, a password field, a push button, a signature field, and a hidden field give nothing.
  - Two values that touch on a line get one space between them. They never join into one value.
  - The page is not read with the reason `form-field` when code cannot place a value. The vision model then takes the page. A field that gives nothing is never a reason. The cases:
    - a rotated widget or page, a zero-size rectangle, or a rectangle outside the page;
    - lines of a multi-line value that do not fit in the rectangle;
    - annotations that pdf.js cannot give;
    - a Format or Keystroke action with no appearance text, because pdf.js then draws the value, and the action can change what a viewer shows;
    - appearance text with no finite position;
    - a /DA font that is a symbol font, such as ZapfDingbats or Symbol;
    - printed text inside the widget on the line of the value;
    - a list box;
    - a radio group with a value and not exactly one ticked button on the page;
    - a value whose first line joins no printed line, such as a value between two label lines. A value under its label reads (second review): the nearest printed line above is within 3.5 text heights (Nic, 2026-11-30, Task 18e), its x range overlaps the x range of the value, and the nearest printed line below is further away than the line above by more than 0.25 text heights;
    - two values that overlap on a line.
  - A page whose only text is field values is not read with the reason `no-text`. A value with no label is not a transcript of the page.
  - A field value is untrusted text. The transcript holds it as text only. A value that is a ballot box glyph, such as "☒", reads as a tick box, as in page text.
  - The source row says how many values Assist read on the pages read, such as "97 form field values read.". A value is a text value or a ticked box. When the model finds no facts in a PDF with such values, the message says that a new drop of the same file gives the same text, and asks for the answers by hand.

Known risk (Nic, 2026-11-27, round 5 of the review): a box outside the band of its own row, nearer the label of the next row (probe 2a''), joins the next row. It is judged artificial, and no fix is planned.

E3 case s7 is the transcript of a synthetic PDF page with a Yes and No column table and inline rows. It measures whether the model reads the ticks.

The vision fallback (T18c, Nic's decisions of 2026-11-28):

- When the model maps a PDF, each page that the transcript marks "not read" goes to a vision model, `@cf/meta/llama-4-scout-17b-16e-instruct`. A page with the reason `no-text`, such as a scan, goes too. By hand, no page goes to the vision model.
- The calls start when the PDF is dropped, with no click, at most 2 pages at a time. The mapping starts only after each call is done or failed, so the facts come from the full text.
- The browser renders each page with pdf.js at 1600 pixels on its long side, as a JPEG at quality 0.9 (`page-render.ts`). The image goes to the `read-page` task of the act route for one request only. The body holds the image and the option words of the page, and no file name and no page number. The route takes a PNG or JPEG data URI of at most 6 MiB of characters. It logs no field and stores nothing.
- The model gives the lines of the page in reading order, with each tick box as `[x]` or `[ ]` in place, under a JSON schema of `{ lines: string[] }`. The default output limit of the model is 256 tokens, so the route sets `max_tokens` to the room left in the window of 131,000 tokens.
- The spike of 2026-11-27 showed that the model dropped the option "None" from both tick lists. So code checks each reply against the text layer (`page-vision.ts`). The boxes of one row pair as the reply check pairs the marks of a line (T18e): all with the item right beside them on their left, or all with the item right beside them on their right, whichever pairs more boxes. A tie gives the boxes of the row no word, so the page is "not checked". When no box of a row has an item right beside it, each box takes the nearest item on its left, else the nearest on its right. Each item serves one box. The option word is the word of the item next to the box: its first word when the item is right of the box, else its last word. Its state is the state of its box in the glyph map, or no state for a box glyph that the map does not know. Only the words go to the model. The states stay in the browser.
- The reply must give the option words of the text layer, "None" included, with the same states, in the same reading order (reviews R1 and R-A of 2026-11-28). Code pairs each mark of a line with the option word next to it, with no other word between. On a line, the marks all pair with the word after them, or all with the word before them, whichever pairs more marks. Each mark serves one word. So an option word in label text, such as "No" in "No. of claims", is not paired. The marked option words, line by line, must equal the option words of the text layer in reading order. A missing word, an extra mark, another state, and another order each fail. An extra mark is a mark beside an option word more than the text layer has, or a mark-like text that is not `[x]` or `[ ]` (see the allowlist below). On a complete page, it is also a mark that pairs with no option word, or a mark more than the page has boxes (third review of 2026-11-28). The check reads the reply lines as the transcript writes them: each line break starts a new line, and control characters are removed. A page of two columns can come back not read. That is a safe failure.
- The check covers the word, the state, and the order of each tick box. It does not check the question labels or the free text of the page. It compares the `[x]` and `[ ]` marks only, so free text with no mark that the model invents, such as "Smoker: Yes" or a lone "X", is not detected (review O-1 of 2026-11-28).
- An allowlist of marks (fourth review of 2026-11-28): a page can be "read" only when every mark-like text of the reply is a canonical `[x]` or `[ ]` that the check paired and compared. Code first splits each reply line at every line break (CR, LF, NEL, and the line and paragraph separators), applies NFKC, and removes each format character and each control character other than the tab. The check and the transcript use these lines. On any page, these count as extra: a combining mark after a bracket, a parenthesis, an `x`, or a space; a bracket or parenthesis group of at most 3 characters inside that is not exactly `[x]` or `[ ]`; each symbol of the Unicode class So; and each math symbol of the class Sm other than `+ < = > ± ~ | −`. Nic decided on 2026-11-28 to exempt the short groups and symbols of normal form text: a group whose inside is exactly one currency sign or `%`, 1 to 3 ASCII digits `0` to `9`, or 1 or 2 ASCII letters `a` to `z` or `A` to `Z` other than `x`, `X`, `v`, and `V`, such as "(£)", "(%)", "(12)", "(a)", or "(ii)"; and the symbols `°`, `©`, `®`, and the fraction slash U+2044, which NFKC makes from "½". Every other short group stays extra, such as `(x)`, `[v]`, `( )`, `[]`, and "(iv)", which holds a v. Any other letter keeps the group extra: a look-alike such as the Cyrillic "х" or "ʋ" (U+028B), and every letter with a diacritic. Any digit outside ASCII, such as the Arabic-Indic seven "٧", also keeps the group extra. So a square bullet or "(iv)" still makes a page not read. That is a safe failure.
- A box with a word as near on its left as on its right takes no word, so the page is "not checked".
- Code sees only the boxes that are glyphs of the text layer (review O-a of 2026-11-28). A box that the PDF draws as a shape is not in the text layer, so code does not check it, and a page with such a box can still be "checked".
- A reply that fails the check, a reply that does not parse, a model error, and an image that the browser cannot make leave the page not read. A page call has no time limit since 2026-12-24, because the 240 s came from the time limit of a call that does not stream. The person can stop the calls with "Remove the submission". While a page is open, the button "Go on without the open pages" starts the mapping without those pages. They stay not read, with that reason, and the pages already read stay. A late reply of such a page changes nothing.
- Nic's decision of 2026-11-28: a page is "checked" only when each box of the page has an option word and a known state, and the reply matches each one. Any other page that the vision model read is "not checked": a page with no text layer, a page whose text layer gives no tick box with an option word, and a page where code checked only part of the boxes. The note of the pages not read says which case applies.
- The text of each page read goes into the transcript at the place of the page, under the header "Page N (read by the vision model from an image of the page)". A page not checked adds "Assist could not check each tick box against a text layer." A page whose text would take the transcript past 200,000 characters stays not read. Code never cuts text.
- The note of the pages not read shows the progress of each page: waiting, reading, read, read and not checked, or still not read with the reason. The source row names the pages that the vision model read and the pages not checked.
- In the review, each fact whose quote overlaps a page that the vision model read shows "Read from an image", and also "Not checked" when any such page is not checked (review O1). Code decides from the span of the quote (`findQuote`) and the span of each page. The mark shows on mapped facts, unused facts, facts with an issue, and the quotes of decisions.
- A PDF with no page read goes on when the model maps it, so that the vision model reads its pages. When the vision model reads no page of it, the mapping does not start, and the person can answer by hand. By hand, the drop refuses such a PDF, as before.

### Bundle drop

Nic decided on 2026-11-30 (T18f) that one drop can take several files of one submission, and an email with its attachments.

- The drop takes .txt, .md, .pdf, .docx, .eml, and .msg files, up to 30 MiB in all. One file that is not an email reads as before.
- The browser reads a .eml file as MIME and a .msg file as an Outlook CFB file. A stream of a .msg file that cannot be read is skipped. The email gives the headers From, To, Cc, Date, and Subject, the plain body or the HTML body as text, and its attachments. An attached email is read the same way, one level deep.
- The transcript holds each file that code read, in order: each email, then its attachments, then the other dropped files. A header line "File <n>: <name>" that code writes starts each file. A blank line separates two files. A file with the same bytes as an earlier file is read once and listed once. A file of another kind, or a file that code cannot read, is listed as not read.
- Line numbers stay global to the transcript. The review shows the file name beside the line, such as "line 12 of broker-email.eml".
- The quote check finds a quote in one file only. A quote that crosses a file header, or holds the text of a header, is refused.
- The context shows a bundle row with the totals and one row for each file, with its own note.
- A bundle over 200,000 characters is refused with the list of its files. Code never cuts the text.
- The vision model reads no page of a bundle. The attach uploads the transcript of a bundle as `submission-bundle.txt`. Nic decides both later.

## What the experiment's last run shows

Nic shared a screenshot of an experiment run on 2026-11-26. It used a synthetic property owners submission of 50,055 characters, written from a dev scheme that quotes. The run gave 46 facts. Confirm was blocked by about a dozen facts. Each became a chat question with a free text answer. The causes:

- **A value that fits no option.** For example, a liability limit or an excess amount that is not in the scheme's list, or an indemnity period shorter than the shortest option.
- **An implicit cover gate.** The submission gave a sum insured for a section, and did not answer the section's yes/no question.
- **A conflict of two facts.** For example, an exemption and a reference number that the exemption makes unnecessary.
- **One malformed disposition.**

An underwriter reviewed the run. Their point: the model needs the question set's default values and display triggers, and how they apply. Many givens of a scheme are visible only through the quote screens.

So this slice changes three things against the experiment:

1. **Each decision is a control, not a chat turn.** See A4.
2. **The curated context carries the question set's behaviour.** For each question: its options, its default value, its display trigger, and whether it is required for the quote type. Code works out which questions are in play from the answers so far.
3. **Synthetic submissions test the misfits on purpose.** Each one has some values that fit no option and some implicit gates, with the expected clarification in E3.

## Assumptions to confirm

Correct any of these, or I proceed with them.

| # | Topic | Assumption |
|---|---|---|
| A1 | Question set | Assist maps to the scheme's published set, because a quote always uses it (`CaseRecordCreationService.cs:447`). The dry run calls `schemes/{id}:initialise`, which reads the published set. |
| A2 | Agent | Nic decided on 2026-11-26: the agent picker shows on every scheme, and it is optional. The picker reads `GET /agents`. When the scheme has `ViaAgent` true (`SchemesApi/Models/Schemes/Scheme.cs:93`), the picker says that the scheme sells through agents. With no pick, Assist sends no `AgentId`, and the proposal says that Core uses the caller's account (`CaseRecordCreationService.cs:381`). |
| A3 | Client | Assist never calls `POST /clients`. With a picked client, Assist sends `ClientId`, and Core patches that client from the answers (`:636`). The proposal says so. With no pick, Core creates the client (`:643`, `:1121-1227`). Nic, 2026-11-30 and 2026-12-01: with no pick, the proposal shows the client that Core will create from the answers, after a search for a match, and only Confirm creates it, through the quote (plan Task 20). |
| A4 | Decisions | Each fact that needs a decision gets the question's own control in the facts review: the option list for a choice, Yes or No for a gate, a date field for a date, a text box for text. It is not a chat turn. For a value that fits no option, Clef proposes one option with a score, and code checks that the option is in the list. Above the threshold, the control shows Clef's option preselected and marked "Clef". Below it, the control shows no selection, and Clef's option shows beside it with its score. For an implicit gate, Clef proposes Yes or No in the same way. The person always decides. The person cannot move a fact to another question. To do that, the person comments, and the model makes a new proposal. Each decision goes through the same checks and makes the dry run stale. Nic confirmed on 2026-11-26. |
| A5 | Model | GLM 5.3 extracts the facts with their quotes and proposes the dispositions, with `response_format` and `strict: true` (`docs/model-results.md`). Code checks every quote, name, option, and value. E3 measures it. Clef proposes the option for a misfit value (A4). Nic confirmed on 2026-11-26. |
| A6 | Slicing | Code slices the question set into units of whole pages with at most 120 questions, as in [Small mapping units](#small-mapping-units). Each unit gets the whole submission and its own pages. The proposal shows the coverage of each unit. Nothing is cut silently. Nic changed this on 2026-11-27: before, one call did the mapping when it fit the model window. |
| A7 | Live | On live, Assist maps, shows the facts review, and sends the validation check. The check is a POST that saves request and response blobs, and no case record. Assist shows no write proposal on live. Nic decided on 2026-11-26. |
| A8 | Emails | A new business quote sends notifications when the scheme has `EmailOnCreation`, with no redirect (`CaseRecordCreationService.cs:2156-2210`). On labs and beta, the Confirm box says that these emails are real, as for a status change. Nic confirmed on 2026-11-26. |
| A9 | Attach | The attach step uploads the original file, with its name, to the new case record. Nic decided on 2026-11-26: it is visible to agents and clients by default, and the person can untick it. Nic decided on 2026-11-27: the attach step runs when the quote step is done or held, because the record exists in both cases. It does not run after failed, not run, or outcome unknown. Nic decided on 2026-11-27: the attach of a PDF or DOCX uploads the original file, with its name and its bytes, not the converted text. Assist keeps that file in browser memory with the submission, only for a converted drop, until the person removes the submission. A .txt, a .md, or pasted text uploads its text. |
| A10 | Data | The submission text, the facts, and the answers stay in browser memory. The Worker receives them for one request and stores nothing. Browser storage holds no case, client, or submission data. Nic confirmed on 2026-11-26. |
| A11 | Choices | Assist shows the option label and sends the option value for a DropDown or Radio answer. Nic decided on 2026-11-27. Core sets each option with `Key = option.Text` and `Value = option.Value` (`QuestionSetsApi/BLL/QuestionSetSerializerService.cs:687`, `:800`). The check joins `o.Value` (`QuoteApi/DAL/ValidationData.cs:358`, `:364`). The answer must equal one value, with no regard to case (`QuoteApi/BLL/RuleEvaluationService.cs:472-477`). A FileLookup answer is a cell of the first column of its data lookup. The earlier finding on dev, "send the label", probably used options whose label and value are the same. This replaces the decision of 2026-11-26. |
| A12 | Ids | The scheme id, the case id, the client id, and the agent id come from the person's picks and from Core's replies. They never come from model text. Nic confirmed on 2026-11-26. The reply schema of each unit call lists the fact ids of that unit as an enum (task 9h, Nic, 2026-11-27). A unit reply that names another fact id or replacement fails, and its pages show as not covered. The act route body lists only the index and the reason of each drop. |
| A13 | Adjustment check | The check of an adjustment sends `:initialise` with `quoteType=Adjustment`, with the case's current answers laid over the defaults, then the changes. The write sends only the changes. So for an adjustment the check body and the write body differ. The experiment ran one adjustment this way on dev on 2026-10-15 (`ss-intent-assistant/docs/specs/doing/case-management-plan.md:354`). That adjustment sent `_Row#` cells with no `RowCount`. Raised by the design review of `S10`. |

## Facts from Core

`QA` is `SchemeServe.QuoteApi`. `CRCS` is `QA/BLL/CaseRecordCreationService.cs`.

| Fact | Detail | Source |
|---|---|---|
| Initialise | `GET /quote/schemes/{id}:initialise?quoteStage=&quoteType=` returns the default request with a `requestId`. Table and multi-page cells in it use `_Row#0`. Before Core commit `892c59cc9` (2026-11-30) they used `_Row0`. A default can be a token or a placeholder, not a value: on scheme 71616, `Start_Date` is `Today`, and a dropdown cell is `- Select -`. Sent as it is, `Today` fails with "Please enter a valid date value". | `QA/Controllers/ValidationController.cs:30`, `QA/BLL/ValidationService.cs:81`, dev responses of 2026-11-27, request 2 |
| Validate | `POST /quote/{requestId}:validate-all` takes `schemeId`, `questionSetId`, and the answers. It returns `Status` Valid or Invalid, and `Questions[]` with `IsValid` and `ValidationError`. A `requestId` that does not exist gives 404. `questions` and `pages` are objects keyed by name, not lists. | `ValidationController.cs:117`, `:168`, `QA/Models/Validation/QuoteRequest.cs:19-27`, `QA/Models/Validation/QuoteResponse.cs:35-37`, `ValidationService.cs:250-260` |
| Validate and multi-page names | The check holds the request saved at `:initialise`. Its cells now have the same `_Row#0` names as the answers sent, so the reply lists each multi-page cell once. Before Core commit `892c59cc9` (2026-11-30), the saved cells were `_Row0`, and the reply listed each cell in both forms. A `_Row0` cell passed the required check with no answer, for example `MP_ResidentialOccupancy_Row0`. The `_Row#0` cell of the same question failed it. So only the `#` form gives a true check. | `QA/BLL/ValidationService.cs:81`. The old form: dev responses of 2026-11-27, requests 3 and 6 |
| Validate predicts the write | Request 6 and the `POST /quote/` with the same answers gave the same 19 errors, with the same names. So the check is a true dry run of the write's validation. | Dev responses of 2026-11-27, requests 6 and 8 |
| Triggers bring required questions into play | On scheme 71616, a `Start_Date` later than `2025-05-01` shows `RolloverYN`, a required Radio. Its `Yes` shows four more questions. A synthetic start date of `2026-12-01` made the check fail on `RolloverYN`. So the answers decide which required questions the check asks for, and `questionsInPlay` must run again after each answer. | Question set of scheme 71616, question triggers of `RolloverYN`. Dev response of 2026-11-27, request 6 |
| Triggers inside a multi-page | A trigger inside a multi-page names the cell without a row, as `MP_PropertyType` to `MP_ResidentialOccupancy`. So it acts on the cells of the same row. On scheme 71616 the property type decides the row's questions: `^Residential` asks residential occupancy and additional trades, `^Commercial` asks trade and additional trades, and some values ask more. `questionsInPlay` works out the triggers row by row. Trigger tests seen: `EQUAL`, `REGEX`, `MULTI_CONTAINS`, `GREATER_THAN` on a date. | Question set of scheme 71616, question triggers of `MP`. Dev responses of 2026-11-27, requests 6a and 6b |
| Quote on dev, 2026-11-27 | Two quotes on scheme 71616, one residential and one commercial property, after two `Valid` checks. Both were created at `Quotation`, not referred, with figures. With no `AgentId`, the agent is the caller's account. With no `RowCount`, the record stores `MP_RowCount` 1 and `MP_DeletedRowCount` 0, and no `_Row0` name. Every answer sent is stored with the same value. A date is stored as sent. | Dev responses of 2026-11-27, requests 8a to 11b |
| Stored names and placeholders | Core stores the question's own `FormName`, so a name can come back in another case: `PolicyholderType` sent, `PolicyHolderType` stored. A placeholder is stored as sent: `- Select -`. An unticked CheckBox is stored as an empty value. | Dev responses of 2026-11-27, requests 10a and 10b |
| Attach on dev | The upload gave 202. `POST /documents` gave 200 at once, with no 503. `fileExtension` is `txt`, with no dot. The reply holds a signed `fileUrl`: Assist never logs, stores, or shows it. | Dev responses of 2026-11-27, requests 12 and 13 |
| Dates | The check parses a date with the invariant culture. Send `yyyy-MM-dd`. | `QA/BLL/RuleEvaluationService.cs:192-196` |
| FileLookup options | A `FileLookup` question has no options in the question set. It names a data lookup in `fileLookup`, for example `10840`. Assist must read the lookup to know the options. | Question set of scheme 71616, `MP` columns `PropertyType` and `ResidentialOccupancy` |
| Scheme 71616 | `viaAgent` true and `renewable` true on dev. | Dev response of 2026-11-27, request 1 |
| Validate filters | Validators are filtered by `quoteType` and `quoteStage` through page and question flags such as `ShowOnFirstPremiumQuote` and `ShowOnMtaQuote`. A required question gets "This question is required". This answers contract question 11. | `QA/DAL/ValidationData.cs:72-96`, `:110-113` |
| Validate writes | No case record. It saves the request and the response as blobs. | `ValidationService.cs:115-138`, `QA/DAL/QuoteBlobService.cs:34-58` |
| New quote | `POST /quote/` with `SchemeId`, `Answers`, `InceptionDate?`, `ExpiryDate?`, `ClientId?`, `AgentId?`. No quote type and no insurer field. | `QuoteController.cs:33-38`, `QA/Models/CaseRecordCreation/NewQuoteRequest.cs:10-20` |
| Answers | `{questionName, value}`. Names match the question `FormName` without regard to case. A missing answer falls back to the earlier answer, then to the default. | `QA/Models/Answer.cs:15-16`, `CRCS:490`, `:498-507` |
| Composite parts | `<FormName>_<Part>`, for example `_AddressLine1`, `_TownCity`, `_Postcode`, `_Title`, `_Firstname`, `_Surname`, `_Email`. | `CRCS:539`, `:1144-1179`, `:2128` |
| Table and multi-page cells | `<Parent>_<Child>_Row#<n>`, rows from 0. Core counts the rows from the highest `_Row#` index, and reads no other form. A table with no `_Row#` names loses its earlier rows. So `_Row<n>` cells are dropped on the write. The experiment saw this on dev on 2026-10-13: cells in the `_Row<n>` form gave 200 and were not stored. It sent `RowCount` with the `#` form, and did not test the `#` form without it. Assist sends no `RowCount`. Folder 2 of the entry check confirms it. | `CRCS:1259-1275`, `:1279-1310`, `:1501-1521`, `ss-intent-assistant/docs/api-shape.md:1018-1046` |
| Inception date | Defaults to now in GMT Standard Time. A request date that differs from an `InceptionDate` answer gives 400. | `CRCS:384`, `:517-519` |
| Agent | With no `AgentId`, Core uses the caller's account. A master user may name any permitted agent. Others may name only their own account. | `CRCS:143-153`, `:381` |
| Client | With `ClientId`, Core patches that client from the answers. With none, Core creates a client from the `Client.*` answers. `Client.ContactName` gives the name. Otherwise `Client.CompanyName` gives it. Otherwise the name is `TEMP`. | `CRCS:636`, `:643`, `:1121-1227` |
| Scheme agent flag | `ViaAgent` on the scheme. | `SchemesApi/Models/Schemes/Scheme.cs:93` |
| Reply | `CaseResponse` has `CaseRecord` and `ValidationErrors`. `CaseRecord` has the ids, `RecordType`, `RecordStatus`, dates, `TotalPremium`, `PolicyFee`, `CommissionToAgent`, `Tax`, `Currency`, `Referred`. | `QA/Models/CaseRecordCreation/CaseResponse.cs:9-37` |
| A 200 is not success | Validation errors return 200 with no `CaseRecord`. A referred quote shows the figures as 0. A decline shows only as `RecordStatus` `Declined`. | `CRCS:602-605`, `:2432`, `:2440-2446` |
| Side effects | Rating, the payment flow, and the rules run. The record is saved as Draft, then Quotation. Notifications go out when `EmailOnCreation` is set, with no redirect. A rating error adds a referral and throws after the save. | `CRCS:686-813`, `:792-794`, `:2156-2210` |
| Adjustment | `POST /quote/adjustment` with `CaseId`, `InceptionDate?` (the effective date), `ExpiryDate?`, and the answers that change. Refused when an adjustment is in progress, the case is not On Cover, the record expired, an adjustment was made today and the site forbids a second, or the client is a bad client. | `QuoteController.cs:61-68`, `AdjustmentRequest.cs:14-17`, `CRCS:182-225`, `:399-413`, `:488-502` |
| Renewal | `POST /quote/renewal` with `CaseId` and the answers. Inception is the renewal date. The scheme must be `Renewable`. Refused when the record is not on cover or the renewable date is in the future. | `QuoteController.cs:91-98`, `RenewalRequest.cs:13`, `CRCS:249-273`, `:421` |
| New records | New business, adjustment, and renewal each save a record at Quotation. | `CRCS:661`, `:712`, `:808-813` |
| Upload | `POST /fileuploads/upload` with the raw file and a `file-name` header. Returns 202 with `correlationId` and `messageId`. No extension or size check. | `FileUploadsApi/Controllers/FileUploadsController.cs:41-64`, `BLL/FileUploadsService.cs:66-67`, `:198-210` |
| Attach | `POST /documents` with `CorrelationId`, `MessageId`, `CaseRecordId`, `DocumentTemplateId` 0, `VisibleToAgentsAndClients`. Returns 200 with the document. Returns 503 "not yet available" while the upload is not ready. | `DocumentsApi/Controllers/DocumentsController.cs:90-96`, `Models/Document.cs:30-37`, `BLL/DocumentsService.cs:65-98`, `:202-212` |
| Not in source | The stored form of a CheckBox answer, the date formats that the legacy `SetValue` accepts, `OkForAdjustment`, `OkForRenewal`, `RenewableFromDate`, and how `InitiateAdjustment` merges answers. | `admSchemeServeDBLib` has no source in Core |

Core defects found while writing this spec. Each has a stub: [R13](../../core-issues/r13-quote-request-id-routes-null-answers.md) and [R14](../../core-issues/r14-client-post-overwrites-agent.md).

1. The three `POST /quote/{requestId}...` create routes call `.Answers.AddRange` on a list that is never created. They probably throw (`NewQuoteRequest.cs:11`, `AdjustmentRequest.cs:10`, `RenewalRequest.cs:8`, `CRCS:78`, `:107`, `:134`). Assist uses the routes without `{requestId}`.
2. `POST /clients` replaces `AgentId` with the caller's account (`ClientsApi/BLL/ClientTranslationService.cs:21`, `ClientsApi/DAL/ClientsData.cs:41`). Assist does not call it.

## The evidence contract

The design comes from the experiment (`ss-intent-assistant/src/case/mapping.ts`). The code is new.

A **fact** has an id, a topic, a label, a value, a source (`submission`), and a quote.
Code keeps a fact only when its quote, with white space folded, is in the submission text.
The fold also accepts a term and its definition of a markdown definition list as "Term: definition", or as "Term? definition" after a question mark (`foldQuote` in `facts.ts`). The real E3 run of 2026-11-27 showed this form.
The colon fold also accepts "Term?: definition" after a question mark. E3 run 6 of 2026-11-28 showed this form, and Nic chose to accept it.
A quote matches when it is in the submission under the old fold (white space only), the new fold, or the colon fold (`quoteMatcher`). So "Term : definition" and "Term? : definition" also match (review R1 of 2026-11-27).
The quote and the submission always get the same fold. A colon that the submission does not have does not match, apart from a definition-list marker in the quote, after a line break. `findQuote` uses the same folds to mark the span in the review.

A fact can quote its value in pieces (Task 9j, Nic, 2026-11-28). In a PDF transcript in layout mode, a label can stand between the lines of its value, such as an address with its label after the second line.
The model then gives the first piece as `quote` and the next pieces as `quoteMore`. Code keeps the fact only when each piece is in the submission under one fold, the pieces occur in the order of the list, and all pieces are within `QUOTE_WINDOW_LINES` (8) lines, from the start of the first piece to the end of the last.
Each next piece starts after the end of the piece before it, and on a later line, or on the same line in two cases (Task 9k, Nic, 2026-11-29).
In the first case, only white space is between the two pieces, such as a label and its tick box.
In the second case, a column gap separates the skipped text from both pieces, such as two cells of a table row that wraps.
A column gap is a tab, or 2 or more spaces, in the original submission text, right after the piece before and right before the next piece. A single space is no column gap.
A quote of one piece matches as before, at any place in the submission.
A quote or a quote piece can also match by the wrapped-label fold (Task 9x, Nic, 2026-11-30). In a PDF transcript in layout mode, a label can wrap with its value on the first line: "Year business established   2019", then "(yyyy):". The model quotes the whole label, then the value. Code proves this one reorder (`wrappedLabels` in `facts.ts`):
- The first line has exactly two parts after a column gap: the start of the label A and the value V. A first line with a second column gap, such as two values, gives no fold. The exception is tick marks (Task 9ac): when each part after A holds only tick marks, the parts are one value V, with a single space between them ("[ ]   [x]" gives "[ ] [x]"). A word between the marks gives no fold.
- The rest of the label B is the next line with text, or the next two lines with text. Each line has no column gap. Blank lines between them are skipped.
- The quote or the piece is exactly "A B V" after the white-space fold, or "A B: V" when B does not end with a colon. No word of either line is left out or moved, and no other text is in the piece.
- The span of the fact is from the start of A to the end of V. A next piece starts after the end of B.
- A quote of exactly two pieces "A" and "B V" (the form "A … B V") passes by the same proof (Task 9ac). The first piece spans A to V, and the second piece spans B.
- Known limit: B can be one line or two lines, so a third line of a label that wraps over three lines can be left out. The value still stands on the first line of the label.
The fold keeps the cost of the search near linear: one search of the text finds the lines with a column gap, once for each finder.
The fact keeps the pieces in `quoteParts`, and `quote` holds the pieces joined with " … " for the display and for the map-submission prompt. Code checks and marks each piece, never the joined quote.
When code reads a fact again, a fact with `quoteParts` must have two or more pieces, and its `quote` must be exactly the pieces joined with " … ". Any other form refuses the fact list.
The note of dropped facts gives the count and lists each dropped fact with its quote and its value. It folds to "N facts dropped", collapsed, with the list inside (Task 9ac). The list is information only. The person cannot accept a dropped fact.

A **disposition** links a fact to its outcome:

| State | Needs | Blocks Confirm |
|---|---|---|
| `mapped` | A destination and a value. A `conversion` when the value differs from the fact. | No |
| `not mapped` | A reason. | Yes, until the person resolves it |
| `needs clarification` | A question for the person. An optional destination: the question that the value belongs to. | Yes, until the person answers |
| `not relevant` | A reason. | No |
| `replaced` | A reason and the id of the later fact that replaces it. The later fact must have a `mapped` disposition, or a replacement by a fact that has one (Task 9p). | No, when the replacement is valid |

A **destination** is a question by `FormName`, a composite part, a table cell with a row, the client, or the cover dates.

Code checks:

- The destination exists in the published set, and the question is shown for the quote type.
- A choice value is one of the question's options. For a `FileLookup`, the options come from its data lookup.
- A date, a number, and a postcode have a valid form.
- Two facts that map to one destination with different values conflict. A conflict blocks Confirm.
- Two facts can give one question the same answer (Task 9q, 2026-11-30), for example a year built in two places. Map rule 23 tells the model to map each of them. Code accepts them only when the answers that the body would send are exactly equal. A choice answer is the option's own value, so two values that fit one option are equal. Code does not fold any other value: "12" and "12.0" stay a conflict. Each fact keeps its own checks, so a join, a gate Yes, a split, and a condition answer keep their limits. A marked fact gives no answer, and the other fact still gives its own. The review shows the rows together on the page, and each row says "Same answer from:" with the labels of the other facts.
- Each fact has one disposition. The exception is a split (Nic, 2026-11-27, T9e): one fact gives values for two or more questions, each by its position or by its label, such as "buildings and contents | 3 & 9+". The model gives one `mapped` disposition for each question, with the same fact id. Each value is the part for that question. Each conversion names its part in guillemets: `Part «3» of the fact` (task 9g). A raw double quote ends a JSON string, and in E3 run 4 it cut two unit replies. Code also reads a part in double quotes from an earlier reply. A unit reply with a conversion that is only the word "Part" fails, so its pages show as not covered. Code checks that each named part is in the fact value as whole tokens with white space folded, that the parts differ, and that each disposition has its own destination. A split that code cannot check keeps the blocking issue of more than one disposition. A second exception is a gate Yes from a sum insured (Task 9m, Nic, 2026-11-29). A fact can have one extra `mapped` disposition beside its other dispositions when all of these are true: the value is Yes; the question's options are exactly Yes and No, with case ignored; the conversion is exactly "A sum insured for the cover means that the cover is required.", with white space folded; a quote piece that holds the fact value holds an amount (a label piece does not count, review O1, and the bare fact value is model text and does not count, review R5); the fact has only one such disposition; and each other disposition of the fact is mapped, none to the gate, and one gives a number question an amount of the fact (review R1). The split and "of which" checks then apply to the other dispositions. Code cannot prove that the gate is the gate of the cover of the sum. Code then compares each value with its named part, with white space folded, case ignored, one trailing % removed, and for a number the currency signs and the thousands commas removed (review of T9e). When they differ, a choice question takes the option that the part fits, or gives a misfit with the part as its value. Any other question gets the blocking issue `split-value`. The review decides "not in play" for each part by the name of its question. A misfit shows the fact value or the named part, never the model's value. The fact keeps its one quote, and the review shows one row for each part.
- An "of which" part (Task 9k, rule 21 of the map-submission prompt). When a text of a fact (its value or a quote piece) holds "of which", a number value that is no number of the fact must be an amount less its part. Code proves it only when another mapped disposition of the same fact, on a number question, takes the part (Nic, 2026-11-29). Code proves it from one quote piece alone, never from the fact value or from two pieces. For each marker, the whole is the nearest number before it, and the part is the first number after it. Only white space on the same line and at most one comma stand between the whole and the marker. At most 3 words stand between the marker and the part, and none of them is none, nil, no, zero, excess, deductible, deductable, limit, maximum, max, or any. Code subtracts one part only: the clause of the part, up to the end of the piece or a separator other than a comma, holds no other number, and no other disposition names a part after the marker. No "any one", "per item", or "per article" follows the part. The part has the currency of the whole, or no currency when the whole has one. A number with a unit (k, m, bn, mn, thousand, million, billion), a percent, a letter, or a minus sign is no amount, and a bare year is no amount. Code gives the value and a conversion that shows the subtraction, and the disposition of the part takes the part as its named part. Any other such value gets the blocking issue `sub-limit-value`.
- An "of which" part in a second fact (Task 9r, Nic, 2026-11-30). The submission gives the whole in fact A and, right after it, fact B, whose first quote piece starts with "of which", such as "Contents (£) 27,000" and on the next line "Of which electronic equipment (£) 2,000". Map rule 21 applies to such two facts too. Code proves the subtraction from the submission at the spans of the two quotes. The limits of the one-fact proof that apply stay. Each fact has one disposition to its own whole number question. Each of the two pieces is at one place of the submission. Only white space, table cell borders, one comma, and one line break stand between them, and no quote of another fact overlaps them. Each piece holds exactly one amount. A currency label in brackets counts as the currency of its amount. At least one amount has a currency, and the currencies do not differ. The rest of the line of B is empty, and the next line does not start a second part. Then the question of A takes only the whole less the part, with the value and the conversion of code. Any other value, also the whole, gets `sub-limit-value`. In every other case code gives no proof, and each disposition keeps its own checks. A gate Yes of map rule 11 beside the whole or the part does not count (review C1). The next line with text after the part must not add to it: no bullet, sign, bracket, "and", "plus", "of which", "including", amount, or deeper indent (review R2). Excluded, uninsured, and not refuse the proof (review O3). The backstop (review R1): when "of which" follows the last quote piece of a fact at any place of the submission, and code proves no subtraction, each number answer of that fact gets `sub-limit-value`. So does an answer of the "of which" fact on the same question. The whole amount has its own message (review O2).
- A blocked "of which" whole is a decision (Task 9w, Nic, 2026-11-30). Each `sub-limit-value` of the two-fact check, the backstop included, becomes an "Of which" decision on the question of the whole. It is not a fact with an issue, so it offers no "Mark as not needed". The decision shows the question, the amount of the last quote piece of the whole as the submission writes it, the model's value, and the reason. When the fact right after the whole in the submission starts with "of which" and holds one amount, in the currency of the whole or with no currency, and the part is more than 0 and less than the whole, code offers the whole less the part as a value worked out by code. Code reads both amounts from the submission at the spans of the quotes. Each of the two pieces must be at one place of the submission, and the blocked answer must be the one number answer of the fact. The value is preselected and not accepted. It goes to the body only when the person accepts it, as for any derived value. The note reads "<whole> less the "of which" part <part> (<label of the part>, line n) = <value>. Code could not prove the layout, so accept it or enter another value." When the two-fact proof held and the model gave another value, the second sentence says that code proved the layout. With no such part, the number field stays empty, and the person enters the value. The copy of the review holds the decision and its notes.
- The answers of a fact with several answers are one decision (Task 9aa, Nic, 2026-11-30). When a fact has more than one disposition, code cannot prove them as a split, an "of which" part, or a condition answer, and every disposition is mapped, the fact becomes an "Answers" decision. It is not a fact with an issue, so it offers no "Mark as not needed". The decision lists each answer in its own row: the question text and name, the model's value, and the conversion. No answer of the fact goes to the body until the person accepts it. Accept puts the answer in the draft with the source "person". "Accept all" accepts each open answer that the person can accept. "Not this" declines an answer, and "Undo" takes back an accept or a decline. An answer whose question is not in play shows "Not in play", has no Accept, and does not keep the decision open. An answer whose value fits no option shows the question's own control with the options of the question. Any other issue of an answer also shows the control with the fixed issue text. An answer with no question in the set can only be declined. A required decision of the question of an open answer waits until the person declines that answer. The decision closes when each answer that is in play is accepted or declined, and moves to Done. Its fact then shows "from D<n>" with the accepted answers. A fact with more than one disposition where one is not mapped stays a fact with an issue. The copy of the review lists each answer with its question, value, conversion, and state.
- A conversion is present when the value differs from the fact. The experiment's main failure was a split name or address with no conversion. Code fills the conversion for a split that it can prove, such as an address split into its five parts, so the model does not need to.
- A converted value needs a proof by code (Task 9l, Nic, 2026-12-02). On a number, date, or text question, a date-of-birth question, a composite question, or a cover date, a mapped value that differs from its fact goes to the body only when code proves one conversion of a closed set against the quote pieces: an amount with its currency sign or code, thousands commas, a zero decimal part, or a `k` or `m` removed (and one trailing `%` on a Percentage question); one date in an order that code can be sure of, as `yyyy-MM-dd`; or the text with case, white space, and end punctuation folded, or a run of its whole words. A composite value passes when each part is whole words of one text of the fact, in its order. The fact value counts as a proof text only when a quote piece holds it as whole words. Code writes the conversion text of a proved value. Any other value becomes a Conversion decision: the model's value is preselected, with the model's conversion text and the state "Not proven by code. Not accepted yet.", and nothing goes to the body until the person accepts or changes it. A Conversion decision and a proved answer of another fact on one question give one conflict decision. Choice and Yes or No questions keep the option fit, the misfit, and Clef.
- A CheckBox with no options has two stored forms: "checked" and an empty value (2026-12-24). `checkMapping` gives a clear yes or a clear no its stored form, so the check and the quote send the same answer. The review shows the word of the submission. Any other text, also a mark such as `[x]`, is a decision for the person with the buttons `Ticked` and `Not ticked`. An empty value is an answer: it takes off a tick of the default or of the case. A CheckBox whose options are only Yes and No is the same, because Core does not read these options (`ValidationData.cs:347`). For a CheckBox with other options, Core stores the text that it gets, so Assist does not change it.
- A yes or no of the model waits for the accept of the person when the fact does not clearly say it (2026-12-24). This applies to a tick box, and to a question whose options are only Yes and No. Three kinds of text give a decision:
  - The text says the opposite, alone or with more words. A negative statement ("Not self contained: No" gives Yes) also gives a decision, because code cannot tell it from a wrong value. This changes point 3 of Task 9v.
  - The text says no answer, such as "Y/N", "Not applicable", or "TBC". For a tick box, "None" does too.
  - The text limits the same answer, such as "Yes, except the roof". The list of limit words is in `src/domain/ingest/tick-box.ts`.
- More words with the same answer and no limit give no decision, such as "Yes, one". A condition answer, such as "100% brick" for Yes, gives none.
- When one fact says no answer and another fact clearly gives the same answer as the model, code does not ask. When the facts contradict each other, or one of them has a limit, code asks.
- The extraction can shorten "Yes, except the roof" to "Yes". So code also looks for a limit in the quote, directly after the value and in the same sentence. Known limit: code does not see a limit that is not in the quote, or that stands further away.
- A value for a choice question that fits no option becomes `needs clarification`. Clef proposes an option from the list (A4). This holds for a mapped value too: `matchChoice` makes it a misfit, with the fact value, never the model's value (checked again in Task 9q).
- A misfit with the value Yes on a question that has a No option and no Yes option, such as No, Internal, External (Task 9q, 2026-11-30): the decision does not offer No, and Clef gets the other options only. A Yes says that the thing exists, so No cannot fit. Code never picks one of the other options. Any other value keeps every option. No also stays when another fact of the question is not Yes or gives No, and when the filter would leave no option (review of Task 9q).
- A misfit fact and a fitted answer of another fact on one question conflict (review R1 of Task 9q). The fitted answer leaves the body. The conflict decision shows both facts and every option of the question.
- Nic's decision on 2026-11-27: the model gives a value that fits no option as `needs clarification`, with the destination of the question that the value belongs to. Code checks that destination as it checks a mapped destination: it exists, it suits the quote type, and it is in play. A valid choice destination gives a misfit with the value and the options, and Clef proposes an option. A `needs clarification` fact with no destination stays unresolved, and the person resolves it.
- Nic's decision on 2026-11-27: code does not check the form of the raw value of a `needs clarification` fact. For a destination that is not a choice question, code checks only that the destination exists, suits the quote type, and is in play. The fact stays unresolved and shows the model's question.
- Nic's decision on 2026-11-27: a misfit gets the same in-play and gate checks on the mapped path and on the clarified path. When the question is not in play and no gate can show it, the misfit does not block. Only the `not-in-play` issue shows, and it does not block. When a gate can show the question, both issues stay, so that the gate decision comes first.
- A mapped answer to a question that is not in play, because its display trigger is not met, is an issue.
- A replacement is valid only when the replacing fact is later in the list of facts and has a `mapped` disposition, or is itself replaced by a later fact that has one (Task 9p, 2026-11-30). Code follows the chain of replacements, and each step must name a later fact. A loop, a step back to an earlier fact, or a chain that ends in no mapped fact, is invalid. An invalid replacement gets the blocking issue `bad-replacement`. The review shows the fact under "Facts with an issue", with the model's reason, and the fact counts as open until the person marks it as not needed, so Confirm stays blocked. Reason: in a labs run the model replaced the client address with a premises address that no question took, so the risk address stayed empty.
- Known limit of the replacement check (review of Task 9p): code checks only the state of the replacing fact, not that its destination is the question that the replaced fact would take. A replacing fact mapped to an unrelated question passes.
- A sum insured for a section whose gate question has no answer becomes `needs clarification` for the gate. Clef proposes Yes or No (A4).
- Nic's decision on 2026-11-27, after E3 run 1 at effort `high`: a question with a `parent` in the context is a column of a multi-row question. A column takes only a cell destination `{kind:"cell", table:<parent>, column, row}`, never a question destination. Rows count from 0, with one row for each property or item in the submission. The prompt and the schema say this. In run 1 the model gave a question destination for 205 columns of `MP`, and the join dropped each one. Code does not rewrite such a destination. It stays an `outside-pages` drop.
- After E3 run 2 (`2026-11-27-e3-dev-high-v2`), the text of the context gives each column a `cell` field with the kind, the table, and the column of its cell destination (`contextText`). In run 2 the model still gave question destinations for the columns of `MP` in s1 (39) and s6 (44).
- Nic's decision on 2026-11-27: gates stay gates. A request for a cover is not a Yes to its gate question, for example a cover in a list of covers to quote, or a row of a cover table. For such a request, the model gives `needs clarification` with the gate question as the destination. Clef then proposes Yes or No. The prompt says this. The E3 cases do not change.
- Review of 2026-11-27 (O1): the gate rule applies only to a request for a cover. A clear statement such as "no claims in 5 years" is an explicit answer, and the Yes and No conversion applies to it.
- Nic's decision on 2026-11-27, after E3 run 3 (`2026-11-27-e3-dev-high-v3`): a detail that proves that a section applies is an explicit Yes to its gate. For example, a description of a camera system gives CCTV Yes, and "Years claim free: 2" gives Any claims Yes. The prompt does not change. In the E3 cases, four gates became expected facts with the value Yes: s2 `MP_FlatRoof`, s4 `MP_CCTV`, s5 `Any_Claims`, and s6 `MP_AlarmYN`. Eight implicit gates remain. A sum insured or a request for a cover still leaves its gate implicit.
- Nic's decision on 2026-11-29 (Task 9m, "Sum insured means Yes"): a sum insured or a limit that the submission gives for a cover is an explicit Yes to the gate question of that cover. This replaces the part of the decisions above that left such a gate implicit. Rule 11 tells the model to map Yes with the conversion "A sum insured for the cover means that the cover is required." A request for a cover with no amount still gives `needs clarification`. A missing sum never gives No. In the E3 cases, s2 `Terrorism`, s3 `MP_LoRYesNo`, and s5 `Terrorism` became expected facts with the value Yes. Five implicit gates remain.
- Nic's decision on 2026-11-29 (Task 9n): a fact that states the thing that a Yes or No question or a choice question asks about, so that one answer follows with no assumption, answers it. Map rule 22 tells the model to map that answer with a conversion that names the step, such as "100% brick, so the walls are built of brick". The rule does not apply when the fact only makes an answer likely. A missing fact never gives an answer. "Occupancy: business hours" answers No to a question of overnight occupation, because a submission states an overnight occupation, such as a hotel or staff who live in, as 24 hours (Nic, 2026-11-29). Code does not prove such an answer: a single mapped disposition with a conversion passes, as before (Task 9l).
- Nic's decision on 2026-11-29 (Task 9n, C): a fact can have one condition answer beside its direct answers, such as a roof fact that gives the roof material and, by one step, that no part of the roof is flat. Code accepts it only when all of these are true (review R1): the fact has exactly two dispositions, both mapped, to two destinations; one is a direct answer, a text value that is the fact value or a whole-token span of it, with white space folded and case ignored; the other, the condition answer, goes to a whole Yes or No or choice question, has a conversion that is not empty, and has a value that is not in the fact value as whole tokens; no disposition goes to a number question; no conversion names a part or has the gate sentence; the two questions share no option value, folded (review O5); no quote piece of the fact holds a money amount, that is an amount with a currency sign or code next to it, or an amount in a text that names a sum insured, a limit, an indemnity, or a premium (reviews O6 and O9); and the fact has no gate Yes. Any other case keeps `many-dispositions`. Rule 22 does not apply to a gate question. Code cannot prove the condition step.
- Nic's decision on 2026-11-29 (Task 9n, B): a question that asks for the proposer's name and trading name in full takes both facts, joined as "<proposer name> t/as <trading name>". Code accepts the join only on a whole `Client.CompanyName` question, from exactly two facts in the order of the list of facts, each value in a quote piece of its own fact, with no other join disposition on either fact. Code gives the value and the conversion. Any other value with t/a, t/as, or trading as that is not the fact value gets the blocking issue `join-value`. Code cannot prove that the first fact is a name and the second a trading name.
- Task 9n: when a client address and a premises address have the same text, the client address comes first in the list of facts, and no question of the context takes the client address, rule 19 tells the model to mark the client address as `replaced` by the premises address. The existing replacement check accepts only a later fact, so the rule does not apply when the premises address comes first.
- Review of 2026-11-27 (R2): one fact gives a clarification for at most one gate. Code asks the person for any other gate. When a unit maps a fact in the section of a gate, the join drops the clarification of that gate for the same fact and reports `clarification-set-aside`. This also applies when the mapping comes from the same unit. A clarification beside a mapping outside the section stays, and the check reports two dispositions.
- Second review of 2026-11-27 (F1, F2): a gate is a Yes or No question that a rule of a Show trigger tests. A Yes or No question is a `YesNo` or `YesNoDropDown` type, or a `Radio` or `CheckBox` whose options are Yes and No. A Hide trigger makes no gate. The section of a gate holds each question that its Show trigger shows, each question of a page that its page Show trigger shows, and the columns of a multi-row question in the section. When a fact has clarifications for more than one gate, the join keeps the first in unit order, sets aside each other one, and reports each as `clarification-set-aside`.
- Review of 2026-11-27 (O2): a gate with no answer does not hide its section. The model maps the detail of the section.
- A required question in play with no answer and no default is an issue that blocks Confirm. The dry run confirms it.

`MappingEvidence` in `src/domain/proposal.ts` already has these states. It gains a fact id and a destination.

### Derived values

Nic decided on 2026-11-27, after a labs test (T9f). A real broker submission gave a date of birth. The scheme asked the proposer's age as a choice of ages or age bands. The mapping gave no fact, so the row said "No fact in the submission". A question of the years owned was missed in the same way. Each answer needs a calculation before an option fits.

1. The model never computes the number. For a fact that answers a question only after a calculation, the model gives `needs clarification` with the destination of the question. The optional `conversion` field names the calculation from a closed set: `age at inception` for an age from a date of birth, or `years since` for a number of years from a date or a year. The schema stays strict, and an enum holds the set.
2. Code makes the calculation in `src/domain/ingest/derived.ts`. The value is the fact value as the fact writes it. Code computes only from a date or a year that the quote of the fact holds (`quoteMatcher`).
3. Code reads a date as dd/MM/yyyy, d/M/yyyy, or yyyy-MM-dd. A value with no date, or with two dates, does not parse. For `years since`, the value after a trim must be exactly such a date or exactly a four-digit year. Approximate text, such as "1990s", "c. 1900", or "approx 1985", and other text, such as "£1500", do not parse. The quote must hold the date or the year as a whole token: "£1500", "1990s", "19905", and "1990-1995" do not prove 1500 or 1990 (review of T9f).
4. Assumption: a date with slashes reads UK day first, because the platform and the brokers are UK. So 05/06/1972 is 5 June 1972.
5. The age is in whole years on the inception date. The inception date is the draft's answer to the `InceptionDate` question, else a mapped answer to it, else the cover inception date, else today. The review says when code used today. Today applies only to a full date. A count of years from a year alone needs a known inception date. With no inception date, code refuses with `year-without-inception`, and the decision stays a misfit (review of Task 9p). A question about a calendar year takes the year itself, so it does not need the inception date.
6. `years since` counts whole years from a date to the same date of reference. With a year alone, it counts the inception year minus that year. Nic decided on 2026-11-30 (Task 9p) that this is the underwriter convention, so 2023 at an inception date in 2026 gives 3. With no inception date, a year alone gives no count (item 5). The note names the convention, for example "3 years on 2026-12-19, from the year 2023: 2026 less 2023, the underwriter convention for a year alone." This replaces the refusal `year-only-on-edge` of the review of T9f. A full date keeps its exact count. A year after the reference year still refuses with `after-reference`. Code works out no value for a question about a previous place of the business (Task 9r, Nic, 2026-11-30): previous, former, prior, last, old, earlier, or previously, with an address, premises, location, site, place of business, pub, property, shop, or unit. Code decodes HTML entities and splits a camelCase name first (review R3). A labs run derived the years at a previous address from the year that the business started. `derive` refuses with `previous-address`, and the decision stays a misfit for Clef and the person. Map rule 18 says that such a question takes an answer only from an explicit statement. The question stays open otherwise (review R4). One exception (Task 9t, Nic, 2026-11-30): when the business started at this address in the year that it started, it traded at no previous address. Code proves it, and the model does not infer it. `previousAddressYears` offers 0, or the option that holds 0, on a misfit, a derive, or a required decision of such a question, when the question asks a count of years (review R1). It needs a fact whose quote names the start of the business (established, started, trading since) and no place, and a fact whose quote names the start at this address, these premises, or this location. The proof reads the quotes, not the labels of the model, and one quote must not hold the other (review R2). The quote of each such fact must hold exactly one four-digit year, its value, and all the years must be equal. No fact may be about a previous place, and each fact of the decision must be one of these facts. The note names both facts. The person accepts the value, as for any derived value.
7. Code reads each option label as a single number (`5`), a range (`50-59`, `50 to 59`), an open end (`5+`, `Over 60`, `Under 25`, `Less than 1`), or `None` and `Nil` as 0. A trailing "years" is allowed. "Over" and "Under" leave out the bound. Code reads only the label. The value of an option is often a code, so code never reads it in place of the label. When one label does not parse, code refuses the whole set (review of T9f). A select prompt is left out. When exactly two options hold the value, one an exact number N and one `N+` with the same N, the exact number wins, so `N+` takes only the values above N (Nic, 2026-11-30, Task 9p). With the options 0 to 5 and 5+, a count of 5 gives "5" and a count of 6 gives "5+". Any other overlap refuses.
8. `Pre 1850` and `Post 1850` are calendar years. Code reads a year in a label as a calendar year only when the question asks a year, such as the year built. Then the value is the calendar year from the fact, not a count. In calendar mode, every bound of every option must be a four-digit year, so a set of counts such as "0-10 years" refuses. In count mode, a four-digit bound names a calendar year, so the set refuses (review of T9f).
9. When exactly one option holds the value, the decision shows that option with the source "derived" and the calculation, for example "Age 54 on 2026-12-01, from the date of birth." A number question gets the number, as a decision of the kind `derive`.
10. In every other case the decision stays a misfit, and Clef runs with the value and the quote (T9e). This covers a value that does not parse, a date that is not in the quote, a date after the inception date, an option set that does not parse, no option that fits, and two options that fit. A number question with no derived value waits for the person.
11. A derived value is shown and can be changed, like a Clef choice. On a number question, the number box shows the value before the accept, with a dashed outline, the mark "Derived", and an Accept button (Task 9x). The answer stays empty until the person accepts it. An edit of the box is the person's own value. `DERIVED_NEEDS_ACCEPT` in `src/domain/ingest/resolve.ts` is one switch. At `true`, the value shows preselected and waits for the person's accept. At `false`, the derived value closes the decision with the source "derived". The build uses `true`. Nic decides the final value.
12. An accepted derived value can go stale when the inception date changes later. Code works out the value again. When the new value differs, or code now works out no value, the decision opens again with the note "Worked out again: now <value>". For example, when the person removes the inception date, a count from a year alone gives no value (`year-without-inception`), so an accepted count opens again. The draft keeps the accepted value until the person accepts the new value or gives an answer (review of T9f).

E3: scheme 71616 asks the years owned as a Number column, `MP_YearPurchased`, and has no age question. Submission s4 now gives the year of purchase, "Year purchased | 2019", in place of the years owned. The case expects `needs clarification` with the calculation `years since`. E3 cannot measure the age at inception or an option match on 71616. Unit tests cover them.

## Tech stack

No change. TypeScript, React with Vite, Cloudflare Workers, vitest. Workers AI through `env.AI` and the one adapter. GLM 5.3 for the mapping. `env.AI.toMarkdown()` for DOCX in phase 6. `pdfjs-dist` 6.5.438 in the browser for a PDF (Nic, 2026-11-27, T18b). No other new dependency.

## Commands

No change. See CLAUDE.md. Run each command from `ss-assist-app/` with Node 22.

```bash
pnpm test
pnpm build
pnpm dev
pnpm eval:e3    # new, phase 1
npx wrangler deploy --env dev --dry-run
```

## Project structure

New files only. The layouts of slices 1 to 4 stay.

```
ss-assist-app/src/
  domain/ingest/
    submission.ts        # Submission: text, name, size, kind. readSubmission for .txt and .md
    facts.ts             # Fact, Disposition, Destination. parseMapping(json): strict
    check-mapping.ts     # checkMapping(mapping, submission, questionSet, quoteType): issues
    conversions.ts       # the splits that code can prove: name, address, email
    units.ts             # sliceForModel(questionSet, submission, window): units and coverage
    set-behaviour.ts     # options, defaults, display triggers, required by quote type: the curated context
    in-play.ts           # questionsInPlay(questionSet, answers, quoteType): code works out the triggers
    resolve.ts           # the decision for each blocked fact: the options, Clef's proposal and score, the threshold
    derived.ts           # an age or a number of years from a date, and the option that holds it (T9f)
  domain/quote/
    quote-answers.ts     # quoteAnswers(defaults, mapped, quoteType): one body for the dry run and the write
    dry-run.ts           # readDryRun(reply, initialise): Valid, or the invalid questions
    quote-proposal.ts    # buildQuoteProposal(kind, ...): new business, adjustment, or renewal steps
    quote-read-back.ts   # compareQuote(reply, record, answers, sent): done, held, failed, unknown
    adjustment-delta.ts  # the answers that change, with before from the record
  client/
    quote.ts             # gains initialise, validateAll, createQuote, createAdjustment, createRenewal
    documents.ts         # uploadFile, attachToCaseRecord with 503 retry
    agents.ts            # listAgents
    allowlist.ts         # gains the new POST routes
  worker/routes/act.ts   # gains the map-submission task
  worker/routes/convert.ts  # phase 6: DOCX to text. A PDF is read in the browser (ui/ingest/pdf-text.ts).
  worker/prompts/map-submission.ts
  ../eval/e3/            # submissions, expected mappings, score.ts
  ui/ingest/
    SubmissionDrop.tsx
    FactsReview.tsx
    DryRunResult.tsx
    QuoteProposal.tsx
    ClientAgentPick.tsx
    useIngest.ts
    useDryRun.ts
    useQuoteWrite.ts
```

## Module structure

The import rule stays: `domain` imports nothing from the other parts.

### domain/ingest

- `check-mapping.ts` runs every check in [The evidence contract](#the-evidence-contract). Each issue names the fact id and says whether it blocks Confirm.
- `units.ts` gives units of whole pages and a coverage list. Each page of the set is in exactly one unit. `runUnits` runs at most 4 unit calls at one time. `joinUnits` merges the dispositions by fact id. A unit that fails shows as not covered, and its pages show as not mapped. The job runner in the browser (`mapping-run.ts`) retries a failed unit once before it shows it as failed. The model adapter does not retry. A page that never shows shows as never shown.
- `extraction.ts` reads the facts of the extract-facts task, gives each fact its id, and reads the dispositions of one unit.
- `never-show.ts` finds the questions and pages whose Show triggers can never hold.
- `long-lists.ts` marks a list of more than 255 options as a long list in the context, and matches a long-list value against the full list.

### domain/quote

- `quoteAnswers` starts from the `:initialise` defaults, renames `_Row<n>` to `_Row#<n>`, removes rating figures, turns a date token such as `Today` into a `yyyy-MM-dd` date, and leaves out a placeholder such as `- Select -`. A default of a DropDown, a Radio, or a read FileLookup that is not an option, and whose decoded HTML entities give exactly one option, goes out as that option, such as `&#163;2,500` as `£2,500` (Task 9q, [R15](/docs/core-issues/r15-default-html-entity.md)). Any other default goes out as before. Then it lays the mapped answers over them. It never sends a `_Row<n>` name. Each name goes out once. The dry run and the write use the same body.
- `buildQuoteProposal` gives one step for the quote and, in phase 3, one attach step that depends on it. Each answer in the step has before (the default, or the record for an adjustment or renewal) and after (the mapped value).
- The read-back matches names without regard to case, because Core stores the question's own `FormName`.
- `compareQuote`: failed when the client did not send the quote, on a 4xx, or on a 200 with `ValidationErrors` and no `CaseRecord`. Unknown on a 5xx, a time-out, a network failure, a 2xx that does not parse, or a 2xx with no `CaseRecord` and no `ValidationErrors`, because a case may exist. Held when the record is referred or `Declined`. Done otherwise. Then the read-back compares each sent answer with the stored answer and lists each difference.

### client

- Each write route goes into `WRITE_ROUTES`: `POST /quote/`, `/quote/{requestId}:validate-all`, `/quote/adjustment`, `/quote/renewal`, `/fileuploads/upload`, `/documents`. `canWrite` already refuses live and a read-only session.
- `:validate-all` is a check route, not a write. A new list, `CHECK_ROUTES`, holds only it. `canCheck` allows it on every environment, live included, and refuses a read-only session. No other POST is allowed on live.
- `attachToCaseRecord` retries a 503 with a fixed back-off and a limit. When the limit is reached, the step shows "outcome unknown" with the upload ids.

### worker

- `routes/act.ts`: a new task, `map-submission`. The body has a `submission` field with its own limit, under the platform's window. `MAX_MESSAGE_CHARS` does not apply to it.
- The Worker stores nothing from the body and logs no field.

### ui/ingest

- The facts review shows each fact, its quote, and its disposition, before the steps. An unresolved fact says why it is open: "No question takes this fact." for `not mapped`, and "The model asked a question about this fact." for a clarification that resolves to no option (Task 9n). The model's question shows in its own field, as plain text.
- Every fact is resolved before Confirm (Nic, 2026-11-29). The facts whose state is `not mapped` show in their own group, "No question in this scheme takes these facts", with one action "Mark all as not needed". The group is not shown when it is empty. Each fact with an issue, and each fact of the group, has its own action "Mark as not needed", and the person can undo a mark. A mark holds the fact id in React state only. It writes nothing and changes no answer. The proposal blocks Confirm with the issue `quote:open-facts` while a fact is open. The open facts do not stop the check by itself (Task 9n). Nic kept this block on 2026-11-29: before Task 9n, a fact with an issue did not block Confirm. A mark holds the key of the blocking issues that it resolved, and counts only while the fact has the same issues. A successful retry of a unit drops every mark. Each answer and cover date of a marked fact leaves the body and the proposal, and the review says that the fact gives no value. While a unit failed, a fact that is not mapped shows in the group "Facts that a failed unit may take", not as a fact that no question takes. After "Mark all as not needed", the focus moves to the group heading, and a polite live region says what changed (review of Task 9n).
- A mapped row of a gate Yes from a sum insured (the conversion of map rule 11) shows the note "The amount of this fact goes to no question." when no disposition of the fact goes to a number question (Task 9r, 2026-11-30). The note does not block. The copy of the review holds it too.
- A Required or Invalid decision of the facts review says which answers put its question in play (Task 9s, Nic, 2026-11-30): "Shown because <question text> (<name>) is <value>", then the source of the answer. The source is a fact with its label and line, the scheme default, the case, the person, Clef, or code. The fact label links to the fact row. Each further true branch of an OR has its own line. Code shows a line only when it is certain: a rule that code cannot evaluate, a Hide trigger, a Show trigger with no rules, a load error, or a loop gives no line. The line uses the answers of the body: a fact marked as not needed gives no answer, and of two facts that conflict, the first gives the value until the person picks one (review of Task 9s). The in-play check of the mapping reads the same first value. While a conflict decision on a controlling question is open, no line shows. An Invalid decision shows its line only while the check that gave Core's message is for the current answers. A fact with no mapped row links to its row in the lists of open facts, else an announcement says that the fact is not shown. The line follows the current answers, and "Copy the review as text" includes it.
- "Copy the review as text" (Task 9q, 2026-11-30) puts a plain-text listing of the review on the clipboard: the summary, each decision with its question, state, value, quotes, and notes, each open fact with its issue and mark, each mapped fact with its quote line, question, value, and conversion, and each unused fact with its reason. Code builds the text from the review in memory at the click. Nothing is stored or logged. A status line says whether the copy worked.
- Closed decisions have their own group "Done" (Task 9z, Nic, 2026-11-30). The open decisions show first. A decision that the person answered, or that took Clef's choice, a convention, or a value that code worked out, moves to the group "Done" at the end of the decisions. The group is collapsed and shows its count, "Done: N decisions". Each row of the group is one line: the number, the question text and name, the value, and the source ("you", "Clef", "convention", "worked out by code"). The line opens to the full decision row, so the person can change the answer. A decision that opens again moves back to the open list. The numbers never change. The summary and the open line count open decisions only. Up and Down move between open decisions. The person reaches the group with Tab. When the row with the focus moves, the focus goes to the next open decision, or to the row in its new place, and the polite live region of the review says so. A row whose text, number, date, or drop-down control has the focus keeps its place until the focus leaves the row, so a typed answer does not move the row. Under "Mapped facts", a fact whose value came from a closed decision shows one line "<label>: <value>, from D<n>" with a link to the decision, not a full row. A gate gives no value to its facts, so its facts get no such line. The copy of the review lists the open decisions, then the group "Done", then these lines under their pages.
- Each group below the decisions folds (Task 9ac, Nic, 2026-11-30): "Facts with an issue", "No question in this scheme takes these facts", "Facts that a failed unit may take", "Mapped facts" (its pages stay nested), and "Not relevant and replaced". Each is a native details element. The summary gives the group name and the counts, such as "(27, 27 marked)", and the counts update live. A group starts open when a fact in it needs the person, else collapsed. A group does not close when the person resolves its last open fact. A new mapping applies the rule again. A marked fact is one line: "<label> <value>: not needed · Undo · Show in the submission".
- The proposal uses `Proposal`, `ConfirmBox`, `useConfirm`, and `runSteps`. One Confirm surface.

## The loop

Map and check:

1. **Load.** Read the published set and the scheme. For an adjustment or renewal, the open case's latest record and answers. Read the submission in the browser.
2. **Act.** Code builds the curated context and the units. The model gives the facts and dispositions. Code checks them. The person resolves what remains. Code builds the body, then the browser runs the dry run.
3. **Apply.** Nothing in phase 1.

Write:

1. **Load.** As above, plus the client and the agent picks.
2. **Act.** Code builds the proposal from the dry-run body.
3. **Apply.** After Confirm: send the quote, then attach the file if the step is on. Read the new record, its answers, and its referrals. Compare.

## Code style

Same as slice 4. In addition:

- Each check is one function with one test. Each cites its Core line or names its convention.
- A submission, a fact, a client name, or an answer never goes into a log line, a test fixture from `inputs/`, or browser storage.

```ts
// A 200 is not success: Core returns validation errors with a 200 and no record (CRCS:602-605).
// A 4xx is failed. A 5xx, a time-out, a network failure, or a 2xx that does not parse is unknown: a case may exist.
export function compareQuote(reply: ApiReply<CaseResponse>): QuoteResult {
  if (!reply.ok) return isRefusal(reply) ? { kind: "failed", reason: replyReason(reply) } : { kind: "unknown", reason: replyReason(reply) };
  const record = reply.body.caseRecord;
  if (record && reply.body.validationErrors?.length) return { kind: "unknown", reason: ERRORS_WITH_RECORD };
  if (reply.body.validationErrors?.length) return { kind: "failed", errors: reply.body.validationErrors };
  if (!record) return { kind: "unknown", reason: NO_RECORD };
  if (record.referred || record.recordStatus === "Declined") return { kind: "held", record };
  return { kind: "done", record };
}
```

## Testing strategy

- vitest. Tests sit beside the code. Tests run offline with the fake AI binding.
- Fixtures are synthetic. The `*-submission-fake.md` files in `inputs/` are synthetic and may become fixtures after a check for real names. The files in `inputs/DataIngestionExamples/` never become fixtures.
- The agent writes new synthetic submissions from the real files: the same structure and kinds of fact, with every identifying feature removed and made up again. Each one targets a scheme on dev. Each one holds values that fit no option and implicit gates on purpose.
- `domain/ingest`: each check with a mapping that passes and one that fails. A quote not in the text. A conflict. A split with and without a conversion. Units cover every page once.
- `domain/quote`: `quoteAnswers` with defaults, tables, composites, and choices. One body for the dry run and the write. `compareQuote` for each outcome. The adjustment delta.
- `client`: each route with a fake `fetch`: the path, the method, and the body. The attach retry on 503. The allowlist refuses each new route on live.
- `worker`: the `map-submission` task with a valid reply, a reply that does not parse, a model error, and a sliced job.
- `ui`: the facts review blocks Confirm on an unresolved fact. Confirm stays blocked until the dry run is Valid. Confirm, then done, held, and failed.
- E3: the synthetic submissions with the expected mapping. The scorer compares the destination and the value, not the exact quote span (`model-analysis.md:121`). It also scores each expected clarification: a misfit value must be `needs clarification` with the destination of its question, not a mapped option (Nic, 2026-11-27). A fact or a clarification whose quote is not in the submission gets no credit, and the scorer counts the failed quotes. A separate score measures Clef's option for each misfit value and each implicit gate, at each threshold, as E6 did for the status. Nic picks the threshold from it. Nic runs E3 with `wrangler dev --remote`.
- `domain/ingest`: `questionsInPlay` with a trigger met and not met. `resolve` with a Clef option above the threshold, below it, and not in the list. A gate with Clef's Yes and No.

## Boundaries

Always:

- Keep the product rules in CLAUDE.md.
- Run the dry run before a write proposal shows as ready.
- Read the record and its answers again after each write, and compare.
- Keep A10 and A12, which repeat product rules in CLAUDE.md.
- Show the email warning in the Confirm box on labs and beta.
- Run `pnpm test` and `pnpm build` before each commit.

Ask first:

- Add a write route not listed in this spec.
- Call `POST /clients`, or a `{requestId}` create route.
- Send `VisibleToAgentsAndClients` true by default.
- Add a field to the curated context.
- Use a file from `inputs/DataIngestionExamples/` anywhere other than labs.

Never:

- Write on live. The validation check is the only POST on live.
- Confirm from typed text.
- Show a quote as done from the HTTP status alone.
- Take an id or a before value from model text.
- Store a submission, a fact, an answer, or a client name in the Worker or in browser storage.
- Commit a file from `inputs/`.
- Call SchemeServe from an agent session. Nic saves each response in `inputs/`.

## Success criteria

1. `pnpm test` and `pnpm build` pass.
2. Phase 1: on dev, Nic drops a synthetic text submission on an open scheme. The facts review shows every fact with its quote and disposition. The dry run shows Valid, or the invalid questions with Core's message. Nothing is written.
3. E3 has a GLM 5.3 run recorded in `docs/model-results.md`. Nic accepts the result before the UI calls the model.
4. Phase 2: Nic confirms a new business quote on dev, once with a picked client and once with no client. The result shows the case id, the status, and the premium or the referred mark. The read-back lists no difference in the answers.
5. Phase 3: the submission file shows in the case's documents on dev.
6. Phase 4: Nic confirms an adjustment on an On Cover dev case. The step shows only the changed answers, with before from the record.
7. Phase 5: Nic confirms a renewal on a dev case of a renewable scheme.
8. Phase 6: a synthetic PDF and a synthetic DOCX give the same facts review as their text form.
9. On live, the facts review and the validation check work, and the client sends no other POST.

## Risks

| Risk | Impact | Mitigation |
|---|---|---|
| The mapping quality is too low, as in the experiment. | High | E3 gates the UI. Code fills the conversions it can prove. The person edits a value before Confirm. |
| A quote on labs or beta emails a real broker or client. | High | The Confirm box says so. Phase 2 is tested on dev first. |
| A rating error throws after the record is saved. | Medium | An error after the send shows "outcome unknown". Assist reads the case records of the client to find a new record. |
| `toMarkdown` gives poor text for real PDFs. | Medium | Done: pdf.js in the browser gives a transcript with each tick in place (T18b, 2026-11-27). Pages it cannot read go to the vision fallback (T18c). |
| The upload returns 202, then never becomes ready. | Low | The retry has a limit. The step shows "outcome unknown" with the upload ids. |
| A picked client is changed by the answers. | Medium | The proposal says that Core updates the client from the answers. |

## Open questions

None. Both entry checks ran on dev on 2026-11-27. Folder 1 gave two `Valid` checks. Folder 2 gave two quotes and an attach. See [Facts from Core](#facts-from-core).

Answered on 2026-11-26:

1. E2: E3 alone gates the model.
2. Design: a Claude Design pass first.
3. Real submissions: on labs, writes included. Synthetic on dev, written from the real files.
4. Core stubs: raise R13 and R14.
5. Agent picker: on every scheme. Attach: visible by default.
6. Clef proposes the option for a misfit value and the Yes or No of a gate. The person always decides.
7. Live: the validation check is allowed. No write.
8. Emails warning on labs and beta: confirmed. Choices: show the option label and send the option value (A11, Nic, 2026-11-27).
9. The slice 1 parser already reads question and page triggers, default values, the required flag, and the `showOnFirstPremiumQuote`, `showOnMtaQuote`, and `showOnRenewalQuote` flags (`ss-assist-app/src/domain/question-set/types.ts:141-155`, `:183-186`, `:221-223`). `in-play.ts` builds on them.
10. Live: the validation check runs by itself after each change, as on the other environments. Nic decided on 2026-11-27.
11. The test of a blocked renewal (`S11`) waits. Scheme 71616 is renewable. Nic decided on 2026-11-27 to leave it for now.

## Follow-ups

Done on 2026-11-27:

1. The slice order in [Rewrite Brief](../../rewrite-brief.md#slice-order): this slice is slice 5, slice 6 is empty, and the "Get quote" link moved to slice 13.
2. [Model Analysis](model-analysis.md): E3 gates slice 5, and E2 is not built.
3. Contract questions 11 and 12 are answered in [Core Contract Questions](../../core-contract-questions.md).

4. The Claude Design prompt is `design/PROMPT-ingestion-quotes.md`. The phase 1 UI waits for its artboards.
