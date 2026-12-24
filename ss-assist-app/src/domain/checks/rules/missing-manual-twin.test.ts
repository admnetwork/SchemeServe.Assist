import { describe, expect, it } from "vitest";
import type { LibraryEndorsement } from "../../rules/library";
import { missingManualTwin } from "./missing-manual-twin";
import { include, remove, rule } from "./test-rules";

function library(...identifiers: (string | null)[]): LibraryEndorsement[] {
  return identifiers.map((identifier, index) => ({ endorsementLibId: index + 1, identifier, insurerId: 0 }));
}

// The library holds one twin pair, SYN01A and SYN01M, so the scheme uses the convention.
const WITH_PAIR = library("SYN01A", "SYN01M", "SYN02A");

describe("missing-manual-twin", () => {
  it("passes when each automatic identifier that a rule includes has its manual twin", () => {
    expect(missingManualTwin.run({ rules: [rule(1, { actions: [include("SYN01A")] })], library: WITH_PAIR })).toEqual({
      state: "passed",
      findings: [],
    });
  });

  it("fails for an included automatic identifier with no manual twin in the library", () => {
    expect(missingManualTwin.run({ rules: [rule(5, { actions: [include("SYN02A")] })], library: WITH_PAIR })).toEqual({
      state: "failed",
      findings: [
        {
          target: "5",
          ruleIds: [5],
          message: "Rule 5 includes the automatic endorsement SYN02A. The endorsement library has no manual twin SYN02M.",
        },
      ],
    });
  });

  it("does not run when Assist did not read the library", () => {
    const rules = [rule(5, { actions: [include("SYN02A")] })];
    for (const outcome of [missingManualTwin.run({ rules, library: null }), missingManualTwin.run({ rules })]) {
      expect(outcome.state).toBe("not evaluated");
      expect(outcome.findings).toEqual([]);
      if (outcome.state === "not evaluated") expect(outcome.reason).toMatch(/endorsement library/);
    }
  });

  it("does not run on a scheme of another account, because SchemeServe can hide the manual twin", () => {
    const outcome = missingManualTwin.run({ rules: [rule(5, { actions: [include("SYN02A")] })], library: WITH_PAIR, otherAccount: true });
    expect(outcome).toMatchObject({ state: "not evaluated", findings: [] });
    if (outcome.state === "not evaluated") expect(outcome.reason).toMatch(/hide the endorsements/);
  });

  it("does not run when the library holds no twin pair", () => {
    const outcome = missingManualTwin.run({ rules: [rule(5, { actions: [include("SYN02A")] })], library: library("SYN01A", "SYN02A", "SYN03M") });
    expect(outcome.state).toBe("not evaluated");
    if (outcome.state === "not evaluated") expect(outcome.reason).toMatch(/no pair/);
  });

  it("checks only an included identifier that ends in A, and skips a remove and a switched-off rule", () => {
    const rules = [
      rule(1, { actions: [include("SYN03")] }),
      rule(2, { actions: [remove("SYN04A")] }),
      rule(3, { enabled: false, actions: [include("SYN05A")] }),
      rule(4, { actions: [include("A")] }),
    ];
    expect(missingManualTwin.run({ rules, library: WITH_PAIR }).state).toBe("passed");
  });

  it("compares the identifiers with their case", () => {
    expect(missingManualTwin.run({ rules: [rule(1, { actions: [include("syn01A")] })], library: WITH_PAIR }).state).toBe("failed");
  });
});
