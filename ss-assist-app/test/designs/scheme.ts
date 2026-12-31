import { buildSchemeBundle, type LookupRead } from "../../src/domain/bundle/scheme";
import { schemeRecord } from "../../src/domain/bundle/scheme-record";
import { DEFAULT_BATCH_LIMITS } from "../../src/domain/bundle/batch";
import { zipBundle } from "../../src/domain/bundle/zip";
import { json, type FetchHandler } from "../fake-fetch";
import { rawRule, validSet } from "../chat-reads";
import { rawRating } from "../scheme-facts";

// The made-up scheme of the E artboards: three insurers, four lookups, six endorsements, and many rules.
// It uses the names of the artboards. No value comes from inputs/.

type Json = Record<string, unknown>;

export const ACCOUNT_ID = 4471;

const insurer = (insurerId: number, name: string, prefix: string) => ({
  insurerId, name, prefix, policyRefPrefix: `${prefix}P`, fullname: `${name} Limited`, regulator: null, tradeDeclaration: null, masterAccountId: ACCOUNT_ID, logoPath: null,
});
export const INSURERS = [insurer(31, "Aldgate Syndicate 4410", "ALD"), insurer(44, "Northgate mutual", "NOR"), insurer(102, "Calder Re", "CAL")];

const LOOKUPS = [[61, "Postcode rating areas"], [64, "Construction factors"], [77, "Flood areas 2024"], [70, "Occupancy loadings"]] as const;
export const COLUMNS = [{ position: 0, name: "Code", dataType: "NVarChar" }, { position: 1, name: "Factor", dataType: "Decimal" }];

function lookup(dataLookupId: number, displayName: string, count = 40): LookupRead {
  return { dataLookupId, displayName, organiseDirectory: null, columns: COLUMNS, rows: Array.from({ length: count }, (_, index) => ({ rowNumber: index + 1, items: [`Z${index + 1}`, "1.05"] })) };
}

const ENDORSEMENTS = [["061A", 31], ["061M", 44], ["084A", 31], ["084M", 44], ["112A", 31], ["112M", 102]] as const;

type Code = readonly [identifier: string, insurerId: number];

const endorsements = (schemeId: number, codes: readonly Code[] = ENDORSEMENTS) =>
  codes.map(([identifier, insurerId], index) => ({
    schemeId, insurerId, title: `Made-up wording ${identifier}`, body: `<p>Made-up text ${identifier}</p>`, type: "Conditions", identifier, endorsementLibId: 2201 + index, orderByField: index, masterAccountId: ACCOUNT_ID,
  }));

const PAGES = ["The property", "Construction", "Occupancy", "Security", "Flood and subsidence", "Covers", "Previous losses", "Declarations"];

function questionSet(schemeId: number, lookups: readonly (readonly [number, string])[] = LOOKUPS): Json {
  const text = JSON.stringify(validSet()).replaceAll('"Contents"', '"Residential let"').replaceAll('"defaultInsurer":5', '"defaultInsurer":31');
  const set = JSON.parse(text) as Json & { questionPages: Json[]; riskGroups: Json[] };
  const [first] = set.questionPages;
  const [question] = first.questions as Json[];
  const pages = PAGES.map((pageTitle, page) => ({
    ...first,
    pageTitle,
    stubTitle: pageTitle,
    questionPageId: `PageHarbour${page}`,
    validators: [],
    questionTriggers: [],
    questions: Array.from({ length: 12 }, (_, index) => ({
      ...question,
      formName: `Harbour${page}_${index}`,
      text: `${pageTitle}, question ${index + 1}`,
      ...(lookups[index * PAGES.length + page] ? { controlType: "DropDown", fileLookup: String(lookups[index * PAGES.length + page][0]) } : {}),
    })),
  }));
  set.questionPages.splice(1, 0, ...pages);
  const group = set.riskGroups[1];
  set.riskGroups.push(...["Student let", "Commercial unit", "Unoccupied"].map((name, index) => ({ ...group, id: 13 + index, name, position: 2 + index, reportName: name })));
  return { ...set, schemeId, masterAccountId: ACCOUNT_ID };
}

// Rule `index` of the scheme. Each one tests a question and includes an endorsement of its insurer.
function rule(schemeId: number, index: number, ruleId: number) {
  const [identifier, insurerId] = ENDORSEMENTS[index % ENDORSEMENTS.length];
  return rawRule(
    ruleId,
    [{ type: "Get Answer", values: { QuestionName: "Harbour2_1" }, testValue: `Made-up use ${index + 1}` }],
    [{ type: "Include Endorsement", values: { EndorsementValue: identifier } }],
    { schemeId, insurerId, priority: index + 1, masterAccountId: ACCOUNT_ID },
  );
}

const rulesOf = (schemeId: number, count: number, unknownTypes: number) =>
  Array.from({ length: count }, (_, index) => {
    const raw = rule(schemeId, index, 48001 + index);
    // The ids of the types are those of the table of dev. Id 900 is in no table.
    const [condition] = raw.conditions;
    const [action] = raw.actions;
    const unknown = index < unknownTypes;
    return {
      ...raw,
      conditions: [{ ...condition, conditionTypeId: 4 }],
      actions: [{ ...action, ...(unknown ? { actionTypeId: 900, actionTypeName: "Add Policy Tag", parameters: [] } : { actionTypeId: 3 }) }],
    };
  });

const scheme = (schemeId: number, name: string) => ({
  schemeId, name, description: "Made-up scheme", lcid: 2057, currencyCode: "GBP", masterAccountId: ACCOUNT_ID, primaryCategoryId: 12, insurers: INSURERS.map(({ insurerId }) => insurerId), colourRef: "", schemeSettings: [{ key: "DaysQuoteValid", value: "30" }],
});

export const page = (items: readonly unknown[]) => ({ skip: 0, size: 100, sortBy: null, sortDirection: 0, totalItemCount: items.length, items });

export const SCHEME_ID = 4821;
export const SCHEME_NAME = "Harbour Property Owners";

// The answers for the open scheme of E01 to E06. It has fewer rules than the 1,063 of the artboard, because the page reads
// each rule by id. With 25 rules in a batch, the plan has the same batch files as the artboard.
// `floodRows` is the row count of the lookup "Flood areas 2024".
export function schemeAnswers({ ruleCount = 126, floodRows = 40 } = {}): Record<string, FetchHandler> {
  const set = questionSet(SCHEME_ID);
  const rules = rulesOf(SCHEME_ID, ruleCount, 0);
  const templates = Array.from({ length: 12 }, (_, index) => ({ documentTemplateId: 501 + index, name: `Made-up template ${index + 1}`, insurerId: 31, schemeId: SCHEME_ID }));
  return {
    "GET /schemes/": () => json(200, page([scheme(SCHEME_ID, SCHEME_NAME)])),
    [`GET /schemes/${SCHEME_ID}`]: () => json(200, scheme(SCHEME_ID, SCHEME_NAME)),
    [`GET /questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, set),
    [`GET /questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, set),
    "GET /insurers/": () => json(200, page(INSURERS)),
    "GET /datalookups/": () => json(200, page(LOOKUPS.map(([dataLookupId, displayName]) => ({ dataLookupId, displayName })))),
    "GET /documenttemplates/": () => json(200, page(templates)),
    "GET /endorsements/": () => json(200, page(endorsements(SCHEME_ID))),
    "GET /ratings/": () => json(200, page([])),
    "GET /rules/": () => json(200, rules),
    ...Object.fromEntries(rules.map((raw) => [`GET /rules/${raw.ruleId}`, () => json(200, raw)])),
    ...Object.fromEntries(LOOKUPS.map(([id, name]) => [`GET /datalookups/${id}`, (url) => {
      const count = id === 77 ? floodRows : 40;
      const { rows, ...rest } = lookup(id, name, count);
      const query = new URL(url).searchParams;
      const skip = Number(query.get("Skip") ?? 0);
      return json(200, { ...rest, rows: rows.slice(skip, skip + Number(query.get("Size") ?? count)), rowCount: count });
    }])),
  };
}

export const BUNDLE_SCHEME = "Harbour Landlord Contents";

// A bundle of the size of a real one: 265 endorsements, 355 rules, 15 lookups, and 34 types.
const LARGE_LOOKUPS = Array.from({ length: 15 }, (_, index) => LOOKUPS.filter(([id]) => id !== 77)[index] ?? ([300 + index, `Made-up table ${index + 1}`] as const));
const LARGE_ENDORSEMENTS = Array.from({ length: 265 }, (_, index): Code => [`${String(index + 1).padStart(3, "0")}Z`, INSURERS[index % 3].insurerId]);

// With `known`, each rule has types of the table of dev, so an import to dev can run.
function largeRules(schemeId: number, known: boolean) {
  return Array.from({ length: 355 }, (_, index) => {
    const [identifier, insurerId] = LARGE_ENDORSEMENTS[index % LARGE_ENDORSEMENTS.length];
    const n = known ? 0 : index % 17;
    const raw = rawRule(
      48001 + index,
      [{ type: n === 0 ? "Get Answer" : `Made-up condition ${n}`, values: { QuestionName: "Harbour2_1" }, testValue: `Made-up use ${index + 1}` }],
      [{ type: n === 0 ? "Include Endorsement" : `Made-up action ${n}`, values: n === 0 ? { EndorsementValue: identifier } : {} }],
      { schemeId, insurerId, priority: index + 1, masterAccountId: ACCOUNT_ID },
    );
    return { ...raw, conditions: [{ ...raw.conditions[0], conditionTypeId: known ? 4 : 700 + n }], actions: [{ ...raw.actions[0], actionTypeId: known ? 3 : 800 + n }] };
  });
}

// Three ratings. The First Premium one has an empty value, which SchemeServe refuses in a post.
const ratingsOf = (schemeId: number) =>
  (["FirstPremium", "Renewal", "Adjustment"] as const).map((recordType, index) => {
    const conditions = [{ name: "Answer", parameter: "Harbour2_1", value: "Made-up use 1" }];
    const actions = [{ name: "SetValue", parameter: "Harbour2_2", value: index === 0 ? "" : "2" }];
    const raw = rawRating(6101 + index, conditions, actions, { schemeId, insurerId: 31, riskGroupId: 0, recordType, isMainRiskGroup: true });
    return { ratingId: 6101 + index, raw };
  });

type BundleOptions = { unknownType?: boolean; large?: boolean; known?: boolean; ratings?: boolean };

// The bundle of E09 to E13, as the export of the product makes it. With `unknownType`, 14 rules use an action type that
// the target does not have. `large` gives the bundle of the size of a real one. `known` gives its rules the
// types of dev. `ratings` adds three ratings.
export async function landlordBundle(options: BundleOptions = {}): Promise<File> {
  return new File([zipBundle(await landlordFiles(options)).slice()], "assist-bundle.zip", { type: "application/zip" });
}

export async function landlordFiles({ unknownType = false, large = false, known = false, ratings = false }: BundleOptions = {}): Promise<Map<string, Uint8Array>> {
  const schemeId = 5120;
  const held = large ? LARGE_LOOKUPS : LOOKUPS.filter(([id]) => id !== 77);
  const set = large ? questionSet(schemeId, held) : questionSet(schemeId);
  // This scheme does not use the flood lookup.
  const without = JSON.parse(JSON.stringify(set).replace(',"fileLookup":"77"', "")) as Json;
  const result = await buildSchemeBundle({
    bundleId: "b-7f3a91c2",
    source: { environment: "live", schemeId, schemeName: BUNDLE_SCHEME, questionSetVersion: "saved", readAt: "2026-11-25T09:24:00Z" },
    scheme: schemeRecord(scheme(schemeId, BUNDLE_SCHEME), INSURERS.map(({ insurerId, name, prefix, policyRefPrefix, fullname, regulator, tradeDeclaration }) => ({ sourceId: insurerId, name, prefix, policyRefPrefix, fullname, regulator, tradeDeclaration }))),
    kinds: ["question-set", "rules", "endorsements", "lookups", ...(ratings ? (["ratings"] as const) : [])],
    ...(ratings ? { ratings: ratingsOf(schemeId) } : {}),
    set: without,
    riskGroups: ["Residential let", "Student let", "Commercial unit"],
    rules: (large ? largeRules(schemeId, known) : rulesOf(schemeId, 320, unknownType ? 14 : 0)).map((raw) => ({ ruleId: raw.ruleId, insurerId: raw.insurerId as unknown as number, raw })),
    endorsements: endorsements(schemeId, large ? LARGE_ENDORSEMENTS : ENDORSEMENTS),
    lookups: new Map(held.map(([id, name]) => [id, lookup(id, name)])),
    lookupNames: new Map(held),
    templates: [],
    limits: { ...DEFAULT_BATCH_LIMITS, maxRules: 120 },
  });
  if (!result.ok) throw new Error(`The made-up bundle has problems: ${result.reason} ${JSON.stringify(result.problems)}`);
  return new Map(result.files);
}
