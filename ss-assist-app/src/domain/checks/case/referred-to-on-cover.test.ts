import { describe, expect, it } from "vitest";
import { referredToOnCover } from "./referred-to-on-cover";
import { statusInput } from "./test-input";

describe("referred-to-on-cover", () => {
  it("shows when the target is On Cover and the record is referred", () => {
    expect(referredToOnCover.run(statusInput({ target: "On Cover", referred: true }))).toEqual({
      state: "failed",
      findings: [{ target: "case record 900101", message: "This case is referred. Core lets an Administrator set it On Cover anyway." }],
    });
  });

  it("does not show when the record is not referred", () => {
    expect(referredToOnCover.run(statusInput({ target: "On Cover", referred: false })).state).toBe("passed");
  });

  it("does not show for a referred record and another target", () => {
    expect(referredToOnCover.run(statusInput({ target: "User Saved", referred: true })).state).toBe("passed");
  });

  it("cites the Core lines of the referral guard", () => {
    expect(referredToOnCover.source).toContain("CaseRecordCreationService.cs:2502-2505");
    expect(referredToOnCover.source).toContain(":2513-2516");
  });
});
