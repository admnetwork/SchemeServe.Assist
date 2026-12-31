#!/usr/bin/env bash
# Runs a heavy command of Assist on a second machine over SSH. Local to this repo, see SKILL.md.
#   run.sh start <branch-or-commit> <name> <command>   the command runs in ss-assist-app/, in fish syntax
#   run.sh wait <name>                                 waits, shows the end of the log, and exits with the code of the run
#   run.sh log <name>                                  shows the full log
#   run.sh land <branch>                               full gate there, then a push to origin/main only if it passes
#   run.sh sync                                        brings the primary checkout here to origin/main, with the build of the land run
#   run.sh hold <reason> | release                     stops sync while a person tests in the primary checkout
#   run.sh status                                      the load, the queue, and the runs on the second machine
# Exit 2: a wrong call or no settings. 5: main moved, or the primary checkout is held or not clean. 3: the worktree there is not clean, or a run still uses it. 4: the install failed. 6: the worktree there moved to another commit during the run, so the result is not valid.
set -uo pipefail

settings="${XDG_CONFIG_HOME:-$HOME/.config}/assist/laptop.env"
if [ ! -f "$settings" ]; then
  echo "laptop: no $settings. Stop and ask the person for LAPTOP_SSH and LAPTOP_REPO. Do not guess a host." >&2
  exit 2
fi
hold="$(dirname "$settings")/primary.hold"
# shellcheck disable=SC1090
. "$settings"
: "${LAPTOP_SSH:?is not set in the settings file}" "${LAPTOP_REPO:?is not set in the settings file}"

remote() { # script on stdin, arguments quoted for the shell there
  local args
  printf -v args '%q ' "$@"
  ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=10 -o ServerAliveInterval=30 "$LAPTOP_SSH" "bash -s -- $args"
}
name_ok() { [[ "${1:-}" =~ ^[a-z0-9][a-z0-9-]*$ ]] || { echo "laptop: a name has small letters, digits, and hyphens only." >&2; exit 2; }; }

case "${1:-}" in
  start)
    [ $# -eq 4 ] || { echo "usage: run.sh start <branch-or-commit> <name> <command>" >&2; exit 2; }
    name_ok "$3"
    # The install needs the pnpm version of this machine. The script keeps its own copy there and changes no global tool.
    pnpm="$(fish -c 'nvm use 22 >/dev/null; and pnpm --version')" || exit 2
    remote "$LAPTOP_REPO" "$2" "$3" "$4" "$pnpm" <<'R'
set -euo pipefail
repo="$HOME/$1"; ref="$2"; name="$3"; cmd="$4"; want="$5"
wt="$repo/.claude/worktrees/remote-run"; runs="$HOME/.cache/assist-runs"; out="$runs/$name"; tools="$HOME/.cache/assist-tools"
mkdir -p "$out"
# The lock covers the time from the check to the pid file. Without it, a second start during the install moved the worktree.
exec 9> "$runs/start.lock"; flock -n 9 || { echo "laptop: another start is in work. Nothing started." >&2; exit 3; }
for pid in "$runs"/*/pid; do
  [ -f "$pid" ] && kill -0 "$(cat "$pid")" 2>/dev/null && { echo "laptop: run $(basename "$(dirname "$pid")") still uses the worktree. Nothing started." >&2; exit 3; }
done
cd "$repo"; git fetch -q origin
sha="$(git rev-parse --verify -q "origin/$ref^{commit}" || git rev-parse --verify "$ref^{commit}")"
if [ -d "$wt" ]; then
  [ -z "$(git -C "$wt" status --porcelain)" ] || { echo "laptop: the worktree there is not clean. Nothing started." >&2; exit 3; }
  git -C "$wt" checkout -q --detach "$sha"
else
  git worktree add -q --detach "$wt" "$sha"
fi
cd "$wt/ss-assist-app"; rm -f "$out/exit" "$out/log" "$out/pid" "$runs/built"
export TOOLS="$tools/node_modules/.bin"
[ "$("$TOOLS/pnpm" --version 2>/dev/null)" = "$want" ] || fish -c "nvm use 22 >/dev/null; and npm install --silent --prefix $tools pnpm@$want" >&2
CI=true fish -c 'nvm use 22 >/dev/null; set -gx PATH $TOOLS $PATH; pnpm install --frozen-lockfile' > "$out/install.log" 2>&1 || { tail -5 "$out/install.log" >&2; exit 4; }
# Ports of its own, so that an e2e run of another session there on the default ports can continue.
export ASSIST_E2E_PORT=8891 ASSIST_E2E_RECORDER_PORT=8892
[ "$(git rev-parse HEAD)" = "$sha" ] || { echo "laptop: the worktree moved from $sha during the install. Nothing started." >&2; exit 6; }
export ASSIST_SHA="$sha"
CMD="$cmd" OUT="$out" setsid nohup bash -c 'echo $$ > "$OUT/pid"; echo "laptop: tests $ASSIST_SHA" > "$OUT/log"; fish -c "nvm use 22 >/dev/null; and set -gx PATH \$TOOLS \$PATH; and $CMD" >> "$OUT/log" 2>&1; code=$?; now="$(git rev-parse HEAD)"; if [ "$now" != "$ASSIST_SHA" ]; then echo "laptop: the worktree moved to $now. This result is not valid." >> "$OUT/log"; code=6; fi; echo $code > "$OUT/exit"; rm -f "$OUT/pid"' > /dev/null 2>&1 < /dev/null 9>&- &
until [ -f "$out/pid" ] || [ -f "$out/exit" ]; do sleep 0.1; done
echo "laptop: started $name at $sha"
R
    ;;
  land)
    [ $# -eq 2 ] || { echo "usage: run.sh land <branch>" >&2; exit 2; }
    # A push with no force: GitHub refuses it if main moved during the gate. The second build is for the case that the gate knows
    # this content already and builds nothing.
    exec "$0" start "$2" land 'if not git merge-base --is-ancestor origin/main HEAD; echo "laptop: merge main into the branch first. Nothing ran."; exit 5; end; pnpm gate; and pnpm build; and test (git rev-parse HEAD) = $ASSIST_SHA; and test -z "$(git status --porcelain)"; and echo $ASSIST_SHA > ~/.cache/assist-runs/built; and git push origin $ASSIST_SHA:refs/heads/main; and echo "laptop: origin/main is now $ASSIST_SHA"'
    ;;
  hold) [ $# -eq 2 ] || { echo "usage: run.sh hold <reason>" >&2; exit 2; }; echo "$(date '+%Y-%m-%d %H:%M') $2" > "$hold"; echo "laptop: held. $2" ;;
  release) rm -f "$hold"; echo "laptop: the primary checkout is free." ;;
  sync)
    [ ! -f "$hold" ] || { echo "laptop: the primary checkout is held since $(cat "$hold"). Nothing changed." >&2; exit 5; }
    primary="${ASSIST_PRIMARY:-$(git worktree list --porcelain | sed -n '1s/^worktree //p')}"
    cd "$primary" || exit 2
    [ "$(git branch --show-current)" = main ] && [ -z "$(git status --porcelain --untracked-files=no)" ] || { echo "laptop: $primary is not on a clean main. Nothing changed." >&2; exit 5; }
    git fetch -q origin && git merge -q --ff-only origin/main || exit 5
    cd ss-assist-app && fish -c 'nvm use 22 >/dev/null; and pnpm install --frozen-lockfile' > /dev/null || exit 4
    built="$(ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=10 "$LAPTOP_SSH" 'cat ~/.cache/assist-runs/built' 2>/dev/null)"
    if [ "$built" = "$(git rev-parse HEAD)" ] && rsync -a --delete -e 'ssh -o BatchMode=yes -o StrictHostKeyChecking=yes' "$LAPTOP_SSH:$LAPTOP_REPO/.claude/worktrees/remote-run/ss-assist-app/dist/" dist/; then
      echo "laptop: took the build of the laptop."
    else
      ../.agent/tools/run-heavy.sh -- fish -c 'nvm use 22 >/dev/null; and pnpm build' > /dev/null || { echo "laptop: the build here failed." >&2; exit 1; }
      echo "laptop: built here."
    fi
    # The passes that the gate recorded there, so that no tool here runs the suite again for the same content.
    record="$(git rev-parse --path-format=absolute --git-common-dir)/assist-gate-passed"
    ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=10 "$LAPTOP_SSH" "cat $LAPTOP_REPO/.git/assist-gate-passed" 2>/dev/null \
      | grep -E '^[0-9a-f]{40} [0-9a-f]{40} ' | while IFS= read -r line; do grep -qxF "$line" "$record" 2>/dev/null || echo "$line" >> "$record"; done
    echo "laptop: the primary checkout is at $(git rev-parse --short HEAD)."
    for port in 5174 8788; do echo "port $port: $(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "http://localhost:$port/apps/assist/")"; done
    ;;
  wait)
    name_ok "${2:-}"
    remote "$2" <<'R'
out="$HOME/.cache/assist-runs/$1"
[ -d "$out" ] || { echo "laptop: no run $1." >&2; exit 2; }
sleep 2
until [ -f "$out/exit" ]; do
  [ -f "$out/pid" ] && kill -0 "$(cat "$out/pid")" 2>/dev/null || { sleep 2; [ -f "$out/exit" ] || { echo "laptop: run $1 stopped with no exit code." >&2; exit 1; }; }
  sleep 5
done
tail -n 40 "$out/log"; code="$(cat "$out/exit")"; echo "laptop: $1 ended with exit code $code"; exit "$code"
R
    ;;
  log) name_ok "${2:-}"; remote "$2" <<< 'cat "$HOME/.cache/assist-runs/$1/log"' ;;
  status)
    remote "$LAPTOP_REPO" <<'R'
uptime; "$HOME/$1/.agent/tools/run-heavy.sh" --status
for out in "$HOME"/.cache/assist-runs/*/; do [ -d "$out" ] && echo "$(basename "$out"): $(cat "$out/exit" 2>/dev/null || echo 'no exit code')"; done
true
R
    ;;
  *) sed -n '2,11p' "$0" >&2; exit 2 ;;
esac
