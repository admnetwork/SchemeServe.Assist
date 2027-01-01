---
type: Guide
title: Testing Patterns
description: Testing patterns for this project — where tests live, mocking, fixtures, and the Prove-It pattern for bug fixes.
tags: [guide, patterns, testing]
timestamp: 2026-11-25T00:00:00Z
---

# Testing Patterns

- [Where tests live and how to run them](#where-tests-live-and-how-to-run-them)
- [Which tests to run](#which-tests-to-run)
- [Faster UI tests](#faster-ui-tests)
- [Mocking external dependencies](#mocking-external-dependencies)
- [Managing test state and fixtures](#managing-test-state-and-fixtures)
- [Asserting on domain-specific value types](#asserting-on-domain-specific-value-types)
- [Builder helpers over shared fixtures](#builder-helpers-over-shared-fixtures)
- [The Prove-It pattern for bug fixes](#the-prove-it-pattern-for-bug-fixes)

The stack-specific sections describe the vitest setup of `ss-assist-app/`, as slice 0 built it. `update-docs` is the skill for adding to this page. The Prove-It pattern below is stack-agnostic and kept as-is.

## Where tests live and how to run them

- A test sits beside the code that it tests: `src/client/api.ts` has `src/client/api.test.ts`. UI tests use `*.test.tsx`. Script tests use `scripts/*.test.mjs`. The tests of the repo tools are in `tools/*.test.mjs`, outside the package.
- `vitest.config.ts` includes `src/**/*.test.{ts,tsx}`, `eval/**/*.test.ts`, `e2e/**/*.test.ts`, `scripts/**/*.test.mjs`, and `../tools/*.test.mjs`. A test file in another place does not run.
- Shared test helpers live in `ss-assist-app/test/`. They are not tests.
- The default environment is `node`. A UI test starts with `// @vitest-environment jsdom` on its first line.
- Run all tests from `ss-assist-app/` with `pnpm test` (`vitest run`). See CLAUDE.md, Common Commands.
- Run one file with `pnpm test src/client/api.test.ts`.
- For which tests to run at each step, see [Which tests to run](#which-tests-to-run).
- Tests run offline. No test calls SchemeServe, Workers AI, or Cloudflare.

## Which tests to run

By default, one full suite at a time can run on a machine. When each task ran the full suite, up to seven sessions waited in the queue. A machine with more room sets `HARNESS_HEAVY_RUNS` in its own `~/.config/agent-heavy.conf`, outside git. Two e2e runs at the same time need different values of `ASSIST_E2E_PORT` and `ASSIST_E2E_RECORDER_PORT`. Run the live tier with `run-heavy.sh --alone`, so that no other test runs beside it.

| Step | Run | Queue |
|---|---|---|
| Red and green loop | The test file, by name | No |
| End of a task, and before a merge to `main` | `pnpm test:changed`, then `pnpm typecheck` | Only the type check |
| A change to an e2e test or its helpers | `pnpm e2e` also | Yes |
| Before Nic tests in the UI, and before `pnpm copy:workers` | `pnpm gate` on `main` | It joins by itself |

- A hook refuses a heavy command outside the queue (`.agent/hooks/block-heavy.py`). Heavy means more than 30 test files, a type check, a build, or e2e. `heavyCommands` in `.agent/harness.config.json` holds the list and the stage of the hook.
- The hook also refuses a broad run of a sub-agent in the queue. The manager does one broad run after the finished tasks are joined (Nic, 2026-12-30).
- `pnpm test:changed` compares the branch with `main`, and includes files that are not committed. vitest selects the tests that import a changed file.
- The script adds the tests that read a changed file as text, and the tests that list the source tree. vitest cannot see those links.
- Exit code 3 means that no test ran, because the change reaches more than 250 test files or each test. Run the test files of your change by name. Do not run the full suite for the branch, because the gate on `main` runs the same tests.
- Exit code 75 means that no test ran, because too little memory was free.
- `pnpm gate` runs the build, all unit tests, and e2e. It records the commit that passed. If other sessions wait for the same commit, they get that result and do not run it again.
- `main` can have a failure that the selected tests did not find. If the gate fails, fix `main` before other merges. Compare with the last commit in `.git/assist-gate-passed`.

## The start-to-end run of "Build from a specification"

`pnpm e2e:spec-live [<file> ...] [--no-ratings] [--first-answers] [--queue-build-only] [--replies <results folder>]` builds a scheme from a specification in Chromium, with the real model and a fake SchemeServe. It finds faults before a person tests. It gives no score.

- With no file, it runs `inputs/Property Owners Spec - fake.txt` of the primary checkout, and then `ss-assist-app/eval/e4/second/specification.txt`. The files that you give replace these two files. Use texts of different kinds of insurance, so that no change fits one text only.
- The files run one after the other, with one build of the page. A run that fails does not stop the next one. The exit code is 0 when each run is complete.
- The results of each file go to a new folder `inputs/eval-runs/spec-live-<date>-<n>` of the primary checkout. `overview.txt` there lists what the import wrote, what the run left out, and what is open. The run has no answer key. A person compares this file with the specification.
- It uses one Vite build in `e2e/.dist`, one Chromium, and the ports 8791 and 8792 of 127.0.0.1. It needs the token in the keychain, and each model call costs money. Only one e2e run can use the ports.
- Start it in the queue, from `ss-assist-app/`: `../.agent/tools/run-heavy.sh -- fish -c 'nvm use 22 >/dev/null; and pnpm e2e:spec-live'`. Each file has a limit of 60 minutes. `ASSIST_E2E_SPEC_LIMIT_MINUTES` sets another one. A step that comes after the limit shows "not started, limit reached", so it is no fault of that step. The command holds the queue until its last run ends.
- `--queue-build-only` holds the queue only for the build of the page. Start the run with no queue then. Chromium and the Worker run outside the queue, and `playwright test` is a heavy command in the harness config. So use the option only when Nic agreed to it.
- Each step saves a picture and the text of the page. The preview of each document also has a picture, and its file is saved. `run.json` has the time, the errors, the tokens, the cost, and the counts. It also has one line for each model call, with its task, effort, start, and time. `posts.json` has the records that the import wrote. `rules.txt` has one line for each rule.
- `replies/` has the request and the reply of each model call, and `run.json` names the file of each call. The files have the form of a recording, so the replay mode of the e2e Worker can read the folder with no new call. `replies/not-complete/` has the replies that broke, and a replay cannot use them. These files have the text of the specification, so keep them in `inputs/`.
- `--replies <results folder>` starts a run with the saved replies of an earlier run. The same request gets its saved reply at no cost, and any other request goes to the model. Use it with the same file after a change of the script or of the page. The run prints how many calls came from the folder, and `run.json` marks each one with `isSaved`. After a change of a prompt, that request and the requests that use its reply go to the model. The new results folder has all the replies, so the next run can start from it.
- The run gives the saved replies in the order of the earlier run. The second reading of the prices needs this order, because its request has the covers of the first readings before it. The second reading also has the faults that code found in the first one. After a change of the code that reads the rates, the second request can thus be a new request, and it goes to the model. The prompt did not change then.
- The run opens each closed list before it saves the text, and closes it again. The details of one rule stay closed.
- The page can reach only its own Worker and the fake SchemeServe in `e2e/spec-live/core.ts`. A request that the fake does not know stops the run. For a new route, add it to `test/fake-core.ts`.
- The choices are a fixed policy in `e2e/spec-live/policy.ts`. The run writes each choice in `run.json`. The policy reads the buttons and the lists of the page. It takes the first endorsement of a list.
- When two questions can give the amount of a rule, the policy takes the question for an estimate or for the coming period. With no such question, or with more than one, the rule keeps its question. `overview.txt` lists all the questions of each choice. Check them.
- When the model left out words of a row, the policy builds a referral and leaves out each other rule. `overview.txt` lists these rules.
- `run.test.ts` reads each answer button of the rating and of the rules from the source of the page. It fails when the policy does not know a button. A run that stops at such a button gives its name: "The script does not know these buttons: ...".
- The default policy acts as a careful person. It accepts the suggested questions before the reading of the rules, and decides each rule that tests only a part of its text. When one rule of a pair refers and the other one declines, it keeps the rule that declines. `--first-answers` takes the first answer of each group, and adds no question.
- The default policy types a clear test wording for an endorsement that has none. It does the same when the page says that no endorsement of the list matches the text. Its rule and the import then get a test. For an age or a period with no date in the text, it uses the start of the policy. Before it leaves out a group with a decline, it adds the suggested question of that decline.
- Assist compares each decline and each referral with the whole specification, with the call `build-opposites`. The run waits for its end. When another text does not agree with a rule, the run answers "The rule is right" or "The rules are right". `overview.txt` has the texts of each pair in a part of its own. A person must decide which text is right.
- The page wants a choice for each question that not each client must answer. The run takes "Ask it only when it matters". When the page does not have that choice, the run takes "Required". `overview.txt` has each question, its choice, and the rules that read it.
- An endorsement for every case can have a part that no question tests. The default policy builds it without that part, and `overview.txt` lists it under "Rules that lose a part". When the text says that a person adds the endorsement by hand, the policy leaves the rule out. It also leaves out a referral or a decline that would apply to every case.
- `overview.txt` gives the text of the question that each price uses, with the rates. A wrong question is then easy to see.
- The top of `overview.txt` lists each decline that Assist read and that the build does not have. It also lists each endorsement with a test wording.
- Assist can have no suggested question for a decline. The default policy then writes a Yes/No question from the text of the rule, on the first page of the list. Assist reads the text again. Each decline gives one question. When the page shows the same missing fact for other rules, the question is for them too. A decline that is still not built goes out.
- The page can ask if one limit is for each of two answers or for their total. The default policy adds a question when the quoted text has a word for a sum. If not, it takes each answer alone. `overview.txt` lists each rule that is built so under "Rules that lose a part".
- The default policy uses "Build it for each row" when a text can be about one row or about all rows. When a wide and a narrow rule add the same endorsement, it keeps the narrow one. `overview.txt` has the two quotes in the choices.
- The import publishes the saved question set, because a rating needs it.
- The documents keep the defaults of Assist, so their decisions stay open. `stillOpen` in `run.json` lists each open or missing point after the hand over and after the import.
- The run reads the rates and makes the rating. It uses the button that the page gives for each decision. It gives the first level to the covers with no price and to the cells that refer, and keeps the default that refers them. It can leave out a table of loadings that has no other answer.
- When the rating does not use some words of a price, the run agrees to use the price without them. `overview.txt` lists each text in the choices. An option or a number that a rate table does not give keeps its default. The default refers the case, or gives no loading. `overview.txt` lists each one.
- Assist can think that some texts change no price. The run agrees with "They change no price". `overview.txt` has each text with its reason in the choices. Check them by hand.
- The page can ask if the rate of a band is for the full sum or for the part in the band. It can also ask if the limits of slices are for each property or for the total. It asks only when the text does not say it, so the run does not choose a price. It takes the answer "Refer each case with this cover". `overview.txt` has the question with its two example prices under "What was left out".
- `overview.txt` lists the price of each example case, and it says if a normal case refers. The normal case is the first example. The answer is about the rating only, because a rule of the specification can also refer a case.
- The page can ask if a question of the build gives the same fact as a new question. The run uses the question of the build. In the review of the rules, Assist then reads the text again with it. The choices in `overview.txt` have the two texts, the section, and the result of the reading. A rule that stays open gets the answer of a rule with no question.
- A decline can apply only when the client wants a cover. The run refers it with level 1. The rule is then weaker than the specification, so `overview.txt` has it under "Rules that lose a part".
- The run changes no switch "Required". `overview.txt` lists the questions that stay optional, with the reason of the page.
- When the page says that the only answer of a rating item can give a wrong price, the run leaves the item out. `overview.txt` has the item with its text.
- A run that stops at the rating or later still writes all parts of `overview.txt`. Before the import, "What was built" comes from the page.
- The run stops at a group of a new kind and at a new button of the rating. Add each one to `e2e/spec-live/policy.ts` after a look at its effect.
- When two sections built questions that can be the same, the run keeps both. The choices in `overview.txt` have each pair with its words.
- `overview.txt` names each optional question that a rule or a price reads. With no answer, the rule can stay quiet, and the price can be too low.
- The run stops at a dialog that the script does not know. The error has the title and the buttons of the dialog.
- When a decision has no other answer, the run leaves out the table that gives the price of a cover. The cover then refers, and `overview.txt` has the decision under "What was left out". The run stops at the step "make the rating" when the page shows no referral for the cover.
- When the rating still blocks the import, the run also stops there. A run with no rating looks complete, but it proves nothing about the price. To test the other parts, use `--no-ratings`. It leaves the rating out from the start.
- For a text with no headings, Assist first makes the sections with a call of the model. The run waits for it in the step for the page plan, and `run.json` says how Assist made the sections.
- A specification with no rate, no endorsement, or no document is no failure.
- To add a step, add it to `STEPS` in `e2e/spec-live/steps.ts`. The unit test `e2e/spec-live/run.test.ts` runs the same steps in jsdom with a fake model. Run it after a change to the words of the build page.
- The run uses the watch mode of the e2e Worker, because the record mode reads a full reply before the Worker gets it. The Worker stops a call with no sign for 2 minutes, so a long call fails in the record mode.

## Tests that check nothing

Two rules in `vitest.config.ts` apply to each unit test:

- **An empty table fails.** vitest makes no test for `it.each([])` and reports a pass. `test/no-empty-tables.ts` makes the test file fail instead. If a table can be empty for a good reason, put `mayBeEmpty` around it and give the reason in a comment.
- **A test with no assertion fails** (`expect.requireAssertions`). A lookup such as `screen.getByText(...)` does not count. Write `expect(screen.getByText(...)).toBeTruthy()`.

A loop of assertions over an empty list also runs no assertion. Collect the bad items and compare them with an empty list: `expect(items.filter(isBad)).toEqual([])`. When the list must have items, assert its length too.

## Faster UI tests

- `test/fast-computed-style.ts` is a setup file. `getByRole` asks jsdom for the whole style of each element, and reads only `display` and `visibility`. The file answers those two from a cache, and sends each other question to jsdom.
- After an update of jsdom, run the UI tests one time with `ASSIST_CHECK_STYLES=1`. It compares each answer with jsdom and fails if they differ.
- A test with a time limit uses `cpuTimer()` from `test/cpu-time.ts`. It measures processor time, so a busy machine does not fail the test.
- A test that reads the source tree with `import.meta.glob` leaves out the test files, unless it checks them too. They are most of the text.

## Mocking external dependencies

Inject a double. Do not patch a global. Code that calls the network takes its `fetch` as a parameter, so a test gives a fake.

| Dependency | Double | Used by |
|---|---|---|
| Browser `fetch` to SchemeServe and to the Worker | `fakeFetch(handler)` in `test/fake-fetch.ts`. It records each call in `calls`. | `src/client/api.test.ts`, `src/client/auth.test.ts`, `src/client/cookie-session.test.ts`, `src/ui/App.test.tsx`, `src/ui/loop.test.tsx` |
| Workers AI binding `env.AI` | `FakeAi` in `test/fake-ai.ts`. Each `run()` takes the next scripted reply or error. | `src/worker/model.test.ts`, `src/worker/routes/act.test.ts` |
| Browser microphone and `MediaRecorder` | `fakeMicrophone()` in `test/fake-recorder.ts`. Its events come after the call, as in Chromium. Each recording holds its start and its end, so a test can find a gap. | `src/ui/voice/useDictation.test.tsx`, `src/ui/voice/composer-microphone.test.tsx` |
| `ss_access` tokens and the signing key | `test/jwt.ts`. It makes an RS512 key pair with Web Crypto for each run and signs test tokens. No real key or real token is used. | `src/client/cookie-session.test.ts`, `src/worker/access.test.ts`, `src/worker/index.test.ts`, `src/worker/keys.test.ts`, `src/worker/routes/act.test.ts` |
| Browser storage | `fakeStorage()` in `test/fake-fetch.ts` records each write. `Workspace` takes a `storage` prop, and its test gives a local double. | `src/client/auth.test.ts`, `src/client/cookie-session.test.ts`, `src/ui/Workspace.test.tsx` |
| Secrets Store bindings | `secret(value)` in `test/jwt.ts` | `src/worker/access.test.ts`, `src/worker/index.test.ts`, `src/worker/keys.test.ts`, `src/worker/routes/act.test.ts` |

- A Worker test calls the Worker's `fetch` handler directly, with a fake `Env`. See `src/worker/index.test.ts`.
- `vi.mock` is a last resort. `src/ui/App.test.tsx` uses it once, for `./TopBar`.
- A test may use `vi.spyOn` to watch a browser API, as `src/ui/loop.test.tsx` does with `Storage.prototype.setItem`.

## Managing test state and fixtures

- Each test makes its own doubles. No double is shared between tests.
- A UI test calls `cleanup()` from Testing Library in `afterEach`. A test that uses jsdom storage clears `localStorage` and `sessionStorage` in its setup.
- A fixture holds synthetic data only. Never copy a file or a value from `inputs/` into a test. See CLAUDE.md, Data rules.
- Question-set fixtures are synthetic sets written from Core's models, not exports. `test/fixtures/question-sets/valid.json` is the small valid set. `test/question-set-builder.ts` builds variants. Each control type in a fixture must be in Core's `All` list (`src/domain/question-set/control-types.ts`), because a real read turns any other type into `Text`.
- A check test builds the smallest set that makes the check pass, fail, or give `not evaluated`. It asserts the exact findings: targets and messages. `src/domain/checks/all-checks.test.ts` holds one set with exactly one fault for each check in `ALL_CHECKS`. A new check must add its fault to that set.
- The E1 set and cases in `eval/e1/` are synthetic too. `eval/e1/cases.test.ts` checks that each case is self-consistent, and `eval/e1/score.test.ts` scores every expected change at 100%. Change a case only together with these tests.
- `src/worker/config.test.ts` reads `wrangler.toml` as text with `?raw` and parses it with `smol-toml`. It checks the config without a deploy.
- `src/domain/imports.test.ts` reads each `src/domain` file as text with `import.meta.glob`. It checks that no file imports from `client`, `worker`, or `ui`. The checker is `test/import-check.ts`.

## Asserting on domain-specific value types

- Expected failures are typed results, not exceptions. Assert on the whole result with `toEqual`, for example `{ ok: false, kind: "read-only" }` from `ApiResult` in `src/client/api.ts`.
- `validateProposal` returns a list of issues. Assert on the issue ids. An empty list means that the proposal is valid.
- Use `toThrow` only for a broken rule that throws, such as `StaleSessionError` from `assertCurrent` in `src/client/session.ts`.

## Builder helpers over shared fixtures

Use a `makeX({ ...overrides })` builder for each domain type. Each test then states only what it changes.

- `makeProposal` and `makeStep` in `test/make-proposal.ts` each return a valid object. An override replaces a whole top-level field.
- `validClaims` and `signToken` in `test/jwt.ts` build a valid token. A test overrides only the claim that it checks.
- `fakeAccessToken(claims)` and `tokenResponse()` in `test/fake-fetch.ts` build sign-in replies for the browser.

## The Prove-It pattern for bug fixes

Never fix a bug without a failing test first (see `.agent/skills/test-driven-development/SKILL.md`):

1. Write a test that reproduces the reported bug — it must fail against the current code.
2. Run it and check it fails (RED).
3. Commit the failing test on its own — this commit is the reviewable evidence that the test actually reproduces the bug.
4. Implement the fix.
5. Check that the test now passes (GREEN), and that the full suite still passes.

The failing-test commit, kept separate from the fix, is what makes a bug fix reviewable rather than just trusted.

`/build` applies the same rule to each new behaviour. The RED commit is `test(<scope>): failing test for <behavior>`, such as `test(ui): failing test for the status picker`. A doc-only task has no RED commit (`.agent/commands/build.md`).
