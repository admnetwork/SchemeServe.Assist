// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Rule } from "../../domain/rules/types";
import { DEBUG_KEY, DebugProvider } from "../debug";
import { ComparisonGroup } from "./ComparisonGroup";
import { insurerChangeComparison, insurerComparison, type RulesComparison } from "../../jobs/rules/request-text";
import rulesCss from "./rules.css?raw";
import { cpuTimer } from "../../../test/cpu-time";

// The group of a comparison on the Rules tab. Slice 3, Task 22. Synthetic rules only. No value comes from inputs/.

afterEach(cleanup);

const MUTUAL = 41;
const RE = 42;
const names = new Map([
  [MUTUAL, "Synthetic Mutual"],
  [RE, "Synthetic Re"],
]);
const questions = new Map([["ShopType", "Shop type"]]);

function rule(ruleId: number, insurerId: number, testValue: string, fields: Partial<Rule> = {}): Rule {
  return {
    ruleId,
    schemeId: 55,
    insurerId,
    enabled: true,
    priority: 10,
    caseRecordType: "All",
    caseRecordStatus: "Quotation",
    masterAccountId: 7,
    conditions: [
      {
        conditionId: ruleId * 10,
        conditionTypeId: 902,
        conditionTypeName: "Get Answer",
        operator: { known: true, name: "Equal_To" },
        testValue,
        parameters: [{ parameterValueId: ruleId * 100, name: "QuestionName", value: "ShopType" }],
      },
    ],
    actions: [{ actionId: ruleId * 10, actionTypeId: 911, actionTypeName: "Refer", parameters: [] }],
    ...fields,
  };
}

// 1 and 2 are the same. 3 and 4 differ in the test value. 5 and 6 are only under Mutual, at two statuses. 7 is only under Re.
const rules: Rule[] = [
  rule(1, MUTUAL, "Yes"),
  rule(2, RE, "Yes"),
  rule(3, MUTUAL, "Shop", { conditions: [{ ...rule(0, 0, "").conditions[0], conditionId: 30, conditionTypeName: "Table Row Count", testValue: "3" }] }),
  rule(4, RE, "Shop", { conditions: [{ ...rule(0, 0, "").conditions[0], conditionId: 40, conditionTypeName: "Table Row Count", testValue: "5" }] }),
  rule(5, MUTUAL, "No", { caseRecordStatus: "Pending" }),
  rule(6, MUTUAL, "Maybe", { caseRecordStatus: "On Cover", caseRecordType: "Renewal" }),
  rule(7, RE, "Other", { caseRecordStatus: "NTU", conditions: [] }),
];

function show(comparison: RulesComparison, onOpenRule = vi.fn(), debug = false) {
  const storage = { getItem: (key: string) => (key === DEBUG_KEY && debug ? "true" : null), setItem: () => {} };
  render(
    <DebugProvider available storage={storage}>
      <ComparisonGroup comparison={comparison} onOpenRule={onOpenRule} onClose={() => {}} />
    </DebugProvider>,
  );
  return within(screen.getByRole("region", { name: comparison.title }));
}

describe("ComparisonGroup for two insurers", () => {
  it("starts with the counts of each insurer", () => {
    const group = show(insurerComparison(rules, MUTUAL, RE, names, questions));
    const counts = within(group.getByRole("list", { name: "Counts" }));
    expect(counts.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Synthetic Mutual: 1 the same, 1 that differs in a value, 2 only under Synthetic Mutual.",
      "Synthetic Re: 1 the same, 1 that differs in a value, 1 only under Synthetic Re.",
    ]);
  });

  it("shows each pair that differs in a value with the rule in words and each value side by side under the insurer names", () => {
    const onOpenRule = vi.fn();
    const group = show(insurerComparison(rules, MUTUAL, RE, names, questions), onOpenRule);
    const pairs = within(group.getByRole("region", { name: "Differ in a value, 1 pair" }));
    const pair = within(pairs.getByRole("listitem", { name: "Rule 3 and rule 4" }));
    expect(pair.getByText("Refer, on the number of rows in “Shop type”")).toBeTruthy();
    const left = within(pair.getByRole("group", { name: "Synthetic Mutual" }));
    const right = within(pair.getByRole("group", { name: "Synthetic Re" }));
    expect(left.getByText("The number of rows in “Shop type” is 3")).toBeTruthy();
    expect(right.getByText("The number of rows in “Shop type” is 5")).toBeTruthy();
    fireEvent.click(pair.getByRole("button", { name: "Open rule 4" }));
    expect(onOpenRule).toHaveBeenCalledWith(4);
  });

  it("lists the rules under one insurer only in status groups that start closed, each with its count", () => {
    const group = show(insurerComparison(rules, MUTUAL, RE, names, questions));
    const only = within(group.getByRole("region", { name: "Only under Synthetic Mutual, 2 rules" }));
    const pending = only.getByRole("button", { name: "Pending, 1 rule" });
    const onCover = only.getByRole("button", { name: "On Cover, 1 rule" });
    expect(pending.getAttribute("aria-expanded")).toBe("false");
    expect(onCover.getAttribute("aria-expanded")).toBe("false");
    expect(only.queryByText("Refers when the answer to “Shop type” is No")).toBeNull();
    fireEvent.click(pending);
    expect(pending.getAttribute("aria-expanded")).toBe("true");
    expect(only.getByText("Refers when the answer to “Shop type” is No")).toBeTruthy();
    expect(only.getByRole("button", { name: "Open rule 5" })).toBeTruthy();
  });

  it("gives the count of the same rules, and lists them in words when the person opens the list", () => {
    const group = show(insurerComparison(rules, MUTUAL, RE, names, questions));
    const same = group.getByRole("button", { name: "The same under both, 1 rule" });
    expect(same.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(same);
    expect(group.getByRole("button", { name: "Open rule 1" })).toBeTruthy();
    expect(group.getAllByText("Refers when the answer to “Shop type” is Yes").length).toBeGreaterThan(0);
  });

  it("gives each section and each status group a heading", () => {
    const group = show(insurerComparison(rules, MUTUAL, RE, names, questions));
    expect(group.getByRole("heading", { level: 3, name: "Differ in a value" })).toBeTruthy();
    expect(group.getByRole("heading", { level: 3, name: "Only under Synthetic Mutual" })).toBeTruthy();
    expect(group.getByRole("heading", { level: 3, name: "Only under Synthetic Re" })).toBeTruthy();
    expect(group.getByRole("heading", { level: 3, name: "The same under both, 1 rule" })).toBeTruthy();
    expect(group.getByRole("heading", { level: 4, name: "Pending, 1 rule" })).toBeTruthy();
  });

  it("keeps the white space of a value that the words cannot show", () => {
    const set = [rule(11, MUTUAL, "Yes"), rule(12, RE, "Yes  ")];
    const group = show(insurerComparison(set, MUTUAL, RE, names, questions));
    const right = group.getByRole("group", { name: "Synthetic Re" });
    const box = right.querySelector(".change-grid__box") as HTMLElement;
    expect(box.textContent).toBe('Test value: "Yes  "');
    expect(box.classList.contains("comparison-pair__box")).toBe(false);
  });

  it("uses a button for each control, so each one can be reached with the keyboard", () => {
    const group = show(insurerComparison(rules, MUTUAL, RE, names, questions));
    for (const control of group.getAllByRole("button")) expect(control.tagName).toBe("BUTTON");
  });

  it("shows the raw form only in Debug", () => {
    const comparison = insurerComparison(rules, MUTUAL, RE, names, questions);
    const plain = show(comparison);
    expect(plain.queryAllByLabelText("Raw form")).toHaveLength(0);
    cleanup();
    const debug = show(comparison, vi.fn(), true);
    expect(debug.getAllByLabelText("Raw form").length).toBeGreaterThan(0);
  });

  it("shows a group of 1,000 synthetic rules in under 200 ms", () => {
    const many: Rule[] = [];
    const statuses = ["Quotation", "Pending", "On Cover", "NTU"];
    for (let i = 0; i < 1000; i += 1) {
      many.push(rule(10000 + i, i % 2 === 0 ? MUTUAL : RE, String(i % 13), { caseRecordStatus: statuses[i % 4], priority: i % 17 }));
    }
    const start = cpuTimer();
    show(insurerComparison(many, MUTUAL, RE, names, questions));
    expect(start()).toBeLessThan(200);
  });
});

describe("ComparisonGroup for a run-off", () => {
  it("gives the reason once, and each line says what the rule does", () => {
    const group = show(insurerChangeComparison(rules, { mode: "run-off", from: MUTUAL }, names, questions));
    const list = within(group.getByRole("region", { name: "Rules that the run-off touches, 4 rules" }));
    expect(list.getByText("A run-off of Synthetic Mutual touches each switched-on rule under it.")).toBeTruthy();
    fireEvent.click(list.getByRole("button", { name: "Quotation, 2 rules" }));
    expect(list.getByText("Refers when the answer to “Shop type” is Yes")).toBeTruthy();
    expect(list.queryByText(/touches each switched-on rule under it\..*touches/)).toBeNull();
  });
});

describe("the comparison styles", () => {
  it("add no colour of their own: each colour comes from a token", () => {
    const start = rulesCss.indexOf("/* The group of a comparison");
    const css = rulesCss.slice(start);
    expect(start).toBeGreaterThan(-1);
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
  });
});
