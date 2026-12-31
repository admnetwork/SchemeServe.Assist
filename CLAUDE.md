# SchemeServe Assist

## Conversational Style

- Read `.agent/skills/asd-ste100/SKILL.md` before your first response. Apply it to all English prose you send or save.
- Keep answers short and concise
- No emojis in commits, issues, PR comments, or code
- No fluff or cheerful filler text (e.g., "Thanks @user" not "Thanks so much @user!")
- Technical prose only, be direct
- When the user asks a question, answer it first before making edits or running implementation commands.
- When responding to user feedback or an analysis, explicitly say whether you agree or disagree before saying what you changed.


## Mandatory Preflight

Before answering, planning, interviewing, or editing anything in this repo:

1. Read `.agent/skills/INDEX.md`.
2. If the task matches a listed skill trigger, read that skill's `SKILL.md`.
3. State which repo skill is being used, or state that no repo skill applies.

- **Documentation**: invoke the `query-docs` skill when the task involves implementing patterns, using shared utilities, or reviewing code against project conventions — do not load docs during preflight.


## Project Overview

SchemeServe Assist is a human-in-the-loop assistant for SchemeServe.
It replaces the `ss-intent-assistant` experiment.
A person describes the work. The tool proposes scheme and case changes. Only the person's Confirm applies them.

Every workflow is the same loop:

1. **Load.** Read the data that gives context. Use plain SchemeServe API calls.
2. **Act.** Transform the data with code. Call a model only when code cannot do the task.
3. **Apply.** Show the exact change. Write it only after the person confirms.

First release:

- Scheme builds: question set, rating, rules, endorsements, documents, and scheme copy between environments.
- Underwriter tools: one view of all rules of a scheme with checks, a rule test on a case, and management of a panel of insurers.
- Cases: new business, adjustment, renewal, and status changes.
- Submission ingestion: attach a broker submission to a case and map it to answers.
- Synthetic submissions and voice input.

Claims are parked. Payments are slice 16 (`docs/specs/idea/slice-16-payments.md`).

`docs/rewrite-brief.md` holds the decisions, the designs to carry over, and the slice order. Read it before architectural work.

Layout (no application code exists yet):

- `ss-assist-app/` - the Worker package. Its layout matches `workers/ss-assist-app` in the Workers repo, so deployment is a plain copy.
- `tools/` - repo tools, outside the package. It holds the gate, `test:changed`, and the copy to the Workers repo.
- `docs/` - project docs. `docs/specs/` holds specs and plans. They are the record. The `favro-local` tracker adapter mirrors them to Favro cards under Sch-9288 on the NB - Assist board.
- `design/` - Claude Design briefs and handoffs.
- `inputs/` - local source material. Git ignores it. Read `inputs/README.md` before you use it.

Sibling repositories sit beside this one. `../SchemeServe.Home/AGENTS.md` lists each one and what to read first.

- `../SchemeServe.Core` - the API source. Read it to answer contract questions.
- `../SchemeServe.CloudFlare.Workers` - the deploy target for the standalone app. Read `workers/AGENTS.md` first.
- `../SchemeServe.Frontend.Mono` - the deploy target for the embedded remote. Read its `AGENTS.md` first.
- `../ss-intent-assistant` - the experiment. Use it as a read-only reference.


## Tech Stack

| Concern | Choice |
|---------|--------|
| Runtime | Cloudflare Workers. One package deploys as two Workers. `ss-assist-ui-{env}` (`wrangler.toml`) serves the standalone UI at `/apps/assist/*` and sends the API paths to `ss-assist-api-{env}` through the service binding `API`. `ss-assist-api-{env}` (`wrangler.api.toml`) has no route. Only the API Worker binds the signing keys and `AI`. |
| Package | pnpm in this repo. The copy to the Workers repo converts to npm with a committed `package-lock.json`. Otherwise Workers repo conventions: `wrangler.toml` for the UI Worker and `wrangler.api.toml` for the API Worker, environments `dev`, `labs`, `beta`, `live`. |
| Language | TypeScript |
| UI | React with Vite, standalone first. A federated remote in the Mono repo comes later and calls the same API. |
| Model | Cloudflare Workers AI through `env.AI`, behind one adapter. Claude through Azure Foundry is a possible later addition. |
| Tests | vitest |
| Backend | SchemeServe API. Writes on dev, labs, beta, and live. Local dev never writes to live. |
| Deploy | Copy `ss-assist-app/` into a feature branch of the Workers repo. After the PR merges to `main`, CircleCI deploys dev automatically. The Workers repo enrolls dev only for now. When labs, beta, and live are enrolled, each one needs an approval in CircleCI. The deployed Workers are `ss-assist-api-{env}` and `ss-assist-ui-{env}`. The API Worker deploys first. `ss-assist-app/README.md` lists the Workers repo changes for the two Workers. |


## Common Commands

```bash
# Run each command from ss-assist-app/. Wrangler and vitest need Node 22.
# Run `nvm use 22` first. Do not pin the Node version in a file.
# nvm is nvm.fish. From a zsh or bash shell, wrap the command:
#   fish -c 'nvm use 22 >/dev/null; and pnpm test'
# Tests for a task or a branch: pnpm test:changed, then pnpm typecheck in the queue. Do not run the full suite, the build,
# or e2e for each task. This rule replaces "full test suite" in the harness commands and skills. See docs/testing-patterns.md.
# Other sessions share this machine. Run pnpm typecheck, pnpm test, pnpm build, pnpm e2e, build:dev, and copy:workers in
# the queue, from the repo root or with the path to the tool. test:changed needs no queue. gate joins the queue by itself.
#   .agent/tools/run-heavy.sh --status                                  # who runs now, and is there room
#   ../.agent/tools/run-heavy.sh -- fish -c 'nvm use 22 >/dev/null; and pnpm test'
# Exit code 75 means that the command did not run.
pnpm install --frozen-lockfile   # install from the lockfile
pnpm dev                         # wrangler dev and vite: http://localhost:5174/apps/assist/
                                 # ASSIST_PORT (vite, 5174) and ASSIST_WORKER_PORT (wrangler, 8788) set other ports
pnpm build                       # tsc --noEmit, then vite build
pnpm test:changed                # the unit tests that the changes since main can reach. Exit 3 or 75: no test ran
pnpm gate                        # build, all unit tests, and e2e, once for each commit of main
pnpm test                        # vitest run, offline
pnpm typecheck                   # tsc --noEmit
npx wrangler deploy --env dev --dry-run   # check the UI Worker config without a deploy
npx wrangler deploy -c wrangler.api.toml --env dev --dry-run   # check the API Worker config without a deploy
pnpm run build:dev               # pnpm build, then both dry runs
pnpm copy:workers <path-to-workers-repo>  # deploy by copy. Run it only when Nic requests a copy.
```


## Key Coding Rules

Product rules:

- The browser makes every SchemeServe call. The Worker never calls SchemeServe, with one exception: the API Worker posts usage events to `POST /logs/sink` of its own environment (Nic, 2026-12-23, on the CTO's steer). It is the same delivery as `workers/api-framework` in the Workers repo. The only code for it is `src/worker/usage/arden-sink.ts`.
- The Worker may verify the `ss_access` session to check access. It never stores the token and never forwards it.
- The tool's own login keeps its token in browser memory only. The Worker never receives that token.
- Only the person's Confirm causes a business write. A typed "yes" never confirms.
- Every write uses the signed-in user's own token. Do not use a shared service credential. The one exception is the System JWT that the API Worker signs for each usage event. It has the sink permission only, and it never does a business read or write.
- Writes go to dev, labs, beta, or live. The deployment to an environment is the gate (Nic, 2026-12-23). Only local dev blocks writes to live. Older specs that say live is read-only are out of date on this point.
- Send no request to an unknown API base. A failed operation never falls back to another environment.
- Do not persist case or client data.
- Before and after values come from the record, never from model text.
- Validate every proposal before the UI shows it as ready.
- Only `Administrators` and `AdmSuperUsers` may open Assist. The Worker checks this on the server.
- Keep job and ledger state in browser storage. It holds ids and scheme configuration, never case or client data.
- Support two sign-in modes: the `ss_access` session under a SchemeServe hostname, and the tool's own login with an environment choice elsewhere.

Model rules:

- Use Workers AI through `env.AI` only. Keep all model calls behind one adapter.
- Every model call streams. A call that does not stream gives no byte until its end, and Workers AI stopped such calls after about 235 s.
- Do not cap output tokens, reasoning, or effort below what the model supports. Only platform limits apply. The first exception is `extract-facts` and `map-submission`: they run at effort `high` on GLM 5.3 (Nic, 2026-12-26), because `max` gives the same quality with about 5 times more waiting time and about 4 times more cost (`docs/model-results.md`). The three steps that read a specification also run at `high` (Nic, 2026-12-26): `build-sections`, `build-checklist`, and `build-suggest`.
- Build a curated context with code and API calls first. Do not send data the task does not need. In the chat of slice 13, the person chooses the sources (Nic, 2026-12-24). The chat sends only those sources and the results of its own reads.
- Slice large jobs into units and check coverage of every unit. Never truncate silently.
- Fake the AI binding in tests. Tests run offline.

Agent session rules:

- Do not call the SchemeServe APIs from an agent session, with one exception: `ss-query run` in `../ss-query` (GET only, output kept in a quarantine). Nic approves each run with `ss-query approve` before an agent reads its output. Never run `ss-query approve` or `ss-query token`, and never read the quarantine. Otherwise Nic runs the call and saves the result in `inputs/`.
- Use ss-query only for data that Nic approved for agent use: the cases tagged Heron and the other cases he names.
- For database questions, draft a read-only query and state what it must prove. Nic runs it.
- Answer API contract questions from `../SchemeServe.Core`. Cite the file and line.
- Do not edit a sibling repository unless the task is a deployment copy that Nic requested.
- Carry over designs from the experiment, not code. Build each check from Core's contract or a named underwriter convention.
- Do not copy a guard unless its reason still applies.
- Never read, print, or store a secret. Keep credential files out of the repo.

Data rules:

- Never commit a file from `inputs/`.
- Do not copy personal data from `inputs/` into docs, tests, fixtures, prompts, or commit messages. Describe the field kinds, or write a synthetic example.
- Write derived knowledge in `docs/` in our own words.
- The two Acturis workbooks are approved as test fixtures. Copy them into the package's fixtures when a test needs them.
- The real broker presentations in `inputs/DataIngestionExamples/` are never committed. A fixture made from one must have every identifying feature removed first.

Working rules:

- Nic tests in the UI early and often. End each slice with a feature that he can use in the UI.

Git rules:

- Use Conventional Commits. Do not use emojis. Do not add a `Co-Authored-By` trailer.
- The trunk is `main`, on `origin` (GitHub). There are no PRs.
- Each session decides when its own work goes to `main` (Nic, 2026-12-31). Do not ask Nic for a yes to a merge, a push, a full run, or a rebuild of the primary checkout. The work must have a review with no open Required finding, and the full gate must pass. Share one full run with the other sessions. Follow "Land a branch on main" in `.agent/skills/laptop/SKILL.md`.
- This works here because Nic tests on `main` in the primary checkout, and because a deployment is a separate step that Nic requests. It is not permission to deploy, to run `pnpm copy:workers`, or to push to another repo.
- Ask Nic the questions that only Nic can answer: what Assist must do, and what only Nic can see or test.


## Harness Configuration

See `.agent/harness.config.json` for active adapters (ticket tracker, build scaffolding, git workflow) and optional skills. Switching a backend later is a one-line edit to that file — no need to re-run `/harness-init`. See `.agent/adapters-readme.md` for how the adapter mechanism works. The same lifecycle works in opencode: commands load via `.opencode/commands/`, skills via the `.claude/skills/` stubs opencode reads natively, and the bash guards via `opencode.json` plus the `.opencode/plugins/` bridge.

Run `/harness-audit` when this file, `docs/index.md` or `.agent/harness.config.json` may have fallen behind the project — it sweeps the whole repo for harness drift and reports both tiers. `/ship` already gates on the diff-scoped tier-1 subset, so the periodic sweep is for what a single diff cannot see. See `docs/harness-maintenance.md` for what drifts and why the tiers split where they do.

The harness is installed from the template without changes. Do not add harness features here. Make a harness change in `../claude-code-harness-template`, then run `upgrade-harness` here. Ideas for the harness go in `../claude-code-harness-template/docs/intent/`.

One exception (Nic, 2026-12-31): the skill `laptop` is local to this repo. It runs a heavy command, such as the full gate, on Nic's second machine. Read `.agent/skills/laptop/SKILL.md` before a full gate. Do not move it to the template, and do not remove it as drift. Its host and paths stay in a file outside the repo.

Favro tracking:

- The ticket tracker is `favro-local`. The local specs and plans are the record. `.agent/tools/favro.py` mirrors them to Favro. The `favro` object in `.agent/harness.config.json` holds the settings. The credentials are in KDE Wallet under the `arden` namespace, the same entries that the Arden CLI uses.
- `docs/favro-map.json` records the card of each spec, task, slice, and Core request. Commit it with the doc change that changed it.
- A slice spec nests under its slice card: `python3 .agent/tools/favro.py sync <spec> --parent slice:<n> --apply`. A plan nests its tasks under its spec card. Each plan sets `cardLabel: S<n>` in its frontmatter.
- `tools/favro_sync.py` creates the slice cards, and the Core request cards under Sch-9443, grouped by Core service. Run it after a change to the slice order or to `docs/core-issues/`.
