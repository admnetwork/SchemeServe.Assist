#!/bin/bash
# Deterministic harness-drift checks. JSON on stdout, human-readable diagnostics
# on stderr.
#
# Tier 1 is the mechanical, auto-fixable, ship-blocking class: every finding in
# `findings` is one the update-harness skill can repair without a judgement call.
# Where a check's own sub-case has no repair — nothing in the repo states the
# value a fix would need — the finding is either not emitted at all (the state is
# not drift the harness can act on) or emitted at tier 2, in the separate
# `tier2Findings` array. Two arrays rather than one `tier` field to filter on, so
# that a consumer reading `findings` cannot gate on a tier-2 finding by accident:
# tier 2 must never gate anything. Most tier-2 checks remain judgement calls the
# audit-harness skill makes; the three this tool emits are the ones it can decide
# deterministically.
#
# Findings are data, not failure — this script exits 0 whether or not it found
# anything, and non-zero only on an internal error (no jq, an unusable argument
# or --diff base, no git repo in --diff mode, or a project directory that is
# missing or cannot be entered).
#
# Never contacts the network, in either mode.
#
# Usage:
#   .agent/tools/audit-harness.sh                 # whole-repo sweep
#   .agent/tools/audit-harness.sh --diff <base>   # diff-scoped, offline
#
# <base> has to name a commit: a tree or a blob is rejected, as is a full-length
# hex string that names no object at all.
#
# Audits $CLAUDE_PROJECT_DIR when set (the same variable the hooks read),
# otherwise the repo this script lives in.
#
# Note for anyone editing this file: check 3 scans every harness file for
# unsubstituted bootstrap placeholders, and this file is one of them. Never write
# a literal double-brace placeholder here, in prose or in a regex — the check
# would flag its own source, and no auto-fix can repair a comment.

set -euo pipefail

ROOT="${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
MODE="repo"
BASE=""

die() {
  echo "audit-harness: error: $1" >&2
  exit 2
}

note() {
  echo "audit-harness: $1" >&2
}

while [ $# -gt 0 ]; do
  case "$1" in
    --diff)
      MODE="diff"
      BASE="${2:-}"
      [ -n "$BASE" ] || die "--diff requires a base revision"
      shift 2
      ;;
    -h|--help)
      awk '/^# Usage:/ { p = 1 } p { if ($0 !~ /^#/) exit; sub(/^# ?/, ""); print }' "${BASH_SOURCE[0]}"
      exit 0
      ;;
    *)
      die "unknown argument '$1'"
      ;;
  esac
done

command -v jq >/dev/null 2>&1 || die "jq is required but was not found on PATH"
[ -d "$ROOT" ] || die "project directory '$ROOT' does not exist"
cd "$ROOT" || die "cannot enter project directory '$ROOT'"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
FINDINGS="$WORK/findings.ndjson"
FINDINGS2="$WORK/tier2.ndjson"
: > "$FINDINGS"
: > "$FINDINGS2"

# emit_finding <tier> <sink> <check> <file> <line> <message>
# <line> may be empty for a whole-file finding. jq builds the object so a quote
# or newline in a message can never corrupt the output.
emit_finding() {
  local tier="$1" sink="$2" check="$3" file="$4" line="$5" message="$6"
  jq -nc --argjson tier "$tier" --arg check "$check" --arg file "$file" \
    --arg line "$line" --arg message "$message" '{
    check: $check,
    tier: $tier,
    severity: "error",
    file: $file,
    line: (if $line == "" then null else ($line | tonumber) end),
    message: $message
  }' >> "$sink"
  local where="$file"
  [ -n "$line" ] && where="$file:$line"
  if [ "$tier" = 1 ]; then
    echo "audit-harness: [$check] $where: $message" >&2
  else
    echo "audit-harness: [$check] tier 2, gates nothing: $where: $message" >&2
  fi
}

# add_finding <check> <file> <line> <message> — a tier-1, ship-blocking finding.
add_finding() {
  emit_finding 1 "$FINDINGS" "$1" "$2" "$3" "$4"
}

# add_tier2_finding <check> <file> <line> <message> — same shape, reported only.
# For a sub-case a check can detect deterministically but cannot repair without a
# human choosing between two defensible fixes.
add_tier2_finding() {
  emit_finding 2 "$FINDINGS2" "$1" "$2" "$3" "$4"
}

# Whether git can be consulted at all. Three checks ask git "has this path ever
# existed here", because that is what separates a target a repair can restore or
# retarget from one nothing in the repo describes. Local history only — never a
# remote.
HAS_GIT=false
git rev-parse --git-dir >/dev/null 2>&1 && HAS_GIT=true

# git_history_reason — is git's *silence* about a path evidence? Only where there
# is a repository, a HEAD to walk, and unshallow history. A depth-1 clone (what a
# CI checkout is by default), a repository with no commits yet, and no repository
# at all will each report "never seen" about a path that is plainly part of the
# project's history. Prints why history cannot be trusted and returns 1; prints
# nothing and returns 0 when it can. Findings must never assert "git has no
# record" on the strength of silence this function has disowned.
git_history_reason() {
  local shallow
  if [ "$HAS_GIT" != true ]; then
    printf 'no git repository here'
    return 1
  fi
  if ! git rev-parse --verify --quiet HEAD >/dev/null 2>&1; then
    printf 'this repository has no commits yet'
    return 1
  fi
  shallow="$(git rev-parse --is-shallow-repository 2>/dev/null || true)"
  # A git too old for that flag still writes the marker file.
  if [ -z "$shallow" ]; then
    if [ -e "$(git rev-parse --git-dir)/shallow" ]; then shallow=true; else shallow=false; fi
  fi
  if [ "$shallow" != false ]; then
    printf 'this is a shallow clone, so its history is truncated'
    return 1
  fi
  return 0
}

GIT_REASON="$(git_history_reason || true)"

# never_had_hedge — the qualifier a rung needs when it says what this checkout
# itself never had. That is read off local history, so where local history is not
# evidence the claim is only as good as what it could see. The rung that reports
# a path nothing holds hedges the same way; this is the same sentence for the
# rung above it, which makes a narrower claim about the same history.
never_had_hedge() {
  [ -n "$GIT_REASON" ] || return 0
  printf ' (%s, so what this checkout itself had is not something local history can settle)' "$GIT_REASON"
}
[ -z "$GIT_REASON" ] || note "local git history cannot be used as evidence here ($GIT_REASON): the checks that ask it whether a file ever existed report at tier 2 and say so, rather than diagnosing a config error they cannot establish"

# Two questions, not one, because the answers support different repairs. Both
# are answered through one contract, below, because both name a commit somebody
# is then told to check out. Paths resolve relative to the working directory,
# which may be below the repository root.
#
# first_commit_holding <path> <rev-arg...> — the newest commit rev-list yields for
# those arguments that the path is actually *in*, abbreviated, or nothing.
#
# rev-list on its own answers a different question: it names the newest commit
# that **touched** the path, which for a committed deletion is the commit that
# removed it. Naming that hands out `git checkout <deletion-commit> -- <path>`,
# which exits 1 — at tier 1 that is invariant 1 failing one step later than the
# gate instead of at it, and at tier 2 it is a human following instructions into
# an error. So every candidate is verified with cat-file, and where none holds
# the file this returns failure and the caller's ladder falls to its next rung —
# which is what makes "every rung's evidence is verified before it is stated"
# true by construction.
#
# Uncapped deliberately. The loop reads a finite rev-list, so it terminates on
# its own, and a cap does not weaken the answer evenly: it turns "no commit
# within reach holds it" into the ladder's last rung, which asserts that
# *nothing* holds the file. With history perfectly usable there is no hedge on
# that message, so a cap does not lose evidence, it states the opposite of what
# the repository holds. Fifty refs that each added and dropped a path are enough
# to reach it. The cat-file loop stops at the first holding commit — the pipe
# closes and rev-list stops with it — so the usual cost is one candidate whatever
# the history's size.
#
# Which is also why the caller searching for *any* version passes
# --full-history. Default simplification is the same hazard in another form: a
# merge TREESAME to its first parent for that path is not listed and its other
# parents are never followed, so a branch that added a file, dropped it again and
# was merged --no-ff leaves rev-list saying nothing whatever about a path this
# repository is still holding — and the ladder's last rung then says nothing
# holds it. That is the commonest history there is.
#
# The traversal is the caller's choice because the two rungs mean different
# things by "has it". See each helper below.
#
# ./ prefixes the cat-file path deliberately: that form resolves relative to the
# working directory, matching the pathspec, and the working directory may be
# below the repository root. The bare form is tree-root-relative and would
# report "no commit holds it" for every path in an install below that root.
first_commit_holding() {
  local path="$1" c
  shift
  # No path, no question. A caller that lost its path — check 4's record is
  # written from config, which is external data and can carry a newline — would
  # otherwise ask about "<rev>:./", the root tree, and every rev has that.
  [ -n "$path" ] || return 1
  while IFS= read -r c; do
    [ -n "$c" ] || continue
    if git cat-file -e "$c:./$path" >/dev/null 2>&1; then
      printf '%s' "$c"
      return 0
    fi
  done < <(git rev-list --abbrev-commit --abbrev=8 "$@" -- "$path" 2>/dev/null || true)
  return 1
}

# git_head_holds <path> — prints how the current checkout itself still holds the
# path, or nothing. This is the only git evidence that can support a tier-1
# repair: the file was here and was removed, so there is exactly one last
# version of it and restoring that is mechanical. The commit is named, because a
# repair that has to be hunted for is not mechanical. "Checkout" rather than
# "branch": HEAD may be detached, and then there is no branch to name.
#
# --first-parent, because the claim is about *this checkout*: the first-parent
# line is the sequence of versions this branch actually had, and the repair is
# applied unattended and committed into the shipping branch. Without it, a merge
# that resolved a conflict by deleting the file is TREESAME to neither parent, so
# the walk descends into whichever line is newer by date — and restores content
# off a branch whose changes were never taken. Losing a merged-in version this
# way costs a rung, in the safe direction; writing a version this branch never
# had does not.
git_head_holds() {
  local c
  [ "$HAS_GIT" = true ] || return 1
  [ -n "$1" ] || return 1
  if c="$(first_commit_holding "$1" --first-parent HEAD)"; then
    printf "this checkout's history (commit %s)" "$c"
    return 0
  fi
  # The index names no commit, so there is nothing to verify: `git checkout --`
  # takes the content straight from it.
  [ -n "$(git ls-files -- "$1" 2>/dev/null)" ] || return 1
  printf 'the index'
}

# git_other_ref_holds <path> — prints where else in this repository the path
# still is, or nothing. Every ref counts, because where a file went is worth
# reporting: a branch nobody merged, a remote-tracking ref (a local object — no
# remote is contacted), a tag, a stash. It is never tier 1, though: choosing a
# version off a ref this checkout never took, or out of someone's stash, is a
# judgement call, and tier 1 admits only repairs update-harness can apply
# unattended and commit into the shipping branch.
#
# A ref is only named when its own tip has the file, because `git checkout <ref>
# -- <path>` reads the tip and nothing else. Reachability is the wrong test and
# was the bug here: a ref that added the file and then deleted it *reaches* a
# commit holding it while not having it, so `for-each-ref --contains` named a ref
# whose checkout fails.
#
# One cat-file for all of them, not one per ref. A long-lived repository carries
# thousands of refs/remotes/* entries, and the scan runs to the end precisely
# when the file is gone from all of them — the common case for all three callers,
# and worse when a half-finished install breaks many paths at once. --batch-check
# answers the whole set in one process, one line per input line and in that
# order, which is what the index below relies on. Two things make a line a line:
# git refuses a refname containing whitespace, and no caller can hand this a path
# containing a newline — the two that read paths out of files match a character
# class that excludes control characters, and the one that reads config is
# guarded above, since a split record arrives with no path at all rather than
# with a broken one.
#
# The refname order is git's own byte order, so which ref is named does not
# depend on the machine's locale. The commit is resolved through ^{commit} so
# that an annotated tag is reported as the commit it points at, rather than as
# the tag object, which is not a commit and would not be one if the message said
# so. Where no ref's tip has it any more, the commit is named on its own.
git_other_ref_holds() {
  local ref line c i=0
  local -a refs=()
  [ "$HAS_GIT" = true ] || return 1
  [ -n "$1" ] || return 1
  while IFS= read -r ref; do
    [ -n "$ref" ] || continue
    refs+=("$ref")
  done < <(git for-each-ref --format='%(refname)' 2>/dev/null || true)
  if [ "${#refs[@]}" -gt 0 ]; then
    while IFS= read -r line; do
      case "$line" in
        *" missing"|*" ambiguous"|"") ;;
        *)
          ref="${refs[$i]}"
          c="$(git rev-parse --short=8 "$ref^{commit}" 2>/dev/null || true)"
          if [ -n "$c" ]; then
            printf '%s (at commit %s)' "$ref" "$c"
          else
            printf '%s' "$ref"
          fi
          return 0
          ;;
      esac
      i=$((i + 1))
      [ "$i" -lt "${#refs[@]}" ] || break
    done < <(
      for ref in "${refs[@]}"; do printf '%s:./%s\n' "$ref" "$1"; done \
        | git cat-file --batch-check 2>/dev/null || true
    )
  fi
  c="$(first_commit_holding "$1" --all --full-history)" || return 1
  printf 'commit %s' "$c"
}

# The active config, with the same fallback .agent/hooks/block-cli.sh uses: the
# placeholder still carrying its harness-init name means bootstrap has not run in
# this repo yet, which is a legitimate state and not drift.
CONFIG=".agent/harness.config.json"
BOOTSTRAPPED=true
if [ ! -f "$CONFIG" ]; then
  CONFIG=".agent/harness-init-placeholder.config.json"
  BOOTSTRAPPED=false
  [ -f "$CONFIG" ] || CONFIG=""
fi

# Diff scoping. A path counts as in scope if it differs from the base or if git
# does not know about it yet — a doc added but not staged is exactly the drift a
# pre-ship check needs to catch. core.quotePath=false keeps non-ASCII paths
# literal; git's default octal-escaping would make them unmatchable here and
# silently exempt them from the ship gate. No remote is consulted.
SCOPE="$WORK/scope.txt"
: > "$SCOPE"
if [ "$MODE" = diff ]; then
  git rev-parse --git-dir >/dev/null 2>&1 || die "--diff needs a git repository at $ROOT"
  git rev-parse --verify --quiet "$BASE^{commit}" >/dev/null 2>&1 ||
    die "--diff base '$BASE' does not name a commit"
  {
    git -c core.quotePath=false diff --name-only "$BASE" --
    git -c core.quotePath=false ls-files --others --exclude-standard
  } | sort -u > "$SCOPE"
  note "diff-scoped against $BASE: $(wc -l < "$SCOPE" | tr -d ' ') path(s) in scope"
fi

# in_scope <path>... — always true in whole-repo mode; in diff mode, true when
# any of the given paths is in scope. Checks pass every path a finding depends on
# (the doc *and* the index, the stub *and* its target) so a change to either side
# surfaces the drift.
in_scope() {
  [ "$MODE" = repo ] && return 0
  local p
  for p in "$@"; do
    grep -Fxq -- "$p" "$SCOPE" && return 0
  done
  return 1
}

# frontmatter_field <file> <key> — one scalar out of a leading YAML --- block.
# Handles folded/literal block scalars (`key: >` / `key: |`) by joining the
# indented continuation lines, so a doc using one is compared on its text rather
# than mismatching against a bare indicator character. Prints nothing when the
# block or the key is absent.
frontmatter_field() {
  awk -v key="$2" '
    NR == 1 { if ($0 != "---") exit; next }
    $0 == "---" { exit }
    block {
      if ($0 ~ /^[[:space:]]/) {
        sub(/^[[:space:]]+/, "")
        out = (out == "" ? $0 : out " " $0)
        next
      }
      if ($0 == "") next
      print out
      out = ""          # so END does not print it a second time
      exit
    }
    index($0, key ":") == 1 {
      sub(/^[^:]*:[[:space:]]*/, "")
      sub(/[[:space:]]+$/, "")
      if ($0 ~ /^[>|][0-9]*[-+]?$/) { block = 1; out = ""; next }
      gsub(/^["'\'']|["'\'']$/, "")
      print
      exit
    }
    END { if (block && out != "") print out }
  ' "$1"
}

# doc_has_body <file> — is there anything after the frontmatter that a human
# could read and classify? The repair for a missing OKF `type` is to classify the
# doc, and classifying it means reading what it is about. A doc holding nothing
# but whitespace and HTML-comment section prompts states nothing to classify, so
# no repair exists and the finding is skipped rather than emitted unfixably. The
# case this is for is a freshly stubbed doc — frontmatter, and a comment or two
# standing in for the sections someone means to write. It is deliberately narrow:
# a heading counts as body, because it names the subject, and the harness's own
# shipped skeleton docs are *not* in this class, since each carries a title and
# real intro prose alongside its prompts.
#
# Malformed markup is treated as body, never as emptiness — content in the wrong
# place is still content a human can read and classify. That covers a frontmatter
# block that is never closed and a comment that is never closed, and the two have
# to agree: an unterminated `<!--` keeps everything after it rather than
# swallowing the rest of the file.
doc_has_body() {
  awk '
    NR == 1 && $0 == "---" { fm = 1; next }
    fm && $0 == "---" { fm = 0; next }
    fm { buf = buf "\n" $0; next }
    { body = body "\n" $0 }
    END {
      text = (fm ? buf : body)
      while ((p = index(text, "<!--")) > 0) {
        rest = substr(text, p + 4)
        q = index(rest, "-->")
        if (q == 0) { text = substr(text, 1, p - 1) rest; break }
        text = substr(text, 1, p - 1) substr(rest, q + 3)
      }
      gsub(/[[:space:]]/, "", text)
      exit (text == "" ? 1 : 0)
    }
  ' "$1"
}

# norm_text <string> — compare descriptions on their words, not their markup.
# docs/index.md writes paths as inline code where frontmatter uses plain prose,
# and that formatting difference is house style. Case and punctuation are *not*
# normalised: a bullet is meant to be the frontmatter description verbatim.
norm_text() {
  printf '%s' "$1" | tr -d '`' | tr '\n' ' ' | tr -s ' ' | sed 's/^ //; s/ $//'
}

# Harness-owned paths: exactly what install.sh copies, plus the CLAUDE.md that
# bootstrap generates. Deliberately not the whole repo — a project's own
# templates or markdown are none of this script's business.
harness_paths() {
  local t f
  # Match install.sh's OpenCode source scope; dependencies can contain their
  # own placeholders and links that are unrelated to this harness.
  for t in .claude .opencode/commands .opencode/plugins .agent docs; do
    [ -d "$t" ] && find "$t" -type f -print
  done
  for f in CLAUDE.md CLAUDE.md.template .mcp.json.example opencode.json .gitignore; do
    [ -f "$f" ] && printf '%s\n' "$f"
  done
  return 0
}

# docs_excluded <path-relative-to-docs> — docs/intent and docs/specs hold
# workflow outputs, not indexed concept docs, and install.sh prunes them.
docs_excluded() {
  case "$1" in
    intent/*|specs/*) return 0 ;;
  esac
  return 1
}

# agent_excluded <path-relative-to-.agent> — the same rule for the .agent/ tree:
# tools/tests holds this harness's own suite rather than installable harness
# files, and install.sh prunes it. Named rather than inlined at its one caller so
# that both trees' exclusions read off the same list, and so a future prune has
# one obvious place to be recorded instead of being missed.
agent_excluded() {
  case "$1" in
    tools/tests|tools/tests/*) return 0 ;;
  esac
  return 1
}

# Which adapters.* key governs which dispatcher skill, kept explicit so a finding
# can name the wrong config key. A skill directory not listed here is skipped
# rather than guessed at.
adapter_key_for() {
  case "$1" in
    create-ticket|create-task-cards|fetch-ticket-spec|update-ticket-status) echo ticketTracker ;;
    scaffold-module) echo buildScaffolding ;;
    git-workflow-and-versioning) echo gitWorkflow ;;
    *) echo "" ;;
  esac
}

# Resolve the adapter file each dispatcher skill is configured to use. Shared by
# check 3 (a placeholder left in the *selected* adapter is drift, because that is
# the file agents read) and check 4 (a selected adapter missing from disk is
# drift). Lines are "<config key>\t<value>\t<expected path>".
SELECTED="$WORK/selected-adapters.tsv"
: > "$SELECTED"
CONFIG_VALID=false
if [ -n "$CONFIG" ] && jq -e . "$CONFIG" >/dev/null 2>&1; then
  CONFIG_VALID=true
  for dir in .agent/skills/*/adapters; do
    [ -d "$dir" ] || continue
    key="$(adapter_key_for "$(basename "$(dirname "$dir")")")"
    [ -n "$key" ] || continue
    value="$(jq -r --arg k "$key" '.adapters[$k] // empty' "$CONFIG")"
    [ -n "$value" ] || continue
    printf '%s\t%s\t%s\n' "$key" "$value" "$dir/$value.md" >> "$SELECTED"
  done
fi

# --- checks 1 and 7: docs/index.md vs. disk, and bullet vs. frontmatter -------

# Field separator for the parsed-bullet table. A tab is an IFS whitespace
# character, so `read` would collapse a run of them and slide the description
# into an empty target field.
SEP=$'\037'

INDEX="docs/index.md"
if [ -f "$INDEX" ]; then
  # Bullet format is "* [Title](file.md) - description". Markdown treats -, * and
  # + as the same list marker and editors emit whichever they prefer, so all
  # three are accepted rather than reporting a real bullet as missing.
  BULLETS="$WORK/bullets.tsv"
  # Fenced blocks are skipped for the same reason check 8 skips them: this file
  # documents its own bullet format by example. Fields are separated by \037
  # rather than a tab, so an empty target stays empty instead of letting the
  # description shift into it. An #anchor still points at the file.
  #
  # With an odd number of fence markers the trailing fence is unterminated, and
  # honouring the toggle would hide every bullet after it — reporting each of
  # those docs as unindexed, which an auto-fix would "repair" by adding a second
  # bullet. Parsing every line is the safer failure mode.
  index_fences="$(grep -cE '^[[:space:]]*```' "$INDEX" || true)"
  if [ $(( index_fences % 2 )) -ne 0 ]; then
    note "docs/index.md has an unterminated code fence; parsing all bullets rather than skipping any"
  fi
  awk -v skip_fences="$(( index_fences % 2 == 0 ? 1 : 0 ))" '
    skip_fences && /^[[:space:]]*```/ { fence = !fence; next }
    fence { next }
    /^[[:space:]]*[-*+][[:space:]]+\[/ {
      p = index($0, "]("); if (p == 0) next
      rest = substr($0, p + 2)
      q = index(rest, ")"); if (q == 0) next
      target = substr(rest, 1, q - 1)
      sub(/#.*$/, "", target)
      desc = substr(rest, q + 1)
      sub(/^[[:space:]]*-[[:space:]]*/, "", desc)
      sub(/[[:space:]]+$/, "", desc)
      printf "%d\037%s\037%s\n", NR, target, desc
    }
  ' "$INDEX" > "$BULLETS"

  # A doc on disk with no bullet. Only top-level docs/*.md is indexed, and
  # index.md/log.md are reserved.
  for doc in docs/*.md; do
    [ -f "$doc" ] || continue
    base="$(basename "$doc")"
    case "$base" in index.md|log.md) continue ;; esac
    in_scope "$doc" "$INDEX" || continue
    if ! cut -d "$SEP" -f2 "$BULLETS" | grep -Fxq -- "$base"; then
      add_finding index-sync "$INDEX" "" "no index bullet for docs/$base"
    fi
  done

  # Two bullets for one doc: the index has to be a catalogue, and an auto-repair
  # that only ever adds bullets would otherwise create these silently.
  while IFS= read -r dup; do
    [ -n "$dup" ] || continue
    docs_excluded "$dup" && continue
    in_scope "$INDEX" "docs/$dup" || continue
    add_finding index-sync "$INDEX" "" "docs/$dup has more than one index bullet"
  done < <(cut -d "$SEP" -f2 "$BULLETS" | sort | uniq -d)

  # A bullet pointing at a file that is not there, and — when it is — a
  # description that has drifted from the doc's own frontmatter.
  while IFS="$SEP" read -r lineno target desc; do
    [ -n "$target" ] || continue
    case "$target" in *://*) continue ;; esac   # external link, not a doc entry
    docs_excluded "$target" && continue
    in_scope "$INDEX" "docs/$target" || continue
    if [ ! -f "docs/$target" ]; then
      add_finding index-sync "$INDEX" "$lineno" "index bullet points at docs/$target, which does not exist"
      continue
    fi
    fm_desc="$(frontmatter_field "docs/$target" description)"
    if [ -n "$fm_desc" ] && [ "$(norm_text "$desc")" != "$(norm_text "$fm_desc")" ]; then
      add_finding index-description "$INDEX" "$lineno" "index description for docs/$target does not match its frontmatter description"
    fi
  done < "$BULLETS"
else
  note "docs/index.md absent — index checks skipped"
fi

# --- check 2: every non-reserved docs/*.md carries an OKF type ----------------

# A doc with no body is skipped: see doc_has_body for why there is no repair.
for doc in docs/*.md; do
  [ -f "$doc" ] || continue
  base="$(basename "$doc")"
  case "$base" in index.md|log.md) continue ;; esac
  in_scope "$doc" || continue
  [ -z "$(frontmatter_field "$doc" type)" ] || continue
  if doc_has_body "$doc"; then
    add_finding okf-type "$doc" "" "missing or empty OKF 'type' in frontmatter"
  else
    note "[okf-type] $doc has no body to classify, so nothing in the repo states its type — no finding"
  fi
done

# --- check 3: no unsubstituted bootstrap placeholder in a harness file --------

# Files that hold placeholders by design and always will: the CLAUDE.md source
# template and the placeholder config (both consumed and deleted by
# /harness-init), the harness-init command itself (it names every placeholder it
# substitutes), adapter files for backends that were *not* selected (harness-init
# keeps them on disk so switching later stays a one-line edit), and
# docs/intent|specs workflow outputs. The selected adapter is deliberately not
# exempt: it is the file agents actually read.
token_exempt() {
  case "$1" in
    CLAUDE.md.template|.agent/harness-init-placeholder.config.json) return 0 ;;
    .agent/commands/harness-init.md|.claude/commands/harness-init.md|.opencode/commands/harness-init.md) return 0 ;;
    */adapters/*)
      cut -f3 "$SELECTED" | grep -Fxq -- "$1" && return 1
      return 0
      ;;
    docs/intent/*|docs/specs/*) return 0 ;;
  esac
  return 1
}

if [ "$BOOTSTRAPPED" = true ]; then
  while IFS= read -r f; do
    token_exempt "$f" && continue
    in_scope "$f" || continue
    while IFS=: read -r lineno token; do
      add_finding unsubstituted-token "$f" "$lineno" "unsubstituted bootstrap placeholder $token"
    done < <(grep -IoEn '\{\{[A-Za-z0-9_]+\}\}' "$f" || true)
  done < <(harness_paths)
else
  note "no harness.config.json — repo is un-bootstrapped, so remaining bootstrap placeholders are pending bootstrap rather than drift; token check skipped"
fi

# --- check 4: configured adapters resolve to files on disk --------------------

# Split by which repair the sub-case has:
#
# - config does not parse: tier 1. Repair the syntax; the last version that
#   parsed is in git, and nothing about the values themselves is in question.
# - the file is missing from disk but this branch's own history has it: tier 1.
#   The value is right, the file is not there, and restoring that one last
#   version is mechanical. A file this checkout's own line never had, which some
#   ref's tip or some commit still holds, is reported at tier 2 — naming the ref
#   where a ref's tip has it and the commit where none does, because picking a
#   version from there is a judgement call.
# - the file is not on disk and git cannot supply it: tier 2, because the fixes
#   are to restore a shipped file or to change the config value — an adapter
#   switch, which the spec classifies tier 2 and ask-first because it changes
#   which instructions every future agent session reads. Which of those is right
#   is a human's call, and the message must not pretend otherwise: it names the
#   adapters that *are* on disk, and it claims "git has no record" only where
#   git_history_reason says that silence is evidence. An adapters directory
#   holding no adapter at all is reported as the incomplete install it is,
#   rather than as a config value to switch.

# adapters_present <dir> — the backends on disk there, comma separated, so a
# finding can name the choices that actually exist.
adapters_present() {
  local f out=""
  for f in "$1"/*.md; do
    [ -f "$f" ] || continue
    f="$(basename "$f" .md)"
    out="${out:+$out, }$f"
  done
  printf '%s' "$out"
}
if [ -z "$CONFIG" ]; then
  note "no harness config or placeholder found — adapter check skipped"
elif [ "$CONFIG_VALID" = false ]; then
  add_finding adapter-unresolved "$CONFIG" "" "config is not valid JSON, so no adapter value can be resolved"
else
  while IFS=$'\t' read -r key value path; do
    in_scope "$CONFIG" "$path" || continue
    [ -f "$path" ] && continue
    if held="$(git_head_holds "$path")"; then
      add_finding adapter-unresolved "$CONFIG" "" "adapters.$key is \"$value\" but $path is missing from disk; $held still has that file, so restore it"
      continue
    fi
    available="$(adapters_present "$(dirname "$path")")"
    switch_to=""
    [ -z "$available" ] || switch_to=", or make this an adapter switch to one of: $available"
    if elsewhere="$(git_other_ref_holds "$path")"; then
      add_tier2_finding adapter-unresolved "$CONFIG" "" "adapters.$key is \"$value\" but $path is not on disk in this branch; $elsewhere still has it$(never_had_hedge). Restoring a version this checkout never had is a judgement call, so this is reported rather than applied: check that version out deliberately$switch_to"
    elif [ -z "$available" ]; then
      # No adapter of any name there: the install is short of files, whatever the
      # config says, so a value to switch is not the story.
      if [ -z "$GIT_REASON" ]; then
        evidence="and git has no record of any"
      else
        evidence="and local git history cannot say what was ever there ($GIT_REASON)"
      fi
      add_tier2_finding adapter-unresolved "$CONFIG" "" "adapters.$key is \"$value\" but $(dirname "$path") holds no adapter file at all, $evidence. That reads as an incomplete harness install rather than a config choice: reinstall the harness, or write the adapter — a human's call either way"
    elif [ -z "$GIT_REASON" ]; then
      # History is trustworthy and has never seen the file, so the value names a
      # backend this install does not ship. Offer the switch, not a restore.
      add_tier2_finding adapter-unresolved "$CONFIG" "" "adapters.$key is \"$value\" but $path is not on disk, and git has no record of one either, so the value names a backend this install does not ship. The adapters present are: $available. Make this an adapter switch to one of those, or write the adapter — a human's call either way"
    else
      # The file may simply have gone missing; history cannot say. Offer both,
      # and name what it is that cannot be checked.
      add_tier2_finding adapter-unresolved "$CONFIG" "" "adapters.$key is \"$value\" but $path is not on disk, and local git history cannot say whether it ever was ($GIT_REASON). The adapters present are: $available. Either restore the shipped file — reinstall the harness, or recover it from wherever this install came from — or make this an adapter switch to one of those; a human's call either way"
    fi
  done < "$SELECTED"
fi

# --- check 5: every .claude//.opencode/ stub's .agent/ target exists ----------

# Split by which repair the sub-case has, on the same principle as checks 4 and 8:
#
# - the target is at another .agent/ path: tier 1, retarget the stub there.
# - this branch's own history holds the path: tier 1, restore it from the commit
#   the finding names.
# - this checkout's line never had it, but a ref's tip or some commit does: tier
#   2, naming whichever of the two was verified.
# - nothing holds it: tier 2, both causes named.
#
# The disk rung comes first, and that ordering is what keeps a typo'd stub path
# repairable at all: a path that was never right is precisely the path git has no
# record of, so a ladder that asked git first would answer the commonest cause
# with the weakest evidence.

# agent_namesake <target> — the .agent/ file that is the stub's target under a
# different path, printed so the finding can name it. A target moved without git
# noticing (an untracked rename) still leaves the stub repairable.
#
# Identity is the *distinctive* part of the path, not the bare basename. Two file
# shapes under .agent/ repeat their basename across unrelated skills: every
# skill's file is called SKILL.md, and the adapter files are named for backends
# rather than for skills, so none.md appears in five skills today and favro.md in
# four. Answering a stub for one skill with a *different* skill's file is the
# worst retarget available — and the dispatcher skills, which are the ones that
# reference adapters, are exactly where it would land. So for both shapes the
# match carries the owning skill's directory. For a command, hook or tool the
# basename genuinely is the name of the thing.
#
# The adapters directory is tested first because the two shapes intersect: an
# adapters/SKILL.md answers to both rules, and keyed on the basename it would
# match every *other* skill's adapters/SKILL.md — the cross-skill retarget the
# adapter rule exists to refuse, reintroduced by the rule that came first.
#
# It is also tested against the whole path rather than the immediate parent. "Is
# this file's parent directory called adapters" is not the question; "is this
# file part of some skill's adapters" is, and a file one directory further down
# is just as much another skill's to mis-answer. Everything from the first
# adapters segment on is kept, so the depth carries into the match as well.
#
# Two shapes are left deliberately. A skill directory *named* adapters keys to
# the directory above it, so a move takes it to tier 2 rather than resolving —
# the safe direction, and a skill by that name would already collide with the
# dispatcher convention. And any other basename that came to repeat across
# .agent/ subtrees would need its own qualification; today SKILL.md, none.md and
# favro.md are the only ones that repeat, which is what makes the bare basename
# safe for commands, hooks and tools. A fourth repeating shape belongs here.
# An adapters directory directly under .agent/ belongs to no skill, and the
# pattern it builds cannot match anything under the search root — the safe
# direction, and not a shape the harness has.
#
# The pattern reaches find as a glob, and it is only safe there because the
# target was read off a stub by a grep whose character class excludes every glob
# metacharacter. That restriction is load-bearing here, not incidental.
#
# Scoped to .agent/ for the reason docs_namesake is scoped to docs/: harness
# files live there, and a same-named file in an unrelated package is not the
# target. Check 5 only ever reads .agent/ paths out of a stub, so searching that
# tree is the whole of the scoping.
#
# agent_excluded skips the same class docs_namesake's docs_excluded does: a tree
# install.sh prunes, where a retarget resolves in a harness source repo and is
# broken in every install.
#
# Only ever reached for a stub that is already broken, and it walks one small
# tree, so it costs nothing.
agent_namesake() {
  local base dir pattern cand
  [ -d .agent ] || return 1
  base="$(basename -- "$1")"
  dir="$(dirname -- "$1")"
  if [ "$1" != "${1#*/adapters/}" ]; then
    pattern="$(basename -- "${1%%/adapters/*}")/adapters/${1#*/adapters/}"
  elif [ "$base" = SKILL.md ]; then
    pattern="$(basename -- "$dir")/SKILL.md"
  else
    pattern="$base"
  fi
  while IFS= read -r cand; do
    [ -n "$cand" ] || continue
    agent_excluded "${cand#.agent/}" && continue
    printf '%s' "$cand"
    return 0
  done < <(find .agent -type f -path "*/$pattern" -print 2>/dev/null | LC_ALL=C sort || true)
  return 1
}

for stub in .claude/skills/*/SKILL.md .claude/commands/*.md \
            .opencode/skills/*/SKILL.md .opencode/commands/*.md; do
  [ -f "$stub" ] || continue
  while IFS=: read -r lineno target; do
    # The path character class has to include "." for the .md extension, which
    # also swallows sentence punctuation when a stub mentions a path in prose.
    target="$(printf '%s' "$target" | sed -E 's/[.,;:)]+$//')"
    [ -n "$target" ] || continue
    in_scope "$stub" "$target" || continue
    [ -e "$target" ] && continue
    if elsewhere="$(agent_namesake "$target")"; then
      add_finding stub-target-missing "$stub" "$lineno" "stub references $target, which does not exist; $elsewhere is that file under another path, so retarget the stub there"
    elif held="$(git_head_holds "$target")"; then
      add_finding stub-target-missing "$stub" "$lineno" "stub references $target, which does not exist; $held still has that file, so restore it"
    elif other="$(git_other_ref_holds "$target")"; then
      add_tier2_finding stub-target-missing "$stub" "$lineno" "stub references $target, which is not on disk in this branch; $other still has it$(never_had_hedge). Restoring a version this checkout never had is a judgement call, so this is reported rather than applied: check that version out deliberately, or have a human name the intended target"
    else
      # Both causes are harness-side, and naming only one would send the reader
      # to the wrong place: a typo'd path is an upstream template defect, half an
      # install is a reinstall. Neither is a project defect, and neither is
      # reachable from a correct release of a correctly-installed harness.
      if [ -z "$GIT_REASON" ]; then hedge=""; else hedge=" ($GIT_REASON, so its silence is not proof)"; fi
      add_tier2_finding stub-target-missing "$stub" "$lineno" "stub references $target, which does not exist, and neither the .agent/ tree nor local git history holds that file$hedge; either the stub shipped with a typo'd path or the install landed only half of a skill. Both are harness-side, so reinstall the harness or report it upstream — or have a human name the intended target"
    fi
  done < <(grep -IoEn '\.agent/[A-Za-z0-9_./-]+' "$stub" || true)
done

# --- check 6: manifest scripts vs. CLAUDE.md's Common Commands ----------------

# package.json is the only manifest with a portable list of named scripts; other
# ecosystems' equivalents cannot be compared without guessing, so they are left to
# tier 2. Either side missing is a legitimate state (an un-bootstrapped or
# non-node repo), not drift.
#
# Both directions are two differences over the same pair of sets, so neither can
# report a name the other one accepted. Only the unambiguous "<runner> run
# <name>" form is read out of the docs; the bare
# "pnpm build" shorthand collides with the runners' own subcommands and is left
# to tier 2. npm lifecycle hooks never appear in docs, so they leave the
# manifest side rather than being reported as undocumented.
#
# A manifest that is empty, does not parse, or is the wrong shape is a defect in
# the *product's* manifest rather than harness drift. The harness must never
# rewrite the product's manifest to make its own audit pass, and it cannot
# compare against a file it cannot read, so that state is a stderr diagnostic and
# no finding — said out loud, because a check that quietly does nothing reads as
# a pass. Each shape is described by what was actually found, so an unparseable
# manifest and a manifest that parses to an array are never confused.
#
# lock_runner — the package runner implied by the lockfiles present, or nothing
# when none or several are. Several lockfiles is a genuinely ambiguous repo, and
# a guess there would write a row naming the wrong runner. Two lockfiles naming
# the *same* runner are one runner: the seen-list makes that hold whatever order
# the pairs are listed in, where comparing against the previous match alone would
# only have held while duplicates stayed adjacent.
# runner_list <file> — the runner names in that file on one line, for a
# diagnostic that has to say which ones it found.
runner_list() {
  tr '\n' ' ' < "$1" | sed 's/ $//'
}

lock_runner() {
  local pair f r seen="" n=0
  for pair in package-lock.json:npm npm-shrinkwrap.json:npm pnpm-lock.yaml:pnpm \
              yarn.lock:yarn bun.lockb:bun bun.lock:bun; do
    f="${pair%%:*}"
    r="${pair##*:}"
    [ -f "$f" ] || continue
    case " $seen " in *" $r "*) continue ;; esac
    seen="${seen:+$seen }$r"
    n=$((n + 1))
  done
  [ "$n" -eq 1 ] && printf '%s' "$seen"
  return 0
}

if [ -f package.json ] && [ -f CLAUDE.md ]; then
  if in_scope package.json CLAUDE.md; then
    # "top:<type>" when the document is not an object at all, the type of
    # .scripts when it is, and "object" when .scripts is simply absent — an
    # object with no scripts compares fine, as an empty set.
    MANIFEST_KIND="$(jq -r 'if type == "object"
                            then (if has("scripts") then (.scripts | type) else "object" end)
                            else "top:" + type end' package.json 2>/dev/null | head -1 || true)"
    if [ ! -s package.json ]; then
      note "package.json is empty, so it states no scripts to compare with the Common Commands section — the project's own manifest to fix, not harness drift; comparison skipped"
    elif [ -z "$MANIFEST_KIND" ]; then
      note "package.json is not valid JSON, so its scripts cannot be compared with the Common Commands section — the project's own manifest to fix, not harness drift; comparison skipped"
    elif [ "$MANIFEST_KIND" != "${MANIFEST_KIND#top:}" ]; then
      note "package.json's top level is of type ${MANIFEST_KIND#top:}, not an object, so it states no \"scripts\" to compare with the Common Commands section — the project's own manifest to fix, not harness drift; comparison skipped"
    elif [ "$MANIFEST_KIND" != object ]; then
      note "package.json's \"scripts\" field is of type $MANIFEST_KIND and not an object, so its scripts cannot be compared with the Common Commands section — the project's own manifest to fix, not harness drift; comparison skipped"
    else
      { jq -r '(.scripts // {}) | keys[]' package.json \
        | grep -vxE 'prepare|prepublishOnly|preinstall|postinstall|prepack|postpack' \
        | grep -v '^$' \
        || true; } | LC_ALL=C sort -u > "$WORK/scripts.txt"

      awk '
        /^##[[:space:]]+Common Commands/ { inside = 1; next }
        inside && /^##[[:space:]]/ { exit }
        inside { print }
      ' CLAUDE.md > "$WORK/section.txt"

      { grep -oE '(npm|pnpm|yarn|bun)[[:space:]]+run[[:space:]]+[A-Za-z0-9_:.+-]+' "$WORK/section.txt" \
        || true; } > "$WORK/rows.txt"

      { sed -E 's/[.,;:)]+$//' "$WORK/rows.txt" | awk '{ print $NF }' | grep -v '^$' \
        || true; } | LC_ALL=C sort -u > "$WORK/documented.txt"

      # The runner a new row would have to name, read off the repo and never
      # guessed. Three signals, layered so that a weaker one can only ever fill
      # a silence the stronger one left:
      #
      #   1. the runner the section's "<runner> run <name>" rows use. Those are
      #      commands, and they are the strongest statement the repo makes about
      #      how it is driven. Rows that disagree settle nothing and stop here:
      #      falling through would let a later signal propose a runner no row
      #      uses.
      #   2. only where there is no such row at all, a runner named anywhere in
      #      the section — a bare "pnpm dev" names it just as plainly. This
      #      backstops signal 1 and never overrules it, because a runner in a
      #      comment, in a lockfile filename or in an aside is not a command.
      #      (The bare form still stays out of the script-*name* comparison
      #      above, where it collides with the runners' own subcommands.)
      #   3. packageManager, then the lockfile on disk — reached both where the
      #      section names no runner and where it *mentions* two. Two mentions
      #      is not two commands conflicting: the same reasoning that stops a
      #      mention overruling a row also stops it hard-stopping the search,
      #      since packageManager is a machine-readable declaration of how the
      #      repo is driven and outranks prose noise rather than being outranked
      #      by it. Only disagreeing rows stop the search, because choosing
      #      between two of the section's own commands is editorial.
      #
      # The word boundaries are ours rather than grep's -w, which treats "-" and
      # "." as boundaries and would read npm-run-all, pnpm-lock.yaml and
      # yarn.lock as runner names. Splitting on everything *except* those and
      # then trimming a trailing full stop keeps "use pnpm." a mention while
      # "pnpm-lock.yaml", "--npm" and a line-broken "pnpm-" are none. Trailing
      # only: a leading "." belongs to its word, as in ".npmrc". Matching is
      # case-sensitive and stays that way — under-counting here can only move
      # the decision to a stronger signal, never suppress a row-add.
      RUNNER=""
      RUNNER_UNSETTLED=""
      { awk '{ print $1 }' "$WORK/rows.txt" | LC_ALL=C sort -u \
        || true; } > "$WORK/row-runners.txt"
      { LC_ALL=C tr -c 'A-Za-z0-9_.-' '\n' < "$WORK/section.txt" \
        | sed -E 's/\.+$//' \
        | grep -xE 'npm|pnpm|yarn|bun' | LC_ALL=C sort -u \
        || true; } > "$WORK/named-runners.txt"
      ROW_RUNNERS="$(grep -c . "$WORK/row-runners.txt" || true)"
      NAMED_RUNNERS="$(grep -c . "$WORK/named-runners.txt" || true)"
      if [ "$ROW_RUNNERS" = 1 ]; then
        RUNNER="$(cat "$WORK/row-runners.txt")"
      elif [ "$ROW_RUNNERS" != 0 ]; then
        RUNNER_UNSETTLED=rows
      elif [ "$NAMED_RUNNERS" = 1 ]; then
        RUNNER="$(cat "$WORK/named-runners.txt")"
      else
        PM="$(jq -r '.packageManager // empty' package.json | sed 's/@.*//')"
        case "$PM" in npm|pnpm|yarn|bun) RUNNER="$PM" ;; esac
        [ -n "$RUNNER" ] || RUNNER="$(lock_runner)"
        # Nothing downstream settled it, and the section did name more than one:
        # that is what the diagnostic should say happened.
        [ -n "$RUNNER" ] || [ "$NAMED_RUNNERS" = 0 ] || RUNNER_UNSETTLED=mentions
      fi

      # Adding a row means writing "<runner> run <name>", so the runner is part
      # of the repair. With none of the three signals settling it there is no
      # repair, and the row-add is not reported at all. The reverse direction
      # below is unaffected: removing or rephrasing a bogus row needs no runner.
      { LC_ALL=C comm -23 "$WORK/scripts.txt" "$WORK/documented.txt" || true; } > "$WORK/undocumented.txt"
      if [ -n "$RUNNER" ]; then
        while IFS= read -r script; do
          [ -n "$script" ] || continue
          add_finding common-commands CLAUDE.md "" "package.json script \"$script\" is absent from the Common Commands section (add a \"$RUNNER run $script\" row)"
        done < "$WORK/undocumented.txt"
      else
        SUPPRESSED="$(grep -c . "$WORK/undocumented.txt" || true)"
        if [ "$SUPPRESSED" != 0 ]; then
          case "$RUNNER_UNSETTLED" in
            rows)
              note "the Common Commands section's \"<runner> run <name>\" rows disagree about the package runner ($(runner_list "$WORK/row-runners.txt")), so no row can be written without picking one of them over the other. $SUPPRESSED undocumented script(s) not reported" ;;
            mentions)
              note "the Common Commands section mentions more than one package runner ($(runner_list "$WORK/named-runners.txt")) and has no \"<runner> run <name>\" row to settle which one a new row should use. $SUPPRESSED undocumented script(s) not reported" ;;
            *)
              note "no package runner could be determined — the Common Commands section names none, package.json has no usable packageManager field, and the lockfiles on disk are absent or ambiguous. $SUPPRESSED undocumented script(s) not reported: a row cannot be written without knowing the runner" ;;
          esac
        fi
      fi

      # The more damaging direction: an agent runs something that is not there.
      while IFS= read -r documented; do
        [ -n "$documented" ] || continue
        add_finding common-commands CLAUDE.md "" "Common Commands documents \"$documented\", which is not a package.json script (if this is prose, rephrase so it does not read as a runnable command)"
      done < <(LC_ALL=C comm -13 "$WORK/scripts.txt" "$WORK/documented.txt")
    fi
  fi
else
  note "package.json and/or CLAUDE.md absent — Common Commands check skipped"
fi

# --- check 8: bundle-relative cross-links resolve ----------------------------

# Links of the form (/docs/x.md) resolve from the repo root. Fenced code blocks
# are skipped: documentation-system.md and update-docs both demonstrate the syntax
# with a deliberately fictional /docs/some-other-page.md.
#
# Split by which repair the sub-case has, on the same principle as check 4:
#
# - the doc is under docs/ at another linkable path, or this branch's own history
#   has the path (so it was deleted or renamed away): tier 1. Retargeting or
#   removing the link is mechanical, and disk and this branch's history say which.
# - a ref's tip or some commit has it: tier 2, naming whichever was verified.
#   Whether that doc is arriving or the link is stale is not something a walk of
#   this branch can tell.
# - nothing has it: tier 2. Writing the missing doc and dropping the link are
#   both defensible, and choosing between them is a human's call.
#
# docs_namesake <path> — the doc of that basename under docs/, if there is one
# that could actually be linked, printed so the finding can name where it is. A
# doc moved without git noticing (an untracked rename) still leaves the link
# repairable. Three scoping rules, each of which a wrong answer would turn into a
# bad auto-repair:
#
# - only for a target under docs/. A link that never pointed into docs/ must not
#   be answered with a doc that happens to share its name.
# - docs_excluded paths are skipped, the same rule the index checks use:
#   docs/intent and docs/specs are pruned by install.sh, so a retarget into them
#   resolves in a harness source repo and is broken in every install.
# - docs/ only, never the whole tree: a same-named file in an unrelated package
#   is not the missing doc.
#
# Only ever reached for a link that is already broken, and it walks one small
# tree, so it costs nothing.
docs_namesake() {
  local base cand
  case "$1" in docs/*) ;; *) return 1 ;; esac
  base="$(basename -- "$1")"
  [ -d docs ] || return 1
  while IFS= read -r cand; do
    [ -n "$cand" ] || continue
    docs_excluded "${cand#docs/}" && continue
    printf '%s' "$cand"
    return 0
  done < <(find docs -type f -name "$base" -print 2>/dev/null | LC_ALL=C sort || true)
  return 1
}

while IFS= read -r f; do
  case "$f" in *.md) ;; *) continue ;; esac
  while IFS=: read -r lineno target; do
    stripped="${target%%#*}"
    in_scope "$f" "${stripped#/}" || continue
    [ -e ".${stripped}" ] && continue
    if elsewhere="$(docs_namesake "${stripped#/}")"; then
      add_finding cross-link "$f" "$lineno" "bundle-relative link to $stripped does not resolve; a file of that name is at $elsewhere, so retarget the link there or remove it"
    elif held="$(git_head_holds "${stripped#/}")"; then
      add_finding cross-link "$f" "$lineno" "bundle-relative link to $stripped does not resolve, but $held has that path, so restore the file, retarget the link, or remove it"
    elif other="$(git_other_ref_holds "${stripped#/}")"; then
      add_tier2_finding cross-link "$f" "$lineno" "bundle-relative link to $stripped does not resolve here, and $other has it while nothing in this branch does$(never_had_hedge); whether that doc is arriving or the link is stale is a human's call"
    else
      if [ -z "$GIT_REASON" ]; then hedge=""; else hedge=" ($GIT_REASON, so its silence is not proof)"; fi
      add_tier2_finding cross-link "$f" "$lineno" "bundle-relative link to $stripped does not resolve, and neither docs/ nor local git history holds a linkable doc of that name$hedge; writing the missing doc and dropping the link are both defensible, so a human chooses"
    fi
  done < <(awk '
    /^[[:space:]]*```/ { fence = !fence; next }
    fence { next }
    {
      line = $0
      while (match(line, /\(\/[A-Za-z0-9_.\/-]+\.md(#[A-Za-z0-9_-]+)?\)/)) {
        printf "%d:%s\n", NR, substr(line, RSTART + 1, RLENGTH - 2)
        line = substr(line, RSTART + RLENGTH)
      }
    }
  ' "$f")
done < <(harness_paths)

# --- report ------------------------------------------------------------------

note "$(wc -l < "$FINDINGS" | tr -d ' ') tier-1 finding(s), $(wc -l < "$FINDINGS2" | tr -d ' ') tier-2 finding(s)"

# `findings` holds tier 1 and only tier 1 — it is the array a ship gate reads,
# and `gatingTier` names the tier that gates so that stays explicit. It is not
# called `tier`: on a document that can also carry tier-2 findings, a bare
# `tier: 1` reads as a claim about what the run covered. Tier-2 findings are a
# sibling array a gate has to ask for by name, which is what keeps "tier 2 never
# gates anything" true by construction rather than by discipline. The second
# array is why `schema` is 2: a consumer that read every finding out of
# `findings` would otherwise silently stop seeing the sub-cases that moved.
jq -s \
  --arg mode "$MODE" \
  --arg base "$BASE" \
  --arg root "$ROOT" \
  --arg config "$CONFIG" \
  --argjson bootstrapped "$BOOTSTRAPPED" \
  --slurpfile tier2 "$FINDINGS2" \
  '{
    tool: "audit-harness",
    schema: 2,
    gatingTier: 1,
    mode: $mode,
    base: (if $base == "" then null else $base end),
    root: $root,
    bootstrapped: $bootstrapped,
    config: (if $config == "" then null else $config end),
    findings: .,
    tier2Findings: $tier2,
    summary: {
      findings: length,
      byCheck: (group_by(.check) | map({ key: .[0].check, value: length }) | from_entries),
      tier2Findings: ($tier2 | length),
      tier2ByCheck: ($tier2 | group_by(.check) | map({ key: .[0].check, value: length }) | from_entries)
    }
  }' "$FINDINGS"

exit 0
