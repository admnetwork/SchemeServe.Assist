#!/usr/bin/env bash
# The file selection step of copy-to-workers.sh. scripts/copy-files.test.mjs runs it in a temporary git repository.
# Usage: scripts/copy-files.sh <package-dir> <dest>
# It copies only the files that git tracks in <package-dir> to <dest>, with rsync --delete inside <dest>.
# The excludes are a second guard. eval/ holds the local E1 eval Worker and runner. e2e/ holds the local e2e Worker and
# the Playwright tests. The Workers repo never gets either.
set -euo pipefail

if [[ $# -ne 2 ]]; then
  echo "copy-files: Usage: scripts/copy-files.sh <package-dir> <dest>" >&2
  exit 1
fi
package_dir="$1"
dest="$2"

excludes=(
  --exclude='/node_modules/'
  --exclude='/dist/'
  --exclude='/.wrangler/'
  --exclude='/eval/'
  --exclude='/e2e/'
  --exclude='/pnpm-lock.yaml'
  --exclude='.dev.vars*'
  --exclude='.env*'
  --exclude='*.local.*'
)

staging="$(mktemp -d)"
trap 'rm -rf "$staging"' EXIT

git -C "$package_dir" ls-files -z -- . \
  | rsync -a --from0 --files-from=- "${excludes[@]}" "$package_dir/" "$staging/"

# Assist deploys as two Workers (slice 14, Phase 0). wrangler.toml is the UI Worker with the entry src/worker/ui.ts.
# wrangler.api.toml is the API Worker with the entry src/worker/index.ts. Refuse a copy without all four files, before
# the script changes the destination.
for required in wrangler.toml wrangler.api.toml src/worker/ui.ts src/worker/index.ts; do
  if [[ ! -f "$staging/$required" ]]; then
    echo "copy-files: git does not track $required in $package_dir. The copy needs both Workers." >&2
    exit 1
  fi
done

mkdir -p "$dest"
rsync -a --delete "${excludes[@]}" "$staging/" "$dest/"
# An excluded path in the destination is safe from --delete. Remove an old pnpm lockfile, an old eval/, and an old e2e/
# here.
rm -f "$dest/pnpm-lock.yaml"
rm -rf "$dest/eval"
rm -rf "$dest/e2e"
