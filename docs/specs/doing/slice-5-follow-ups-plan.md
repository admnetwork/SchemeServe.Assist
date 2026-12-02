---
cardLabel: S5 FU
type: Guide
title: "Plan: Slice 5, Follow Ups"
description: One task for each follow-up task of slice 5 (9b to 9af and 18b to 18g), so that each has a Favro card. The record of each task stays in its section of the slice 5 plan.
tags: [plan, slice-5, follow-ups]
timestamp: 2026-12-02T00:00:00Z
---

# Plan: Slice 5, Follow Ups

Spec: [Slice 5, Follow Ups](slice-5-follow-ups.md). The record of each task is its section in [Plan: Slice 5, ingestion and quotes](slice-5-ingestion-and-quotes-plan.md). This file only gives each follow-up a numbered heading, because `favro.py` makes a card only for a numbered task. Change a task in the slice 5 plan first, then copy its status line here.

## Task list

#### Task 1: 9b, Smaller mapping units

Status: done. Merged to `main` in `f3ec727` on 2026-11-27.

Slice 5 plan: section "Task 9b: Smaller mapping units".

**Description:** Nic decided this on 2026-11-27, after each call of the first real E3 run timed out. See "Small mapping units", "Extract once", and "Never-show questions and pages" in the spec. Code slices the context into units of whole pages with at most 40 questions. Up to 4 units run at one time. A list of more than 255 options goes to the model as a long list, and code matches the value. One extract-facts call gives the facts and code gives their ids. Each unit gives dispositions for those ids only, and `joinUnits` merges them. Code leaves out each question and page that can never show. E3 scores the ...

#### Task 2: 9d, The mapping tasks at the effort high

Status: done. Merged to `main` in `e0a40cd` on 2026-11-27.

Slice 5 plan: section "Task 9d: The mapping tasks at the effort high".

**Description:** Nic decided this on 2026-11-27, after the E3 runs at the effort `high` and `low`. See "Mapping effort" in the spec. The act route sends `effort: "high"` on the `extract-facts` and `map-submission` tasks only. Every other task sends no effort. A body still cannot set the effort.

#### Task 3: 18b, PDF text from the browser with pdf.js (done)

Status: done. Merged to `main` in `dc74eaa`. Status line added on 2026-12-02 from git. The status line below it is older.

Slice 5 plan: section "Task 18b: PDF text from the browser with pdf.js (done)".

**Description:** 

#### Task 4: 9h, Fact ids as an enum in the unit schema

Status: done. Branch `fix/slice-5-fact-id-enum`, merged to `main` on 2026-11-28. E3 runs 6 and 7 confirmed it.

Slice 5 plan: section "Task 9h: Fact ids as an enum in the unit schema".

**Description:** Found on 2026-11-27 in E3 run 5 (`inputs/eval-runs/2026-11-27-e3-dev-high-v5`). In s2, unit 1, the model wrote each fact id as a bare number, such as `"1"` for `"fact-1"`. The act route dropped 12 dispositions as `unknown-fact`. The browser did not show the drops, so each of those facts got a silent "not mapped". Nic chose the fix on 2026-11-27.

#### Task 5: 9i, The quote check accepts "Term?: definition"

Status: done. Branch `fix/slice-5-quote-fold`, merged to `main` on 2026-11-28. E3 run 7 confirmed it: 327 of 334 destinations, and 1 quote dropped in all.

Slice 5 plan: section "Task 9i: The quote check accepts "Term?: definition"".

**Description:** Found on 2026-11-28 in E3 run 6 (`inputs/eval-runs/2026-11-28-e3-dev-high-v6`). In s5 the extract call quoted 21 definition-list pairs as "Listed?: No", where the text has "Listed?" on one line and ": No" on the next. No fold of the quote check accepted that form, so code dropped those facts, and 15 expected facts were lost. The UI said that Assist dropped them. Nic chose the fix on 2026-11-28.

#### Task 6: 9j, A fact can quote pieces of a value split by its label

Status: done. Branch `fix/slice-5-quote-pieces`. E3 has not run with the new prompt hash.

Slice 5 plan: section "Task 9j: A fact can quote pieces of a value split by its label".

**Description:** Found on 2026-11-28 in a real run on labs. The PDF transcript of a broker submission, in layout mode (`pdf-layout.ts`), had the label "Premises address" in the middle of its multi-line value: the first lines of the address came before the label, and the town, the county, and the postcode came after it. The extract call gave 9 facts whose quote is not in the submission, and code dropped them. The UI showed only a count. The risk address was lost, so the Risk Address question showed "No fact in the submission". Nic chose the fix on 2026-11-28.

#### Task 7: 9k, Quote pieces on one line, and three map rules

Status: done. Merged to `main` in `373455fd` (`fix/slice-5-quote-pieces-lines`). Status line added on 2026-12-02 from git. The status line below it is older.

Slice 5 plan: section "Task 9k: Quote pieces on one line, and three map rules".

**Description:** Found on 2026-11-29 in a real run. Review fix O1 of Task 9j refused each next piece that starts on the line where the piece before it ends. That refused 7 facts that matter, so the claim table questions, the CCTV question, and several declarations stayed empty.

#### Task 8: 9l, A closed set of conversions that code can prove

Status: done. Commits `6ca67053` (RED), `70f8ce17`, `6709e032`, `114866b0`, `aa5e21b1`. Planned by Nic on 2026-12-02.

Slice 5 plan: section "Task 9l: A closed set of conversions that code can prove".

**Description:** A single mapped disposition whose value differs from its fact passes `checkMapping` when it has any conversion text (`checkMapped`). Only a value that differs and has no conversion gets `missing-conversion`. So a model can write a computed number, such as "27000" for a fact of "£40,000", with any text as the conversion, and the value passes. This path was on main before Task 9k.

#### Task 9: 9m, The findings of the Heron case 16837811

Status: done. Merged to `main` in `a4556caf` (`fix/slice-5-heron-811`). Status line added on 2026-12-02 from git. The status line below it is older.

Slice 5 plan: section "Task 9m: The findings of the Heron case 16837811".

**Description:** Nic asked for a plan that covers each finding of his labs run of a real pub presentation (Heron case 16837811, 8 pages).

#### Task 10: 9n, Facts that a person maps at a glance

Status: done. Merged to `main` in `7d544b46` (`feat/slice-5-task-9n`). Status line added on 2026-12-02 from git. The status line below it is older.

Slice 5 plan: section "Task 9n: Facts that a person maps at a glance".

**Description:** **Nic's rule stays (2026-11-29):** every fact is resolved before Confirm. A fact that a person can map at a glance is a mapping gap, not a fact to set aside.

#### Task 11: 9o, Retry a failed unit once, and show the platform error code

Status: done. Merged to `main` in `775b86e6` (`fix/slice-5-unit-retry`). Status line added on 2026-12-02 from git. The status line below it is older.

Slice 5 plan: section "Task 9o: Retry a failed unit once, and show the platform error code".

**Description:** **Found in:** Nic's labs run of a submission on 2026-11-29. Units 1 to 4, the first batch, failed after 15.36 s, and unit 6 failed after 28 s. Units 5 and 7 to 10 then mapped. The kind was `failed`, so neither the UI nor the log gave the cause. The adapter mapped only 429 and 3040, 502 to 504 and time-outs, and the JSON Mode error to a kind.

#### Task 12: 9p, A replacement that drops a value, a value on the first line of a wrapped label, and years since on a choice question

Status: done. Branch `fix/slice-5-task-9p`, merged to `main` on 2026-11-30 (`fccbcf32`). Sub-task 3 follows Nic's decision of 2026-11-30 (see the build notes). Found in Nic's third labs run of the Heron pub presentation (case 16837811), after Task 9n, and reported by the slice 7 session at Nic's request.

Slice 5 plan: section "Task 9p: A replacement that drops a value, a value on the first line of a wrapped label, and years since on a choice question".

**Description:** 1. **A replacement must name a mapped fact.** The model marked the client address "replaced" ("the client address and the premises address are the same"), but no fact of the run gave the premises address to a question, so the risk address stayed empty. The check (`check-mapping.ts`, case "replaced") only tests that the replacing fact is later in the list. New rule: a "replaced" disposition is valid only when the replacing fact has a mapped disposition, or is itself replaced by a fact that has one (follow the chain; a loop or a chain that ends in no mapped fact is invalid). Otherwise ...

#### Task 13: 9q, Values that fit no option, a second fact with the same answer, and a copy of the review

Status: done. The review fixes are merged to `main` in `da6bbfdc` (`fix/slice-5-task-9q-review`). Status line added on 2026-12-02 from git. The status line below it is older.

Slice 5 plan: section "Task 9q: Values that fit no option, a second fact with the same answer, and a copy of the review".

**Description:** 1. **A mapped value that fits no option.** Today only the platform check finds it, and the decision shows "Invalid" with no help (Signs and Property in the Open got plain numbers against "£2,500"-style options; E3 run 12 had the same slip on `MP_PROPERTYTYPE`). Code does this before the check:
   - **Money format.** When the destination is a choice question whose option labels are money amounts (a currency sign and a number, thousands separators allowed), and the mapped value is a plain number or a money amount, code picks the option whose amount is equal. The conversion names the format ...

#### Task 14: 9r, "Of which" across two facts, years at a previous address, the risk type, and a sum insured with a gate

Status: done. The review fixes are merged to `main` in `2353fec3` (`fix/slice-5-task-9r-review`). Status line added on 2026-12-02 from git. The status line below it is older.

Slice 5 plan: section "Task 9r: "Of which" across two facts, years at a previous address, the risk type, and a sum insured with a gate".

**Description:** 1. **"Of which" across two facts (code proof).** The submission gives "Unspecified Contents, Sum insured (£) 27,132" and, on the next line, "Of which electronic equipment (£) 2,000". The model gave two facts, so rule 21 (one fact) did not apply, and 2313TradeContM got 27132 (the case has 25132). Code proves a subtraction across two facts when all hold: fact B's quote (its first piece) starts with "of which" (case ignored, after white space); fact B's quote is on the line after fact A's last quote line, or on the same line after it, with no other fact's quote between them; both values are ...

#### Task 15: 9s, Show the answer that puts a required question in play

Status: done. Merged to `main` as `4b5b6b7` on 2026-11-30. Review fixes merged to `main` on 2026-11-30 (branch `fix/slice-5-task-9s-review`, `d045b880`). Planned 2026-11-30. Nic asked for it ("if this is caused by that answer we should make that link here for the user to see"). In his labs run, D4 "Employers Reference Number" (2313ERN) is Required only because 2313ERNexempt = No (mapped from "All employees … paid below PAYE threshold: No"). The decision does not say so, so the person cannot see that the ERN-exempt answer causes it.

Slice 5 plan: section "Task 9s: Show the answer that puts a required question in play".

**Description:** **Build:**
1. `in-play.ts`: for each question in play that a question trigger or a page trigger shows, record the trigger: the controlling question name(s) and the answer value(s) that made the rule true, in the order Core evaluates them (VD/IVS). A question that is always visible has no trigger. A rule that code cannot evaluate gives no reason (never a guessed reason). Only conditions that are true for the current answers count; for an OR, name the branch or branches that are true; for an AND, name every condition.
2. The decision of a Required (and Invalid) question shows one line: "Shown ...

#### Task 16: 9t, Years at a previous address from two equal years, and tick marks as a value

Status: done. The review fixes are merged to `main` in `180c886b` (`fix/slice-5-task-9t-review`). Status line added on 2026-12-02 from git. The status line below it is older.

Slice 5 plan: section "Task 9t: Years at a previous address from two equal years, and tick marks as a value".

**Description:** 1. **Years at a previous address = 0, proven by code.** Nic (2026-11-30): when the business was established in the same year as it was established at this address, it has never traded at another address, so years at a previous address is 0. Code proves it; the model does not infer it (the Task 9r review removed the model rule). For a choice or number question that `isPreviousAddressQuestion` names (years at a previous address, premises, location), code gives 0 (or the option "0") as a worked-out value that the person accepts, like "years since", only when two facts give a four-digit year ...

#### Task 17: 9v, Code proves the column of a tick box

Status: done. Branch `fix/slice-5-task-9t-review`, merged to `main` on 2026-11-30 (`180c886b`). No prompt changed, so the E3 hash stays `ce41760e…749e`. Planned 2026-11-30. Nic's decision of 2026-11-30 on review point R3 of Task 9t ("Code proves the column"). Today a mapped value of a tick-box fact goes to the body when the model read the column header, such as Yes for "CCTV [x] [ ]" under a header "Yes No". Code does not check that reading.

Slice 5 plan: section "Task 9v: Code proves the column of a tick box".

**Description:** 1. **When the proof applies.** A mapped disposition of a fact whose quote pieces hold a tick box of the transcript (`[x]` or `[ ]`), when the fact value is not itself in a quote piece as a whole token, and the fact value is not tick marks only (Task 9t).
2. **The proof.** Code finds the fact's quote in the submission at one place only, and reads the line that holds its boxes. Exactly one box of the quote span is marked. Code goes up from that line, at most a fixed number of lines with text, to the nearest line with no box that holds at least two option words (Yes, No, Y, N, N/A, in any ...

#### Task 18: 9u, Scheme conventions

Status: done. Merged to `main` in `53af5b90` (`feat/slice-5-conventions`). Status line added on 2026-12-02 from git. The status line below it is older.

Slice 5 plan: section "Task 9u: Scheme conventions".

**Description:** **What a convention is.** A row of scheme configuration: a question name, a value, a condition, and a basis. It holds no case or client data. Example: `2313AgeBuildDB`, `Post 1850`, condition `no-answer`, basis "Heron pattern: Post 1850 on 2 of 2 pub cases with no year built".

#### Task 19: 9w, A blocked "of which" whole becomes a decision with the remainder to accept

Status: done. Branch `fix/slice-5-task-9w`, merged to `main` on 2026-11-30 (`f49bf024`). Planned 2026-11-30. Nic agreed ("yes build it"). In Nic's labs run, the contents fact "Unspecified Contents … Sum insured (£) 27,132" showed under "Facts with an issue" with "The value is not an amount of the fact. Code cannot prove it as an amount less its "of which" part." The row named neither the question (2313TradeContM), nor the model's value, nor the part, and its only action, "Mark as not needed", would drop the contents value with no decision (the question is not required). The proof was refused only because the next text line is the page footer, which holds numbers (Task 9r review R2).

Slice 5 plan: section "Task 9w: A blocked "of which" whole becomes a decision with the remainder to accept".

**Description:** **Build:**
1. When a number answer of a fact is blocked by `sub-limit-value` (the Task 9r backstop or the whole-equals-A case), the review does not show the fact as a fact with an issue. It gives a decision on the question of the whole: the question name and text, the whole amount from the submission, the model's value, and the reason.
2. When the fact right after the whole is an "of which" part with one amount in the same currency (or a bare amount), and the part is smaller than the whole, the decision preselects whole − part as a value worked out by code, not accepted, with the note ...

#### Task 20: 9x, A value on the first line of a wrapped label, the worked-out number in its box, and neutral convention texts

Status: done. Branch `fix/slice-5-task-9x`, merged to `main` on 2026-11-30 (`ccfa4fda`). Planned 2026-11-30. Nic: build it; hold all merges until he says.

Slice 5 plan: section "Task 9x: A value on the first line of a wrapped label, the worked-out number in its box, and neutral convention texts".

**Description:** 1. **Quote fold for a value on line 1 of a wrapped label.** In Nic's labs run the model dropped 12 facts. Each is a label that wraps to a second line, with its value on the first line: the transcript has "Year business established   2023" then "(yyyy):"; the model quoted "Year business established (yyyy): 2023" (the whole label, then the value). The quote check refuses it, because the text is not in that order. Code accepts this one reorder as a fold that it proves: the quote (or one quote piece) equals, after the existing white-space and colon folds, "<A> <B> <V>" where the submission has a ...

#### Task 21: 9y, A gate answer on a lookup question

Status: done. Branch `fix/slice-5-gate-lookup-answer`, merged to `main` on 2026-11-30 (`c2028178`).

Slice 5 plan: section "Task 9y: A gate answer on a lookup question".

**Description:** **Bug fix.** In Nic's labs run on scheme 7452, D1 was a gate on `PITrade`, a FileLookup question. About 25 facts waited for it. Nic answered "Architects". D1 then showed "Answered by you", but it still listed the facts as waiting. A new decision, "Invalid: PITrade", showed "This question is required for PITrade", and the mapped count went only from 2 to 3.

#### Task 22: 9z, Done decisions in their own group, and no repeated fact rows

Status: done. Branch `feat/slice-5-done-group`, merged to `main` on 2026-11-30 (`e6c52903`). Planned 2026-11-30. Nic: "cleaner layout is probably the answer". When the person answers or accepts a decision, the decision stays in the list (so that the numbers D1, D2 ... do not change), and the fact that it settled also shows under its question in "Mapped facts", so the same fact shows twice and the list looks duplicated.

Slice 5 plan: section "Task 9z: Done decisions in their own group, and no repeated fact rows".

**Description:** **Build:**
1. The decisions list shows open decisions first. Decisions that are closed (answered by the person, accepted from Clef, a convention, or a worked-out value) move to a group "Done" at the end of the decisions, collapsed by default, one line each: the number, the question text and name, the value, and who gave it ("you", "Clef", "convention", "worked out by code"). Expanding a line shows the full decision row, so the person can change it; a changed decision that becomes open again moves back to the open list. The numbers never change.
2. "Mapped facts": a fact whose value came from ...

#### Task 23: 9ab, Accepted values put questions out of play

Status: done. Branch `fix/slice-5-accepted-in-play`, merged to `main` on 2026-11-30 (`6545970c`). Found in Nic's labs run on scheme 2313.

Slice 5 plan: section "Task 9ab: Accepted values put questions out of play".

**Description:** **Symptoms.**
1. Nic accepted the worked-out value 3 on `2313yearstradingatthisaddress`. D17 "Invalid: PrevExperience" with Core's message "This question is required for PrevExperience" stayed. The trigger shows `PrevExperience` when the answer EQUALs 0, with the data type Decimal. An empty answer reads as 0.
2. Nic accepted the convention "Not yet assessed" on `2313SontheDDB`. The decision for `SOTDDetails` stayed.

#### Task 24: 18f, A bundle drop (several files and the broker's email)

Status: done. Branch `feat/slice-5-bundle-drop`, merged to `main` on 2026-11-30 (`e2a9a757`). Planned 2026-11-30. Nic: "let's get a bundle drop going". With the architects' form (Heron case 16846058) all form pages now read, but the inception date, the limit of indemnity, the largest contract and the claims details are in the other documents of the submission (the broker's email and a signed claims statement), which Assist does not read. A Heron case arrives as a bundle: the converted email (.msg), the proposal or market presentation, and other attachments.

Slice 5 plan: section "Task 18f: A bundle drop (several files and the broker's email)".

**Description:** **Build:**
1. **Drop several files at once.** The drop accepts several files in one action (file picker with `multiple`, and a drop of several files), up to a total size limit. Accepted kinds: .txt, .md, .pdf, .docx (as today), plus .eml and .msg. An unknown kind is listed as "not read" with its name, and the others still read.
2. **Email.** A .eml is parsed in the browser (MIME: headers From, To, Cc, Date, Subject; the text/plain body, or the text/html body as text; attachments). A .msg (Outlook, CFB/OLE) is parsed in the browser with a tolerant reader: a stream that cannot be read is ...

#### Task 25: 18g, vision for the unread pages of a PDF in a bundle

Status: done. Branch `feat/slice-5-bundle-vision`, merged to `main` on 2026-11-30 (`3f583ddc`). Nic decided on 2026-11-30: a PDF in a bundle must get the same vision read of its pages not read as a PDF dropped alone. No page may be skipped silently. This closes the first open point of Task 18f.

Slice 5 plan: section "Task 18g: vision for the unread pages of a PDF in a bundle".

**Description:** **Build:**
1. **Same job for each PDF.** Each PDF of a bundle, dropped or attached to an email, gets the detection of Task 18b and the vision job of Task 18c: the same limits, the same call time limit, the same reply check, and the same failure reasons.
2. **Text in its file section.** The text of each page read goes into the section of its file, at the place of the page, under the vision page header. A quote stays inside its file section, and the quote check refuses a match that crosses a file header, as in Task 18f.
3. **File and page.** The note of the pages not read names the file and the ...

#### Task 26: 9aa, Accept each answer of a fact with several answers

Status: done. Branch `feat/slice-5-answer-picks`, merged to `main` on 2026-11-30 (`5c64c35f`). Planned 2026-11-30, from Nic's need of 2026-11-30. A fact with more than one disposition that code cannot prove shows under "Facts with an issue" with the `many-dispositions` message, and blocks Confirm. Example: "Number of bedrooms let 0" maps to "Are there any guestrooms available to let?" = No and to a number of rooms = 0. Decision C of Task 9n refuses it, because one answer goes to a number question. The person can only mark the fact as not needed, which drops both answers, or comment.

Slice 5 plan: section "Task 9aa: Accept each answer of a fact with several answers".

**Description:** **Build:**
1. When every disposition of such a fact is mapped, the fact becomes a decision of the new kind "Answers" (`answers`). The decision lists each proposed answer as its own row: the question text and name, the model's value, and the conversion.
2. No answer of the fact goes to the body until the person accepts it. An accepted answer goes to the draft with the source "person".
3. Each row has "Accept" and "Not this". The decision has "Accept all" for the rows that the person can accept.
4. A row whose question is not in play shows "Not in play" and has no Accept. It does not keep the ...

#### Task 27: 9ac, Collapse the review when it is done, and tick marks as the value of a wrapped label

Status: done. Branch `feat/slice-5-review-collapse`, merged to `main` on 2026-11-30 (`11a69d62`). Planned 2026-11-30. Nic: "Can we get more collapse in these sections please it's annoying to navigate when you're done getting it valid".

Slice 5 plan: section "Task 9ac: Collapse the review when it is done, and tick marks as the value of a wrapped label".

**Description:** **Build:**
1. **Groups that fold.** Each group below the decisions has a native `<details>` with a `<summary>` header: "Facts with an issue", "No question in this scheme takes these facts", "Facts that a failed unit may take", "Mapped facts" (its pages stay nested), and "Not relevant and replaced". The summary gives the group name and the counts, for example "No question in this scheme takes these facts (27, 27 marked)". A group starts open when a fact in it needs the person (an open fact). Else it starts collapsed. The counts update live. When the person resolves the last open fact of a ...

#### Task 28: 9ad, review duplicates, cover field labels, in-play rows

Status: done. Branch `feat/slice-5-review-duplicates`, merged to `main` on 2026-11-30 (`9a097e41`). Nic's pub run (scheme 2313) and a bundle run showed five defects in the review and its copy as text.

Slice 5 plan: section "Task 9ad: review duplicates, cover field labels, in-play rows".

**Description:** **What and why:**
1. **Duplicate facts.** The one extract-facts call gave some facts twice: the same quote at the same line, with the same value. `readExtract` kept both, so each copy was mapped and shown, and each mapped copy said "Same answer from: <its own label>". `mergeSameFacts` (`facts.ts`) now keeps the first fact of each set of copies, before the units map the facts. So no disposition names a removed id. A copy has the same value, with white space folded, and the same span of each quote piece (`submissionLocator`). A quote that fits at more than one place stays, because code cannot ...

#### Task 29: 9ae, collapsed model calls and grouped context sources

Status: done. Branch `feat/slice-5-collapse-calls-and-sources`, merged to `main` on 2026-11-30 (`16daf771`). Nic: the model calls take a lot of space with 10 or more units, and "our context panel isn't matching designs with allowing the info there to be seen if needed (i.e. behind a collapsed view)".

Slice 5 plan: section "Task 9ae: collapsed model calls and grouped context sources".

**Description:** **Build:**
1. **Model calls fold.** The "Model calls" part of "How the model mapped the submission" is a native `<details>` with the Task 9ac classes. The summary is one line, for example "Model calls: 12 calls, 4 retried, 0 failed, 4 min 12 s of model time in all". The calls are the rows of the list. "Retried" counts the units with a second call. "Failed" counts the units whose last call failed. The time is the sum of the durations of all calls, with the first call of each retried unit. Units run in parallel, so the sum is more than the wall time. The section starts open only when a unit ...

#### Task 30: 9af, Sources open to their content, read on demand

Status: done. Branch `feat/slice-5-source-viewers`, merged to `main` on 2026-12-01 (`1f0a159a`). Nic still checks it in the UI. Nic on Task 9ae: "If we display something in there then the data context it refers to needs to be easily searchable and viewable for it to be useful context!" The design brief says each source "opens in place, so the person can check it" (`design/PROMPT-loop-workspace.md:37-41`). Today a `Source` holds a summary only (`src/domain/proposal.ts:8`), so a card of the generic `SourceRow` cannot show what was read. Nic, 2026-12-01: some lookups are huge, so Assist must not hold the content in memory. It reads data only when the person needs it.

Slice 5 plan: section "Task 9af: Sources open to their content, read on demand".

**Description:** **Facts from Core** (`../SchemeServe.Core/SchemeServe.DataLookupsApi`):
- `GET /datalookups/{id}?Size=&Skip=` gives one page of rows (`Controllers/DataLookupsController.cs:105-128`). With no query string, Core sends up to 100,000 rows (`Models/DataLookupPageOptions.cs:9-10`), so Assist always sends `Size` and `Skip`.
- `GET /datalookups/{id}/column/{column}/contains/{value}` searches one column on the server (`DataLookupsController.cs:203-240`), with `AllowPartialMatch` and `IgnoreCase` (`Models/DataLookupOptions.cs:7-10`). Assist does not use it (Nic, 2026-12-01, option A):
  - It matches ...

#### Task 31: 18c, Vision model for PDF pages that are not read

Status: done. Branch `feat/slice-5-vision-pages`, merged to `main` on 2026-11-28. Nic still checks the note texts and the marks in the UI with a real PDF.

Slice 5 plan: section "Task 18c: Vision model for PDF pages that are not read".

**Description:** Nic asked for this task on 2026-11-27, after a labs test of a real broker presentation. Send each PDF page that the transcript marks "not read" to a Workers AI vision model, through the one model adapter. The browser renders the page to an image. The model gives the text of the page, with a state for each tick box.

#### Task 32: 18d, PDF form fields

Status: done. The review fixes are merged to `main` in `f0afbc51` (`fix/slice-5-task-18d-review`). Status line added on 2026-12-02 from git. The status line below it is older.

Slice 5 plan: section "Task 18d: PDF form fields".

**Description:** **Build:**
1. **Read the fields.** `pdf-text.ts` reads `page.getAnnotations()` for each page that has widgets (pdf.js; cite the pdf.js API used). For each Widget with a value: a text field (`Tx`, also a choice field `Ch`) gives a text item with the value at the widget's rectangle (x from the left edge, y from the baseline of the rectangle, the height of the rectangle as the text height, a font name that marks it as a form value). A check box (`Btn`, checkBox) gives a ticked or empty box item at its rectangle: ticked when the value is the export value (not "Off"). A radio group gives a box ...

#### Task 33: 18e, Page 1 of the architects form

Status: done. The vision pairing is merged to `main` in `65e5285d` (`fix/slice-5-vision-pairing`). Status line added on 2026-12-02 from git. The status line below it is older.

Slice 5 plan: section "Task 18e: Page 1 of the architects form".

**Description:** **Cause of page 1.** Page 1 was not read with `column-shift`. The cause is not a field value or a box. The page has 16 items of invisible text (render mode 3) in 2 fonts that the page draws only in that mode. 12 of them lie on visible headings and body text: on the same line, with nearly the same x range. `getTextContent` of pdf.js gives invisible text like visible text, so each line held two copies. On the grid of the page (character width 3.66 pt), the second copy starts in the column of the first. It is pushed past the end of the first copy, and the items after it are pushed too. 4 lines ...

#### Task 34: 9g, The part marker of a split breaks the JSON reply

Status: done. Branch `fix/slice-5-part-marker`, merged to `main` on 2026-11-27. E3 run 5 confirmed it.

Slice 5 plan: section "Task 9g: The part marker of a split breaks the JSON reply".

**Description:** Found on 2026-11-27 in E3 run 4 (`inputs/eval-runs/2026-11-27-e3-dev-high-v4`). Rule 17 of the map-submission prompt (`src/worker/prompts/map-submission.ts:54`) asks for each conversion to start with `Part "<the part>" of the fact`. In a strict JSON reply, a raw `"` ends the string. Two unit replies (s1 and s3, Page6) stopped at a conversion that read only `Part `. Each later fact of the unit then got a silent "not mapped": 12 facts in s1 and 21 in s3. In s2 and s4, 15 conversions lost the named part, so their split check could not pass.

#### Task 35: 9ag, Repair broken encoding in the model's text

Status: done. Commits `fa14ffb4` (RED), `8a58a598`, `bae4cb0f`. Review: approved after one Required round.

Slice 5 plan: section "Task 9ag: Repair broken encoding in the model's text".

**Description:** One real mapping run on 2026-12-02 gave model replies where each `£` came back as `Â£`, so the quote check dropped 21 facts. Code now repairs such text in the model's facts and unit replies only where the repair proves right, and lists each repaired fact.

#### Task 36: 9ah, A wrapped label quoted as three pieces

Status: done. Commits `fa6c009f` (plan), `26ccc1e5` (RED), `4c4af850`, `336c94fc`. Review: approved twice.

Slice 5 plan: section "Task 9ah: A wrapped label quoted as three pieces".

**Description:** The quote check dropped a turnover fact whose label wraps, with the value on the first line, when the model quoted the label start, the label end, and the value as three pieces. Code now accepts those pieces in that order when they form one place that Task 9x proves.

#### Task 37: 9ak, Ordinal dates, one date of several, and the forms of the name join

Status: done. Commits `2feba7c1` (RED), `c12635f1`, `c7b25689`. Review: approved.

Slice 5 plan: section "Task 9ak: Ordinal dates, one date of several, and the forms of the name join".

**Description:** Correct values became Conversion decisions in case 16837309: a start date of a period, and claim dates such as "23rd Sep 2024". The name join failed on "t/a". Code now proves ordinal dates and one date of several, and accepts the three join markers.

#### Task 38: 9aj, A long wrapped question with its answer on the first line

Status: done. Commits `7b5717a1` (RED), `fa084e02`, `565b0ce3`, `152ad71a`. Review: approved.

Slice 5 plan: section "Task 9aj: A long wrapped question with its answer on the first line".

**Description:** The quote check dropped declaration facts whose question wraps over four or more lines with the answer on the first line, in cases 16837420 and 16837811. The wrapped-label fold now takes a rest of up to 8 lines.

#### Task 39: 9ai, Show the value that failed a form check, and the fact behind a Required decision

Status: done. Commits `6f97b32f` (RED), `fa4a5d72`, `66228399`. Review: approved after one Required round.

Slice 5 plan: section "Task 9ai: Show the value that failed a form check, and the fact behind a Required decision".

**Description:** In case 16837420 the year built failed the number check with no sign of the model's value, and its Required decision said "No fact". The review now shows the failed value, names the fact behind a Required decision, and offers the fact value when it passes the check.

#### Task 40: 9al, Prove a value before code asks for a conversion, and offer an "of which" part to its question

Status: done. Commits `8f59fbe1` (RED), `1bbf2e88`, `163a887e`. Review 1: fixed. Re-review: fixed (R1 two-piece case, `5fcf81a6`).

Slice 5 plan: section "Task 9al: Prove a value before code asks for a conversion, and offer an "of which" part to its question".

**Description:** In a public house submission, the "of which" part "2,000" given as "2000" with no conversion text was blocked before the proof of Task 9l ran, and 9 other comma amounts too. Code now proves such a value first. When the model does not map the part to a number question, code offers the part to the one question whose text holds the words of the part.
