#!/usr/bin/env bash
# Codex PreToolUse bridge for repo-scoped hooks.

set -u

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd -P)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd -P)"
INPUT_FILE="$(mktemp "${TMPDIR:-/tmp}/codex-pre-tool-use.XXXXXX")" || exit 0
BRIDGED_INPUT_FILE=""

cleanup() {
  rm -f "$INPUT_FILE"
  if [ -n "$BRIDGED_INPUT_FILE" ]; then
    rm -f "$BRIDGED_INPUT_FILE"
  fi
}
trap cleanup EXIT HUP INT TERM

cat >"$INPUT_FILE" 2>/dev/null || true

json_value() {
  local filter="$1"

  command -v jq >/dev/null 2>&1 || return 0
  jq -r "$filter" "$INPUT_FILE" 2>/dev/null
}

session_cwd="$(
  json_value '.cwd // .session_cwd // .project_dir // .workspace_root // .workspaceRoot // .environment.cwd // empty'
)"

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

tool_name="$(
  json_value '.tool_name // .toolName // .tool // .name // .tool_name_slug // empty'
)"
command_text="$(
  json_value '.tool_input.command // .tool_input.cmd // .input.command // .arguments.command // .params.command // empty'
)"

block_input="$INPUT_FILE"
if [ -n "$command_text" ] && command -v jq >/dev/null 2>&1; then
  BRIDGED_INPUT_FILE="$(mktemp "${TMPDIR:-/tmp}/codex-pre-tool-use-bridged.XXXXXX")" || BRIDGED_INPUT_FILE=""
  if [ -n "$BRIDGED_INPUT_FILE" ]; then
    if jq --arg command "$command_text" '.tool_input = (.tool_input // {}) | .tool_input.command = (.tool_input.command // $command)' "$INPUT_FILE" >"$BRIDGED_INPUT_FILE" 2>/dev/null; then
      block_input="$BRIDGED_INPUT_FILE"
    fi
  fi
fi

if [ -f "$SCRIPT_DIR/block-rm.sh" ]; then
  block_output="$(bash "$SCRIPT_DIR/block-rm.sh" <"$block_input")"
  block_status=$?
  if [ -n "$block_output" ]; then
    printf '%s\n' "$block_output"
    exit "$block_status"
  fi
fi

if [ -f "$SCRIPT_DIR/block-heavy.py" ] && command -v python3 >/dev/null 2>&1; then
  heavy_output="$(python3 "$SCRIPT_DIR/block-heavy.py" <"$block_input")"
  if [ -n "$heavy_output" ]; then
    printf '%s\n' "$heavy_output"
    exit 0
  fi
fi

[ -f "$REPO_ROOT/graphify-out/graph.json" ] || exit 0

emit_graphify=0
case "$tool_name" in
  Glob|Grep|fuzzyFileSearch|search) emit_graphify=1 ;;
esac

if printf '%s\n' "$command_text" | grep -Eq '(^|[[:space:];|&])(rg|grep|find|fd)([[:space:]]|$)'; then
  emit_graphify=1
fi

if [ "$emit_graphify" -eq 1 ]; then
  printf '%s\n' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","additionalContext":"graphify: Knowledge graph exists. Read graphify-out/GRAPH_REPORT.md for god nodes and community structure before searching raw files."}}'
fi
