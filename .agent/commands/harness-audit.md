---
description: Whole-repo harness drift sweep — reports tier 1 and tier 2 separately, plus the upstream version check; gates nothing
---

# Audit this harness (`/harness-audit`)

Sweep the whole repo for harness drift and report it in two tiers. This command detects and reports; it writes nothing on its own and blocks nothing.

**Cross-cutting, not a lifecycle phase.** `Define → Plan → Build → Verify → Review → Ship` carries a *feature* from an idea to trunk. This command carries the *harness*, on its own cadence: after a dependency, script, module, adapter or `docs/` file lands; on a periodic sweep; or when an agent session followed `CLAUDE.md` and got something wrong. `/ship`'s step 2 is its single touchpoint on that linear flow. Do not call it a "Maintain phase" — it does not maintain the product, and whether `docs/` is accurate *about the codebase* remains `update-docs`'s concern.

## Against `/ship`'s gate

The two checks are complements, not duplicates. Keep them distinct:

| | `/ship` step 2 | `/harness-audit` |
|---|---|---|
| Scope | the diff against the merge base | the whole repo |
| Network | never | permitted, and only for the upstream check |
| What it runs | `.agent/tools/audit-harness.sh --diff <base>` directly, so the gate is deterministic | the `audit-harness` skill, which runs the tool whole-repo and adds the judgement checks |
| Tiers | gates on `findings` (tier 1); reports `tier2Findings` | reports both, separately |
| Upstream/version check | never — it needs the network | runs it, and is the only place that does |
| A tier-1 finding | blocks the ship until repaired, pre-rebase | is reported, with its repair offered |

## Steps

1. **Sweep the whole repo.** Invoke the `audit-harness` skill (read `.agent/skills/audit-harness/SKILL.md`) and follow it end to end. That skill owns the detection list — every check, both tiers, and the canonical copy of the stack detection that `/harness-init` Step 1 defers to. Never restate it here and never re-derive a check by hand. Its Step 1 runs the tool with no `--diff`, which is what makes this sweep whole-repo:

   ```bash
   .agent/tools/audit-harness.sh
   ```

   Read the envelope — `mode`, `bootstrapped`, `config` — before the findings, and read stderr as well as the JSON: stderr names every state the tool declined to report, and a check that declined must not read as a check that passed. An un-bootstrapped repo's pending placeholders are not drift.

   | Result | Read it as | Do |
   |---|---|---|
   | exit 0 | the audit ran — findings are data, not failure | report both tiers per step 2 |
   | exit 2 | a fault the tool detected in itself: no `jq`, an unknown argument, or a project directory that is missing or cannot be entered | name which, and stop |
   | exit 127 | nothing to run — an install with no `.agent/tools/audit-harness.sh` | name which, and stop |
   | any other non-zero | a fault the tool did not detect — it exits with that command's status | name which, and stop |

   Every non-zero row is an audit that did **not** run, not one that passed — never report a harness clean off a run that did not happen.

2. **Report, separately, by tier.** The tool emits `findings` and `tier2Findings` as two arrays precisely so that a reader cannot conflate them; the report must preserve that split.

   - Open with the headline from `summary.byCheck` and `summary.tier2ByCheck`, plus `mode` and `bootstrapped`.
   - **Tier 1**, its own list: every entry in `findings`, with file, line, and the repair that fixes it. These are what `/ship` would block on — say so, and say that this command does not.
   - **Tier 2**, its own list: every entry in `tier2Findings` *and* every judgement check the skill made bar the upstream one, each with its evidence and the one question a human has to answer. Say plainly that these gate nothing.
   - **The upstream/version check**, on its own line: it is the one check `/ship` must not run, and the only reason this command may touch the network. Tier 2, so it gates nothing here either. Report its result — and where this install cannot run it, report it as *unavailable*, never omit it: a check that quietly does nothing reads as a pass. What it compares, and the exact wording when it is unavailable, are `audit-harness`'s to state and are not restated here.
   - Anything the tool declined to report, from stderr, in a line or two — a note, not a tier.
   - If both lists are empty, say so in one line. Do not pad a clean audit.

3. **Offer the repairs. Hand off; never act.** Both tiers are *offered* here, and neither is applied without being asked for. Tier 1: name the repair, say `update-harness` (read `.agent/skills/update-harness/SKILL.md`) would apply and commit it, and invoke that skill only on the user's **explicit go-ahead** — it writes, so invoking it unasked is this command writing. `/ship` may invoke it unprompted because `/ship` gates; this command does not, so it asks. On trunk that skill reports and stops anyway, since every repair there is a commit. Tier 2: the same, one finding at a time, and an **explicit yes** per finding. No answer is not a yes for either tier — on anything else, stop at the report. Anything whose fix lands under `docs/` goes through the `update-docs` skill rather than being written here, and a skeleton doc is filled only from content a human supplies.

## Invariants

- **This command gates nothing.** Only `/ship`'s diff-scoped step 2 gates, and only on tier 1. A tier-2 finding must never interrupt a `/build auto` run.
- **Tier 1 and tier 2 stay separate lists.** Never merge them into one severity, and never move a finding between them — the tool has already made that call, and it is the tool the gate reads.
- **Never fabricate.** A Tech Stack row, a Common Commands entry or a doc body that cannot be read off the repo is not written. A check that cannot run is reported as unavailable, never omitted.
- **Never re-derive a check in this file.** `audit-harness` owns the detection list; a second copy here is the drift this feature exists to prevent.
