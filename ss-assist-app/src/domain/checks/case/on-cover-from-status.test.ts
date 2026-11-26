import { describe, expect, it } from "vitest";
import { onCoverFromStatus } from "./on-cover-from-status";
import { statusInput } from "./test-input";

describe("on-cover-from-status", () => {
  it("shows when the target is On Cover and the status is Draft", () => {
    expect(onCoverFromStatus.run(statusInput({ target: "On Cover", status: "Draft" }))).toEqual({
      state: "failed",
      findings: [{ target: "case record 900101", message: "Core refuses this for a user below Administrator. Check that this is intended." }],
    });
  });

  it("shows for a status that Assist cannot set, such as Imminent", () => {
    expect(onCoverFromStatus.run(statusInput({ target: "On Cover", status: "Imminent" })).state).toBe("failed");
  });

  it.each(["Pending", "Quotation", "User Saved"])("does not show when the status is %s", (status) => {
    expect(onCoverFromStatus.run(statusInput({ target: "On Cover", status })).state).toBe("passed");
  });

  it("does not show for another target", () => {
    expect(onCoverFromStatus.run(statusInput({ target: "Cancelled", status: "Draft" })).state).toBe("passed");
  });

  it("cites the Core lines of the status guard", () => {
    expect(onCoverFromStatus.source).toContain("CaseRecordCreationService.cs:2507-2511");
  });
});
