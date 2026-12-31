---
name: laptop
description: Run a heavy command of Assist, such as the full gate, on Nic's second machine over SSH. Use when this machine has a high load, before a full gate, or when Nic says to use the laptop. Local to this repo and to Nic's setup.
---

# Laptop

**Local to this repo. It is not in the harness template, and an upgrade does not change it.** It works only with Nic's setup. For another setup, change the settings file and `run.sh`.

**Are you on the laptop now?** Then `run.sh` is not for you, and there is no settings file. Run a named test or a typecheck in the usual way. When work is ready for `main`, push the branch. Then a session on the other machine can put it in a shared run. You can also run `pnpm gate` here, if `.agent/tools/run-heavy.sh --status` says that nothing else runs.

## SSH or a session

- **SSH is the default** (Nic, 2026-12-31). Use it for each run that needs no person: the full gate, a suite, a build, e2e, or a typecheck. It uses no tokens on the laptop, and the run goes on if the connection stops. Do not ask Nic to open a session there for this.
- **Use a Claude session there** only for deeper work that needs Nic to interact. Ask Nic to open it.
- **Use the laptop only when it is idle** and is the better place for the work. Look at `run.sh status` first. Keep a check of some seconds on this machine. If the laptop is busy, wait or use the queue here.
- On 2026-12-31, all 25,581 unit tests took 203 s there, with the laptop idle.

## What runs where

Nic, 2026-12-31: this machine stays light, so that 4 or 5 sessions can work on it at the same time. The laptop does the heavy work and nothing else.

- **On this machine:** the sessions, edits, named test files, one queued typecheck, the primary checkout with `pnpm dev`, and previews.
- **On the laptop:** the full gate, full suites, builds, and e2e. A full run on this machine is permitted when the laptop is off or busy. Tell Nic then.

## Land a branch on main

**Each session decides when its own work is ready for `main`** (Nic, 2026-12-31). Do not ask Nic. Nic tests on `main` in the primary checkout, and a deployment to dev has its own gate. Ready means: a review has no open Required finding, and the named tests and the typecheck pass.

**Share the run.** The aim is fewer full runs, not more questions. Four sessions that finish in the same 10 minutes make one run, not four.

1. Tell the other Assist sessions that you have work ready, with the branch and the commit (ListAgents, SendMessage). Ask what they can finish in 10 minutes.
2. Wait for 10 minutes at most. Do not wait for work with no time. That work goes in the next run.
3. One session merges `main` and all the ready branches into one branch, and pushes it. The session that asked first does this.
4. `run.sh land <branch>`, then `run.sh wait land` in a background command. The laptop runs the full gate. Only after a pass, it pushes that exact commit to `origin/main`, with no force. After a failure, or if `main` moved, `main` does not change.
5. `run.sh sync`. It brings the primary checkout to `origin/main` and copies the build that the laptop made. The page of Nic on 5174 can reload.
6. Tell the other sessions the commit. Tell Nic what is new to test.

If a run is in progress, do not start or plan a second one. Collect the ready work for the next one.

**Hold:** only when Nic asks for no change in the primary checkout, run `run.sh hold "<reason>"`. Then `sync` changes nothing. Run `run.sh release` when Nic says so. No session sets a hold by itself.

Do not push to `main` in another way. The script is the only guard, because GitHub does not check it.

## Preview a worktree

Do this only when Nic asks to see a branch before it lands. It runs on this machine, beside the primary checkout. In `ss-assist-app/` of the worktree:

```bash
fish -c 'nvm use 22 >/dev/null; and pnpm install --frozen-lockfile'
../.agent/tools/run-heavy.sh -- fish -c 'nvm use 22 >/dev/null; and pnpm build'
# In a background command:
fish -c 'nvm use 22 >/dev/null; and env ASSIST_PORT=5184 ASSIST_WORKER_PORT=8798 pnpm dev'
```

- Give Nic the full address: `http://localhost:5184/apps/assist/`. For a second preview, use 5194 and 8808.
- The page writes to the same SchemeServe environments as the primary checkout.
- The browser keeps the saved state of each port apart. So an import map or a history from 5174 is not in the preview. Finish an import on the port where it started.
- Stop the preview when Nic is finished with it.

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
6. Tell Nic that the run is in the background, and that a session there shows nothing. To watch it, Nic runs this on the laptop: `tail -f ~/.cache/assist-runs/<name>/log`.

## Rules

- One full gate at a time, for all Assist sessions on both machines. See "Share the run".
- A change of only the harness, `CLAUDE.md`, a spec, or a doc that no test reads runs no tests. `land` finds the earlier pass for the same app content, and moves `main` in about 30 s.
- Put a typecheck or a suite in the queue there: `'../.agent/tools/run-heavy.sh -- pnpm typecheck'`. `pnpm gate` joins the queue by itself.
- `sync` copies the gate record of the laptop to this machine. So `pnpm copy:workers` does not run the suite again for content that passed there.
- Copy no case data, and nothing from `inputs/`, before Nic says yes to that data.
- Never turn off the host key check. If the check fails, stop and tell Nic.
- Do not stop a process there that you did not start.

## Known problems

- Two e2e runs on the default ports 8791 and 8792 disturb each other. `run.sh` sets 8891 and 8892 for its runs.
- The name of the machine fails the host key check. The address works.
- The login shell there is fish, so `run.sh` sends each script to bash.
- The pnpm there is a newer version, and its install fails on our lockfile. `run.sh` keeps a copy of the version of this machine in `~/.cache/assist-tools` there.
- In zsh, write `"${HOST}:path"`. `"$HOST:path"` loses characters.
