// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { RuleInRunOrder } from "../../domain/rules/run-order";
import type { Rule } from "../../domain/rules/types";
import { Workspace } from "../Workspace";
import { RuleMarksProvider } from "./rule-marks";
import { RuleRow } from "./RuleRow";
import rulesCss from "./rules.css?raw";

// jsdom does no layout. These tests check what the code controls at 600 pixels:
// the workspace is narrow, the row has every selector and no width rule hides one, and rules.css has the wrap rule.

// The body of each CSS rule whose selector list contains the given selector.
function cssRules(selector: string): string[] {
  const bodies: string[] = [];
  for (const match of rulesCss.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const selectors = match[1].split(",").map((item) => item.replace(/\/\*[\s\S]*?\*\//g, "").trim());
    if (selectors.includes(selector)) bodies.push(match[2]);
  }
  return bodies;
}

// A synthetic rule with a named insurer, a named record type, and a status. No value comes from inputs/.
function item(): RuleInRunOrder {
  const rule: Rule = {
    ruleId: 9101,
    schemeId: 55,
    insurerId: 41,
    enabled: true,
    priority: 20,
    caseRecordType: "First Premium",
    caseRecordStatus: "Quotation",
    masterAccountId: 7,
    conditions: [],
    actions: [{ actionId: 1, actionTypeId: 911, actionTypeName: "Refer", parameters: [] }],
  };
  return { rule, position: 4, group: 4, tieWith: [] };
}

function renderRow(width: number, warnings = 0) {
  const style = document.createElement("style");
  style.textContent = rulesCss;
  document.head.append(style);
  const row = item();
  const result = render(
    <Workspace
      width={width}
      storage={null}
      conversation={null}
      composer={null}
      messageCount={0}
      context={null}
      contextRail={{ sources: 2, notRead: 0 }}
      proposal={
        <ul className="rule-list">
          <RuleMarksProvider marks={{ warnings: new Map(warnings > 0 ? [[9101, warnings]] : []), findings: new Map(), selectedRuleId: null, takeFocus: () => false, openRule: () => {} }}>
            <RuleRow item={row} statusOrder={[row]} insurerNames={new Map([[41, "Synthetic Mutual"]])} questionTexts={new Map()} showRaw={false} />
          </RuleMarksProvider>
        </ul>
      }
    />,
  );
  return { ...result, style };
}

afterEach(() => {
  cleanup();
  document.head.querySelectorAll("style").forEach((style) => style.remove());
});

describe("a rule row at 600 pixels", () => {
  it("shows every selector, and no rule hides one", () => {
    const { container } = renderRow(600);
    expect(container.querySelector(".workspace")!.className).toMatch(/\bnarrow\b/);
    const row = screen.getByRole("listitem", { name: "Rule 9101" });
    const chips = [...row.querySelectorAll<HTMLElement>(".rule-chip")];
    expect(chips.map((chip) => chip.textContent)).toEqual(["Synthetic Mutual", "First Premium", "Quotation", "On"]);
    for (const chip of chips) {
      const style = getComputedStyle(chip);
      expect(style.display).not.toBe("none");
      expect(style.visibility).not.toBe("hidden");
      expect(chip.closest("[hidden]")).toBeNull();
    }
    expect(within(row).getByText("Refer")).toBeTruthy();
    // No rule for the narrow width hides or cuts a part of a row.
    for (const match of rulesCss.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      if (!match[1].includes(".narrow")) continue;
      expect(match[2]).not.toMatch(/display:\s*none|visibility:\s*hidden|overflow:\s*hidden|text-overflow/);
    }
  });

  it("puts the selector chips on a new line under the id", () => {
    // An empty flex item with a full basis breaks the line. The chips come after it.
    const [lineBreak] = cssRules(".workspace.narrow .rule-row__head::after");
    expect(lineBreak).toMatch(/content:\s*""/);
    expect(lineBreak).toMatch(/flex-basis:\s*100%/);
    expect(lineBreak).toMatch(/order:\s*1\b/);
    const [chips] = cssRules(".workspace.narrow .rule-row__head > .rule-chip");
    expect(chips).toMatch(/order:\s*2\b/);
    // A spacer before the chips puts them under the id, in line with the conditions and actions.
    const [spacer] = cssRules(".workspace.narrow .rule-row__head::before");
    expect(spacer).toMatch(/order:\s*2\b/);
    // The spacer is as wide as the open button, a gap, and the run position, so the chips start under the id.
    expect(spacer).toMatch(/width:\s*58px/);
    expect(cssRules(".rule-row__body").some((body) => /padding-left:\s*64px/.test(body))).toBe(true);
  });

  it("lets a long selector or type wrap in its chip at the narrow width", () => {
    for (const selector of [".workspace.narrow .rule-chip", ".workspace.narrow .rule-type"]) {
      const [body] = cssRules(selector);
      expect(body).toMatch(/white-space:\s*normal/);
      expect(body).toMatch(/overflow-wrap:\s*anywhere/);
    }
  });

  it("shows the warning count with the selector chips, and lets it wrap", () => {
    renderRow(600, 2);
    const row = screen.getByRole("listitem", { name: "Rule 9101" });
    const marker = within(row).getByText("2 warnings");
    expect(marker.closest("[hidden]")).toBeNull();
    expect(getComputedStyle(marker).display).not.toBe("none");
    // The marker goes after the line break, with the chips, so the first line keeps the id and the priority only.
    const [order] = cssRules(".workspace.narrow .rule-row__head > .rule-warnings");
    expect(order).toMatch(/order:\s*2\b/);
    const [wrap] = cssRules(".workspace.narrow .rule-warnings");
    expect(wrap).toMatch(/white-space:\s*normal/);
  });
});
