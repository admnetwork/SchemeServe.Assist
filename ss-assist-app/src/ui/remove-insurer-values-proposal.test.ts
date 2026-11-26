import { describe, expect, it } from "vitest";
import { validSet } from "../../test/question-set-builder";
import { curatedContext } from "../domain/change/context";
import { REMOVE_INSURER_VALUES } from "../domain/change/remove-insurer-values";
import type { Proposal, Step } from "../domain/proposal";
import type { QuestionSet } from "../domain/question-set/types";
import { validateProposal } from "../domain/validate-proposal";
import { buildSchemeEditProposal, isStepIncluded, REMOVE_INSURER_VALUES_TEXT, type EditBase, type InsurersRead } from "./scheme-edit-proposal";

// The proposal of the code-made change that removes the insurer values of the risk group modifiers. Plan:
// docs/specs/doing/slice-2-scheme-edit-plan.md, Task 20. All names, ids, and values are synthetic.

const INSURERS: InsurersRead = {
  status: "loaded",
  readAt: "2026-11-26T10:00:00.000Z",
  list: [
    { insurerId: 5, name: "Harbour Mutual" },
    { insurerId: 7, name: "Northgate Insurance" },
  ],
};

function withValues(): QuestionSet {
  const set = validSet();
  set.riskGroups[0].modifiers[0].insurerValues = [
    { insurerId: 5, value: 1.5 },
    { insurerId: 99, value: 2 },
  ];
  set.riskGroups[1].modifiers[0].insurerValues = [{ insurerId: 7, value: 0.5 }];
  return set;
}

function base(overrides: Partial<EditBase> = {}): EditBase {
  return {
    schemeId: 55,
    name: "Synthetic cargo",
    set: withValues(),
    sources: [],
    notRead: [],
    riskGroupsRead: true,
    raw: undefined,
    unknownFields: [],
    lookups: [],
    insurers: INSURERS,
    ...overrides,
  };
}

function build(editBase: EditBase = base()) {
  return buildSchemeEditProposal({
    id: "scheme-edit-1",
    identity: { environment: "dev", accountId: 7 },
    request: "Make the shop name optional.",
    base: editBase,
    context: curatedContext(editBase.set, [], "Make the shop name optional.", editBase.insurers),
    reply: { change: REMOVE_INSURER_VALUES, model: "@cf/zai-org/glm-5.3", durationMs: 1000, issues: [] },
    order: { n: 1, of: 2 },
  });
}

function step(proposal: Proposal, n: number): Step {
  const found = proposal.change.steps.find((item) => item.n === n);
  if (!found) throw new Error(`No step ${n}.`);
  return found;
}

describe("the proposal that removes the insurer values of the risk group modifiers", () => {
  it("has the method code, a fixed title, no model evidence, and is valid", () => {
    const { proposal, contextNotes } = build();
    expect(proposal.action.method).toEqual({ kind: "code" });
    expect(proposal.title).toBe(REMOVE_INSURER_VALUES_TEXT.title);
    expect(proposal.action.evidence).toEqual([]);
    expect(contextNotes).toEqual([]);
    expect(validateProposal(proposal)).toEqual([]);
  });

  it("takes the before values from the record and saves null insurer values", () => {
    const editBase = base();
    const { proposal, newSet } = build(editBase);
    expect(step(proposal, 1).before).toEqual({
      "riskGroups[Main] / modifiers": editBase.set.riskGroups[0].modifiers,
      "riskGroups[Contents] / modifiers": editBase.set.riskGroups[1].modifiers,
    });
    expect(newSet?.riskGroups.flatMap((group) => group.modifiers.map((modifier) => modifier.insurerValues))).toEqual([null, null]);
  });

  it("passes the modifier-insurer-values check on the new set", () => {
    const { proposal } = build();
    expect(proposal.action.checks?.find((check) => check.id === "modifier-insurer-values")?.state).toBe("passed");
    expect(proposal.action.issues.filter((issue) => issue.blocking)).toEqual([]);
  });

  it("says in part 2 that Assist added the change with code, and that it needs no Publish", () => {
    const { proposal, plain } = build();
    const issue = proposal.action.issues.find((item) => item.id === "scheme-edit:remove-insurer-values");
    expect(issue).toEqual({ id: "scheme-edit:remove-insurer-values", title: REMOVE_INSURER_VALUES_TEXT.issueTitle, reason: REMOVE_INSURER_VALUES_TEXT.issueReason, blocking: false });
    expect(plain?.publishRequired).toBeUndefined();
    expect(isStepIncluded(step(proposal, 2), new Set([2]), plain)).toBe(false);
  });

  it("shows each risk group and modifier with the insurer names before and None after", () => {
    const { plain } = build();
    const items = plain?.change.groups.flatMap((group) => group.items) ?? [];
    expect(items.map((item) => [item.action, item.subject])).toEqual([
      ["Change risk group", "Main"],
      ["Change risk group", "Contents"],
    ]);
    expect(items[0]?.rows).toEqual([
      {
        label: "Insurer values of Claims free discount (ClaimsFreeDiscount)",
        before: "Harbour Mutual: 1.5; insurer 99: 2",
        after: "None",
        note: "Insurer 99 is not in this scheme's insurer list, so it shows by its id.",
      },
    ]);
    expect(items[1]?.rows).toEqual([{ label: "Insurer values of Security load (SecurityLoad)", before: "Northgate Insurance: 0.5", after: "None" }]);
  });

  it("shows insurer ids with a note when Assist could not read the insurer list", () => {
    const { plain } = build(base({ insurers: { status: "failed" } }));
    const row = plain?.change.groups[0]?.items[0]?.rows[0];
    expect(row?.before).toBe("insurer 5: 1.5; insurer 99: 2");
    expect(row?.note).toBe("Assist could not read the insurer list, so each insurer shows by its id.");
  });
});
