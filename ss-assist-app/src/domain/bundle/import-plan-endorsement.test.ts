import { describe, expect, it } from "vitest";
import { MANIFEST, OFFSET, RECORDS } from "../../../test/import-plan";
import { existingPlan, TARGET_SCHEME } from "../../../test/target-scheme";
import { validateProposal } from "../validate-proposal";
import { ENDORSEMENT_UPDATE_TEXT } from "./endorsement-update";
import { importProposal, planUnitKey } from "./import-plan";
import { mappingKey } from "./mapping";
import type { TargetEndorsement, TargetScheme } from "./target-scheme";
import type { BundleRecord } from "./types";

// Slice 10 Task 9: the plan of an import into an existing scheme, with a held endorsement that matches a target
// endorsement. Every value is synthetic. Every target id differs from its source id by OFFSET.

const UNIT_21 = planUnitKey({ kind: "endorsement", sourceId: 21 });
const UNIT_22 = planUnitKey({ kind: "endorsement", sourceId: 22 });
const rule = (id: number) => planUnitKey({ kind: "rule", sourceId: id });

const RECORDS_TEXT: BundleRecord[] = RECORDS.map((record) =>
  record.unit.kind === "endorsement"
    ? { ...record, body: { ...(record.body as Record<string, unknown>), title: `Synth title ${String(record.unit.sourceId)}`, body: "Synth body", type: "Conditions" } }
    : record,
);

const END1_TARGET: TargetEndorsement = { id: 21 + OFFSET + 700, identifier: "END1", insurerId: 7 + OFFSET, title: "Old title", body: "Synth body", type: "Conditions" };

const SCHEME: TargetScheme = { ...TARGET_SCHEME, endorsements: [END1_TARGET] };

const ON_SCHEME = (key: (idKind: string, sourceId: number | null) => string): [string, { kind: "use"; target: { id: number; name: string } } | { kind: "create" }][] => [
  [key("insurer", 9), { kind: "use", target: { id: 7 + OFFSET, name: "Synth Insurer" } }],
  [key("lookup", 14), { kind: "create" }],
];

function plan(edits: Record<string, unknown> = {}, scheme: TargetScheme = SCHEME) {
  return existingPlan({ records: RECORDS_TEXT, scheme, choices: ON_SCHEME, edits: { leftOutUnits: [rule(45)], ...edits } });
}

describe("buildImportPlan: a matched endorsement in an existing scheme", () => {
  it("does not create the matched endorsement, and uses it as it is by default", () => {
    const built = plan();
    const create = built.steps.find(({ kind }) => kind === "endorsements");
    expect(create?.count).toBe(1);
    expect(create?.after).toEqual({ endorsements: ["END2: Synth title 22"] });
    expect(built.steps.map(({ kind }) => kind)).not.toContain("endorsement-updates");
    expect(built.endorsementMatches).toEqual([
      expect.objectContaining({ key: UNIT_21, mappingKey: mappingKey("endorsement", 21), target: { id: END1_TARGET.id, name: "END1", title: "Old title" }, update: false }),
    ]);
    expect(built.ready).toBe(true);
  });

  it("does not block or leave out the rules that name the matched endorsement", () => {
    const built = plan();
    expect(built.blocked.map(({ key }) => key)).not.toContain(rule(42));
    expect(built.leftOut.map(({ key }) => key)).not.toContain(rule(42));
  });

  it("adds one update step after the creates when the person chooses Update, with each changed field before and after", () => {
    const built = plan({ endorsementUpdates: [UNIT_21] });
    const kinds = built.steps.map(({ kind }) => kind);
    expect(kinds.indexOf("endorsement-updates")).toBe(kinds.indexOf("endorsements") + 1);
    const step = built.steps.find(({ kind }) => kind === "endorsement-updates");
    expect(step).toMatchObject({ title: "Update 1 endorsement", count: 1, included: true });
    expect(step?.before).toEqual({ "END1: Old title": { title: "Old title" } });
    expect(step?.after).toEqual({ "END1: Old title": { title: "Synth title 21" } });
    expect(built.ready).toBe(true);
    // The proposal step is an update with its before values, so validateProposal accepts it.
    const proposal = importProposal(built, { manifest: MANIFEST, accountId: 4471, sources: [], notRead: [] });
    const update = proposal.change.steps.find(({ n }) => n === step?.n);
    expect(update).toMatchObject({ operation: "update", before: { "END1: Old title": { title: "Old title" } } });
    expect(validateProposal(proposal, { readOnly: false })).toEqual([]);
  });

  it("offers no update step for a matched endorsement with no change", () => {
    const built = plan({ endorsementUpdates: [UNIT_21] }, { ...SCHEME, endorsements: [{ ...END1_TARGET, title: "Synth title 21" }] });
    expect(built.steps.map(({ kind }) => kind)).not.toContain("endorsement-updates");
    expect(built.endorsementMatches?.[0]).toMatchObject({ changes: [], update: false });
  });

  it("blocks an update that would send an empty type, with the reason, until the person uses the endorsement as it is", () => {
    const noType = RECORDS_TEXT.map((record) =>
      record.unit.kind === "endorsement" && record.unit.sourceId === 21 ? { ...record, body: { ...(record.body as Record<string, unknown>), type: "" } } : record,
    );
    const built = existingPlan({ records: noType, scheme: SCHEME, choices: ON_SCHEME, edits: { leftOutUnits: [rule(45)], endorsementUpdates: [UNIT_21] } });
    expect(built.ready).toBe(false);
    const open = built.blocked.find(({ key }) => key === UNIT_21)?.open ?? [];
    expect(open[0]?.reason).toBe(ENDORSEMENT_UPDATE_TEXT.emptyField("END1", ["type"]));
    const asIs = existingPlan({ records: noType, scheme: SCHEME, choices: ON_SCHEME, edits: { leftOutUnits: [rule(45)] } });
    expect(asIs.blocked.map(({ key }) => key)).not.toContain(UNIT_21);
    expect(asIs.ready).toBe(true);
  });

  it("blocks a held endorsement that matches two target endorsements, until the person leaves it out", () => {
    const two = { ...SCHEME, endorsements: [END1_TARGET, { ...END1_TARGET, id: END1_TARGET.id + 1 }] };
    const built = plan({}, two);
    expect(built.ready).toBe(false);
    const open = built.blocked.find(({ key }) => key === UNIT_21)?.open ?? [];
    expect(open[0]?.reason).toBe(ENDORSEMENT_UPDATE_TEXT.ambiguous("END1", TARGET_SCHEME.schemeId, [END1_TARGET.id, END1_TARGET.id + 1]));
    const without = plan({ leftOutUnits: [rule(45), UNIT_21, rule(42)] }, two);
    expect(without.blocked).toEqual([]);
  });

  it("leaves a new-scheme import as it was", () => {
    const built = existingPlan({ records: RECORDS_TEXT, scheme: null, choices: ON_SCHEME });
    expect(built.endorsementMatches ?? []).toEqual([]);
    expect(built.steps.find(({ kind }) => kind === "endorsements")?.count).toBe(2);
    expect(built.blocked.map(({ key }) => key)).not.toContain(UNIT_22);
  });
});
