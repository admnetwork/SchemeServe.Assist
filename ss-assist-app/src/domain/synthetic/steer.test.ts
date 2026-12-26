import { describe, expect, it } from "vitest";
import { col, page, q, setOf } from "../../../test/property-owners-set";
import { REFER, schemeRule } from "../../../test/outcome-scheme";
import { makeScenario } from "../../../test/synthetic";
import { columnsOf, keyColumnsOf } from "../rule-test/run";
import { Steer } from "./steer";

// Synthetic set, rule, and answers.

describe("plan", () => {
  // Each condition is true on a row of its own, so no single condition shows what to change.
  it("makes one row match all the conditions on a table when only different rows match", async () => {
    const set = setOf([
      page("Page1", [
        q("Start_Date", "InceptionDate", { defaultValue: "Today" }),
        q("Stock", "TableControl", { columns: [col("Kind", "Text", { key: true }), col("Value", "Number")] }),
      ]),
    ]);
    const cell = (child: string, test: string) => ({ type: "Get Table Column (by name)", values: { QuestionName: "Stock", ColumnName: child }, test });
    const rule = schemeRule(1, [cell("Kind", "Flour"), cell("Value", "9")], [REFER]);
    const inputs = { status: "Quotation" as const, insurerId: null, insurerName: null, now: new Date("2026-12-26T00:00:00Z"), columns: columnsOf(set), hasKeyColumn: keyColumnsOf(set) };
    const answers = Object.entries({ "Stock_Kind_Row#0": "Flour", "Stock_Value_Row#0": "1", "Stock_Kind_Row#1": "Salt", "Stock_Value_Row#1": "9" }).map(
      ([questionName, value]) => ({ questionName, value }),
    );
    const plan = await new Steer(set, makeScenario(), inputs, new Map()).plan([{ rule, want: "fires" }], answers, "seed-1");
    expect(plan).toMatchObject({ ok: true });
    expect(plan.ok && plan.steering.fixed.size).toBe(2);
  });
});
