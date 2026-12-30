#!/bin/bash
# Runs one heavy command, such as a full test suite, a type check of the whole project, or a build, when the machine has
# room for it. Sessions, sub-agents, and worktrees share one machine and cannot see each other. Without a queue, two of
# them start a suite at the same moment, and the machine swaps.
#
#   .agent/tools/run-heavy.sh [--max-wait <seconds>] [--alone] -- <command> [argument ...]
#   .agent/tools/run-heavy.sh --status     # who runs now, and is there room; takes nothing
#
# 1. It takes a place for this user on this machine, across all projects. A machine has one place, unless its settings give
#    more. The tool says which run it waits for. --alone takes each place, so that nothing runs beside the command.
# 2. It waits until enough memory is free and the memory and the processors are not under pressure.
# 3. It runs the command. HARNESS_HEAVY_WORKERS holds a worker count that fits the free memory. Pass it to a test runner
#    that takes one. vitest reads it by itself, from VITEST_MAX_WORKERS.
#
# Exit code: that of the command. 75 when there was no room in time: the command did NOT run, so report that, and never
# start it without this tool instead. 2 for a wrong call. --status: 0 for ready, 1 for busy.
#
# Settings. Each machine can have its own, in ~/.config/agent-heavy.conf (or $XDG_CONFIG_HOME/agent-heavy.conf), with one
# NAME=value on a line and # for a comment. The file is not in git. An environment variable is stronger than the file.
#   HARNESS_HEAVY_RUNS       Heavy commands that can run at the same time, from 1 to 32. Default 1. Each run gets its share
#                            of the workers. Give each project and session on the machine the same number.
#   HARNESS_HEAVY_MIN_MB     Free memory that a run needs. Default 4096.
#   HARNESS_HEAVY_MAX_WAIT   Seconds to wait for the lock and the room together. Default 1800.
# As an environment variable only:
#   HARNESS_HEAVY_LOCK       The lock file. Each session on the machine must use the same one. Place 2 adds ".2", and so on.
#   HARNESS_HEAVY_CONFIG     Another path for the file with the settings.
#
# The memory and pressure checks read /proc, so they need Linux. The lock needs flock. Without one of them, the tool says
# so and goes on with the checks that it has.

set -uo pipefail

say() { printf 'run-heavy: %s\n' "$1" >&2; }
wrong() { say "$1"; exit 2; }

# Read the settings of the machine. The text is data: the tool never runs it.
CONFIG="${HARNESS_HEAVY_CONFIG:-${XDG_CONFIG_HOME:-${HOME:-}/.config}/agent-heavy.conf}"
if [ -f "$CONFIG" ]; then
  while IFS= read -r line || [ -n "$line" ]; do
    line="${line%%#*}"; line="${line//[[:space:]]/}"
    [ -n "$line" ] || continue
    value="${line#*=}"
    case "$line" in
      HARNESS_HEAVY_RUNS=*) : "${HARNESS_HEAVY_RUNS:=$value}" ;;
      HARNESS_HEAVY_MIN_MB=*) : "${HARNESS_HEAVY_MIN_MB:=$value}" ;;
      HARNESS_HEAVY_MAX_WAIT=*) : "${HARNESS_HEAVY_MAX_WAIT:=$value}" ;;
      *) wrong "unknown setting in $CONFIG: $line" ;;
    esac
  done < "$CONFIG"
fi

PROC="${HARNESS_HEAVY_PROC:-/proc}"
RUNS="${HARNESS_HEAVY_RUNS:-1}"
LOCK="${HARNESS_HEAVY_LOCK:-/tmp/agent-heavy-$(id -u).lock}"
MIN_MB="${HARNESS_HEAVY_MIN_MB:-4096}"
MAX_WAIT="${HARNESS_HEAVY_MAX_WAIT:-1800}"
POLL="${HARNESS_HEAVY_POLL:-5}"
# Percent of the last 10 seconds in which some work waited. Pressure falls soon after a run ends. The load average does
# not, so the tool reads it only where the kernel gives no pressure.
MAX_MEMORY_PRESSURE=10
MAX_CPU_PRESSURE=60

STATUS=0
ALONE=0
while [ $# -gt 0 ]; do
  case "$1" in
    --status) STATUS=1; shift ;;
    --alone) ALONE=1; shift ;;
    --max-wait) [ $# -ge 2 ] || wrong "--max-wait needs a number of seconds."; MAX_WAIT="$2"; shift 2 ;;
    --) shift; break ;;
    *) wrong "unknown argument: $1. Put -- before the command." ;;
  esac
done
case "$MIN_MB$MAX_WAIT" in *[!0-9]*) wrong "the memory and the wait must be whole numbers." ;; esac
case "$RUNS" in [1-9]|[12][0-9]|3[0-2]) ;; *) wrong "HARNESS_HEAVY_RUNS must be a whole number from 1 to 32." ;; esac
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

# The lock file of a place. Place 1 has the plain name, so a copy of this tool with no places uses the same lock.
place() { if [ "$1" = 1 ]; then echo "$LOCK"; else echo "$LOCK.$1"; fi; }
taken() { [ -e "$(place "$1")" ] && ! flock -n "$(place "$1")" true; }

# The run that has a place wrote this line. It can be old, so read it only when the place is taken.
holder() { head -n 1 "$(place "$1").holder" 2>/dev/null || echo "a run that gave no name"; }

have_flock() { command -v flock >/dev/null 2>&1; }

if [ "$STATUS" = 1 ]; then
  code=0
  if have_flock; then
    busy=0
    for ((n = 1; n <= RUNS; n++)); do
      if taken "$n"; then echo "busy: $(holder "$n")"; busy=$((busy + 1)); fi
    done
    [ $busy -lt "$RUNS" ] || code=1
    [ "$RUNS" = 1 ] || echo "$busy of $RUNS places are taken"
  fi
  reason="$(no_room)"
  if [ -n "$reason" ]; then echo "no room: $reason"; code=1; fi
  [ $code = 1 ] || echo "ready: $(free_mb) MB of memory is free"
  exit $code
fi

# A heavy command can call this tool again. The outer call has the lock, so a second one would wait forever.
[ -z "${HARNESS_HEAVY_HELD:-}" ] || exec "$@"

END=$((SECONDS + MAX_WAIT))
HELD=""
drop_places() { local held; for held in $HELD; do eval "exec $((60 + held))>&-"; done; }
# Take place $1, and wait for it at most $2 seconds. Descriptor 60 + n holds the lock of place n.
take() {
  eval "exec $((60 + $1))>>\"\$(place $1)\"" || wrong "cannot open the lock file $(place "$1")."
  # The waiting flock gets only the lock that it waits for. A stop of this tool does not stop that flock, and it must not
  # keep the places that this run has.
  if ! ( drop_places; exec flock -w "$2" $((60 + $1)) ); then eval "exec $((60 + $1))>&-"; return 1; fi
  HELD="$HELD $1"
}
left() { if [ $SECONDS -lt $END ]; then echo $((END - SECONDS)); else echo 0; fi; }
late() {
  say "the other run did not end in $MAX_WAIT seconds, so the command did NOT run: $(holder "$1")"
  exit 75
}
if have_flock; then
  if [ $ALONE = 1 ]; then
    # Always from place 1 up, so two such runs cannot block each other.
    for ((n = 1; n <= RUNS; n++)); do
      take "$n" 0 || { say "waits for another run: $(holder "$n")"; take "$n" "$(left)" || late "$n"; }
    done
  else
    told=0
    while [ -z "$HELD" ]; do
      for ((n = 1; n <= RUNS; n++)); do take "$n" 0 && break; done
      [ -z "$HELD" ] || break
      [ $told = 1 ] || { say "waits for another run: $(holder 1)"; told=1; }
      wait_s="$(left)"
      [ "$wait_s" -gt 0 ] || late 1
      # With one place, wait until it is free. With more places, look at each one again after a short time.
      [ "$RUNS" = 1 ] || [ "$wait_s" -le "$POLL" ] || wait_s="$POLL"
      take 1 "$wait_s" || true
    done
  fi
  for n in $HELD; do
    printf 'pid %s, from %s, in %s: %s\n' "$$" "$(date +%H:%M:%S)" "$PWD" "$(printf '%s ' "$@" | tr '\n' ' ' | cut -c1-200)" > "$(place "$n").holder"
  done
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

# The runs share the machine. A run that has each place gets the workers of a machine with one place.
share=$RUNS; [ $ALONE = 0 ] || share=1
parts=$share; [ $parts -ge 2 ] || parts=2
workers=$(($(processors) / parts))
free="$(free_mb)"
if [ -n "$free" ]; then
  fits=$(((free - 2048) / 1024 / share))
  [ $fits -ge $workers ] || workers=$fits
fi
[ $workers -ge 1 ] || workers=1
export HARNESS_HEAVY_HELD=1 HARNESS_HEAVY_WORKERS=$workers VITEST_MAX_WORKERS="${VITEST_MAX_WORKERS:-$workers}"
say "starts with ${free:-unknown} MB free and $workers workers."

# The command does not get the locks, so a server that it leaves behind cannot keep a place. A stop of this tool goes to
# the command and to each process that it started, so that no run continues with its place free.
{ [ -z "$HELD" ] || drop_places; exec "$@"; } <&0 &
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
