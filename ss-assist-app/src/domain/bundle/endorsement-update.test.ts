import { describe, expect, it } from "vitest";
import { MANIFEST, OFFSET, RECORDS, TARGET } from "../../../test/import-plan";
import { TARGET_SCHEME } from "../../../test/target-scheme";
import {
  ENDORSEMENT_UPDATE_TEXT,
  emptyAfterFields,
  endorsementChanges,
  endorsementMatchesOf,
  endorsementOpenOf,
  endorsementPatch,
  importMapTarget,
  rulesNaming,
  withEndorsementMatches,
} from "./endorsement-update";
import { addEntry, emptyImportMap } from "./import-map";
import { planUnitKey } from "./import-plan";
import { buildMappings, mappingKey, reviewMappings, type MappingChoice } from "./mapping";
import type { TargetEndorsement, TargetRule, TargetScheme } from "./target-scheme";
import type { BundleRecord } from "./types";

// Slice 10 Task 9: a held endorsement maps to the target endorsement of the same identifier and insurer, and the
// person can update the target endorsement. Every value is synthetic. Every target id differs from its source id by
// OFFSET, so that a leaked source id fails a test.

const END1 = mappingKey("endorsement", 21);
const END2 = mappingKey("endorsement", 22);
const UNIT_21 = planUnitKey({ kind: "endorsement", sourceId: 21 });

// The held endorsements 21 (END1, insurer 7) and 22 (END2, insurer 9), with text.
const RECORDS_TEXT: BundleRecord[] = RECORDS.map((record) =>
  record.unit.kind === "endorsement"
    ? { ...record, body: { ...(record.body as Record<string, unknown>), title: `Synth title ${String(record.unit.sourceId)}`, body: "Synth body", type: "Conditions" } }
    : record,
);

const target = (item: Partial<TargetEndorsement> & { id: number; identifier: string; insurerId: number }): TargetEndorsement => ({
  title: "Synth title 21",
  body: "Synth body",
  type: "Conditions",
  ...item,
});

// Insurer 9 (Calder Re) maps to the scheme insurer 1007, so END2 is under insurer 1007 on the target too.
const CHOICES: [string, MappingChoice][] = [[mappingKey("insurer", 9), { kind: "use", target: { id: 7 + OFFSET, name: "Synth Insurer" } }]];

function review(choices: [string, MappingChoice][] = []) {
  return reviewMappings(buildMappings(MANIFEST, RECORDS_TEXT, TARGET), new Map(choices), TARGET);
}

function scheme(endorsements: TargetEndorsement[], rules: TargetRule[] = []): TargetScheme {
  return { ...TARGET_SCHEME, endorsements, rules };
}

describe("withEndorsementMatches", () => {
  it("maps a held endorsement to the target endorsement of the same identifier and insurer, with the target id and title", () => {
    const matched = withEndorsementMatches(review(), RECORDS_TEXT, scheme([target({ id: 21 + OFFSET + 500, identifier: "END1", insurerId: 7 + OFFSET, title: "Synth target title" })]));
    const mapping = matched.mappings.find(({ key }) => key === END1);
    expect(mapping).toMatchObject({ state: "matched", target: { id: 21 + OFFSET + 500, name: "END1", title: "Synth target title" } });
    expect(mapping?.reason).toBe(ENDORSEMENT_UPDATE_TEXT.matched(TARGET_SCHEME.schemeId));
    expect(matched.counts.matched).toBe(review().counts.matched + 1);
    expect(matched.counts.create).toBe(review().counts.create - 1);
  });

  it("keeps the create for another identifier, or the same identifier under another insurer", () => {
    const matched = withEndorsementMatches(
      review(),
      RECORDS_TEXT,
      scheme([target({ id: 1501, identifier: "END1", insurerId: 50 + OFFSET }), target({ id: 1502, identifier: "END9", insurerId: 7 + OFFSET })]),
    );
    expect(matched.mappings.find(({ key }) => key === END1)?.state).toBe("create");
  });

  it("uses the mapped target insurer of the held endorsement, never its source insurer id", () => {
    // END2 is under source insurer 9. A target endorsement under id 9 must not match.
    const wrong = withEndorsementMatches(review(CHOICES), RECORDS_TEXT, scheme([target({ id: 1601, identifier: "END2", insurerId: 9 })]));
    expect(wrong.mappings.find(({ key }) => key === END2)?.state).toBe("create");
    const right = withEndorsementMatches(review(CHOICES), RECORDS_TEXT, scheme([target({ id: 1602, identifier: "END2", insurerId: 7 + OFFSET })]));
    expect(right.mappings.find(({ key }) => key === END2)).toMatchObject({ state: "matched", target: { id: 1602 } });
  });

  it("does not match while the insurer of the held endorsement has no target id", () => {
    // Insurer 9 has no mapping of the person, so END2 has no target insurer.
    const matched = withEndorsementMatches(review(), RECORDS_TEXT, scheme([target({ id: 1602, identifier: "END2", insurerId: 7 + OFFSET })]));
    expect(matched.mappings.find(({ key }) => key === END2)?.state).toBe("create");
  });

  it("takes the target insurer from the import map first", () => {
    const matched = withEndorsementMatches(review(), RECORDS_TEXT, scheme([target({ id: 1603, identifier: "END2", insurerId: 77 + OFFSET })]), (key) =>
      key === mappingKey("insurer", 9) ? 77 + OFFSET : undefined,
    );
    expect(matched.mappings.find(({ key }) => key === END2)).toMatchObject({ state: "matched", target: { id: 1603 } });
  });

  it("makes the mapping unresolved, with each id, when two target endorsements have the identifier and the insurer", () => {
    const matched = withEndorsementMatches(
      review(),
      RECORDS_TEXT,
      scheme([target({ id: 1701, identifier: "END1", insurerId: 7 + OFFSET }), target({ id: 1702, identifier: "END1", insurerId: 7 + OFFSET })]),
    );
    const mapping = matched.mappings.find(({ key }) => key === END1);
    expect(mapping?.state).toBe("unresolved");
    expect(mapping?.target).toBeUndefined();
    expect(mapping?.reason).toBe(ENDORSEMENT_UPDATE_TEXT.ambiguous("END1", TARGET_SCHEME.schemeId, [1701, 1702]));
    const open = endorsementOpenOf(matched).get(UNIT_21);
    expect(open).toMatchObject({ key: END1, open: true, reason: ENDORSEMENT_UPDATE_TEXT.ambiguous("END1", TARGET_SCHEME.schemeId, [1701, 1702]) });
  });

  it("gives the same review when it runs again", () => {
    const once = withEndorsementMatches(review(), RECORDS_TEXT, scheme([target({ id: 1801, identifier: "END1", insurerId: 7 + OFFSET })]));
    const twice = withEndorsementMatches(once, RECORDS_TEXT, scheme([target({ id: 1801, identifier: "END1", insurerId: 7 + OFFSET })]));
    expect(twice).toEqual(once);
  });
});

describe("endorsementChanges", () => {
  const before = target({ id: 1901, identifier: "END1", insurerId: 7 + OFFSET, title: "Old", body: "Old body", type: "Memorandum" });

  it("lists each of title, body, and type that differs, before from the target and after from the bundle", () => {
    expect(endorsementChanges({ title: "New", body: "Old body", type: "Conditions", identifier: "OTHER", insurerId: 9, schemeId: 501 }, before)).toEqual([
      { field: "title", before: "Old", after: "New" },
      { field: "type", before: "Memorandum", after: "Conditions" },
    ]);
  });

  it("treats null, an absent value, and empty text as the same value", () => {
    expect(endorsementChanges({ title: "Old", body: "", type: "Memorandum" }, { ...before, body: null })).toEqual([]);
  });
});

describe("endorsementPatch", () => {
  it("replaces title, body, and type only, and never names identifier, insurerId, or schemeId", () => {
    const patch = endorsementPatch([
      { field: "title", before: "Old", after: "New" },
      { field: "body", before: "Old body", after: "New body" },
      { field: "type", before: "Memorandum", after: "Conditions" },
    ]);
    expect(patch).toEqual([
      { op: "replace", path: "/title", value: "New" },
      { op: "replace", path: "/body", value: "New body" },
      { op: "replace", path: "/type", value: "Conditions" },
    ]);
    const text = JSON.stringify(patch).toLowerCase();
    for (const field of ["identifier", "insurerid", "schemeid"]) expect(text).not.toContain(field);
  });

  it("refuses an empty value, because Core requires title, body, and type", () => {
    expect(() => endorsementPatch([{ field: "type", before: "Conditions", after: null }])).toThrow();
  });

  it("refuses a change of any other field", () => {
    expect(() => endorsementPatch([{ field: "identifier" as "title", before: "A", after: "B" }])).toThrow();
  });
});

describe("rulesNaming", () => {
  const rule = (ruleId: number, insurerId: number, value: string, typeName = "Include Endorsement"): TargetRule => ({
    id: ruleId,
    rule: {
      ruleId,
      schemeId: TARGET_SCHEME.schemeId,
      insurerId,
      enabled: true,
      priority: 1,
      caseRecordType: null,
      caseRecordStatus: null,
      masterAccountId: 4471,
      conditions: [],
      actions: [{ actionId: ruleId * 10, actionTypeId: 11, actionTypeName: typeName, parameters: [{ parameterValueId: ruleId * 100, name: "EndorsementValue", value }] }],
    },
  });

  it("counts the target rules whose endorsement action names the identifier within the insurer", () => {
    const rules = [
      rule(90001, 7 + OFFSET, "END1"),
      rule(90002, 0, "END0/END1"),
      rule(90003, 50 + OFFSET, "END1"),
      rule(90004, 7 + OFFSET, "END10"),
      rule(90005, 7 + OFFSET, "END1", "Set Premium"),
      rule(90006, 7 + OFFSET, "X,END1", "Remove Endorsement"),
    ];
    expect(rulesNaming("END1", 7 + OFFSET, rules)).toEqual({ count: 3, unread: 0 });
    // An endorsement under any insurer fits a rule of every insurer.
    expect(rulesNaming("END1", 0, rules)).toEqual({ count: 4, unread: 0 });
  });

  it("counts the target rules that it cannot read", () => {
    expect(rulesNaming("END1", 7 + OFFSET, [{ id: 90009, rule: { ruleId: 90009 } }])).toEqual({ count: 0, unread: 1 });
  });
});

describe("endorsementMatchesOf", () => {
  const theScheme = scheme(
    [target({ id: 2101, identifier: "END1", insurerId: 7 + OFFSET, title: "Old title" })],
    [
      {
        id: 90001,
        rule: {
          ruleId: 90001,
          schemeId: TARGET_SCHEME.schemeId,
          insurerId: 7 + OFFSET,
          enabled: true,
          priority: 1,
          caseRecordType: null,
          caseRecordStatus: null,
          masterAccountId: 4471,
          conditions: [],
          actions: [{ actionId: 1, actionTypeId: 11, actionTypeName: "Include Endorsement", parameters: [{ parameterValueId: 2, name: "EndorsementValue", value: "END1" }] }],
        },
      },
    ],
  );

  it("gives each matched held endorsement with its changes, the rule count, and the person's choice", () => {
    const matched = withEndorsementMatches(review(), RECORDS_TEXT, theScheme);
    const [match] = endorsementMatchesOf(matched, RECORDS_TEXT, theScheme, []);
    expect(match).toMatchObject({
      key: UNIT_21,
      mappingKey: END1,
      sourceId: 21,
      identifier: "END1",
      insurerId: 7 + OFFSET,
      target: { id: 2101, name: "END1", title: "Old title" },
      changes: [{ field: "title", before: "Old title", after: "Synth title 21" }],
      ruleCount: 1,
      unreadRules: 0,
      update: false,
    });
    expect(endorsementMatchesOf(matched, RECORDS_TEXT, theScheme, [UNIT_21])[0].update).toBe(true);
  });

  it("offers no update when nothing differs", () => {
    const same = scheme([target({ id: 2102, identifier: "END1", insurerId: 7 + OFFSET })]);
    const matched = withEndorsementMatches(review(), RECORDS_TEXT, same);
    const [match] = endorsementMatchesOf(matched, RECORDS_TEXT, same, [UNIT_21]);
    expect(match.changes).toEqual([]);
    expect(match.update).toBe(false);
  });
});

describe("importMapTarget", () => {
  const map = addEntry(emptyImportMap(MANIFEST.bundleId, "dev"), { key: mappingKey("insurer", 9), idKind: "insurer", sourceId: 9, name: "Calder Re", targetId: 77 + OFFSET, how: "matched" });

  it("gives the target id of the import map of the bundle on the environment", () => {
    expect(importMapTarget(map, MANIFEST.bundleId, "dev")(mappingKey("insurer", 9))).toBe(77 + OFFSET);
    expect(importMapTarget(map, MANIFEST.bundleId, "dev")(mappingKey("insurer", 7))).toBeUndefined();
  });

  it("ignores a map of another bundle or environment, and no map", () => {
    expect(importMapTarget(map, "other", "dev")(mappingKey("insurer", 9))).toBeUndefined();
    expect(importMapTarget(map, MANIFEST.bundleId, "labs")(mappingKey("insurer", 9))).toBeUndefined();
    expect(importMapTarget(undefined, MANIFEST.bundleId, "dev")(mappingKey("insurer", 9))).toBeUndefined();
  });
});

// The .NET white space rule of [Required] (question-set/blank.ts): an update to a body of only U+0085 is empty too.
describe("emptyAfterFields: the .NET white space rule", () => {
  it("names a field whose new value is only .NET white space", () => {
    expect(emptyAfterFields({ changes: [{ field: "body", before: "Old", after: "\u0085" }] })).toEqual(["body"]);
    expect(emptyAfterFields({ changes: [{ field: "title", before: "Old", after: "  " }] })).toEqual(["title"]);
    expect(emptyAfterFields({ changes: [{ field: "body", before: "Old", after: "﻿" }] })).toEqual([]);
    expect(emptyAfterFields({ changes: [{ field: "body", before: "Old", after: null }] })).toEqual(["body"]);
  });
});
