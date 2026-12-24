import { execFileSync } from "node:child_process";

const runGit = (args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });

// The version of a build, for the report of a problem: the last commit that changed this folder, and its time. The deployed
// copy is in the Workers repo, so its commit is one of that repo. A change that is not committed does not show.
// The same commit gives the same text, so two builds of it are the same.
export function buildVersion(git = runGit) {
  try {
    const repo = git(["rev-parse", "--show-prefix"]).trim().startsWith("workers/") ? "Workers" : "Assist";
    const commit = git(["log", "-1", "--format=%h %cI", "--", "."]).trim();
    return /^[0-9a-f]{7,40} [0-9T:+Z-]+$/.test(commit) ? `${repo} commit ${commit}` : "not known";
  } catch {
    return "not known";
  }
}
