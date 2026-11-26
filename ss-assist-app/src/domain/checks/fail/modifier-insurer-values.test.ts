import { describe, expect, it } from "vitest";
import { validSet } from "../../../../test/question-set-builder";
import { buildNameIndex } from "../../question-set/names";
import type { QuestionSet } from "../../question-set/types";
import type { CheckInput, CheckOutcome } from "../types";
import { modifierInsurerValues } from "./modifier-insurer-values";

// The check does not read the name index. The index comes from the valid set, because buildNameIndex needs each list.
function input(set: QuestionSet, riskGroupsRead = true): CheckInput {
  return { set, nameIndex: buildNameIndex(validSet()), version: "saved", savedNames: new Set<string>(), riskGroupsRead };
}

// Run the check on the valid set after the change.
function runOn(change: (set: QuestionSet) => void): CheckOutcome {
  const set = validSet();
  change(set);
  return modifierInsurerValues.run(input(set));
}

const EFFECT = "SchemeServe cannot read the data that its save makes for them. The next save of the scheme fails. SchemeServe writes no part of the scheme.";

const PASSED = { state: "passed", findings: [] };

// A list that a proposed set may hold as null. The check must not throw on it.
const NO_LIST = null as unknown as never[];

describe("modifier-insurer-values", () => {
  it("cites the save that writes the values, the parse that throws, and the order of parse and write", () => {
    expect(modifierInsurerValues.id).toBe("modifier-insurer-values");
    expect(modifierInsurerValues.level).toBe("fail");
    expect(modifierInsurerValues.source).toBe(
      "SchemeServe.QuestionSetsApi/BLL/QuestionSetSerializerService.cs:1379-1389, " +
        "SchemeServe.QuestionSetsApi/Models/SchemeServeObjects/TemplateParser.cs:280-284, " +
        "SchemeServe.QuestionSetsApi/DAL/QuestionSetsData.cs:125-128",
    );
  });

  it("passes on the valid set, where each modifier has null insurer values", () => {
    expect(modifierInsurerValues.run(input(validSet()))).toEqual(PASSED);
  });

  it("passes for an empty list, because Core writes no InsurerValues element for it", () => {
    expect(runOn((set) => (set.riskGroups[0].modifiers[0].insurerValues = []))).toEqual(PASSED);
  });

  it("fails for a modifier with insurer values, and names the modifier", () => {
    expect(runOn((set) => (set.riskGroups[1].modifiers[0].insurerValues = [{ insurerId: 5, value: 10.5 }]))).toEqual({
      state: "failed",
      findings: [
        {
          target: "riskGroups[1].modifiers[0].insurerValues",
          message: `Modifier 1 of the risk group "Contents" has insurer values. ${EFFECT}`,
        },
      ],
    });
  });

  it("gives one finding for each modifier with insurer values", () => {
    const outcome = runOn((set) => {
      set.riskGroups[0].modifiers[0].insurerValues = [{ insurerId: 5, value: 1 }];
      set.riskGroups[1].modifiers[0].insurerValues = [
        { insurerId: 6, value: 2 },
        { insurerId: 7, value: 3 },
      ];
    });
    expect(outcome.findings.map((finding) => finding.target)).toEqual([
      "riskGroups[0].modifiers[0].insurerValues",
      "riskGroups[1].modifiers[0].insurerValues",
    ]);
  });

  it("is not evaluated when the risk groups were not read", () => {
    expect(modifierInsurerValues.run(input({ ...validSet(), riskGroups: [] }, false))).toEqual({
      state: "not evaluated",
      findings: [],
      reason: "Assist received no risk groups for this scheme. SchemeServe sends them only to a user of the account that owns the scheme.",
    });
  });

  it("guards a missing risk group or modifier list", () => {
    expect(runOn((set) => (set.riskGroups[0].modifiers = NO_LIST))).toEqual(PASSED);
    expect(runOn((set) => (set.riskGroups = NO_LIST))).toEqual(PASSED);
  });
});
