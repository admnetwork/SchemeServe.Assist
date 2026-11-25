#!/bin/bash
# Blocks any invocation of a CLI tool named in harness.config.json's blockedCliTools
# array, in any form: az login, sudo env az ..., /usr/bin/az ..., (az ...),
# FOO=x az ..., foo && az ..., echo x | az ...
# Splitting on command separators first avoids false positives on commands that
# merely contain the string (e.g. grep 'az login', a path like /opt/azores/bin).
# No-ops entirely when blockedCliTools is empty or the config doesn't exist yet.

CONFIG="${CLAUDE_PROJECT_DIR}/.agent/harness.config.json"
[ -f "$CONFIG" ] || CONFIG="${CLAUDE_PROJECT_DIR}/.agent/harness-init-placeholder.config.json"
[ -f "$CONFIG" ] || exit 0

TOOLS=$(jq -r '.blockedCliTools // [] | .[]' "$CONFIG" 2>/dev/null)
[ -z "$TOOLS" ] && exit 0

COMMAND=$(jq -r '.tool_input.command // empty')

blocked_tool=""
while IFS= read -r seg; do
  while :; do
    new=$(printf '%s' "$seg" | sed -E 's/^[[:space:]]*[(]*[[:space:]]*//; s/^(sudo|env|nice|time|xargs|command)([[:space:]]+|$)//; s/^[A-Za-z_][A-Za-z0-9_]*=[^[:space:]]*[[:space:]]+//')
    [ "$new" = "$seg" ] && break
    seg=$new
  done
  while IFS= read -r tool; do
    [ -z "$tool" ] && continue
    if printf '%s' "$seg" | grep -qE "^([^[:space:]]*/)?${tool}([[:space:]]|\$)"; then
      blocked_tool="$tool"
      break 2
    fi
  done <<< "$TOOLS"
done < <(printf '%s\n' "$COMMAND" | tr ';|&`' '\n' | sed 's/\$(/\n/g')

if [ -n "$blocked_tool" ]; then
  jq -n --arg tool "$blocked_tool" '{
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: ("CLI tool \"" + $tool + "\" is blocked by hook policy (see .agent/harness.config.json blockedCliTools)")
    }
  }'
else
  exit 0  # no decision; normal permission flow applies
fi
