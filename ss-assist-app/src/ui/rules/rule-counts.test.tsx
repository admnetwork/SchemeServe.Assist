// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { Rule, RuleAction } from "../../domain/rules/types";
import { RulesColumn } from "./RulesColumn";
import type { RulesData } from "./useRules";

// Slice 2a Task 17: the rule counts of the tabs agree, or say why they differ. Every value here is synthetic.

const REFER: RuleAction = {
  actionId: 1,
  actionTypeId: 6,
  actionTypeName: "Refer",
  parameters: [{ parameterValueId: 1, name: "Reason", value: "Synthetic reason" }],
};

// An Include Endorsement with no earlier remove. The check gives one warning for it.
const INCLUDE: RuleAction = {
  actionId: 2,
  actionTypeId: 3,
  actionTypeName: "Include Endorsement",
  parameters: [{ parameterValueId: 2, name: "EndorsementValue", value: "SYN1" }],
};

function rule(ruleId: number, fields: Partial<Rule> = {}): Rule {
  return {
    ruleId,
    schemeId: 88002,
    insurerId: 0,
    enabled: true,
    priority: ruleId,
    caseRecordType: "All",
    caseRecordStatus: "Quotation",
    masterAccountId: 7,
    conditions: [],
    actions: [REFER],
    ...fields,
  };
}

// 6 rules on the scheme: rules 1 to 4 are on, rule 5 is off, and Assist did not read rule 6.
function data(): RulesData {
  const rules = [rule(1), rule(2), rule(3), rule(4, { actions: [INCLUDE] }), rule(5, { enabled: false })];
  return {
    scheme: { schemeId: 88002, name: "Synthetic counted scheme", insurerIds: [], openId: "open-1" },
    total: 6,
    rules,
    problems: [{ index: 5, ruleId: 6, issues: [{ path: "priority", message: "Expected number" }] }],
    insurerNames: new Map(),
    questionTexts: new Map(),
    checkSources: { insurerIds: [] },
    sources: [],
    notRead: [],
  };
}

afterEach(cleanup);

describe("the rule counts of the rules view", () => {
  it("counts every rule on the scheme, and says how many Assist did not read", () => {
    render(<RulesColumn data={data()} />);
    const panel = within(screen.getByRole("tabpanel"));
    expect(
      panel.getByText("6 rules on the scheme, 1 not read. Of the 5 rules read: 4 switched on, 1 switched off. They use 1 insurer scope, 1 record type, and 1 status."),
    ).toBeTruthy();
    // The rule list shows the switched-on rules by default. Its count agrees with the summary.
    expect(panel.getByText(/^Showing 4 rules that are switched on,/)).toBeTruthy();
    expect(panel.getByText(/^The checks read the 4 switched-on rules and give/).textContent).toBe("The checks read the 4 switched-on rules and give 1 warning.");
  });

  it("says on the Warnings tab which rules the checks read, and which rules they do not read", () => {
    render(<RulesColumn data={data()} />);
    fireEvent.click(screen.getByRole("button", { name: "1 warning: open the Warnings tab" }));
    expect(screen.getByRole("tab", { name: "Warnings, 1 warning" }).getAttribute("aria-selected")).toBe("true");
    const panel = within(screen.getByRole("tabpanel"));
    expect(
      panel.getByText(
        /^1 warning\. 6 checks: .*\. The checks read the 4 switched-on rules, not the 1 switched-off rule, because a switched-off rule does not run\. Assist did not read 1 rule, so no check reads it\. A warning never blocks anything\.$/,
      ),
    ).toBeTruthy();
  });
});
