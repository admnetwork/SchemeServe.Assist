// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_RULES_VIEW_STATE, type RulesViewState } from "../../domain/rules/filter";
import type { Rule, RuleAction, RuleCondition } from "../../domain/rules/types";
import tokensCss from "../tokens.css?raw";
import viewCss from "./rules-view.css?raw";
import { RulesColumn } from "./RulesColumn";
import { RulesView } from "./RulesView";
import type { RulesData } from "../../jobs/rules/useRules";

// Group by, filters, and search of the rules view, artboards R01, R02, and R04.
// The fixture is synthetic. No value comes from inputs/.
//
// Quotation, scope group 1: 101 to 107 ask SynthBuildingSI in a Get Answer condition. 108 names it in a formula.
//   109 asks it too, and is off. Run positions 1 to 8.
// Quotation, scope group 3: 201 (Synthetic Mutual) sets SynthBuildingSI in an action. Run position 9.
// Quotation, scope group 4: 202 (Synthetic Mutual, Renewal) asks SynthRoof. Run position 10.
// Pending: 301 (Synthetic Re) sets SynthBuildingSI in an action. Run position 1. 302 is off.

const MUTUAL = 41;
const RE = 42;
let nextId = 1;

function params(values: Record<string, string>) {
  return Object.entries(values).map(([name, value]) => ({ parameterValueId: nextId++, name, value }));
}

function askBuildings(): RuleCondition {
  return {
    conditionId: nextId++,
    conditionTypeId: 902,
    conditionTypeName: "Get Answer",
    operator: { known: true, name: "Greater_Than" },
    testValue: "500000",
    parameters: params({ QuestionName: "SynthBuildingSI", ColumnName: "" }),
  };
}

function askRoof(): RuleCondition {
  return { ...askBuildings(), operator: { known: true, name: "Equal_To" }, testValue: "Yes", parameters: params({ QuestionName: "SynthRoof" }) };
}

function formula(): RuleCondition {
  return {
    conditionId: nextId++,
    conditionTypeId: 952,
    conditionTypeName: "Formula",
    operator: { known: true, name: "Equal_To" },
    testValue: "true",
    parameters: params({ FormulaOne: "[SynthBuildingSI_Cover] > 500000", QuestionName: "" }),
  };
}

function refer(): RuleAction {
  return { actionId: nextId++, actionTypeId: 911, actionTypeName: "Refer", parameters: params({ Reason: "Synthetic reason" }) };
}

function setBuildings(): RuleAction {
  return { actionId: nextId++, actionTypeId: 912, actionTypeName: "Set Answer", parameters: params({ QuestionName: "SynthBuildingSI", AnswerValue: "0" }) };
}

function rule(ruleId: number, fields: Partial<Rule> = {}): Rule {
  return {
    ruleId,
    schemeId: 55,
    insurerId: 0,
    enabled: true,
    priority: 10,
    caseRecordType: "All",
    caseRecordStatus: "Quotation",
    masterAccountId: 7,
    conditions: [askBuildings()],
    actions: [refer()],
    ...fields,
  };
}

function data(): RulesData {
  const rules = [
    ...[101, 102, 103, 104, 105, 106, 107].map((id, index) => rule(id, { priority: (index + 1) * 10 })),
    rule(108, { priority: 80, conditions: [formula()] }),
    rule(109, { priority: 90, enabled: false }),
    rule(201, { insurerId: MUTUAL, priority: 5, conditions: [askRoof()], actions: [setBuildings()] }),
    rule(202, { insurerId: MUTUAL, caseRecordType: "Renewal", conditions: [askRoof()] }),
    rule(301, { insurerId: RE, caseRecordStatus: "Pending", conditions: [askRoof()], actions: [setBuildings()] }),
    rule(302, { caseRecordStatus: "Pending", conditions: [askRoof()], enabled: false }),
  ];
  return {
    scheme: { schemeId: 55, name: "Synthetic cargo", insurerIds: [MUTUAL, RE], openId: "open-1" },
    total: rules.length,
    rules,
    problems: [],
    insurerNames: new Map([
      [MUTUAL, "Synthetic Mutual"],
      [RE, "Synthetic Re"],
    ]),
    questionTexts: new Map([
      ["SynthBuildingSI", "Buildings sum insured"],
      ["SynthRoof", "Flat roof"],
    ]),
    // Only the insurers of the scheme were read for the checks.
    checkSources: { insurerIds: [MUTUAL, RE] },
    sources: [],
    notRead: [],
  };
}

function region(name: string) {
  return within(screen.getByRole("region", { name }));
}

function row(ruleId: number) {
  return within(screen.getByRole("listitem", { name: `Rule ${ruleId}` }));
}

function shownIds(name: string): number[] {
  return region(name)
    .queryAllByRole("listitem")
    .map((item) => item.getAttribute("aria-label") ?? "")
    .filter((label) => label.startsWith("Rule "))
    .map((label) => Number(label.slice(5)));
}

function regionNames(): string[] {
  return screen
    .queryAllByRole("region")
    .map((item) => item.getAttribute("aria-label") ?? "")
    .filter((label) => !label.endsWith(" in words"));
}

// A paragraph with this exact text, across its child elements.
function paragraph(text: string) {
  return screen.getByText((_, element) => element?.tagName === "P" && element.textContent === text);
}

function search(text: string) {
  fireEvent.change(screen.getByRole("searchbox", { name: "Search the rules" }), { target: { value: text } });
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
  const select = screen.getByRole("combobox", { name: label }) as HTMLSelectElement;
  const found = Array.from(select.options).find((item) => item.textContent === option);
  if (!found) throw new Error(`no option ${option}`);
  fireEvent.change(select, { target: { value: found.value } });
}

let setItem: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  setItem = vi.spyOn(Storage.prototype, "setItem");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

describe("the search box", () => {
  it("lists every match by status in run order, with no N more, and the place of each match", () => {
    render(<RulesColumn data={data()} />);
    expect(screen.getByRole("button", { name: "3 more rules in this group" })).toBeTruthy();
    search("SynthBuildingSI");

    expect(paragraph("10 rules match SynthBuildingSI: 9 at Quotation, 1 at Pending. 1 rule does not match.")).toBeTruthy();
    expect(regionNames()).toEqual(["Status Quotation", "Status Pending"]);
    expect(shownIds("Status Quotation")).toEqual([101, 102, 103, 104, 105, 106, 107, 108, 201]);
    expect(screen.queryByRole("button", { name: /more (matching )?rules?/ })).toBeNull();
    expect(region("Status Quotation").getByText("9 matching rules")).toBeTruthy();
    expect(region("Status Pending").getByText("1 matching rule")).toBeTruthy();

    expect(row(101).getByText("matched in condition C1, parameter QuestionName")).toBeTruthy();
    expect(row(108).getByText("matched in condition C1, formula text")).toBeTruthy();
    expect(row(201).getByText("matched in action A1, parameter QuestionName")).toBeTruthy();
    expect(row(201).getByTitle("Run position").textContent).toBe("9");

    fireEvent.click(screen.getByRole("button", { name: "Open group Pending" }));
    expect(row(301).getByText("matched in action A1, parameter QuestionName")).toBeTruthy();
  });

  it("matches the question text that the words show", () => {
    render(<RulesColumn data={data()} />);
    search("flat roof");
    expect(paragraph("3 rules match flat roof: 2 at Quotation, 1 at Pending. 8 rules do not match.")).toBeTruthy();
    expect(row(202).getByText("matched in summary and condition C1, words")).toBeTruthy();
  });

  it("counts the matches that are switched off, and Show them shows them", () => {
    render(<RulesColumn data={data()} />);
    search("SynthBuildingSI");
    expect(paragraph("1 more match is switched off and hidden. Show them")).toBeTruthy();
    expect(screen.queryByRole("listitem", { name: "Rule 109" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show them" }));
    expect(pressed("Show")).toEqual(["Both"]);
    expect(shownIds("Status Quotation")).toContain(109);
    expect(row(109).getByLabelText("No run position")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Hide them" }));
    expect(pressed("Show")).toEqual(["On only"]);
  });

  it("says when no rule matches, and clearing the search brings back the groups", () => {
    render(<RulesColumn data={data()} />);
    search("nothing like this");
    expect(paragraph("No rule matches nothing like this. 11 rules do not match.")).toBeTruthy();
    expect(regionNames()).toEqual([]);
    search("");
    expect(regionNames()).toEqual(["Status Quotation", "Status Pending"]);
    expect(screen.getByRole("button", { name: "3 more rules in this group" })).toBeTruthy();
  });
});

describe("group by", () => {
  it("starts on Status, and groups by insurer scope with the run position of each rule at its status, as in R04", () => {
    render(<RulesColumn data={data()} />);
    expect(pressed("Group by")).toEqual(["Status"]);
    press("Group by", "Insurer");
    expect(pressed("Group by")).toEqual(["Insurer"]);
    expect(regionNames()).toEqual(["Insurer Any insurer", "Insurer Synthetic Mutual", "Insurer Synthetic Re"]);
    expect(
      paragraph(
        "Showing 11 rules that are switched on, grouped by insurer scope. Each row shows its run position at its status, because the rules run by status.",
      ),
    ).toBeTruthy();
    expect(region("Insurer Any insurer").getByText("8 rules")).toBeTruthy();
    expect(shownIds("Insurer Any insurer")).toEqual([101, 102, 103, 104, 105]);
    fireEvent.click(screen.getByRole("button", { name: "3 more rules under this insurer" }));
    expect(shownIds("Insurer Any insurer")).toEqual([101, 102, 103, 104, 105, 106, 107, 108]);

    fireEvent.click(screen.getByRole("button", { name: "Open group Synthetic Mutual" }));
    expect(shownIds("Insurer Synthetic Mutual")).toEqual([201, 202]);
    expect(row(201).getByTitle("Run position").textContent).toBe("9");
    expect(row(202).getByTitle("Run position").textContent).toBe("10");
    fireEvent.click(screen.getByRole("button", { name: "Open group Synthetic Re" }));
    expect(row(301).getByTitle("Run position").textContent).toBe("1");
  });

  it("counts the switched-off rules of an insurer when both show", () => {
    render(<RulesColumn data={data()} />);
    press("Group by", "Insurer");
    press("Show", "Both");
    expect(region("Insurer Any insurer").getByText("10 rules, 2 of them switched off")).toBeTruthy();
  });

  it("groups by record type", () => {
    render(<RulesColumn data={data()} />);
    press("Group by", "Record type");
    expect(regionNames()).toEqual(["Record type All", "Record type Renewal"]);
    fireEvent.click(screen.getByRole("button", { name: "Open group Renewal" }));
    expect(shownIds("Record type Renewal")).toEqual([202]);
    expect(row(202).getByTitle("Run position").textContent).toBe("10");
  });

  it("keeps a search when the grouping changes", () => {
    render(<RulesColumn data={data()} />);
    search("SynthBuildingSI");
    press("Group by", "Insurer");
    expect(regionNames()).toEqual(["Insurer Any insurer", "Insurer Synthetic Mutual", "Insurer Synthetic Re"]);
    expect(shownIds("Insurer Any insurer")).toEqual([101, 102, 103, 104, 105, 106, 107, 108]);
    expect(region("Insurer Any insurer").getByText("8 matching rules")).toBeTruthy();
  });
});

describe("the Show control", () => {
  it("shows the switched-off rules only, all of them, with Off only", () => {
    render(<RulesColumn data={data()} />);
    press("Show", "Off only");
    expect(pressed("Show")).toEqual(["Off only"]);
    expect(paragraph("2 rules match the filters: 1 at Quotation, 1 at Pending.")).toBeTruthy();
    expect(shownIds("Status Quotation")).toEqual([109]);
    expect(screen.queryByRole("button", { name: "Show them" })).toBeNull();
  });

  it("replaces Show them with Both, and Hide them with On only", () => {
    render(<RulesColumn data={data()} />);
    expect(paragraph("2 switched-off rules hidden. Show them")).toBeTruthy();
    press("Show", "Both");
    expect(paragraph("2 switched-off rules shown. Hide them")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Hide them" }));
    expect(pressed("Show")).toEqual(["On only"]);
    fireEvent.click(screen.getByRole("button", { name: "Show them" }));
    expect(pressed("Show")).toEqual(["Both"]);
  });
});

describe("the filters", () => {
  it("filter by insurer scope, record type, and status, and show every match", () => {
    render(<RulesColumn data={data()} />);
    choose("Insurer", "Any insurer");
    expect(paragraph("8 rules match the filters: 8 at Quotation.")).toBeTruthy();
    expect(shownIds("Status Quotation")).toEqual([101, 102, 103, 104, 105, 106, 107, 108]);

    choose("Insurer", "Synthetic Mutual");
    expect(shownIds("Status Quotation")).toEqual([201, 202]);
    choose("Record type", "Renewal");
    expect(shownIds("Status Quotation")).toEqual([202]);
    choose("Record type", "All 2");
    choose("Insurer", "All 3 scopes");
    choose("Status", "Pending");
    expect(regionNames()).toEqual(["Status Pending"]);
    expect(shownIds("Status Pending")).toEqual([301]);
  });

  it("work together with a search", () => {
    render(<RulesColumn data={data()} />);
    choose("Insurer", "Synthetic Mutual");
    search("SynthBuildingSI");
    expect(paragraph("1 rule matches SynthBuildingSI: 1 at Quotation. 1 rule does not match.")).toBeTruthy();
    expect(shownIds("Status Quotation")).toEqual([201]);
  });
});

describe("RulesView state", () => {
  it("shows the view that a RulesViewState sets, and gives each change as a whole new state", () => {
    const set: RulesViewState = { ...DEFAULT_RULES_VIEW_STATE, text: "SynthBuildingSI", groupBy: "insurer", show: "both", insurer: 0, showRaw: true };
    const onStateChange = vi.fn();
    render(<RulesView data={data()} state={set} onStateChange={onStateChange} />);
    expect((screen.getByRole("searchbox", { name: "Search the rules" }) as HTMLInputElement).value).toBe("SynthBuildingSI");
    expect(pressed("Group by")).toEqual(["Insurer"]);
    expect(pressed("Show")).toEqual(["Both"]);
    expect((screen.getByRole("combobox", { name: "Insurer" }) as HTMLSelectElement).selectedOptions[0].textContent).toBe("Any insurer");
    expect((screen.getByRole("checkbox", { name: "Raw form" }) as HTMLInputElement).checked).toBe(true);
    expect(regionNames()).toEqual(["Insurer Any insurer"]);
    expect(shownIds("Insurer Any insurer")).toEqual([101, 102, 103, 104, 105, 106, 107, 108, 109]);

    press("Group by", "Record type");
    expect(onStateChange).toHaveBeenLastCalledWith({ ...set, groupBy: "recordType" });
    choose("Status", "Pending");
    expect(onStateChange).toHaveBeenLastCalledWith({ ...set, status: "Pending" });
  });
});

describe("an insurer filter that no rule uses", () => {
  it("shows the insurer label, not the raw id", () => {
    render(<RulesView data={data()} state={{ ...DEFAULT_RULES_VIEW_STATE, insurer: 99 }} onStateChange={vi.fn()} />);
    expect((screen.getByRole("combobox", { name: "Insurer" }) as HTMLSelectElement).selectedOptions[0].textContent).toBe("Insurer 99");
  });
});

describe("the controls", () => {
  const CONTROLS: [string, string][] = [
    ["searchbox", "Search the rules"],
    ["button", "Status"],
    ["button", "Insurer"],
    ["button", "Record type"],
    ["button", "On only"],
    ["button", "Off only"],
    ["button", "Both"],
    ["checkbox", "Raw form"],
    ["combobox", "Insurer"],
    ["combobox", "Record type"],
    ["combobox", "Status"],
  ];

  // The elements that the Tab key reaches, in tab order. jsdom does not move the focus on the Tab key, and the
  // project has no user-event package. No control here sets a positive tabindex, so the tab order is the document order.
  function tabOrder(container: HTMLElement): HTMLElement[] {
    return Array.from(container.querySelectorAll<HTMLElement>("a[href], button, input, select, textarea, [tabindex]")).filter(
      (element) => element.tabIndex >= 0 && !(element as HTMLButtonElement).disabled && element.closest("[hidden]") === null,
    );
  }

  it("each has a label, is in the tab order before the rules, and takes the focus", () => {
    const { container } = render(<RulesColumn data={data()} />);
    const toolbar = screen.getByRole("search", { name: "Rule controls" });
    const order = tabOrder(container);
    const controls = CONTROLS.map(([role, name]) => within(toolbar).getByRole(role, { name }));
    const positions = controls.map((control) => order.indexOf(control));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(positions[positions.length - 1]).toBeLessThan(order.indexOf(screen.getByRole("button", { name: "Close group Quotation" })));
    for (const control of controls) {
      control.focus();
      expect(document.activeElement).toBe(control);
    }
  });

  it("each shows a visible focus ring from tokens.css", () => {
    const rule = tokensCss.match(/:where\(([^)]*)\):focus-visible\s*\{([^}]*)\}/);
    expect(rule).not.toBeNull();
    const selectors = (rule?.[1] ?? "").split(",").map((item) => item.trim());
    for (const tag of ["button", "input", "select"]) expect(selectors).toContain(tag);
    expect(rule?.[2]).toMatch(/outline:\s*2px solid var\(--focus\)/);
    expect(viewCss.length).toBeGreaterThan(0);
    expect(viewCss).not.toMatch(/outline:\s*(none|0)\b/);
  });

  it("keep the view state out of browser storage", () => {
    render(<RulesColumn data={data()} />);
    search("SynthBuildingSI");
    press("Group by", "Insurer");
    press("Show", "Both");
    choose("Insurer", "Any insurer");
    choose("Record type", "All");
    choose("Status", "Quotation");
    fireEvent.click(screen.getByRole("checkbox", { name: "Raw form" }));
    expect(setItem).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });
});
