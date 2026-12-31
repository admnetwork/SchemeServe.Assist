// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { Rule, RuleAction } from "../../domain/rules/types";
import { RulesColumn } from "./RulesColumn";
import type { RulesData } from "../../jobs/rules/useRules";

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

function problem(ruleId: number) {
  return { index: ruleId - 1, ruleId, issues: [{ path: "priority", message: "Expected number" }] };
}

// With no argument: 6 rules on the scheme. Rules 1 to 4 are on, rule 5 is off, and Assist did not read rule 6.
function data(
  rules: Rule[] = [rule(1), rule(2), rule(3), rule(4, { actions: [INCLUDE] }), rule(5, { enabled: false })],
  problems = [problem(6)],
): RulesData {
  return {
    scheme: { schemeId: 88002, name: "Synthetic counted scheme", insurerIds: [], openId: "open-1" },
    total: rules.length + problems.length,
    rules,
    problems,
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

  it("says only that the scheme has no rules, and that no check ran, for an empty scheme", () => {
    render(<RulesColumn data={data([], [])} />);
    const panel = within(screen.getByRole("tabpanel"));
    expect(panel.getByText("0 rules on the scheme.")).toBeTruthy();
    expect(panel.getByText("No check ran, because no switched-on rule was read.")).toBeTruthy();
    expect(panel.queryByText(/switched on, 0 switched off/)).toBeNull();
    expect(panel.queryByText(/They use/)).toBeNull();
    expect(panel.queryByRole("button", { name: /open the Warnings tab$/ })).toBeNull();
  });

  it("says only how many rules Assist did not read, and that no check ran, when Assist read no rule", () => {
    render(<RulesColumn data={data([], [problem(1), problem(2)])} />);
    const panel = within(screen.getByRole("tabpanel"));
    expect(panel.getByText("2 rules on the scheme, 2 not read.")).toBeTruthy();
    expect(panel.getByText("No check ran, because no switched-on rule was read.")).toBeTruthy();
    expect(panel.queryByText(/Of the 0 rules read/)).toBeNull();
    expect(panel.queryByText(/They use/)).toBeNull();
  });
});
