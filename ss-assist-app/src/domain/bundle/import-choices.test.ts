import { describe, expect, it } from "vitest";
import { fakeStorage } from "../../../test/fake-fetch";
import { keyOf, MAPPINGS, OFFSET, TARGET } from "../../../test/import-plan";
import {
  fitImportChoices,
  forgetImportChoices,
  importChoicesStorageKey,
  importComplete,
  loadImportChoices,
  questionNamesFit,
  saveImportChoices,
  type KeptChoices,
} from "./import-choices";
import { addDoneBatch, emptyImportMap, withTotal } from "./import-map";
import { NO_EDITS, planUnitKey } from "./import-plan";
import { indexStripKey } from "./rating-strip";
import type { MappingChoice } from "./mapping";

// Slice 2a Task 13: the mapping choices and the edits of an import stay in browser storage until the import closes or
// completes. Every value here is synthetic.

const INSURER_9 = keyOf("insurer", 9);
const INSURER_7 = keyOf("insurer", 7);
const LOOKUP_14 = keyOf("lookup", 14);

function kept(choices: [string, MappingChoice][], edits = NO_EDITS): KeptChoices {
  return { choices: new Map(choices), edits };
}

describe("the kept choices of an import", () => {
  it("saves under the environment and the bundle id, and loads them again for the same bundle only", () => {
    const storage = fakeStorage();
    const edits = { ...NO_EDITS, schemeName: "Synth Home 2027", leftOutUnits: [planUnitKey({ kind: "rule", sourceId: 45 })] };
    const given = kept([[INSURER_7, { kind: "use", target: { id: 50 + OFFSET, name: "Other Re" } }]], edits);
    expect(saveImportChoices(storage, "b-1", "dev", given)).toBe(true);
    expect(importChoicesStorageKey("b-1", "dev")).toBe("assist.import-choices.dev.b-1");
    expect(storage.writes).toEqual(["assist.import-choices.dev.b-1"]);
    expect(loadImportChoices(storage, "b-1", "dev")).toEqual(given);
    expect(loadImportChoices(storage, "b-1", "labs")).toBeUndefined();
    expect(loadImportChoices(storage, "b-2", "dev")).toBeUndefined();
  });

  it("keeps an insurer create with the fields that the person changed", () => {
    const storage = fakeStorage();
    const insurer = { name: "Calder Re", prefix: "CR", policyRefPrefix: "CRP", fullname: "Calder Re Ltd", regulator: null, tradeDeclaration: null };
    const given = kept([[INSURER_9, { kind: "create", insurer }], [LOOKUP_14, { kind: "create", empty: true }]]);
    saveImportChoices(storage, "b-1", "dev", given);
    expect(loadImportChoices(storage, "b-1", "dev")).toEqual(given);
  });

  it("writes only ids, names, and scheme configuration: extra fields of a target item do not go to storage", () => {
    const storage = fakeStorage();
    const target = { id: 50 + OFFSET, name: "Other Re", email: "someone@example.test" } as { id: number; name: string };
    saveImportChoices(storage, "b-1", "dev", kept([[INSURER_7, { kind: "use", target }]]));
    const text = storage.getItem(importChoicesStorageKey("b-1", "dev")) ?? "";
    expect(text).not.toContain("example.test");
    expect(JSON.parse(text)).toEqual({
      format: { name: "assist-import-choices", version: 1 },
      bundleId: "b-1",
      environment: "dev",
      choices: [{ key: INSURER_7, choice: { kind: "use", target: { id: 50 + OFFSET, name: "Other Re" } } }],
      edits: { removedInsurers: [], addedInsurers: [], leftOutSteps: [], leftOutUnits: [], publish: false },
    });
  });

  it("refuses a stored value with a field that the format does not define, bad JSON, or another bundle", () => {
    const storage = fakeStorage();
    const key = importChoicesStorageKey("b-1", "dev");
    saveImportChoices(storage, "b-1", "dev", kept([[INSURER_7, { kind: "use", target: { id: 50 + OFFSET, name: "Other Re" } }]]));
    const good = JSON.parse(storage.getItem(key) ?? "") as Record<string, unknown>;
    storage.setItem(key, JSON.stringify({ ...good, answers: { q1: "x" } }));
    expect(loadImportChoices(storage, "b-1", "dev")).toBeUndefined();
    storage.setItem(key, JSON.stringify({ ...good, choices: [{ key: INSURER_7, choice: { kind: "use", target: { id: 1, name: "A", note: "x" } } }] }));
    expect(loadImportChoices(storage, "b-1", "dev")).toBeUndefined();
    storage.setItem(key, JSON.stringify({ ...good, edits: { ...NO_EDITS, caseRef: "x" } }));
    expect(loadImportChoices(storage, "b-1", "dev")).toBeUndefined();
    storage.setItem(key, "{not json");
    expect(loadImportChoices(storage, "b-1", "dev")).toBeUndefined();
    storage.setItem(key, JSON.stringify({ ...good, bundleId: "b-2" }));
    expect(loadImportChoices(storage, "b-1", "dev")).toBeUndefined();
  });

  // Review O1: Core allows a TradeDeclaration of 8000 characters (mapping.ts INSURER_FIELDS).
  it("keeps an insurer create with a long trade declaration, and the edits with a long scheme name", () => {
    const storage = fakeStorage();
    const insurer = { name: "Calder Re", prefix: "CR", policyRefPrefix: "CRP", fullname: "Calder Re Ltd", regulator: null, tradeDeclaration: "T".repeat(5000) };
    const given = kept([[INSURER_9, { kind: "create", insurer }]], { ...NO_EDITS, schemeName: "S".repeat(5000) });
    saveImportChoices(storage, "b-1", "dev", given);
    expect(loadImportChoices(storage, "b-1", "dev")).toEqual(given);
  });

  // Review N1: the question names map to questions of one target scheme.
  it("keeps the target scheme id of the question names", () => {
    const storage = fakeStorage();
    const given = kept([], { ...NO_EDITS, questionNames: { Roof: "Town" }, questionNamesScheme: 1501 });
    saveImportChoices(storage, "b-1", "dev", given);
    expect(loadImportChoices(storage, "b-1", "dev")).toEqual(given);
  });

  // Slice 10 Task 18: the new name of a question of an added page stays after a reload.
  it("keeps the new names of the questions of added pages, with the target scheme", () => {
    const storage = fakeStorage();
    const given = kept([], { ...NO_EDITS, pageRenames: { Limit: "LimitNew" }, questionNamesScheme: 1501 });
    saveImportChoices(storage, "b-1", "dev", given);
    expect(loadImportChoices(storage, "b-1", "dev")).toEqual(given);
    const fitted = questionNamesFit(given.edits, 1502);
    expect(fitted.pageRenames).toBeUndefined();
  });

  // Slice 12 Task 10d: the Keep of a rating with historic tables stays after a reload, as a leave-out does.
  it("keeps the ratings whose historic tables the person keeps", () => {
    const storage = fakeStorage();
    const given = kept([], { ...NO_EDITS, keptRatings: [planUnitKey({ kind: "rating", sourceId: 6101 })], indexStrips: [indexStripKey(planUnitKey({ kind: "rating", sourceId: 6101 }), 2)] });
    saveImportChoices(storage, "b-1", "dev", given);
    expect(loadImportChoices(storage, "b-1", "dev")).toEqual(given);
  });

  it("keeps the ratings that the person takes as a file", () => {
    const storage = fakeStorage();
    const given = kept([], { ...NO_EDITS, fileRatings: [planUnitKey({ kind: "rating", sourceId: 6101 })], postRatings: ["[\"6101\",77]"] });
    saveImportChoices(storage, "b-1", "dev", given);
    expect(loadImportChoices(storage, "b-1", "dev")).toEqual(given);
  });

  it("does not throw when the storage throws or is absent", () => {
    const throwing = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    };
    const given = kept([[INSURER_7, { kind: "use", target: { id: 50 + OFFSET, name: "Other Re" } }]]);
    expect(saveImportChoices(throwing, "b-1", "dev", given)).toBe(false);
    expect(loadImportChoices(throwing, "b-1", "dev")).toBeUndefined();
    expect(() => forgetImportChoices(throwing, "b-1", "dev")).not.toThrow();
    expect(saveImportChoices(null, "b-1", "dev", given)).toBe(false);
    expect(loadImportChoices(null, "b-1", "dev")).toBeUndefined();
  });

  it("removes the stored value on forget, and when nothing is left to keep", () => {
    const storage = fakeStorage();
    const key = importChoicesStorageKey("b-1", "dev");
    saveImportChoices(storage, "b-1", "dev", kept([[INSURER_7, { kind: "use", target: { id: 50 + OFFSET, name: "Other Re" } }]]));
    forgetImportChoices(storage, "b-1", "dev");
    expect(storage.getItem(key)).toBeNull();
    saveImportChoices(storage, "b-1", "dev", kept([[INSURER_7, { kind: "use", target: { id: 50 + OFFSET, name: "Other Re" } }]]));
    expect(saveImportChoices(storage, "b-1", "dev", kept([]))).toBe(true);
    expect(storage.getItem(key)).toBeNull();
  });
});

describe("the fit of kept choices to the loaded bundle and the target", () => {
  it("keeps a choice that still fits", () => {
    const given = kept([
      [INSURER_7, { kind: "use", target: { id: 50 + OFFSET, name: "Other Re" } }],
      [INSURER_9, { kind: "create" }],
    ]);
    expect(fitImportChoices(given, MAPPINGS, TARGET)).toEqual(given);
  });

  it("drops a choice of a mapping that the bundle no longer has", () => {
    const given = kept([
      ['["insurer","number",404]', { kind: "create" }],
      [INSURER_9, { kind: "create" }],
    ]);
    expect([...fitImportChoices(given, MAPPINGS, TARGET).choices.keys()]).toEqual([INSURER_9]);
  });

  it("drops a choice whose target item is gone from the target", () => {
    const given = kept([
      [INSURER_7, { kind: "use", target: { id: 77 + OFFSET, name: "Gone Re" } }],
      [keyOf("lookup", 5), { kind: "use", target: { id: 404 + OFFSET, name: "Gone lookup" } }],
    ]);
    expect(fitImportChoices(given, MAPPINGS, TARGET).choices.size).toBe(0);
  });

  it("drops a held template choice whose held template is gone", () => {
    const given = kept([[keyOf("template", null, "Missing Doc"), { kind: "held", key: '["template","number",404]' }]]);
    expect(fitImportChoices(given, MAPPINGS, TARGET).choices.size).toBe(0);
  });

  it("drops the insurer edits that no longer fit, and takes the current name of an added insurer", () => {
    const edits = {
      ...NO_EDITS,
      removedInsurers: [INSURER_7, '["insurer","number",404]'],
      addedInsurers: [
        { id: 50 + OFFSET, name: "Old name" },
        { id: 77 + OFFSET, name: "Gone Re" },
      ],
    };
    const fitted = fitImportChoices(kept([], edits), MAPPINGS, TARGET);
    expect(fitted.edits.removedInsurers).toEqual([INSURER_7]);
    expect(fitted.edits.addedInsurers).toEqual([{ id: 50 + OFFSET, name: "Other Re" }]);
  });
});

describe("the end of an import", () => {
  const done = { result: { steps: [{ n: 1, state: "done" as const }, { n: 2, state: "not run" as const }], readBack: [], sideEffects: [] }, loadAgain: false };

  it("is complete when no step failed and every batch is done", () => {
    const map = withTotal(addDoneBatch(emptyImportMap("b-1", "dev"), { file: "a.json", sha256: "1" }), 1);
    expect(importComplete(done, map)).toBe(true);
  });

  it("is not complete after a failed, held, or unknown step, or with batches still to do", () => {
    for (const state of ["failed", "held", "outcome unknown"] as const) {
      expect(importComplete({ ...done, result: { ...done.result, steps: [{ n: 1, state }] } }, undefined)).toBe(false);
    }
    const map = withTotal(addDoneBatch(emptyImportMap("b-1", "dev"), { file: "a.json", sha256: "1" }), 2);
    expect(importComplete(done, map)).toBe(false);
  });

  // Review O2: with no batch total, Assist cannot say that every batch is done. The choices stay.
  it("is not complete when the import map has no batch total, or there is no map", () => {
    expect(importComplete(done, undefined)).toBe(false);
    expect(importComplete(done, addDoneBatch(emptyImportMap("b-1", "dev"), { file: "a.json", sha256: "1" }))).toBe(false);
  });
});

// Review N1: kept question names hold for the target scheme that the person mapped them to only.
describe("the fit of kept question names to the target scheme", () => {
  const edits = { ...NO_EDITS, questionNames: { Roof: "Town" }, questionNamesScheme: 1501 };

  it("keeps the question names for the same target scheme", () => {
    expect(questionNamesFit(edits, 1501)).toBe(edits);
  });

  it("drops the question names for another target scheme", () => {
    const fitted = questionNamesFit(edits, 1502);
    expect(fitted.questionNames).toBeUndefined();
    expect(fitted.questionNamesScheme).toBeUndefined();
    expect(fitted.publish).toBe(false);
  });

  it("drops kept question names that name no target scheme", () => {
    const { questionNamesScheme: _scheme, ...rest } = edits;
    expect(fitImportChoices(kept([], rest), MAPPINGS, TARGET).edits.questionNames).toBeUndefined();
    expect(fitImportChoices(kept([], edits), MAPPINGS, TARGET).edits.questionNames).toEqual({ Roof: "Town" });
  });
});
