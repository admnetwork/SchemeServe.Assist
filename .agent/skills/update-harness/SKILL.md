---
name: update-harness
description: Repairs the harness drift an audit found — applies and commits tier-1 fixes, reports tier 2 and writes it only on an explicit yes. Use when audit-harness or /ship's gate reports a tier-1 finding, or when a human has approved a tier-2 change. The write half of the pair; it never detects on its own.
---

# Update Harness

## Overview

`audit-harness` detects harness drift and never writes. This skill is the **write** half of that pair, exactly as `update-docs` is to `query-docs`. It does not detect: it consumes `.agent/tools/audit-harness.sh`'s JSON and applies what may legitimately be applied.

| Tier | Where the findings come from | What this skill does |
|---|---|---|
| 1 | the tool's `findings` array, deterministically | apply, verify, and commit into the current branch — one commit |
| 2 | the tool's `tier2Findings` array, plus `audit-harness`'s judgement checks | report, ask, and write only on an explicit yes — in a separate commit |

**Every finding in `findings` has a repair.** That is a property of the tool as of schema 2, not an aspiration: where a sub-case had no repair, the tool now either emits nothing and says so on stderr, or emits into `tier2Findings`. So this skill has far fewer places to block than a reading of the checks would suggest — do not invent a block branch for a state the tool no longer reports.

Three rules govern every write below and none of them is negotiable:

- **A repair is legitimate only when its value can be read off the repo.** A tier-1 finding is almost always two places disagreeing about a fact one of them already states, which is why it is repairable at all. Where the fact is stated nowhere, the tool has already declined to report it or sent it to tier 2 — see the source-of-truth column in Step 3, and never invent the value.
- **A failed auto-fix blocks, with the reason named.** If a repair does not apply, or if it introduces a finding in a file you wrote to, stop and say which finding, which file, and why. Never let a repair fail quietly and let the gate pass.
- **Anything whose fix lands under `docs/` goes through `update-docs`.** Do not reimplement OKF handling — not the index bullet format, not the type guide, not the frontmatter rules.

**A narrowed check going quiet is not a clean repo.** The tool names every state it declined to report, and why, on stderr. Read it, and carry those states into the report as notes.

`.agent/skills/audit-harness/SKILL.md` is the reference for what each finding means, which sub-cases land at which tier, and what ownership implies. Read it rather than assuming; this skill states the repair, not the detection.

## When to Use

- `audit-harness` or `/harness-audit` reported tier-1 findings
- `/ship`'s drift gate is blocking on a tier-1 finding — repair and commit before the rebase, so the fix lands in the PR diff
- A human has answered yes to a specific tier-2 question and it needs applying
- A bootstrap that did not finish left placeholders in project-owned files

**When NOT to use:**

- To find drift. That is `audit-harness`. Never derive findings by reading files yourself.
- To apply a tier-2 change nobody confirmed, or one confirmed only by silence. No answer is not a yes.
- To pull changes down from the upstream template. That is `upgrade-harness`, and it needs the network.
- To document the product. Adding or editing a doc on its own merits is `update-docs` directly.
- On trunk. Every repair here is a commit; if `HEAD` is the default branch, report the repairs and stop.

## The Repair Workflow

### Step 1: Get the findings — never re-derive them

```bash
.agent/tools/audit-harness.sh                 # whole-repo sweep
.agent/tools/audit-harness.sh --diff <base>   # diff-scoped, offline (the /ship path)
```

The tool's JSON is the only admissible input. A prose report from `audit-harness` is a pointer to it, not a substitute: reuse that report only if it was produced in this session from a run whose envelope it names and the tree has not changed since. Otherwise run the tool yourself, in the mode the caller is in — `--diff <base>` when invoked from the ship path, whole-repo otherwise.

Keep stderr, not just stdout, and keep the JSON itself — Step 5 compares against it finding by finding. Redirect them apart rather than discarding either.

Exit status is not a findings count. The tool's own error path is 2 — `die()` exits 2 for every fault it detects in itself — but a caller sees wider than that: **127** where the install has no `.agent/tools/audit-harness.sh` to run at all, and on the `--diff` path **128** (no `origin/trunk`) or **1** (no common ancestor) from a `git merge-base` that failed before the tool was invoked. Every non-zero status is an audit that did not run, whichever of them it is. Name which, and repair nothing on the strength of a run that did not happen.

### Step 2: Read the envelope before writing anything

The envelope constrains what you may write, not just how to read the report:

| Field | What it constrains |
|---|---|
| `schema` | `2` is what this skill is written against — two finding arrays, `gatingTier` in place of a document-wide `tier`. On anything else, stop and say so rather than guessing at a shape. |
| `findings` / `tier2Findings` | Repair out of `findings` only. `tier2Findings` is Step 7's, and moving a finding between the arrays is the one thing neither skill may do. |
| `mode` / `base` | In `diff` mode, repair only findings the run reported. Do not widen to a whole-repo sweep and repair the surplus — that puts unrelated changes into the shipping PR's diff. In `repo` mode the whole tree is in scope. |
| `bootstrapped` | `false` scopes **the placeholder question and nothing else**. The token check was skipped, so no `unsubstituted-token` finding can appear; do not go looking for placeholders yourself and do not substitute any. They are pending bootstrap, and substituting them destroys template state. Every other check ran, and its findings are repaired normally. |
| `config` | Which config file the run read. Every adapter repair is relative to *that* file — name it in the commit body. If it is `.agent/harness-init-placeholder.config.json`, editing it is editing template state: correct in a harness source repo — one with an `install.sh`, since install never copies itself into a target — and in an installed project a sign that bootstrap never ran, which is what to report instead of writing. |
| `root` | Every `file` path in a finding is relative to it. Repair there, not in a copy. |

One consequence of `diff` mode is easy to miss, and Step 5 depends on knowing it up front: the tool's scope test passes *every* path a finding depends on — the doc **and** `docs/index.md`, the stub **and** its target — so a change to either side surfaces the drift. Editing `docs/index.md` therefore pulls every `docs/*.md` into index-check scope, and pre-existing drift the first run never mentioned appears on the second. Those are findings the gate will see, so repair them in the same pass rather than leaving the gate to fail. That is not licence to widen the mode — the scope grows only as your own repairs grow it.

### Step 3: Repair tier 1, check by check

`audit-harness`'s Step 3 table is the single statement of what each check fires on and what repair it names; read it there rather than here, so the two cannot drift. What this skill adds is where the repair's value is read from, and who performs the write:

| `check` | Source of truth for the repair | Via |
|---|---|---|
| `index-sync` | the doc's own frontmatter `title` and `description`; `git log --follow` for a rename | `update-docs` |
| `index-description` | the doc's frontmatter, always — never the reverse direction | `update-docs` |
| `okf-type` | the doc's own body, against `update-docs`'s four-type guide | `update-docs` |
| `unsubstituted-token` | the config the envelope named, or the value the interview holds | Step 4 |
| `adapter-unresolved` | `jq` for a syntax fault; the commit the finding itself names, for a restore | direct |
| `stub-target-missing` | the path or the commit the finding itself names; the config's `optionalSkills` and `.agent/skills/INDEX.md`, for a stub left behind by a declined optional skill | direct |
| `common-commands` | the row text the finding itself names; `package.json`'s `scripts` keys for the other direction | direct |
| `cross-link` | the path the finding itself names | `update-docs` when the link is in a `docs/*.md`, direct otherwise |

Note the pattern in the last four: **where a repair needs a fact the check itself had to establish, the finding's own message carries it** — `adapter-unresolved` names the commit to restore from, `common-commands` the row to add, `cross-link` the path to retarget at, and `stub-target-missing` either the `.agent/` path that holds the target or the commit that last did. Take it from the message rather than re-deriving it, and if one of those four does not name its fact, stop rather than going looking for it. All four run the same evidence ladder — disk, then this branch's history, then anything further out — and the further-out rungs are in `tier2Findings`, so a tier-1 finding from any of them always names its fact.

**Two things before your first write to each file — including any file a widened scope adds later, which the pass cannot know about up front.**

**Check the file carries nobody else's work.** `/ship` and `/build` both require a clean tree before they start (`ship.md`'s preconditions, `build.md`'s clean-baseline step), so on those paths every change in a file you repair is your own and staging it by path is exact. That guarantee does not travel to a direct invocation. So for each file you are about to repair, run `git status --porcelain -- <path>`: if it is already dirty, this pass is outside the guarantee its entry points provide. **Block and report** — name the file, say the caller has uncommitted changes in it, and ask for a commit or a stash, exactly as `/ship` and `/build` do. Do not repair it, and do not try to separate your hunks from theirs afterwards.

**Snapshot the file.** Step 5's attribution and its revert both need to know what the file looked like when this pass began, and the index is not a reliable answer to that. The precondition above makes it *usually* right — but it depends on that check having been run, and it goes blind exactly where a repair restores a file, because `git checkout <commit> -- <path>` writes the index as well as the working tree, so `git diff` then reports nothing for a file this pass plainly wrote. A snapshot depends on neither. Create one scratch directory per pass and keep it for the whole pass — every later step's baseline paths are relative to it:

```bash
SCRATCH="$(mktemp -d)"                                    # once, at the start of the pass
mkdir -p "$SCRATCH/pre/docs"
cat docs/index.md > "$SCRATCH/pre/docs/index.md"          # before the first write to it
```

That snapshot is the baseline for Step 5's hunk test and the only thing you ever revert to. Copy with redirection rather than `cp`: an interactive `cp` alias stalls an unattended run on an overwrite prompt, and `-f` does not suppress it — `-i` and `-f` are independent flags, not opposites.

**Delegating to `update-docs`** means invoking that skill and following its rules for the write — Step 5's bullet format `* [Title](filename.md) - description`, the type guide, the frontmatter reference. It is not a formality: the index bullet format and the OKF rules live there, and a second copy of them here would drift.

Sub-cases worth stating, because the repair is not a single move:

- **`index-sync`, bullet pointing at a file that is not there.** If `git log --follow` shows the doc renamed, retarget the bullet at the new filename and take its description from that doc's frontmatter — the better repair, because it keeps the entry. Otherwise remove the bullet, which is the repair `audit-harness` names and is always available: a bullet pointing at nothing is broken whatever the history says.
- **`index-sync`, duplicate bullets.** Delete the duplicate; if the two disagree, do not pick one — rewrite the survivor from the doc's frontmatter, which is what `index-description` would demand next anyway.
- **`adapter-unresolved`, config not valid JSON.** This one finding stands in for the whole check, because nothing else could be read. Repair the *syntax only* — a trailing comma, an unclosed brace — using `jq .` to locate the fault and `git show HEAD:<config>` for the last version that parsed. Never rewrite a value while you are in there: a value change is an adapter switch, which is tier 2.
- **`adapter-unresolved`, adapter file missing while history holds it.** The tier-1 form of this finding fires only when *this checkout's* history still has the file, and it names the commit. Restore exactly that: `git checkout <commit-the-finding-names> -- <path>`. Every other shape of this check — this checkout's own line never had it while something else in the repository does, the `adapters/` directory holds nothing at all, trustworthy history never held it, history cannot say — is in `tier2Findings` now, so it never reaches this step. Do not restore a version this checkout never had on your own initiative, whether the finding names a ref or a commit and whether or not that ref is merged; that is Step 7's ask.
- **`stub-target-missing`.** Three branches, in order. The tool has already done the looking, so the finding names either the `.agent/` path that holds the target or the commit that last did:
  1. **The finding names another `.agent/` path.** The target moved. **Fix the stub's path** to the path the message names. Take it from the message rather than searching yourself: the tool's search is scoped to `.agent/`, it identifies a `SKILL.md` or an `adapters/` file by its owning skill's directory rather than by its basename, and it skips `.agent/tools/tests`, which `install.sh` prunes — a wider search of your own would either duplicate that or overrule its scoping.
  2. **The finding names a commit, and the target belonged to a declined optional skill.** `/harness-init` Step 4.4 strips a declined optional skill's whole footprint together — the `.agent/skills/<name>/` directory, the `.claude/` stub, the `INDEX.md` row — so a surviving stub is the leftover of a removal that only got part-way, and **deleting the orphaned stub** finishes it. Three facts in the repo have to say that is what happened, and **all three have to agree** before you act on it: the envelope reports `bootstrapped: true`; the config it named records the skill as declined (`optionalSkills.graphify` for `.agent/skills/query-graphify/`, `optionalSkills.apiSpecFetch` for `.agent/skills/fetch-api-spec/`); *and* `.agent/skills/INDEX.md` has no row for it. **`bootstrapped` is the one that carries the weight**, and branch 2 is unusable without it: the placeholder config ships **both** optional skills already set to `false`, so before bootstrap that value is a template default and not a project decision — it says nothing at all. Nor does the missing `INDEX.md` row rescue it, because in a half-landed install the row can be absent for the very same reason the skill directory is. `bootstrapped: false` therefore sends this straight to branch 3. That is reading a fact off the repo rather than guessing at one. `INDEX.md` still listing the skill is evidence *against* this branch, and so is an `optionalSkills` entry that is true or absent, and so is `bootstrapped: false`; wherever the three do not all agree, fall through to branch 3 — restoring a file is reversible, and deleting a user-facing entry on contested evidence is not.
  3. **The finding names a commit and nothing says the removal was deliberate** — an uncommitted `rm`, a bad rebase, a truncated install. **Restore the target**: `git checkout <commit-the-finding-names> -- <path>`, the same mechanical restore `adapter-unresolved` gets.

  There is no fourth branch and nothing here blocks. Every shape with no target to name — this checkout's own line never had it while a ref's tip or some commit does, or nothing holds it at all — is in `tier2Findings` now, so it never reaches this step. Do not restore a version this checkout never had on your own initiative, whether the finding names a ref or a commit and whether or not that ref is merged; that is Step 7's ask.
- **`common-commands`, script with no row.** The finding names the row to add, runner included, because the tool derives the runner off the repo in three layered signals and declines to report at all when none of them settles it. Add that row inside `CLAUDE.md`'s Common Commands fenced block, as given. Do not substitute a runner of your own, and do not treat the tool's silence about some other script as agreement — read stderr.
- **`common-commands`, documented command that is not a script.** If the script was removed, remove the row. If the line is prose that merely reads like a command, rephrase it so it no longer matches `<runner> run <name>`. A malformed or wrong-shaped `package.json` is not this finding: the tool declines the whole check and says so on stderr, because rewriting the product's manifest to make the harness's own audit pass is never the repair.
- **`cross-link`.** The tier-1 form names either a file of that name elsewhere or the path this checkout's history holds. Retarget at what the message names, or remove the link. **The message offers a third repair — "restore the file" — and that one is not this pass's to take**, the single exception to the standing rule of taking the repair from the message. Restoring brings a `docs/*.md` back into existence, which is not one repair but three: the doc then needs an index bullet and a `type`, so the repair spawns the very findings Step 5 would attribute to this pass. And whether a deleted doc should return or a stale link should go is a content judgement, not a mechanical one. Retarget or remove — both confined to the linking file, and one of them always available. The two shapes with no named target — this checkout never had it while a ref's tip or some commit does, or nothing does and no linkable doc of that name is under `docs/` — are in `tier2Findings`.
- **`okf-type`.** The tool now fires this only on a doc **with a body**, and stays silent on a doc with nothing to classify, naming it on stderr. So an `okf-type` finding is always a real doc missing its `type`, never a skeleton awaiting content: classify it from what it says. If a bodyless doc turns up on stderr, carry it into the report as a declined state — it is a new untyped doc needing content, and neither a type you may pick nor one of `audit-harness`'s four named skeleton docs, all of which already carry a `type`.

Two rules that cut across all eight:

- **Never bump a `timestamp` as a side effect of a repair.** These repairs complete or correct metadata; they are not the doc's last meaningful change. Bumping it manufactures a false claim and masks the tier-2 staleness check.
- **Never repair by deletion where the deletion is the judgement.** Removing an index bullet whose target is not on disk is mechanical, and the tool names it as the repair. Removing a doc, an adapter file, or a stub whose target this checkout's history still holds is not — with the one exception the stub ladder's branch 2 argues: in a **bootstrapped** repo whose config records the optional skill as declined *and* whose `INDEX.md` has no row for it, the judgement was already made and is recorded in the repo, so deleting the leftover stub finishes an operation those three facts show was deliberate rather than making a call of your own. Drop any one of the three and the rule stands unamended.

### Step 4: `unsubstituted-token` — the ownership split

Ownership decides who repairs it, not what tier it is. Both rows are tier 1 and both block. `audit-harness`'s Ownership section is authoritative for the argument — this is the skill that performs the write, so what follows is the procedure.

| The file the placeholder survives in | Meaning | Procedure |
|---|---|---|
| Project-owned — `CLAUDE.md`, `.agent/harness.config.json`, `docs/*.md` | this project's bootstrap did not finish | substitute, else ask, else block — the ladder below |
| Harness-owned — `.agent/**`, `.claude/**`, `.opencode/**`, and any other file `install.sh` ships (`.mcp.json.example`, `opencode.json`, `.gitignore`, a `docs/` subdirectory outside `intent/` and `specs/`) | a template-authoring regression in the installed release | not *auto*-repairable: block with the reason named, then the ladder below |

Both rows walk the same three-step ladder, and the difference is only where step 1 can succeed.

**Project-owned.**

1. **Substitute from the config or the repo.** `adapters.*` in the config the envelope named settles the adapter-derived tokens. A skeleton doc's frontmatter date placeholder is `/harness-init` Step 4.7's rule: set the date, leave the body alone. Anything else the repo itself already states in one place and leaves unsubstituted in another is the same shape.
2. **Otherwise ask, and write only on an explicit yes.** Not every project-owned token has a value on disk, and the harness's own rule for that case is to ask, not to block: `/harness-init` Step 4.8 fills the standards-owner placeholder in `docs/coding-standards.md` by asking the human "if it wasn't covered by the interview" — and no question in Step 2's nine covers it, so asking is the only route by construction. Quote the line, ask, substitute the answer.
3. **Block only when there is nobody to ask** — a `/build auto` run, or any unattended context. Name the token and the file, and say that it needs a human.

Note that `optionalSkills.*` holds no substitutable value; it is two booleans. What it settles is a different question: a `false` there means `/harness-init` Step 4.4 should have stripped that skill's **whole footprint**, so a surviving placeholder in it is an incomplete removal to report, not a value to fill in.

**Harness-owned.** Block first, and say plainly what it is: a defect in the installed harness release rather than in this project — unless it is the bootstrap-resolvable case in 1 below, where the opposite is true and the finding is an unfinished bootstrap. Then:

1. **Where a human can supply the value, ask, and write only on an explicit yes.** Invariant 7 forbids inventing a value, not obtaining one. The test is whether the bootstrap interview would have collected the value — anything Step 2's questions cover. The `API_SPEC_URL_TEMPLATE` placeholder in `.agent/skills/fetch-api-spec/SKILL.md` is exactly this shape: Step 2's sixth question asks for the URL template, so quote the line, ask, and substitute once told. Read the config first, though — where it records `apiSpecFetch` as **declined**, that same placeholder is an incomplete removal rather than a value to fill in, per the note above. Nothing may derive such a value unattended, and under `/build auto` there is nobody to ask: report and leave it.
2. **Otherwise it needs an upstream fix.** Say so, hand it to `upgrade-harness`, and if that skill is not installed say that too and stop. Do not improvise a substitute value, and do not drop the finding because the skill that would resolve it is missing.

### Step 5: Verify by re-running the tool

Re-run `.agent/tools/audit-harness.sh` in **the same mode, against the same base**, and compare the two runs **finding by finding, on `(check, file, message)`, across both `findings` and `tier2Findings`**.

Two things about that key. Do not compare `summary.byCheck` instead: it is `{check: count}`, so clearing one `index-description` while introducing another leaves it byte-identical and the swap passes unseen. And do not put `line` in the key: any repair that adds or removes a line shifts every finding below it, so untouched findings read as gone and reappear as new — deleting one duplicate bullet is enough to move four `index-description` findings down a line each and produce four spurious pairs. `line` still matters, but as input to the hunk test below, not as identity. The `message` already names the specific doc, bullet, script, adapter key or token, so it identifies a finding without it.

```bash
jq -S '[.findings[], .tier2Findings[]] | map({check,file,message})' before.json > before.txt
jq -S '[.findings[], .tier2Findings[]] | map({check,file,message})' after.json  > after.txt
diff before.txt after.txt || true    # exit 1 means "differences found", not failure
```

Then read the difference:

- Every finding you repaired is gone.
- **A new finding this pass caused is a failed auto-fix — whichever array it landed in.** Revert to the baseline and block with the reason named. That a finding surfaced at tier 2 changes nothing here: "tier 2 gates nothing" is about drift the tool found in the repo, not about a defect this pass just introduced. The shape to watch for is a repair that half worked — the pass fixes a config's syntax but mistypes a value, the tier-1 `adapter-unresolved` clears, a tier-2 one appears naming an adapter that does not exist, and the gate goes green on a config no adapter backs.
- **A new finding this pass did not cause is not.** It is pre-existing drift your repair made visible, because editing one file pulls its counterparts into scope (Step 2). Repair it in the same pass, and note the widening in the commit body.
- Findings you deliberately did not repair — tier 2, or a blocked tier-1 — are still there, and still reported.

**The filename is never the test.** In the canonical case both classes land in the same file, so sorting on `file` alone gets it exactly backwards and wedges the gate. Attribution has two tests instead, and which applies turns on whether the finding carries a `line`.

**Non-null `line` — the hunk test.** Diff the file against the baseline Step 3 snapshotted:

```bash
git diff --no-index -U0 -- "$SCRATCH/pre/docs/index.md" docs/index.md || true
```

Both of those exit 1 when they find a difference, which is the case you are looking for — under `set -euo pipefail` an unguarded call aborts the pass at exactly the wrong moment. `--no-index` because the baseline is not a tracked path; `-U0` so the hunks are exactly the lines this pass wrote, numbered as the current file. A finding whose `line` falls inside one of those hunks is yours; one outside them is not. **Never substitute `git diff -- <file>` for this.** It compares against the index, which makes it wrong in two directions: it returns anyone else's uncommitted hunks as though this pass had written them — an over-set biased toward "mine", the revert direction this test exists to guard — and it reports nothing at all for a file a repair restored, since the restore staged it. Step 3's precondition narrows the first, but the baseline is what removes both.

**Null `line` — the subject test.** Half the tier-1 checks emit `line: null`: `index-sync` in both its whole-file forms, `okf-type`, both tier-1 `adapter-unresolved` forms, and `common-commands` in both directions. The hunk test has no input for those, so the message's subject decides instead — the doc for `index-sync`, `adapters.<key>` for the adapter form that names one, the script or the documented string for `common-commands`. Did this pass write that subject? Then it is yours.

**Where a null-`line` message names no subject, the `file` is the subject.** Two do: `okf-type`'s "missing or empty OKF 'type' in frontmatter", and the `adapter-unresolved` form reading "config is not valid JSON, so no adapter value can be resolved". Ask whether this pass wrote to that file. This is the one place a filename test is sound, and only because a null-`line` finding covers the file as a whole rather than one entry inside it — which is exactly what makes it unsound for the many-per-file checks. Both are reachable from here: Step 3 repairs that config's syntax and Step 4 substitutes tokens into it, so a mistyped edit raises the invalid-JSON form right back, with no subject and no line.

For `okf-type` there is a further reason a new finding should be rare rather than merely attributable: no repair in this skill creates a `docs/*.md` — the one repair that would, `cross-link`'s restore, is excluded in Step 3 — and setting a `type` clears that finding rather than creating one. So the usual signal for that check is the stderr note about a bodyless doc, not an attribution question.

**Reverting means restoring the baseline**, not asking git: `cat "$SCRATCH/pre/docs/index.md" > docs/index.md`. Never `git restore` or `git checkout --` the file — they revert to the index, which is the state this pass may itself have moved, and one repair here does exactly that. Where the repair *created* a file there is no baseline to restore and the revert is `rm`, plus `git rm --cached` if the restore staged it — that is `stub-target-missing` branch 3 and the `adapter-unresolved` restore, both of which bring a file back into existence.

The canonical case is the ship path, and getting it wrong wedges the gate: a branch adds one doc, the run reports one `index-sync` finding, you add the bullet correctly, and the re-run reports four `index-description` findings against *other* docs whose descriptions drifted long before this branch existed. All four are in `docs/index.md`, a file you did write to — and all four sit outside your one-line hunk against the baseline, on bullets you never touched. Repair them, note that the pass widened, and move on. Had you instead written your own bullet's description wrong, the finding would have landed *on* your added line, and reverting would have been right.

Verify before committing, never after.

### Step 6: Commit

Follow `.agent/skills/git-workflow-and-versioning/adapters/plain.md`. One repair pass is one logical change, so it is normally one commit:

- **Type follows what was repaired**, since `docs` means documentation only. A pass confined to `docs/**` and `CLAUDE.md` is `docs:`, which is the common case and the one the harness's own convention names. A pass that repairs a config syntax error, a stub path or an adapter file is not documentation-only: use the type `plain.md`'s table earns it — `fix:` for a defect of that kind. A pass spanning both classes splits into two commits, doc repairs and the rest, which is what atomicity asks for anyway; both land before the rebase either way, so `/ship` sees them both.
- **Stage only the files you repaired**, by path. Never `git add -A` or `git add .` — that absorbs anything else in the tree, which is exactly the failure that adapter warns about. `git add <path>` also stages a deletion.
- **`git add <path>` is exact here only because of Step 3's precondition.** It stages the file, not your hunks, so it would take a caller's uncommitted work with it — which is why Step 3 blocks on a dirty file rather than repairing it. Do not reach for `git add -p` to separate the two: it cannot run unattended. With stdin closed it exits **0 and stages nothing**, so the commit that follows silently omits the repair; with stdin open it hangs. `plain.md` names it for an interactive session, and that does not carry over to this one.
- **Subject:** lowercase, no trailing period. A scope helps: `docs(harness): `.
- **Body:** one line per finding repaired, naming the check and the file; a line for any repair that widened scope and what that surfaced; then anything blocked or left for a human, so the commit records why the audit is not clean.
- Confirm what you staged by reading `git diff --cached` itself. The `--name-only` list cannot show you what went in.

```
docs(harness): sync docs/index.md with the docs on disk

index-sync: restore the missing bullet for docs/harness-maintenance.md
index-description: copy four drifted descriptions from their frontmatter
  — surfaced by this pass: editing the index pulled every docs/*.md into
  index-check scope, and these four had drifted before this branch

Left for a human (tier 2, gates nothing): docs/notes/ is neither indexed
nor excluded from install.
```

A tier-2 change confirmed in Step 7 is a **separate** commit, with the type its content earns, so the mechanical repair stays revertable on its own.

### Step 7: Tier 2 — report, ask, apply only on an explicit yes

Tier 2 has two sources and this skill detects neither: the tool's `tier2Findings` array, and `audit-harness`'s seven judgement checks. Read the array rather than working from a memorised list of what it can hold — currently four `adapter-unresolved` sub-cases, two `cross-link` ones and two `stub-target-missing` ones, all turning on where a file lives or whether history can be trusted. Tier 2 **never gates anything** — not `/ship`, not `/harness-audit`, and specifically not `/build auto`, which must complete uninterrupted with tier-2 findings outstanding.

For each one: report the finding with the evidence behind it, ask the one question a human has to answer, and stop there. On an explicit yes, apply it under the same source-of-truth rule as tier 1 — a confirmed Tech Stack row still has to be readable off the repo, a confirmed adapter switch is a config edit and nothing more, and a confirmed restore of a version this checkout never had checks out exactly what the finding names — the ref where a ref's own tip still has the file, the commit where the finding names a commit instead, and nothing else. The tool will not name a ref whose tip has lost the file, because that checkout fails; if a finding names only a commit, that is the reason, and a ref is not a substitute for it. On anything else, including no answer, write nothing and say so.

None of this covers damage this pass caused. A tier-2 finding that appeared *because* of a repair is Step 5's failed auto-fix, reverted and blocked, not a question to file for a human.

**Never promote a tier-2 finding into the repair list because its fix looks mechanical.** The tool put it there because the fix is a choice between two defensible repairs, and it is the tool the gate reads. Two are never this skill's to write at all: `harnessVersion` behind upstream belongs to `upgrade-harness`, and a filled skeleton doc goes through `update-docs` once the human has supplied the content.

### Never: the upstream or network check

This skill makes no network call, in any mode. Two independent reasons, and either alone is sufficient:

- `/ship`'s gate is diff-scoped and offline by construction, and this skill runs on that path.
- The upstream comparison belongs to `upgrade-harness` — different transport, a blast radius that includes skill files themselves, and a different cadence.

A remote-tracking ref is a local object, so reading one is not a network call; but restoring from one is still Step 7's ask, not a tier-1 repair. If a finding needs an upstream fix and `.agent/skills/upgrade-harness/SKILL.md` is not present in this install, say plainly that the finding needs an upstream template fix and that the skill which would apply it is not installed, and stop. Do not shallow-clone anything, do not compare hashes, and do not improvise a local substitute.

## Common Rationalizations

| Rationalization | Reality |
|---|---|
| "I can see the drift, I'll just fix it without running the tool" | Then you are re-deriving findings, and what you repair is not what the gate reads. Run the tool. |
| "The re-run shows new findings, so my repair was wrong — revert it" | Only the ones this pass caused. The filename is not the test: in the canonical ship-path case the pre-existing drift is in the same file as your repair. Repair those, do not revert a correct fix and wedge the gate. |
| "`byCheck` is unchanged, so nothing moved" | It is a count per check. A swap — one finding cleared, another introduced — leaves it identical. Compare the arrays, on `(check, file, message)`. |
| "The caller has edits in this file, but I can stage just my hunks" | Not unattended you cannot: `git add -p` with stdin closed exits 0 and stages nothing. Step 3 blocks on a dirty file for this reason. |
| "The message says restore the file, so I restore it" | Not for `cross-link`. Bringing a `docs/*.md` back needs a bullet and a `type` too, and whether it should come back is a content call. Retarget or remove. |
| "`git diff` shows me the lines I wrote" | It shows the lines *anyone* wrote since the last `git add` — the caller's uncommitted work included. Only a baseline taken before your first write isolates yours. |
| "The new finding is tier 2, so it gates nothing and I can leave it" | Not if this pass caused it. Tier 2 gating nothing is about drift the tool found, not about a defect you just shipped into the branch. |
| "The tool reported nothing for that check, so it is clean" | It may have declined: a doc with no body, an unparseable manifest, a script whose runner nothing names. That is on stderr. |
| "This tier-2 finding looks mechanical, I'll repair it while I'm here" | The tool put it in the other array precisely so that cannot happen by accident. Ask first. |
| "I know what that Tech Stack row should say" | If it can be read off the repo it is not tier 2. If it cannot, writing it is fabrication. |
| "The tier-2 finding is obviously right, and nobody objected" | Silence is not a yes. Ask, and write only on an answer. |
| "The adapter file is on another branch, I'll just check it out" | Tier 1 restores only from this checkout's own line, and the finding names the commit. Anywhere else — a ref merged or not, a tag, a stash, a bare commit — is an ask. |
| "No repair is possible here, so I'll invent something sensible" | Since schema 2 the tool does not report states with no repair. If you think you have found one, you have misread the finding. |
| "`bootstrapped` is false and there are placeholders right there" | The token check was skipped by design. Those placeholders are pending bootstrap; substituting them destroys template state. |
| "This project-owned token has no value on disk, so it is unrepairable" | Ask. Step 4.8 does exactly that for the standards-owner placeholder, and no interview question covers it. Blocking is only for when there is nobody to ask. |
| "`git add -A` is faster and it is all my own work anyway" | On the ship or build path the tree carries the caller's changes too. Stage by path. |
| "It is one commit either way, I'll fold the repair into the feature commit" | The repair has to be independently revertable, and `/ship` needs to see it as its own commit. |
| "I'll bump the timestamp since I edited the file" | You completed metadata; that is not a meaningful change. Bumping it hides the tier-2 staleness check. |
| "The harness-owned placeholder is unfixable, so I'll drop it from the report" | It blocks, with the reason named. Dropping it is the one thing invariant 2 forbids. |
| "While I am in the config I'll switch the adapter the fingerprint suggests" | An adapter switch is tier 2 and changes what every future session reads. Ask. |

## Red Flags

- Repairing a finding you found yourself rather than one the tool reported
- Repairing anything out of `tier2Findings`, or moving a finding between the two arrays — reverting damage this pass caused is neither
- Leaving a self-inflicted finding in place because it landed at tier 2
- Using `git diff -- <file>` as the record of what this pass wrote, or `git restore` / `git checkout --` to undo it — both take the caller's uncommitted work with them
- Writing to a file with no baseline snapshot taken first
- Reverting a correct repair because scope widening surfaced pre-existing drift, or sorting new findings by filename instead of attributing them
- Comparing `summary.byCheck` instead of the finding arrays, or keying the comparison on `line`, so a shifted finding reads as a new one
- Reading the JSON and not the stderr, so a check that declined reads as a check that passed
- Inventing a block branch for a state the tool no longer reports
- Substituting a runner, a commit, or a link target the finding did not name
- Restoring a version this checkout never had — off any ref, merged or not, or off a bare commit — without asking
- Writing a value that is not stated anywhere in the repo
- Blocking a project-owned placeholder that a human could simply be asked about
- A tier-2 write with no explicit yes recorded, or one inferred from silence
- Substituting a placeholder in an un-bootstrapped repo
- Substituting a harness-owned placeholder unattended, or dropping the finding because it is not auto-repairable
- Rewriting an adapter value, `package.json`, or a doc body while repairing something else
- Bumping a `timestamp` as a side effect of a repair
- Hand-rolling an index bullet or OKF frontmatter instead of going through `update-docs`
- `docs:` on a pass that repaired a config, a stub or an adapter — that is not documentation only
- `git add -A`, `git add .`, or a commit that stages a file you did not repair
- Repairing a file that was already dirty, instead of blocking on it
- `git add -p`, or any other interactive command, in an unattended pass
- Confirming a commit with `git diff --cached --name-only`, which cannot show what went in
- A repair folded into a feature commit rather than its own commit
- Committing on trunk
- Any network call, hash comparison, or clone
- A tier-2 finding interrupting a `/build auto` run
- A failed repair that ends in a passing gate

## Verification

- [ ] Findings came from a `.agent/tools/audit-harness.sh` run that exited 0 — none were derived by hand
- [ ] `schema` was 2, and the envelope's `mode`, `base`, `bootstrapped` and `config` constrained the writes
- [ ] Only `findings` was repaired; `tier2Findings` was reported, and nothing moved between the arrays
- [ ] The tool's stderr was read, and every state it declined to report appears in the report as a note
- [ ] Every repair took its facts from the finding's own message where the message named one
- [ ] Every fix landing under `docs/` went through `update-docs`
- [ ] Any harness-owned placeholder was blocked with the reason named, and asked-then-written only on an explicit yes
- [ ] A project-owned placeholder with no value on disk was asked about, not blocked — unless there was nobody to ask
- [ ] Every repair that could not be applied is reported as blocking, with the finding, the file and the reason
- [ ] A per-pass `SCRATCH` directory was created once, and a baseline snapshot taken before the first write to each file — including files a widened scope added later
- [ ] The tool was re-run in the same mode against the same base, and the two runs were compared on `(check, file, message)` across both arrays — not by `byCheck`, and not keyed on `line`
- [ ] New findings were attributed against the baseline — hunk test where `line` is set, subject test where it is null — not by filename; no correct repair was reverted, and any widening is noted in the commit body
- [ ] Any finding this pass caused was treated as a failed auto-fix whichever array it landed in, and reverted to the baseline rather than with `git restore`
- [ ] Only the repaired files are staged, and `git add -A` was not used
- [ ] Every file repaired was clean before the first write to it (`git status --porcelain -- <path>`), and any dirty one was blocked on rather than repaired
- [ ] What was staged was confirmed by reading `git diff --cached`, not its `--name-only` list
- [ ] The commit type matches what was repaired — `docs:` only when the pass was documentation only
- [ ] Subject is lowercase with no trailing period, and the body lists each finding repaired
- [ ] `HEAD` is not the default branch
- [ ] No tier-2 change was written without an explicit yes, and no tier-2 finding gated anything
- [ ] No network call was made
