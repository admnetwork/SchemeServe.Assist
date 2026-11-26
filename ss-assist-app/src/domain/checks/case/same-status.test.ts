import { describe, expect, it } from "vitest";
import { sameStatus } from "./same-status";
import { statusInput } from "./test-input";

describe("same-status", () => {
  it("shows when the target is equal to the current status", () => {
    expect(sameStatus.run(statusInput({ status: "User Saved", target: "User Saved" }))).toEqual({
      state: "failed",
      findings: [
        {
          target: "case record 900101",
          message: "The status does not change. The rules run again, and documents and emails go out again.",
        },
      ],
    });
  });

  it("does not show when the target is another status", () => {
    expect(sameStatus.run(statusInput({ status: "Quotation", target: "User Saved" })).state).toBe("passed");
  });

  it("compares the exact label, so a status text with other case is not the same", () => {
    expect(sameStatus.run(statusInput({ status: "user saved", target: "User Saved" })).state).toBe("passed");
  });

  it("cites the Core line that runs the change", () => {
    expect(sameStatus.source).toContain("CaseRecordCreationService.cs:2481-2485");
  });
});
