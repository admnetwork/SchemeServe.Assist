#!/usr/bin/env bash
# Codex SessionStart bridge for repo-scoped skill loading.

set -u

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd -P)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd -P)"
INPUT_FILE="$(mktemp "${TMPDIR:-/tmp}/codex-session-start.XXXXXX")" || exit 0

cleanup() {
  rm -f "$INPUT_FILE"
}
trap cleanup EXIT HUP INT TERM

cat >"$INPUT_FILE" 2>/dev/null || true

session_cwd=""
if command -v jq >/dev/null 2>&1; then
  session_cwd="$(
    jq -r '.cwd // .session_cwd // .project_dir // .workspace_root // .workspaceRoot // .environment.cwd // empty' "$INPUT_FILE" 2>/dev/null
  )"
fi

if [ -z "$session_cwd" ]; then
  session_cwd="$PWD"
fi

if [ -d "$session_cwd" ]; then
  session_cwd="$(cd "$session_cwd" && pwd -P)"
fi

case "$session_cwd" in
  "$REPO_ROOT"|"$REPO_ROOT"/*) ;;
  *) exit 0 ;;
esac

if [ -f "$SCRIPT_DIR/session-start.sh" ]; then
  bash "$SCRIPT_DIR/session-start.sh"
fi
