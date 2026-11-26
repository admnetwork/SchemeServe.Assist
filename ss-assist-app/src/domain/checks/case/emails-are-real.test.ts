import { describe, expect, it } from "vitest";
import { emailsAreReal } from "./emails-are-real";
import { statusInput } from "./test-input";

describe("emails-are-real", () => {
  it.each(["labs", "beta"] as const)("shows on %s", (environment) => {
    expect(emailsAreReal.run(statusInput({ environment }))).toEqual({
      state: "failed",
      findings: [{ target: "case record 900101", message: "Emails go to the scheme's own recipients." }],
    });
  });

  it.each(["dev", "live"] as const)("does not show on %s", (environment) => {
    expect(emailsAreReal.run(statusInput({ environment })).state).toBe("passed");
  });

  it("cites the Core lines of the status change", () => {
    expect(emailsAreReal.source).toContain("CaseRecordCreationService.cs:2449-2496");
  });
});
