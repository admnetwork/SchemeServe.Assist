import { describe, expect, it } from "vitest";
import { MANIFEST, OFFSET } from "../../../test/import-plan";
import { column, question, setWithPages, validSet } from "../../../test/question-set-builder";
import { TARGET_SCHEME } from "../../../test/target-scheme";
import { addEntry, emptyImportMap, entryOf } from "./import-map";
import { mappingKey } from "./mapping";
import {
  existingTargetEntry,
  existingNeedsOf,
  existingTargetOf,
  isExistingTarget,
  missingQuestionNames,
  questionNamesOf,
  riskGroupsOf,
  ratingNamesOf,
  ratingsAccountReason,
  schemeRecordOf,
  TARGET_TEXT,
  targetEndorsementsOf,
  targetMode,
  targetRulesOf,
  targetTemplatesOf,
  testedQuestionNames,
  withExistingTarget,
} from "./target-scheme";

// Slice 10 Task 4: the target scheme of an import into an existing scheme. Every value here is synthetic. Every target
// id differs from its source id by OFFSET, so that a leaked source id fails a test.

const SCHEME_ID = 501 + OFFSET;
const SCHEME_KEY = mappingKey("scheme", MANIFEST.source.schemeId);


const created = { key: SCHEME_KEY, idKind: "scheme" as const, sourceId: 501, name: "Synth Home", targetId: 88001, how: "created" as const };

describe("the existing-target mark of the import map", () => {
  it("builds the map entry of the source scheme as matched, with target existing and the target id", () => {
    expect(existingTargetEntry(MANIFEST, { schemeId: SCHEME_ID, name: "Synth Home Dev" })).toEqual({
      key: SCHEME_KEY,
      idKind: "scheme",
      sourceId: 501,
      name: "Synth Home Dev",
      targetId: SCHEME_ID,
      how: "matched",
      target: "existing",
    });
  });

  it("is an existing target only for a matched scheme entry with target existing", () => {
    const entry = existingTargetEntry(MANIFEST, { schemeId: SCHEME_ID, name: "x" });
    expect(isExistingTarget(entry)).toBe(true);
    expect(isExistingTarget({ ...entry, target: undefined })).toBe(false);
    expect(isExistingTarget({ ...entry, how: "created" })).toBe(false);
    expect(isExistingTarget(undefined)).toBe(false);
  });

  it("gives the existing target that the import map records for the bundle, and nothing for another bundle", () => {
    const map = addEntry(emptyImportMap(MANIFEST.bundleId, "dev"), existingTargetEntry(MANIFEST, { schemeId: SCHEME_ID, name: "x" }));
    expect(existingTargetOf(MANIFEST, map)?.targetId).toBe(SCHEME_ID);
    expect(existingTargetOf(MANIFEST, { ...map, bundleId: "b-other" })).toBeUndefined();
    expect(existingTargetOf(MANIFEST, addEntry(emptyImportMap(MANIFEST.bundleId, "dev"), created))).toBeUndefined();
  });

  it("adds the entry to a map with no scheme, keeps a map with the same entry, and refuses a map with another scheme", () => {
    const empty = emptyImportMap(MANIFEST.bundleId, "dev");
    const added = withExistingTarget(empty, MANIFEST, { schemeId: SCHEME_ID, name: "x" });
    expect(added && entryOf(added, SCHEME_KEY)?.target).toBe("existing");
    expect(added && withExistingTarget(added, MANIFEST, { schemeId: SCHEME_ID, name: "x" })).toBe(added);
    expect(withExistingTarget(addEntry(empty, created), MANIFEST, { schemeId: SCHEME_ID, name: "x" })).toBeUndefined();
  });
});

describe("targetMode", () => {
  const empty = emptyImportMap(MANIFEST.bundleId, "dev");

  it("is the slice 7 path with no target read and no existing entry in the map", () => {
    expect(targetMode({ manifest: MANIFEST, environment: "dev", map: undefined })).toEqual({ map: undefined });
    expect(targetMode({ manifest: MANIFEST, environment: "dev", map: addEntry(empty, created) }).existing).toBeUndefined();
  });

  it("adds the existing entry to the map of the plan when the person picked a target scheme", () => {
    const mode = targetMode({ manifest: MANIFEST, environment: "dev", map: undefined, scheme: TARGET_SCHEME });
    expect(mode.existing).toEqual({ schemeId: SCHEME_ID, read: true });
    expect(mode.issue).toBeUndefined();
    expect(mode.map && entryOf(mode.map, SCHEME_KEY)).toMatchObject({ how: "matched", target: "existing", targetId: SCHEME_ID });
  });

  it("keeps the existing entry of the map, and blocks until Assist has read that scheme", () => {
    const map = addEntry(empty, existingTargetEntry(MANIFEST, { schemeId: SCHEME_ID, name: "x" }));
    const unread = targetMode({ manifest: MANIFEST, environment: "dev", map });
    expect(unread.existing).toEqual({ schemeId: SCHEME_ID, read: false });
    expect(unread.issue).toMatchObject({ id: "import:target-read", blocking: true });
    expect(unread.issue?.reason).toBe(TARGET_TEXT.notRead(SCHEME_ID));
    expect(targetMode({ manifest: MANIFEST, environment: "dev", map, scheme: TARGET_SCHEME }).issue).toBeUndefined();
  });

  it("refuses a target scheme that differs from the scheme of the import map", () => {
    const map = addEntry(empty, existingTargetEntry(MANIFEST, { schemeId: 77001, name: "x" }));
    const other = targetMode({ manifest: MANIFEST, environment: "dev", map, scheme: TARGET_SCHEME });
    expect(other.issue).toMatchObject({ id: "import:target-scheme", blocking: true });
    expect(other.issue?.reason).toBe(TARGET_TEXT.otherTarget(77001));
    const createdMode = targetMode({ manifest: MANIFEST, environment: "dev", map: addEntry(empty, created), scheme: TARGET_SCHEME });
    expect(createdMode.issue).toMatchObject({ id: "import:target-scheme", blocking: true });
    expect(createdMode.issue?.reason).toBe(TARGET_TEXT.createdTarget(88001));
  });
});

describe("the parse of the target reads", () => {
  it("reads the name and the insurers of the scheme record, and refuses a record without them", () => {
    expect(schemeRecordOf({ schemeId: SCHEME_ID, name: "Synth Home Dev", insurers: [1007, 1050] }, SCHEME_ID)).toEqual({ name: "Synth Home Dev", insurers: [1007, 1050], masterAccountId: null, sharedToMasterAccountId: null });
    expect(schemeRecordOf({ schemeId: SCHEME_ID, name: "Synth Home Dev" }, SCHEME_ID)).toBeUndefined();
    expect(schemeRecordOf({ schemeId: SCHEME_ID, name: 3, insurers: [] }, SCHEME_ID)).toBeUndefined();
  });

  it("refuses a scheme record of another scheme than the one that Assist asked for", () => {
    expect(schemeRecordOf({ schemeId: SCHEME_ID + 1, name: "Synth Home Dev", insurers: [1007] }, SCHEME_ID)).toBeUndefined();
    expect(schemeRecordOf({ name: "Synth Home Dev", insurers: [1007] }, SCHEME_ID)).toBeUndefined();
  });

  it("reads the form names of a question set, as the export reads them for the missing-question signal", () => {
    const set = setWithPages([question("Town", "Text", [column("Code")]), question("Zone")]);
    expect(questionNamesOf(set)).toEqual(["Town", "Town_Code", "Zone"]);
    expect(questionNamesOf({ questionPages: "x" })).toBeUndefined();
  });

  it("keeps each rule of the list with its id, and refuses a list that is not a list", () => {
    expect(targetRulesOf([{ ruleId: 9001, insurerId: 1007 }])).toEqual([{ id: 9001, rule: { ruleId: 9001, insurerId: 1007 } }]);
    expect(targetRulesOf({ items: [] })).toBeUndefined();
  });

  it("refuses the whole rule list when one rule has no id, so that no rule is dropped without a word", () => {
    expect(targetRulesOf([{ ruleId: 9001, insurerId: 1007 }, { insurerId: 1 }])).toBeUndefined();
    expect(targetRulesOf([{ ruleId: "9002" }])).toBeUndefined();
  });

  it("keeps the id, identifier, insurer, title, body, and type of each endorsement", () => {
    expect(targetEndorsementsOf([{ endorsementLibId: 2001, identifier: "END1", insurerId: 1007, title: "Flood", body: "<p>x</p>", type: "Conditions", schemeId: SCHEME_ID }])).toEqual([
      { id: 2001, identifier: "END1", insurerId: 1007, title: "Flood", body: "<p>x</p>", type: "Conditions" },
    ]);
    expect(targetEndorsementsOf([{ endorsementLibId: 2001 }])).toBeUndefined();
  });

  it("keeps the id, name, and insurer of each template, and the id and name of each risk group", () => {
    expect(targetTemplatesOf([{ documentTemplateId: 3001, name: "Schedule", insurerId: 1007 }])).toEqual([{ id: 3001, name: "Schedule", insurerId: 1007 }]);
    expect(riskGroupsOf([{ riskGroupId: 1011, schemeId: SCHEME_ID, name: "Buildings", defaultInsurer: 0 }])).toEqual([{ id: 1011, name: "Buildings" }]);
  });
});

describe("the question names that a rule tests", () => {
  const body = {
    conditions: [{ parameters: [{ name: "QuestionName", value: "Town" }, { name: "QuestionName2", value: "Roof" }, { name: "TestValue", value: "Zone" }] }],
    actions: [{ parameters: [{ name: "QuestionName", value: "Town" }, { name: "QuestionName", value: "" }] }],
  };

  it("reads the QuestionName parameters only, once each, in order", () => {
    expect(testedQuestionNames(body)).toEqual(["Town", "Roof"]);
    expect(testedQuestionNames(null)).toEqual([]);
  });

  it("gives each tested name that the published set does not have, and every tested name when the scheme has no published set", () => {
    expect(missingQuestionNames(body, ["Town", "Zone"])).toEqual(["Roof"]);
    expect(missingQuestionNames(body, null)).toEqual(["Town", "Roof"]);
  });
});

describe("existingNeedsOf", () => {
  const key7 = mappingKey("insurer", 7);
  const key9 = mappingKey("insurer", 9);
  const key0 = mappingKey("insurer", 0);
  const targets = new Map<string, number | undefined>([[key7, 7 + OFFSET], [key9, 50 + OFFSET], [key0, 0]]);
  const input = {
    schemeId: SCHEME_ID,
    schemeInsurers: [7 + OFFSET],
    published: ["Town"],
    insurerTarget: (key: string) => targets.get(key),
    mappingOf: (key: string) => (key === key9 ? { sourceId: 9, name: "Calder Re", state: "matched" as const, target: { id: 50 + OFFSET, name: "Other Re" } } : undefined),
  };
  const body = { conditions: [{ parameters: [{ name: "QuestionName", value: "Town" }, { name: "QuestionName2", value: "Roof" }] }] };

  it("gives each insurer of a rule that is not on the scheme, and each tested name that the published set does not have", () => {
    const needs = existingNeedsOf({ kind: "rule", insurers: [key9], otherInsurers: [{ key: key7 }, { key: key0 }] }, body, input);
    expect(needs.map(({ key }) => key)).toEqual([key9, mappingKey("question", null, "Roof")]);
    expect(needs[0]).toMatchObject({ idKind: "insurer", sourceId: 9, name: "Calder Re", open: true, reason: TARGET_TEXT.notSchemeInsurer(SCHEME_ID) });
    expect(needs[1]).toMatchObject({ idKind: "question", name: "Roof", open: true, reason: TARGET_TEXT.notInPublished });
  });

  it("does not ask an endorsement or a template for an insurer of the scheme: Core does not check it on create", () => {
    expect(existingNeedsOf({ kind: "endorsement", insurers: [key9], otherInsurers: [] }, {}, input)).toEqual([]);
    expect(existingNeedsOf({ kind: "template", insurers: [key9], otherInsurers: [] }, {}, input)).toEqual([]);
  });

  it("names the risk group that is not mapped yet", () => {
    expect(TARGET_TEXT.riskGroupNotMapped("Buildings")).toContain("Buildings");
  });
});

// Slice 12 Task 6, review C1: Core lists the ratings only of the schemes that the master account of the user owns
// (RatingsApi/DAL/RatingsDb.cs:92). So Assist can see the live ratings of a scheme only when the user's account owns it
// and the scheme is not shared. Each unknown value fails closed.
describe("ratingsAccountReason", () => {
  const record = (fields: Record<string, unknown>) => {
    const read = schemeRecordOf({ schemeId: SCHEME_ID, name: "Synth Home Dev", insurers: [1007], ...fields }, SCHEME_ID);
    if (!read) throw new Error("expected a scheme record");
    return read;
  };

  it("keeps the owner account and the account that the scheme is shared to", () => {
    expect(record({ masterAccountId: 7, isSharedScheme: true, sharedToMasterAccountId: 9 })).toMatchObject({ masterAccountId: 7, sharedToMasterAccountId: 9 });
    expect(record({ masterAccountId: 7, isSharedScheme: false, sharedToMasterAccountId: null })).toMatchObject({ masterAccountId: 7, sharedToMasterAccountId: null });
  });

  it("gives no reason when the account of the user owns the scheme", () => {
    expect(ratingsAccountReason(record({ masterAccountId: 7, isSharedScheme: false }), 7, SCHEME_ID)).toBeUndefined();
  });

  // Review R1: IsSharedScheme is a column of the scheme (SchemesApi/DAL/SchemesDb.cs:179, :230), so the owner of a
  // scheme that it shares out sees it true. The ratings list of the owner is complete (RatingsApi/DAL/RatingsDb.cs:92).
  it("gives no reason to the owner of a scheme that it shares out", () => {
    expect(ratingsAccountReason(record({ masterAccountId: 7, isSharedScheme: true, sharedToMasterAccountId: 9 }), 7, SCHEME_ID)).toBeUndefined();
  });

  it.each([
    ["another account owns the scheme", { masterAccountId: 8 }, 7, TARGET_TEXT.otherAccount(SCHEME_ID)],
    ["the account of the user receives a share of the scheme", { masterAccountId: 8, isSharedScheme: true, sharedToMasterAccountId: 7 }, 7, TARGET_TEXT.otherAccount(SCHEME_ID)],
    ["the record has no owner account", {}, 7, TARGET_TEXT.otherAccount(SCHEME_ID)],
    ["the session has no account", { masterAccountId: 7 }, undefined, TARGET_TEXT.otherAccount(SCHEME_ID)],
    ["the scheme is shared to the account of the user", { masterAccountId: 7, sharedToMasterAccountId: 7 }, 7, TARGET_TEXT.sharedScheme(SCHEME_ID)],
  ])("gives a reason when %s", (_case, fields, accountId, reason) => {
    expect(ratingsAccountReason(record(fields), accountId, SCHEME_ID)).toBe(reason);
  });
});

describe("ratingNamesOf", () => {
  // Core adds "<question>_<child>" with string interpolation, so a null form name gives an empty part
  // (RatingsApi/BLL/RatingsService.cs:90-105). A null name alone matches no parameter.
  it("gives the names that Core makes when a form name is null", () => {
    const base = validSet();
    const stock = base.questionPages[0].questions[2];
    const nameless = { ...question(null, "Text", [column("Code")]), charges: [{ ...stock.charges[0], formName: "Excess" }], modifiers: [] };
    const town = { ...question("Town", "Text", [column(null)]), charges: [], modifiers: [{ ...stock.modifiers[0], formName: null }] };
    const set = { ...setWithPages([nameless, town]), riskGroups: [{ ...base.riskGroups[0], id: 11, modifiers: [{ ...base.riskGroups[0].modifiers[0], formName: null }] }] };
    expect(ratingNamesOf(set)).toEqual(["_Code", "_Excess", "Town", "Town_", "Town_", "Basic_11", "Net_11", "Commission_11", "CommissionFromInsurer_11"]);
  });
});
