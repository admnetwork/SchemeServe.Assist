#!/bin/bash
# Classifies every harness-owned file for an upgrade: what may be updated
# safely, what a human has to merge, what is new, and what must be left alone.
# JSON on stdout, diagnostics on stderr. Reads only — it writes nothing, ever.
#
# Usage:
#   .agent/tools/upgrade-plan.sh --local <dir> --upstream <dir> [--baseline <dir>]
#
# <upstream> is a checkout of the newer harness template that already exists on
# disk. **This tool never contacts the network.** Cloning templateOrigin is the
# upgrade-harness skill's job, because the transport has to be pinned and a
# project-owned config value is being fed to git; keeping the clone out of here
# means every tool in this harness stays offline, which is a claim made in
# several places and worth keeping literally true.
#
# The baseline is what makes the classification safe: it is the state the harness
# was in *as installed*, so a local file that still matches it was never edited
# and can be overwritten without losing anything. Three sources, in order:
#
#   --baseline <dir>   a checkout of the template commit this install came from
#   the local manifest .agent/harness-manifest.json, written at release
#   nothing            every changed file is treated as locally edited
#
# That last case is not a degradation to paper over — it is every install made
# before the manifest existed. With no baseline, nothing can be *proved*
# pristine, so nothing is auto-updated and every upstream change is routed to
# the merge bucket for a human. Safe by construction rather than by warning.
#
# Buckets:
#   update   pristine locally, changed upstream          -> safe to overwrite
#   merge    edited locally AND changed upstream          -> human merges, never overwritten
#   keep     edited locally, upstream unchanged           -> nothing to do
#   add      absent locally and from the baseline         -> genuinely new upstream
#   absent   absent locally but present in the baseline   -> a local deletion; report, never re-add
#   removed  present locally, absent upstream            -> report, never delete
#   current  identical                                    -> counted only
#
# The `absent` bucket is the one a two-input rule gets wrong. "New upstream" and
# "deliberately removed by bootstrap" are both locally absent, and only the
# baseline separates them: a path the baseline holds *shipped* to this project,
# so its absence is a deletion and never an addition. Re-adding it would
# resurrect every declined optional skill and both copies of harness-init.md.
#
# Exits 0 with a plan (buckets are data, not failure), 2 on an internal error:
# no jq or sha256sum, an unknown or missing argument, an unreadable directory, or
# an upstream manifest that does not match its own tree.

set -uo pipefail

die()  { printf 'upgrade-plan: %s\n' "$1" >&2; exit 2; }
note() { printf 'upgrade-plan: %s\n' "$1" >&2; }

LOCAL=""; UPSTREAM=""; BASEDIR=""
while [ $# -gt 0 ]; do
  case "$1" in
    --local)    LOCAL="${2:-}";    shift 2 ;;
    --upstream) UPSTREAM="${2:-}"; shift 2 ;;
    --baseline) BASEDIR="${2:-}";  shift 2 ;;
    *) die "unknown argument: $1" ;;
  esac
done

command -v jq        >/dev/null 2>&1 || die "jq is required but was not found on PATH"
command -v sha256sum >/dev/null 2>&1 || die "sha256sum is required but was not found on PATH"

[ -n "$LOCAL" ]    || die "--local is required"
[ -n "$UPSTREAM" ] || die "--upstream is required"
[ -d "$LOCAL" ]    || die "--local is not a readable directory: $LOCAL"
[ -d "$UPSTREAM" ] || die "--upstream is not a readable directory: $UPSTREAM"
if [ -n "$BASEDIR" ] && [ ! -d "$BASEDIR" ]; then
  die "--baseline is not a readable directory: $BASEDIR"
fi

LOCAL="$(cd "$LOCAL" && pwd)"
UPSTREAM="$(cd "$UPSTREAM" && pwd)"
[ -n "$BASEDIR" ] && BASEDIR="$(cd "$BASEDIR" && pwd)"

MANIFEST_REL=".agent/harness-manifest.json"
CONFIG_REL=".agent/harness.config.json"

# Same three exclusions gen-manifest.sh makes, for the same reason: each is
# absent in a correct install by design, so classifying it would send a human to
# look at something that is meant to be missing. Kept in step with that tool's
# manifest_excluded() — a fourth entry belongs in both.
excluded() {
  case "$1" in
    .agent/tools/tests|.agent/tools/tests/*) return 0 ;;
    .agent/harness-init-placeholder.config.json) return 0 ;;
    "$MANIFEST_REL") return 0 ;;
  esac
  return 1
}

# Harness-owned trees only. Nothing project-owned is even enumerated, so
# invariant 5 holds by construction: CLAUDE.md, harness.config.json and docs/
# cannot appear in a bucket because they are never candidates. harness.config.json
# lives under .agent/, so it is named out explicitly.
harness_files() {
  local d="$1" t f
  # Same source scope as install.sh and gen-manifest.sh, including OpenCode
  # commands/plugins but never its generated dependencies or package files.
  for t in .agent .claude .opencode/commands .opencode/plugins; do
    [ -d "$d/$t" ] || continue
    while IFS= read -r f; do
      f="${f#"$d"/}"
      [ "$f" = "$CONFIG_REL" ] && continue
      excluded "$f" && continue
      printf '%s\n' "$f"
    done < <(find "$d/$t" -type f -print)
  done
  return 0
}

hash_of() { sha256sum -- "$1" 2>/dev/null | cut -d' ' -f1; }

# --- the upstream manifest must match its own tree -------------------------
# A stale upstream manifest is the silent failure this whole check exists to
# prevent: it does not error, it just makes every pristine file look edited, so
# the upgrade quietly stops updating anything. Refuse rather than degrade.
if [ -f "$UPSTREAM/$MANIFEST_REL" ]; then
  STALE=0
  while IFS= read -r f; do
    rec="$(jq -r --arg p "$f" '.files[$p] // empty' "$UPSTREAM/$MANIFEST_REL" 2>/dev/null)"
    act="$(cd "$UPSTREAM" && hash_of "$f")"
    [ "$rec" = "$act" ] || { note "upstream manifest disagrees with its own tree: $f"; STALE=$((STALE + 1)); }
  done < <(cd "$UPSTREAM" && harness_files .)
  if [ "$STALE" -gt 0 ]; then
    die "upstream manifest is stale ($STALE file(s)) — it was not regenerated before release, so no file there can be trusted as a baseline; run gen-manifest.sh in the upstream checkout"
  fi
fi

# --- decide the baseline ---------------------------------------------------
BASELINE_KIND="none"
BASELINE_KEYS=""
if [ -n "$BASEDIR" ]; then
  BASELINE_KIND="directory"
  BASELINE_KEYS="$(cd "$BASEDIR" && harness_files .)"
elif [ -f "$LOCAL/$MANIFEST_REL" ] && jq -e . "$LOCAL/$MANIFEST_REL" >/dev/null 2>&1; then
  BASELINE_KIND="manifest"
  BASELINE_KEYS="$(jq -r '.files // {} | keys[]' "$LOCAL/$MANIFEST_REL")"
else
  note "no baseline: this install carries no $MANIFEST_REL and no --baseline was given, so no file can be proved unedited — every upstream change is routed to merge rather than update"
fi

# baseline_hash <path> — the file's hash as installed, or empty if the baseline
# does not hold it.
baseline_hash() {
  case "$BASELINE_KIND" in
    directory) [ -f "$BASEDIR/$1" ] && (cd "$BASEDIR" && hash_of "$1") ;;
    manifest)  jq -r --arg p "$1" '.files[$p] // empty' "$LOCAL/$MANIFEST_REL" ;;
    *)         : ;;
  esac
}

# absent_reason <path> — why a file the baseline shipped is no longer on disk.
# Read off the repo, never guessed: harness-init's two paths are fixed and known,
# and a declined optional skill is recorded in the config's optionalSkills.
# Anything else is reported as unexplained rather than assigned a cause.
absent_reason() {
  local p="$1" cfg="$LOCAL/$CONFIG_REL" skill=""
  case "$p" in
    .agent/commands/harness-init.md|.claude/commands/harness-init.md)
      printf 'removed by /harness-init Step 6 self-removal; re-adding it would reinstate a one-time bootstrap command'
      return 0 ;;
  esac
  case "$p" in
    .agent/skills/*/*|.claude/skills/*/*) skill="${p#*skills/}"; skill="${skill%%/*}" ;;
  esac
  if [ -n "$skill" ] && [ -f "$cfg" ]; then
    local key=""
    case "$skill" in
      graphify|query-graphify) key="graphify" ;;
      fetch-api-spec) key="apiSpecFetch" ;;
    esac
    # No `// empty` here: jq's alternative operator treats `false` as absent, so
    # `.optionalSkills[$k] // empty` yields nothing for exactly the declined case
    # this branch is looking for. Read the value and compare it.
    if [ -n "$key" ] && [ "$(jq -r --arg k "$key" '.optionalSkills[$k]' "$cfg" 2>/dev/null)" = "false" ]; then
      printf 'optional skill declined at bootstrap (optionalSkills.%s is false); re-adding it would undo that choice' "$key"
      return 0
    fi
  fi
  printf 'shipped with this install and no longer on disk, with nothing in the repo saying why — a human decides whether it was removed on purpose'
}

# --- classify -------------------------------------------------------------
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
: > "$TMP/rows"
CURRENT=0

# Candidate set: every path any of the three sides knows about.
{ (cd "$UPSTREAM" && harness_files .); (cd "$LOCAL" && harness_files .); printf '%s\n' "$BASELINE_KEYS"; } \
  | grep -v '^$' | LC_ALL=C sort -u > "$TMP/candidates"

while IFS= read -r p; do
  excluded "$p" && continue
  [ "$p" = "$CONFIG_REL" ] && continue

  u=""; l=""; b=""
  [ -f "$UPSTREAM/$p" ] && u="$(cd "$UPSTREAM" && hash_of "$p")"
  [ -f "$LOCAL/$p" ]    && l="$(cd "$LOCAL" && hash_of "$p")"
  b="$(baseline_hash "$p")"

  if [ -z "$u" ]; then
    # Present locally, gone upstream. Never deleted — invariant 6.
    [ -n "$l" ] && printf '%s\t%s\t%s\n' removed "$p" "absent from the upstream template; never deleted here" >> "$TMP/rows"
    continue
  fi

  if [ -z "$l" ]; then
    if [ -n "$b" ]; then
      printf '%s\t%s\t%s\n' absent "$p" "$(absent_reason "$p")" >> "$TMP/rows"
    elif [ "$BASELINE_KIND" = "none" ]; then
      # No baseline at all, so "new upstream" and "removed on purpose" are the
      # same observation here. Still an add — refusing every addition would make
      # a baseline-less upgrade useless — but flagged unverified, and the skill
      # must confirm the bucket rather than apply it. Verified empirically: a
      # bootstrapped pre-manifest install puts both harness-init.md copies and a
      # declined optional skill in this bucket, and applying it unasked would
      # resurrect all three.
      printf '%s\t%s\t%s\n' add "$p" "present upstream and absent here, but with no baseline this cannot be told apart from a file removed on purpose — confirm before adding" >> "$TMP/rows"
    else
      printf '%s\t%s\t%s\n' add "$p" "new in the upstream template since this install" >> "$TMP/rows"
    fi
    continue
  fi

  if [ "$l" = "$u" ]; then CURRENT=$((CURRENT + 1)); continue; fi

  if [ -z "$b" ]; then
    # No baseline for this path: it cannot be proved pristine, so it is treated
    # as edited. Overwriting on an assumption is the one thing never done here.
    printf '%s\t%s\t%s\n' merge "$p" "changed upstream, and no baseline is available to prove this copy unedited" >> "$TMP/rows"
  elif [ "$l" = "$b" ]; then
    printf '%s\t%s\t%s\n' update "$p" "unedited since install and changed upstream; safe to overwrite" >> "$TMP/rows"
  elif [ "$b" = "$u" ]; then
    printf '%s\t%s\t%s\n' keep "$p" "edited here and unchanged upstream; nothing to do" >> "$TMP/rows"
  else
    printf '%s\t%s\t%s\n' merge "$p" "edited here and changed upstream; merge by hand, never overwrite" >> "$TMP/rows"
  fi
done < "$TMP/candidates"

# --- render ---------------------------------------------------------------
jq -Rn \
  --arg baseline "$BASELINE_KIND" \
  --arg localdir "$LOCAL" \
  --arg upstream "$UPSTREAM" \
  --argjson current "$CURRENT" '
  [inputs | split("\t") | {bucket: .[0], path: .[1], reason: .[2]}] as $rows
  | {
      tool: "upgrade-plan",
      schema: 1,
      baseline: $baseline,
      addsVerified: ($baseline != "none"),
      local: $localdir,
      upstream: $upstream,
      buckets: (
        ( ["update","merge","keep","add","absent","removed"]
          | map(. as $b | {key: $b, value: [$rows[] | select(.bucket == $b) | {path, reason}]})
          | from_entries )
        + {current: $current}
      ),
      summary: (
        ["update","merge","keep","add","absent","removed"]
        | map(. as $b | {key: $b, value: [$rows[] | select(.bucket == $b)] | length})
        | from_entries
        | . + {current: $current}
      )
    }
' < "$TMP/rows"

note "$(wc -l < "$TMP/rows" | tr -d ' ') file(s) classified, $CURRENT already current"
exit 0
