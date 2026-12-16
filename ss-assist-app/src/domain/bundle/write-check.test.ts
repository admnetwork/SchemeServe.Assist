import { describe, expect, it } from "vitest";
import { BUILT_SCHEME, builtBundle, REFERENCE_SCHEME_ID } from "../../../test/built-bundle";
import { MANIFEST, OFFSET, RECORDS } from "../../../test/import-plan";
import { addEntry, emptyImportMap } from "./import-map";
import { mappingKey } from "./mapping";
import { checkWriteBody, sourceIdIndex } from "./write-check";

// Slice 7 Task 10: rule 4 of "Id switching, for every task". Every target id differs from its source id by OFFSET.

const index = sourceIdIndex(MANIFEST, RECORDS);
const map = emptyImportMap(MANIFEST.bundleId, "dev");
const endorsement = RECORDS.find(({ unit }) => unit.kind === "endorsement" && unit.sourceId === 21);
if (!endorsement) throw new Error("no endorsement 21");

describe("checkWriteBody", () => {
  it("passes a scheme body with target ids and the same primary category", () => {
    const body = { name: "Synth Home", primaryCategoryId: 4, insurers: [7 + OFFSET, 9 + OFFSET], colourRef: "" };
    expect(checkWriteBody(body, { index, map })).toEqual([]);
  });

  it("refuses a source insurer id in the insurer list", () => {
    const refused = checkWriteBody({ name: "x", primaryCategoryId: 4, insurers: [7 + OFFSET, 9] }, { index, map });
    expect(refused).toEqual([{ path: "insurers.1", idKind: "insurer", value: "9", name: "Calder Re" }]);
  });

  it("passes a source id when the import map says that the target id is equal", () => {
    const equal = addEntry(map, { key: mappingKey("insurer", 9), idKind: "insurer", sourceId: 9, name: "Calder Re", targetId: 9, how: "matched" });
    expect(checkWriteBody({ insurers: [9] }, { index, map: equal })).toEqual([]);
  });

  it("refuses a source scheme id in an endorsement body, by the slot of its record", () => {
    const body = { schemeId: 501, insurerId: 7 + OFFSET, identifier: "END1" };
    const refused = checkWriteBody(body, { index, map, record: endorsement });
    expect(refused.map(({ path, idKind }) => `${idKind} ${path}`)).toContain("scheme schemeId");
    expect(checkWriteBody({ ...body, schemeId: 501 + OFFSET }, { index, map, record: endorsement })).toEqual([]);
  });

  it("keeps insurer 0, which means any insurer", () => {
    expect(checkWriteBody({ schemeId: 501 + OFFSET, insurerId: 0 }, { index, map })).toEqual([]);
  });

  it("refuses a source lookup id in a DATALOOKUP_ID_ token of a text", () => {
    const refused = checkWriteBody({ body: "See DATALOOKUP_ID_3 for the list." }, { index, map });
    expect(refused).toEqual([{ path: "body", idKind: "lookup", value: "3", name: "Synth Postcodes" }]);
    expect(checkWriteBody({ body: `See DATALOOKUP_ID_${3 + OFFSET}.` }, { index, map })).toEqual([]);
  });

  it("refuses a source id under an id key that it does not know, and a field that Core sets", () => {
    expect(checkWriteBody({ ownerId: 501 }, { index, map }).map(({ path }) => path)).toEqual(["ownerId"]);
    const refused = checkWriteBody({ name: "x", schemeId: 77, accountId: 4471 }, { index, map, forbidden: ["schemeId", "accountId"] });
    expect(refused.map(({ path }) => path)).toEqual(["schemeId", "accountId"]);
  });

  it("does not read numbers in row data or in other fields as ids", () => {
    const body = { displayName: "Synth Rates", columns: [{ position: 0, name: "Code", dataType: "nvarchar" }], rows: [{ rowNumber: 7, items: ["9", "501"] }] };
    expect(checkWriteBody(body, { index, map })).toEqual([]);
  });

  it("allows a value under an unknown id key as a target id only for an entry of the same kind (review O2)", () => {
    // Lookup 3 maps to 501, which is also the source scheme id. 501 under an unknown key is still a scheme collision.
    const lookupTo501 = addEntry(map, { key: mappingKey("lookup", 3), idKind: "lookup", sourceId: 3, name: "Synth Postcodes", targetId: 501, how: "matched" });
    expect(checkWriteBody({ ownerId: 501 }, { index, map: lookupTo501 }).map(({ idKind }) => idKind)).toEqual(["scheme"]);
    const schemeTo501 = addEntry(map, { key: mappingKey("scheme", 77), idKind: "scheme", sourceId: 77, name: "Other", targetId: 501, how: "created" });
    expect(checkWriteBody({ ownerId: 501 }, { index, map: schemeTo501 })).toEqual([]);
  });

  it("names the source item of a collision (review O3)", () => {
    const [refusal] = checkWriteBody({ insurerId: 9 }, { index, map });
    expect(refusal).toEqual({ path: "insurerId", idKind: "insurer", value: "9", name: "Calder Re" });
  });

  it("reads a bare id key as an id key (review N2)", () => {
    expect(checkWriteBody({ id: 501 }, { index, map }).map(({ path }) => path)).toEqual(["id"]);
  });

  it("refuses a source risk-group id inside text by the text slot of its record, and in a RISKGROUP_ID_ token (review R2)", () => {
    const rule = {
      unit: { kind: "rule" as const, sourceId: 49 },
      sourceIds: [{ path: "actions.0.parameters.0.value", idKind: "risk-group" as const, sourceId: 11, match: "Commission_11", at: 0 }],
      body: { actions: [{ actionTypeId: 9, parameters: [{ name: "Formula", value: "Commission_11" }] }] },
    };
    const refused = checkWriteBody(rule.body, { index, map, record: rule });
    expect(refused).toEqual([{ path: "actions.0.parameters.0.value", idKind: "risk-group", value: "11", name: "Buildings" }]);
    const sent = { actions: [{ actionTypeId: 9, parameters: [{ name: "Formula", value: `Commission_${11 + OFFSET}` }] }] };
    expect(checkWriteBody(sent, { index, map, record: rule })).toEqual([]);
    expect(checkWriteBody({ formula: "RISKGROUP_ID_11_MinCommission" }, { index, map }).map(({ idKind, value }) => `${idKind} ${value}`)).toEqual(["risk-group 11"]);
  });
});

// Slice 11 Task 9: the scheme id of the reference bundle is a source id of a built bundle, also when no slot holds it.
describe("checkWriteBody: a built bundle", () => {
  it("refuses the scheme id of the reference bundle in a write body", async () => {
    const { manifest } = await builtBundle();
    const context = { index: sourceIdIndex({ ...manifest, units: [] }, []), map: emptyImportMap(manifest.bundleId, "dev") };
    expect(checkWriteBody({ schemeId: REFERENCE_SCHEME_ID }, context)).toEqual([{ path: "schemeId", idKind: "scheme", value: String(REFERENCE_SCHEME_ID), name: BUILT_SCHEME }]);
    expect(checkWriteBody({ schemeId: REFERENCE_SCHEME_ID + OFFSET }, context)).toEqual([]);
  });
});
