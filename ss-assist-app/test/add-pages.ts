import { buildImportPlan, NO_EDITS, planUnitKey, type ImportEdits, type ImportPlan } from "../src/domain/bundle/import-plan";
import type { ImportMap } from "../src/domain/bundle/import-map";
import { buildMappings, reviewMappings, type MappingChoice, type MappingReview } from "../src/domain/bundle/mapping";
import type { TargetScheme } from "../src/domain/bundle/target-scheme";
import type { BundleRecord, Manifest, ManifestUnit } from "../src/domain/bundle/types";
import { COLUMNS, OFFSET, TARGET } from "./import-plan";
import { TARGET_SCHEME, TARGET_SCHEME_ID } from "./target-scheme";

// A synthetic bundle and an existing target scheme for slice 10 Task 18, "Add pages to an existing scheme". No value
// comes from inputs/. Every target id differs from its source id by OFFSET, so that a leaked source id fails a test.
// The target has pages PageA and PageB. The bundle has PageFirst, PageA, PageNew1, PageB, and PageNew2, in that order.
// PageNew2 holds question Limit, which the target set has on PageB.

type Json = Record<string, unknown>;

export function question(formName: string, extra: Json = {}): Json {
  return {
    formName,
    controlType: "Text",
    group: "Standard",
    text: formName,
    required: false,
    resetIfHidden: false,
    showOnFirstPremiumQuote: true,
    showOnMtaQuote: true,
    showOnRenewalQuote: true,
    cancellationCalculation: "None",
    terms: [],
    charges: [],
    modifiers: [],
    columns: [],
    ...extra,
  };
}

export function page(questionPageId: string, questions: Json[], extra: Json = {}): Json {
  return {
    questionPageId,
    pageTitle: questionPageId,
    stubTitle: null,
    questions,
    validators: [],
    questionTriggers: [],
    showOnFirstPremiumQuote: true,
    showOnMtaQuote: true,
    showOnRenewalQuote: true,
    isPostQuote: false,
    isCalculationPage: false,
    isUnwritingPage: false,
    ...extra,
  };
}

const rule = (testQuestionName: string, extra: Json = {}): Json => ({
  testQuestionName,
  warningText: null,
  testValue: "Yes",
  testParameter: null,
  testParameterColumnIndex: 0,
  testType: "Equals",
  testValueType: "Text",
  actionType: "And",
  ...extra,
});

const riskGroup = (id: number, name: string): Json => ({
  id,
  name,
  position: 0,
  colour: null,
  defaultInsurer: 0,
  reportName: null,
  isAddOn: false,
  reportName_Active: false,
  reportName_AsTotal: false,
  modifiers: [],
});

// The target set: PageA with Town and Roof, PageB with Limit. One page trigger shows PageB.
export const TARGET_PAGE_A = page("PageA", [question("Town"), question("Roof")]);
export const TARGET_PAGE_B = page("PageB", [question("Limit")]);
export const TARGET_TRIGGER = { pageName: "PageB", action: "Show", rules: [rule("Town")] };

export const SAVED_SET: Json = {
  schemeId: TARGET_SCHEME_ID,
  questionSetId: 77,
  masterAccountId: 4471,
  questionPages: [TARGET_PAGE_A, TARGET_PAGE_B],
  pageTriggers: [TARGET_TRIGGER],
  riskGroups: [riskGroup(10 + OFFSET, "Main"), riskGroup(11 + OFFSET, "Buildings")],
};

// The published set equals the saved set, apart from its id.
export const PUBLISHED_SET: Json = { ...structuredClone(SAVED_SET), questionSetId: 76 };

export const TARGET_WITH_SETS: TargetScheme = {
  ...TARGET_SCHEME,
  published: ["Town", "Roof", "Limit"],
  saved: ["Town", "Roof", "Limit"],
  ratingNames: ["Town", "Roof", "Limit"],
  riskGroups: [
    { id: 10 + OFFSET, name: "Main" },
    { id: 11 + OFFSET, name: "Buildings" },
  ],
  sets: { saved: SAVED_SET, published: PUBLISHED_SET },
};

// The bundle pages. PageNew1 has Flood, with lookup 3 and risk group Buildings, and a question trigger that tests Town
// on the target. PageNew2 has Limit, which the target has, and Excess. Its validator tests Limit.
export const BUNDLE_PAGE_FIRST = page("PageFirst", [question("Start")]);
export const BUNDLE_PAGE_A = page("PageA", [question("Town"), question("Roof"), question("Other")]);
export const BUNDLE_PAGE_NEW1 = page("PageNew1", [question("Flood", { fileLookup: "3", riskGroup: "Buildings" })], {
  questionTriggers: [{ targetQuestion: "Flood", action: "Show", rules: [rule("Town")] }],
});
export const BUNDLE_PAGE_B = page("PageB", [question("Limit")]);
export const BUNDLE_PAGE_NEW2 = page("PageNew2", [question("Limit"), question("Excess")], {
  validators: [{ rules: [rule("Limit")] }],
});

export const pageRecord = (body: Json, sourceIds: BundleRecord["sourceIds"] = []): BundleRecord => ({ unit: { kind: "page", sourceId: String(body.questionPageId) }, sourceIds, body });

export const PAGE_RECORDS: BundleRecord[] = [
  pageRecord(BUNDLE_PAGE_FIRST),
  pageRecord(BUNDLE_PAGE_A),
  pageRecord(BUNDLE_PAGE_NEW1, [{ path: "questions.0.fileLookup", idKind: "lookup", sourceId: 3, match: "3", at: 0 }]),
  pageRecord(BUNDLE_PAGE_B),
  pageRecord(BUNDLE_PAGE_NEW2),
];

// The settings unit: a page trigger of PageNew2 that tests Limit and names lookup 3, and a page trigger of PageA, which
// the target has. Only the first goes in the save body.
export const SETTINGS_RECORD: BundleRecord = {
  unit: { kind: "question-set", sourceId: 900 },
  sourceIds: [
    { path: "questionSetId", idKind: "question-set", sourceId: 900 },
    { path: "pageTriggers.0.rules.0.testValue", idKind: "lookup", sourceId: 3, match: "DATALOOKUP_ID_3", at: 0 },
    { path: "riskGroups.0.id", idKind: "risk-group", sourceId: 11, name: "Buildings" },
  ],
  body: {
    pageTriggers: [
      { pageName: "PageNew2", action: "Show", rules: [rule("Limit", { testValue: "DATALOOKUP_ID_3" })] },
      { pageName: "PageA", action: "Show", rules: [rule("Start")] },
    ],
    riskGroups: [{ name: "Buildings" }],
  },
};

// Rule 60 under insurer 7 tests Limit (the question of PageNew2) and Flood (the question of PageNew1).
export const RULE_60: BundleRecord = {
  unit: { kind: "rule", sourceId: 60 },
  sourceIds: [
    { path: "ruleId", idKind: "rule", sourceId: 60 },
    { path: "insurerId", idKind: "insurer", sourceId: 7 },
    { path: "conditions.0.conditionTypeId", idKind: "condition-type", sourceId: 4, name: "Get Answer" },
  ],
  body: {
    insurerId: 7,
    priority: 5,
    conditions: [{ conditionTypeId: 4, parameters: [{ name: "QuestionName", value: "Limit" }, { name: "QuestionName2", value: "Flood" }] }],
    actions: [],
  },
};

export const ADD_RECORDS: BundleRecord[] = [SETTINGS_RECORD, ...PAGE_RECORDS, RULE_60];

const UNITS: ManifestUnit[] = [
  { kind: "question-set", sourceId: 900, batch: "question-set-1.json" },
  ...PAGE_RECORDS.map((record): ManifestUnit => ({ kind: "page", sourceId: record.unit.sourceId, batch: "question-set-1.json" })),
  { kind: "rule", sourceId: 60, batch: "rules-1.json" },
];

export const ADD_MANIFEST: Manifest = {
  format: { name: "schemeserve-assist-bundle", version: 1 },
  bundleId: "b-pages-1",
  source: { environment: "labs", schemeId: 501, schemeName: "Synth Home", questionSetVersion: "saved", readAt: "2026-12-21T10:00:00Z" },
  scheme: {
    primaryCategory: { sourceId: 4, name: "Synth Category" },
    insurers: [{ sourceId: 7, name: "Synth Insurer", prefix: "SYN", policyRefPrefix: "SYNP", fullname: "Synth Insurer Limited", regulator: null, tradeDeclaration: null }],
  },
  cut: { kinds: ["question-set", "rules"], riskGroups: [], insurers: [] },
  units: UNITS,
  batches: [
    { file: "question-set-1.json", kinds: [], unitCount: 6, bytes: 1, sha256: "a".repeat(64), dependsOn: [] },
    { file: "rules-1.json", kinds: [], unitCount: 1, bytes: 1, sha256: "b".repeat(64), dependsOn: [] },
  ],
  references: [
    { kind: "insurer", sourceId: 7, name: "Synth Insurer", held: true },
    { kind: "lookup", sourceId: 3, name: "Synth Postcodes", held: false, lookup: { columns: COLUMNS, rowCount: 1 } },
    { kind: "risk-group", sourceId: 11, name: "Buildings", held: true },
    { kind: "condition-type", sourceId: 4, name: "Get Answer", held: false },
  ],
  unmoved: [],
};

export const PAGE_KEY = (id: string) => planUnitKey({ kind: "page", sourceId: id });
export const RULE_60_KEY = planUnitKey({ kind: "rule", sourceId: 60 });

export type AddPlanInput = { records?: BundleRecord[]; edits?: Partial<ImportEdits>; scheme?: TargetScheme; map?: ImportMap; choices?: [string, MappingChoice][]; manifest?: Manifest };

export function addReview(records: BundleRecord[] = ADD_RECORDS, choices: [string, MappingChoice][] = [], manifest: Manifest = ADD_MANIFEST): MappingReview {
  return reviewMappings(buildMappings(manifest, records, TARGET), new Map(choices), TARGET);
}

// The plan of the bundle into the existing target scheme.
export function addPlan({ records = ADD_RECORDS, edits = {}, scheme = TARGET_WITH_SETS, map, choices = [], manifest = ADD_MANIFEST }: AddPlanInput = {}): ImportPlan {
  return buildImportPlan({
    manifest,
    records,
    review: addReview(records, choices, manifest),
    environment: "dev",
    targetInsurers: TARGET.insurers,
    settingsReadable: true,
    edits: { ...NO_EDITS, ...edits },
    targetScheme: scheme,
    ...(map ? { map } : {}),
  });
}
