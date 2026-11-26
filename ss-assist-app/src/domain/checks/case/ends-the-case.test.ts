import { describe, expect, it } from "vitest";
import { TARGET_STATUSES } from "../../case/statuses";
import { endsTheCase } from "./ends-the-case";
import { statusInput } from "./test-input";

const ENDS = ["Cancelled", "Lapsed", "NTU", "Declined"] as const;

describe("ends-the-case", () => {
  it.each(ENDS)("shows when the target is %s", (target) => {
    expect(endsTheCase.run(statusInput({ target }))).toEqual({
      state: "failed",
      findings: [{ target: "case record 900101", message: "This status ends the case. Assist cannot undo it." }],
    });
  });

  it.each(TARGET_STATUSES.filter((status) => !(ENDS as readonly string[]).includes(status)))("does not show when the target is %s", (target) => {
    expect(endsTheCase.run(statusInput({ target })).state).toBe("passed");
  });

  it("says that it is an assumption", () => {
    expect(endsTheCase.source).toMatch(/^Assumption\./);
  });
});
