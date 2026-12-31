#!/usr/bin/env bash
# Copy ss-assist-app/ into a Workers repo at workers/ss-assist-app/, then check the copy with npm.
# Usage: tools/copy-to-workers.sh <path-to-workers-repo>
# The script writes only inside workers/ss-assist-app/. It never commits, pushes, or switches branches.
# Nic requests each real copy.
set -euo pipefail

fail() {
  echo "copy-to-workers: $*" >&2
  exit 1
}

if [[ $# -ne 1 ]]; then
  fail "Usage: tools/copy-to-workers.sh <path-to-workers-repo>"
fi

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
package_dir="$(cd "$script_dir/../ss-assist-app" && pwd -P)"
source_repo="$(git -C "$package_dir" rev-parse --show-toplevel)"
source_repo="$(cd "$source_repo" && pwd -P)"

[[ -d "$1" ]] || fail "The target is not a folder: $1"
target="$(cd "$1" && pwd -P)"

# Step 1: refuse an unsafe target.
if [[ "$target" == "$source_repo" || "$target" == "$source_repo"/* ]]; then
  fail "The target is this repository or a folder in it: $target"
fi

target_root="$(git -C "$target" rev-parse --show-toplevel 2>/dev/null)" \
  || fail "The target is not a git repository: $target"
target_root="$(cd "$target_root" && pwd -P)"
[[ "$target_root" == "$target" ]] || fail "The target is not the root of its git repository. The root is $target_root."

branch="$(git -C "$target" symbolic-ref --quiet --short HEAD 2>/dev/null || true)"
# CircleCI deploys the Workers repo from main only. The copy goes on a feature branch that a PR merges to main.
# dev, labs, and beta are the old Cloudflare Builds branches. They no longer deploy.
case "$branch" in
  "") fail "The target is on a detached HEAD. Check out a feature branch in the target first." ;;
  main|dev|labs|beta) fail "The target branch is '$branch'. Check out a feature branch in the target first." ;;
esac

if [[ -n "$(git -C "$target" status --porcelain --untracked-files=all)" ]]; then
  fail "The target has uncommitted changes. Commit or remove them first."
fi

[[ -d "$target/workers" && ! -L "$target/workers" ]] || fail "The target has no workers/ folder."

dest="$target/workers/ss-assist-app"
[[ ! -L "$dest" ]] || fail "The destination is a symbolic link: $dest"

node_major="$(node -p 'process.versions.node.split(".")[0]')"
(( node_major >= 22 )) || fail "Node 22 or later is necessary. The current version is $(node --version)."

# The copy must match a commit. Refuse uncommitted or untracked files in the source folder.
if [[ -n "$(git -C "$package_dir" status --porcelain --untracked-files=all -- .)" ]]; then
  fail "ss-assist-app/ has uncommitted or untracked changes. Commit or remove them first."
fi
commit="$(git -C "$package_dir" rev-parse --short HEAD)"
echo "copy-to-workers: copy ss-assist-app/ at commit $commit"

# The reset command for a failed or stopped run. The checkout part applies only when the target tracks the folder.
reset_command="git -C \"$target\" clean -fdx -- workers/ss-assist-app"
if [[ -n "$(git -C "$target" ls-files -- workers/ss-assist-app)" ]]; then
  reset_command="$reset_command && git -C \"$target\" checkout -- workers/ss-assist-app"
fi

on_fail() {
  echo "copy-to-workers: The run did not finish. The copy stays in $dest for review." >&2
  echo "copy-to-workers: To reset it, run: $reset_command" >&2
}
trap on_fail ERR
trap 'on_fail; exit 130' INT
trap 'on_fail; exit 143' TERM

# Step 2: copy only the files that git tracks, and leave out eval/ and e2e/. tools/copy-files.sh holds the excludes,
# which are a second guard. --delete applies only inside the destination folder.
bash "$script_dir/copy-files.sh" "$package_dir" "$dest"

# Step 3: write package-lock.json.
# npm 10.9.7, which Node 22 bundles, fails on vitest 5.1.0 with "Cannot read properties of null (reading 'edgesOut')".
# npm 11 writes the lockfile. Step 4 then proves that the bundled npm installs from that lockfile.
lock_npm="npm@11.6.2"
echo "copy-to-workers: npx $lock_npm install --package-lock-only"
(cd "$dest" && npx --yes "$lock_npm" install --package-lock-only --no-audit --no-fund)

# Step 4: install, test, and build the copy with the bundled npm. build:dev also bundles the UI Worker and the API
# Worker with wrangler deploy --dry-run. It deploys nothing. The unit tests do not run again when the gate passed for the
# same content (Nic, 2026-12-24). Step 1 refuses uncommitted files, so HEAD is the content of the copy.
echo "copy-to-workers: npm ci"
(cd "$dest" && npm ci --no-audit --no-fund)
if bash "$script_dir/gate.sh" --passed; then
  echo "copy-to-workers: skip npm test, because the gate passed for this content"
else
  echo "copy-to-workers: npm test"
  (cd "$dest" && npm test)
fi
echo "copy-to-workers: npm run build:dev"
(cd "$dest" && npm run build:dev)

# Step 5: run the Workers repo logs test.
echo "copy-to-workers: node --test tests/worker-logs.test.mjs"
(cd "$target" && node --test tests/worker-logs.test.mjs)

# Step 6: stop.
echo
echo "copy-to-workers: git status in $target"
git -C "$target" status --short
echo
echo "Review the diff and commit it in the Workers repo."
