import { describe, expect, it } from "vitest";
import { backToDraft } from "./back-to-draft";
import { statusInput } from "./test-input";

describe("back-to-draft", () => {
  it("shows when the target is Draft", () => {
    expect(backToDraft.run(statusInput({ target: "Draft" }))).toEqual({
      state: "failed",
      findings: [{ target: "case record 900101", message: "Draft moves the case back. Check that this is intended." }],
    });
  });

  it("does not show for another target", () => {
    expect(backToDraft.run(statusInput({ target: "Quotation", status: "Draft" })).state).toBe("passed");
  });

  it("says that it is an assumption", () => {
    expect(backToDraft.source).toMatch(/^Assumption\./);
  });
});
