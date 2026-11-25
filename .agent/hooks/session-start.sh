#!/bin/bash
# agent-skills session start hook
# Injects the using-agent-skills meta-skill into every new session

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
SKILLS_DIR="$(dirname "$SCRIPT_DIR")/skills"
META_SKILL="$SKILLS_DIR/using-agent-skills/SKILL.md"

if ! command -v jq >/dev/null 2>&1; then
  echo 'agent-skills: jq is required for the session-start hook but was not found on PATH. Install jq (e.g. `brew install jq` or `apt-get install jq`) to enable meta-skill injection. Skills remain available individually.'
  exit 0
fi

if [ -f "$META_SKILL" ]; then
  jq -cn --rawfile content "$META_SKILL" '{
    hookSpecificOutput: {
      hookEventName: "SessionStart",
      additionalContext: ("agent-skills loaded. Use the skill discovery flowchart to find the right skill for your task.\n\n" + $content)
    }
  }'
else
  echo 'agent-skills: using-agent-skills meta-skill not found. Skills may still be available individually.'
fi
