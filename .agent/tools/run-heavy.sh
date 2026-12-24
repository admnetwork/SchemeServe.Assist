#!/bin/bash
# Runs one heavy command, such as a full test suite, a type check of the whole project, or a build, when the machine has
# room for it. Sessions, sub-agents, and worktrees share one machine and cannot see each other. Without a queue, two of
# them start a suite at the same moment, and the machine swaps.
#
#   .agent/tools/run-heavy.sh [--max-wait <seconds>] -- <command> [argument ...]
#   .agent/tools/run-heavy.sh --status     # who has the lock, and is there room; takes nothing
#
# 1. It takes one lock for this user on this machine, across all projects. It says which run it waits for.
# 2. It waits until enough memory is free and the memory and the processors are not under pressure.
# 3. It runs the command. HARNESS_HEAVY_WORKERS holds a worker count that fits the free memory. Pass it to a test runner
#    that takes one. vitest reads it by itself, from VITEST_MAX_WORKERS.
#
# Exit code: that of the command. 75 when there was no room in time: the command did NOT run, so report that, and never
# start it without this tool instead. 2 for a wrong call. --status: 0 for ready, 1 for busy.
#
# Settings, as environment variables:
#   HARNESS_HEAVY_MIN_MB     Free memory that a run needs. Default 4096.
#   HARNESS_HEAVY_MAX_WAIT   Seconds to wait for the lock and the room together. Default 1800.
#   HARNESS_HEAVY_LOCK       The lock file. Each session on the machine must use the same one.
#
# The memory and pressure checks read /proc, so they need Linux. The lock needs flock. Without one of them, the tool says
# so and goes on with the checks that it has.

set -uo pipefail

PROC="${HARNESS_HEAVY_PROC:-/proc}"
LOCK="${HARNESS_HEAVY_LOCK:-/tmp/agent-heavy-$(id -u).lock}"
MIN_MB="${HARNESS_HEAVY_MIN_MB:-4096}"
MAX_WAIT="${HARNESS_HEAVY_MAX_WAIT:-1800}"
POLL="${HARNESS_HEAVY_POLL:-5}"
# Percent of the last 10 seconds in which some work waited. Pressure falls soon after a run ends. The load average does
# not, so the tool reads it only where the kernel gives no pressure.
MAX_MEMORY_PRESSURE=10
MAX_CPU_PRESSURE=60

say() { printf 'run-heavy: %s\n' "$1" >&2; }
wrong() { say "$1"; exit 2; }

STATUS=0
while [ $# -gt 0 ]; do
  case "$1" in
    --status) STATUS=1; shift ;;
    --max-wait) [ $# -ge 2 ] || wrong "--max-wait needs a number of seconds."; MAX_WAIT="$2"; shift 2 ;;
    --) shift; break ;;
    *) wrong "unknown argument: $1. Put -- before the command." ;;
  esac
done
case "$MIN_MB$MAX_WAIT" in *[!0-9]*) wrong "the memory and the wait must be whole numbers." ;; esac
[ "$STATUS" = 1 ] || [ $# -gt 0 ] || wrong "give a command after --."

processors() { getconf _NPROCESSORS_ONLN 2>/dev/null || echo 2; }
free_mb() { awk '/^MemAvailable:/ {print int($2 / 1024)}' "$PROC/meminfo" 2>/dev/null; }
pressure() { sed -n 's/^some avg10=\([0-9]*\).*/\1/p' "$PROC/pressure/$1" 2>/dev/null; }

# Prints why there is no room now, or nothing.
no_room() {
  local free memory cpu load
  free="$(free_mb)"; memory="$(pressure memory)"; cpu="$(pressure cpu)"
  if [ -n "$free" ] && [ "$free" -lt "$MIN_MB" ]; then echo "only $free MB of memory is free, and a run needs $MIN_MB MB"; return; fi
  if [ -n "$memory" ] && [ "$memory" -ge "$MAX_MEMORY_PRESSURE" ]; then echo "memory pressure is $memory%"; return; fi
  if [ -n "$cpu" ]; then
    [ "$cpu" -lt "$MAX_CPU_PRESSURE" ] || echo "processor pressure is $cpu%"
    return
  fi
  load="$(cut -d. -f1 "$PROC/loadavg" 2>/dev/null)"
  if [ -n "$load" ] && [ "$load" -ge "$(processors)" ]; then echo "load is $load on $(processors) processors"; fi
}

# The run that has the lock wrote this line. It can be old, so read it only when the lock is taken.
holder() { head -n 1 "$LOCK.holder" 2>/dev/null || echo "a run that gave no name"; }

have_flock() { command -v flock >/dev/null 2>&1; }

if [ "$STATUS" = 1 ]; then
  code=0
  if have_flock && [ -e "$LOCK" ] && ! flock -n "$LOCK" true; then echo "busy: $(holder)"; code=1; fi
  reason="$(no_room)"
  if [ -n "$reason" ]; then echo "no room: $reason"; code=1; fi
  [ $code = 1 ] || echo "ready: $(free_mb) MB of memory is free"
  exit $code
fi

# A heavy command can call this tool again. The outer call has the lock, so a second one would wait forever.
[ -z "${HARNESS_HEAVY_HELD:-}" ] || exec "$@"

END=$((SECONDS + MAX_WAIT))
if have_flock; then
  exec 9>>"$LOCK" || wrong "cannot open the lock file $LOCK."
  if ! flock -n 9; then
    say "waits for another run: $(holder)"
    if ! flock -w "$MAX_WAIT" 9; then
      say "the other run did not end in $MAX_WAIT seconds, so the command did NOT run: $(holder)"
      exit 75
    fi
  fi
  printf 'pid %s, from %s, in %s: %s\n' "$$" "$(date +%H:%M:%S)" "$PWD" "$(printf '%s ' "$@" | tr '\n' ' ' | cut -c1-200)" > "$LOCK.holder"
else
  say "flock is not on this machine, so nothing stops a second run at the same time."
fi

[ -n "$(free_mb)" ] || say "this machine gives no $PROC/meminfo, so the free memory is not checked."
told=0
while reason="$(no_room)"; [ -n "$reason" ]; do
  if [ $SECONDS -ge $END ]; then
    say "no room in $MAX_WAIT seconds, so the command did NOT run: $reason"
    exit 75
  fi
  [ $told = 1 ] || { say "waits for room: $reason"; told=1; }
  sleep "$POLL"
done

workers=$(($(processors) / 2))
free="$(free_mb)"
if [ -n "$free" ]; then
  fits=$(((free - 2048) / 1024))
  [ $fits -ge $workers ] || workers=$fits
fi
[ $workers -ge 1 ] || workers=1
export HARNESS_HEAVY_HELD=1 HARNESS_HEAVY_WORKERS=$workers VITEST_MAX_WORKERS="${VITEST_MAX_WORKERS:-$workers}"
say "starts with ${free:-unknown} MB free and $workers workers."

# The command does not get the lock (9>&-), so a server that it leaves behind cannot keep it. A stop of this tool goes to
# the command and to each process that it started, so that no run continues with the lock free.
"$@" 9>&- <&0 &
child=$!
stop_tree() {
  local pid
  for pid in $(pgrep -P "$1" 2>/dev/null); do stop_tree "$pid"; done
  kill -TERM "$1" 2>/dev/null
}
trap 'stop_tree $child' TERM INT HUP
wait $child; code=$?
while kill -0 $child 2>/dev/null; do wait $child; code=$?; done
exit $code
