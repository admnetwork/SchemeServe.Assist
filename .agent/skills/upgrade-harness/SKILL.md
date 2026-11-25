---
name: upgrade-harness
description: Pulls a newer harness release from templateOrigin into this project — safe auto-update for files this project never edited, manual merge for the ones it did, and never a write to CLAUDE.md, harness.config.json or docs/. Use when this install has fallen behind the template it came from. The only skill that writes what it finds upstream.
---

# Upgrade Harness

## Overview

`audit-harness` asks whether the harness still describes *this project*. This skill asks a different question: whether the harness is still the one the *template* ships. Drift and staleness are unrelated problems — a harness can be perfectly in step with its project and two releases behind, and repairing drift will never fetch a new skill.

| | `update-harness` | this skill |
|---|---|---|
| Question | does the harness match this project? | does the harness match the template? |
| Input | `audit-harness.sh`'s findings | a newer checkout of `templateOrigin` |
| Network | never | yes — and the only skill that *writes* what it finds there |
| Blast radius | the file a finding names | any harness-owned file |
| Cadence | whenever a finding fires | rarely, and always deliberately |

**Separate skills on purpose.** Different transport, different blast radius, different cadence. Do not fold either into the other, and do not run this one because an audit reported something — an audit finding is `update-harness`'s.

## When to Use

- This install is behind the template — often because `/harness-audit`'s check 6 just said so — and you want the newer skills, commands or tools.
- A specific upstream fix is wanted and its file is known.
- Someone asks "what would upgrading change?" — the plan is worth reading on its own, and producing it writes nothing.

**When NOT to use:** repairing drift (that is `update-harness`), bootstrapping a fresh install (`/harness-init`), or answering whether the harness is currently accurate (`/harness-audit`).

## The three rules

1. **Never overwrite a file this project edited.** This is the whole safety property. An upgrade copies in files an agent later reads *as instruction*, so the manual-merge path is what keeps a human between upstream prose and a skill the agent will obey. Everything below exists to keep this rule.
2. **Never touch a project-owned file.** `CLAUDE.md`, `.agent/harness.config.json`, anything under `docs/` (invariant 5). The tool does not even enumerate them, so this holds by construction — do not reintroduce them by hand.
3. **Never delete, and never resurrect.** A file absent upstream stays (invariant 6). A file absent locally stays absent. Both directions are reported and neither is acted on without an explicit yes.

## Steps

### 1. Read `templateOrigin`

```bash
jq -r '.templateOrigin' .agent/harness.config.json
```

`null` or absent means this install never recorded where it came from. **Stop and ask** for the URL; write it into the config once the human gives it, so the next upgrade does not ask again. Never guess one — a wrong origin clones somebody else's harness over this one. The value is project-owned and hand-editable, so treat what it says as the answer.

### 2. Clone it, with the transport pinned

`templateOrigin` is a project-owned config value being handed to a network command. `audit-harness`'s check 6 clones it too, to *report* how far behind this install is; this skill is the one that then writes. Pin the transport rather than inheriting whatever the ambient git config allows — and pin it the same way in both places:

```bash
scratch="$(mktemp -d)"
git -c protocol.allow=never \
    -c protocol.https.allow=always \
    -c protocol.ssh.allow=always \
    -c protocol.ext.allow=never \
    clone --depth 1 --quiet "$origin" "$scratch/upstream"
```

Git's own default for `ext::` is already `never`, so this is hardening rather than a hole being closed — but a project can set `protocol.ext.allow=always` in one line of its own config, and the harness would inherit it silently. Pinning means the guarantee does not depend on the ambient configuration being default. Refuse any origin whose scheme is not https or ssh, and say which.

Shallow, because only the tip is needed. Clone into a scratch directory, never into the project.

### 3. Produce the plan

```bash
.agent/tools/upgrade-plan.sh --local . --upstream "$scratch/upstream"
```

Read the tool, not a re-derivation of it — the classification is deterministic and hashing files by hand is not something to attempt in prose. It writes nothing and never touches the network, so running it to *look* is free.

Read `baseline` in the envelope first, because it decides how much the plan can promise:

| `baseline` | What it means | Consequence |
|---|---|---|
| `manifest` | the install shipped `.agent/harness-manifest.json` | every bucket is trustworthy |
| `directory` | an explicit `--baseline` checkout was given | same, and only as good as the checkout named |
| `none` | neither | **nothing can be proved unedited**, so every changed file is in `merge` — and `addsVerified` is `false`, so `add` needs confirming too |

`none` is not a malfunction — it is every install made before the manifest existed, and the tool degrades to the safe side rather than guessing. Say so plainly rather than presenting a wall of merges as if the project had edited everything. Where the install commit is known, a checkout of it turns most of that wall back into `update`:

```bash
git -C "$scratch/upstream" worktree add --detach "$scratch/baseline" <install-commit>
.agent/tools/upgrade-plan.sh --local . --upstream "$scratch/upstream" --baseline "$scratch/baseline"
```

Exit 2 with a staleness message means the **upstream** manifest disagrees with its own tree: the release went out without regenerating it. Stop. Nothing there can serve as a baseline, and the upgrade would report every pristine file as edited. That is the template maintainers' fix (`gen-manifest.sh`), not something to work around here.

### 4. Apply only what is safe, and only after saying what will happen

Print the plan by bucket before writing anything, then:

| Bucket | Action |
|---|---|
| `update` | copy from upstream. Unedited since install and changed upstream, so nothing of this project's is lost. |
| `add` | copy from upstream — **but only when `addsVerified` is `true`.** Where it is `false` (no baseline), an absent-here file cannot be told apart from one bootstrap removed on purpose, so confirm the bucket with the human before applying any of it. Skipping this is how an upgrade reinstates a declined optional skill and a self-removed `harness-init.md`. |
| `keep` | nothing. Edited here, unchanged upstream. |
| `current` | nothing. |
| `merge` | **never copy.** Show the diff, one file at a time, and let a human resolve it. |
| `absent` | **never copy.** Report with the reason the tool gives. |
| `removed` | **never delete.** Report only. |

Copy with the mode preserved — `.agent/tools/` and `.agent/hooks/` ship executable, and a tool copied without its exec bit is a silent failure at the next gate. Commit `update` and `add` together as one commit, so the mechanical half of the upgrade is reviewable apart from any merge.

Do not regenerate `.agent/harness-manifest.json` from the local tree afterwards. Copy the **upstream** manifest in as part of the upgrade: it is the baseline for the *next* upgrade, and it has to describe the release, not this project's copy of it. Regenerating locally would record every merged file as pristine and quietly forfeit the protection in step 5 next time round.

### 5. Hand every `merge` to a human

For each one, show the upstream diff and stop. A three-way merge against the baseline is the useful form where a baseline exists:

```bash
git merge-file -p -L "yours" -L "as installed" -L "upstream" \
  <local> <baseline> <upstream>
```

Never resolve one silently, never pick a side "because upstream is newer", and never batch them into a single approval — each is a file this project deliberately changed. If the human declines one, that is a complete answer: leave it and say it was skipped.

### 6. Report

- Counts per bucket, and the `baseline` the plan ran on.
- Every `merge` and whether it was resolved or skipped.
- Every `absent` and `removed`, with reasons — these are the ones a human most often wants to think about.
- What was committed.
- Anything that needed `jq`, `sha256sum` or `git` and did not have it.

Then run `/harness-audit`. An upgrade brings in files that describe the harness, and whether they are true *of this project* is a separate question this skill never answers.

## Verification

- [ ] `git diff --name-only` shows no change to `CLAUDE.md`, `.agent/harness.config.json` or any `docs/*.md`
- [ ] No file in the `merge` bucket was written without a human resolving it
- [ ] No file in `absent` was re-added, and no file in `removed` was deleted
- [ ] Where `addsVerified` was `false`, the human confirmed the `add` bucket before any of it was applied
- [ ] Copied tools and hooks kept their exec bit
- [ ] The upstream manifest was copied in, not regenerated locally
- [ ] The scratch clone was removed
- [ ] `/harness-audit` run afterwards, and its findings reported separately from this upgrade's

## Red Flags

- Reaching for this skill because an audit reported a finding — that is `update-harness`.
- Writing a file the plan put in `merge`, for any reason.
- Re-adding something from `absent` because "upstream has it" — the reason it is absent is usually that a human declined it.
- Regenerating the manifest locally after applying an upgrade.
- Cloning without pinning the transport, or from an origin the human never stated.
- Reporting a clean upgrade off a plan that exited 2.

## Common Rationalizations

| Rationalization | Reality |
|---|---|
| "Upstream is newer, so upstream wins" | Newer than what this project wrote, not better than it. The merge bucket exists because both changed. |
| "`baseline: none` means the manifest is broken" | It means the install predates the manifest. Expected, and handled — say so instead of alarming the user. |
| "No baseline, but an addition is obviously safe — nothing is there to lose" | There is: the file may be absent because a human declined it. Without a baseline that is indistinguishable from new, which is why `addsVerified` exists. |
| "It's only a skill file, not code" | An agent reads it as instruction and acts on it. That is a wider blast radius than most code. |
| "I'll regenerate the manifest so it's tidy" | That records this project's edits as the release baseline and forfeits every future upgrade's protection. |
| "The whole plan is merges, so the project edited everything" | Far more likely there is no baseline. Check `baseline` before concluding anything about the project. |
