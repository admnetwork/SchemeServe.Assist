#!/usr/bin/env bash
# Runs a heavy command of Assist on a second machine over SSH. Local to this repo, see SKILL.md.
#   run.sh start <branch-or-commit> <name> <command>   the command runs in ss-assist-app/, in fish syntax
#   run.sh wait <name>                                 waits, shows the end of the log, and exits with the code of the run
#   run.sh log <name>                                  shows the full log
#   run.sh status                                      the load, the queue, and the runs on the second machine
# Exit 2: a wrong call or no settings. 3: the worktree there is not clean, or a run still uses it. 4: the install failed.
set -uo pipefail

settings="${XDG_CONFIG_HOME:-$HOME/.config}/assist/laptop.env"
if [ ! -f "$settings" ]; then
  echo "laptop: no $settings. Stop and ask the person for LAPTOP_SSH and LAPTOP_REPO. Do not guess a host." >&2
  exit 2
fi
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
cd "$wt/ss-assist-app"; rm -f "$out/exit" "$out/log"
export TOOLS="$tools/node_modules/.bin"
[ "$("$TOOLS/pnpm" --version 2>/dev/null)" = "$want" ] || fish -c "nvm use 22 >/dev/null; and npm install --silent --prefix $tools pnpm@$want" >&2
CI=true fish -c 'nvm use 22 >/dev/null; set -gx PATH $TOOLS $PATH; pnpm install --frozen-lockfile' > "$out/install.log" 2>&1 || { tail -5 "$out/install.log" >&2; exit 4; }
# Ports of its own, so that an e2e run of another session there on the default ports can continue.
export ASSIST_E2E_PORT=8891 ASSIST_E2E_RECORDER_PORT=8892
CMD="$cmd" OUT="$out" setsid nohup bash -c 'echo $$ > "$OUT/pid"; fish -c "nvm use 22 >/dev/null; and set -gx PATH \$TOOLS \$PATH; and $CMD" > "$OUT/log" 2>&1; echo $? > "$OUT/exit"; rm -f "$OUT/pid"' > /dev/null 2>&1 < /dev/null &
echo "laptop: started $name at $sha"
R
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
  *) sed -n '2,8p' "$0" >&2; exit 2 ;;
esac
