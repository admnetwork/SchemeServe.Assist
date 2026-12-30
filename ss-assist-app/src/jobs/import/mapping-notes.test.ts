import { describe, expect, it } from "vitest";
import { MANIFEST } from "../../../test/import-plan";
import { buildMappings, reviewMappings, type Mapping, type MappingTarget } from "../../domain/bundle/mapping";
import { REASON_TEXT } from "../../domain/bundle/scheme";
import type { Manifest, ReasonCode, Reference } from "../../domain/bundle/types";
import { notesLookupName } from "../../domain/notes/table";
import { bundleLine, mappingNote, proposalLine, targetLine } from "./words";

// The short note of a row says only what is true for its reason (the review of slice 19 Task 8, R3). Synthetic data only.

const TARGET: MappingTarget = { environment: "dev", insurers: [], lookups: [{ id: 9, name: "Synth other" }], lookupColumns: new Map(), types: [] };

function noteOf(reference: Omit<Reference, "held"> & { held?: boolean }, target = TARGET) {
  const manifest = { ...MANIFEST, scheme: { ...MANIFEST.scheme, insurers: [] }, references: [{ held: false, ...reference }], unmoved: [] } as Manifest;
  const found = reviewMappings(buildMappings(manifest, [], target), new Map(), target).mappings.find(({ idKind, name }) => idKind === reference.kind && name === reference.name)!;
  return mappingNote(found, "dev")?.text;
}

const BY_CODE: readonly [ReasonCode, "endorsement" | "template" | "lookup", string][] = [
  ["endorsement:no-endorsement", "endorsement", "not found on the source"],
  ["endorsement:other-insurer", "endorsement", "only under another insurer on the source"],
  ["endorsement:outside-cut", "endorsement", "not in the bundle"],
  ["template:no-template", "template", "not found on the source"],
  ["template:templates-unread", "template", "not in the bundle"],
  ["template:no-template-id", "template", "not in the bundle"],
  ["lookup:unstable-order", "lookup", "no match on dev"],
  ["lookup:forbidden", "lookup", "the export account may not read it"],
  ["lookup:not-found", "lookup", "not found on the source"],
  ["lookup:reference-only", "lookup", "no match on dev"],
];

describe("The short note of a row", () => {
  it.each(BY_CODE)("for the reason code %s", (code, kind, text) => {
    const isByName = kind === "endorsement" || code === "template:no-template" || code === "template:templates-unread";
    expect(noteOf({ kind, sourceId: isByName ? null : 71, name: "Synth item", reason: REASON_TEXT[code], code })).toBe(text);
  });

  it.each([
    ["an insurer that the target does not have", { kind: "insurer", sourceId: 5, name: "Synth Re" }, "no match on dev"],
    ["an insurer with no name", { kind: "insurer", sourceId: 5, name: "" }, "no name in the bundle"],
    ["a notes lookup, which Assist never compares", { kind: "lookup", sourceId: 5, name: notesLookupName(5) }, "notes of the source scheme, not imported"],
    ["a type that the target does not have", { kind: "action-type", sourceId: 5, name: "Synth type" }, "no such type on dev"],
    ["a type with no id", { kind: "action-type", sourceId: null, name: "Synth type" }, "no id in the bundle"],
    ["a risk group that the bundle does not hold", { kind: "risk-group", sourceId: 5, name: "Synth group" }, "not in the bundle"],
  ] as const)("for %s", (_name, reference, text) => {
    expect(noteOf(reference)).toBe(text);
  });

  it("for a risk group when the target scheme has none", () => {
    expect(noteOf({ kind: "risk-group", sourceId: 5, name: "Synth group", held: true }, { ...TARGET, riskGroups: [] })).toBe("the target scheme has no risk group");
  });

  it("for a held endorsement that matches more than one of the target scheme", () => {
    const mapping: Mapping = { key: "e", idKind: "endorsement", sourceId: 1, name: "END1", state: "unresolved", candidates: [], held: true, uses: [] };
    expect(mappingNote({ ...mapping, byName: "create", problems: [] }, "dev")?.text).toBe("more than one match on the target scheme");
  });
});

// A choice of an earlier session starts folded, so its row must say what it gives.
describe("The note of a kept create", () => {
  const base: Mapping = { key: "k", idKind: "insurer", sourceId: 1, name: "Synth & Re", state: "unresolved", candidates: [], held: true, uses: [] };
  const fields = { name: "Synth Re", prefix: "S", policyRefPrefix: "SP", fullname: "Synth Re Limited", regulator: null, tradeDeclaration: null };

  it("gives the changed name of a new insurer", () => {
    const row = { ...base, state: "create" as const, byName: "unresolved" as const, problems: [], create: { kind: "insurer" as const, fields } };
    expect(mappingNote(row, "dev")?.text).toBe("with the name Synth Re");
    expect(mappingNote({ ...row, name: "Synth Re" }, "dev")).toBeUndefined();
  });

  it("gives the template of the bundle that takes the place of the id", () => {
    const create = { kind: "held-template" as const, key: "t", sourceId: 7, name: "Synth wording" };
    expect(mappingNote({ ...base, idKind: "template", state: "create", byName: "unresolved", problems: [], create }, "dev")?.text).toBe("uses template Synth wording of the bundle");
  });
});

describe("The folded line of a step", () => {
  it("counts the units that a proposal leaves out", () => {
    const steps = [{ included: true }, { included: false }];
    expect(proposalLine({ steps, leftOut: [1, 2] }, true)).toBe("2 steps, 1 included. 2 units left out. Ready.");
    expect(proposalLine({ steps, leftOut: [] }, false)).toBe("2 steps, 1 included.");
    // Slice 19 Task 9: the folded line counts the notes of the checks, and names Publish.
    const note = { level: "warn" as const, state: "failed" as const };
    expect(proposalLine({ steps: [{ kind: "publish", included: false }], leftOut: [], checks: [note, { level: "warn", state: "passed" }] }, true)).toBe("1 step, 0 included. Publish is off. 1 check has a note. Ready.");
  });

  it("names the scheme settings that stay out", () => {
    const files = { has: () => true };
    expect(bundleLine(MANIFEST, files, 2)).toMatch(/ 2 scheme settings stay out\.$/);
    expect(bundleLine(MANIFEST, files, 0)).not.toContain("settings");
  });

  it("says that the target scheme has no published question set", () => {
    const scheme = { name: "Synth Home", schemeId: 7, published: null };
    expect(targetLine(scheme)).toBe("The existing scheme Synth Home (id 7). It has no published question set.");
    expect(targetLine({ ...scheme, published: [] })).toBe("The existing scheme Synth Home (id 7).");
  });
});
