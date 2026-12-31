# E4 set

E4 measures the build of a question set from a written specification. Spec: `docs/specs/doing/slice-11-build-from-specification.md`, section "The model build". Plan: Tasks 18, 23, 28, and 30 in `docs/specs/doing/slice-11-build-from-specification-plan.md`.

- `specification.txt` is the specification of an invented Property Owners scheme. It gives 41 sections.
- `expected-set.json` is the expected question set for that specification, in the form of an export.
- `src/domain/build/new-scheme-set.json` is the set that the build starts from. The product uses the same file.
- `answer-key.ts` is the answer key, and `answer-key.md` is its review sheet for the expert. A test makes the sheet from the key.
- `build.ts` makes the input of each call and the report. It runs the correction of the faults with the functions of the product (`src/domain/build/spec-correct-loop.ts`).
- `score-key.ts` compares a build with the answer key. `shown.ts` tells when a question shows. `saved.ts` scores a saved run.
- `pass-marks.ts` holds the pass marks, and it judges one run against them.
- `score.ts` compares a build with the expected set.
- `score-key.test.ts` and `score.test.ts` check the scorers. `perfect-build.ts` is a right build for the first one. `run.test.ts` checks the run with the fake AI binding.

The specification and the expected set are fake. Nic approved the commit of both on 2026-12-04. They hold no client data.

## The base set

The base set is the question set that Core gives a new scheme. The source is `../SchemeServe.Core` at 8274e3ec7, `SchemeServe.QuestionSetsApi/Models/QuestionSets/QuestionSetInput.cs:27-83` and `QuestionPage.cs:46-174`. The experiment started from the same set, so the two results compare.

It has the pages Client Details, General Questions, Cover Details, Additional Notes, and Endorsements, and the risk group Main. Cover Details (`PageCalculation`) and Endorsements (`PageUnderwriting`) are Core's own pages. No built question can go on them. So the plan call sees the titles of the other three pages only, and a section call does not see the two pages. The model never sees a name from the expected set.

## The run

1. Code splits the specification into sections with `specSections`.
2. The plan call gets the section titles and the page titles of the base set, without Core's own pages (`planPageTitles`). The plan also names the sections that each section needs. Code checks the coverage of the plan and the needs.
3. Each section of a page gets one call. The call gets the names of the base set and of the sections that it needs. It also gets the title and the id of the page, and the text of the section. At most 5 calls run at the same time (`CALLS_IN_FLIGHT`). A section starts when the sections that it needs ended well.
   A section can name a section that it does not see and that it needs. Its call then runs one more time after that section, with the case id `page-<n>~section-<m>~again`. The build uses the second reply. The first reply stays when the second call fails. The report lists these sections. A second run makes a failed second call again, but not after a correction call.
4. Code gives each new page its id, and adds it one time. `spec-assemble.ts` puts the replies together in an order that comes from the plan only. So the order of the replies has no effect on the build.
5. `recordSection` gives each question its position, applies the reply to the set, and runs the checks, as in the product. A section that fails keeps the set as it was before the section.

   Beside the sections, the `build-checklist` call lists the questions in a text that code cannot read. Its case id is `list~section-<m>`. `sectionsToRead` in `src/domain/build/spec-checklist-text.ts` gives the sections, as in the product. A second run makes a failed call again, but not after a correction call. A saved run from before these calls has none, and its score stays the same.

6. Code sets the required settings, and it compares the build with the checklist of the specification (`src/domain/build/spec-checklist.ts`).
7. Each section with a fault gets one correction call, one at a time. The call has only the faults of the section, the questions that have them, and the questions that a condition can need. For a question that a model read in the text, it also has the names and texts of the questions of the set. There are at most 2 rounds. A round that corrects nothing is the last one. After 3 failed correction calls in a row the run stops, as the build of the product does. A second run continues with the next call.

8. More calls get the specification in parts, and each one gets the questions of the finished build. They suggest the questions that the rules need and that no question asks for. Code checks each suggestion as the product does (`src/domain/build/spec-suggest.ts`). See [The suggestions](#the-suggestions).

When the needs are not usable, or the plan has none, the sections run one at a time in the order of the plan. Each one then sees all the sections before it, and the first section of a new page adds the page. All runs before Task 39 are like this, and their scores stay the same.

The report gives the time that the person waits. For the sections, it is the time from the first start to the last end.

The model gets the checklist and never the answer key. The checklist comes from `specification.txt` only: from code, and from the `build-checklist` calls. The correction starts when each section has a result.

Each call uses `response_format` with `strict: true` and no token cap, as the act route does. The calls that find sections, that list questions, and that suggest questions have the effort `high` (`BUILD_READING_EFFORT` in `src/worker/routes/act.ts`). Each other call has the default effort of the model. E4 makes no second `build-page` call for a section that has a model result.

## The answer key

The answer key decides the quality of a build. [Model Quality](../../../docs/model-quality.md) gives the method. The key comes from the text of the specification only, and never from the expected set. It has one item for each of the 63 numbered requirements of sections 5.1 to 5.6.

Nic approved the whole key on 2026-12-24, and `KEY_APPROVAL` records it. Nic answered 15 of its 23 questions on 2026-12-24 and one on 2026-12-26. `RULINGS` holds the answers. P23 can always show, or it can show only when buildings cover is Yes. `OPEN_QUESTIONS` holds the 7 that nobody asked him one by one. After a change of an answer, set `KEY_APPROVAL` to null until Nic or Ben approves the key again. To write the sheet again after a change of the key, run `npx vitest run eval/e4/answer-key.test.ts -u`.

### The measures

Each measure is apart from the others. The report gives no average. Each total comes from the key, so a small build cannot get a full score. A requirement that is missing, or that the scorer cannot judge, does not pass. The report names it with "not judged" and the reason.

| Measure | Of | A requirement passes when |
|---|---|---|
| `built` | 63 | The build has a question with the text of the specification, or with a wording that the expert accepts. |
| `type` | 63 | The control type is an accepted one. For P30, it depends on the place. A yes or no question can be a list with exactly Yes and No. |
| `options` | 8 | The list has each option, and no option that the specification does not give. |
| `columns` | 8 | The policy claims table has a column for each of its 7 names. One column can hold the amount paid and the amount outstanding. The table of the property claims has a date, a type, or an amount. With a text box in each property, that one does not apply, and the total is 7. |
| `required` | 59 | The required flag has the value of the key. |
| `condition` | 13 | The question shows for the answers of the key, and in no other case. |
| `alwaysShown` | 50 | No answer hides the question, and it shows for each quote type. |
| `place` | 63 | The question is in the policy, in each property, or in a policy table that names the property, as the key says. |

The report also has these lists:

- `toCheck` holds each question that is possibly a requirement, with the expected text and the built text.
- `missingWithReason` and `missingWithoutReason` hold the requirements that the build does not have. The first list shows what the build says. The sentence is for you to read, and it excuses nothing.
- `wronglyHidden` holds each built question that does not show in a case when it must. A question for which the scorer cannot tell is also there.
- `invented` holds each question and column that no part of the specification supports. A second copy of a requirement is also there, and `copyOf` names the requirement.
- `supported` holds each question that another section of the specification supports. It is not in the 63, so it does not count as built.
- `propertyClaimsColumns` holds the columns of the table of the property claims. The specification does not name them.
- `otherLabels` holds each option whose label is not the answer.

### The pass marks

Nic approved each mark on 2026-12-24. The worst of three runs must pass each one. `pnpm eval:e4:score` prints the result of each mark.

| Fault | Permitted |
|---|---|
| Failed sections, or a run that is not complete | None |
| Missing questions with no reason | None |
| Missing questions with a wrong reason | None |
| Invented questions | None |
| Conditions that wrongly hide a question | None |
| Conditions that do not work | None of the 13 |
| Lists with wrong options | None |
| Missing columns of a claims table | None |
| Wrong required flags | None |
| Wrong answer types | At most 2 |
| Wrong places | At most 2 |
| Changed wordings with the same meaning | At most 3 |
| Time of the build | At most 15 minutes |

- A requirement that is missing with no reason, or not judged, counts as a fault of each measure that it is in.
- To ask the underwriter for clarification is a good result (Nic, 2026-12-24). So a missing question with a reason gives "TO CHECK", and it counts in no other mark. A person reads each reason. It is wrong when the specification is clear and the build could make the question.
- A changed wording is a question to check, or one with an accepted wording. The scorer cannot judge the meaning. So the mark gives "TO CHECK" until a person accepts each wording. More than 3 fail.
- The time is the time that the person waits. The calls of the build run one after the other, so their time is a sum, with each attempt. The suggestion calls run at the same time, so their time is from the first start to the last end.
- Each line has two times in milliseconds: `firstChunkMs` to the first chunk of the model, and `longestGapMs` for the longest wait after it. A failed call has them too. They are null when no such chunk came.
- When the model gives no sign, the adapter stops the call, and the runner makes it one more time. `silentTries` then has the two times of the first try. The time of both tries counts.
- When the adapter stops a call because the model repeats itself, the runner also makes it one more time. `repeatedTries` has the times of the first try. A call has one second try in total.
- `noAnswerTries` is for another cause: the eval Worker gave no byte for 60 s, not even its working line. It has the time of each such try. A call has one second try in total.
- The runner reads the usage of a call only to the line with the result. The connection can stay open after that line, and the runner does not wait for its end.
- When a suggestion part has no reply, the time gives "TO CHECK" at best, because a full run can need more time.
- The labels of the options (`otherLabels`) have no mark of their own.

### The rules of the key scorer

1. **Wording.** The text must be that of the specification. Case and punctuation have no effect. The note of the same row can follow in brackets. A question that has only the main words of a requirement gets the state "to check". The main words do not show an opposite: "Has cover been declined?" and "Has cover not been declined?" have the same ones. Other text in brackets also gives "to check".
2. **Accept a wording.** The expert reads `toCheck`. To accept a wording, add it to the list `accepted` of the requirement in `answer-key.ts`, and write the sheet again. The wording then counts as built in each run.
3. **To check, in the other measures.** The scorer also judges the other measures of a question to check. The question can control a condition too. So one unclear wording lowers `built` only. Read these results as those of the question that the scorer found.
4. **One to one.** Each question matches at most one requirement. The scorer takes the best total for the whole set (`assignment.ts`). The order of the questions, the page titles, and the form names have no effect.
5. **Claims.** Two pairs of requirements have almost the same words: P29 with CL1, and P30 with CL2. The place separates them. A column of the property table never matches the policy claims table (CL2). A policy table with no property column never matches the claims of a property (P30).
   - The column of a claims table that names the property never matches the address or the postcode of the property.
   - P30 can be a table of the policy with a column that names the property, or a text area in each property.
   - One table of the policy can serve P30 and CL2. It must have each column of CL2 and a column that names the property.
   - The shared table must show when CL1 is Yes and when P29 is Yes, or it must always show. A trigger outside the MultiPage can test P29, and it matches when one property matches (`SchemeServe.QuoteApi/BLL/RuleEvaluationService.cs:47-67` at 8274e3ec7). So with a condition on CL1 only, P30 fails.
6. **Condition.** `shown.ts` tries the answers of each question that a trigger tests, for each quote type. `questionsInPlay`, the port of Core in the app, tells what shows. It tries each question with no answer, and it tries two properties. A question that shows before its control has an answer fails. When the controlling question is missing, the scorer does not judge the condition.
7. **Hidden pages.** A question on a hidden page counts as hidden, because the person cannot see it. This is different from Core. In Core, a question whose own trigger is true stays in play on a hidden page.
8. **Options.** SchemeServe gets `value` as the answer, and it checks that one (`SchemeServe.QuoteApi/DAL/ValidationData.cs:366` at 8274e3ec7). `key` is the label (`SchemeServe.QuestionSetsApi/BLL/QuestionSetSerializerService.cs:687`). The scorer checks `value`. A label fails only when it is another option of the list.
9. **Required, for a conditional question.** The flag must be true, because the specification requires the answer when the question applies. The scorer judges it only when the condition is right.
10. **Required, for other questions.** The specification does not decide the flag of the two claims tables, CL3, and CL4. So this measure leaves them out.
11. **Reason.** A section that is not used, not built, or failed gives its reason for each of its requirements. For a built section, one sentence of `notBuilt` must have the ref or the whole text of the requirement. A sentence about a referral, a limit, or another rule does not count.
    - For a failed section, the view names each question that Assist read in its text (`asked`). Such a question counts as missing with a reason.
    - The view gives a line for each condition that the build does not have (`leftOut`). This line is a reason for the missing condition.

The scorer does not check the points in the last part of `answer-key.md`, "What the scorer does not check".

### Score a saved run

This makes no model call and writes no file:

```bash
pnpm eval:e4:score ../inputs/eval-runs/<folder>
```

Add `--json` for the whole score. The command applies the saved replies again with the code of today. When the prompts or the inputs changed after the run, the output says so.

Each measure shows the final score, and the score of the first replies in brackets. A run from before the correction has no correction call. Its final score has the changes of code only, and the output says so. When the code changed after a run, a section can have a new fault with no saved reply. The replay then stops, and the output gives the number of replies that apply. A second run makes only the new call, and it uses the saved replies again.

## The suggestions

`SUPPORTED_QUESTIONS` in `answer-key.ts` has seven cases. In each one, a rule of the specification needs an answer that section 5 does not ask for. For one of them, the country of the property, the postcode gives the answer (Nic, 2026-12-24). The report counts how many of the other six the suggestions find. It has no pass mark.

- `suggest.ts` makes the calls and the score. `suggested-reply.ts` is a made-up reply for the tests.
- There is one call for each part of the specification. A part has whole sections, in order, up to about 6,000 characters. The parts run at the same time, so the person waits less, and a failed call loses only its own part.
- The parts and the count of calls in flight are the code of the product (`src/domain/build/spec-suggest-parts.ts`). There is no automatic new try, as for the other calls of the build. After 3 failed calls in a row, no other call starts. With 5 calls at one time, that can be after the start of all the parts.
- The calls start only when the build is complete. Each call has one line in `e4-suggest.jsonl`, apart from `e4.jsonl`. `runAt`, `startMs`, and `endMs` in the line give the time that the person waits.
- Each line has a hash of its own: the prompt of these calls, the specification, and the questions of the finished build. `e4PromptHash` does not change. So a run from before this call has the same score as before.
- A suggestion is not in the build. So it changes no measure of the answer key, and it is never an invented question.
- A call that fails does not change the report of the build, and `complete` stays true. The report then says "incomplete" or "failed", and the six cases count only what arrived. A second run with the same folder makes only the calls of the parts with no good reply.
- To add the suggestions to an old run, start `pnpm eval:e4 --out <folder>` with the folder of that run. This works while the prompts and the inputs of the build are the same. When the hash of `e4-suggest.jsonl` is for another build, the report says so. Then remove that file, and start the run again.

The report gives these lists:

- The found cases. A match needs only the main words of the case in the question or in the text of its table. So read each found question too.
- The missed cases, and the cases that the build asks already. The line of the found cases also gives the number of the second ones.
- The text of the specification for each found case and for each other suggestion. It has the whole paragraph, the row with its header, or the item with its parents. It has all of a short section, or the title of a long one, its first paragraph, and the paragraph before the quote. Above it are the titles of the sections that it is in, with their text. The sign […] shows each place where the report leaves out text. Code does not judge if another line changes the rule, so read the section too.
- Each rule that needs a suggestion. One suggestion can have the words of many rules. "Not used" gives the words of the model that name no rule. A saved run from before 2026-12-31 has one rule for each suggestion.
- The other suggestions, for a person to judge. Code cannot say if one is useful.
- The suggestions that code dropped, each with its reason. The list also gives the words of the model that are not in the specification. For a repeat, it gives the question of the build that has the same words.
- The notes about questions of the build.

The report gives the time of each call, their sum, and the time that the person waits. The saved score adds the time that the person waits to the time of the build for the 15-minute mark. The person can use the build before these calls end.

## The ratings

The ratings run reads the rate tables of the specification with the questions of a finished build (slice 12 Part B Task 19). It makes the calls of the product (`src/jobs/build/rating-run.ts`) and saves each reply. It is not a score, because nobody approved the answer key of the ratings.

1. Start the eval Worker from the folder of this code: `pnpm eval:worker`.
2. Stop each other test run. The runner has the guard of E4.
3. Start the run in a second terminal: `pnpm eval:e4:ratings --build e4-2026-12-26-tablesN1 --effort high`.
4. Start it again with `--effort max` after the first run ends.

- `--build` takes the folder of a complete run of E4 with the `tables` specification. Code makes the question set again from the saved calls and keeps it in the folder of the ratings run.
- `--effort` takes `max` or `high`. The product sends no effort for this call, and the default of the model is then `max`.
- `--out` takes the output folder. The default is `e4-<YYYY-MM-DD>-ratings-<effort>`. For a second run on the same day, give another name. The same name goes on with a run that stopped, and calls only the groups that are not complete.
- A folder with no "/" is in `inputs/eval-runs/` of the primary checkout, also when the runner starts in a worktree.

Code sends 129 of the 379 units, in 4 groups. A run makes 4 calls, and at most one more for each group with a fault. A call with no sign gets one more try.

The output folder gets three files:

- `e4-ratings.jsonl` holds one line for each call, with the reply, the time, the tokens, the effort, and the hash of the prompt.
- `e4-ratings-set.json` holds the question set.
- `e4-ratings-summary.json` holds the report. It has the state of each unit of section 6, and the items with their cells and faults. It has the amounts that no item uses, and the open decisions. It also says if a rating builds from the items, and what is not in the rating. It gives the prices of the draft key (T1, T2, T4, and T8) for the items.

After a change of the code, read the saved replies again with `pnpm eval:e4:ratings --replay <folder>`. It makes no call and writes no file. `--json` gives the whole report.

## A specification with no heading

When code finds no heading in the specification, the run first makes the call with the case id `sections` (slice 11 Task 35). The product has the same calls and the same code (`src/domain/build/spec-divide.ts`).

- A text of more than about 10,000 characters goes in parts with a small overlap. The calls run at the same time, with the case ids `sections~1`, `sections~2`, and so on. Code joins the replies.
- When a call fails, code cuts its part of the text at paragraphs, and the run goes on. The report has `division`, with who made the sections and the count of the failed parts.
- The call also gives the sentences that say how to ask the questions of more than one subject. The calls that plan, list, build, and correct get them with the key `general`. The suggestion calls do not get them. The report lists them in `general`.
- The list calls run before the plan call, for each section that asks something. At most 5 run at the same time. The plan call gets the text of each question that they found.
- When a list call fails, the run stops before the plan, so that a resume can make the call again. The product goes on without that list.
- When the plan leaves out a section with questions, code puts it on the page of the nearest section before it. The report names it in `placed`.
- When the plan leaves out a section with a list that code cannot use, the report names it in `leftOutAsks`.
- The calls that build and correct a section get `divided: true`. The prompt then asks for each value that the specification permits to calculate or to enter, because Assist cannot build a calculation.
- A second run with the same folder keeps the sections when the file has a line of the plan or of a list.
- The specification of today has headings. So it makes no such call, and its hashes do not change.

## The specification in plain language

Task 35 needs a specification with no tables and no headings. This form has the same 63 requirements, so the same answer key scores it.

- `specification-plain.txt` is the text, as an underwriter writes it. It has no table, no heading, no list, and no reference code. All of it is invented. It has the rules, the rating, the endorsements, the documents, and the bordereau of `specification.txt` too. It leaves out section 15 of that file, which is about the numbers of its sections.
- `specification-plain.pdf` is the same text as a PDF. Use it for a test in the UI.
- `specification-plain-pdf.txt` is what the PDF reader of the product gives for the PDF.
- `plain-trace.ts` has the exact words of the text for each requirement. It also has the extra words that find a question, and the wordings that the expert accepts.
- `plain-form.ts` tells the key scorer how to read a build of this text.
- `plain-marks.ts` holds the five pass marks and the judge.
- `basic.ts` says which questions are basic, and why. `basic-questions.md` is its sheet for Nic and Ben. To write the sheet again, run `npx vitest run eval/e4/basic.test.ts -u`.

After a change of the text, write the PDF and its transcript again: `node eval/e4/make-plain-pdf.mjs`. `plain-spec.test.ts` fails when a file is old, or when a quote is not in the text.

### Run and score the plain form

```bash
pnpm eval:e4 --spec plain-pdf
pnpm eval:e4:score ../inputs/eval-runs/<YYYY-MM-DD>-e4-plain-pdf
```

- `--spec` takes `tables` (the default), `plain`, `plain-pdf`, or `motor-trade-pdf`. Use `plain-pdf` for the three builds that decide the pass marks.
- A plain run has its own default folder and its own files, such as `e4-plain-pdf.jsonl`. Its hash is also different.
- `--sections-effort`, `--list-effort`, `--suggest-effort`, `--plan-effort`, `--page-effort`, and `--correct-effort` take `max`, `high`, or `low`. Each one sets the reasoning effort of its kind of call only. With none, the run has the efforts of the product. The effort is in the hash of the run and in each line of these calls.
- `--page-effort` is for the calls that build one section. `--sections-effort` is for the calls that find the sections, and it needs a plain specification.
- `--suggest-effort` changes only the hash of the suggestions. So copy the folder of a complete run without its file of suggestions, and run again to measure only them.
- The scorer reads the specification from the name of the file. When a folder has two runs, give `--spec` to the scorer.

### How the scorer matches a question

1. A question counts as built only when its wording is that of the key, or a wording in `PLAIN_ACCEPTED`.
2. Each other match uses the main words of the key or of `PLAIN_WORDS`. It is always "to check", because the words do not show the meaning.
3. When a question is right in other words, the expert adds its exact wording to `PLAIN_ACCEPTED`. It then counts in each run. This list has no effect on the first specification.
4. For a missing question, the scorer reads the reason of the section that holds the quote. It gives the sentence with the main words of the question. If there is none, it gives the whole reason, and says that the reason does not name the question. When the plan left out the section, it says so. It uses the reason of another section only when no section holds the quote.

### The five pass marks

Nic agreed to these marks on 2026-12-26, for each of three real builds. On the same day he changed mark 1. The number built is "essentially irrelevant as long as nothing basic is missed". This applies "as long as the misses on a build are explained well".

| Mark | Pass | To check | Fail |
|---|---|---|---|
| 1. Nothing basic is missing | Each basic question is built. | A basic question has other words, or a question with no match can be the missing one. | A basic question is missing, also with a reason. |
| 2. Each question that is not built is named | No question is missing. | Each missing question has a reason or a question. A section failed. | A question is missing with no message, or the run is not complete. |
| 3. Nothing is invented | Each question and each condition is in the text. | A question can be a missing one in other words, or only a rule needs it. | An invented question, a second copy, or a condition on a question that always applies. |
| 4. Each condition is correct | Each condition works. | The wording of the question or of its control is not certain. | A condition is wrong or absent, also when the build asks about it. |
| 5. At most 15 minutes | The time is in the limit. | The run or its suggestions are not complete. | The time is more, or it is not known. |

**Basic** means that a case can be set up, priced, or accepted wrongly without the question. That is who, what, and when, and each question that a rate, a referral, or a decline uses. The list has 51 of the 63 questions. **The approval is provisional.** Nic agreed to the list and to the rules below on 2026-12-26. Ask him again, with detail, at the first scored results. The report says so until `BASIC_APPROVAL` is not provisional.

A basic question that cannot do its job counts as missing. It applies in these cases:

- The list has no options, or none of the answers of the specification.
- The list does not have each answer that a rule or a rate names, such as HMO. `NEEDED_ANSWERS` in `basic.ts` has these answers.
- The build asks it one time for the policy, and the key puts it on each property.
- The person cannot give each of the answers Yes and No. A tick box is an example.
- The price or a rule needs a number, and the type is text or a list.
- The answer needs a choice, and the type has none. Or the answer is words, and the type is a list.
- The start date does not have the type Inception Date.
- The question never shows, or it shows only after the quote.

For each basic question that is missing or cannot do its job, the report has a row. The row gives the question, the words of the specification, what the build has or says, and the effect on a case.

The report also has these parts. No mark uses the first two:

- The count of the built questions, and how many have no fault.
- The faults of the built questions: type, place, options, columns, required flag, wording, and label. The basic questions come first.
- A table of the other missing questions. It has the words of the specification beside the words of the build. A person uses it, with the rows of the basic questions, for mark 2: does the reason help the underwriter?

### Choices for Nic

The pass marks do not decide these points. The judge uses the stricter reading, but not in choice 1.

1. A basic question with a fault that still permits the answer fails no mark. An example is a missing option that no rule and no rate names, such as "Not listed" or "Owner occupied".
2. A question that only a rule needs, such as demolition, is "to check" in mark 3. In the first specification, such a question is not a fault.
3. A condition that is absent fails mark 4, also when the build says that it left out the condition. The report gives the words of the build.
4. A failed call is not a reason. Its questions are lost with no message.

These points are not clear in the first specification, and the plain text keeps them open. The key has an answer for each one.

- The text does not say when the type of alarm applies (P25). The key shows it only when there is an alarm.
- The text says that cover is for each property, with some optional covers for the policy where it says so. It never says so for a cover. The key puts C3, C4, C6, and C7 on the policy, and C1, C2, C5, and C8 in each property.
- The text does not say when the contract value of the works applies (P15). It says only that a yes brings more questions.
- Occupancy (P4) and the question about an unoccupied property (P16) can both say that a property is unoccupied.
- The text gives no columns for the claims at a property (P30).
- The year built is for an age referral, but no rule gives the age. The referrals for storeys, inspections, and services have no authority level.

## The second specification

`second/` holds a specification of another made-up scheme, with an answer key and a scorer of its own. It shows if Assist works on a text that nobody tuned it for. So do not use the text, the key, or a result of it to correct a prompt.

**The key is a draft.** Ben, James, or Nic must approve it. Until then, a score is not proof of quality.

- `specification.txt` is the text. `specification.pdf` and `specification-pdf.txt` are its PDF and the transcript.
- `answer-key.ts` is the key, and `answer-key.md` is its sheet for the expert.
- `words.ts` has the words that find a question. It also has the numbers that a question must have, and the wordings that an expert accepts.
- `score.ts` is the scorer. `subject.ts` connects the key to the judge of the five marks. `perfect-build.ts` is a right build for the tests.

After a change of the text, write the PDF and its transcript again: `node eval/e4/make-plain-pdf.mjs eval/e4/second/specification.txt`.

```bash
pnpm eval:e4 --spec motor-trade-pdf
pnpm eval:e4:score ../inputs/eval-runs/<YYYY-MM-DD>-e4-motor-trade-pdf
```

The five pass marks are those of the plain form, with no change. The lead set them on 2026-12-26, before the first run. Do not lower them after a run.

### The rules of its scorer

1. A question counts as built only when its wording is that of the key, or a wording in `ACCEPTED`. Each other match is "to check". The letter gives no wordings, so a real build has many of them.
2. A certain fault of a basic question fails mark 1. These are the faults of [the five pass marks](#the-five-pass-marks) and these ones:
   - The build asks a question of the policy for each driver or vehicle.
   - A necessary question has no required flag.
   - The losses table has no column for a fact that the text names.
   - The question has another number than the text, such as five years of losses. The text corrects them to three years.
3. An option or a column that the scorer does not know is "to check". It can be an absent one in other words. With more absent ones than unknown ones, mark 1 fails.
4. A condition on a list with an unknown answer is "to check", because the scorer cannot try that answer.
5. A condition on two answers must need the two. A condition on an amount must change at that amount.
6. `VL` is the condition of the vehicle list itself. When it is wrong, the questions of the list are "to check" and not wrong.
7. The points of `TWO_RIGHT` in the key pass in each form.
8. The hidden needs have a score of their own, in the part about the suggestions. One in the build is "to check" in mark 3, because the words do not prove the meaning.

### The limits of its scorer

- A certain fault of a question that is not basic fails no mark, but the report lists it. A wrong control type that still takes the answer also fails no mark. This is the rule of the plain form.
- An optional question with a required flag is also only in the list of the faults.
- The scorer finds a list only when at least 3 of its columns match. If it does not, the questions of the list are "to check" or missing.
- It does not check the order of the pages, or the required flags of the columns in a table. It checks only some types of the columns of the losses.
- The compare with the expected set is about the first specification. Ignore `score` in the summary of this run.

## The compare with the expected set

This compare is information only. It is not the gate, because a right build can have other words and names than one finished scheme.

1. The scorer uses `compareBundles`, the compare of the product. The header of `src/domain/bundle/compare.ts` gives its match rules and the meaning of "exact".
2. A column of a MultiPage or of a TableControl counts as a question.
3. The 9 questions of `PageCalculation` do not count, because each new scheme has them. 76 of the 85 items remain.
4. The scorer finds a risk group when the built set has a risk group with the same name. The case must also be the same.
5. The scorer counts the question triggers of each set. It does not match them, so the built count can be more than 20. Before you measure a trigger operation, change the scorer to match the triggers.
6. `textOnAnyPage` finds a question by its text on any page. The form name, the type, and the page have no effect.
   - The match ignores case and extra spaces. A blank text never matches.
   - Each built question is in at most one match.
   - A question never matches a column. A column can match a column of any table.
   - A type that takes no answer (`Title`, `SmallTitle`, or `Spacer`) never matches. The expected set has none, so the count stays 76.
   - The 9 questions that Core gives `PageCalculation` never match.

| Measure | Of | Meaning |
|---|---|---|
| `found` | 76 | The compare matched the question, by form name or by text. |
| `byFormName` | 76 | The compare matched the question by form name. Compare this measure with the 42 of the experiment. |
| `sameType` | 76 | The question has a match, and the control types are the same. |
| `exact` | 76 | The question has a match, and each field is equal. |
| `textOnAnyPage` | 76 | The built set has a question with the same text on some page. See rule 6. |
| Risk groups | 8 | See rule 4. |
| Triggers | 20 | See rule 5. |

`textOnAnyPage` shows how much of the specification the model built, when it used other form names or other pages. It does not show that a question is in the right place. Two questions can have the same text and a different meaning. So read its `matches`, which give the expected name, the built name, and the page.

The report gives this measure apart from the others, and it changes none of them. It is not a gate.

The base set alone scores 0 questions, 1 risk group (Main), and 0 triggers. `extra` always holds `AdditionalNotes`, a question of the base set.

A section call has no change for a risk group or a trigger. So a run gives 1 risk group and 0 triggers. A section call can add a MultiPage or a TableControl with its columns (Task 26). It can also add columns to a table of an earlier section (Task 28).

So the highest possible score is 76 of 76 for `found` and `byFormName`, and 75 for `sameType`. The one item of another type is the column `MP.FakePropertyRiskScore`. It is an `ApiCallback`, and a section call does not add that type, because it needs a setting outside the question set. A test in `score.test.ts` proves the three limits with synthetic replies, one for each section.

The specification does not ask for each of the 76 items. For example, it does not ask for the 8 questions of the page Calculations. So a run cannot reach the limit from the specification alone.

## Run E4

1. Select Node 22: `nvm use 22`.
2. Start the local eval Worker in one terminal: `pnpm eval:worker`. The README of the package gives the login that it needs.
3. Stop each other test run.
4. Start the run in a second terminal: `pnpm eval:e4`.

The runner reads the process list with `ps`. It refuses to start while `vitest`, Playwright, or another evaluation runs on the machine. The check runs one time, at the start. So do not start a test run while E4 runs.

The options are `--base`, `--out`, `--interval-ms`, and `--max-setup-errors`, as for E1.

The results go to `inputs/eval-runs/<YYYY-MM-DD>/` in the repo root. Git ignores `inputs/`. Never commit a results file.

- `e4.jsonl` holds one line for each call, in the line format of E1. The case id is `plan`, or the page and the section, such as `page-1~section-7`. The page number is the place of the page in the plan.
- `e4-suggest.jsonl` holds one line for each suggestion call. The case id has the first and the last section of the part, such as `suggest~section-1~section-8`. A folder from before Task 34 does not have it.
- `e4-summary.json` holds the report.

The case id of a correction call is its number, its round, and its section, such as `fix-3~round-1~section-9`. A second run continues with the next number.

If a run stops, start it again with the same folder. The runner reads the build from the lines and continues. A section with a platform error, such as a time-out, gets a new call after the other sections. That section then sees the set so far, as with "Run again" in the product. Its questions go before the first question that a later section of the plan built on the page. The run stops after 3 platform errors in a row. It then writes a report with `complete` false and the reason in `stopped`.

When the Worker refuses the input of a section, such as a page title that is too long, the section fails and the run continues. A second run does not call that section again.

One folder holds one build. To measure a second build, or to replace a plan that code refused, give a new `--out` folder. Each line has a hash of the prompts and the inputs. So the runner refuses a folder of another prompt, such as the folders of runs 1 and 2, which have one call for each page.

## The rules

The rules run matches each unit of the specification with the questions of a finished build (slice 18 Task 6). It makes the calls of the product (`src/jobs/build/match-run.ts`) and saves each reply. It is not a score, because no answer key of the rules is approved. `rules-key-draft.md` is a draft of that key for the underwriter.

1. Start the eval Worker from the folder of this code: `pnpm eval:worker`.
2. Stop each other test run. The runner has the guard of E4.
3. Start the run in a second terminal: `pnpm eval:e4:rules --build <folder> --effort high`.

- `--build` takes the folder of a complete run of E4 with the `tables` specification. That run did not save its question set. So code makes the set again from the saved calls, with no new call, and keeps it in the folder of the rules run.
- `--effort` takes `max` or `high`. The product sends no effort for this call, and the default of the model is then `max`.
- `--out` takes the output folder. The default is `e4-<YYYY-MM-DD>-rules-<effort>`. For a second run on the same day, give another name. The same name goes on with a run that stopped, and calls only the groups that are not complete. It does not call a group that is too large for one call again.
- A folder with no "/" is in `inputs/eval-runs/` of the primary checkout, also when the runner starts in a worktree.

The specification has 379 units in 12 groups. A run makes 12 calls, and one more for each group with a fault. When the same fault comes again, small calls with at most 5 units ask it a last time. Their case ids end with `~last`, `~last-2`, and so on. A call with no sign gets one more try.

The output folder gets three files:

- `e4-rules.jsonl` holds one line for each call, with the reply, the time, the tokens, the effort, and the hash of the prompt.
- `e4-rules-set.json` holds the question set.
- `e4-rules-summary.json` holds the report. It has the counts, the rows of the five tables, the faults, the pairs, and the endorsement records. It also has each item with its rules in words. In the five tables, only a row with the state `done` counts as a row with a result. The text names each other row. A row with a number that Assist proposes does not count, because the person must accept the number. A narrower rule that is fully inside a wider one is no item. The text names it beside the wider rule.

The report also counts the choices of the person, with a group as one choice. It names the single questions and each remark. Read each remark, because a wrong one hides a decision. The report has no suggested questions, so each rule with a missing question is a single one.

After a change of the code, read the saved replies again with `pnpm eval:e4:rules --replay <folder>`. It makes no call and writes no file. `--json` gives the whole report. When the change gives other units or groups, the replies do not fit, and a new run is necessary.

## The texts that disagree

One more call gets the words of each decline and referral with the whole specification. It finds the texts that do not agree with a rule. `src/domain/build/rules/opposite.ts` has the checks of the reply. The product makes this call after it reads the rules. With `CHECKS_OPPOSITES` set to false, it does not.

This run compares the efforts `max` and `high` with the calls of the product.

1. Start the eval Worker from the folder of this code: `pnpm eval:worker`.
2. Stop each other test run. The runner has the guard of E4.
3. Start the run in a second terminal: `pnpm eval:e4:opposites --rules <folder> --rules <folder>`.

- `--rules` takes the folder of a saved rules run of the `tables` specification. The rules of that run go in the call.
- `--effort` takes `max` or `high`. With no `--effort`, the run has both.
- `--out` takes the output folder. The default is `e4-<YYYY-MM-DD>-opposites`. The same folder goes on with a run that stopped.
- `--dry-run` prints each run with its size. It makes no call and writes no file.

The run makes one call at a time, in two steps:

1. **The kennels.** `opposites/kennels.txt` is a made-up text with 8 rules. It disagrees with itself at two places. Each effort runs three times. If an effort does not find one of the places in two or more of its runs, the script stops here. It names the effort. Another pair in this text is a false question.
2. **The specification.** Each effort runs one time for each rules run. No answer key says which pairs are right. A person reads `e4-opposites-pairs.txt`, which does not name the effort.

`e4-opposites.jsonl` has one line for each run, with the replies, the tokens, and the time. `e4-opposites-summary.json` has the report. The report gives the dropped quotes with the reason, the rules with no entry, and each pair with both texts.

## The report

| Field | Contents |
|---|---|
| `complete` | True when the run did not stop, the plan is usable, and each section call has a result. A section that failed can have a result. |
| `stopped` | The reason of a run that stopped before its end, or null. |
| `keyScore` | The measures of [the answer key](#the-answer-key) for the last build, after the correction. The pass marks use this score. |
| `firstKeyScore` | The same measures for the build of the first replies. It has no change of code and no correction. |
| `correction` | The rounds, the calls, the time, and the tokens of the correction. It also has the covers that code moved to each item and the other changes of code. It gives the corrected faults, the faults that stay with their reasons, and the corrections that code did not use. |
| `suggestions` | The state, the times, the tokens, the parts, the calls, and the score of [the suggestions](#the-suggestions). |
| `score` | The measures of the compare with the expected set, and the names of the questions that are missing, extra, or of a wrong type. |
| `plan` | The pages, the section count, and the size of the schema in bytes. For a plan that code refused, the problems. |
| `sections` | One record for each section, with its state, and the count of each state. |
| `failedSections` | Each section that failed, with its page and the reason. For changes that do not apply, the reason has each problem of each change. |
| `calls` | The time, the tokens, and the error of each call, also of a call that a later call replaced. |

A section has one of these states:

| State | Meaning |
|---|---|
| `built` | At least one change came from the section. `reason` holds the words of the model for a part that the call did not build. |
| `not-built` | The section call gave no change, or only a new page. Code does not keep that page. `reason` holds the words of the model. |
| `failed` | The section call failed, or its changes did not apply. |
| `not-used` | The plan put the section on no page. `reason` holds the words of the model. |
| `not-run` | No section call ran for the section, or the plan is not usable. |

Task 23 needs the number of sections that are not built because of a trigger or a table. Read the `reason` of each `not-built` and `built` section to count them. Code does not guess the cause from the words.
