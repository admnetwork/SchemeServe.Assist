#!/usr/bin/env bash
# The full gate: build, all unit tests, and e2e. Usage: pnpm gate
# tools/gate.sh --passed runs nothing. It exits 0 if the gate passed before for the content of HEAD, and 1 if not.
# It joins the queue of the machine by itself. When a commit passes, the gate records it in the git folder that all
# worktrees share. So of several sessions that wait for the same commit, only the first one runs the gate.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../ss-assist-app"
if [[ "${1:-}" != "--passed" && -z "${HARNESS_HEAVY_HELD:-}" ]]; then
  # One gate at a time, also on a machine that runs several heavy commands at the same time. So a gate that waited for the
  # same content finds the record. Exit code 75 means that nothing ran. The lock is on an open file, not on a parent
  # process: this process becomes run-heavy.sh, so a signal still reaches it, and the lock lasts as long as the run.
  if command -v flock >/dev/null; then
    exec 9> "$(git rev-parse --path-format=absolute --git-common-dir)/assist-gate.lock"
    if ! flock -n 9; then
      echo "gate: another gate runs. This one waits, 60 minutes at most." >&2
      flock -w 3600 9 || { echo "gate: the other gate did not end. Nothing ran." >&2; exit 75; }
    fi
  fi
  exec "$(git rev-parse --show-toplevel)/.agent/tools/run-heavy.sh" --max-wait 3600 -- "$PWD/../tools/gate.sh"
fi

# The tests of these tools run in the full suite. tools/gate.test.mjs fails when a script in tools/ is not in the list.
TOOLS=(tools/copy-files.sh tools/copy-files.test.mjs tools/copy-to-workers.sh tools/gate.sh tools/gate.test.mjs tools/test-changed.mjs tools/test-changed.test.mjs)
uncommitted() { git status --porcelain --untracked-files=all -- . "${TOOLS[@]/#/:/}"; }
if [[ -n "$(uncommitted)" ]]; then
  echo "gate: ss-assist-app/ or a tool in tools/ has uncommitted changes. Commit them first. Nothing ran." >&2
  exit 2
fi
record="$(git rev-parse --path-format=absolute --git-common-dir)/assist-gate-passed"
commit="$(git rev-parse HEAD)"
# The key covers the package, the tools, and the files outside the package that tests read. So a commit that changes only the harness, CLAUDE.md, a
# spec, or another doc needs no new run. tools/gate.test.mjs fails when a test reads a file that is not in the list.
READ_BY_TESTS=(docs/rewrite-brief.md docs/acturis-conventions.md docs/schemeserve-rules.md docs/schemeserve-rules design/handoff)
tree="$({ git rev-parse HEAD:./; git ls-tree -r HEAD "${TOOLS[@]/#/:/}" "${READ_BY_TESTS[@]/#/:/}"; } | git hash-object --stdin)"
if [[ -f "$record" ]] && grep -q "^$tree " "$record"; then
  echo "gate: this content passed before: $(grep "^$tree " "$record" | tail -n 1)"
  exit 0
fi
if [[ "${1:-}" == "--passed" ]]; then
  echo "gate: no pass is recorded for commit ${commit:0:8}."
  exit 1
fi

# An exported e2e setting of the shell could make the e2e run check less, and the gate would still record a pass.
unset ASSIST_E2E_AI_MODE ASSIST_E2E_CORPUS ASSIST_E2E_RECORDINGS_DIR
pnpm build
pnpm test
# The gate has its own ports, so a pnpm e2e of another session can run beside it.
ASSIST_E2E_PORT="${ASSIST_E2E_PORT:-8795}" ASSIST_E2E_RECORDER_PORT="${ASSIST_E2E_RECORDER_PORT:-8796}" pnpm e2e
if [[ "$(git rev-parse HEAD)" != "$commit" || -n "$(uncommitted)" ]]; then
  echo "gate: the files changed during the run, so the pass is not recorded." >&2
  exit 2
fi
echo "$tree $commit $(date '+%Y-%m-%d %H:%M')" >> "$record"
echo "gate: passed at ${commit:0:8}."
