// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { Rule, RuleAction } from "../../domain/rules/types";
import { RulesColumn } from "./RulesColumn";
import type { RulesData } from "../../jobs/rules/useRules";

// A rule selected from a finding on the Warnings tab, with the group by, the filters, and the search of Task 5.
// Synthetic rules. No value comes from inputs/.
//
// - Quotation, any insurer: rules 1 to 5, then rule 7, which includes SYN84A with no remove. Rule 7 is the 6th row.
// - Quotation, Synthetic Mutual, Renewal: rule 40.
// - Pending, Synthetic Mutual: rule 30, which includes SYN09 with no remove.
// The checks read only the switched-on rules, so no finding names a switched-off rule. filter.test.ts proves that
// revealRule sets Both for a switched-off rule. Here, Off only hides a switched-on rule.

const MUTUAL = 41;

function refer(): RuleAction {
  return { actionId: 1, actionTypeId: 6, actionTypeName: "Refer", parameters: [{ parameterValueId: 1, name: "Reason", value: "Synthetic reason" }] };
}

function include(identifier: string): RuleAction {
  return {
    actionId: 2,
    actionTypeId: 3,
    actionTypeName: "Include Endorsement",
    parameters: [{ parameterValueId: 2, name: "EndorsementValue", value: identifier }],
  };
}

function rule(ruleId: number, fields: Partial<Rule> = {}): Rule {
  return {
    ruleId,
    schemeId: 55,
    insurerId: 0,
    enabled: true,
    priority: ruleId,
    caseRecordType: "All",
    caseRecordStatus: "Quotation",
    masterAccountId: 7,
    conditions: [],
    actions: [refer()],
    ...fields,
  };
}

function data(): RulesData {
  const rules = [
    rule(1),
    rule(2),
    rule(3),
    rule(4),
    rule(5),
    rule(7, { priority: 99, actions: [include("SYN84A")] }),
    rule(40, { insurerId: MUTUAL, caseRecordType: "Renewal" }),
    rule(30, { insurerId: MUTUAL, caseRecordStatus: "Pending", actions: [include("SYN09")] }),
  ];
  return {
    scheme: { schemeId: 55, name: "Synthetic cargo", insurerIds: [MUTUAL], openId: "open-1" },
    total: rules.length,
    rules,
    problems: [],
    insurerNames: new Map([[MUTUAL, "Synthetic Mutual"]]),
    questionTexts: new Map(),
    // Only the insurers of the scheme were read for the checks.
    checkSources: { insurerIds: [MUTUAL] },
    sources: [],
    notRead: [],
  };
}

function select(ruleId: number) {
  fireEvent.click(screen.getByRole("tab", { name: /^Warnings, / }));
  fireEvent.click(within(screen.getByRole("tabpanel")).getAllByRole("button", { name: `Open rule ${ruleId}` })[0]);
  expect(screen.getByRole("tab", { name: "Rules" }).getAttribute("aria-selected")).toBe("true");
}

function selectedRow(ruleId: number) {
  const row = screen.getByRole("listitem", { name: `Rule ${ruleId}` });
  expect(row.getAttribute("aria-current")).toBe("true");
  expect(screen.getByRole("region", { name: `Rule ${ruleId} in words` })).toBeTruthy();
  return row;
}

function press(group: string, name: string) {
  fireEvent.click(within(screen.getByRole("group", { name: group })).getByRole("button", { name }));
}

function pressed(group: string): string[] {
  return within(screen.getByRole("group", { name: group }))
    .getAllByRole("button")
    .filter((button) => button.getAttribute("aria-pressed") === "true")
    .map((button) => button.textContent ?? "");
}

function choose(label: string, option: string) {
  const element = screen.getByRole("combobox", { name: label }) as HTMLSelectElement;
  const found = Array.from(element.options).find((item) => item.textContent === option);
  if (!found) throw new Error(`no option ${option}`);
  fireEvent.change(element, { target: { value: found.value } });
}

function chosen(label: string): string {
  return (screen.getByRole("combobox", { name: label }) as HTMLSelectElement).selectedOptions[0].textContent ?? "";
}

function searchBox(): HTMLInputElement {
  return screen.getByRole("searchbox", { name: "Search the rules" }) as HTMLInputElement;
}

afterEach(cleanup);

describe("a rule selected from a finding", () => {
  it("opens its insurer group past the first rows, grouped by insurer", () => {
    render(<RulesColumn data={data()} />);
    press("Group by", "Insurer");
    select(7);
    selectedRow(7);
    expect(pressed("Group by")).toEqual(["Insurer"]);
  });

  it("opens its record type group past the first rows, grouped by record type", () => {
    render(<RulesColumn data={data()} />);
    press("Group by", "Record type");
    select(30);
    selectedRow(30);
    expect(pressed("Show")).toEqual(["On only"]);
  });

  it("keeps a search and a filter that the rule matches", () => {
    render(<RulesColumn data={data()} />);
    fireEvent.change(searchBox(), { target: { value: "SYN84A" } });
    choose("Insurer", "Any insurer");
    select(7);
    selectedRow(7);
    expect(searchBox().value).toBe("SYN84A");
    expect(chosen("Insurer")).toBe("Any insurer");
  });

  it("clears the search and each filter that hides the rule, and keeps the grouping", () => {
    render(<RulesColumn data={data()} />);
    press("Group by", "Record type");
    fireEvent.change(searchBox(), { target: { value: "Synthetic reason" } });
    choose("Insurer", "Synthetic Mutual");
    choose("Record type", "Renewal");
    choose("Status", "Quotation");
    expect(screen.queryByRole("listitem", { name: "Rule 7" })).toBeNull();
    select(7);
    selectedRow(7);
    expect(searchBox().value).toBe("");
    expect(chosen("Insurer")).toBe("All 2 scopes");
    expect(chosen("Record type")).toBe("All 2");
    expect(chosen("Status")).toBe("Quotation");
    expect(pressed("Group by")).toEqual(["Record type"]);
  });

  it("sets Both when Off only hides a switched-on rule, so the Show control and the row agree", () => {
    render(<RulesColumn data={data()} />);
    press("Show", "Off only");
    select(7);
    selectedRow(7);
    expect(pressed("Show")).toEqual(["Both"]);
  });

  it("leaves the focus in the search box when the person types after a selection, and ends the selection", () => {
    render(<RulesColumn data={data()} />);
    select(7);
    selectedRow(7);
    searchBox().focus();
    fireEvent.change(searchBox(), { target: { value: "S" } });
    expect(document.activeElement).toBe(searchBox());
    expect(document.querySelectorAll('[aria-current="true"]')).toHaveLength(0);
  });

  it("takes the focus to the selected row once, so a group that opens again keeps the focus on its toggle", () => {
    render(<RulesColumn data={data()} />);
    select(7);
    expect(document.activeElement).toBe(selectedRow(7));
    fireEvent.click(screen.getByRole("button", { name: "Close group Quotation" }));
    const toggle = screen.getByRole("button", { name: "Open group Quotation" });
    toggle.focus();
    fireEvent.click(toggle);
    expect(document.activeElement).toBe(toggle);
  });
});
