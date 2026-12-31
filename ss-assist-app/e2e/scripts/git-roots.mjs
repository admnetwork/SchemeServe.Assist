// The folders of the checkout, for the launchers of the live tier.
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";

function git(packageDir, option) {
  const result = spawnSync("git", ["rev-parse", option], { cwd: packageDir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  if (result.status !== 0) throw new Error(`git rev-parse ${option} failed.`);
  return result.stdout.trim();
}

export const gitCommonDir = (packageDir) => resolve(packageDir, git(packageDir, "--git-common-dir"));

// The roots of the work trees that can hold a runs folder: the work tree of this package, and the primary checkout.
export const workTreeRoots = (packageDir) => [git(packageDir, "--show-toplevel"), dirname(gitCommonDir(packageDir))];

// Exit 0 of git check-ignore means ignored. Any other exit, such as a path that git cannot check, counts as not ignored.
export const isIgnored = (workTree, path) => spawnSync("git", ["-C", workTree, "check-ignore", "-q", "--", path], { stdio: "ignore" }).status === 0;
