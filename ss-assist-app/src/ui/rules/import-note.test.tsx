// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { Rule } from "../../domain/rules/types";
import { importNoteText, RulesColumn } from "./RulesColumn";
import type { RulesData } from "../../jobs/rules/useRules";

// Slice 2a Task 16: the note when an import of the open scheme did not finish. Every value here is synthetic.

function rule(ruleId: number): Rule {
  return {
    ruleId,
    schemeId: 88001,
    insurerId: 0,
    enabled: true,
    priority: ruleId,
    caseRecordType: "All",
    caseRecordStatus: "Quotation",
    masterAccountId: 7,
    conditions: [],
    actions: [{ actionId: 1, actionTypeId: 6, actionTypeName: "Refer", parameters: [{ parameterValueId: 1, name: "Reason", value: "Synthetic reason" }] }],
  };
}

function data(): RulesData {
  const rules = [rule(1), rule(2)];
  return {
    scheme: { schemeId: 88001, name: "Synthetic imported scheme", insurerIds: [], openId: "open-1" },
    total: rules.length,
    rules,
    problems: [],
    insurerNames: new Map(),
    questionTexts: new Map(),
    checkSources: { insurerIds: [] },
    sources: [],
    notRead: [],
  };
}

afterEach(cleanup);

const NOTE = importNoteText([{ bundleId: "b-1", done: 1, total: 3 }]);

describe("the rules view after an import that did not finish", () => {
  it("says in plain words what the note means", () => {
    expect(NOTE).toBe("The import of this scheme did not finish: 1 of 3 batches done. Some rules may be missing. So some warnings may be missing, and some may be wrong.");
  });

  it("shows the note on the Rules tab and on the Warnings tab for a partial import", () => {
    render(<RulesColumn data={data()} incompleteImports={[{ bundleId: "b-1", done: 1, total: 3 }]} />);
    expect(within(screen.getByRole("tabpanel")).getByText(NOTE)).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: /^Warnings, / }));
    expect(within(screen.getByRole("tabpanel")).getByText(NOTE)).toBeTruthy();
  });

  it("shows no note when no import of the scheme is incomplete", () => {
    render(<RulesColumn data={data()} incompleteImports={[]} />);
    expect(screen.queryByText(/did not finish/)).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: /^Warnings, / }));
    expect(screen.queryByText(/did not finish/)).toBeNull();
  });

  it("shows no note when the workspace gives no import list", () => {
    render(<RulesColumn data={data()} />);
    expect(screen.queryByText(/did not finish/)).toBeNull();
  });
});
