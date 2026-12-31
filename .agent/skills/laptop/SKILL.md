---
name: laptop
description: Run a heavy command of Assist, such as the full gate, on Nic's second machine over SSH. Use when this machine has a high load, before a full gate, or when Nic says to use the laptop. Local to this repo and to Nic's setup.
---

# Laptop

**Local to this repo. It is not in the harness template, and an upgrade does not change it.** It works only with Nic's setup. For another setup, change the settings file and `run.sh`.

## Settings

The host, the user, and the path of the repo are in `~/.config/assist/laptop.env` on this machine. They never go in the repo, a commit, a ticket, or a message to an outside service.

```
LAPTOP_SSH=<user>@<address>
LAPTOP_REPO=<path of the repo from the home folder there>
```

If the file is missing, stop and ask Nic. Do not guess a host. The file holds no key and no password.

## Steps

1. Look at the other machine: `.agent/skills/laptop/run.sh status`. Other sessions can work there.
2. Commit, and push the branch. The other machine gets the code from GitHub only.
3. Start the run. It has its own worktree there, so it does not touch the work of another session:
   `.agent/skills/laptop/run.sh start <branch> gate 'pnpm gate'`
4. Wait in a background command: `.agent/skills/laptop/run.sh wait gate`. Its exit code is that of the run. The run goes on if the connection stops, so you can wait again.
5. Report the commit, the counts, and the exit code. For a failure, read `run.sh log gate`.

## Rules

- One full gate at a time, for all Assist sessions on both machines. Ask the other sessions before you start one, and put their finished work in the same run.
- Put a typecheck or a suite in the queue there: `'../.agent/tools/run-heavy.sh -- pnpm typecheck'`. `pnpm gate` joins the queue by itself.
- A gate pass there is not in the gate record of this machine. Say which commit passed, and merge that content only.
- Copy no case data, and nothing from `inputs/`, before Nic says yes to that data.
- Never turn off the host key check. If the check fails, stop and tell Nic.
- Do not stop a process there that you did not start.

## Known problems

- The name of the machine fails the host key check. The address works.
- The login shell there is fish, so `run.sh` sends each script to bash.
- The pnpm there is a newer version, and its install fails on our lockfile. `run.sh` keeps a copy of the version of this machine in `~/.cache/assist-tools` there.
- In zsh, write `"${HOST}:path"`. `"$HOST:path"` loses characters.
