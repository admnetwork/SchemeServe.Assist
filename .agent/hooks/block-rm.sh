#!/bin/bash
# Blocks any rm invocation that is both recursive and forced, in any flag form:
# rm -rf, rm -fr, rm -Rf, rm -r -f, rm -vrf, rm --recursive --force,
# sudo env rm -rf, /bin/rm -rf, (rm -rf ...), etc.
# Splitting on command separators first avoids false positives on commands that
# merely contain the string (e.g. grep 'rm -rf').

COMMAND=$(jq -r '.tool_input.command // empty')

blocked=0
while IFS= read -r seg; do
  # Repeatedly strip leading whitespace, subshell parens, and wrappers
  # so `sudo env rm ...` and `(rm ...)` are still inspected.
  while :; do
    new=$(printf '%s' "$seg" | sed -E 's/^[[:space:]]*[(]*[[:space:]]*//; s/^(sudo|env|nice|time|xargs|command)([[:space:]]+|$)//')
    [ "$new" = "$seg" ] && break
    seg=$new
  done
  # Match rm with or without a path prefix (/bin/rm, ./rm)
  printf '%s' "$seg" | grep -qE '^([^[:space:]]*/)?rm([[:space:]]|$)' || continue
  if printf '%s' "$seg" | grep -qE '(^|[[:space:]])(-[[:alnum:]]*[rR][[:alnum:]]*|--recursive)([[:space:]]|$)' \
     && printf '%s' "$seg" | grep -qE '(^|[[:space:]])(-[[:alnum:]]*f[[:alnum:]]*|--force)([[:space:]]|$)'; then
    blocked=1
    break
  fi
done < <(printf '%s\n' "$COMMAND" | tr ';|&`' '\n' | sed 's/\$(/\n/g')

if [ "$blocked" -eq 1 ]; then
  jq -n '{
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: "Destructive command blocked by hook (recursive force rm)"
    }
  }'
else
  exit 0  # no decision; normal permission flow applies
fi
