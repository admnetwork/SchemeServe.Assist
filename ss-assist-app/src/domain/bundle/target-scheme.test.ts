import { describe, expect, it } from "vitest";
import { MANIFEST, OFFSET } from "../../../test/import-plan";
import { column, question, setWithPages } from "../../../test/question-set-builder";
import { TARGET_SCHEME } from "../../../test/target-scheme";
import { addEntry, emptyImportMap, entryOf } from "./import-map";
import { mappingKey } from "./mapping";
import {
  existingTargetEntry,
  existingTargetOf,
  isExistingTarget,
  missingQuestionNames,
  questionNamesOf,
  riskGroupsOf,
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
    expect(targetMode({ manifest: MANIFEST, map: undefined })).toEqual({ map: undefined });
    expect(targetMode({ manifest: MANIFEST, map: addEntry(empty, created) }).existing).toBeUndefined();
  });

  it("adds the existing entry to the map of the plan when the person picked a target scheme", () => {
    const mode = targetMode({ manifest: MANIFEST, map: undefined, scheme: TARGET_SCHEME });
    expect(mode.existing).toEqual({ schemeId: SCHEME_ID, read: true });
    expect(mode.issue).toBeUndefined();
    expect(mode.map && entryOf(mode.map, SCHEME_KEY)).toMatchObject({ how: "matched", target: "existing", targetId: SCHEME_ID });
  });

  it("keeps the existing entry of the map, and blocks until Assist has read that scheme", () => {
    const map = addEntry(empty, existingTargetEntry(MANIFEST, { schemeId: SCHEME_ID, name: "x" }));
    const unread = targetMode({ manifest: MANIFEST, map });
    expect(unread.existing).toEqual({ schemeId: SCHEME_ID, read: false });
    expect(unread.issue).toMatchObject({ id: "import:target-read", blocking: true });
    expect(unread.issue?.reason).toBe(TARGET_TEXT.notRead(SCHEME_ID));
    expect(targetMode({ manifest: MANIFEST, map, scheme: TARGET_SCHEME }).issue).toBeUndefined();
  });

  it("refuses a target scheme that differs from the scheme of the import map", () => {
    const map = addEntry(empty, existingTargetEntry(MANIFEST, { schemeId: 77001, name: "x" }));
    const other = targetMode({ manifest: MANIFEST, map, scheme: TARGET_SCHEME });
    expect(other.issue).toMatchObject({ id: "import:target-scheme", blocking: true });
    expect(other.issue?.reason).toBe(TARGET_TEXT.otherTarget(77001));
    const createdMode = targetMode({ manifest: MANIFEST, map: addEntry(empty, created), scheme: TARGET_SCHEME });
    expect(createdMode.issue).toMatchObject({ id: "import:target-scheme", blocking: true });
    expect(createdMode.issue?.reason).toBe(TARGET_TEXT.createdTarget(88001));
  });
});

describe("the parse of the target reads", () => {
  it("reads the name and the insurers of the scheme record, and refuses a record without them", () => {
    expect(schemeRecordOf({ schemeId: SCHEME_ID, name: "Synth Home Dev", insurers: [1007, 1050] })).toEqual({ name: "Synth Home Dev", insurers: [1007, 1050] });
    expect(schemeRecordOf({ schemeId: SCHEME_ID, name: "Synth Home Dev" })).toBeUndefined();
    expect(schemeRecordOf({ name: 3, insurers: [] })).toBeUndefined();
  });

  it("reads the form names of a question set, as the export reads them for the missing-question signal", () => {
    const set = setWithPages([question("Town", "Text", [column("Code")]), question("Zone")]);
    expect(questionNamesOf(set)).toEqual(["Town", "Town_Code", "Zone"]);
    expect(questionNamesOf({ questionPages: "x" })).toBeUndefined();
  });

  it("keeps each rule of the list with its id, and refuses a list that is not a list", () => {
    expect(targetRulesOf([{ ruleId: 9001, insurerId: 1007 }, { insurerId: 1 }])).toEqual([{ id: 9001, rule: { ruleId: 9001, insurerId: 1007 } }]);
    expect(targetRulesOf({ items: [] })).toBeUndefined();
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
