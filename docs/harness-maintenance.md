---
type: Guide
title: Harness Maintenance
description: Why the harness drifts from the project it lives in, what the two tiers of drift mean, and when each one is checked.
tags: [guide, agent, workflow, harness]
timestamp: 2026-08-25T00:00:00Z
---

# Harness Maintenance

The `.agent/` harness describes this project to every agent session: which docs exist, which commands are runnable, which adapter backs each dispatcher. None of that is derived at read time — it is written down. So the project moves and the description stays put, and an agent then acts on a description that is no longer true. That gap is **drift**, and this guide covers what drifts, how drift is classified, and when it is looked for.

For the harness itself — what lives in `.agent/`, and how a task is routed to a skill — see [AI Workflow](/docs/ai-workflow.md).

- [Why the harness drifts](#why-the-harness-drifts)
- [What drifts](#what-drifts)
- [The two tiers](#the-two-tiers)
- [The gating invariant](#the-gating-invariant)
- [Cadence](#cadence)

## Why the harness drifts

Nothing here rots on its own. Drift is always the same shape: an ordinary, correct change to the project leaves a statement about the project unamended somewhere else.

- A doc is added, so `docs/index.md` no longer catalogues every page.
- A doc's `description` is sharpened in its own frontmatter, and the index bullet keeps the old wording — so the catalogue a reader scans and the doc they open disagree.
- A `package.json` script is added, so `CLAUDE.md` → Common Commands no longer names every way to run this project. Worse in the other direction: a script is renamed and Common Commands still documents the old name, which an agent will *run*.
- A skill directory is renamed, so a `.claude/` stub points at an `.agent/` path that is not there.
- An adapter is switched in `harness.config.json` to a backend this install does not ship.
- A doc is moved, so a `/docs/...` cross-link in another doc resolves nowhere.

The cost is specific rather than cosmetic. An agent reads `docs/index.md` before it reads the codebase, and a missing bullet makes a doc effectively non-existent — the convention it holds gets reinvented, differently, in the next PR. That is why drift is worth a gate at all: the harness is *read as authoritative*, so a wrong statement in it is followed rather than noticed.

## What drifts

`.agent/tools/audit-harness.sh` implements the deterministic half. Each check is one class of statement that can fall out of step with the repo:

| Check | The statement it verifies |
|---|---|
| `index-sync` | every `docs/*.md` has exactly one `docs/index.md` bullet, and every bullet points at a file that exists |
| `index-description` | a bullet's description is the doc's own frontmatter `description` |
| `okf-type` | every non-reserved `docs/*.md` with a body carries a non-empty OKF `type` |
| `unsubstituted-token` | no bootstrap placeholder survives in a harness file — checked only once the repo is bootstrapped |
| `adapter-unresolved` | every `adapters.*` value in `harness.config.json` names an adapter file that is on disk |
| `stub-target-missing` | every `.claude/`/`.opencode/` stub's referenced `.agent/` path exists |
| `common-commands` | `CLAUDE.md` → Common Commands and `package.json`'s scripts describe the same set of runnable commands, in both directions |
| `cross-link` | every bundle-relative `/docs/...` link resolves |

`docs/intent/` and `docs/specs/` are excluded throughout: they are workflow *outputs* rather than harness documentation, and `install.sh` prunes them from every install.

Beyond those, the `audit-harness` skill carries the checks that cannot be settled mechanically — among them a Tech Stack row missing a newly-added major dependency, a skeleton doc still unfilled, a detected monorepo fingerprint disagreeing with a configured adapter, a repeated pattern in a diff that probably warrants a doc, a `timestamp` that has not moved since a meaningful change, and a `docs/` subdirectory that is neither indexed nor excluded from installs. Read the skill for the current list rather than working from this one. One check in it, whether this harness is behind the version it was installed from, reports itself *unavailable* rather than passing — this install carries nothing to compare against yet, and a check that quietly does nothing would read as a pass. What makes each of these judgement rather than detection is that the *repair* is prose a human owns: deciding a dependency is "major", or that a repetition is a convention rather than a coincidence, is not a fact the repo states.

## The two tiers

The audit reports in two tiers, and the split is by **whether the repair is mechanical**, not by how serious the finding looks.

**Tier 1** is drift where the repo already states the value a fix needs, so the fix is a rewrite with no decision in it: copy a frontmatter description into a bullet, add the missing bullet, add the `<runner> run <script>` row, restore a file from the commit that last held it. `update-harness` applies these and commits them.

**Tier 2** is drift where fixing it means choosing something the repo does not state. Switching an adapter, writing a doc that does not exist, deciding a dependency earns a Tech Stack row, restoring a file from a version this checkout never had — each has more than one defensible answer, and picking one silently would put a fabricated claim into the file every future session reads. Tier 2 is therefore reported and never written without an explicit yes.

The same check can land in either tier depending on the evidence available, which is the point of classifying repairs rather than checks. A broken cross-link is tier 1 when the target doc is elsewhere under `docs/` or in this branch's history — the repair is a retarget or a restore, and the finding names the path. The same broken link is tier 2 when nothing holds the target, because then writing the missing doc and deleting the link are both reasonable and only a human can choose.

The tool reports the two tiers as **two separate arrays** (`findings` and `tier2Findings`) rather than one array with a `tier` field. That is deliberate: a gate that reads `findings` cannot block on a tier-2 finding by forgetting to filter.

## The gating invariant

**Blocking is a strict subset of auto-fixable.** Only tier 1 blocks a ship, and every tier-1 finding is one `update-harness` can repair unattended. Tier 2 never gates anything.

This exists so that autonomous runs cannot wedge. `/build auto` takes one approval up front and then ships every task in the plan without stopping; a gate that can raise a finding with no available repair would halt that run with nothing for the agent to do but guess or give up. So where a check's sub-case has no mechanical repair, the *finding* is moved to tier 2 or dropped rather than the invariant being reworded — the tool narrows to keep the promise literally true.

Two consequences worth knowing:

- **A repair that fails still blocks, naming why.** Self-healing is not silent healing; an unapplied fix is reported with the finding, the file and the reason, never passed over.
- **A clean audit is a release obligation on the harness, not just a nicety.** For project-owned files a placeholder is repairable from what bootstrap collected. For harness-owned files (`.agent/**`, `.claude/**`) nothing in the project states the value, so the invariant holds only because a correctly released harness ships none — an obligation on whoever releases the harness rather than on any install. It follows that a placeholder whose *unsubstituted* state is normal is a defect rather than a convenience: it can never be told apart from real drift. (Before bootstrap the placeholder check is off entirely, since a placeholder in a freshly installed harness is pending rather than drift.)

## Cadence

Two different cadences, because the two things worth knowing are different.

**Per ship — `/ship` step 2, before the rebase.** Diff-scoped against the merge base with `origin/trunk`, offline, deterministic, and gating. It answers one question: *did this branch introduce drift?* Scoping to the diff is what makes it fair to gate on — a branch is blocked by what it broke, never by drift it inherited. A tier-1 finding is repaired and committed before the rebase, so the repair lands in the PR diff and is reviewed with the change that caused it. Being offline is a hard rule here: a gate must not depend on the network.

**Periodically — `/harness-audit`.** Whole-repo, network permitted, skill-driven, and never gating. It answers the question the gate structurally cannot: *is the harness as a whole still true?* Drift that no single diff introduced — a doc nobody indexed, a skeleton doc still unfilled since bootstrap, a fingerprint that has disagreed with the config for months — is invisible to a diff-scoped check by design, and so is anything needing the network. The triggers it names for itself: after a dependency, script, module, adapter or `docs/` file lands; on whatever periodic sweep this project keeps; and when an agent session followed `CLAUDE.md` and got something wrong — that last one checks whether the file is lying.

The two are not duplicates and neither substitutes for the other: a clean diff-scoped run says nothing about the rest of the harness, and a whole-repo sweep does not gate.

`update-harness` is the write half of both, and never detects on its own. Anything whose fix lands under `docs/` goes through the `update-docs` skill so OKF handling stays in one place — see [Documentation System](/docs/documentation-system.md).
