import { describe, expect, it } from "vitest";
import { failureReason, plural } from "./text";

describe("plural", () => {
  it("uses the singular noun for 1 and the plural noun for every other count", () => {
    expect(plural(1, "rule", "rules")).toBe("1 rule");
    expect(plural(0, "rule", "rules")).toBe("0 rules");
    expect(plural(3, "status", "statuses")).toBe("3 statuses");
  });
});

describe("failureReason", () => {
  it("adds the kind of failure to the base text", () => {
    expect(failureReason("Base.", "http", 403)).toBe("Base. SchemeServe returned status 403.");
    expect(failureReason("Base.", "network", undefined)).toBe("Base. Assist could not connect to SchemeServe.");
    expect(failureReason("Base.", "bad-json", 200)).toBe("Base. The answer is not JSON that Assist can read.");
    expect(failureReason("Base.", "no-token", undefined)).toBe("Base.");
  });
});
