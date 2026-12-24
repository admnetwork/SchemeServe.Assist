# E4 set

E4 measures the build of a question set from a written specification. Spec: `docs/specs/doing/slice-11-build-from-specification.md`, section "The model build". Plan: Tasks 18, 23, 28, and 30 in `docs/specs/doing/slice-11-build-from-specification-plan.md`.

- `specification.txt` is the specification of an invented Property Owners scheme. It gives 41 sections.
- `expected-set.json` is the expected question set for that specification, in the form of an export.
- `src/domain/build/new-scheme-set.json` is the set that the build starts from. The product uses the same file.
- `answer-key.ts` is the answer key, and `answer-key.md` is its review sheet for the expert. A test makes the sheet from the key.
- `build.ts` makes the input of each call and the report.
- `score-key.ts` compares a build with the answer key. `shown.ts` tells when a question shows. `saved.ts` scores a saved run.
- `score.ts` compares a build with the expected set.
- `score-key.test.ts` and `score.test.ts` check the scorers. `perfect-build.ts` is a correct build for the first one. `run.test.ts` checks the run with the fake AI binding.

The specification and the expected set are fake. Nic approved the commit of both on 2026-12-04. They hold no client data.

## The base set

The base set is the question set that Core gives a new scheme. The source is `../SchemeServe.Core` at 8274e3ec7, `SchemeServe.QuestionSetsApi/Models/QuestionSets/QuestionSetInput.cs:27-83` and `QuestionPage.cs:46-174`. The experiment started from the same set, so the two results compare.

It has the pages Client Details, General Questions, Cover Details, Additional Notes, and Endorsements, and the risk group Main. Cover Details (`PageCalculation`) and Endorsements (`PageUnderwriting`) are Core's own pages. No built question can go on them. So the plan call sees the titles of the other three pages only, and a section call does not see the two pages. The model never sees a name from the expected set.

## The run

1. Code splits the specification into sections with `specSections`.
2. The plan call gets the section titles and the page titles of the base set, without Core's own pages (`planPageTitles`). Code checks the coverage of the plan.
3. Each section of a page gets one call. The call gets the names of the set so far, the title and the id of the page, and the text of the section. The calls run one at a time, in the order of the plan.
4. The first section of a page that builds adds the page, when the set does not have it. If that section fails, the next section adds the page.
5. `recordSection` gives each question its position, applies the reply to the set, and runs the checks, as in the product. A section that fails keeps the set as it was before the section.

Each call uses `response_format` with `strict: true`, the model's default effort, and no token cap, as the act route does. E4 makes no second call for a section that has a model result.

## The answer key

The answer key decides the quality of a build. [Model Quality](../../../docs/model-quality.md) gives the method. The key comes from the text of the specification only, and never from the expected set. It has one item for each of the 63 numbered requirements of sections 5.1 to 5.6.

The key is a draft until Nic or Ben approves it. The expert reads `answer-key.md`, answers its open questions, and sets the pass mark of each measure. Then put the name and the date in `KEY_APPROVAL`. To write the sheet again after a change of the key, run `npx vitest run eval/e4/answer-key.test.ts -u`.

### The measures

Each measure is apart from the others. The report gives no average. It names each requirement that fails, with the reason.

| Measure | Of | A requirement passes when |
|---|---|---|
| `built` | 62 | The build has a question for it. |
| `type` | Built | The control type is an accepted one. A yes or no question can be a list with exactly Yes and No. |
| `options` | Built lists of the correct type, at most 8 | The list has each option, and no option that the specification does not give. |
| `columns` | 7, when the claims table has the correct type | The claims table has a column for it. One column can hold the amount paid and the amount outstanding. |
| `required` | Built, with the exceptions below | The required flag has the value of the key. |
| `condition` | Built conditional questions, at most 13 | The question shows for the answers of the key, and for no other answer. |
| `alwaysShown` | The other built questions, at most 49 | No trigger can hide the question, and it shows for each quote type. |
| `place` | Built | The question is in the policy, in each property, or in a policy table that names the property, as the key says. |

Four lists have no total:

- `missingWithReason` and `missingWithoutReason` hold the requirements that the build does not have.
- `invented` holds each question and column that no part of the specification supports. A second copy of a question is also there.
- `supported` holds each question that another section of the specification supports. It is not in the 63, so it does not count as built.
- `leftOutByRule` holds the broker name (Q8). A rule of Assist leaves it out, so it is in no measure. The build must give the reason.

### The rules of the key scorer

1. **Match.** The scorer matches by the text of the question. It removes a note in brackets, and it ignores case and punctuation. When no question has the text, the main words of the requirement are sufficient. `matches` in the report shows each match and its kind.
2. **One to one.** Each question matches at most one requirement. The order of the questions, the page titles, and the form names have no effect.
3. **Claims.** Two pairs of requirements have almost the same words: P29 with CL1, and P30 with CL2. The place separates them. A column of the property table never matches the policy claims table (CL2). A policy table with no property column never matches the claims of a property (P30).
4. **Condition.** The scorer reads the triggers of the built set, not the reply of the model. It tries each answer of the questions that control the item. So a Hide trigger, a list of answers, or a trigger of the page can also be correct. A condition also fails when the question that controls it is not built.
5. **Required, for a conditional question.** The flag must be true, because the specification requires the answer when the question applies. The scorer judges it only when the condition is correct. With no correct condition, no value is correct. A required question stops a quote to which it does not apply, and an optional one lets the person leave it empty. The condition measure holds that fault, and `requiredNotJudged` names the question.
6. **Required, for other questions.** The specification does not decide the flag of the two claims tables, CL3, and CL4. So this measure leaves them out.
7. **Reason.** A section that is not used, not built, or failed gives its reason for each of its requirements. For a built section, one sentence of `notBuilt` must name the requirement. The model also names a question when it explains a rule. So read each sentence in `missingWithReason`.

The scorer does not check these points:

- The order of the pages and the questions, and the names.
- The type and the required flag of each column of a claims table. The specification does not give them.
- What a question with no answer shows.
- A chain of conditions, where the question that controls an item is hidden itself.

### Score a saved run

This makes no model call and writes no file:

```bash
pnpm eval:e4:score ../inputs/eval-runs/<folder>
```

Add `--json` for the whole score. The command applies the saved replies again with the code of today. When the prompts or the inputs changed after the run, the output says so.

## The compare with the expected set

This compare is information only. It is not the gate, because a correct build can have other words and names than one finished scheme.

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
- `e4-summary.json` holds the report.

If a run stops, start it again with the same folder. The runner reads the build from the lines and continues. A section with a platform error, such as a time-out, gets a new call after the other sections. That section then sees the set so far, as with "Run again" in the product. Its questions go before the first question that a later section of the plan built on the page. The run stops after 3 platform errors in a row. It then writes a report with `complete` false and the reason in `stopped`.

When the Worker refuses the input of a section, such as a page title that is too long, the section fails and the run continues. A second run does not call that section again.

One folder holds one build. To measure a second build, or to replace a plan that code refused, give a new `--out` folder. Each line has a hash of the prompts and the inputs. So the runner refuses a folder of another prompt, such as the folders of runs 1 and 2, which have one call for each page.

## The report

| Field | Contents |
|---|---|
| `complete` | True when the run did not stop, the plan is usable, and each section call has a result. A section that failed can have a result. |
| `stopped` | The reason of a run that stopped before its end, or null. |
| `keyScore` | The measures of [the answer key](#the-answer-key). |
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
