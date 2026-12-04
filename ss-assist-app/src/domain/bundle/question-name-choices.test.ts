import { describe, expect, it } from "vitest";
import { emptyImportMap, mergeImportMaps, parseImportMap, type ImportMap } from "./import-map";
import { withQuestionName } from "./question-map";
import { chosenQuestionNames, clearedQuestionNames, savedQuestionNames, withSavedQuestionNames } from "./question-name-choices";

// Slice 10 Task 16: the import map saves the question-name choices of the person, for one target scheme. A later batch
// or a resumed run into the same scheme starts with them. Every value is synthetic.

const SCHEME = 1501;
const OTHER = 1502;

function mapWith(questionNames: ImportMap["questionNames"]): ImportMap {
  return { ...emptyImportMap("b-saved-1", "dev"), ...(questionNames ? { questionNames } : {}) };
}

describe("savedQuestionNames", () => {
  it("gives the saved choices of the target scheme only", () => {
    const map = mapWith([
      { schemeId: SCHEME, name: "Roof", target: "roof" },
      { schemeId: OTHER, name: "Wall", target: "Zone" },
    ]);
    expect(savedQuestionNames(map, SCHEME)).toEqual({ Roof: "roof" });
    expect(savedQuestionNames(map, OTHER)).toEqual({ Wall: "Zone" });
    expect(savedQuestionNames(map, 1503)).toEqual({});
  });

  it("gives no choice for a map without saved names or for no map", () => {
    expect(savedQuestionNames(emptyImportMap("b-saved-1", "dev"), SCHEME)).toEqual({});
    expect(savedQuestionNames(undefined, SCHEME)).toEqual({});
  });
});

describe("clearedQuestionNames", () => {
  it("gives each name that the person set to Not mapped", () => {
    expect(clearedQuestionNames({ Roof: "", Wall: "Zone" })).toEqual(["Roof"]);
    expect(clearedQuestionNames(undefined)).toEqual([]);
  });
});

describe("chosenQuestionNames", () => {
  it("starts with the saved choices, and the choice of the person replaces a saved one", () => {
    expect(chosenQuestionNames(undefined, { Roof: "roof" })).toEqual({ Roof: "roof" });
    expect(chosenQuestionNames({ Roof: "Zone", Wall: "Town" }, { Roof: "roof" })).toEqual({ Roof: "Zone", Wall: "Town" });
  });

  it("keeps Not mapped of the person over a saved choice", () => {
    const edits = withQuestionName({ questionNames: {} }, "Roof", undefined);
    expect(chosenQuestionNames(edits.questionNames, { Roof: "roof" })).toEqual({ Roof: "" });
  });
});

describe("withSavedQuestionNames", () => {
  it("records each mapped name with its target name and the target scheme, and nothing else", () => {
    const map = withSavedQuestionNames(mapWith(undefined), SCHEME, [{ name: "Roof", target: "roof" }, { name: "Wall" }]);
    expect(map.questionNames).toEqual([{ schemeId: SCHEME, name: "Roof", target: "roof" }]);
  });

  it("replaces a changed choice, and keeps the other saved choices", () => {
    const before = mapWith([
      { schemeId: SCHEME, name: "Roof", target: "roof" },
      { schemeId: SCHEME, name: "Wall", target: "Zone" },
      { schemeId: OTHER, name: "Roof", target: "Town" },
    ]);
    const after = withSavedQuestionNames(before, SCHEME, [{ name: "Roof", target: "Town" }]);
    expect(after.questionNames).toEqual([
      { schemeId: SCHEME, name: "Roof", target: "Town" },
      { schemeId: SCHEME, name: "Wall", target: "Zone" },
      { schemeId: OTHER, name: "Roof", target: "Town" },
    ]);
  });

  it("removes the saved choice of each name that the person set to Not mapped, for the target scheme only", () => {
    const before = mapWith([
      { schemeId: SCHEME, name: "Roof", target: "roof" },
      { schemeId: SCHEME, name: "Wall", target: "Zone" },
      { schemeId: OTHER, name: "Roof", target: "Town" },
    ]);
    const after = withSavedQuestionNames(before, SCHEME, [], ["Roof", "Door"]);
    expect(after.questionNames).toEqual([
      { schemeId: SCHEME, name: "Wall", target: "Zone" },
      { schemeId: OTHER, name: "Roof", target: "Town" },
    ]);
    expect(withSavedQuestionNames(before, SCHEME, [], ["Door"])).toBe(before);
  });

  it("gives the same map when no choice changes", () => {
    const before = mapWith([{ schemeId: SCHEME, name: "Roof", target: "roof" }]);
    expect(withSavedQuestionNames(before, SCHEME, [{ name: "Roof", target: "roof" }])).toBe(before);
    const empty = mapWith(undefined);
    expect(withSavedQuestionNames(empty, SCHEME, [{ name: "Roof" }, { name: "Wall", target: "" }])).toBe(empty);
  });
});

describe("the saved question names in the import map file", () => {
  it("reads back the saved names", () => {
    const map = mapWith([{ schemeId: SCHEME, name: "Roof", target: "roof" }]);
    expect(parseImportMap(JSON.stringify(map))).toEqual(map);
  });

  it("still loads an older map without the field", () => {
    const old = emptyImportMap("b-saved-1", "dev");
    const parsed = parseImportMap(JSON.stringify(old));
    expect(parsed).toEqual(old);
    expect(parsed && "questionNames" in parsed).toBe(false);
  });

  it("refuses a saved name with another field, an empty name, a bad scheme id, or a second choice for one name", () => {
    const base = emptyImportMap("b-saved-1", "dev");
    const text = (questionNames: unknown) => JSON.stringify({ ...base, questionNames });
    expect(parseImportMap(text([{ schemeId: SCHEME, name: "Roof", target: "roof", answer: "Yes" }]))).toBeUndefined();
    expect(parseImportMap(text([{ schemeId: SCHEME, name: "", target: "roof" }]))).toBeUndefined();
    expect(parseImportMap(text([{ schemeId: SCHEME, name: "Roof", target: "" }]))).toBeUndefined();
    expect(parseImportMap(text([{ schemeId: 0, name: "Roof", target: "roof" }]))).toBeUndefined();
    expect(parseImportMap(text([{ name: "Roof", target: "roof" }]))).toBeUndefined();
    expect(parseImportMap(text({ Roof: "roof" }))).toBeUndefined();
    expect(
      parseImportMap(
        text([
          { schemeId: SCHEME, name: "Roof", target: "roof" },
          { schemeId: SCHEME, name: "Roof", target: "Town" },
        ]),
      ),
    ).toBeUndefined();
    // One name for two target schemes is two choices.
    expect(
      parseImportMap(
        text([
          { schemeId: SCHEME, name: "Roof", target: "roof" },
          { schemeId: OTHER, name: "Roof", target: "Town" },
        ]),
      )?.questionNames,
    ).toHaveLength(2);
  });

  it("adds the saved names of a loaded map file, and keeps the stored choice for the same name", () => {
    const stored = mapWith([{ schemeId: SCHEME, name: "Roof", target: "roof" }]);
    const loaded = mapWith([
      { schemeId: SCHEME, name: "Roof", target: "Town" },
      { schemeId: SCHEME, name: "Wall", target: "Zone" },
    ]);
    expect(mergeImportMaps(stored, loaded)?.questionNames).toEqual([
      { schemeId: SCHEME, name: "Roof", target: "roof" },
      { schemeId: SCHEME, name: "Wall", target: "Zone" },
    ]);
    expect(mergeImportMaps(mapWith(undefined), loaded)?.questionNames).toEqual(loaded.questionNames);
  });
});
