// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { Rule, RuleAction } from "../../domain/rules/types";
import { RulesColumn } from "./RulesColumn";
import type { RulesData } from "../../jobs/rules/useRules";

// Synthetic rules. No value comes from inputs/.
function refer(reason: string): RuleAction {
  return { actionId: 1, actionTypeId: 6, actionTypeName: "Refer", parameters: [{ parameterValueId: 1, name: "Reason", value: reason }] };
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
    actions: [refer("Synthetic reason")],
    ...fields,
  };
}

// - Quotation, scope group 1: rules 1 to 5, then rule 7, which includes SYN84A with no remove. Rule 7 is the 6th row.
// - Quotation, scope group 2: rules 11 and 12, the same rule under First Premium and Renewal.
// - Pending: rule 30, which includes SYN09 with no remove. The Pending group starts closed.
function warningRules(): Rule[] {
  return [
    rule(1),
    rule(2),
    rule(3),
    rule(4),
    rule(5),
    rule(7, { priority: 99, actions: [include("SYN84A")] }),
    rule(11, { caseRecordType: "First Premium", actions: [refer("Synthetic duplicate")] }),
    rule(12, { caseRecordType: "Renewal", actions: [refer("Synthetic duplicate")] }),
    rule(30, { caseRecordStatus: "Pending", actions: [include("SYN09")] }),
  ];
}

function generate(documentName: string): RuleAction {
  return {
    actionId: 3,
    actionTypeId: 44,
    actionTypeName: "Generate document and send to client",
    parameters: [{ parameterValueId: 3, name: "DocumentName", value: documentName }],
  };
}

function data(rules: Rule[], insurerIds: readonly number[] = []): RulesData {
  return {
    scheme: { schemeId: 55, name: "Synthetic cargo", insurerIds, openId: "open-1" },
    total: rules.length,
    rules,
    problems: [],
    insurerNames: new Map(),
    questionTexts: new Map(),
    // Only the insurers of the scheme were read. The library, the templates, and the Published set were not, so the
    // checks that need them do not run.
    checkSources: { insurerIds },
    sources: [],
    notRead: [],
  };
}

function show(rules: Rule[] = warningRules(), insurerIds: readonly number[] = []) {
  render(<RulesColumn data={data(rules, insurerIds)} />);
}

function openWarnings(count: number) {
  fireEvent.click(screen.getByRole("tab", { name: `Warnings, ${count} ${count === 1 ? "warning" : "warnings"}` }));
  return within(screen.getByRole("tabpanel"));
}

function check(title: string) {
  const item = screen.getByText(title).closest("li");
  if (!item) throw new Error(`No check row for ${title}`);
  return within(item);
}

afterEach(cleanup);

describe("the warnings of the rules view", () => {
  it("says what each count counts in the summary, and names the warnings on the tab", () => {
    show();
    expect(screen.getByText("9 rules on the scheme: 9 switched on, 0 switched off.")).toBeTruthy();
    // Row RU5 of slice 19: one line of counts with the link, and the rest behind a control.
    const more = screen.getByText("More about the counts").closest("details")!;
    expect(more.open).toBe(false);
    expect(within(more).getByText("The rules use 1 insurer scope, 3 record types, and 2 statuses.")).toBeTruthy();
    expect(within(more).getByText("The checks read the 9 switched-on rules.")).toBeTruthy();
    const tab = screen.getByRole("tab", { name: "Warnings, 4 warnings" });
    // The visible text of the tab is in its accessible name.
    expect(tab.textContent).toBe("Warnings, 4");
  });

  it("links the warning count of the Rules tab summary to the Warnings tab", () => {
    show();
    const link = screen.getByRole("button", { name: "4 warnings: open the Warnings tab" });
    expect(link.textContent).toBe("4 warnings");
    fireEvent.click(link);
    const tab = screen.getByRole("tab", { name: "Warnings, 4 warnings" });
    expect(tab.getAttribute("aria-selected")).toBe("true");
    // The link goes with the Rules tab, so the focus moves to the Warnings tab, not to the page body.
    expect(document.activeElement).toBe(tab);
    expect(within(screen.getByRole("tabpanel")).getByText(/^4 warnings\. 6 checks:/)).toBeTruthy();
  });

  it("says on the Warnings tab which rules the checks read", () => {
    show([...warningRules(), rule(40, { enabled: false }), rule(41, { enabled: false })]);
    expect(screen.getByText("11 rules on the scheme: 9 switched on, 2 switched off.")).toBeTruthy();
    const panel = openWarnings(4);
    expect(
      panel.getByText(
        "4 warnings. 6 checks: 1 passed, 2 notes, 3 not run. The checks read the 9 switched-on rules, not the 2 switched-off rules, because a switched-off rule does not run. A warning never blocks anything.",
      ),
    ).toBeTruthy();
  });

  it("shows each check with its state, its source, and its findings, and says that a warning never blocks", () => {
    show();
    const panel = openWarnings(4);
    expect(panel.getByText("4 warnings. 6 checks: 1 passed, 2 notes, 3 not run. The checks read the 9 switched-on rules. A warning never blocks anything.")).toBeTruthy();

    const same = check("The same rule under two record types");
    expect(same.getByText("Note")).toBeTruthy();
    expect(same.getByText(/^Underwriter convention: one rule under All, with a formula on the record type\./)).toBeTruthy();
    expect(same.getByText("2 warnings")).toBeTruthy();
    expect(same.getByText(/^2 rules have the same insurer, status, conditions, and actions as a rule under another record type\./)).toBeTruthy();
    // The full text of a warning is in the open rule.
    expect(panel.queryByText(/^Rule 11 under First Premium has the same/)).toBeNull();

    const include = check("An Include Endorsement with no earlier remove");
    expect(include.getByText("Note")).toBeTruthy();
    expect(include.getByText(/^Underwriter convention, bespoke schemes\./)).toBeTruthy();
    expect(include.getByText(/^2 rules include an endorsement that no earlier rule of the same or a wider scope removes/)).toBeTruthy();

    expect(screen.queryByText("Blocks sign-off")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Confirm/ })).toBeNull();
  });

  // CheckList groups the rows by state, so this test does not check the order. run-rule-checks.test.ts checks it.
  it("shows all six checks with their titles", () => {
    show();
    const panel = openWarnings(4);
    const titles = [
      "The same rule under two record types",
      "An Include Endorsement with no earlier remove",
      "An automatic endorsement with no manual twin",
      "A rule names something that is not on the scheme",
      "Two document rules that can both fire at one status",
      "An insurer with far fewer rules than the others",
    ];
    for (const title of titles) expect(panel.getByText(title)).toBeTruthy();
    expect(panel.getByText(/^4 warnings\. 6 checks:/)).toBeTruthy();
  });

  it("numbers the cards, and shows a pair of rules one time", () => {
    show();
    openWarnings(4);
    const same = check("The same rule under two record types");
    expect(same.getByText(/^Check 1:/)).toBeTruthy();
    expect(same.getAllByRole("button", { name: /^Open rule/ }).map((item) => item.textContent)).toEqual(["11", "12"]);
  });

  it("opens a rule on the Rules tab, in a closed status group, and past the first rows of a group", () => {
    show();
    openWarnings(4);
    fireEvent.click(screen.getByRole("button", { name: "Open rule 30" }));
    expect(screen.getByRole("tab", { name: "Rules" }).getAttribute("aria-selected")).toBe("true");
    const pending = screen.getByRole("listitem", { name: "Rule 30" });
    expect(pending.getAttribute("aria-current")).toBe("true");

    openWarnings(4);
    fireEvent.click(screen.getByRole("button", { name: "Open rule 7" }));
    const seventh = screen.getByRole("listitem", { name: "Rule 7" });
    expect(seventh.getAttribute("aria-current")).toBe("true");
    expect(document.querySelectorAll('[aria-current="true"]')).toHaveLength(1);

    openWarnings(4);
    fireEvent.click(screen.getAllByRole("button", { name: "Open rule 12" })[0]);
    expect(screen.getByRole("listitem", { name: "Rule 12" }).getAttribute("aria-current")).toBe("true");
  });

  it("shows the first rules of a long list, and the rest on a press", () => {
    show(Array.from({ length: 14 }, (_, index) => rule(index + 1, { actions: [include(`SYN${index}`)] })));
    openWarnings(14);
    const include14 = check("An Include Endorsement with no earlier remove");
    expect(include14.getAllByRole("button", { name: /^Open rule/ })).toHaveLength(12);
    fireEvent.click(include14.getByRole("button", { name: "Show 2 more rules" }));
    expect(include14.getAllByRole("button", { name: /^Open rule/ })).toHaveLength(14);
  });

  it("shows the count of its warnings on each rule row", () => {
    show();
    expect(within(screen.getByRole("listitem", { name: "Rule 1" })).queryByText(/warning/)).toBeNull();
    openWarnings(4);
    fireEvent.click(screen.getAllByRole("button", { name: "Open rule 11" })[0]);
    // The open rule also counts its warnings, so read the marker in the row head.
    const marker = (ruleId: number) => screen.getByRole("listitem", { name: `Rule ${ruleId}` }).querySelector(".rule-row__head > .rule-warnings");
    expect(marker(11)?.textContent).toBe("1 warning");
    expect(marker(12)?.textContent).toBe("1 warning");
  });

  it("shows the checks that passed when no rule gives a warning", () => {
    show([rule(1), rule(2)]);
    const panel = openWarnings(0);
    expect(panel.getByText("0 warnings. 6 checks: 3 passed, 3 not run. The checks read the 2 switched-on rules. A warning never blocks anything.")).toBeTruthy();
    const passed = within(panel.getByRole("list", { name: "Checks that passed" }));
    expect(passed.getByText("The same rule under two record types")).toBeTruthy();
    expect(passed.getByText("An Include Endorsement with no earlier remove")).toBeTruthy();
    expect(passed.getByText("Two document rules that can both fire at one status")).toBeTruthy();
    expect(passed.getAllByText("Passed")).toHaveLength(3);
  });

  it("shows the document check and the insurer check with their sources and findings", () => {
    // Insurer 41 has 1 rule. Insurers 42 and 43 have 8 rules each, so the median of the others is 8.
    // Rules 101 and 102 generate the same document for the client at Quotation, under any insurer and All.
    const few = [
      rule(101, { actions: [generate("SYN Schedule")] }),
      rule(102, { actions: [generate("SYN Schedule")] }),
      rule(200, { insurerId: 41 }),
      ...Array.from({ length: 8 }, (_, index) => rule(300 + index, { insurerId: 42 })),
      ...Array.from({ length: 8 }, (_, index) => rule(400 + index, { insurerId: 43 })),
    ];
    show(few, [41, 42, 43]);
    const panel = openWarnings(3);
    expect(panel.getByText("3 warnings. 6 checks: 2 passed, 2 notes, 2 not run. The checks read the 19 switched-on rules. A warning never blocks anything.")).toBeTruthy();

    const documents = check("Two document rules that can both fire at one status");
    expect(documents.getByText("Note")).toBeTruthy();
    expect(documents.getByText(/^Underwriter need\. Session of 2026-11-23\./)).toBeTruthy();
    expect(documents.getByText(/^2 rules have the same document action, for the same document and status,/)).toBeTruthy();
    expect(documents.getAllByRole("button", { name: "Open rule 102" })).toHaveLength(1);

    const insurers = check("An insurer with far fewer rules than the others");
    expect(insurers.getByText("Note")).toBeTruthy();
    expect(insurers.getByText(/^Underwriter need, the panel of insurers\./)).toBeTruthy();
    expect(insurers.getByText(/^Insurer 41 has 1 switched-on rule\. The other named insurers on the scheme have a median of 8 switched-on rules\./)).toBeTruthy();
    expect(insurers.queryByRole("button", { name: /^Open rule/ })).toBeNull();
  });

  it("opens the rule in place from a finding, with the warnings on this rule", () => {
    show();
    openWarnings(4);
    fireEvent.click(screen.getByRole("button", { name: "Open rule 7" }));
    const row = within(screen.getByRole("listitem", { name: "Rule 7" }));
    expect(row.getByRole("button", { name: "Close rule 7" }).getAttribute("aria-expanded")).toBe("true");
    const detail = within(row.getByRole("region", { name: "Rule 7 in words" }));
    const warnings = within(detail.getByRole("region", { name: "Warnings on this rule" }));
    expect(warnings.getByText("1 warning")).toBeTruthy();
    expect(warnings.getByText("An Include Endorsement with no earlier remove")).toBeTruthy();
    expect(warnings.getByText("Note")).toBeTruthy();
    expect(warnings.getByText(/^Underwriter convention, bespoke schemes\./)).toBeTruthy();
    expect(warnings.getByText(/^Rule 7 includes endorsement SYN84A at Quotation\./)).toBeTruthy();
  });

  it("shows on the open rule only the findings about that rule", () => {
    show();
    openWarnings(4);
    fireEvent.click(screen.getAllByRole("button", { name: "Open rule 11" })[0]);
    const warnings = within(screen.getByRole("region", { name: "Warnings on this rule" }));
    expect(warnings.getByText(/^Rule 11 under First Premium has the same/)).toBeTruthy();
    expect(warnings.queryByText(/^Rule 12 under Renewal/)).toBeNull();
  });

  it("shows no warnings part on an open rule with no warning", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Open rule 1" }));
    expect(screen.getByRole("region", { name: "Rule 1 in words" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Warnings on this rule" })).toBeNull();
  });

  it("clears the selected rule when the person clicks a tab", () => {
    show();
    openWarnings(4);
    fireEvent.click(screen.getByRole("button", { name: "Open rule 30" }));
    expect(screen.getByRole("region", { name: "Rule 30 in words" })).toBeTruthy();
    openWarnings(4);
    fireEvent.click(screen.getByRole("tab", { name: "Rules" }));
    expect(document.querySelectorAll('[aria-current="true"]')).toHaveLength(0);
    // The Pending group starts closed again, so the old rule does not open and takes no focus.
    expect(screen.queryByRole("listitem", { name: "Rule 30" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Rule 30 in words" })).toBeNull();
  });
});
