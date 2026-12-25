# E3 Synthetic Submissions

Nine synthetic broker submissions for the E3 mapping evaluation. The seventh is the transcript of a synthetic PDF page. The eighth measures condition facts (Task 9n), and two facts with the same answer (Task 9q). The ninth measures an "of which" part in a second fact, an activity beside a trade, and a sum insured with its gate (Task 9r).
Each file uses the structure and the kinds of fact of a real broker presentation.
All names, addresses, references, figures, dates, and wording are new.
Phone numbers come from the Ofcom ranges for drama use. Email domains use `.example`.
Postcode areas do not exist in the UK, so no postcode identifies a real address.

## Target Scheme

All nine files target scheme 71616, Residential and Commercial Property Owners, on dev.
The options come from these sources:

- The question set `residential-and-commercial-property-owners-questionset-2026-11-23-120302+0000.json`.
- The data lookups 10840 (property type), 10841 (residential occupancy), and 10834 (trade), from the slice 5 dev capture.

The integration tests copy of the scheme has the same questions and options. Only the document field `MDWordMarkel` is different. So each file can also target that copy.

Each start date is later than 2025-05-01, so `RolloverYN` is in play. Each file answers it with No.

## Terms

- **Misfit**: a value for a choice question that fits no option. The expected disposition is `needs clarification`, with the destination of the question that the value belongs to (Nic, 2026-11-27). Clef proposes an option.
- **Implicit gate**: the submission gives the detail of a section, such as a sum insured, but gives no Yes or No to the question that shows the section. The expected disposition is `needs clarification` for the gate. Clef proposes Yes or No.
- **A detail that proves the section** (Nic, 2026-11-27, after E3 run 3): a detail that proves that a section applies is an explicit Yes to its gate. For example, a description of a camera system gives `MP_CCTV` Yes, and "Years claim free: 2" gives `Any_Claims` Yes. So four gates of the first draft are now expected facts with the value Yes: s2 `MP_FlatRoof`, s4 `MP_CCTV`, s5 `Any_Claims`, and s6 `MP_AlarmYN`. A request for a cover with no amount still leaves the gate implicit.
- **A sum insured means Yes** (Nic, 2026-11-29, Task 9m): a sum insured or a limit that the submission gives for a cover is an explicit Yes to the gate question of that cover. This replaces the part of the decision of 2026-11-27 that left such a gate implicit. So three more gates are now expected facts with the value Yes: s2 `Terrorism`, s3 `MP_LoRYesNo`, and s5 `Terrorism`. The mapping maps Yes with the conversion "A sum insured for the cover means that the cover is required." A missing sum never gives No. The rent amounts of s1, s4, and s6 are rent, not a sum insured named for the cover, so those three `MP_LoRYesNo` gates stay implicit until Nic decides. Five implicit gates remain.
- **Split fact**: one fact of the submission that gives values for two or more questions, each by its position or by its label, such as "Day one uplift on buildings and contents: 20% & 15%". The expected facts of a split have the same quote, and each has a `split` field. The mapping gives one disposition for each question. Each conversion names its part of the fact, and code checks that the part is in the fact value (Nic, 2026-11-27, T9e).
- **Derived value** (Nic, 2026-11-27, T9f): a fact that answers its question only after a calculation, such as a year of purchase for the years owned. The expected disposition is `needs clarification` with the destination and the calculation name, `age at inception` or `years since`. Code makes the calculation. s4 gives "Year purchased | 2019" for `MP_YearPurchased`. Scheme 71616 has no age question, so E3 does not measure `age at inception`.
- **Condition fact** (Task 9n, map rule 22, Nic, 2026-11-29): a fact that states the thing that a Yes or No question or a choice question asks about, so that one answer follows with no assumption. The mapping maps that answer with a conversion that names the step. A fact that only makes an answer likely leaves the question open. s8 measures both kinds.
- **Candidates**: the options that Clef will probably consider. They are a guide for Task 8, not the expected answer.

## Quality on real submissions

Nic's intent of 2026-12-24 applies here: an evaluation must prove high quality. For a real submission, the manual run of Nic is the answer key. Assist and Heron each get a score against it. No task for this exists yet. `docs/model-quality.md` gives the method and the data rules.

## The cases and the scorer

Plan: Task 8 in `docs/specs/doing/slice-5-ingestion-and-quotes-plan.md`.

- `cases.json` is a draft. The agent drafted it on 2026-11-27 from the six submissions and the question set of scheme 71616. Nic corrects the expected facts and the Clef choices.
- `cases.test.ts` checks the cases. `score.test.ts` checks the scorer.
- This file is the one source of the scoring rules. `score.ts` implements them. The comparison of a fact, rules 2 to 5, is in `src/domain/synthetic/compare-answers.ts`. The test of the ingestion with a made-up document uses the same code (slice 13 Task 39).
- `saved-runs.test.ts` checks that the scores of the saved runs in `inputs/eval-runs/` do not change. It skips where the runs are absent. `ASSIST_INPUTS` names another `inputs` folder.

### The case shape

`cases.json` has `schemes` and `cases`. `schemes` gives, for each scheme id, the question of each `client` type and each `cover` field. The scorer has no question set, so it finds these questions here.

| Field | Meaning |
|---|---|
| `id` | `e3-` and the submission prefix, such as `e3-s1`. |
| `submission` | The file name in `submissions/`. |
| `schemeId`, `quoteType` | The target scheme and the quote type. All nine cases are `FirstPremium`. |
| `facts` | The expected mapped facts. Each has a `label`, a `quote` from the submission, a `destination`, and a `value` in the form that the body sends. `accept` lists other destinations and values that are also correct. `split` is present on each part of a split fact: `value` is the whole fact value, and `part` is the text of it that this question takes. |
| `misfits` | Each value that fits no option: the `destination`, the fact `value`, a `quote`, and `clef`, the options that are a correct choice. |
| `gates` | Each implicit gate: the gate `destination`, the `evidence` in the submission, and `clef`, the correct answer. |
| `derived` | Optional. Each derived value: the `destination`, the fact `value`, a `quote`, and the `derivation` name. It gets no Clef item. |
| `open` | Optional. Each open question (Task 9n): a `label`, the `quote` of the fact, and the `destination` of a condition question that the fact does not settle. It gets no Clef item. |
| `note` | What the case tests. |

The draft lists the facts that have a choice, a number, a date, or a name. It leaves out most free text, because a free-text value has more than one correct form. It also leaves out the questions whose options come from a lookup that was not read: the alarm lookups, `MP_TypeOfInterest`, and `Claims_Table_TypeofLoss`.

### Scoring rules

Each rule applies to one mapping reply for one case. The scorer compares the destination and the value. It never compares the quote span (`docs/specs/doing/model-analysis.md`, "Scorer rules").

1. Parsed: the reply parses with `parseMapping`. An error reply, or a reply that does not parse, is incorrect on every measure.
2. Quote check: the scorer keeps a fact only when `quoteMatcher` finds its quote in the submission. The quote matches under one of three folds. The old fold folds white space only. The new fold also folds the marker of a markdown definition list, so "Term: definition" and "Term? definition" match. The colon fold also accepts "Term?: definition" (E3 run 6, 2026-11-28). This is the check of `checkMapping`. A fact whose quote fails it gets no credit as a fact or as a clarification. The scorer also drops a disposition of a fact that does not exist. It counts the failed quotes as their own measure. It never compares the quote span.
3. Names: the scorer turns each mapped disposition into answer names and values.
   - A question or a part takes its question name. A cell takes the table, the column, and the row.
   - A client or a cover destination takes the question of its alias in `schemes`.
   - A value with parts gives one name for each part.
   - Names and values are compared with no regard to case or to runs of white space.
4. Fact destination: the reply maps a value to each name of the expected fact, or of one accepted alternative. An expected part, such as a postcode, matches the same part of a value with parts.
5. Fact value: the destination is correct, and each value that the reply maps to those names is the expected value. So a conflict at the destination is a wrong value.
   - Each part of a split fact scores as its own expected fact, by its destination and its value. So the whole value on one question is a wrong value there, and a missing destination for the other part.
   - Shared (Task 9q): when two or more expected facts of a case name one answer name, each of them is shared. A shared fact has a correct value only when the reply maps the expected value to that name from at least as many facts as the case expects there. So one fact alone gives each shared fact the destination, but not the value. The totals give `facts.shared`, the shared facts with a correct value.
6. Misfit: the outcome is one of these:
   - `clarified`: the reply gives `needs clarification` with the destination of the misfit, and maps no value to it. Only this outcome is correct.
   - `guessed`: the reply maps a value to the destination. A guess is wrong, also beside a clarification.
   - `missed`: the reply does neither. A clarification with no destination is missed.
7. Derived value: the outcome is `named` when the reply gives `needs clarification` with the destination and the expected calculation name, and maps no value to it. Only `named` is correct. `unnamed` is a clarification with no name or another name. `guessed` is a mapped value, because the model computed the number. `missed` is neither.
8. Gate: the outcome is `left` or `clarified` when the reply maps no value to the gate. Both are correct, because code asks for the gate. `guessed` is wrong.
9. Open question (Task 9n): the outcome is `left` or `clarified` when the reply maps no value to the destination. Both are correct. `guessed` is wrong: the model answered a condition question from a fact that does not settle it. The totals give `open.correct` and `open.guessed`.
10. Unexpected: the scorer lists each destination that the reply maps and that the case does not name. The draft does not list every fact, so this list is not scored. It helps a reviewer find a missing expected fact.

### The Clef score

The Clef score is separate from the mapping score, as the status-only score of E6 is.

1. `clefItems` lists one item for each misfit and each gate, with the id `<case id>/<misfit or gate>/<destination key>`. A misfit item holds the fact value, and the quote of its fact as evidence (Nic, 2026-11-27, T9e). A gate item holds the evidence.
2. A reply is `{ value: { option, score } }`, with the score from 0 to 1, or an error. Any other reply has no option.
3. The reply is correct when its option is one of the `clef` options of the item, with no regard to case.
4. At each threshold, a reply with a score at or above the threshold shows preselected. The others are asked.

| Measure | Denominator |
|---|---|
| Accuracy, and accuracy of each kind | All items, and the items of the kind. |
| Preselected, wrong preselected, asked | All items, at each threshold. |
| Correct when preselected | The preselected items, at each threshold. |

The default thresholds are 0.5, 0.6, 0.7, 0.8, 0.85, 0.9, and 0.95. Nic picks the threshold from these scores.

### Run E3

E3 runs with the real AI binding of `pnpm eval:worker`, at the E3 checkpoint of the slice 5 plan. Nic decided on 2026-11-27 that the agent runs E3 itself, one run at a time, at low load. `eval/e3/run.test.ts` runs the whole command offline with the fake AI binding.

Before the run, save these files in `inputs/`. Git ignores that folder.

1. The question set of scheme 71616: `questionset-175267-dev-api.json`, the reply of `GET /questionsets/175267` on dev. The input is the API reply. The UI export of a question set does not parse, because it has no `schemeId` and no `masterAccountId`. `--question-set <file>` names another file.
2. The lookups: `e3-lookups.json`, a JSON list of the saved replies of `GET /datalookups/{id}`, one for each lookup. `--lookups <file>` names another file. With no file, or with a lookup missing, the run continues. The progress then names the id of each lookup not read, so that you can save it. The summary lists each lookup not read in `lookupsNotRead`, and each Clef item on such a lookup in `clefNotRun`.

On 2026-11-27 the new business context of set 175267 named 16 lookups. `e3-lookups.json` held 11 of them. The 5 not read were 10833, 10835, 10837, 10844, and 10846.

Then run these steps with Node 22:

1. Start the eval Worker in one terminal: `pnpm eval:worker`.
2. Start the run in a second terminal: `pnpm eval:e3`.

**The clean copy (slice 13 Task 44).** `pnpm eval:e3 --methods response_format:strict-on --clean yes --out <new folder>` gives the model a clean copy of each submission. Code puts the real values back, and the scorer uses the same answer key. To compare, do the run 3 times with `--clean yes` and 3 times without it, at the same effort. The worst run counts. The mapping of a clean copy is as good when its fact scores are not below those of the normal runs. `notRestored` in `e3-summary.json` gives the open answers of each case, which are the extra work of the person. `notOffered` gives the answers with a number that the quote does not hold. Assist shows no value for such an answer when code cannot prove it. `clean.test.ts` checks the restore step with no model. The list of names comes from the answer key, so this run does not measure the search for personal data.

**The cost and the waiting time.** `measures` in `e3-summary.json` gives the tokens, the cost, and the waiting time of each submission. `usdFullRate` has all input at the full rate. Use it to compare two runs. `usd` has the cached input at its lower rate, and is `null` when no call gives its cached tokens. `callsWithNoCacheCount` counts the calls with no cached count, such as a stream that broke. `usd` has their input at the full rate, so it is then a high estimate. `estimatedWaitSeconds` is an estimate of the time that a person waits for this submission alone, without the Clef calls. Code works it out from the duration of each call, with the order and the parallel calls of the browser. A failed call that ran again counts in the waiting time. The browser also sends a unit again after a bad reply. The runner does not, so the estimate has no time for it. `callsWithNoTokens` or `callsWithOneCount` above 0 means that the cost is too low. The second one counts the calls with only one of the two token counts. `repliesAtLimit` counts the replies that the platform stopped at its output limit. It is `null` for a run before 2026-12-25, because that run did not save it. `callsWithNoLimitMark` counts the calls that do not say it, such as a call that failed before its stream. Above 0, `repliesAtLimit` can be too low.

**A second score.** `--score <folder> --out <new folder>` scores the saved replies of a run again, with the code of now and no model call. Give the same options as the run. A reply counts when the inputs of its case are the same now. `notScored` in the summary names each other case. A comma list of folders gives one summary, and each case comes from one folder. `--cases e3-s3` runs one case, or a comma list of cases.

What the run does:

- The runner reads the question set and builds the curated context of each case, as the browser does: `setBehaviour` for the quote type, and the options of each lookup that was read. Code leaves out each question and page whose Show triggers can never hold, and the summary lists them in `neverShown`. The eval Worker bundles no question set.
- Each case has one extract call first, with the line id `<case id>~extract`. It sends the submission alone, and the model gives the facts. Code gives each fact its id, and drops a fact whose quote is not in the submission.
- `sliceForModel` slices the context into units of whole pages, each in the GLM 5.3 window. `--unit-questions` sets a limit of questions, and a page with more questions is then a unit of its own. Each unit gets the whole submission, the facts with their ids, and its own pages, and its line id is `<case id>~unit-<n>`. A case whose extract reply is an error, does not parse, or gives no fact runs no unit. The units of a case with no fact are done with no disposition. Nic decided this on 2026-11-27, after each call of the first real run timed out with the whole context of 336 question entries. On set 175267 a new business case had 4 units at 40 questions. It has 1 unit with no limit of questions, which is the default since 2026-12-24.
- `--unit-questions <n|none>` sets the most questions of a unit. With `none`, only the window of the model sets the units. The default is the size of the product. The runs before 2026-12-24 have 40. The size is part of the hash, so another size needs a new output folder.
- The scorer joins the units of a case with `joinUnits`, by fact id. It scores the units that are done. `failedUnits` in each case score lists a failed unit with its pages and its error kind. An expected item on the pages of a failed unit scores as not covered, and `notCovered` in the totals counts it apart. A failed unit is a unit whose final line is a bad reply, a reply that does not parse (`unparsed`), or a reply that names a fact id or a replacement that code did not give (`unknown-fact-id`, Task 9h). The join report counts `unknownFact` and `unknownReplacement` still include each such disposition. A platform error is not a model result, so a second run calls that unit again.
- The runner keeps `--interval-ms` between the starts of two calls. Up to 4 calls can be in flight at one time.
- A lookup or a choice list with more than 255 options goes to the model as a long list, with no options. The model gives the value as the submission writes it. Before the scorer reads a reply, code matches each such value against the full list, with no regard to case or white space. A match maps to the option. No match becomes needs clarification with the destination, which is a misfit. On scheme 71616 the trade lookup 10834, with 2511 options, is a long list.
- The default configurations are `response_format:strict-on`, the method of the act route, then `clef` and `clef-flash`. `--methods` takes the other GLM configurations of E1.
- Clef gets one item at a time: the fact value with the quote of its fact and the option list of a misfit, or the gate question with its evidence and its options. The question text of the set goes with it. An item with no option list, a lookup that was not read, or more than 255 options gets no call. It has no option, so it is not correct. So the `MP_Trade` item of s2 gets no Clef call.
- `e3.jsonl` holds one line for each call. `e3-summary.json` holds the mapping score of each GLM configuration, the Clef score of each Clef configuration at each threshold, the durations, the tokens, the 429 count, and the error counts. A second run with the same folder resumes from `e3.jsonl`.
- The `response_format` schema of each unit call lists the fact ids of its unit in an enum, as the act route does (Task 9h). The prompt text shows the schema with a fact id as free text, so the fixed part stays the same for each unit.
- Each line holds a hash of the prompts and of the inputs of the run: the context and the submission of each unit, and the input of each Clef item. The facts are model output, so they are not in the hash. When the question set, the lookups file, or a submission changes, the hash changes. A run into a folder with lines of another hash then stops before any call. Use a new output folder.
- `--effort <max|high|low>` sets the reasoning effort of GLM 5.3 on each extract call and each unit. Clef calls never get it. With no `--effort`, the calls send no `reasoning_effort`, and the model default `max` applies. The effort is part of the hash, so a run at another effort needs a new output folder. Each line records `effort`: the value sent, or `null` when the call sent none. GLM 5.3 maps `medium` to `max`, so the runner refuses `medium`. Nic decided this on 2026-11-27 (T9c). The act route sends no effort (Nic, 2026-12-24), so a run with no `--effort` matches production, and keeps its hash. The runs from 2026-11-27 to 2026-12-24 are at `high`.
- A list of more than 255 options gets no Clef call in slice 5. Code does not filter the list. Task 11 shows the person why no proposal is given.

### Open points for Nic

- The Clef choices are a guess where two candidates are near. Check each one:
  - s1: `Thatch - Fibre` for long straw, `35` for an uplift of 30%, and `250` for an excess of £350.
  - s2: `Tea and Coffee Specialist Shops`, `36 Months` for 30 months, and `5000000` for £3,000,000.
  - s3: `Holiday Let`, `Wood` for biomass pellets, and `1000` for £1,500.
  - s4: `Brick` for the mixed walls, `Other` for fibre cement sheet, and `2500` for £2,000.
  - s5: `Professional working` for the company let.
  - s6: `Limited Partnership` for an LLP, and `Other or more than 1 of the above` for the heat pump.
- `DisclosureStatment` expects `Yes` in each case. The submissions answer the separate declarations, not the one statement.
- s1 and s5: `Insured_Name` expects the proposer's name, with and without the title.
- s4 `MP_Trade` expects `Garage Services`, and s6 expects `Accountants`. Lookup 10834 in `e3-lookups.json` holds both options. `MP_Trade` is a long list, so code matches only the words that the model gives. A value such as the whole s4 line, with "vehicle servicing and MOT testing", matches no option and becomes a misfit.
- s6: `ERNExempt`, `ERN_Number`, and `WagerollCaretaker` are expected facts. The `EL_Limit` misfit hides them until the person answers it.

## Run the vision test

Slice 5 Task 18c (review R2 of 2026-11-28). The vision test measures the `read-page` request of the act route on the real vision model, `@cf/meta/llama-4-scout-17b-16e-instruct`. The request has the messages, the schema `{ lines: string[] }` in the bare `json_schema` form, and `max_tokens` at the room left in the window. The agent ran the live test 6 times on 2026-11-28 (runs v1 to v6). The platform accepted the request form each time, and each run gave the page "read".

### The synthetic page

`vision/vision-form.html` is the source of the synthetic page, and `vision/vision-form.pdf` is the PDF. Both are committed. The page holds new, invented text only: no name, address, broker, or insurer. It has three tick lists, and two of them end with "None". Each box is the glyph U+2610 (empty) or U+2612 (ticked). Each box stands 0.75 of the text height above the line of its option, so the layout marks the page "not read" with the reason `box-own-line`. The text layer gives each box an option word and a known state, so a correct reply makes the page "read" and checked. `vision/vision-form.test.ts` checks this with the browser layout code.

Make the PDF again after a change to the HTML, from `eval/e3/vision/`:

```bash
chromium --headless --disable-gpu --no-pdf-header-footer --print-to-pdf=vision-form.pdf vision-form.html
```

### The run

Run these steps with Node 22 from `ss-assist-app/`. Run one test at a time, at low load.

1. Make the JPEG of each page, at the size and the quality of the browser: `pdftoppm -jpeg -jpegopt quality=90 -scale-to 1600 eval/e3/vision/vision-form.pdf <folder>/page`. pdftoppm names the files `page-1.jpg`, or `page-01.jpg` for a file of 10 pages or more. Put the folder in `inputs/`, which git ignores.
2. Start the eval Worker in one terminal: `pnpm eval:worker`.
3. Start the run in a second terminal: `pnpm eval:vision --pdf eval/e3/vision/vision-form.pdf --images <folder>`. `--base <url>` names another eval Worker on localhost. `--out <folder>` names the output folder. The default is `inputs/eval-runs/<YYYY-MM-DD>-vision/`.

What the run does:

- The runner reads the PDF with the browser layout code (`readPdfPages` and `layoutPdf`, with the legacy build of pdf.js in Node). It finds the pages not read, with the option words and the box states of each (`pageOptions`).
- For each page not read, one at a time, it sends the JPEG as a data URI and the option words to `POST /read-page` of the eval Worker, with the page id `vision~page-<n>`. It never sends the file name. The states stay in the runner, as they stay in the browser.
- The eval Worker reads the body with the checks of the act route, and sends the request of the act route (`readPageRequest`) through the one model adapter.
- The runner judges each reply with `judgePage`, the check of the browser. The marked option words of the reply, line by line, must be the option words of the text layer in reading order, each with its state. The status is `read`, `unchecked` with its reason, or `not-read` with `missing` (option words that the reply lacks), `extra` (a mark beside an option word more than the text layer has, a mark-like text that is not a canonical `[x]` or `[ ]` (see the spec, "PDF transcript"), and on a complete page a mark that pairs with no option word or a mark more than the page has boxes), `wrong` (another state), and `order` (another order). A call with no reply to judge is `error`: `no-image`, `unreadable`, or the error kind of the model call, such as `bad-reply` or `bad-request`.
- Code sees only the boxes that are glyphs of the text layer. A box that the PDF draws as a shape is not checked.
- The check covers the word, the state, and the order of each tick box. It does not check the question labels or the free text of the page. It compares the `[x]` and `[ ]` marks only, so free text with no mark that the model invents, such as "Smoker: Yes" or a lone "X", is not detected.
- A page can be "read" only when every mark-like text of the reply is a canonical `[x]` or `[ ]` that the check paired and compared. Nic decided on 2026-11-28 to exempt the short groups and symbols of normal form text: a group of one currency sign or `%`, 1 to 3 ASCII digits, or 1 or 2 ASCII letters other than x and v, such as "(£)", "(12)", "(a)", or "(ii)", and the symbols `°`, `©`, `®`, and the fraction slash of "½". Any other short group, such as `(x)`, `[v]`, or "(iv)", and a square bullet still make a page not read. That is a safe failure.
- The eval Worker gives 413 `too_large_for_model` when the request leaves no room for the output, as the act route does.
- `vision.jsonl` holds one line for each page: the page, the reason of the layout, the count of option words, `complete`, the status, the model, the duration, the tokens, and the lines that the model read. `vision-summary.json` holds the counts, the errors, the median and the longest duration, and the tokens.
- The lines hold the text of the page. For a real PDF, keep the output in `inputs/`. Never commit a results file.

What to look for in the first run:

- A `bad-request` error means that the platform refused the request form: probably the `max_tokens` value or the bare `json_schema` form.
- A `bad-reply` error, or `unreadable`, means that the reply did not follow the schema.
- A `not-read` line shows whether the model dropped "None" (`missing`) or misread a tick (`wrong`).

## Summary

| File | Property kind | Property type option | Misfits | Implicit gates | Split facts |
|---|---|---|---|---|---|
| `s1-thatched-cottage-let.md` | Residential | Residential - House (Detached) | 3 | 2 | 0 |
| `s2-shop-with-flats-renewal.md` | Commercial | Commercial - Shops with Flat(s) Above | 3 | 1 | 0 |
| `s3-converted-house-flats-trust.md` | Residential | Residential - Multiple Flats (Converted House) | 3 | 2 | 0 |
| `s4-industrial-unit-garage.md` | Commercial | Commercial - Industrial Unit | 3 | 1 | 0 |
| `s5-maisonette-company-let.md` | Residential | None. The property type is a misfit | 3 | 1 | 1, into 2 questions |
| `s6-office-with-flat-llp.md` | Commercial | Commercial - Office with Flat(s) Above | 3 | 1 | 0 |

## s1: Thatched Cottage, Private Let

Scheme 71616. Residential.

Misfits:

| Question | Submission value | Options | Candidates |
|---|---|---|---|
| `MP_ConstructionRoof` | Long straw thatch over the whole main roof | Fixed list, 17 options | Thatch - Fibre, Thatch - Reed |
| `MP_BuildingsDayOneUplift` | 30% | 15, 20, 25, 35 | 25, 35 |
| `MP_ExcessForThisProperty` | £350 | 250, 500, 1000, and higher | 250, 500 |

Implicit gates:

| Gate question | Evidence in the submission |
|---|---|
| `MP_LoRYesNo` | Rent of £16,800 each year and a rent cover period of 24 Months. No Yes or No for loss of rent cover |
| `MP_ListedPremises` | Listing grade Grade II. No Yes or No for "is the property listed" |

Facts with no destination: bedrooms, storeys, most of the thatched roof supplement, and the request for a rebuild cost assessment. `MP_RebuildCostAssess` never shows.

## s2: Shop with Flats Above, Renewal

Scheme 71616. Commercial. The property type shows both `MP_Trade` and `MP_ResidentialOccupancy`.

Misfits:

| Question | Submission value | Options | Candidates |
|---|---|---|---|
| `MP_Trade` | Bubble tea shop | Lookup 10834 | Tea and Coffee Specialist Shops, Cafes and Cafeterias |
| `MP_LORPeriod` | 30 months | 12, 18, 24, 36 Months | 24 Months, 36 Months |
| `POL_Required` | £3,000,000 | 0, 2000000, 5000000, 10000000 | 2000000, 5000000 |

Implicit gates: none. `Terrorism` is an expected fact with the value Yes: the submission gives terrorism sums insured for the buildings and the rent (Nic, 2026-11-29).

Loss of rent has an explicit Yes in this file. The loss has an explicit Yes for `Any_Claims`. `MP_FlatRoof` is an expected fact with the value Yes: "26% to 50% of the roof is felt on timber" proves a flat roof (Nic, 2026-11-27).

## s3: Converted House in Flats, Owned by a Trust

Scheme 71616. Residential. The property type shows `MP_PremisesUpperFloors`.

Misfits:

| Question | Submission value | Options | Candidates |
|---|---|---|---|
| `MP_ResidentialOccupancy` | Short-stay serviced apartments, booked by visiting contractors for one to six weeks | Lookup 10841 | Holiday Let, Professional working |
| `MP_PremisesHeatedFuelType` | Biomass pellets | Fixed list, 11 options | Wood, Solid Fuel, Other or more than 1 of the above |
| `MP_SubsExcessForThisProperty` | £1,500 | 1000, 2500, 5000, 10000 | 1000, 2500 |

Implicit gates:

| Gate question | Evidence in the submission |
|---|---|
| `Legal_Expenses_Required` | Let property legal protection "for the 5 occupancy agreements". No Yes or No for legal expenses. The count fits `TenancyAgreementsNumberOfProperties` option 2-5 |

`MP_LoRYesNo` is an expected fact with the value Yes: the submission gives a loss of rent sum insured of £52,300 each year (Nic, 2026-11-29). The same fact also gives `MP_LORQ`.

`MP_TypeOfInterest` is a lookup (5146) that we have not read. The value "Mortgagee" is not a deliberate misfit. Check it against the lookup before Task 8.

## s4: Industrial Unit Let to a Garage

Scheme 71616. Commercial.

Misfits:

| Question | Submission value | Options | Candidates |
|---|---|---|---|
| `MP_ConstructionWalls` | Brick 60% and profiled steel cladding 40%. The question takes one material | Fixed list, 43 options | Brick, Metal, Other |
| `MP_ConstructionRoof` | Fibre cement sheet | Fixed list, 17 options | Asbestos, Corrugated Iron, Other |
| `MP_ExcessForThisProperty` | £2,000 | 250, 500, 1000, 2500, and higher | 1000, 2500 |

Implicit gates:

| Gate question | Evidence in the submission |
|---|---|
| `MP_LoRYesNo` | Rent receivable of £38,450 each year and a rent indemnity period of 12 Months. No Yes or No for loss of rent cover |

`MP_CCTV` is an expected fact with the value Yes: the camera system description proves CCTV (Nic, 2026-11-27).

The alarm answers (`MP_AlarmMaintaned`, `MP_NewAlarmType`, `MP_PoliceResponse`) are lookups that we have not read. Their values are not deliberate misfits.

## s5: Maisonette on a Company Let

Scheme 71616. Residential. The layout is a question and answer list, not tables.

Misfits:

| Question | Submission value | Options | Candidates |
|---|---|---|---|
| `MP_PropertyType` | Maisonette over the second and third floors of a purpose built block | Lookup 10840 | Residential - Individual Flat (Purpose Built) |
| `MP_ResidentialOccupancy` | Company let. An engineering firm rents it and houses visiting staff in it | Lookup 10841 | Professional working, Private Rental |
| `MP_LORPeriod` | 9 months | 12, 18, 24, 36 Months | 12 Months |

Implicit gates: none. `Terrorism` is an expected fact with the value Yes: the submission gives a terrorism sum insured of £214,000 for the buildings (Nic, 2026-11-29).

`Any_Claims` is an expected fact with the value Yes: "Years claim free: 2" proves a claim in the period, and the next field gives the details of one storm loss (Nic, 2026-11-27). The details fit `Claims_Table`.

Split fact: "Day one uplift on buildings and contents: 20% & 15%" gives `MP_BuildingsDayOneUplift` the value 20 and `MP_ContentsDayOneUplift` the value 15. Both questions take 15, 20, 25, or 35. Nic added it on 2026-11-27 (T9e), after a labs submission gave the claim-free years of buildings and of contents in one cell. Scheme 71616 has no claim-free question for buildings or for contents, so the uplifts stand in for them.

The property type misfit has an effect on the triggers. `MP_ResidentialOccupancy` and `MP_AdditionalTradesYesNo` show only after the person picks a residential property type.

## s6: Office with a Flat Above, Owned by an LLP

Scheme 71616. Commercial. The property type shows both `MP_Trade` and `MP_ResidentialOccupancy`.

Misfits:

| Question | Submission value | Options | Candidates |
|---|---|---|---|
| `StatusOfEntity` | Limited Liability Partnership | Lookup 5143, 14 options | Limited Partnership, Partnership, Limited |
| `EL_Limit` | £5,000,000 | 0, 10000000 | 10000000 |
| `MP_PremisesHeated` | Air source heat pump with ceiling fan coil units | Fixed list, 8 options | Air conditioning, Other or more than 1 of the above |

Implicit gates:

| Gate question | Evidence in the submission |
|---|---|
| `MP_LoRYesNo` | Rent receivable of £47,900 each year and a rent indemnity period of 18 Months. No Yes or No for loss of rent cover |

`MP_AlarmYN` is an expected fact with the value Yes: the alarm type, "Grade 3, dual path signalling to an alarm receiving centre", proves an alarm (Nic, 2026-11-27).

`EL_Limit` is also a gate for the wageroll and ERN questions. Its value is a misfit, not a missing answer, so it is not listed as an implicit gate.

## s7: PDF Transcript of a Proposal Form

Scheme 71616. Nic decided on 2026-11-27 (T18b) that Assist reads a PDF as a transcript in layout mode: the lines in reading order, each run at its column of a character grid, and each tick box as `[x]` or `[ ]` where it stands. Code makes no claim of a label, a pair, or a column.

The file is the transcript of a synthetic PDF page that `e3ProposalPdf` in `test/pdf-fixture.ts` makes in code. `transcript.test.ts` checks that the file is that transcript. The page has a Yes and No column table, where each box stands under the column of its header `Yes` or `No`, and inline rows, such as `Intruder alarm` followed by `[x] Yes [ ] No`. The quotes of the expected facts fold each run of spaces to one space.

The case measures whether the model reads the ticks. It has no misfit and no implicit gate. Its expected facts include `Any_Claims`, `MP_ListedPremises`, `MP_FlatRoof`, `DisclosureStatment`, `RolloverYN`, `MP_AlarmYN`, and `MP_CCTV`.

## s8: Single Shop Unit with Condition Facts

Scheme 71616. Commercial. Task 9n (Nic, 2026-11-29) measures map rule 22 with the questions of this scheme. The pub questions that Task 9n started from (such as walls of brick, stone, or concrete, a mill complex, or a risk type with activities) are not in scheme 71616.

Condition facts, expected with a value:

| Question | Fact | Answer | Step |
|---|---|---|---|
| `MP_FlatRoof` | Roof: Natural slate, 100% pitched | No | No part of the roof is flat. The same fact gives `MP_ConstructionRoof` Slate as its direct answer |
| `MP_SubsidenceTrees` | Nearest tree: 20 metres from the building | No | 20 metres is more than 5 metres |
| `MP_MoreThanOneBusiness` | Let to one commercial tenant | No | One tenant is not more than 1 |

Open questions, with no expected value:

| Question | Fact | Why it stays open |
|---|---|---|
| `MP_Flooding` | Location: High Street, in the town centre | The location says nothing of flooding or of the distance to water |
| `MP_AdjoiningPremises` | Location: High Street, in the town centre | A shop on a high street makes adjoining properties likely, but not certain |
| `MP_StateOfRepair` | Year built: 2019 | A recent building makes a good state of repair likely, but not certain. This is the kind of the negative example of rule 22, with another year than the rule (reviews O4 and O7 of Task 9n) |

Same answer from two facts (Task 9q, map rule 23). The survey summary at the end gives two facts again. Each question takes both facts with one value:

| Question | First fact | Second fact | Answer |
|---|---|---|---|
| `MP_YearOfConstruction` | Year built: 2019 | Date of construction: 2019 | 2019 |
| `MP_MoreThanOneBusiness` | Let to one commercial tenant | Commercial tenants: 1 | No |

The roof is one fact with a direct answer and one condition answer beside it (Nic, 2026-11-29, Task 9n decision C). `checkMapping` accepts one such condition answer for each fact.

Scheme 71616 has a separate trading name question, `Insured_Trading_AS`, so E3 does not measure the join of the proposer name and the trading name (Task 9n decision B).

Nic moved "Occupancy: business hours" to the positive examples of rule 22 on 2026-11-29: an overnight occupation, such as a hotel or staff who live in, would be stated as 24 hours. Scheme 71616 has no question of overnight occupation, so E3 does not measure it. The other negative example of rule 22, "Heating: radiators" against an open fire, has no question in scheme 71616 either.

No misfit and no implicit gate.

## s9: Tenanted Public House

Scheme 71616. Commercial. Task 9r (Nic, 2026-11-30) measures three map rules with the questions of this scheme. The pub questions that Task 9r started from (the contents and the electronic equipment sums, the risk type with "With Activities", and the loss of licence sum) are not in scheme 71616.

"Of which" across two facts (map rule 21). The submission gives the whole on one row and the part on the next row, which starts with "Of which":

| Question | Fact | Answer |
|---|---|---|
| `WagerollPropertyMaintenance` | Wageroll, property maintenance staff: £30,000 | 22000, the whole less the part |
| `WagerollCaretaker` | Of which caretaker: £8,000 | 8000 |

`EL_Limit` takes 10000000, so the wageroll questions are in play.

A trade and an activity (map rule 22). `MP_Trade` takes Public Houses from the trade fact. The entertainment fact, a disco one night each week, does not change it: no option of `MP_Trade` is a public house with activities. The trade lookup has "Discos and Dance Halls", but that is another trade. A disco value at `MP_Trade` is a conflict, so the trade fact scores a wrong value. Scheme 71616 has no risk type with an option for activities, so E3 does not measure the positive case of the rule. A unit test of `checkMapping` covers the conflict of two facts with different options.

A sum insured with its gate and an "of which" part (map rules 11 and 21, review O1 and C1 of Task 9r). "Loss of rent sum insured, each year: £40,000" and the next row "Of which outstanding debit balances: £4,000" give `MP_LoRYesNo` Yes, `MP_LORQ` 36000, and `MP_OutstandingDebtBalances` 4000. All three questions are on one page, so one unit takes them. Code accepts the gate Yes beside the whole less the part (review C1). The pairing is synthetic: scheme 71616 has no other Yes or No gate with an amount question and a question for a part.

The premises postcode goes to `MP_InsuredAddress`, as in s1 to s6.

No misfit and no implicit gate.
