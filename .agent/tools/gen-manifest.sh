#!/bin/bash
# Generates and verifies .agent/harness-manifest.json — a sha256 per
# harness-owned file, which is the baseline `upgrade-harness` needs to tell
# "this project edited the file" from "the template changed the file". Without a
# shipped baseline those two are the same observation.
#
# Two modes:
#   .agent/tools/gen-manifest.sh            # write the manifest (maintainer, at release)
#   .agent/tools/gen-manifest.sh --check    # verify it matches the tree; exit 1 if not
#
# --check is the staleness gate. The obvious rule — refuse a manifest older than
# the newest harness file — cannot work: it needs mtimes, and mtimes do not
# survive a git clone, where every file gets checkout time. Recomputing the
# hashes and comparing is clone-safe, deterministic, and catches the three ways
# a manifest goes stale: a listed file changed, a harness file was added and
# never listed, a listed file was deleted.
#
# Deliberately carries no generatedAt/timestamp field. --check has to be a pure
# recompute-and-compare, and a timestamp would make every regeneration a diff
# and every comparison need a field exclusion. The git commit dates it.
#
# Scope is harness-owned files only — never CLAUDE.md, harness.config.json or
# anything under docs/. Those belong to the project (invariant 5), and an
# upgrade must not so much as classify them.
#
# Audits $CLAUDE_PROJECT_DIR when set (the same variable the hooks read),
# otherwise the repo this script lives in.
#
# Exits 0 when the manifest was written or verified current, 1 when --check
# found it stale, 2 on an internal error (no jq, no sha256sum, an unknown
# argument, a project directory that is missing or cannot be entered).

set -uo pipefail

ROOT="${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
MANIFEST_REL=".agent/harness-manifest.json"
SCHEMA=1

die() { printf 'gen-manifest: %s\n' "$1" >&2; exit 2; }
note() { printf 'gen-manifest: %s\n' "$1" >&2; }

MODE="write"
while [ $# -gt 0 ]; do
  case "$1" in
    --check) MODE="check"; shift ;;
    *) die "unknown argument: $1" ;;
  esac
done

command -v jq        >/dev/null 2>&1 || die "jq is required but was not found on PATH"
command -v sha256sum >/dev/null 2>&1 || die "sha256sum is required but was not found on PATH"

cd "$ROOT" 2>/dev/null || die "project directory is missing or cannot be entered: $ROOT"

# manifest_excluded <path-relative-to-root> — harness-owned paths that must not
# be listed. Each exclusion exists because listing it would make every install
# report a file as absent-but-shipped, which is exactly the report-only bucket
# the corrected classification table sends a human to look at.
#
# - .agent/tools/tests: install.sh prunes it (EXCLUDE_PATHS), so it is absent in
#   every install by design. The same list audit-harness.sh's agent_excluded()
#   holds; a fourth entry belongs in both.
# - the placeholder config: bootstrap renames it to harness.config.json, so it
#   is absent in every bootstrapped repo by design.
# - the manifest itself: a file cannot carry its own hash.
manifest_excluded() {
  case "$1" in
    .agent/tools/tests|.agent/tools/tests/*) return 0 ;;
    .agent/harness-init-placeholder.config.json) return 0 ;;
    "$MANIFEST_REL") return 0 ;;
  esac
  return 1
}

# The harness-owned trees. Deliberately not the same list as audit-harness.sh's
# harness_paths(): that one also walks docs/ and CLAUDE.md because it checks
# *drift*, which is a property of project-owned files too. This one describes
# only what the template ships and an upgrade may touch.
manifest_paths() {
  local t
  # Match install.sh: OpenCode's generated package files and node_modules are
  # runtime state, not harness sources or upgrade baselines.
  for t in .agent .claude .opencode/commands .opencode/plugins; do
    [ -d "$t" ] && find "$t" -type f -print
  done
  return 0
}

# Emit "path<TAB>sha256" for every in-scope file, sorted by path under the C
# locale so the output is reproducible across machines.
compute() {
  local f h
  while IFS= read -r f; do
    f="${f#./}"
    manifest_excluded "$f" && continue
    h="$(sha256sum -- "$f" 2>/dev/null | cut -d' ' -f1)"
    [ -n "$h" ] || { note "could not hash $f"; continue; }
    printf '%s\t%s\n' "$f" "$h"
  done < <(manifest_paths) | LC_ALL=C sort -t"$(printf '\t')" -k1,1
}

# Build the JSON from the tab-separated pairs. jq assembles the object so a path
# needing escaping cannot break the document.
render() {
  jq -Rn --argjson schema "$SCHEMA" '
    [inputs | split("\t") | {key: .[0], value: .[1]}]
    | {tool: "gen-manifest", schema: $schema, files: from_entries}
  '
}

COMPUTED="$(compute)"
[ -n "$COMPUTED" ] || die "no harness-owned files found under $ROOT/.agent, $ROOT/.claude or $ROOT/.opencode"

if [ "$MODE" = "write" ]; then
  printf '%s\n' "$COMPUTED" | render > "$MANIFEST_REL" || die "could not write $MANIFEST_REL"
  note "$(printf '%s\n' "$COMPUTED" | wc -l | tr -d ' ') harness-owned file(s) hashed into $MANIFEST_REL"
  exit 0
fi

# --check: compare the recorded pairs against the computed ones.
if [ ! -f "$MANIFEST_REL" ]; then
  note "no $MANIFEST_REL — nothing to verify; run this tool with no arguments to write one"
  exit 1
fi
if ! jq -e . "$MANIFEST_REL" >/dev/null 2>&1; then
  note "$MANIFEST_REL is not valid JSON"
  exit 1
fi

RECORDED="$(jq -r '.files // {} | to_entries[] | "\(.key)\t\(.value)"' "$MANIFEST_REL" \
  | LC_ALL=C sort -t"$(printf '\t')" -k1,1)"

if [ "$RECORDED" = "$COMPUTED" ]; then
  note "$MANIFEST_REL is current ($(printf '%s\n' "$COMPUTED" | wc -l | tr -d ' ') file(s))"
  exit 0
fi

# Name every disagreement rather than only the count: a maintainer who forgot to
# regenerate needs to see which files moved, and a stale manifest that failed
# silently is the failure mode this gate exists to prevent.
STALE=0
while IFS=$'\t' read -r path hash; do
  [ -n "$path" ] || continue
  rec="$(jq -r --arg p "$path" '.files[$p] // empty' "$MANIFEST_REL")"
  if [ -z "$rec" ]; then
    note "not in the manifest: $path"; STALE=$((STALE + 1))
  elif [ "$rec" != "$hash" ]; then
    note "hash moved since the manifest was written: $path"; STALE=$((STALE + 1))
  fi
done <<< "$COMPUTED"

while IFS=$'\t' read -r path _; do
  [ -n "$path" ] || continue
  [ -f "$path" ] || { note "in the manifest but not on disk: $path"; STALE=$((STALE + 1)); }
done <<< "$RECORDED"

note "$MANIFEST_REL is stale: $STALE disagreement(s) — regenerate with $0"
exit 1
