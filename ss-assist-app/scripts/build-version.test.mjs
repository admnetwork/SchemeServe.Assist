import { describe, expect, it } from "vitest";
import { buildVersion } from "./build-version.mjs";

const git = (answers) => (args) => {
  const answer = answers[args[0]];
  if (answer === undefined) throw new Error("Made-up failure");
  return answer;
};

describe("buildVersion", () => {
  it("names the repository, the last commit of the package, and its time", () => {
    expect(buildVersion(git({ "rev-parse": "ss-assist-app/\n", log: "abc1234 2026-12-24T10:00:00+00:00\n" }))).toBe("Assist commit abc1234 2026-12-24T10:00:00+00:00");
  });

  it("names the Workers repo, because the commit of a copy is one of that repo", () => {
    expect(buildVersion(git({ "rev-parse": "workers/ss-assist-app/\n", log: "def5678 2026-12-24T10:00:00+00:00\n" }))).toBe("Workers commit def5678 2026-12-24T10:00:00+00:00");
  });

  it.each([
    ["git fails", {}],
    ["the folder has no commit", { "rev-parse": "ss-assist-app/\n", log: "" }],
    ["git gives another text", { "rev-parse": "ss-assist-app/\n", log: "warning: made-up" }],
  ])("is not known when %s", (_label, answers) => {
    expect(buildVersion(git(answers))).toBe("not known");
  });
});
