// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { RuleInRunOrder } from "../../domain/rules/run-order";
import type { Rule } from "../../domain/rules/types";
import { RuleDetail } from "./RuleDetail";

afterEach(cleanup);

// A synthetic rule with a null status. No value comes from inputs/.
function item(): RuleInRunOrder {
  const rule: Rule = {
    ruleId: 9201,
    schemeId: 55,
    insurerId: 0,
    enabled: true,
    priority: 10,
    caseRecordType: "All",
    caseRecordStatus: null,
    masterAccountId: 7,
    conditions: [],
    actions: [],
  };
  return { rule, position: 1, group: 1, tieWith: [] };
}

describe("RuleDetail", () => {
  it("says no status for a rule with a null status", () => {
    const one = item();
    render(<RuleDetail item={one} statusOrder={[one]} insurerNames={new Map()} questionTexts={new Map()} />);
    expect(screen.getByText("position 1 of 1 at no status, in the group any insurer, All")).toBeTruthy();
  });
});
