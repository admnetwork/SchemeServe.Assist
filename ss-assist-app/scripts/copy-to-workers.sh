#!/usr/bin/env bash
# Copy ss-assist-app/ into a Workers repo at workers/ss-assist-app/, then check the copy with npm.
# Usage: scripts/copy-to-workers.sh <path-to-workers-repo>
# The script writes only inside workers/ss-assist-app/. It never commits, pushes, or switches branches.
# Nic requests each real copy.
set -euo pipefail

fail() {
  echo "copy-to-workers: $*" >&2
  exit 1
}

if [[ $# -ne 1 ]]; then
  fail "Usage: scripts/copy-to-workers.sh <path-to-workers-repo>"
fi

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
package_dir="$(cd "$script_dir/.." && pwd -P)"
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
[[ "$branch" == "dev" ]] || fail "The target branch is '${branch:-detached HEAD}'. Check out 'dev' in the target first."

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

staging="$(mktemp -d)"
on_exit() { rm -rf "$staging"; }
on_fail() {
  echo "copy-to-workers: The run did not finish. The copy stays in $dest for review." >&2
  echo "copy-to-workers: To reset it, run: $reset_command" >&2
}
trap on_exit EXIT
trap on_fail ERR
trap 'on_fail; exit 130' INT
trap 'on_fail; exit 143' TERM

# Step 2: copy only the files that git tracks. The excludes are a second guard.
# --delete applies only inside the destination folder.
excludes=(
  --exclude='/node_modules/'
  --exclude='/dist/'
  --exclude='/.wrangler/'
  --exclude='/pnpm-lock.yaml'
  --exclude='.dev.vars*'
  --exclude='.env*'
  --exclude='*.local.*'
)
git -C "$package_dir" ls-files -z -- . \
  | rsync -a --from0 --files-from=- "${excludes[@]}" "$package_dir/" "$staging/"
mkdir -p "$dest"
rsync -a --delete "${excludes[@]}" "$staging/" "$dest/"
# An excluded file in the destination is safe from --delete. Remove an old pnpm lockfile here.
rm -f "$dest/pnpm-lock.yaml"

# Step 3: write package-lock.json.
# npm 10.9.7, which Node 22 bundles, fails on vitest 5.1.0 with "Cannot read properties of null (reading 'edgesOut')".
# npm 11 writes the lockfile. Step 4 then proves that the bundled npm installs from that lockfile.
lock_npm="npm@11.6.2"
echo "copy-to-workers: npx $lock_npm install --package-lock-only"
(cd "$dest" && npx --yes "$lock_npm" install --package-lock-only --no-audit --no-fund)

# Step 4: install, test, and build the copy with the bundled npm.
echo "copy-to-workers: npm ci"
(cd "$dest" && npm ci --no-audit --no-fund)
echo "copy-to-workers: npm test"
(cd "$dest" && npm test)
echo "copy-to-workers: npm run build"
(cd "$dest" && npm run build)

# Step 5: run the Workers repo logs test.
echo "copy-to-workers: node --test tests/worker-logs.test.mjs"
(cd "$target" && node --test tests/worker-logs.test.mjs)

# Step 6: stop.
echo
echo "copy-to-workers: git status in $target"
git -C "$target" status --short
echo
echo "Review the diff and commit it in the Workers repo."
