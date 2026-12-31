// The folders of the two corpora (slice 5 Task 31), without a side effect at import. The Playwright config, the launchers
// of the live tier, and the capture use them.
// - The synthetic corpus is e2e/corpus/. Git tracks it.
// - The real corpus is inputs/e2e-corpus/ of the primary checkout. Git ignores inputs/. A worktree has no inputs/, so
//   the path comes from the common git folder. Only ASSIST_E2E_CORPUS turns the real corpus on. Without it, no function
//   here asks for the path of inputs/.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";

export const ENTRY_ID = /^[a-z0-9][a-z0-9-]*$/;

const CORPORA = ["synthetic", "real"];

// The corpora of ASSIST_E2E_CORPUS, a comma list. The synthetic corpus comes first.
export function corporaOf(env) {
  const text = env.ASSIST_E2E_CORPUS;
  if (text === undefined || text === "") return ["synthetic"];
  const items = text.split(",").map((item) => item.trim());
  if (!items.every((item) => CORPORA.includes(item))) throw new Error("ASSIST_E2E_CORPUS must be a comma list of synthetic and real.");
  return CORPORA.filter((corpus) => items.includes(corpus));
}

export function inputsDirOf(gitCommonDir) {
  if (!isAbsolute(gitCommonDir)) throw new Error("The common git folder must be an absolute path.");
  return join(dirname(gitCommonDir), "inputs");
}

export function realCorpusDirOf(gitCommonDir) {
  return join(inputsDirOf(gitCommonDir), "e2e-corpus");
}

export function bothCorporaText(entryId) {
  return `The entry ${entryId} is in both corpora. Give the real entry another id.`;
}

// The corpus that holds an entry. realDir() gives the real corpus. It runs only when ASSIST_E2E_CORPUS includes real.
export function corpusDirOf({ entryId, env, syntheticDir, realDir }) {
  const corpora = corporaOf(env);
  const dirs = corpora.map((corpus) => ({ corpus, dir: corpus === "real" ? realDir() : syntheticDir }));
  const found = dirs.filter(({ dir }) => existsSync(join(dir, entryId, "entry.json")));
  if (found.length > 1) throw new Error(bothCorporaText(entryId));
  if (found.length === 1) return found[0];
  const hint = corpora.includes("real") ? "" : " For a real entry, set ASSIST_E2E_CORPUS=real.";
  throw new Error(`No corpus entry ${entryId} in ${dirs.map(({ dir }) => dir).join(" or ")}.${hint}`);
}

export function inside(root, path) {
  const rel = relative(root, path);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

// A folder inside a work tree must be one that git ignores, so that no file in it can be committed (review O9 of
// Task 29). The work tree that holds the path most closely checks it: a worktree can sit inside the primary checkout.
export function checkIgnoredDir({ dir, workTreeRoots, isIgnored, what }) {
  const holders = workTreeRoots.filter((root) => inside(root, dir)).sort((a, b) => b.length - a.length);
  if (holders.length === 0) return;
  if (!isIgnored(holders[0], dir)) throw new Error(`${what} ${dir} is inside the work tree ${holders[0]}, and git does not ignore it. Choose an ignored folder, such as inputs/.`);
}

function gitPath(packageDir, flag) {
  const result = spawnSync("git", ["rev-parse", flag], { cwd: packageDir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  if (result.status !== 0) throw new Error(`git rev-parse ${flag} failed.`);
  return resolve(packageDir, result.stdout.trim());
}

export function gitCommonDirOf(packageDir) {
  return gitPath(packageDir, "--git-common-dir");
}

// The roots of the work trees that can hold an output folder: the work tree of the package, and the primary checkout.
export function workTreeRootsOf(packageDir) {
  return [gitPath(packageDir, "--show-toplevel"), dirname(gitCommonDirOf(packageDir))];
}

// Exit 0 of git check-ignore means ignored. Any other exit, such as a path that git cannot check, counts as not ignored.
export function isIgnored(workTree, path) {
  return spawnSync("git", ["-C", workTree, "check-ignore", "-q", "--", path], { stdio: "ignore" }).status === 0;
}
