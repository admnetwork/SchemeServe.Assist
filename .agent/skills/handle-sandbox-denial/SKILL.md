---
name: handle-sandbox-denial
description: The harness runs inside Anthropic's sandbox-runtime (srt). Use when any command, tool call, or network request fails with a sandbox denial — EPERM / "Operation not permitted", "Connection blocked by network allowlist", or unexplained network failures. Stop, report the blocked capability, and ask the user to update the sandbox config. Never work around a denial.
---

# Handle Sandbox Denial

## Overview

This harness may run under [Anthropic sandbox-runtime](https://github.com/anthropic-experimental/sandbox-runtime) (`srt`) — OS-level filesystem and network restrictions (bubblewrap on Linux, Seatbelt on macOS, proxy-based network filtering). Denials are **deliberate policy, not bugs**. The sandbox exists so the user can be OS-level assured of what the agent can and cannot do; the value of that assurance depends on the agent never trying to route around it.

The contract: when the sandbox blocks you, **stop and ask the user to widen the config**. Do not retry, do not find another way, do not continue dependent work.

## When to Use

Any operation fails with a denial signature:

| Restriction | Signature |
|-------------|-----------|
| Write outside `allowWrite` (or inside `denyWrite`) | `EPERM: operation not permitted`, `Operation not permitted`, `Read-only file system` |
| Read inside `denyRead` | `Operation not permitted` on a path that plainly exists |
| Domain not in `allowedDomains` | `Connection blocked by network allowlist`, proxy 403, or connection failures to a specific host while others work |
| All network (empty allowlist) | Every outbound request fails — `ECONNREFUSED`, tools that "can't reach" anything |
| Unix socket creation (Linux seccomp) | `socket()` returns `EPERM` — e.g. docker, watchman, local IPC failing |

Not every EPERM is the sandbox: a genuinely root-owned file or a real chmod issue looks the same. If the path is one the project normally touches, or the failure appeared only under the sandbox, treat it as a denial. When unsure, say so in the report rather than guessing.

## The Stop Rule

```
1. STOP    — halt the current task; do not retry or reroute
2. CAPTURE — exact command, exact error, the path or domain blocked
3. CLASSIFY— which restriction fired (write / read / network / unix socket)
4. REPORT  — ask the user for a config update using the format below
5. WAIT    — do not resume the blocked task or anything depending on it
6. VERIFY  — after the user updates and restarts the sandbox, re-run the
             original failed operation before continuing
```

**Never do any of these to get past a denial:**

- Write to a different, allowed path and move/symlink later
- Reach a blocked domain via an allowed one (mirrors, proxies, raw IPs, DNS tricks)
- Edit or relaunch with a different sandbox settings file — the sandbox config is the user's, exclusively
- Weaken the sandbox (`enableWeakerNestedSandbox`, `allowAllUnixSockets`, broad wildcards) — propose the narrowest grant instead
- Silently skip the blocked step and mark the task done
- Ask a sub-agent or hook to do the blocked thing

If a step is genuinely optional, you may propose skipping it — as an option in the report, decided by the user, not unilaterally.

## Report Format

Post this and stop:

```
SANDBOX DENIAL — need a config update to continue

Blocked:    <command / tool call that failed>
Error:      <verbatim error line>
Restriction:<write | read | network | unix socket>
Needed for: <one line: why the task requires this>

Proposed change to srt settings (default ~/.srt-settings.json, or the
--settings path this session was launched with):

  <exact JSON fragment, narrowest possible scope>

After saving: restart the sandboxed session — srt reads settings at
startup, a running sandbox does not pick up changes.

Alternatives: <skip the step / different approach within current
permissions / none>
```

Propose the **minimum grant**: the specific file over its directory, the single domain over a wildcard, `allowRead` carve-out over removing a `denyRead`. Remember the precedence rules: `allowRead` overrides `denyRead`; `denyWrite` overrides `allowWrite`; `deniedDomains` overrides `allowedDomains`. On Linux, paths are literal — no globs.

## Grants That Cannot Be Made

srt always blocks writes to shell/git config (`.bashrc`, `.gitconfig`, `.git/hooks/`, `.git/config`), `.mcp.json`, `.claude/commands/`, `.claude/agents/`, `.vscode/`, `.idea/` — even inside `allowWrite`. If one of these is the blocker, no config change will help; report it and rework the approach with the user instead of requesting a grant.

## Interaction with Other Skills

A sandbox denial is not a debugging problem: do **not** enter `debugging-and-error-recovery`'s reproduce/localize loop for it — the root cause is already known. If a denial surfaces mid-`/build`, stop the loop, report, and resume the task list only after the grant is in place and verified.
