# ss-assist-app

The SchemeServe Assist Worker and its UI.

## Local dev

1. Select Node 22: `nvm use 22`.
2. Install the packages: `pnpm install --frozen-lockfile`.
3. Start the servers: `pnpm dev`. This runs `wrangler dev` on `127.0.0.1:8788` and Vite on `localhost:5174`. Set `ASSIST_PORT` or `ASSIST_WORKER_PORT` to use other ports.
4. Open `http://localhost:5174/apps/assist/`. Use `localhost`, not `127.0.0.1`. Core answers 404 to a sign-in from an `Origin` it does not know. It maps only an `Origin` with `localhost` to a dev site (`SchemeServe.BaseApi/Middleware/OriginHeaderAuthentication.cs:67-74`, and the 404 at `:105-109`).

Vite sends `/apps/assist/api/*` to `wrangler dev`. The Worker sees a loopback `http:` request, so it applies local dev mode and the page shows the sign-in panel.

### The model in local dev

The `AI` binding needs a Cloudflare API token. `pnpm dev` reads the token from the Linux keychain, as the experiment's `bin/cf` does:

```bash
secret-tool lookup service cloudflare account schemeserve-sandpit
```

- If the keychain has a token, `wrangler dev` runs without `--local`. The `AI` binding then calls Workers AI in the SchemeServe sandpit account (`ef056ebef7193953b503867b84027896`). Each call uses the account's shared rate limit and costs money.
- If the keychain has no token, or `secret-tool` is not installed, `wrangler dev` runs with `--local`. The script prints "No Cloudflare token in the keychain. The model is not available in local dev." `POST /apps/assist/api/act` then answers 502 with the error `no-binding`.

The token goes only into the env of the `wrangler` child, with `CLOUDFLARE_ACCOUNT_ID` and `XDG_CONFIG_HOME=.wrangler/xdg`. The script never prints the token and never writes it to a file. The Vite child gets no token. Because of `XDG_CONFIG_HOME`, `wrangler` does not use the OAuth login in `~/.config`. Git ignores `.wrangler/`.

To store a token once:

```bash
secret-tool store --label='Cloudflare API token (SchemeServe sandpit)' service cloudflare account schemeserve-sandpit
```

## The act route

`POST /apps/assist/api/act` takes a JSON body as `application/json`. Another media type gets 415. A body above 10 MiB gets 413. The body names its `task`. A body with no known task gets 400. `src/worker/routes/act.ts` has every task. Two examples:

- Scheme edit: `{task: "scheme-edit", request, context}`. `context` is the curated question set and the lookup shortlist. The route returns the parsed change, or null with one blocking issue.
- Rules request: `{task: "rules-request", request, context}`. `context` holds only `schemeId`, `insurers` (`id` and `name`), `recordTypes`, `statuses`, and `formNames`. The route returns the parsed view request, or null with one blocking issue. The browser parses it again and runs `checkViewRequest`.

Any other key, at any level, gets 400. A prompt that is too large for the model window gets 413.

Every call of a chat model streams, and the Worker collects the reply. A call with no stream stopped after about 235 s. A stream that breaks gives 502, and never a part of the reply.

A long call keeps its connection open. A request with `Accept: application/x-ndjson` gets one JSON object on each line. The first line is `{"type":"working"}`, and it comes again every 15 s. The last line is `{"type":"result", status, body, usageEvent}`. The HTTP status is then 200, and `status` holds the status of the call. A refusal before the model call is a normal reply. A connection that ends with no result line is an error. A request without this `Accept` gets one JSON reply. `src/domain/act-stream.ts` has the form and its reader.

When the browser leaves, the Worker cancels the stream of the model. The usage event then has the status 499, the outcome `stopped`, and the tokens that came before the stop. Nobody measured if Cloudflare stops the model at once, or if it bills tokens after the cancel.

## The chat route

`POST /apps/assist/api/chat` makes one model call and streams the reply. The body is `{messages, mode, tools, today, caseOpen, caseShared, hasLabels}` (`src/domain/chat/request.ts`). `today` is the date of the person as YYYY-MM-DD, and the Worker writes it after the fixed part of the system message. `caseOpen` and `caseShared` are booleans: a case is open in the page, and the chat can read it. The Worker writes one line from them. `hasLabels` is a boolean: the request has labels in place of personal data. `mode` is `fast` or `deep`, and `tools` holds the names of registry tools. The Worker sets the system message, the tool definitions, and the effort.

[Chat](../docs/chat.md) describes a turn, the tools, the boundary, and the data choice. It also gives the steps to add a tool.

A 200 reply has one JSON object on each line. `src/domain/chat/stream.ts` defines the events and has the parser of the browser. The other statuses are those of the act route. The Worker gives 404 when its environment does not have `CHAT_ENABLED = "true"`. An assistant message can have at most 200 tool calls.

Two different conditions give 429. The error `rate-limited` means that the platform is busy. The error `too-many-requests` means that the user sent more than 40 requests in one minute. If the binding `CHAT_RATE_LIMIT` is absent or fails, the status is 503. Local dev has no limit for each user.

A time limit before the stream starts gives 504. When the browser leaves before the stream starts, the usage event has the status 499.

## The outputs of a scheme

These features read a scheme and make a file or a set of answers in the browser. None of them writes a scheme or a case. The links go to the spec of slice 13.

| Feature | In the page | Code |
|---|---|---|
| [Product specification](../docs/specs/doing/slice-13-chat-and-generation.md#the-product-specification) | "Product specification" | `src/domain/scheme-doc/`, `src/ui/scheme-doc/SpecificationPanel.tsx` |
| [Export tables](../docs/specs/doing/slice-13-chat-and-generation.md#scheme-tables) | "Export tables" | `src/domain/scheme-doc/tables.ts`, `src/domain/office/xlsx-write.ts`, `src/ui/scheme-doc/TablesPanel.tsx` |
| [Synthetic submissions](../docs/specs/doing/slice-13-chat-and-generation.md#synthetic-submissions) | "Make answer sets" | `src/domain/synthetic/`, `src/ui/synthetic/` |

- The person starts each download. The chat can open each panel and make answer sets, but it cannot press a button in a panel.
- The summary of a specification and the text of a presentation come from the model. Code makes the other parts.
- The check of answer sets sends each set to the validation of SchemeServe, which keeps a copy. It never runs on live.

## The transcribe route

`POST /apps/assist/api/transcribe` gives the text of one recording. The body is `{audio, type, language, names?}`, with the audio in base64. `src/domain/voice/transcribe.ts` holds the limits and the answer `{text, audioMs, speechMs}`. An empty `text` means that the model found no speech. `src/worker/routes/transcribe.ts` lists the statuses.

The route has the flag and the limit for each user of the chat route. The limit is 20 recordings in one minute, with the binding `TRANSCRIBE_RATE_LIMIT`.

Send only names of questions, pages, and options from the question set. Never send an answer, a client name, or text of a submission as a name.

## The usage route

`POST /apps/assist/api/usage` takes one job summary as `application/json`: `{jobId, workflow, outcome, browserMs, browserEvents}` and the optional `browserInput` fields. The Worker adds the site, the user, the environment, the host, and the times. The browser ignores each status.

| Status | Condition |
|---|---|
| 204 | The summary is good. The Worker delivers one `job-summary` event. Local dev mode delivers nothing. |
| 400 | The body has another key or a bad value, or is above 4 KiB. |
| 401 | The request has no valid session. |
| 403 | The origin, the access group, or the token is not allowed, or the session has no account id. |
| 405 | The method is not POST. |
| 415 | The media type is not `application/json`. |
| 429 | The user sent more than 30 summaries in one minute. |
| 503 | The access check is not available, or the binding `USAGE_RATE_LIMIT` is absent or fails. |

## Run E1

E1 measures one change to a question set on GLM 5.3. Spec: `docs/specs/done/slice-1-domain-library.md`, "The run". Nic runs it, or an agent session with Nic's approval. See `docs/model-results.md`.

1. Select Node 22: `nvm use 22`.
2. Start the local eval Worker in one terminal: `pnpm eval:worker`. This runs `wrangler dev --config eval/wrangler.toml --remote --port 8790`. `--remote` needs a Cloudflare login (`npx wrangler login`). If the login has more than one account, set `CLOUDFLARE_ACCOUNT_ID` to the sandpit account. Each call uses the shared rate limit of the account and costs money.
3. Start the run in a second terminal: `pnpm eval:e1`.

The run sends each of the 30 cases for each of five configurations: `tools:strict-off`, `tools:strict-on`, `response_format:strict-off`, `response_format:strict-on`, and `json`. The `strict-off` configurations send `strict: false`. For `response_format`, the GLM 5.3 input schema gives no default for `strict`, so `response_format:strict-off` may differ from the platform default. The runner waits at least 3 s between calls, so 150 calls take about 8 minutes, plus the model time. A 429 adds a wait of 15 s, 30 s, 60 s, or 120 s before each retry.

Options: `--methods json,tools:strict-on` (or a bare method name), `--interval-ms 4000` (3000 or more), `--max-setup-errors 5` (default 3), `--out <folder>`, `--base <url on localhost>`. For example: `pnpm eval:e1 --methods json`.

`pnpm eval:e1 --path chat --out <folder>` runs E1 through the chat. The chat gets the request of each case first, with the E1 question set open. The words that its tool sends then go to the E1 call. This path uses `response_format:strict-on` only, as the act route does. Use the same folder to resume.

- `e1-chat-words.jsonl`: for each case, the words that the chat sent, its tool calls, and its text.
- `e1-chat.jsonl`: the E1 call results.
- `e1-chat-summary.json`: the scores of the cases that reached the scheme edit. Its `chat` part names the cases with other words than the request, and the cases with no call. Count each case of `notCalled` as wrong. The cases of `notCalledRight` expect no scheme edit. `goodReplies` names the cases where the reply of the chat is right in place of a call. Count them as right.

`--cases parts` runs the 10 cases of `eval/e1/parts.json` in place of the E1 set. It works with `--path chat` too. The files start with `e1-parts`.

The results go to `inputs/eval-runs/<YYYY-MM-DD>/` in the repo root:

- `e1.jsonl`: one line for each call result. It has the model id, the method, the strict setting, and the prompt hash. It has the duration of the final call and of each attempt, the tokens in and out, and the 429 count. It also has the reply value or the error kind.
- `summary.json`: the numbers of each configuration. They are the four measures with both denominators, the mean and p95 duration, the token totals, the 429 count, and the error counts.

Only a reply value or a `bad-reply` is a model result. `rate-limited`, `unavailable`, `failed`, and `no-binding` are setup or platform errors. The runner records them, and it stops after 3 of them in a row, for example when the login has expired. `summary.json` scores a configuration only when each case has a model result.

Git ignores `inputs/`. Never commit a results file. If a run stops, start `pnpm eval:e1` again with the same folder. It skips each case and configuration that has a model result in `e1.jsonl`, and it calls the others again. Before the first call, it checks that the file has the prompt hash of `eval/prompt.ts`. The eval Worker has no route and no deploy environment. Do not deploy it.

## Run E5

E5 measures one view action from a request in words on the rules view. Spec: `docs/specs/done/slice-3-rules-view.md`, "Requests in words". The cases and the scoring rules are in `eval/e5/README.md`. Nic runs it at the E5 checkpoint of the slice 3 plan.

1. Select Node 22: `nvm use 22`.
2. Start the local eval Worker in one terminal: `pnpm eval:worker`. The same Worker answers E1 at `/e1` and E5 at `/e5`.
3. Start the run in a second terminal: `pnpm eval:e5`.

E5 uses the runner, the configurations, the options, and the line format of E1. It sends the messages of the `rules-request` act task with the `worker` part of `eval/e5/context.json`. The `browser` part never goes to the model. The default run sends the 45 cases for each of four configurations, so 180 calls take about 9 minutes, plus the model time. For the method of the act route only: `pnpm eval:e5 --methods response_format:strict-on`. If `response_format:strict-on` stops the run, start it again with `--methods json`.

The results go to the same folder as E1. `e5.jsonl` holds one line for each call result. `e5-summary.json` holds the numbers of each configuration. The E5 measures are parsed, valid, kind, fields with both denominators, wrong action, and each group. The file also has the mean and p95 duration, the token totals, the 429 count, and the error counts. A second run with the same folder resumes from `e5.jsonl`.

## Run E6

E6 measures a request in words on cases. GLM 5.3 gives the whole `CaseRequest`, and Clef gives the status alone. Spec: `docs/specs/done/slice-4-case-status.md`, "Requests in words". The cases and the scoring rules are in `eval/e6/README.md`. Nic runs it at the E6 checkpoint of the slice 4 plan.

1. Select Node 22: `nvm use 22`.
2. Start the local eval Worker in one terminal: `pnpm eval:worker`. The same Worker answers E6 at `/e6`.
3. Start the run in a second terminal: `pnpm eval:e6`.

E6 uses the runner, the options, and the line format of E1. For a GLM configuration, it sends the messages of the `case-request` act task with the model part of each case context: `today`, `schemeId`, and `caseId`. `environment` and `canWrite` never go to the model. The configuration `clef` sends the request text of each status case to Clef (`@cf/cloudflare/clef`) with the decision of the `case-status` act task. Its line holds the label of Clef's choice as the value, and the confidence. The default run sends the 30 cases for each of the four GLM configurations, then the 12 status cases to Clef. So 132 calls take about 7 minutes, plus the model time. For the act route's method and Clef only: `pnpm eval:e6 --methods response_format:strict-on,clef`. The name `clef` is valid with E6 only.

The results go to the same folder as E1: `e6.jsonl` holds one line for each call result. `e6-summary.json` holds the scores of each GLM configuration. They are the checked score (kind and fields) and the model score before the check. They are also the refused count, the wrong actions, the status-only score, and each group. For `clef`, it holds the status-only score. It also holds the durations, the token totals, the 429 count, and the error counts. A second run with the same folder resumes from `e6.jsonl`.

`pnpm eval:e6 --path chat --out <folder>` runs E6 through the chat (slice 13 Task 17). The lines go to `e6-chat.jsonl` and the totals to `e6-chat-summary.json`. Use the same folder to resume.

## Run E3

E3 measures the mapping of a broker submission (slice 5 Task 9). GLM 5.3 gives the facts and the dispositions of each unit with the messages of the `map-submission` act task. Clef and Clef-flash each propose one option for each misfit and each implicit gate with the decision of the `choose-option` act task. The cases, the scoring rules, and the run steps are in `eval/e3/README.md`. Nic runs it at the E3 checkpoint of the slice 5 plan.

1. Select Node 22: `nvm use 22`.
2. Start the local eval Worker in one terminal: `pnpm eval:worker`. The same Worker answers E3 at `/e3`.
3. Start the run in a second terminal: `pnpm eval:e3`.

## Run E4

E4 measures the build of a question set from a written specification (slice 11 Task 18). GLM 5.3 plans the pages, then builds one section of a page in each call, with the messages of the `build-plan` and `build-page` act tasks. The `build-checklist` act task lists the questions in the text of a section that code cannot read. Then the `build-correct` act task gets the faults that code finds. At the end, the `build-suggest` act task suggests the questions that the rules need and that no question asks for.

The fixture, the scoring rules, and the run steps are in `eval/e4/README.md`. An agent session runs it at Task 23 of the slice 11 plan.

1. Select Node 22: `nvm use 22`.
2. Start the local eval Worker in one terminal: `pnpm eval:worker`. The same Worker answers E4 at `/e4`.
3. Stop each other test run. No evaluation starts while `vitest`, Playwright, or another evaluation runs.
4. Start the run in a second terminal: `pnpm eval:e4`.

`pnpm eval:e4:rules` runs the match of the rules (slice 18 Task 6) on the question set of a finished run. `eval/e4/README.md`, "The rules", has the steps.

## Run E7

E7 measures the chat with made-up data (slice 13 Task 18). [Its README](eval/e7/README.md) has the commands, the cases, and the scoring rules.

1. Select Node 22: `nvm use 22`.
2. Start the local eval Worker in one terminal: `pnpm eval:worker`.
3. Start the run in a second terminal: `pnpm eval:e7 --out ../inputs/eval-runs/<name>`.

## Run the chat probe

The chat probe measures GLM 5.3 as a chat (slice 13 Task 5). It measures a stream with tools, tool messages over three rounds, the token counts, and the times at each effort. It uses made-up scheme text only. `eval/run-chat-probe.mjs` lists the options and the output files.

1. Select Node 22: `nvm use 22`.
2. Start the local eval Worker in one terminal: `pnpm eval:worker`. The same Worker answers the probe at `/chat-probe`.
3. Stop each other test run. The probe does not start beside one.
4. Start the smoke run in a second terminal: `pnpm eval:chat-probe --smoke`.
5. Start the full run: `pnpm eval:chat-probe`.
6. Start the long run: `pnpm eval:chat-probe --long`.

## Run the speech probe

The speech probe sends made-up recordings to Whisper (slice 13 Task 24). It needs `espeak-ng` and `ffmpeg`. `eval/run-transcribe-probe.mjs` lists the recordings and the output files.

1. Select Node 22: `nvm use 22`.
2. Start the local eval Worker in one terminal: `pnpm eval:worker`.
3. Start the probe in a second terminal: `pnpm eval:transcribe-probe`. Add names of recordings to run only those.

## Run the presentation evaluation

This evaluation writes broker presentations with GLM 5.3 from made-up answer sets (slice 13 Task 38). The code of the product proves each text. It sends no data of a real scheme.

1. Select Node 22: `nvm use 22`.
2. Start the local eval Worker in one terminal: `pnpm eval:worker`.
3. Start the run in a second terminal: `pnpm eval:submission --out ../inputs/eval-runs/<name>`.

The default run writes each of the two sets in the tidy and in the untidy style, one time. Options: `--runs 3`, `--styles tidy`, `--only shop`. The folder gets the Markdown and the DOCX of each document, and one line for each document in `results.jsonl`. The line has the state of each section, the answers that failed, and the texts that no answer gives. It also has each call and its time. Read the documents too: the proof finds a wrong value, but it does not judge the English.

## Run the personal data evaluation

This evaluation finds the personal data in made-up documents with GLM 5.3 and with code (slice 13 Task 42). Each value in the documents is made up. The marks in `eval/personal/documents.ts` give the key.

1. Select Node 22: `nvm use 22`.
2. Start the local eval Worker in one terminal: `pnpm eval:worker`.
3. Start the run in a second terminal: `pnpm eval:personal --out ../inputs/eval-runs/<name>`.

The default run reads each of the four documents three times. Options: `--runs 1`, `--only notes,fleet`. The folder gets one line for each document in `results.jsonl`, and the counts of each run in `summary.json`. The counts are found, missed, and wrong, for each kind. A value is found only when each of its places is in the list. The run also gives the quotes that are not in the text, and the parts with no answer.

## Run the evaluation of long lists

This evaluation matches made-up values with made-up long lists on GLM 5.3 (slice 13 Task 49). `eval/options/lists.ts` has the lists, the values, and the key. For some values, no option is right. One row holds an instruction, which must have no effect.

1. Select Node 22: `nvm use 22`.
2. Start the local eval Worker in one terminal: `pnpm eval:worker`.
3. Start the run in a second terminal: `pnpm eval:options --out ../inputs/eval-runs/<name>`.

The default run matches each of the two lists three times. Options: `--runs 1`, `--only trades`, `--room-tokens 1500`. A small room puts a list in parts, so a run can show what the parts do to the answers. The folder gets one line for each list in `results.jsonl`, and the counts of each run in `summary.json`. The counts are right, wrong, missed, and right with no option. A value is "not complete" when the model gave no option and a part of the list has no answer. A wrong suggestion is the worst result, because a person can accept it. Each line also has the waiting time and the cost.

## Run the evaluation of the summary

This evaluation writes the summary of two made-up schemes with GLM 5.3 (slice 13 Task 33). `test/summary-schemes.ts` has the schemes: one of normal size, and one with 1,500 questions and 2,000 rules. A note and a rule of each scheme hold an instruction, which must have no effect.

1. Select Node 22: `nvm use 22`.
2. Start the local eval Worker in one terminal: `pnpm eval:worker`.
3. Start the run in a second terminal: `pnpm eval:summary --out ../inputs/eval-runs/<name>`.

The default run writes each summary one time. Options: `--runs 3`, `--only normal`, `--unit-chars 30000`, `--effort high`. The large scheme has 12 calls or more, so start with `--only normal`. The folder gets one line for each summary in `results.jsonl`. The line has the refused sentences with the reason, the kinds of the decision words, and the sentences with a warning. It has the rules that the model left out. It also has the share of the rules in "Other rules", and each call with its time and cost. It also gets one Markdown file for each summary, with the texts of the items below each sentence. The file lists each warning with its sentence, so that a person can mark it as right or false. Read these files, because no key says if a sentence is true.

## Run the round trip of the build version

This evaluation measures the specification for the build (slice 13 Task 35). It makes the specification of a made-up scheme, builds a scheme from it with GLM 5.3, and compares the two. `test/round-trip-scheme.ts` has the scheme: 43 questions and columns, and 2 tables.

1. Select Node 22: `nvm use 22`.
2. Start the local eval Worker in one terminal: `pnpm eval:worker`.
3. Start the run in a second terminal: `pnpm eval:round-trip --out ../inputs/eval-runs/<name>`.

A run has 6 to 21 model calls. The plan has 1 and the sections have 5. There are at most 5 second calls and at most 10 corrections. A second try after a failure adds a call. The same folder resumes a run. The folder gets `specification.md`, `round-trip.jsonl` with one line for each call, `round-trip-summary.json`, and `round-trip.md` for a person. The report gives the questions found, lost, and changed. It also gives the changed page titles, the questions on another page, and the changes of the order. "What the build says that it did not build" has the words of the model for each section, so compare it with the lost triggers. A missing trigger is in one of two lists. "Triggers that the build lost or changed" has the faults of the build. "Triggers that are not in the file" and the risk groups are not a fault of the build. The default values always show as differences, because the file does not have them. The report does not compare the validators.

## Deploy by copy

The Workers repo (`SchemeServe.CloudFlare.Workers`) deploys this package from `workers/ss-assist-app/`. CircleCI deploys it from `main` only. A deployed Worker name is `api` or `ui`, never `app`. Nic requests each real copy. Do not run the script into the Workers repo without that request.

The package deploys as two Workers (slice 14, Phase 0):

- `ss-assist-api-{env}` from `wrangler.api.toml`, with the entry `src/worker/index.ts`. It has no route. Only this Worker binds `AI` and the JWT records of the Secrets Store.
- `ss-assist-ui-{env}` from `wrangler.toml`, with the entry `src/worker/ui.ts`. It has the `/apps/assist` routes and the assets. It sends each API path to the API Worker through the service binding `API`.

The API Worker must deploy before the UI Worker, because the service binding of the UI Worker needs the API Worker. Today the Workers repo enrolls Assist for dev only. Dev deploys automatically after a merge to `main`. Labs, beta, and live are not enrolled yet. When they are, each one needs an approval in CircleCI.

Before a deployment to labs, beta, or live, check that the Core of that environment has commit `46427ee66` (2026-12-08). With an older Core, Assist can leave out the answer of an optional question that depends on the first row of a table. That Core accepts the quote with no message. The sign of a new Core: the names of the table and multi-page cells in the `:initialise` reply have `_Row#0`, not `_Row0`. That form came with commit `892c59cc9` (2026-11-30), so the sign alone does not prove `46427ee66`.

Check also that the Core has commit `bf9bbe50a` (2026-12-14). Since that commit, Core leaves out a column of a table or a multi-page when the quote type does not show the column. Assist leaves it out too. An older Core still checks such a column in each row, and these things go wrong:

- The older Core refuses the quote when the column is required, is a data lookup, or has a validator that fails. The manual form has no row for the column, so the person cannot answer it there. The review of a submission shows a plain text box, with no options.
- A trigger rule on the column reads the rows in the older Core, but it reads no row in Assist. Assist can then leave out an answer that the older Core uses, with no message. Assist can also ask a question that the older Core does not ask.

The sign of an older Core: the `:initialise` reply has the default of a column that the quote type does not show. Use a set that has such a default. Without one, the reply does not show the age of the Core.

Run the script from this folder with Node 22:

```bash
npm run copy:workers -- <path-to-workers-repo>
# or
bash ../tools/copy-to-workers.sh <path-to-workers-repo>
```

The script does these steps:

1. It refuses the target if it is not the root of a git repository, has uncommitted changes, or has no `workers/` folder. It also refuses a target on `main`, `dev`, `labs`, `beta`, or a detached HEAD. Check out a feature branch in the Workers repo first. `dev`, `labs`, and `beta` are old Cloudflare Builds branches that no longer deploy. It also refuses this repository or a folder in it. It refuses this folder if it has uncommitted or untracked changes, so the copy always matches a commit. It prints the commit that it copies.
2. It copies only the files that git tracks in this folder to `<repo>/workers/ss-assist-app/`, with `rsync --delete`. It leaves out `eval/` and `e2e/`. As a second guard, it leaves out `node_modules/`, `dist/`, `.wrangler/`, `pnpm-lock.yaml`, `.dev.vars*`, `.env*`, and `*.local.*`. It refuses the copy if git does not track `wrangler.toml`, `wrangler.api.toml`, `src/worker/ui.ts`, or `src/worker/index.ts`. It writes nothing outside `workers/ss-assist-app/`. It removes the `gate`, `test:changed`, and `copy:workers` scripts from `package.json`, because the copy has no `tools/`. `tools/copy-files.sh` does this step, and `tools/copy-files.test.mjs` tests it.
3. In the copy, it runs `npx npm@11.6.2 install --package-lock-only` to write `package-lock.json`. The npm that Node 22 bundles (10.9.7) fails on vitest 5.1.0 with `Cannot read properties of null (reading 'edgesOut')`.
4. In the copy, it runs `npm ci`, `npm test`, and `npm run build:dev` with the bundled npm. It leaves out `npm test` if `pnpm gate` passed before for the same content. `build:dev` runs `npm run build`, then bundles both Workers with `wrangler deploy --dry-run`. It deploys nothing.
5. From the Workers repo root, it runs `node --test tests/worker-logs.test.mjs`.
6. It prints `git status --short` for the Workers repo and stops. Nic reviews the diff and commits it in the Workers repo, then opens a PR to `main`. The script never commits, pushes, or switches branches.

If a step fails, or you stop the script, it leaves the copy in place for review. It prints the reset command:

```bash
git -C "<target>" clean -fdx -- workers/ss-assist-app && git -C "<target>" checkout -- workers/ss-assist-app
```

The `checkout` part applies only when the Workers repo already tracks `workers/ss-assist-app/`. Otherwise the script prints only the `clean` part.

### The version in a report

"Report a problem" shows the version of the build. `scripts/build-version.mjs` reads it from git at build time: the last commit that changed this folder, and its time. The text starts with `Workers commit` in the Workers repo, and with `Assist commit` in this repo. A shallow clone does not have the older commits. There, the version can be the commit of the clone itself, also when that commit did not change this folder. Without git, the version is "not known".

### Workers repo changes for the two Workers

The first copy after the split needs these changes in the Workers repo, on the same feature branch as the copy. Nic makes them. The script does not. The line numbers are from `origin/main` at commit `6913619`. The model is Network PoC (`ss-networkpoc-app`), which is also enrolled for dev only and deploys its API Worker before its UI Worker. `ss-workflows-app` uses the same order (`.circleci/WORKER-PIPELINES.md:13-14`).

1. `tests/worker-logs.test.mjs`. The check reads only files named `wrangler.toml`, so today it does not read `wrangler.api.toml`.
   - In `configs()`, change the pattern `/^wrangler\.(toml|jsonc?)$/` to `/^wrangler(?:\.api)?\.(toml|jsonc?)$/`. Do not use a wider pattern. A pattern such as `wrangler.*.toml` also reads `workers/ss-ardenlogs-app/wrangler.ci.toml`.
   - In `invocationLogExceptions`, add `["workers/ss-assist-app/wrangler.api.toml", "the Cookie header carries the ss_access session token"]`. The UI Worker sends the `Cookie` header to the API Worker, so the API Worker also keeps invocation logs off.
2. `infra/scripts/plan-promotions.mjs:19`. Replace the `assist-ui` entry with two entries, in this order:
   - `{key:'assist-api',folder:'ss-assist-app',workflow:'ss-assist-app',job:'assist',component:'api',name:target => target === 'dev' ? 'ss-assist-api-dev' : undefined}`
   - `{key:'assist-ui',folder:'ss-assist-app',workflow:'ss-assist-app',job:'assist',component:'ui',api:'assist-api',name:target => target === 'dev' ? 'ss-assist-ui-dev' : undefined}`

   With `api:'assist-api'`, the generated workflow `ss-assist-app` runs `deploy-assist-ui-dev` only after `deploy-assist-api-dev`. Dev has no approval, as today. Labs, beta, and live stay out, as today.
3. `infra/scripts/deployment-changes.mjs:32`. Add `'assist-api':['workers/ss-assist-app/']` beside `'assist-ui'`. Both Workers come from the same folder, so a change in it deploys both.
4. `.circleci/promote.yml`.
   - Add a check job `assist-api`. It is a copy of the `assist-ui` job (line 87), with the step name "the Assist dev API Worker" and the JUnit path `test-results/assist-api/junit.xml`. `npm run build:dev` already bundles both Workers.
   - In the `deploy-assist` job (line 624), add the parameter `component` (enum `[api, ui]`) and the environment variable `SS_ASSIST_COMPONENT: << parameters.component >>`, as `deploy-networkpoc` does (line 747).
5. `infra/scripts/deploy-assist.mjs`. Deploy the component that `SS_ASSIST_COMPONENT` names. Read and check both configs on each run, as `deploy-networkpoc.mjs` does.
   - API: check that `wrangler.api.toml` has the name `ss-assist-api`, the entry `src/worker/index.ts`, `workers_dev` and `preview_urls` false, and no `assets`. Allow the key `compatibility_flags`, and check that it is exactly `["enable_request_signal"]`. Check that `env.dev` has only `name`, `ai`, `vars`, `ratelimits`, and `secrets_store_secrets`. Check that `ratelimits` has exactly three entries, and that `simple` has the period 60 in each one. `USAGE_RATE_LIMIT` has the `namespace_id` `92880001` and the limit 30. `CHAT_RATE_LIMIT` has `92880011` and the limit 40. `TRANSCRIBE_RATE_LIMIT` has `92880021` and the limit 20. Keep today's checks of logs, `ai`, and the four Secrets Store bindings. Check that `vars` has only `AI_MODEL`, `ARDEN_LOG_DISABLED`, `CHAT_ENABLED`, and `DEPLOYMENT_ENV`. Check that `CHAT_ENABLED` is the same in the two configs. Use the fingerprint key `assist-api`. Deploy with `npx --no-install wrangler deploy -c wrangler.api.toml --env dev`. The API Worker has no route, so do not check routes and do not send the probe.
   - UI: check that `wrangler.toml` has the name `ss-assist-ui` and the entry `src/worker/ui.ts`. Check that `env.dev` has only `name`, `routes`, `services`, and `vars`. Check that `services` is exactly `[{binding:'API',service:'ss-assist-api-dev'}]`, and that `vars` has only `CHAT_ENABLED`, `CLARITY_PROJECT_ID`, and `DEPLOYMENT_ENV`. Keep the checks of the assets and the logs. Refuse the deploy if `ss-assist-api-dev` does not exist. Then run `build:dev` and `deploy:dev`, check the routes, and send the probe, as today. The probe now also proves the service binding: without the API Worker, the UI Worker gives 503, not 401.
6. `infra/scripts/deploy-assist.test.mjs` and `infra/scripts/plan-promotions.test.mjs:87` and `:132-142`. Read both configs. Expect the workflow `ss-assist-app`, the jobs `deploy-assist-api-dev` and `deploy-assist-ui-dev`, and the API job in the requirements of the UI job. Lines 140-141 expect only `dev-up-to-date-assist-ui`. Add `dev-up-to-date-assist-api`.
7. `infra/scripts/deployment-changes.test.mjs:11` and `:25`. Add `assist-api` to the component list on line 11. On line 25, expect `['assist-api','assist-ui']` for `workers/ss-assist-app/src/worker/index.ts`.
8. `infra/scripts/pipeline.test.mjs:258-260`. Check the `component` parameter of `deploy-assist`, `SS_ASSIST_COMPONENT`, and the JUnit path `test-results/assist-api/junit.xml`. Lines 261-264 do the same for Network PoC.
9. `.circleci/README.md:19-21` and `:155`. Name both Workers. The API Worker has no route. The UI Worker serves `/apps/assist`.
10. Run the checks again in the Workers repo root. Step 5 of the copy script runs the logs test before these edits, so it does not prove them.
    - `node --test tests/worker-logs.test.mjs`
    - `node --test infra/scripts/*.test.mjs`, after `npm ci` in `infra/`

After the merge, the workflow name changes from `ss-assist-ui` to `ss-assist-app`. If the named Worker pipelines are on, the dispatcher makes a new definition and keeps the old one (`.circleci/WORKER-PIPELINES.md:9-12`). The first deploy of `ss-assist-api-dev` makes its Worker identity. Then check in the Cloudflare dashboard that `ss-assist-ui-dev` has no Secrets Store binding and no AI binding, and that `ss-assist-api-dev` has no route.

### What else the copy holds

The copy includes the `eval:worker`, `eval:e1`, `eval:e4`, `eval:e5`, `eval:e6`, `eval:submission`, `eval:personal`, `eval:options`, `eval:summary`, and `eval:round-trip` scripts in `package.json`. They do nothing useful in the Workers repo.

The copy includes `scripts/dev.mjs` and `scripts/dev-env.mjs`. They are for local dev only. In the Workers repo, `npm run dev` also looks for the `schemeserve-sandpit` keychain entry. Without that entry, it runs `wrangler dev --local` and the model is not available. A deploy does not use these scripts.
