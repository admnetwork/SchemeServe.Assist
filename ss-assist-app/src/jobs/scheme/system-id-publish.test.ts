import { describe, expect, it } from "vitest";
import { validSet } from "../../../test/question-set-builder";
import { curatedContext } from "../../domain/change/context";
import type { OneChange } from "../../domain/change/one-change";
import type { EndorsementRecord, OutsideReads, PlaceRead } from "../../domain/change/system-id-references";
import type { Proposal } from "../../domain/proposal";
import { validateProposal } from "../../domain/validate-proposal";
import { buildSchemeEditProposal, isStepIncluded, type EditBase } from "./scheme-edit-proposal";
import { OUTSIDE_TEXT } from "./system-id-outside-issues";
import { PUBLISH_KIND_IDS } from "./system-id-publish";

// The place of Publish in the write of a system id change, slice 15 Task 13. Plan:
// docs/specs/doing/slice-15-system-id-change-plan.md, Task 13. Spec: docs/specs/doing/slice-15-system-id-change.md,
// "Decisions" (row "In use") and "The write". All names are synthetic.

const SCHEME_ID = 55;
const RENAME: OneChange = { op: "change-system-id", formName: "ShopName", newName: "TradingName" };
const UPDATE_REQUIRED: OneChange = { op: "update-question", formName: "ShopName", field: "required", value: false };
const READ = <T,>(records: readonly T[]): PlaceRead<T> => ({ status: "read", records });
const ENDORSEMENT: EndorsementRecord = { endorsementLibId: 41, title: "Clause", body: "<p>[ShopName]</p>" };

function base(schemeHidden: boolean | null | undefined): EditBase {
  return {
    schemeId: SCHEME_ID,
    name: "Synthetic cargo",
    set: validSet(),
    sources: [],
    notRead: [],
    riskGroupsRead: true,
    raw: undefined,
    unknownFields: [],
    lookups: [],
    ...(schemeHidden === undefined ? {} : { schemeHidden }),
  };
}

function build(schemeHidden: boolean | null | undefined, change: OneChange = RENAME) {
  const editBase = base(schemeHidden);
  const request = "ShopName - Shop => Trading";
  const outside: OutsideReads = { rules: READ([]), ratings: READ([]), endorsements: READ([ENDORSEMENT]), emailTemplates: READ([]), documentTemplates: READ([]) };
  return buildSchemeEditProposal({
    id: "scheme-edit-1",
    identity: { environment: "dev", accountId: 7, readOnly: false },
    request,
    base: editBase,
    context: curatedContext(editBase.set, [], request),
    reply: { change, model: "@cf/zai-org/glm-5.3", durationMs: 1, issues: [] },
    ...(change.op === "change-system-id" ? { outside } : {}),
  });
}

function order(proposal: Proposal) {
  return proposal.change.steps.map((item) => [item.n, item.operation, item.dependsOn ?? []]);
}

function publishOf(proposal: Proposal) {
  const found = proposal.change.steps.find((item) => item.operation === "question-set.publish");
  if (!found) throw new Error("No publish step.");
  return found;
}

describe("buildSchemeEditProposal: Publish in the write of a system id change", () => {
  it("on a visible scheme, publishes directly after the set save, before the other steps, and the person cannot leave out Publish", () => {
    const { proposal, plain, writePlan } = build(false);
    expect(validateProposal(proposal, { readOnly: false })).toEqual([]);
    expect(order(proposal)).toEqual([
      [1, "question-set.save", []],
      [2, "question-set.publish", [1]],
      [3, "endorsements.update", [1, 2]],
    ]);
    expect(writePlan?.publish).toBe("in-write");
    expect(plain?.publishRequired).toBeDefined();
    expect(isStepIncluded(publishOf(proposal), new Set([2]), plain)).toBe(true);
  });

  it("on a visible scheme, warns that a quote during the write can fail or rate with mixed system ids", () => {
    const { proposal } = build(false);
    const issue = proposal.action.issues.find((item) => item.id === PUBLISH_KIND_IDS.visible);
    expect(issue?.blocking).toBe(false);
    expect(issue?.title).toBe("This scheme is visible: Publish runs in the write");
    expect(issue?.reason).toMatch(/a quote can fail/);
    expect(issue?.reason).toMatch(/mix of old and new system ids/);
    expect(proposal.action.issues.map((item) => item.id)).not.toContain(PUBLISH_KIND_IDS.hidden);
  });

  it("on a hidden scheme, puts Publish after the other steps, no other step depends on it, and the person can leave it out", () => {
    const { proposal, plain, writePlan } = build(true);
    expect(validateProposal(proposal, { readOnly: false })).toEqual([]);
    expect(order(proposal)).toEqual([
      [1, "question-set.save", []],
      [2, "endorsements.update", [1]],
      [3, "question-set.publish", [1, 2]],
    ]);
    expect(writePlan?.publish).toBe("separate");
    expect(plain?.publishRequired).toBeUndefined();
    expect(isStepIncluded(publishOf(proposal), new Set([3]), plain)).toBe(false);
  });

  it("on a hidden scheme, says that the scheme is hidden and that Publish is not part of the write", () => {
    const { proposal } = build(true);
    const issue = proposal.action.issues.find((item) => item.id === PUBLISH_KIND_IDS.hidden);
    expect(issue?.blocking).toBe(false);
    expect(issue?.title).toBe("This scheme is hidden: Publish is a separate step");
    expect(issue?.reason).toBe("This scheme is hidden. Publish is the last step. It runs only after each other step is done. You can leave out Publish and publish later.");
    expect(proposal.action.issues.map((item) => item.id)).not.toContain(PUBLISH_KIND_IDS.visible);
  });

  it.each([
    ["null", null],
    ["undefined", undefined],
  ])("blocks sign-off when Assist did not read if the scheme is visible (%s)", (_name, hidden) => {
    const { proposal } = build(hidden);
    const issue = proposal.action.issues.find((item) => item.id === PUBLISH_KIND_IDS.unknown);
    expect(issue?.blocking).toBe(true);
    expect(issue?.title).toBe("Assist did not read if this scheme is visible");
    expect(validateProposal(proposal, { readOnly: false }).map((item) => item.id)).toContain(PUBLISH_KIND_IDS.unknown);
  });

  it("keeps the slice 2 Publish for a change that is not a system id change, on a visible scheme", () => {
    const { proposal, plain } = build(false, UPDATE_REQUIRED);
    expect(order(proposal)).toEqual([
      [1, "question-set.save", []],
      [2, "question-set.publish", [1]],
    ]);
    expect(plain?.publishRequired).toBeUndefined();
    expect(isStepIncluded(publishOf(proposal), new Set([2]), plain)).toBe(false);
    const ids = proposal.action.issues.map((item) => item.id);
    expect(ids).not.toContain(PUBLISH_KIND_IDS.visible);
    expect(ids).not.toContain(PUBLISH_KIND_IDS.unknown);
  });

  it("does not block a change that is not a system id change when Assist did not read if the scheme is visible", () => {
    const { proposal } = build(null, UPDATE_REQUIRED);
    expect(proposal.action.issues.map((item) => item.id)).not.toContain(PUBLISH_KIND_IDS.unknown);
  });

  it("does not say that quotes use the new system ids only after Publish in the rules and the ratings lines", () => {
    expect(OUTSIDE_TEXT.ruleTestValuesLead(3)).not.toMatch(/only after Publish/);
    expect(OUTSIDE_TEXT.ratingChangesLead(4)).not.toMatch(/only after Publish/);
  });
});
