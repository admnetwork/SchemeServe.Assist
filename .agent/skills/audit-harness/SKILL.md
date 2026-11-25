---
name: audit-harness
description: Audits this harness against the repo it lives in and reports drift in two tiers. Use before shipping, on a periodic sweep, or whenever CLAUDE.md, docs/index.md or harness.config.json may have fallen behind the project. Read-only — it never writes.
---

# Audit Harness

## Overview

`/harness-init` runs once and then deletes itself. Nothing else in the harness re-checks its own claims, so three kinds of rot accumulate: the project outgrows `CLAUDE.md` and `docs/index.md`, the skeleton docs that bootstrap deliberately left empty stay empty, and an installed harness falls behind the template it came from. Stale harness context is worse than none — an agent will confidently follow a Tech Stack table describing a stack the project abandoned.

This skill is the **read** half of a read/write pair, exactly as `query-docs` is to `update-docs`. It detects and reports. It never edits a file, never stages, never commits. Repair belongs to `update-harness`.

Two things do the detecting, and the split matters:

| Tier | Detected by | Nature | Applied by |
|---|---|---|---|
| 1 | `.agent/tools/audit-harness.sh`, in its `findings` array | mechanical, no judgement needed | `update-harness`, automatically — with the one exception argued under Ownership below |
| 2 | this skill, by reading the repo — **plus** the tool's own `tier2Findings` array, for the sub-cases it can detect deterministically but cannot repair | judgement calls | nothing, without a human's explicit yes |

Never reimplement a tier-1 check in prose here. Run the tool and interpret its JSON.

**Every finding the tool puts in `findings` has a repair.** That is a property of the tool, not an aspiration: where a check's own sub-case has no repair — nothing in the repo states the value a fix would need — the tool either emits nothing and says so on stderr, or emits the finding into `tier2Findings`. The two arrays are separate rather than one array with a `tier` field to filter on, so that a consumer reading `findings` cannot gate on a tier-2 finding by accident. Never move a finding from one array to the other in your report.

A corollary worth holding onto: a narrowed check going quiet is not the same as a clean repo. Read the tool's stderr, which names every state it declined to report and why.

This skill also **owns the canonical copy of the stack-detection list** that `/harness-init` Step 1 defers to. That command removes itself at its own Step 6 and would otherwise take the knowledge with it, so Step 4 below is where it lives.

## When to Use

- Before shipping, to see what the ship gate will see — run the tool diff-scoped against the merge base and read its output. The gate itself runs the tool directly rather than this skill's report (see the Severity Ladder), so this is a preview and an interpretation, never the gate
- `/harness-audit` — the periodic whole-repo sweep, both tiers
- Directly, after adding a dependency, a script, a module, a build tool, or a file under `docs/`
- After adopting or dropping a ticket tracker, a monorepo tool, or a git workflow
- When an agent session followed `CLAUDE.md` and got something wrong — this checks whether the file is lying

**When NOT to use:**

- To *fix* anything. Use `update-harness`. This skill is read-only.
- To audit the product's own documentation. Whether `docs/` is accurate *about the codebase* is `update-docs`'s concern; this skill only checks harness-level structure — index sync, OKF `type`, cross-links, placeholders.
- Immediately after a clean audit with no intervening change. Re-running on an unchanged tree adds no information.
- To pull changes down from the upstream template. That is `upgrade-harness`, and it needs the network.

## The Severity Ladder

The whole design rests on one invariant:

> **Blocking is a strict subset of auto-fixable.** Every finding that blocks a ship is one `update-harness` can repair by itself. Where that cannot hold, the unrepairable *state* is made unreachable rather than the *finding* relabelled — if it does fire it still blocks, and blocks with the reason named. See Ownership below, the only such case.

The tool holds up its end of that invariant in three distinguishable ways, and knowing which one applies to a check keeps a report honest. It makes the unrepairable state **unreachable** (the placeholder check — see Ownership). It **declines to report** a state whose only fix would be to invent a value the repo does not hold: a `docs/*.md` with no body to classify, a `package.json` that is empty, unparseable or the wrong shape, and a missing Common Commands row whose runner nothing in the repo names. Or it reports the state at **tier 2**, where a fix exists but a human has to choose between two defensible ones. Only the first of the three blocks a ship.

The consequences are all load-bearing:

- **Tier 1 blocks.** It gates `/ship`, and every tier-1 finding is auto-fixable. A tier-1 finding is nearly always two places in the repo disagreeing about a fact both already state, so repairing it needs no information the repo does not already hold. The one exception is argued under Ownership below.
- **Tier 2 never gates anything. Ever.** Not `/ship`, not `/harness-audit`, and specifically not `/build auto` — an autonomous run carrying only tier-2 findings must complete uninterrupted. Report them and move on.
- **A failed auto-fix blocks with a named reason.** Never let a repair fail quietly and let the gate pass. Name the finding, the file, and why the fix did not apply.
- **This skill never relabels a finding.** A state no auto-fix can repair is made unreachable at source, not softened downstream. Unreachable at bootstrap for project-owned files; unreachable at release for harness-owned ones. Relabelling is not even available as an option, because **`/ship`'s gate must run `.agent/tools/audit-harness.sh` directly rather than this skill's report.** Any ship-path check has to honour that constraint, for three reasons: a gate must be deterministic, and a tool's exit status and JSON document are mechanically checkable where an agent's prose reading of them is not; the ship-path check must be diff-scoped and offline, which `--diff <base>` guarantees by construction and which routing through a skill would turn back into a judgement call; and it is what makes this bullet true rather than hopeful — if the gate reads the tool, no tier invented here can change what blocks. This is the rule that keeps the first three honest.

### Ownership decides who must fix it, not what tier it is

Both rows below are **tier 1**, exactly as `.agent/tools/audit-harness.sh` emits them. The tool exempts only files that hold a placeholder *by design* — the `CLAUDE.md` source template, the placeholder config, `harness-init` itself, adapters for backends that were **not** selected, and `docs/intent|specs` workflow outputs. The *selected* adapter is deliberately **not** exempt, because it is the file agents actually read. Ownership changes who can repair a finding; it does not change its tier.

| Ownership | Files | A surviving bootstrap placeholder there means | Tier | Who repairs it |
|---|---|---|---|---|
| Project-owned | `CLAUDE.md`, `.agent/harness.config.json`, `docs/*.md` | this project's bootstrap did not finish | 1, blocking | `update-harness`, substituting the value the config or the interview already holds |
| Harness-owned | `.agent/**`, `.claude/**`, `.opencode/**` | a **template-authoring regression** in the installed harness release | 1, blocking | not *auto*-repairable — ask the human for the value where one exists, otherwise report it upstream |

**Never demote a harness-owned placeholder finding to tier 2, and never omit it.** It is a true positive: the placeholder is literal text an agent reads as instruction. Report it at tier 1, blocking, with the reason named as the failed-auto-fix invariant requires — "this is a defect in the installed harness release, not in your project; report it upstream and upgrade."

The route forward, in order — because "report it upstream" is not on its own an instruction an agent can carry out:

1. **Where a human can supply the value, ask, and apply it only on an explicit yes.** Invariant 7 forbids *inventing* a value, not obtaining one, and the harness's ask-first boundary already governs a write a human has to authorise. The test is whether the bootstrap interview would have collected the value. The live case is exactly this shape: the `API_SPEC_URL_TEMPLATE` placeholder in `.agent/skills/fetch-api-spec/SKILL.md`, whose value the interview's sixth question asks for, so it is obtainable locally and `update-harness` may write it once the human says yes. What no tool may do is derive it unattended.
2. **Otherwise report it upstream** — the template maintainers fix it and the project upgrades. If `.agent/skills/upgrade-harness/SKILL.md` is not present in this install, say so plainly, state that the finding needs an upstream fix, and stop there. Do not improvise a substitute value, and do not drop the finding because the skill that would resolve it is missing.

Why invariant 1 survives a blocking finding no auto-fix can repair unattended: **a correctly released harness ships no harness-owned placeholder that bootstrap does not resolve**, because the template repo's own audit has to come back clean before a release goes out. That obligation sits with the template maintainers, and `TEMPLATE.md` records it under "The release obligation" — which is what makes this a guarantee rather than a convention. The unrepairable state is therefore *unreachable in a correct release*, exactly as the project-owned unrepairable state is unreachable after a completed bootstrap — the same argument, one level up. Project-owned files are written by `/harness-init` Step 4, which substitutes every placeholder before writing them, so a survivor there means the bootstrap genuinely did not finish; "your bootstrap did not finish, here is the placeholder and the file" is actionable. And when the unrepairable harness-owned case does fire — route 2 above — blocking loudly is right: it means the harness itself is broken, and reporting it upstream is an action rather than a wedge.

An earlier version of the script violated this rule outright, and review caught it: it emitted a blocking finding that nothing could repair and that offered no route forward at all. The lesson is that such a state has to be made unreachable — at bootstrap or at release — and not softened in wording, which as noted above cannot change what gates anything.

**The guarantee is about a placeholder's *unsubstituted state*, not its presence — and one harness-owned file does carry a placeholder today.** The `API_SPEC_URL_TEMPLATE` placeholder sits in `.agent/skills/fetch-api-spec/SKILL.md`, an optional skill, and it is legitimate because bootstrap resolves it **unconditionally**: `/harness-init` Step 4.5 substitutes it where `apiSpecFetch` was accepted, and Step 4.4 deletes that skill's whole directory where it was declined. No completed bootstrap therefore leaves it behind, so despite living under `.agent/**` it falls in the bootstrap-resolvable class rather than the template-authoring one the table above describes: a survivor means this project's bootstrap did not finish — one branch or the other did not run — not that the release was wrong.

Contrast the case this rule was written for. `.agent/skills/git-workflow-and-versioning/adapters/plain.md` carried a commit-convention placeholder that `/harness-init` filled in *only* where the interview collected a non-default convention, so every default `plain`-workflow install emitted tier-1 findings for it and invariant 1 rested on that exception. It was closed by removing the placeholder rather than by exempting the file: the adapter names Conventional Commits in prose, and Step 4.6 rewords that sentence instead of substituting a token. **A placeholder whose *unsubstituted* state is the normal case can never be told apart from real drift** — that is the whole test, and it is what makes one of these two fine and the other a defect. Nothing above is softened either way: report a harness-owned placeholder at tier 1 and blocking, and where the fix is template-side it belongs to the template maintainers.

**An un-bootstrapped template repo is not drift.** The tool handles that case via the envelope's `bootstrapped` field. Read the field and trust it — do not second-guess it with a scan of your own.

## The Audit Workflow

### Step 1: Run the tier-1 tool

```bash
.agent/tools/audit-harness.sh                 # whole-repo sweep
.agent/tools/audit-harness.sh --diff <base>   # diff-scoped, offline (the /ship path)
```

JSON on stdout, human-readable diagnostics on stderr. Neither mode ever touches the network.

**Exit status is not a findings count.** The script exits 0 whether or not it found anything — findings are data, not failure. Its own error path is 2: `die()` exits 2 for every fault the tool detects in itself — no `jq` on PATH, an unusable argument or `--diff` base, no git repository in `--diff` mode, or a project directory that is missing or cannot be entered. What a *caller* observes is wider than that, and reading every non-zero status as a tool fault misreads the commonest case: **127** is not the tool exiting at all but the shell reporting there was nothing to run — a half-landed install, where `.agent/tools/audit-harness.sh` is not on disk — and on the `--diff` path `git merge-base` can fail before the tool is invoked, **128** where `origin/trunk` is not there (a shallow or single-branch clone, the CI default) or **1** where there is no common ancestor. Treat any of them as an audit that did not run, not as an audit that passed, and name which one it was.

### Step 2: Read the envelope before the findings

Real output from an un-bootstrapped template repo, trimmed to one finding:

```json
{
  "tool": "audit-harness",
  "schema": 2,
  "gatingTier": 1,
  "mode": "repo",
  "base": null,
  "root": "/abs/path/to/project",
  "bootstrapped": false,
  "config": ".agent/harness-init-placeholder.config.json",
  "findings": [
    {
      "check": "index-description",
      "tier": 1,
      "severity": "error",
      "file": "docs/index.md",
      "line": 16,
      "message": "index description for docs/coding-standards.md does not match its frontmatter description"
    }
  ],
  "tier2Findings": [],
  "summary": {
    "findings": 1,
    "byCheck": { "index-description": 1 },
    "tier2Findings": 0,
    "tier2ByCheck": {}
  }
}
```

**Two arrays, and the difference is the whole point.** `findings` holds tier 1 and only tier 1 — it is the array `/ship`'s gate reads, and `gatingTier` names the tier that gates. (It is deliberately not called `tier`: on a document that can also carry tier-2 findings, a bare `tier: 1` reads as a claim about what the run covered.) `tier2Findings` holds the sub-cases the tool can detect but not repair; a gate has to ask for that array by name, which is what makes "tier 2 never gates anything" true by construction rather than by discipline. `summary.tier2Findings` and `summary.tier2ByCheck` are its counterparts to `summary.findings` and `summary.byCheck`. `schema` is `2` because of those additions: a consumer that read every finding out of `findings` under schema 1 would otherwise silently stop seeing everything that moved out of it.

Three more envelope fields change how the findings should be read:

- **`bootstrapped: false`** — there is no `.agent/harness.config.json`, so the tool fell back to the placeholder config and skipped **the placeholder check, and only that check**. The other seven are unaffected by this field — several skip themselves when their own inputs are absent (no `docs/index.md`, no `package.json` or `CLAUDE.md`, no config of either name), which the tool notes on stderr — and any tier-1 findings they did produce are real and still block. Scope this field's effect to the placeholder question and nothing else: an un-bootstrapped template repo legitimately still holds bootstrap placeholders, so *that* is what gets the one-line report — "bootstrap has not run in this repo" — with no list of the placeholders, no re-scan of your own, and no treating them as drift. Everything else in the report proceeds as normal. Of the tier-2 checks, two are wholly not applicable before bootstrap — Tech Stack rows and fingerprint-versus-adapter both need a real `CLAUDE.md` and a real config. Two more are *partly* so, and the scope matters: the four skeleton docs are unfilled by design and carry a placeholder date until bootstrap fills them, so skip **those four docs only** for the skeleton and stale-timestamp checks. The stale-timestamp check still applies to every other `docs/*.md`, as do the diff-pattern, upstream-version and unclassified-`docs/`-subdirectory checks.
- **`config`** — which config file the run actually read. Every adapter finding is relative to that file, so name it in the report.
- **`mode`** and **`base`** — in `"diff"` mode the findings cover only paths that differ from `base`, plus untracked files. The absence of a finding is then not evidence of repo-wide health. Never call the harness clean off a diff-scoped run.

Each finding in either array carries `check`, `tier` (1 in `findings`, 2 in `tier2Findings`, by construction), `severity`, `file`, `line` (null for a whole-file finding), and `message`. Use `summary.byCheck` and `summary.tier2ByCheck` for the report headline rather than counting by hand.

**Read stderr too, not only the JSON.** Every state the tool declined to report is named there — a doc with no body to classify, a `package.json` that does not parse, undocumented scripts it could not turn into a row because no runner is determinable. Those are not findings, but they are things a human may want to know, and a check that quietly declined must not read as a check that passed.

### Step 3: Interpret the eight checks

The eight checks and the tier-1 findings they emit into `findings`:

| `check` | Fires at tier 1 when | The repair `update-harness` applies |
|---|---|---|
| `index-sync` | a `docs/*.md` has no bullet, has two, or a bullet points at a file that is not there | add, dedupe, or remove the bullet |
| `index-description` | a bullet's description differs from that doc's frontmatter `description` | copy the frontmatter description into the bullet |
| `okf-type` | a non-reserved `docs/*.md` **with a body** has a missing or empty frontmatter `type` | classify it using `update-docs`'s type guide |
| `unsubstituted-token` | a bootstrap placeholder survives in a non-exempt harness file — bootstrapped repos only | substitute the value the config or the interview holds, if the file is project-owned; a harness-owned one is not *auto*-repairable — see Ownership above for its route |
| `adapter-unresolved` | the config is not valid JSON, or an `adapters.*` value's file is missing from disk while **this branch's own history** still holds it | repair the syntax, or restore the file from the commit the finding names |
| `stub-target-missing` | a `.claude/` or `.opencode/` stub references an `.agent/` path that does not exist, **and** that file is elsewhere under `.agent/` or **this branch's own history** holds the path | retarget the stub at the path the finding names, or restore the target from the commit it names |
| `common-commands` | a `package.json` script has no row and the runner is determinable, or Common Commands documents something that is not a script | add the row the finding names, or rephrase prose that reads as a runnable command |
| `cross-link` | a bundle-relative link such as `/docs/x.md` does not resolve, and a linkable doc of that name is elsewhere under `docs/`, or **this branch's own history** holds the path | retarget the link at the path the finding names, or remove it |

Two directions matter for `common-commands`: an undocumented script is untidy, but a documented command that is *not* a script is worse — an agent will run it. Only the first direction needs a runner; the second is unconditional.

#### The sub-cases that are not tier 1, and why

Five checks split by sub-case, because part of what they can detect has no repair. This is the tool honouring "blocking ⊆ auto-fixable" at sub-case granularity; do not report any of these as blocking.

| Check | Sub-case | Where it lands | Why |
|---|---|---|---|
| `okf-type` | the doc has no body — empty, whitespace, or only HTML-comment prompts | **no finding**, stderr only | Classifying a doc means reading what it is about. A doc with nothing after its frontmatter says nothing to read, and any `type` would be invented. A heading or a line of prose *is* a body, and still fires — the shipped skeleton docs are not in this class, since they carry real prose alongside their prompts. |
| `adapter-unresolved` | the file is not on disk and git cannot supply it | **tier 2** | The fixes are to restore a shipped adapter file or to change the config *value* — an adapter switch, already tier 2 and ask-first, because it changes which instructions every future agent session reads. Which one applies is a human's call, so the finding names the adapters that *are* on disk and offers only the repairs its evidence supports: where history is trustworthy and has never held the file, the value names a backend this install does not ship and the offer is the switch; where history cannot be trusted, both restoring the file and switching stay on the table, and the message names what could not be checked. An adapters directory holding no adapter at all is reported as the incomplete install it is, not as a value to switch. |
| `common-commands` | a script has no row and no runner can be determined | **no finding**, stderr only | A row is `<runner> run <name>`, so the runner is part of the repair, and it is read off the repo in three layered signals, never guessed. **(1)** The runner the section's `<runner> run <name>` rows use — those are commands, and rows that disagree settle nothing and stop there rather than letting a later signal propose a runner no row uses. **(2)** Only where there is no such row at all, a runner named anywhere in the section, so a bare `pnpm dev` counts. This *backstops* (1) and never overrules it: a runner in a comment, in a lockfile filename such as `yarn.lock`, inside a hyphenated tool name such as `npm-run-all`, or in a parenthetical aside is not a command and cannot unsettle rows that agree. **(3)** Only where the section names none at all, `packageManager`, then the lockfile. |
| `common-commands` | `package.json` is empty, does not parse, or is the wrong shape (top level not an object, or `scripts` not an object) | **no finding**, stderr only | That is a defect in the *product's* manifest, not harness drift, and the harness must never rewrite the product's manifest to make its own audit pass. The diagnostic says which of those it found. |
| `adapter-unresolved` / `cross-link` / `stub-target-missing` | this checkout's own line never had the file, but a ref's tip or some commit still holds it — another branch, a remote-tracking ref, a tag, a stash, or a commit simplification hides | **tier 2**, the ref or the commit named | The file exists, so the finding says where; but checking out a version this checkout never had is a judgement call, and tier 1 commits its repairs into the shipping branch unattended. |
| `cross-link` | git has no record of the target ever existing, and no doc of that name is under `docs/` | **tier 2** | Writing the missing doc and deleting the link are both defensible, and choosing is a human's call. The on-disk search is scoped to `docs/`: a same-named file in an unrelated package is not the missing doc, and retargeting to it would be worse than leaving the link broken. |
| `stub-target-missing` | neither the `.agent/` tree nor local git history holds the target | **tier 2**, **both** causes named | Two things reach this state and they take the reader to different places: the stub shipped with a typo'd path, or the install landed only half of a skill. Both are harness-side, so the route out is to reinstall the harness or report it upstream, and a human may instead name the intended target. Deleting the stub on no evidence is not an honest repair — it discards a user-facing entry that may be one character from correct — and guessing the path is the fabrication invariant 7 forbids. The on-disk search is scoped to `.agent/`, and its notion of the target's *name* is the distinctive part of the path rather than the bare basename, because two file shapes under `.agent/` repeat their basename across unrelated skills: every skill's file is called `SKILL.md`, and adapters are named for backends rather than skills, so `none.md` sits in five skills today. Both shapes are matched with their owning skill's directory, because answering a stub for one skill with a *different* skill's file is the worst retarget available. `.agent/tools/tests` is excluded for the reason `docs/intent` is — `install.sh` prunes it, so a retarget into it resolves in a harness source repo and breaks in every install. |

Where git is the deciding signal it is always *local* — no remote is ever contacted, and a remote-tracking ref is a local object like any other. Which part of the repository holds the file decides the tier, and that is the whole point of the split:

- **The checked-out branch itself** — `HEAD`, the index, or this branch's history, so a deletion or a rename away from the path counts. There is exactly one last version of the file, restoring it is mechanical, and the finding names the commit. **Tier 1.**
- **Anywhere else in the repository** — a branch nobody merged, a remote-tracking ref, a tag, a stash, or a commit no ref's tip sits on. The file exists somewhere, and the finding says where, but choosing a version this checkout never had is a judgement call, and tier 1 admits only repairs `update-harness` can apply unattended. **Tier 2, naming the ref when a ref's own tip still has the file, and the commit when none does** — a ref is only named where `git checkout <ref> -- <path>` would work, since that is what the finding is telling a human to run. Note that "never had" is not "never merged": a merge can bring a line in and drop the file in the same commit, and the ref is then both merged and worth naming.
- **Nowhere at all.** **Tier 2**, and see the paragraph below on when that silence is worth anything.

Git's **silence** is only evidence where its history can be trusted, and three ordinary states mean it cannot: no repository at all, a repository with no commits yet (a harness installed but not yet committed), and a shallow clone — which is what a CI checkout is by default, and which will report "never seen" about a file deleted a few commits back. In any of those the sub-cases that depend on git report at tier 2, the tool names the reason on stderr, and the finding itself says what it could not establish rather than diagnosing a config error. Read that wording: "git has no record" is a claim the tool makes only where it was actually able to look.

Tier-1 **repair is the `update-harness` skill's job**. This skill names the repair; it does not perform it. If `.agent/skills/update-harness/SKILL.md` is not present in this install, report the repairs that are needed and stop there.

### Step 4: Detect the stack

Read-only. This is the canonical copy of the detection list `/harness-init` Step 1 held. Look for, **in order of how much they narrow things down**:

- `package.json` (`dependencies`, `scripts`, `workspaces`), `pnpm-workspace.yaml` / `nx.json` / `turbo.json` / `lerna.json`
- `pyproject.toml` / `requirements.txt`, `go.mod`, `Cargo.toml`, `*.csproj` / `*.sln`, `Gemfile`, `composer.json`
- A README, if one exists, for a one-line project description

The ordering is the point, not decoration: a `package.json` plus one of the four monorepo files pins the stack down far more than a bare language manifest, which in turn beats a README paragraph. Stop as soon as you know enough to answer Step 5's questions.

Then check specifically for the fingerprint of a SchemeServe-family repo: `nx.json` **and** a `@schemeserve/*` package scope **and** `fnox.toml` **and** `worktrunk` referenced in `mise.toml`.

The fingerprint **sets nothing automatically**. It informs a *guess*, exactly as it did in the bootstrap interview. Here that guess feeds the fingerprint-versus-adapter check below, and the finding is always "the config and the repo disagree, here is the evidence" — never "I changed the adapter".

### Step 5: The seven tier-2 judgement checks

Every one of these is reported and never written. What makes each a judgement call is stated, because that is the reason it cannot be promoted to tier 1.

These seven are *yours* — you detect them by reading the repo. They are not the whole tier-2 list: `tier2Findings` carries the sub-cases the tool decides deterministically, and every one of them belongs in the same tier-2 list in your report. Do not work from a memorised list of them — read the array, and treat any `check` you find there as a tool finding at tier 2. What it can currently hold, so that none of it reads as a surprise:

| `check` | The sub-case |
|---|---|
| `adapter-unresolved` | this checkout never had the adapter file, and a ref's tip or a commit holds it |
| `adapter-unresolved` | the `adapters/` directory holds no adapter file at all — an incomplete install |
| `adapter-unresolved` | trustworthy history has never held the file, so the value names a backend this install does not ship |
| `adapter-unresolved` | the file is absent and history cannot say whether it ever existed |
| `cross-link` | this checkout never had the target, and a ref's tip or a commit holds it |
| `cross-link` | nothing holds the target, and no linkable doc of that name is under `docs/` |
| `stub-target-missing` | this checkout never had the stub's `.agent/` target, and a ref's tip or a commit holds it |
| `stub-target-missing` | nothing holds the target, and no file of that name is elsewhere under `.agent/` |

Never re-derive any of them, and never promote one to the blocking list because it looks mechanical — the tool has already made that call, and it is the tool the gate reads.

**1. A Tech Stack row missing a newly-added major dependency.** Signal: Step 4's direct dependencies versus `CLAUDE.md`'s Tech Stack table. Judgement: "major" is not mechanical — a UI framework, ORM or test runner earns a row, a lint plugin does not — and the row's wording is prose a human owns. Deriving it automatically would mean fabricating a claim the repo does not state.

**2. A skeleton doc still unfilled.** The four docs bootstrap deliberately leaves as skeletons: `docs/testing-patterns.md`, `docs/security-checklist.md`, `docs/performance-checklist.md`, `docs/coding-standards.md`. Signal: the shipped HTML-comment section prompts still sitting in place of content — every `<!-- ... -->` prompt, not only those opening `e.g.`, because some do not and the signal would otherwise miss a genuinely unfilled section. That is the sole signal, because it is the only one present in all four. The "ships mostly empty" note near the top of three of them corroborates the finding where it exists but must not be required as a co-signal: `docs/coding-standards.md` carries no such note — it ships with real stack-agnostic content (principles, rule levels) and seven unfilled stack-specific section prompts. For that one, the finding is that *its stack-specific sections are unfilled*, not that the doc is empty. Report each doc by what is actually missing.

Flag this **unconditionally** — on every run, with no commit-count or elapsed-days threshold. Settled, for three reasons: it is the simplest rule that can be stated; the finding is tier 2, so it gates nothing and the noise costs a line in a report; and both thresholds need a bootstrap anchor this repo does not reliably have. There is no bootstrap-commit marker anywhere for a commit count, and the only candidate date, the config's `generatedAt`, is a project-owned field that a re-bootstrap or a hand-edit moves and that the placeholder config leaves null.

**3. A detected fingerprint disagreeing with a configured adapter.** Signal: Step 4's detection against `adapters.*` in the config the envelope named — `nx.json` plus `@schemeserve/*` present while `buildScaffolding` is `none`, `fnox.toml` present while `ticketTracker` is `none`, `worktrunk` in `mise.toml` while `gitWorkflow` is `plain`. Judgement: a fingerprint is evidence, not a decision. A repo can carry `nx.json` and deliberately not use the module generator. Switching an adapter changes which instructions every future agent session reads, so it needs a human yes.

**4. A pattern in this diff that probably warrants a doc.** Meaningful in diff mode. Signal: a convention repeated across the diff that no `docs/*.md` describes — a new data-access shape, a new error-handling idiom, a test helper reached for three times. Judgement: whether a repetition is a convention or a coincidence is exactly what a human knows and a grep does not. Report it as a suggestion, and hand it to `update-docs` if it is accepted.

**5. Stale `timestamp` versus `git log`.** Signal: for each `docs/*.md`, frontmatter `timestamp` against `git log -1 --format=%cs -- <file>`. Judgement: `timestamp` means "last *meaningful* change" per `update-docs`, so a typo fix or a reflow legitimately leaves it behind. Only someone who read the change can say which it was.

**6. Behind the upstream template.** No longer a stub: `.agent/harness-manifest.json` and the config's `templateOrigin` both exist. Report this check as **unavailable** only where *this install* actually lacks one of them — an install predating the manifest, or a `templateOrigin` still `null` — naming which, and never silently skip it: a check that quietly does nothing reads as a pass, which is the one thing it must not do.

Where both are present, shallow-clone `templateOrigin` with the transport pinned exactly as `upgrade-harness` Step 2 pins it, and read **two** signals. They are not equally useful:

- **The manifest comparison is the answer.** How many harness-owned files differ from upstream, and in which of the buckets — that is what a human can act on. Do not hand-compute it: `.agent/tools/upgrade-plan.sh --local . --upstream <clone>` produces it, offline and read-only, and its `baseline` field says how much the result can be trusted.
- **`harnessVersion` is a label, not evidence.** Nothing bumps it — the release obligation in `TEMPLATE.md` does not, and both sides read `0.1.0` today. So equal versions are **not** evidence of being current, and must never be reported as "up to date". Report the two values and say plainly that the file comparison is what settles it.

Tier 2, so it gates nothing. `/ship` must never run this check — it needs the network, and `/ship`'s audit is offline. Acting on what it finds is `upgrade-harness`'s, on an explicit go-ahead; this check only reports.

**7. A `docs/` subdirectory that is neither indexed nor exempt.** The signal depends on whether this repo is a harness *source* repo, because `install.sh` is never itself copied into a target — it installs `.claude/`, `.opencode/`, `.agent/`, `docs/`, `CLAUDE.md.template`, `.mcp.json.example`, `opencode.json` and `.gitignore`, and nothing else.

- **Harness source repo** (an `install.sh` is present): a `docs/` subdirectory listed neither in `docs/index.md` nor in `install.sh`'s `EXCLUDE_PATHS`. Both horns of the judgement apply.
- **Installed project** (no `install.sh` — the common case): compare against `docs/index.md` and the portable exemption set the tool itself hardcodes, `docs/intent/` and `docs/specs/`. There is no exclusion list here to consult, so drop the install-leak horn and put the remaining question to the human: index it, or is it workflow output? Never flag a project's own `docs/` subdirectory on the grounds that an absent `install.sh` does not mention it.

Judgement, and this is the sharpest in the set: in a source repo such a directory is *either* a workflow-output directory that must be excluded from install *or* a genuine doc section that must be indexed, and guessing wrong either leaks the repo's private specs into every install or hides real documentation from every reader. In an installed project only the second horn is live, but it is still a human's call. Note the framing carefully either way — a file under `docs/intent/` is not itself drift; it is a legitimate working artifact that install prunes. The defect class is an **unclassified** subdirectory, not the existence of a subdirectory.

### Step 6: Report, separately, by tier

- Open with the headline from `summary.byCheck` and `summary.tier2ByCheck`, plus the envelope's `mode` and `bootstrapped`.
- **Tier 1**, as its own list: every finding in `findings`, with its file, line, and the repair that fixes it. Say plainly that these block a ship.
- **Tier 2**, as its own list: every finding in `tier2Findings` *and* every one of Step 5's, with the evidence behind it and the question a human has to answer. Say plainly that these gate nothing.
- Anything the tool declined to report, from stderr, in a line or two: which state, which file, and why no finding was possible. Not a tier — a note, so a narrowed check does not read as a passing one.
- If both lists are empty, say so in one line. Do not pad a clean audit.
- Hand off; never act. Tier 1 goes to `update-harness`; anything whose fix lands under `docs/` goes through `update-docs`; anything needing an upstream fix goes to `upgrade-harness` — or, if that skill is not installed, is reported as needing an upstream fix and stops there.

## Common Rationalizations

| Rationalization | Reality |
|---|---|
| "This placeholder can't be fixed here, so I'll report it as tier 2" | It is tier 1 in the tool's own output, and relabelling it here changes nothing that gates: `/ship`'s gate must run the tool directly. All you would achieve is a report that disagrees with the tool. |
| "I can see what that placeholder should be" | If the value can be read off the repo, this is not a placeholder problem. If it cannot, filling it in is fabrication. |
| "It's only one tier-2 finding, I'll fix it while I'm here" | This skill never writes. Report it, ask, and let `update-harness` apply it. |
| "The tool reports only tier 1, so `findings` is the whole audit" | Not since schema 2. `tier2Findings` is a second array, and skipping it drops real findings from the report. |
| "This tier-2 finding from the tool looks mechanical, I'll list it as blocking" | The tool put it there because its fix is a choice between two defensible repairs. Moving it into the blocking list is the relabelling this design exists to prevent, and it gates nothing either way — `/ship` reads `findings`. |
| "`common-commands` reported nothing, so the manifest and the docs agree" | It may have declined: an unparseable `package.json`, or scripts it could not turn into a row because no runner is determinable. That is on stderr. |
| "The tool found no placeholders, so there are none" | Check `bootstrapped`. When it is false that check was skipped by design. The others ran except any whose own inputs are absent, and the tool names each of those on stderr — read the stderr rather than assuming eight ran. |
| "`bootstrapped` is false, so nothing here counts" | It scopes the placeholder question only. Tier-1 findings from the other checks in an un-bootstrapped repo are real blocking findings. |
| "I'll re-run the audit just to be sure" | A second run on an unchanged tree repeats the first. Re-run after a change, not for reassurance. |
| "`nx.json` is present, so this is an Nx-generator repo" | The fingerprint informs a guess. It has never set an adapter and must not start now. |
| "The skeleton docs have been empty since bootstrap; flagging them again is noise" | It is tier 2 — one line in a report, gating nothing. Empty skeleton docs are the most common form of unpaid bootstrap debt. |
| "The diff run came back clean, so the harness is clean" | Diff mode only looked at paths that changed. Whole-repo health needs a whole-repo run. |
| "The script exited non-zero, so there are findings" | Findings come back at exit 0. Non-zero is an audit that did not run — 2 for a fault the tool detected in itself, 127 for an install with no tool to run, 128 / 1 from a `git merge-base` that failed before it on the `--diff` path, or any other status a fault the tool did not detect exited with. Name which, and report nothing about the harness from a run that did not happen. |

## Red Flags

- Editing, staging, or committing any file during an audit
- Reimplementing a tier-1 check in prose instead of running `.agent/tools/audit-harness.sh`
- Reporting an un-bootstrapped repo's pending placeholders as drift
- Dropping the other checks' tier-1 findings because `bootstrapped` is false
- Demoting or quietly omitting a harness-owned placeholder finding instead of reporting it at tier 1 with the upstream reason
- Flagging a `docs/` subdirectory against an `install.sh` exclusion list in a project that has no `install.sh`
- Reading `findings` and ignoring `tier2Findings`, or moving a finding between the two
- Reporting the tool's JSON without reading its stderr, so a check that declined to report reads as a check that passed
- Letting a tier-2 finding interrupt a `/build auto` run
- A tier-1 finding reported with no repair named
- Fabricating a Tech Stack row, a Common Commands entry, or a skeleton-doc body
- Changing an adapter because a fingerprint matched
- Reading a non-zero exit as "findings exist"
- Any network call in a diff-scoped run — the ship-path check is offline by construction and must stay that way
- Calling the harness clean on the strength of a diff-scoped run
- Merging the two tiers into one severity in the report

## Verification

- [ ] `.agent/tools/audit-harness.sh` was actually run, and its exit status was 0
- [ ] Envelope read first: `mode`, `bootstrapped` and `config` are all reflected in the report
- [ ] Both arrays were read: every `findings` entry in the tier-1 list, every `tier2Findings` entry in the tier-2 list, and nothing moved between them
- [ ] Every tier-1 finding is reported with its file, its line, and the repair that fixes it — at the tier the tool assigned it, never re-tiered here
- [ ] The tool's stderr was read, and anything it declined to report appears in the report as a note
- [ ] Any harness-owned placeholder finding was reported at tier 1, blocking, with the upstream reason named
- [ ] `bootstrapped: false` suppressed only the placeholder report, not the other checks' findings
- [ ] Every tier-2 finding is reported with its evidence and the question it puts to a human
- [ ] Tier 1 and tier 2 are separate lists, never merged into one severity
- [ ] Nothing was written, staged or committed by this skill
- [ ] Whole-repo mode for a periodic sweep; diff mode only when previewing what the ship-path check will see
- [ ] No network call was made in a diff-scoped run
- [ ] The upstream-version check was reported as unavailable rather than silently omitted
