import { describe, expect, it } from "vitest";
import { syntheticBundle } from "../../../test/bundle";
import { MAPPINGS, TARGET } from "../../../test/import-plan";
import { checkBundle } from "./check";
import {
  buildMappings,
  bundleRecords,
  columnReadsNeeded,
  existingTargetReview,
  heldCreateText,
  insurerFieldProblems,
  NOTES_LOOKUP_TEXT,
  pendingColumnReads,
  reviewMappings,
  SAME_ID_KINDS,
  type Mapping,
  type MappingChoice,
  type MappingTarget,
} from "./mapping";
import { LOOKUP_UNMOVED_TEXT, REFERENCE_REASON } from "./scheme";
import { DEV_TYPE_TABLE, typeTableOf } from "./type-table";
import { ID_KINDS, type BundleRecord, type ExportedManifest, type Manifest } from "./types";

// Slice 7 Task 7: the mapping review. Synthetic data only. No value comes from inputs/, apart from the dev type table,
// which is committed configuration.
// Every target id differs from its source id by a fixed offset, so that a leaked source id fails a test. The exceptions
// are the primary category and the condition and action types: their ids are the same on every environment, by Nic's
// rule of 2026-11-29. The type names here are synthetic where a test needs a rename.

const OFFSET = 1000;

function manifestOf(overrides: Partial<ExportedManifest> = {}): ExportedManifest {
  return {
    format: { name: "schemeserve-assist-bundle", version: 1 },
    bundleId: "b-map-1",
    source: { environment: "labs", schemeId: 501, schemeName: "Synth Home", questionSetVersion: "saved", readAt: "2026-11-29T10:00:00Z" },
    scheme: {
      primaryCategory: { sourceId: 4, name: "" },
      secondaryCategory: { sourceId: 6, name: "" },
      insurers: [
        { sourceId: 7, name: "Synth Insurer", prefix: "SYN", policyRefPrefix: "SYNP", fullname: "Synth Insurer Limited", regulator: null, tradeDeclaration: null },
        { sourceId: 8, name: "north synth", prefix: "NS", policyRefPrefix: "NSP", fullname: "North Synth", regulator: "Reg", tradeDeclaration: null },
        { sourceId: 9, name: "Calder & Partners Re", prefix: "CPR", policyRefPrefix: "CPRP", fullname: "Calder and Partners Re", regulator: null, tradeDeclaration: "Text" },
      ],
    },
    cut: { kinds: ["question-set", "rules", "endorsements", "lookups"], riskGroups: [], insurers: [] },
    units: [],
    batches: [],
    references: [
      { kind: "insurer", sourceId: 7, name: "Synth Insurer", held: true },
      { kind: "insurer", sourceId: 8, name: "north synth", held: true },
      { kind: "insurer", sourceId: 9, name: "Calder & Partners Re", held: true },
      // An insurer of a held rule that is not on the scheme: the bundle has no record of it.
      { kind: "insurer", sourceId: 12, name: "", held: false },
      { kind: "lookup", sourceId: 3, name: "Synth Postcodes", held: true },
      { kind: "lookup", sourceId: 5, name: "Synth Towns", held: true },
      { kind: "lookup", sourceId: 6, name: "Synth Areas", held: true },
      { kind: "lookup", sourceId: 13, name: "Synth Large", held: false, reason: "reference only", lookup: { columns: [{ position: 0, name: "Key", dataType: "nvarchar" }], rowCount: 900000 } },
      { kind: "lookup", sourceId: 14, name: "Synth Flood", held: false, reason: "reference only", lookup: { columns: [{ position: 0, name: "Postcode", dataType: "nvarchar" }], rowCount: 400000 } },
      { kind: "lookup", sourceId: 15, name: "Synth Moved", held: false, reason: "reference only", lookup: { columns: [{ position: 0, name: "Key", dataType: "nvarchar" }], rowCount: 10 } },
      { kind: "endorsement", sourceId: 21, name: "END1", held: true },
      { kind: "endorsement", sourceId: null, byName: true, name: "END9", held: false, reason: "No endorsement of the source has this identifier." },
      { kind: "template", sourceId: null, byName: true, name: "Schedule", held: false, reason: "Templates move in a later task." },
      { kind: "risk-group", sourceId: 11, name: "Buildings", held: true },
      { kind: "condition-type", sourceId: 4, name: "Get Answer", held: false },
      // Id 17 has another name in the dev table: a rename that reached one environment first.
      { kind: "condition-type", sourceId: 17, name: "Synth Renamed", held: false },
      // The name is in the dev table under id 4, but id 104 is not in the table.
      { kind: "condition-type", sourceId: 104, name: "Get Answer", held: false },
      { kind: "action-type", sourceId: 68, name: "Add Policy Tag", held: false },
      { kind: "action-type", sourceId: 999, name: "Make Coffee", held: false },
      { kind: "action-type", sourceId: 3, name: "Include Endorsement", held: false },
      { kind: "action-type", sourceId: 23, name: "Generate Document", held: false },
    ],
    unmoved: [],
    ...overrides,
  };
}

const RECORDS: BundleRecord[] = [
  {
    unit: { kind: "lookup", sourceId: 3 },
    sourceIds: [{ path: "dataLookupId", idKind: "lookup", sourceId: 3 }],
    body: { displayName: "Synth Postcodes", organiseDirectory: null, columns: [{ position: 0, name: "Postcode", dataType: "nvarchar" }], rows: [] },
  },
  {
    unit: { kind: "question-set", sourceId: 501 },
    sourceIds: [
      { path: "schemeId", idKind: "scheme", sourceId: 501 },
      { path: "questionSetId", idKind: "question-set", sourceId: 77 },
      { path: "riskGroups.0.id", idKind: "risk-group", sourceId: 11, name: "Buildings" },
    ],
    body: { riskGroups: [{ name: "Buildings" }] },
  },
  {
    unit: { kind: "page", sourceId: "p-1" },
    sourceIds: [
      { path: "questions.0.questionId", idKind: "question", sourceId: "q-1" },
      { path: "questions.0.fileLookup", idKind: "lookup", sourceId: 13, match: "13", at: 0 },
    ],
    body: { name: "Property", questions: [{ name: "Postcode", fileLookup: "13" }] },
  },
  { unit: { kind: "endorsement", sourceId: 21 }, sourceIds: [{ path: "insurerId", idKind: "insurer", sourceId: 7 }], body: { insurerId: 7, identifier: "END1" } },
  {
    unit: { kind: "rule", sourceId: 42 },
    sourceIds: [
      { path: "ruleId", idKind: "rule", sourceId: 42 },
      { path: "insurerId", idKind: "insurer", sourceId: 9 },
      { path: "conditions.0.conditionId", idKind: "condition", sourceId: 61 },
      { path: "conditions.0.conditionTypeId", idKind: "condition-type", sourceId: 4, name: "Get Answer" },
      { path: "conditions.0.testValue", idKind: "lookup", sourceId: 13, match: "13", at: 0 },
      { path: "conditions.0.parameters.0.parameterValueId", idKind: "parameter", sourceId: 81 },
      { path: "actions.0.actionId", idKind: "action", sourceId: 71 },
      { path: "actions.0.actionTypeId", idKind: "action-type", sourceId: 68, name: "Add Policy Tag" },
    ],
    body: { insurerId: 9, conditions: [{ conditionTypeId: 4, testValue: "13" }], actions: [{ actionTypeId: 68 }] },
  },
  {
    unit: { kind: "rule", sourceId: 43 },
    sourceIds: [
      { path: "insurerId", idKind: "insurer", sourceId: 12 },
      { path: "conditions.0.conditionTypeId", idKind: "condition-type", sourceId: 17, name: "Synth Renamed" },
      { path: "actions.0.actionTypeId", idKind: "action-type", sourceId: 999, name: "Make Coffee" },
      { path: "actions.1.parameters.0.value", idKind: "template", sourceId: 31, match: "DOCUMENTTEMPLATE_ID_31", at: 0 },
    ],
    body: {},
  },
  {
    unit: { kind: "rule", sourceId: 44 },
    sourceIds: [
      { path: "actions.0.actionTypeId", idKind: "action-type", sourceId: 3, name: "Include Endorsement" },
      { path: "actions.1.actionTypeId", idKind: "action-type", sourceId: 23, name: "Generate Document" },
    ],
    body: {
      actions: [
        { actionTypeId: 3, parameters: [{ name: "EndorsementValue", value: "END1/END9" }] },
        { actionTypeId: 23, parameters: [{ name: "DocumentName", value: "Schedule" }] },
      ],
    },
  },
];

// The target: every id is the source id plus OFFSET, and names vary.
function targetOf(overrides: Partial<MappingTarget> = {}): MappingTarget {
  return {
    environment: "dev",
    insurers: [
      { id: 7 + OFFSET, name: "Synth Insurer" },
      { id: 8 + OFFSET, name: "North Synth" },
      { id: 50 + OFFSET, name: "Other Re" },
    ],
    lookups: [
      { id: 3 + OFFSET, name: "Synth Postcodes" },
      { id: 5 + OFFSET, name: "Synth Towns" },
      { id: 51 + OFFSET, name: "Synth Towns" },
      { id: 13 + OFFSET, name: "Synth Large" },
      { id: 15 + OFFSET, name: "Synth Moved" },
      { id: 52 + OFFSET, name: "synth areas " },
    ],
    lookupColumns: new Map<number, readonly unknown[] | "unread">([
      [3 + OFFSET, [{ position: 0, name: "Postcode", dataType: "nvarchar" }]],
      [13 + OFFSET, [{ position: 0, name: "Key", dataType: "nvarchar" }]],
      [15 + OFFSET, [{ position: 0, name: "Code", dataType: "nvarchar" }]],
    ]),
    types: typeTableOf("dev"),
    ...overrides,
  };
}

function find<T extends Mapping>(mappings: readonly T[], idKind: string, sourceId: number | string | null, name?: string): T {
  const found = mappings.find((item) => item.idKind === idKind && item.sourceId === sourceId && (name === undefined || item.name === name));
  if (!found) throw new Error(`no mapping ${idKind} ${String(sourceId)}`);
  return found;
}

describe("buildMappings", () => {
  const mappings = buildMappings(manifestOf(), RECORDS, targetOf());

  it("covers every id kind of the Id switching table", () => {
    const kinds = new Set(mappings.map((item) => item.idKind));
    for (const kind of ID_KINDS) expect(kinds.has(kind), kind).toBe(true);
  });

  it("keeps the id of the secondary category, as of the primary category (Nic, 2026-11-30)", () => {
    const secondary = find(mappings, "secondary-category", 6);
    expect(secondary.state).toBe("matched");
    expect(secondary.target?.id).toBe(6);
    expect(SAME_ID_KINDS.has("secondary-category")).toBe(true);
    expect(mappings.some(({ idKind }) => idKind === "secondary-category")).toBe(true);
    const none = buildMappings(manifestOf({ scheme: { ...manifestOf().scheme, secondaryCategory: undefined } }), RECORDS, targetOf());
    expect(none.some(({ idKind }) => idKind === "secondary-category")).toBe(false);
  });

  it("matches an exact single name, and never gives the source id as the target", () => {
    const insurer = find(mappings, "insurer", 7);
    expect(insurer.state).toBe("matched");
    expect(insurer.target).toEqual({ id: 7 + OFFSET, name: "Synth Insurer" });
    const lookup = find(mappings, "lookup", 3);
    expect(lookup.state).toBe("matched");
    expect(lookup.target?.id).toBe(3 + OFFSET);
    const sameId = new Set(["primary-category", "secondary-category", "condition-type", "action-type"]);
    for (const item of mappings) if (item.target && item.sourceId !== 0 && !sameId.has(item.idKind)) expect(item.target.id).not.toBe(item.sourceId);
  });

  it("needs a choice for a case variant, a whitespace variant, or two matches", () => {
    const variant = find(mappings, "insurer", 8);
    expect(variant.state).toBe("choice");
    expect(variant.target).toBeUndefined();
    expect(variant.candidates).toEqual([{ id: 8 + OFFSET, name: "North Synth" }]);
    const twice = find(mappings, "lookup", 5);
    expect(twice.state).toBe("choice");
    expect(twice.candidates.map(({ id }) => id)).toEqual([5 + OFFSET, 51 + OFFSET]);
    const spaces = find(mappings, "lookup", 6);
    expect(spaces.state).toBe("choice");
    expect(spaces.candidates).toEqual([{ id: 52 + OFFSET, name: "synth areas " }]);
  });

  it("leaves an insurer with no match not resolved, never as insurer 0", () => {
    const calder = find(mappings, "insurer", 9);
    expect(calder.state).toBe("unresolved");
    expect(calder.target).toBeUndefined();
    expect(calder.insurer?.fullname).toBe("Calder and Partners Re");
    expect(calder.uses.map(({ label }) => label)).toEqual(["Rule 42"]);
    const unknown = find(mappings, "insurer", 12);
    expect(unknown.state).toBe("unresolved");
    expect(unknown.insurer).toBeUndefined();
    expect(unknown.reason).toMatch(/not an insurer of the source scheme/);
  });

  it("keeps insurer 0 as 0", () => {
    const manifest = manifestOf({ references: [{ kind: "insurer", sourceId: 0, name: "", held: false }] });
    const any = find(buildMappings(manifest, [], targetOf()), "insurer", 0);
    expect(any.state).toBe("matched");
    expect(any.target).toEqual({ id: 0, name: "Any insurer" });
  });

  it("creates a held lookup with no match", () => {
    const manifest = manifestOf({ references: [{ kind: "lookup", sourceId: 40, name: "Synth New", held: true }] });
    const created = find(buildMappings(manifest, [], targetOf()), "lookup", 40);
    expect(created.state).toBe("create");
  });

  it("gives the row count of a held lookup to create, from all of its parts", () => {
    const manifest = manifestOf({ references: [{ kind: "lookup", sourceId: 40, name: "Synth New", held: true }] });
    const columns = [{ position: 0, name: "Key", dataType: "nvarchar" }];
    const part = (index: number, rows: unknown[]): BundleRecord => ({
      unit: { kind: "lookup", sourceId: 40, part: index, parts: 2 },
      sourceIds: [{ path: "dataLookupId", idKind: "lookup", sourceId: 40 }],
      body: { displayName: "Synth New", columns, rows },
    });
    const records = [part(0, [["A"], ["B"], ["C"]]), part(1, [["D"], ["E"]])];
    const created = find(buildMappings(manifest, records, targetOf()), "lookup", 40);
    expect(created.state).toBe("create");
    expect(created.rowCount).toBe(5);
    expect(created.reason).toBe("No lookup with this name on dev. The import creates it with its 5 rows.");
  });

  // Slice 13 Task 28. A bundle of an older Assist can hold the notes of its source scheme.
  it.each([true, false])("does not create or match the notes lookup of a scheme, held: %s", (held) => {
    const name = "Assist notes - scheme 501";
    const columns = [{ position: 1, name: "Item", dataType: "VarChar" }];
    const manifest = manifestOf({ references: [{ kind: "lookup", sourceId: 40, name, held, ...(held ? {} : { lookup: { columns, rowCount: 1 } }) }] });
    const records: BundleRecord[] = held ? [{ unit: { kind: "lookup", sourceId: 40 }, sourceIds: [{ path: "dataLookupId", idKind: "lookup", sourceId: 40 }], body: { displayName: name, columns, rows: [["rule:1"]] } }] : [];
    const target = targetOf({ lookups: [{ id: 900, name }, { id: 901, name: "Synth Other" }], lookupColumns: new Map([[900, columns], [901, []]]) });
    const mappings = buildMappings(manifest, records, target);
    const notes = find(mappings, "lookup", 40);
    expect(notes).toMatchObject({ state: "unresolved", candidates: [], reason: NOTES_LOOKUP_TEXT });
    const review = (choice: MappingChoice) => reviewMappings(mappings, new Map([[notes.key, choice]]), target).mappings.find(({ key }) => key === notes.key);
    expect(review({ kind: "create" })?.state).toBe("unresolved");
    expect(review({ kind: "create", empty: true })?.state).toBe("unresolved");
    // A page that names it can use an ordinary lookup.
    expect(review({ kind: "use", target: { id: 901, name: "Synth Other" } })).toMatchObject({ state: "matched", target: { id: 901 } });
  });

  it("says how the import creates a held lookup, by its row count", () => {
    expect(heldCreateText(undefined)).toBe("The import creates it with its rows.");
    expect(heldCreateText(1)).toBe("The import creates it with its 1 row.");
    expect(heldCreateText(0)).toBe("The import creates it with its columns and no rows.");
    expect(heldCreateText(5)).toBe("The import creates it with its 5 rows.");
  });

  it("says that a held lookup with no rows is created with its columns and no rows", () => {
    const manifest = manifestOf({ references: [{ kind: "lookup", sourceId: 41, name: "Synth Bare", held: true }] });
    const record: BundleRecord = {
      unit: { kind: "lookup", sourceId: 41 },
      sourceIds: [{ path: "dataLookupId", idKind: "lookup", sourceId: 41 }],
      body: { displayName: "Synth Bare", columns: [{ position: 0, name: "Key", dataType: "nvarchar" }], rows: [] },
    };
    const created = find(buildMappings(manifest, [record], targetOf()), "lookup", 41);
    expect(created.rowCount).toBe(0);
    expect(created.reason).toBe("No lookup with this name on dev. The import creates it with its columns and no rows.");
  });

  it("says that the import creates a held lookup with its rows when the bundle holds no lookup record", () => {
    const manifest = manifestOf({ references: [{ kind: "lookup", sourceId: 40, name: "Synth New", held: true }] });
    const created = find(buildMappings(manifest, [], targetOf()), "lookup", 40);
    expect(created.rowCount).toBeUndefined();
    expect(created.reason).toBe("No lookup with this name on dev. The import creates it with its rows.");
  });

  it("matches a reference-only lookup only with the same columns", () => {
    expect(find(mappings, "lookup", 13).state).toBe("matched");
    const moved = find(mappings, "lookup", 15);
    expect(moved.state).toBe("unresolved");
    expect(moved.reason).toMatch(/columns/);
    const flood = find(mappings, "lookup", 14);
    expect(flood.state).toBe("unresolved");
    expect(flood.referenceOnly?.rowCount).toBe(400000);
  });

  it("reuses a held lookup only when the target lookup of the same name has the same columns", () => {
    expect(find(mappings, "lookup", 3).state).toBe("matched");
    const other = targetOf({ lookupColumns: new Map([[3 + OFFSET, [{ position: 0, name: "Code", dataType: "nvarchar" }]]]) });
    const held = find(buildMappings(manifestOf(), RECORDS, other), "lookup", 3);
    expect(held.state).toBe("choice");
    expect(held.target).toBeUndefined();
    expect(held.candidates).toEqual([{ id: 3 + OFFSET, name: "Synth Postcodes" }]);
    expect(held.reason).toMatch(/other columns/);
    const unread = find(buildMappings(manifestOf(), RECORDS, targetOf({ lookupColumns: new Map([[3 + OFFSET, "unread"]]) })), "lookup", 3);
    expect(unread.state).toBe("choice");
    expect(unread.reason).toMatch(/could not read/);
  });

  it("names each rule and question that uses a reference-only lookup", () => {
    expect(find(mappings, "lookup", 13).uses.map(({ label }) => label)).toEqual(["Question Postcode on page Property", "Rule 42"]);
  });

  it("does not match a reference-only lookup whose target columns Assist could not read", () => {
    const target = targetOf({ lookupColumns: new Map([[13 + OFFSET, "unread"]]) });
    const large = find(buildMappings(manifestOf(), RECORDS, target), "lookup", 13);
    expect(large.state).toBe("unresolved");
    expect(large.reason).toMatch(/could not read/);
  });

  it("maps a type that SchemeServe renamed from Group to Tag with no confirmation, in both directions, and says so", () => {
    const typed = (idKind: "condition-type" | "action-type", id: number, name: string, onTarget: string) => {
      const manifest = { ...manifestOf(), references: [{ kind: idKind, sourceId: id, name, held: false }] };
      return find(buildMappings(manifest, [], targetOf({ types: [{ id, name: onTarget, kind: idKind }] })), idKind, id);
    };
    const policy = typed("action-type", 68, "Add Policy Group", "Add Policy Tag");
    expect(policy).toMatchObject({ state: "matched", target: { id: 68, name: "Add Policy Tag" } });
    expect(policy.reason).toMatch(/renamed this type/);
    expect(typed("condition-type", 64, "Has Group", "Has Tag").state).toBe("matched");
    expect(typed("condition-type", 64, "Has Tag", "Has Group").state).toBe("matched");
    // Another name of the same id still needs the person.
    expect(typed("action-type", 68, "Add Something", "Add Policy Tag").state).toBe("choice");
  });

  it("maps a condition or action type to the same id, and checks the name against the dev table", () => {
    const answer = find(mappings, "condition-type", 4);
    expect(answer.state).toBe("matched");
    expect(answer.target).toEqual({ id: 4, name: "Get Answer" });
    expect(find(mappings, "action-type", 68).target).toEqual({ id: 68, name: "Add Policy Tag" });
    // Same id, another name on dev: the person must confirm the same id.
    const renamed = find(mappings, "condition-type", 17);
    expect(renamed.state).toBe("choice");
    expect(renamed.target).toBeUndefined();
    expect(renamed.candidates).toEqual([{ id: 17, name: "Get Answer Lookup" }]);
    expect(renamed.reason).toMatch(/Get Answer Lookup/);
    expect(renamed.reason).toMatch(/Synth Renamed/);
    // An id that is not in the dev table: not resolved.
    const coffee = find(mappings, "action-type", 999);
    expect(coffee.state).toBe("unresolved");
    expect(coffee.target).toBeUndefined();
  });

  it("never maps a type by name to another id", () => {
    const moved = find(mappings, "condition-type", 104);
    expect(moved.state).toBe("unresolved");
    expect(moved.target).toBeUndefined();
    expect(moved.candidates).toEqual([]);
  });

  it.each(["labs", "beta"] as const)("matches each type to the same id on %s, with a note that the name is not checked", (environment) => {
    const target = targetOf({ environment, types: typeTableOf(environment) });
    for (const item of buildMappings(manifestOf(), RECORDS, target).filter(({ idKind }) => idKind === "condition-type" || idKind === "action-type")) {
      expect(item.state).toBe("matched");
      expect(item.target?.id).toBe(item.sourceId);
      expect(item.reason).toMatch(new RegExp(`could not check the name on ${environment}`));
    }
  });

  it("matches the primary category to the same id, by Nic's rule", () => {
    const category = find(mappings, "primary-category", 4);
    expect(category.state).toBe("matched");
    expect(category.target?.id).toBe(4);
    expect(category.reason).toBe("The scheme type ids are the same on every environment (Nic, 2026-11-29).");
  });

  it("needs a choice for a primary category with no id", () => {
    const manifest = manifestOf({ scheme: { ...manifestOf().scheme, primaryCategory: { sourceId: 0, name: "" } } });
    expect(find(buildMappings(manifest, RECORDS, targetOf()), "primary-category", 0).state).toBe("choice");
  });

  it("lists the scheme, the held endorsements, the held risk groups, and the ids that Core sets as created by this import", () => {
    expect(find(mappings, "scheme", 501).state).toBe("create");
    expect(find(mappings, "endorsement", 21).state).toBe("create");
    expect(find(mappings, "risk-group", 11).state).toBe("create");
    // Review R1 of Task 11: Publish creates the risk group, not the save.
    expect(find(mappings, "risk-group", 11).reason).toMatch(/Publish creates it/);
    for (const kind of ["question-set", "page", "question", "rule", "condition", "action", "parameter"]) {
      const item = mappings.find(({ idKind }) => idKind === kind);
      expect(item?.state, kind).toBe("create");
      expect(item?.target).toBeUndefined();
    }
  });

  it("leaves an item that the bundle does not hold not resolved, with the reason of the reference", () => {
    const end9 = find(mappings, "endorsement", null, "END9");
    expect(end9.state).toBe("unresolved");
    expect(end9.reason).toBe("No endorsement of the source has this identifier.");
    expect(find(mappings, "template", null, "Schedule").state).toBe("unresolved");
    expect(find(mappings, "template", 31).state).toBe("unresolved");
  });
});

describe("uses by name", () => {
  it("names the rules that use an endorsement or a template by name only", () => {
    const mappings = buildMappings(manifestOf(), RECORDS, targetOf());
    expect(find(mappings, "endorsement", null, "END9").uses.map(({ label }) => label)).toEqual(["Rule 44"]);
    expect(find(mappings, "template", null, "Schedule").uses.map(({ label }) => label)).toEqual(["Rule 44"]);
  });
});

describe("columnReadsNeeded", () => {
  it("gives each target lookup that matches a held or a reference-only lookup by exact name, once", () => {
    expect(columnReadsNeeded(manifestOf(), targetOf().lookups, RECORDS)).toEqual([3 + OFFSET, 13 + OFFSET, 15 + OFFSET]);
  });
});

describe("bundleRecords", () => {
  it("gives the records of every batch file of a checked bundle", async () => {
    const files = await syntheticBundle();
    const { manifest } = await checkBundle(files);
    if (!manifest) throw new Error("expected a manifest");
    expect(bundleRecords(files, manifest).map(({ unit }) => `${unit.kind} ${String(unit.sourceId)}`)).toEqual([
      "lookup 3",
      "lookup 3",
      "question-set 900",
      "page p-1",
      "rule 42",
    ]);
  });

  // Slice 12 Task 10h: a rating record of an earlier build has no slot for the forms RiskGroup_<id>,
  // SetRiskGroupMinNet:<id>, and Basic_<id> inside a longer name. The load adds them, with the risk group ids of the
  // references and of the slots of the bundle.
  it("adds the risk group slots of the Task 10h forms to a rating record of an earlier build", () => {
    const item = (name: string, parameter: string | null, value: string | null, columnIndex: number) => ({ name, parameter, value, columnIndex });
    const earlier: BundleRecord = {
      unit: { kind: "rating", sourceId: 6101 },
      sourceIds: [
        { path: "schemeId", idKind: "scheme", sourceId: 501 },
        { path: "insurerId", idKind: "insurer", sourceId: 7 },
      ],
      body: {
        schemeId: 501,
        insurerId: 7,
        riskGroupId: 0,
        isMainRiskGroup: true,
        recordType: "First Premium",
        tables: [
          {
            runIndex: 0,
            rows: [
              {
                conditions: [item("Formula", "[RiskGroup_11].Insurer.Name", "= 'Synth'", 0)],
                actions: [item("SetRiskGroupMinNet", "11|OVERWRITE", "100", 1), item("SetCover", "Insurer", "[PreviousAnswer_Basic_11_Object.InsurerId]", 2), item("SetRiskGroupMinNet", "77", "1", 3)],
              },
            ],
          },
        ],
      },
    };
    const manifest = manifestOf({ batches: [{ file: "ratings-1.json", kinds: ["ratings"], unitCount: 1, bytes: 1, sha256: "0", dependsOn: [] }] });
    const bytes = new TextEncoder().encode(JSON.stringify({ bundleId: manifest.bundleId, file: "ratings-1.json", records: [earlier] }));
    const [record] = bundleRecords({ get: (name) => (name === "ratings-1.json" ? bytes : undefined) }, manifest);
    expect(record.sourceIds.filter((slot) => slot.idKind === "risk-group")).toEqual([
      { path: "tables.0.rows.0.conditions.0.parameter", idKind: "risk-group", sourceId: 11, match: "RiskGroup_11", at: 1 },
      { path: "tables.0.rows.0.actions.0.parameter", idKind: "risk-group", sourceId: 11, match: "11", at: 0 },
      { path: "tables.0.rows.0.actions.1.value", idKind: "risk-group", sourceId: 11, match: "Basic_11", at: 16 },
    ]);
    expect(record.sourceIds.slice(0, 2)).toEqual(earlier.sourceIds);
  });
});

describe("insurerFieldProblems", () => {
  const fields = { name: "Calder Re", prefix: "C", policyRefPrefix: "CP", fullname: "Calder Re", regulator: null, tradeDeclaration: null };

  it("accepts letters, digits, and spaces in the name, as Core's check does", () => {
    expect(insurerFieldProblems(fields)).toEqual([]);
    expect(insurerFieldProblems({ ...fields, name: "Zürich 2" })).toEqual([]);
  });

  it("refuses a name with other characters, an empty field, and a field that is too long", () => {
    expect(insurerFieldProblems({ ...fields, name: "Calder & Partners" }).map(({ field }) => field)).toEqual(["name"]);
    expect(insurerFieldProblems({ ...fields, name: "Calder\tRe" }).map(({ field }) => field)).toEqual(["name"]);
    expect(insurerFieldProblems({ ...fields, name: "C".repeat(51) }).map(({ field }) => field)).toEqual(["name"]);
    expect(insurerFieldProblems({ ...fields, prefix: " " }).map(({ field }) => field)).toEqual(["prefix"]);
    expect(insurerFieldProblems({ ...fields, fullname: "F".repeat(257) }).map(({ field }) => field)).toEqual(["fullname"]);
    expect(insurerFieldProblems({ ...fields, regulator: "R".repeat(257) }).map(({ field }) => field)).toEqual(["regulator"]);
    expect(insurerFieldProblems({ ...fields, tradeDeclaration: "T".repeat(8001) }).map(({ field }) => field)).toEqual(["tradeDeclaration"]);
  });
});

describe("reviewMappings", () => {
  const target = targetOf();
  const mappings = buildMappings(manifestOf(), RECORDS, target);
  const review = (choices: [string, MappingChoice][]) => reviewMappings(mappings, new Map(choices), target);
  const keyOf = (idKind: string, sourceId: number | string | null, name?: string) => find(mappings, idKind, sourceId, name).key;

  it("counts each state", () => {
    const { counts } = review([]);
    expect(counts.matched + counts.choice + counts.create + counts.unresolved).toBe(mappings.length);
    expect(counts.choice).toBeGreaterThan(0);
  });

  it("takes a candidate of a choice", () => {
    const result = review([[keyOf("insurer", 8), { kind: "use", target: { id: 8 + OFFSET, name: "North Synth" } }]]);
    const item = find(result.mappings, "insurer", 8);
    expect(item.state).toBe("matched");
    expect(item.target?.id).toBe(8 + OFFSET);
  });

  it("re-targets a matched insurer on purpose", () => {
    const result = review([[keyOf("insurer", 7), { kind: "use", target: { id: 50 + OFFSET, name: "Other Re" } }]]);
    const item = find(result.mappings, "insurer", 7);
    expect(item.state).toBe("matched");
    expect(item.target?.id).toBe(50 + OFFSET);
    expect(item.retarget).toBe(true);
  });

  it("never maps a nonzero insurer to 0, or to an insurer that the target does not have", () => {
    for (const id of [0, 9, 9 + OFFSET]) {
      const item = find(review([[keyOf("insurer", 9), { kind: "use", target: { id, name: "Any insurer" } }]]).mappings, "insurer", 9);
      expect(item.state).toBe("unresolved");
      expect(item.target).toBeUndefined();
    }
  });

  it("creates an insurer from its source record only when every field passes Core's check", () => {
    const key = keyOf("insurer", 9);
    const refused = find(review([[key, { kind: "create" }]]).mappings, "insurer", 9);
    expect(refused.state).toBe("unresolved");
    expect(refused.create?.kind).toBe("insurer");
    expect(refused.problems.map(({ field }) => field)).toEqual(["name"]);
    expect(refused.create?.kind === "insurer" && refused.create.fields.fullname).toBe("Calder and Partners Re");
    const fixed = { name: "Calder and Partners Re", prefix: "CPR", policyRefPrefix: "CPRP", fullname: "Calder and Partners Re", regulator: null, tradeDeclaration: "Text" };
    const created = find(review([[key, { kind: "create", insurer: fixed }]]).mappings, "insurer", 9);
    expect(created.state).toBe("create");
    expect(created.problems).toEqual([]);
  });

  it("does not create an insurer that the bundle holds no record of", () => {
    const item = find(review([[keyOf("insurer", 12), { kind: "create" }]]).mappings, "insurer", 12);
    expect(item.state).toBe("unresolved");
    expect(item.create).toBeUndefined();
  });

  it("picks a target lookup, or creates a reference-only lookup empty, with its columns", () => {
    const same = targetOf({ lookupColumns: new Map([[3 + OFFSET, [{ position: 0, name: "Postcode", dataType: "nvarchar" }]]]) });
    const choice: MappingChoice = { kind: "use", target: { id: 3 + OFFSET, name: "Synth Postcodes" } };
    const picked = find(reviewMappings(mappings, new Map([[keyOf("lookup", 14), choice]]), same).mappings, "lookup", 14);
    expect(picked.state).toBe("matched");
    const empty = find(review([[keyOf("lookup", 14), { kind: "create" }]]).mappings, "lookup", 14);
    expect(empty.state).toBe("create");
    expect(empty.create).toEqual({ kind: "empty-lookup", columns: [{ position: 0, name: "Postcode", dataType: "nvarchar" }] });
  });

  it("creates a held lookup empty, with its columns, when the person asks (a lookup too large for Core)", () => {
    // Lookup 3 matched by name. The person creates it empty instead.
    const empty = find(review([[keyOf("lookup", 3), { kind: "create", empty: true }]]).mappings, "lookup", 3);
    expect(empty.state).toBe("create");
    expect(empty.create).toEqual({ kind: "empty-lookup", columns: [{ position: 0, name: "Postcode", dataType: "nvarchar" }] });
    expect(empty.target).toBeUndefined();
    // Lookup 5 has no record in the bundle, so no columns: it is not created empty.
    const none = find(review([[keyOf("lookup", 5), { kind: "create", empty: true }]]).mappings, "lookup", 5);
    expect(none.create?.kind).not.toBe("empty-lookup");
  });

  it("checks the columns of a lookup that the person picks for a reference-only lookup", () => {
    const key = keyOf("lookup", 14);
    // Columns not read yet: the choice waits for the read.
    const waiting = review([[key, { kind: "use", target: { id: 5 + OFFSET, name: "Synth Towns" } }]]);
    expect(find(waiting.mappings, "lookup", 14).state).toBe("choice");
    expect(find(waiting.mappings, "lookup", 14).reason).toMatch(/reading the columns/);
    expect(pendingColumnReads(waiting)).toEqual([5 + OFFSET]);
    // Other columns: refused, and the reason stays visible.
    const other = find(review([[key, { kind: "use", target: { id: 15 + OFFSET, name: "Synth Moved" } }]]).mappings, "lookup", 14);
    expect(other.state).toBe("unresolved");
    expect(other.reason).toMatch(/other columns/);
    // The same columns: matched.
    const same = targetOf({ lookupColumns: new Map([[3 + OFFSET, [{ position: 0, name: "Postcode", dataType: "nvarchar" }]]]) });
    const matched = reviewMappings(mappings, new Map([[key, { kind: "use", target: { id: 3 + OFFSET, name: "Synth Postcodes" } }]]), same);
    expect(find(matched.mappings, "lookup", 14).state).toBe("matched");
    expect(pendingColumnReads(matched)).toEqual([]);
    // A failed read: not resolved.
    const unread = targetOf({ lookupColumns: new Map([[3 + OFFSET, "unread"]]) });
    const failed = reviewMappings(mappings, new Map([[key, { kind: "use", target: { id: 3 + OFFSET, name: "Synth Postcodes" } }]]), unread);
    expect(find(failed.mappings, "lookup", 14).state).toBe("unresolved");
  });

  it("refuses a refused candidate of a reference-only lookup with other columns when the person picks it", () => {
    const item = find(review([[keyOf("lookup", 15), { kind: "use", target: { id: 15 + OFFSET, name: "Synth Moved" } }]]).mappings, "lookup", 15);
    expect(item.state).toBe("unresolved");
    expect(item.reason).toMatch(/other columns/);
  });

  it("names the target insurer of the same name when the person creates an insurer that matched", () => {
    const item = find(review([[keyOf("insurer", 7), { kind: "create" }]]).mappings, "insurer", 7);
    expect(item.state).toBe("create");
    expect(item.sameName).toEqual([{ id: 7 + OFFSET, name: "Synth Insurer" }]);
    const other = find(review([[keyOf("insurer", 9), { kind: "create", insurer: { name: "Calder Re", prefix: "C", policyRefPrefix: "C", fullname: "C", regulator: null, tradeDeclaration: null } }]]).mappings, "insurer", 9);
    expect(other.sameName).toEqual([]);
  });

  it("marks a category id that differs from the source as the person's id, not as a re-target", () => {
    const changed = find(review([[keyOf("primary-category", 4), { kind: "use", target: { id: 2 + OFFSET, name: "" } }]]).mappings, "primary-category", 4);
    expect(changed.ownId).toBe(true);
    expect(changed.retarget).toBeUndefined();
    const same = find(review([[keyOf("primary-category", 4), { kind: "use", target: { id: 4, name: "" } }]]).mappings, "primary-category", 4);
    expect(same.ownId).toBeUndefined();
  });

  it("lets the person change the primary category to another id from 1, and refuses another value", () => {
    const key = keyOf("primary-category", 4);
    const changed = find(review([[key, { kind: "use", target: { id: 2 + OFFSET, name: "" } }]]).mappings, "primary-category", 4);
    expect(changed.state).toBe("matched");
    expect(changed.target?.id).toBe(2 + OFFSET);
    for (const id of [0, -1, 1.5]) expect(find(review([[key, { kind: "use", target: { id, name: "" } }]]).mappings, "primary-category", 4).target?.id).toBe(4);
  });

  it("lets the person create a held lookup from the bundle, or pick another lookup with the same columns, after a column mismatch", () => {
    const other = targetOf({
      lookupColumns: new Map<number, readonly unknown[] | "unread">([
        [3 + OFFSET, [{ position: 0, name: "Code", dataType: "nvarchar" }]],
        [13 + OFFSET, [{ position: 0, name: "Postcode", dataType: "nvarchar" }]],
        [15 + OFFSET, [{ position: 0, name: "Code", dataType: "nvarchar" }]],
      ]),
    });
    const held = buildMappings(manifestOf(), RECORDS, other);
    const key = find(held, "lookup", 3).key;
    const pick = (id: number) => find(reviewMappings(held, new Map([[key, { kind: "use", target: { id, name: "" } }]]), other).mappings, "lookup", 3);
    expect(pick(13 + OFFSET).state).toBe("matched");
    expect(pick(13 + OFFSET).target?.id).toBe(13 + OFFSET);
    expect(pick(15 + OFFSET).state).toBe("unresolved");
    expect(pick(15 + OFFSET).reason).toMatch(/other columns/);
    expect(pick(3 + OFFSET).state).toBe("unresolved");
    const created = find(reviewMappings(held, new Map([[key, { kind: "create" }]]), other).mappings, "lookup", 3);
    expect(created.state).toBe("create");
    expect(created.create).toEqual({ kind: "lookup" });
  });

  it("takes only a candidate for a type", () => {
    const key = keyOf("condition-type", 17);
    const confirmed = find(review([[key, { kind: "use", target: { id: 17, name: "Get Answer Lookup" } }]]).mappings, "condition-type", 17);
    expect(confirmed.state).toBe("matched");
    expect(confirmed.target?.id).toBe(17);
    expect(find(review([[key, { kind: "use", target: { id: 4, name: "Get Answer" } }]]).mappings, "condition-type", 17).state).toBe("choice");
    expect(find(review([[keyOf("action-type", 999), { kind: "create" }]]).mappings, "action-type", 999).state).toBe("unresolved");
    expect(find(review([[keyOf("action-type", 999), { kind: "use", target: { id: 999, name: "Make Coffee" } }]]).mappings, "action-type", 999).state).toBe("unresolved");
  });
});

// Slice 10 Task 12: the bundle holds the record of an insurer of a held template that is not on the source scheme, so
// the review can create it. Insurer 12 is such an insurer here.
describe("the insurers of held templates", () => {
  const SPARE = { sourceId: 12, name: "Spare Insurer", prefix: "SPA", policyRefPrefix: "SPAP", fullname: "Spare Insurer Limited", regulator: "Synth regulator", tradeDeclaration: null };
  const manifest = manifestOf({ scheme: { ...manifestOf().scheme, templateInsurers: [SPARE] } });
  const target = targetOf();
  const mappings = buildMappings(manifest, RECORDS, target);

  it("offers create from the source record for such an insurer", () => {
    const item = find(mappings, "insurer", 12);
    expect(item.insurer).toEqual(SPARE);
    expect(item.name).toBe("Spare Insurer");
    expect(item.state).toBe("unresolved");
    expect(item.reason).toBe("No insurer with this name on dev. Create it from the source record, or pick an insurer of dev.");
    const created = find(reviewMappings(mappings, new Map([[item.key, { kind: "create" }]]), target).mappings, "insurer", 12);
    expect(created.state).toBe("create");
    expect(created.create).toEqual({ kind: "insurer", fields: { name: "Spare Insurer", prefix: "SPA", policyRefPrefix: "SPAP", fullname: "Spare Insurer Limited", regulator: "Synth regulator", tradeDeclaration: null } });
  });

  it("lets the person pick a target insurer instead, never the source id", () => {
    const item = find(mappings, "insurer", 12);
    const picked = find(reviewMappings(mappings, new Map([[item.key, { kind: "use", target: { id: 50 + OFFSET, name: "Other Re" } }]]), target).mappings, "insurer", 12);
    expect(picked.state).toBe("matched");
    expect(picked.target?.id).toBe(50 + OFFSET);
    const leaked = find(reviewMappings(mappings, new Map([[item.key, { kind: "use", target: { id: 12, name: "Spare Insurer" } }]]), target).mappings, "insurer", 12);
    expect(leaked.state).toBe("unresolved");
  });

  it("matches such an insurer by name, as an insurer of the scheme", () => {
    const named = buildMappings(manifestOf({ scheme: { ...manifestOf().scheme, templateInsurers: [{ ...SPARE, name: "Other Re" }] } }), RECORDS, target);
    expect(find(named, "insurer", 12)).toMatchObject({ state: "matched", target: { id: 50 + OFFSET, name: "Other Re" } });
  });
});

describe("SAME_ID_KINDS", () => {
  it("holds the primary and secondary categories and the condition and action types only (Nic, 2026-11-30)", () => {
    expect([...SAME_ID_KINDS].sort()).toEqual(["action-type", "condition-type", "primary-category", "secondary-category"]);
  });

  it.each(["dev", "labs"] as const)("lets only those kinds keep the source id as the target id on %s", (environment) => {
    const target = targetOf({ environment, types: typeTableOf(environment) });
    const mappings = buildMappings(manifestOf(), RECORDS, target);
    const same = mappings.filter((item) => item.target !== undefined && item.sourceId !== 0 && item.target.id === item.sourceId);
    expect(same.length).toBeGreaterThan(0);
    for (const item of same) expect(SAME_ID_KINDS.has(item.idKind), item.key).toBe(true);
    // A choice of the source id is refused for every other kind.
    for (const item of mappings) {
      if (SAME_ID_KINDS.has(item.idKind) || typeof item.sourceId !== "number" || item.sourceId === 0) continue;
      const reviewed = reviewMappings([item], new Map([[item.key, { kind: "use", target: { id: item.sourceId, name: item.name } }]]), target).mappings[0];
      expect(reviewed.target?.id, item.key).not.toBe(item.sourceId);
    }
  });
});

describe("the dev type table", () => {
  it("holds 35 condition types and 34 action types with one id each, and no table for labs, beta, or live", () => {
    expect(DEV_TYPE_TABLE.filter(({ kind }) => kind === "condition-type")).toHaveLength(35);
    expect(DEV_TYPE_TABLE.filter(({ kind }) => kind === "action-type")).toHaveLength(34);
    expect(new Set(DEV_TYPE_TABLE.map(({ id }) => id)).size).toBe(69);
    expect(typeTableOf("labs")).toBeUndefined();
    expect(typeTableOf("beta")).toBeUndefined();
    expect(typeTableOf("live")).toBeUndefined();
  });
});

// Nic's answers of 2026-11-30: a reference that is already broken on the source moves as it is, with no id mapped for
// it, and does not block.
describe("broken on the source too", () => {
  const references: Manifest["references"] = [
    { kind: "endorsement", sourceId: null, byName: true, name: "END7", held: false, reason: REFERENCE_REASON.otherInsurer },
    { kind: "endorsement", sourceId: null, byName: true, name: "END8", held: false, reason: REFERENCE_REASON.noEndorsement },
    { kind: "template", sourceId: null, byName: true, name: "Missing Doc", held: false, reason: REFERENCE_REASON.noTemplate },
    // The template list was not read, so the name was not checked: not broken on the source.
    { kind: "template", sourceId: null, byName: true, name: "Unchecked Doc", held: false, reason: REFERENCE_REASON.templatesUnread },
    { kind: "lookup", sourceId: 16, name: "", held: false, reason: LOOKUP_UNMOVED_TEXT.forbidden },
    { kind: "lookup", sourceId: 17, name: "Synth Gone", held: false },
  ];
  const manifest = manifestOf({ references, unmoved: [{ kind: "lookup", sourceId: 17, reason: LOOKUP_UNMOVED_TEXT.notFound }] });
  const target = targetOf();
  const mappings = buildMappings(manifest, [], target);

  it("gives each reference that is broken on the source the state broken, with no target", () => {
    for (const [kind, id, name] of [
      ["endorsement", null, "END7"],
      ["endorsement", null, "END8"],
      ["template", null, "Missing Doc"],
      ["lookup", 16, undefined],
      ["lookup", 17, undefined],
    ] as const) {
      const item = find(mappings, kind, id, name);
      expect(item.state, `${kind} ${String(id)} ${name ?? ""}`).toBe("broken");
      expect(item.target).toBeUndefined();
      expect(item.reason).toBeTruthy();
    }
  });

  it("keeps a reference whose name the export did not check not resolved", () => {
    expect(find(mappings, "template", null, "Unchecked Doc").state).toBe("unresolved");
  });

  it("counts the broken references apart from the open ones", () => {
    const { counts } = reviewMappings(mappings, new Map(), target);
    expect(counts.broken).toBe(5);
    expect(counts.matched + counts.choice + counts.create + counts.unresolved + counts.broken).toBe(mappings.length);
  });

  it("lets the person pick a target lookup for a lookup that the export could not read", () => {
    const key = find(mappings, "lookup", 16).key;
    const result = reviewMappings(mappings, new Map([[key, { kind: "use", target: { id: 3 + OFFSET, name: "Synth Postcodes" } }]]), target);
    const item = find(result.mappings, "lookup", 16);
    expect(item.state).toBe("matched");
    expect(item.target?.id).toBe(3 + OFFSET);
  });
});

// The review of slice 7 Task 8: the import reads the reason code, and matches the text only for a bundle with no codes.
describe("broken on the source too, by reason code", () => {
  const target = targetOf();
  const state = (reference: Manifest["references"][number], unmoved: Manifest["unmoved"] = []) =>
    buildMappings(manifestOf({ references: [reference], unmoved }), [], target).find((item) => item.idKind === reference.kind && item.name === reference.name)?.state;

  it("takes the code over the text", () => {
    expect(state({ kind: "endorsement", sourceId: null, byName: true, name: "END7", held: false, reason: "Changed text.", code: "endorsement:other-insurer" })).toBe("broken");
    expect(state({ kind: "endorsement", sourceId: null, byName: true, name: "END7", held: false, reason: REFERENCE_REASON.otherInsurer, code: "endorsement:outside-cut" })).toBe("unresolved");
    expect(state({ kind: "lookup", sourceId: 16, name: "L16", held: false }, [{ kind: "lookup", sourceId: 16, reason: "Changed text.", code: "lookup:not-found" }])).toBe("broken");
  });

  // Slice 19 Task 8, P5.
  it("tells an item that is gone from an item that the account may not read, by code and by text", () => {
    const cause = (reference: Manifest["references"][number], reason: string, code?: "lookup:forbidden" | "lookup:not-found") =>
      buildMappings(manifestOf({ references: [reference], unmoved: [{ kind: "lookup", sourceId: 16, reason, ...(code ? { code } : {}) }] }), [], target).find((item) => item.state === "broken")?.broken;
    const lookup = { kind: "lookup", sourceId: 16, name: "L16", held: false } as const;
    expect(cause(lookup, "Changed text.", "lookup:forbidden")).toBe("refused");
    expect(cause(lookup, "Changed text.", "lookup:not-found")).toBe("gone");
    expect(cause(lookup, LOOKUP_UNMOVED_TEXT.forbidden)).toBe("refused");
    expect(cause({ kind: "endorsement", sourceId: null, byName: true, name: "END7", held: false, reason: REFERENCE_REASON.otherInsurer }, "")).toBe("other-insurer");
    expect(cause({ kind: "template", sourceId: null, byName: true, name: "Doc", held: false, reason: REFERENCE_REASON.noTemplate }, "")).toBe("gone");
  });

  it("matches the text for a bundle with no codes", () => {
    expect(state({ kind: "template", sourceId: null, byName: true, name: "Doc", held: false, reason: REFERENCE_REASON.noTemplate })).toBe("broken");
  });
});

// Slice 12 Task 10b: the mapping review of an import into an existing scheme. The import adds to the target scheme and
// does not change its question set, so the review shows the scheme as matched and gives no create row for the question
// set, page, and question ids.
describe("existingTargetReview", () => {
  it("shows the target scheme as matched, and leaves out the create rows of the question set, page, and question ids", () => {
    const review = reviewMappings(MAPPINGS, new Map(), TARGET);
    expect(review.mappings.some(({ idKind }) => idKind === "question-set" || idKind === "page")).toBe(true);
    const shown = existingTargetReview(review, { schemeId: 1501, name: "Synth Home Dev" }, "dev");
    const scheme = shown.mappings.find(({ idKind }) => idKind === "scheme");
    expect(scheme?.state).toBe("matched");
    expect(scheme?.target).toEqual({ id: 1501, name: "Synth Home Dev" });
    expect(scheme?.reason).not.toMatch(/creates a new scheme/);
    expect(shown.mappings.some(({ idKind }) => idKind === "question-set" || idKind === "page" || idKind === "question")).toBe(false);
    expect(shown.mappings.some(({ idKind }) => idKind === "rule")).toBe(true);
    expect(shown.counts.create).toBe(shown.mappings.filter(({ state }) => state === "create").length);
    expect(shown.counts.matched).toBe(shown.mappings.filter(({ state }) => state === "matched").length);
  });

  it("asks for the target scheme in the scheme row while Assist has not read it", () => {
    const shown = existingTargetReview(reviewMappings(MAPPINGS, new Map(), TARGET), undefined, "dev");
    const scheme = shown.mappings.find(({ idKind }) => idKind === "scheme");
    expect(scheme?.state).not.toBe("create");
    expect(scheme?.reason).not.toMatch(/creates a new scheme/);
  });
});
