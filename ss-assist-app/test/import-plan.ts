import { buildImportPlan, NO_EDITS, planUnitKey, type ImportEdits, type ImportPlan } from "../src/domain/bundle/import-plan";
import { buildMappings, reviewMappings, type MappingChoice, type MappingTarget } from "../src/domain/bundle/mapping";
import { slotFits, valueAt } from "../src/domain/bundle/slots";
import { LOOKUP_UNMOVED_TEXT, REFERENCE_REASON } from "../src/domain/bundle/scheme";
import { SCHEME_LEFT_OUT_TEXT } from "../src/domain/bundle/scheme-record";
import { buildManifest } from "../src/domain/bundle/manifest";
import { unitKeyText, type BundleRecord, type BundleScheme, type ExportedManifest, type Manifest, type ManifestUnit, type SourceId, type UnitKey } from "../src/domain/bundle/types";

// A synthetic bundle and target for the import proposal tests, slice 7 Task 8. No value comes from inputs/.
// Every target id differs from its source id by a fixed offset, so that a leaked source id fails a test. The exceptions
// are SAME_ID_KINDS: the primary category and the condition and action types.

export const OFFSET = 1000;
export const COLUMNS = [{ position: 0, name: "Postcode", dataType: "nvarchar" }];

const rule = (id: number, insurerId: number, slots: BundleRecord["sourceIds"], body: Record<string, unknown>): BundleRecord => ({
  unit: { kind: "rule", sourceId: id },
  sourceIds: [{ path: "ruleId", idKind: "rule", sourceId: id }, { path: "insurerId", idKind: "insurer", sourceId: insurerId }, ...slots],
  body: { insurerId, ...body },
});

const endorse = (value: string) => ({ actions: [{ actionTypeId: 3, parameters: [{ name: "EndorsementValue", value }] }] });
const endorseSlot = { path: "actions.0.actionTypeId", idKind: "action-type" as const, sourceId: 3, name: "Include Endorsement" };
const documentAction = (value: string) => ({ actions: [{ actionTypeId: 23, parameters: [{ name: "DocumentName", value }] }] });
const documentSlot = { path: "actions.0.actionTypeId", idKind: "action-type" as const, sourceId: 23, name: "Generate Document" };

// The bytes of a synthetic template file. They are not a real PDF, which the import does not need.
export const TEMPLATE_BYTES = new TextEncoder().encode("%PDF-synthetic");

// A template record as Task 13 exports it: the create fields of DocumentTemplateInput and the file as base64.
export const TEMPLATE_31_BODY = {
  schemeId: 501,
  insurerId: 7,
  name: "Schedule",
  standardHeader: true,
  standardFooter: false,
  useWatermark: false,
  landscape: false,
  pageNumbers: true,
  topMargin: 10,
  bottomMargin: null,
  leftMargin: null,
  rightMargin: null,
  pageNumberMargin: null,
  orderBy: 2,
  enabled: true,
  attachToEmail: true,
  limitedToType: "Any",
  limitedToStatus: null,
  type: "PDF",
  generationType: "FirstPremium",
  generationStatus: "OnCover",
  file: { fileExtension: "pdf", size: TEMPLATE_BYTES.byteLength, base64: btoa(String.fromCharCode(...TEMPLATE_BYTES)) },
};

export const RECORDS: BundleRecord[] = [
  { unit: { kind: "lookup", sourceId: 3 }, sourceIds: [{ path: "dataLookupId", idKind: "lookup", sourceId: 3 }], body: { displayName: "Synth Postcodes", columns: COLUMNS, rows: [] } },
  {
    unit: { kind: "lookup", sourceId: 5, part: 0, parts: 2 },
    sourceIds: [{ path: "dataLookupId", idKind: "lookup", sourceId: 5 }],
    body: { displayName: "Synth Towns", columns: COLUMNS, rows: [["A"]] },
  },
  { unit: { kind: "lookup", sourceId: 5, part: 1, parts: 2 }, sourceIds: [], body: { displayName: "Synth Towns", columns: COLUMNS, rows: [["B"]] } },
  {
    unit: { kind: "endorsement", sourceId: 21 },
    sourceIds: [
      { path: "endorsementLibId", idKind: "endorsement", sourceId: 21 },
      { path: "schemeId", idKind: "scheme", sourceId: 501 },
      { path: "insurerId", idKind: "insurer", sourceId: 7 },
    ],
    body: { schemeId: 501, insurerId: 7, identifier: "END1", title: "Synth flood exclusion", body: "Synth text one.", type: "Conditions" },
  },
  {
    unit: { kind: "endorsement", sourceId: 22 },
    sourceIds: [
      { path: "endorsementLibId", idKind: "endorsement", sourceId: 22 },
      { path: "schemeId", idKind: "scheme", sourceId: 501 },
      { path: "insurerId", idKind: "insurer", sourceId: 9 },
    ],
    body: { schemeId: 501, insurerId: 9, identifier: "END2", title: "Synth theft cover", body: "Synth text two.", type: "Conditions" },
  },
  {
    unit: { kind: "template", sourceId: 31 },
    sourceIds: [
      { path: "documentTemplateId", idKind: "template", sourceId: 31 },
      { path: "schemeId", idKind: "scheme", sourceId: 501 },
      { path: "insurerId", idKind: "insurer", sourceId: 7 },
    ],
    body: TEMPLATE_31_BODY,
  },
  {
    unit: { kind: "question-set", sourceId: 900 },
    sourceIds: [
      { path: "schemeId", idKind: "scheme", sourceId: 501 },
      { path: "questionSetId", idKind: "question-set", sourceId: 900 },
      { path: "riskGroups.0.id", idKind: "risk-group", sourceId: 11, name: "Buildings" },
    ],
    body: { riskGroups: [{ name: "Buildings" }] },
  },
  {
    unit: { kind: "page", sourceId: "p-1" },
    sourceIds: [
      { path: "riskGroupId", idKind: "risk-group", sourceId: 11 },
      { path: "questions.0.fileLookup", idKind: "lookup", sourceId: 5, match: "5", at: 0 },
    ],
    body: { name: "Property", questions: [{ name: "Town", fileLookup: "5" }] },
  },
  {
    unit: { kind: "page", sourceId: "p-2" },
    sourceIds: [{ path: "questions.0.fileLookup", idKind: "lookup", sourceId: 16, match: "16", at: 0 }],
    body: { name: "Flood", questions: [{ name: "Zone", fileLookup: "16" }] },
  },
  {
    unit: { kind: "page", sourceId: "p-3" },
    sourceIds: [{ path: "questions.0.text", idKind: "template", sourceId: 31, match: "DOCUMENTTEMPLATE_ID_31", at: 0 }],
    body: { name: "Documents", questions: [{ name: "Doc", text: "DOCUMENTTEMPLATE_ID_31" }] },
  },
  { unit: { kind: "page", sourceId: "p-4" }, sourceIds: [], body: { name: "Main", questions: [] } },
  rule(
    42,
    7,
    [
      { path: "conditions.0.conditionTypeId", idKind: "condition-type", sourceId: 4, name: "Get Answer" },
      { path: "conditions.0.testValue", idKind: "lookup", sourceId: 3, match: "3", at: 0 },
      endorseSlot,
    ],
    { conditions: [{ conditionTypeId: 4, testValue: "3" }], ...endorse("END1/END8") },
  ),
  rule(43, 9, [endorseSlot], endorse("END2")),
  rule(44, 0, [documentSlot, { path: "conditions.0.testValue", idKind: "lookup", sourceId: 14, match: "14", at: 0 }], {
    conditions: [{ testValue: "14" }],
    ...documentAction("Missing Doc"),
  }),
  rule(45, 12, [], {}),
  rule(46, 7, [documentSlot], documentAction("Schedule")),
];

const BATCH_OF: [string, UnitKey[]][] = [
  ["lookups-1.json", [{ kind: "lookup", sourceId: 3 }, { kind: "lookup", sourceId: 5, part: 0, parts: 2 }]],
  ["lookups-2.json", [{ kind: "lookup", sourceId: 5, part: 1, parts: 2 }]],
  ["endorsements-1.json", [{ kind: "endorsement", sourceId: 21 }, { kind: "endorsement", sourceId: 22 }]],
  ["templates-1.json", [{ kind: "template", sourceId: 31 }]],
  [
    "question-set-1.json",
    [
      { kind: "question-set", sourceId: 900 },
      { kind: "page", sourceId: "p-1" },
      { kind: "page", sourceId: "p-2" },
      { kind: "page", sourceId: "p-3" },
      { kind: "page", sourceId: "p-4" },
    ],
  ],
  ["rules-1.json", [{ kind: "rule", sourceId: 42 }, { kind: "rule", sourceId: 43 }, { kind: "rule", sourceId: 44 }]],
  ["rules-2.json", [{ kind: "rule", sourceId: 45 }, { kind: "rule", sourceId: 46 }]],
];

export const MANIFEST: ExportedManifest = {
  format: { name: "schemeserve-assist-bundle", version: 1 },
  bundleId: "b-plan-1",
  source: { environment: "labs", schemeId: 501, schemeName: "Synth Home", questionSetVersion: "saved", readAt: "2026-11-30T10:00:00Z" },
  scheme: {
    primaryCategory: { sourceId: 4, name: "Synth Category" },
    insurers: [
      { sourceId: 7, name: "Synth Insurer", prefix: "SYN", policyRefPrefix: "SYNP", fullname: "Synth Insurer Limited", regulator: null, tradeDeclaration: null },
      { sourceId: 9, name: "Calder Re", prefix: "CR", policyRefPrefix: "CRP", fullname: "Calder Re Limited", regulator: null, tradeDeclaration: null },
    ],
  },
  cut: { kinds: ["question-set", "rules", "endorsements", "lookups", "templates"], riskGroups: [], insurers: [] },
  units: BATCH_OF.flatMap(([batch, units]) => units.map((unit): ManifestUnit => ({ ...unit, batch }))),
  batches: BATCH_OF.map(([file, units], index) => ({
    file,
    kinds: [],
    unitCount: units.length,
    bytes: 1,
    sha256: "0",
    dependsOn: index === 0 ? [] : [BATCH_OF[0][0]],
  })),
  references: [
    { kind: "insurer", sourceId: 7, name: "Synth Insurer", held: true },
    { kind: "insurer", sourceId: 9, name: "Calder Re", held: true },
    { kind: "insurer", sourceId: 0, name: "", held: false },
    { kind: "insurer", sourceId: 12, name: "", held: false },
    { kind: "lookup", sourceId: 3, name: "Synth Postcodes", held: true },
    { kind: "lookup", sourceId: 5, name: "Synth Towns", held: true },
    { kind: "lookup", sourceId: 14, name: "Synth Flood", held: false, reason: LOOKUP_UNMOVED_TEXT.referenceOnly, lookup: { columns: COLUMNS, rowCount: 400000 } },
    { kind: "lookup", sourceId: 16, name: "", held: false, reason: LOOKUP_UNMOVED_TEXT.forbidden },
    { kind: "endorsement", sourceId: 21, name: "END1", held: true },
    { kind: "endorsement", sourceId: 22, name: "END2", held: true },
    { kind: "endorsement", sourceId: null, byName: true, name: "END8", held: false, reason: REFERENCE_REASON.otherInsurer },
    { kind: "template", sourceId: 31, name: "Schedule", held: true },
    { kind: "template", sourceId: null, byName: true, name: "Missing Doc", held: false, reason: REFERENCE_REASON.noTemplate },
    { kind: "risk-group", sourceId: 11, name: "Buildings", held: true },
    { kind: "condition-type", sourceId: 4, name: "Get Answer", held: false },
    { kind: "action-type", sourceId: 3, name: "Include Endorsement", held: false },
    { kind: "action-type", sourceId: 23, name: "Generate Document", held: false },
  ],
  unmoved: [{ kind: "lookup", sourceId: 16, reason: LOOKUP_UNMOVED_TEXT.forbidden }],
};

export const TARGET: MappingTarget = {
  environment: "dev",
  insurers: [
    { id: 7 + OFFSET, name: "Synth Insurer" },
    { id: 50 + OFFSET, name: "Other Re" },
  ],
  lookups: [
    { id: 3 + OFFSET, name: "Synth Postcodes" },
    { id: 99 + OFFSET, name: "Synth Other" },
  ],
  lookupColumns: new Map<number, readonly unknown[] | "unread">([[3 + OFFSET, COLUMNS]]),
  types: undefined,
};

export const MAPPINGS = buildMappings(MANIFEST, RECORDS, TARGET);
export const keyOf = (idKind: string, sourceId: SourceId | null, name?: string): string => {
  const found = MAPPINGS.find((item) => item.idKind === idKind && item.sourceId === sourceId && (name === undefined || item.name === name));
  if (!found) throw new Error(`no mapping ${idKind} ${String(sourceId)}`);
  return found.key;
};

// The choices that resolve every mapping: create Calder Re, and create Synth Flood empty. The held template 31 is
// created by the template step (Task 14).
export const RESOLVING: [string, MappingChoice][] = [
  [keyOf("insurer", 9), { kind: "create" }],
  [keyOf("lookup", 14), { kind: "create" }],
];
// The unit that stays blocked after RESOLVING: rule 45 (insurer 12, not on the scheme). Before Task 14, page p-3 and
// rule 46 were blocked too, because they need template 31.
export const BLOCKED_UNITS = [planUnitKey({ kind: "rule", sourceId: 45 })];

export function plan(choices: [string, MappingChoice][] = [], edits: Partial<ImportEdits> = {}): ImportPlan {
  const review = reviewMappings(MAPPINGS, new Map(choices), TARGET);
  return buildImportPlan({ manifest: MANIFEST, records: RECORDS, review, environment: "dev", targetInsurers: TARGET.insurers, settingsReadable: true, edits: { ...NO_EDITS, ...edits } });
}


export function reviewOf(choices: [string, MappingChoice][] = []) {
  return reviewMappings(MAPPINGS, new Map(choices), TARGET);
}

// A variant of the fixture: changed records and references, mapped again against the same target.
export function variantPlan(
  change: { records?: (records: BundleRecord[]) => BundleRecord[]; references?: Manifest["references"]; units?: ManifestUnit[]; dropKinds?: readonly string[]; scheme?: Partial<Manifest["scheme"]> },
  choices: (keyOf: (idKind: string, sourceId: SourceId | null) => string) => [string, MappingChoice][] = () => [],
  edits: (keyOf: (idKind: string, sourceId: SourceId | null) => string) => Partial<ImportEdits> = () => ({}),
): ImportPlan {
  const dropped = (kind: string) => change.dropKinds?.includes(kind) === true;
  const kept = RECORDS.filter((record) => !dropped(record.unit.kind));
  const records = change.records ? change.records(kept.map((record) => structuredClone(record))) : kept;
  const manifest: Manifest = {
    ...MANIFEST,
    scheme: { ...MANIFEST.scheme, ...change.scheme },
    units: [...MANIFEST.units.filter((unit) => !dropped(unit.kind)), ...(change.units ?? [])],
    references: [...MANIFEST.references, ...(change.references ?? [])],
  };
  const mappings = buildMappings(manifest, records, TARGET);
  const key = (idKind: string, sourceId: SourceId | null) => {
    const found = mappings.find((item) => item.idKind === idKind && item.sourceId === sourceId);
    if (!found) throw new Error(`no mapping ${idKind} ${String(sourceId)}`);
    return found.key;
  };
  const review = reviewMappings(mappings, new Map(choices(key)), TARGET);
  return buildImportPlan({ manifest, records, review, environment: "dev", targetInsurers: TARGET.insurers, settingsReadable: true, edits: { ...NO_EDITS, ...edits(key) } });
}

// A rule of the variant fixtures, in rules-2.json.
export function extraRule(id: number, insurerId: number, slots: BundleRecord["sourceIds"], body: Record<string, unknown>): { record: BundleRecord; unit: ManifestUnit } {
  return { record: rule(id, insurerId, slots, body), unit: { kind: "rule", sourceId: id, batch: "rules-2.json" } };
}

// Task 10a: the fields, the settings, the left-out items, and the secondary category of the source scheme. The
// secondary category is 3, the same number as the source id of lookup 3, so that only the same-id rule lets it pass.
export const SCHEME_FIELDS_10A: NonNullable<BundleScheme["fields"]> = [
  { name: "allowMonthly", value: true },
  { name: "colourRef", value: "#336699" },
  { name: "defaultCommissionPercentage", value: 12.5 },
  { name: "description", value: "Synth home cover" },
  { name: "isPremiumFinance", value: false },
  { name: "isSharedScheme", value: true },
  { name: "lcid", value: 2057 },
  { name: "policyLengthInMonths", value: 12 },
  { name: "schemeSetLiveDate", value: "2026-01-01T00:00:00" },
  { name: "taxName", value: "" },
];
export const SCHEME_SETTINGS_10A: NonNullable<BundleScheme["settings"]> = [
  { key: "DaysQuoteValid", value: "30" },
  { key: "AddressLookup", value: "Synth" },
  { key: "RatingVersion", value: null },
];
export const SCHEME_10A: BundleScheme = {
  ...MANIFEST.scheme,
  secondaryCategory: { sourceId: 3, name: "" },
  fields: SCHEME_FIELDS_10A,
  settings: SCHEME_SETTINGS_10A,
  leftOut: [
    { item: "field", name: "schemeSetLiveById", code: "scheme:user-id", reason: SCHEME_LEFT_OUT_TEXT["scheme:user-id"] },
    { item: "setting", name: "FinanceProvider", code: "scheme:unknown-meaning", reason: SCHEME_LEFT_OUT_TEXT["scheme:unknown-meaning"] },
  ],
};

// A record that passes the checks of a load. The body has each source id that a load needs at a slot (slots.ts), and each
// lookup row has its number. RECORDS leaves out these values, because the plan does not read them.
function exported(record: BundleRecord): BundleRecord {
  const copy = structuredClone(record);
  if (copy.unit.kind === "lookup") {
    const body = copy.body as { rows: unknown[] };
    body.rows = body.rows.map((items, index) => ({ rowNumber: (copy.unit.part ?? 0) + index + 1, items }));
  }
  for (const slot of copy.sourceIds) {
    if (slotFits(copy.body, slot, copy.unit)) continue;
    const parts = slot.path.split(".");
    const last = parts.pop()!;
    const holder = parts.length === 0 ? copy.body : valueAt(copy.body, parts.join("."));
    (holder as Record<string, unknown>)[last] = slot.sourceId;
  }
  return copy;
}

// The files of the fixture, with a manifest that has the hash of each file. So a load accepts them.
export async function planFiles(): Promise<Map<string, Uint8Array>> {
  const batchOf = new Map(MANIFEST.units.map((unit) => [unitKeyText(unit), unit.batch]));
  const { bundleId, source, scheme, cut, references, unmoved } = MANIFEST;
  const records = RECORDS.map(exported);
  const batches = MANIFEST.batches.map(({ file, dependsOn }) => ({ file, dependsOn, records: records.filter(({ unit }) => batchOf.get(unitKeyText(unit)) === file) }));
  const result = await buildManifest({ bundleId, source, scheme, cut, batches, references, unmoved });
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return new Map(result.files);
}
