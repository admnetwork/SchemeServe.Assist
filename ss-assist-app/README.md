# ss-assist-app

The SchemeServe Assist Worker and its UI.

## Local dev

1. Select Node 22: `nvm use 22`.
2. Install the packages: `pnpm install --frozen-lockfile`.
3. Start the servers: `pnpm dev`. This runs `wrangler dev` on `127.0.0.1:8788` and Vite on `localhost:5174`. Set `ASSIST_PORT` or `ASSIST_WORKER_PORT` to use other ports.
4. Open `http://localhost:5174/apps/assist/`. Use `localhost`, not `127.0.0.1`: Core answers 404 to a sign-in from an `Origin` it does not know, and it maps only an `Origin` with `localhost` to a dev site (`SchemeServe.BaseApi/Middleware/OriginHeaderAuthentication.cs:67-74`, and the 404 at `:105-109`).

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

`POST /apps/assist/api/act` takes a JSON body as `application/json`. Another media type gets 415. A body above 10 MiB gets 413. The body has one of three shapes:

- Echo: `{message, sources}`, with no `task`. The route returns a proposal.
- Scheme edit: `{task: "scheme-edit", request, context}`. `context` is the curated question set and the lookup shortlist. The route returns the parsed change, or null with one blocking issue.
- Rules request: `{task: "rules-request", request, context}`. `context` holds only `schemeId`, `insurers` (`id` and `name`), `recordTypes`, `statuses`, and `formNames`. The route returns the parsed view request, or null with one blocking issue. The browser parses it again and runs `checkViewRequest`.

Any other key, at any level, gets 400. A prompt that is too large for the model window gets 413.

In the echo body, each source is a summary with only `name` (no more than 80 characters), `environment`, `path`, `readAt`, `size`, and an optional `fields` list. The browser builds each summary from fixed names and paths and from the field names and counts of a read. It never builds a summary from record values. Any other key gets 400.

## Run E1

E1 measures one change to a question set on GLM 5.3. Spec: `docs/specs/done/slice-1-domain-library.md`, "The run". Nic runs it, or an agent session with Nic's approval. See `docs/model-results.md`.

1. Select Node 22: `nvm use 22`.
2. Start the local eval Worker in one terminal: `pnpm eval:worker`. This runs `wrangler dev --config eval/wrangler.toml --remote --port 8790`. `--remote` needs a Cloudflare login (`npx wrangler login`). If the login has more than one account, set `CLOUDFLARE_ACCOUNT_ID` to the sandpit account. Each call uses the shared rate limit of the account and costs money.
3. Start the run in a second terminal: `pnpm eval:e1`.

The run sends each of the 30 cases for each of five configurations: `tools:strict-off`, `tools:strict-on`, `response_format:strict-off`, `response_format:strict-on`, and `json`. The `strict-off` configurations send `strict: false`. For `response_format`, the GLM 5.3 input schema gives no default for `strict`, so `response_format:strict-off` may differ from the platform default. The runner waits at least 3 s between calls, so 150 calls take about 8 minutes, plus the model time. A 429 adds a wait of 15 s, 30 s, 60 s, or 120 s before each retry.

Options: `--methods json,tools:strict-on` (or a bare method name), `--interval-ms 4000` (3000 or more), `--max-setup-errors 5` (default 3), `--out <folder>`, `--base <url on localhost>`. For example: `pnpm eval:e1 --methods json`.

The results go to `inputs/eval-runs/<YYYY-MM-DD>/` in the repo root:

- `e1.jsonl`: one line for each call result, with the model id, the method, the strict setting, the prompt hash, the duration of the final call and of each attempt, the tokens in and out, the 429 count, and the reply value or the error kind.
- `summary.json`: for each configuration, the four measures with both denominators, the mean and p95 duration, the token totals, the 429 count, and the error counts.

Only a reply value or a `bad-reply` is a model result. `rate-limited`, `unavailable`, `failed`, and `no-binding` are setup or platform errors. The runner records them, and it stops after 3 of them in a row, for example when the login has expired. `summary.json` scores a configuration only when each case has a model result.

Git ignores `inputs/`. Never commit a results file. If a run stops, start `pnpm eval:e1` again with the same folder. It skips each case and configuration that has a model result in `e1.jsonl`, and it calls the others again. Before the first call, it checks that the file has the prompt hash of `eval/prompt.ts`. The eval Worker has no route and no deploy environment. Do not deploy it.

## Run E5

E5 measures one view action from a request in words on the rules view. Spec: `docs/specs/done/slice-3-rules-view.md`, "Requests in words". The cases and the scoring rules are in `eval/e5/README.md`. Nic runs it at the E5 checkpoint of the slice 3 plan.

1. Select Node 22: `nvm use 22`.
2. Start the local eval Worker in one terminal: `pnpm eval:worker`. The same Worker answers E1 at `/e1` and E5 at `/e5`.
3. Start the run in a second terminal: `pnpm eval:e5`.

E5 uses the runner, the configurations, the options, and the line format of E1. It sends the messages of the `rules-request` act task with the `worker` part of `eval/e5/context.json`. The `browser` part never goes to the model. The default run sends the 45 cases for each of four configurations, so 180 calls take about 9 minutes, plus the model time. For the method of the act route only: `pnpm eval:e5 --methods response_format:strict-on`. If `response_format:strict-on` stops the run, start it again with `--methods json`.

The results go to the same folder as E1: `e5.jsonl` holds one line for each call result, and `e5-summary.json` holds, for each configuration, the E5 measures (parsed, valid, kind, fields with both denominators, wrong action, and each group), the mean and p95 duration, the token totals, the 429 count, and the error counts. A second run with the same folder resumes from `e5.jsonl`.

## Run E6

E6 measures a request in words on cases. GLM 5.3 gives the whole `CaseRequest`, and Clef gives the status alone. Spec: `docs/specs/done/slice-4-case-status.md`, "Requests in words". The cases and the scoring rules are in `eval/e6/README.md`. Nic runs it at the E6 checkpoint of the slice 4 plan.

1. Select Node 22: `nvm use 22`.
2. Start the local eval Worker in one terminal: `pnpm eval:worker`. The same Worker answers E6 at `/e6`.
3. Start the run in a second terminal: `pnpm eval:e6`.

E6 uses the runner, the options, and the line format of E1. For a GLM configuration, it sends the messages of the `case-request` act task with the model part of each case context: `today`, `schemeId`, and `caseId`. `environment` and `canWrite` never go to the model. The configuration `clef` sends the request text of each status case to Clef (`@cf/cloudflare/clef`) with the decision of the `case-status` act task. Its line holds the label of Clef's choice as the value, and the confidence. The default run sends the 30 cases for each of the four GLM configurations, then the 12 status cases to Clef, so 132 calls take about 7 minutes, plus the model time. For the act route's method and Clef only: `pnpm eval:e6 --methods response_format:strict-on,clef`. The name `clef` is valid with E6 only.

The results go to the same folder as E1: `e6.jsonl` holds one line for each call result. `e6-summary.json` holds, for each GLM configuration, the checked score (kind and fields), the model score before the check, the refused count, the wrong actions, the status-only score, and each group. For `clef`, it holds the status-only score. It also holds the durations, the token totals, the 429 count, and the error counts. A second run with the same folder resumes from `e6.jsonl`.

## Run E3

E3 measures the mapping of a broker submission (slice 5 Task 9). GLM 5.3 gives the facts and the dispositions of each unit with the messages of the `map-submission` act task. Clef and Clef-flash each propose one option for each misfit and each implicit gate with the decision of the `choose-option` act task. The cases, the scoring rules, and the run steps are in `eval/e3/README.md`. Nic runs it at the E3 checkpoint of the slice 5 plan.

1. Select Node 22: `nvm use 22`.
2. Start the local eval Worker in one terminal: `pnpm eval:worker`. The same Worker answers E3 at `/e3`.
3. Start the run in a second terminal: `pnpm eval:e3`.

## Deploy by copy

The Workers repo (`SchemeServe.CloudFlare.Workers`) deploys this package from `workers/ss-assist-app/`. CircleCI deploys it from `main` only, as the Workers `ss-assist-ui-dev`, `-labs`, `-beta`, and `-live`. A deployed Worker name is `api` or `ui`, never `app`. One Worker serves the UI and the API. Dev deploys automatically after a merge to `main`. Labs, beta, and live each need an approval in CircleCI. Nic requests each real copy. Do not run the script into the Workers repo without that request.

Run the script from this folder with Node 22:

```bash
npm run copy:workers -- <path-to-workers-repo>
# or
bash scripts/copy-to-workers.sh <path-to-workers-repo>
```

The script does these steps:

1. It refuses the target if it is not the root of a git repository, has uncommitted changes, is on `main`, `dev`, `labs`, `beta`, or a detached HEAD, or has no `workers/` folder. Check out a feature branch in the Workers repo first. `dev`, `labs`, and `beta` are old Cloudflare Builds branches that no longer deploy. It also refuses this repository or a folder in it. It refuses this folder if it has uncommitted or untracked changes, so the copy always matches a commit. It prints the commit that it copies.
2. It copies only the files that git tracks in this folder to `<repo>/workers/ss-assist-app/`, with `rsync --delete`. It leaves out `eval/`. As a second guard, it leaves out `node_modules/`, `dist/`, `.wrangler/`, `pnpm-lock.yaml`, `.dev.vars*`, `.env*`, and `*.local.*`. It writes nothing outside `workers/ss-assist-app/`. `scripts/copy-files.sh` does this step, and `scripts/copy-files.test.mjs` tests it.
3. In the copy, it runs `npx npm@11.6.2 install --package-lock-only` to write `package-lock.json`. The npm that Node 22 bundles (10.9.7) fails on vitest 5.1.0 with `Cannot read properties of null (reading 'edgesOut')`.
4. In the copy, it runs `npm ci`, `npm test`, and `npm run build` with the bundled npm.
5. From the Workers repo root, it runs `node --test tests/worker-logs.test.mjs`.
6. It prints `git status --short` for the Workers repo and stops. Nic reviews the diff and commits it in the Workers repo, then opens a PR to `main`. The script never commits, pushes, or switches branches.

If a step fails, or you stop the script, it leaves the copy in place for review. It prints the reset command:

```bash
git -C "<target>" clean -fdx -- workers/ss-assist-app && git -C "<target>" checkout -- workers/ss-assist-app
```

The `checkout` part applies only when the Workers repo already tracks `workers/ss-assist-app/`. Otherwise the script prints only the `clean` part.

The copy includes `scripts/copy-to-workers.sh`, `scripts/copy-files.sh`, and the `copy:workers`, `eval:worker`, `eval:e1`, `eval:e5`, and `eval:e6` scripts in `package.json`, so that `package.json` stays identical. They do nothing useful in the Workers repo.

The copy includes `scripts/dev.mjs` and `scripts/dev-env.mjs`. They are for local dev only. In the Workers repo, `npm run dev` also looks for the `schemeserve-sandpit` keychain entry. Without that entry, it runs `wrangler dev --local` and the model is not available. A deploy does not use these scripts.
