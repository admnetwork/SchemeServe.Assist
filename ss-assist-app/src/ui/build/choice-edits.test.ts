import { describe, expect, it } from "vitest";
import { baseSet, makeUnits, type UnitFields } from "../../../test/acturis-units";
import { buildFromUnits } from "../../domain/build/acturis-build";
import { GROUPS, NO_CHOICES, type BuildChoices } from "../../domain/build/choices";
import { countChoices, groupRows, pageTargets, setGroup, setMultiPage, setPage, setQuestion, setRefusedRow, setRepeat } from "./choice-edits";

// The model of the choices view (slice 11 Task 25).

const id = (row: number) => `risk-capture:${row}`;
const ROWS: UnitFields[] = [
  { question: "Name" },
  { question: "Kind", type: "Drop Down", answers: ["A"] },
  { question: "Use", type: "Drop Down", answers: ["B"] },
  { question: "Trade", type: "Power List", answers: ["Baker"] },
  { question: "", type: null },
];
const units = makeUnits(...ROWS);
const rowsOf = (choices: BuildChoices) => groupRows(units, buildFromUnits({ units, base: baseSet(), choices }), choices);

describe("the changes of the choices", () => {
  it("give the value of NO_CHOICES again when each one is set back, and never change the old value", () => {
    const steps: [(choices: BuildChoices) => BuildChoices, (choices: BuildChoices) => BuildChoices][] = [
      [(old) => setGroup(old, "short-drop-down", "drop-down"), (old) => setGroup(old, "short-drop-down", "text")],
      [(old) => setQuestion(old, id(3), { kind: "option", option: "text" }), (old) => setQuestion(old, id(3), undefined)],
      [(old) => setRepeat(old, id(3), 2), (old) => setRepeat(old, id(3), undefined)],
      [(old) => setMultiPage(old, id(3), "systemId", "MP"), (old) => setMultiPage(old, id(3), "systemId", undefined)],
      [(old) => setPage(old, id(3), id(4)), (old) => setPage(old, id(3), undefined)],
      [(old) => setRefusedRow(old, id(3), "x"), (old) => setRefusedRow(old, id(3), undefined)],
    ];
    for (const [change, back] of steps) {
      const changed = change(NO_CHOICES);
      expect(countChoices(changed)).toBe(1);
      const copy = structuredClone(changed);
      expect(countChoices(back(changed))).toBe(0);
      expect(changed).toEqual(copy);
    }
    expect(NO_CHOICES).toEqual({ groups: {}, questions: {} });
  });

  it("count each setting of a MultiPage", () => {
    const both = setMultiPage(setMultiPage(NO_CHOICES, id(3), "systemId", "MP"), id(3), "linkText", "Add");
    expect(both.multiPages).toEqual({ [id(3)]: { systemId: "MP", linkText: "Add" } });
    expect(countChoices(both)).toBe(2);
    expect(setMultiPage(both, id(3), "systemId", undefined).multiPages).toEqual({ [id(3)]: { linkText: "Add" } });
  });
});

describe("groupRows", () => {
  const short = (choices: BuildChoices) => rowsOf(choices).map((row) => [row.group?.id ?? null, row.questions.length, row.option, row.own]);

  it("has a row for each group with a question, and a last row for the questions in no group", () => {
    const longList = GROUPS.find((group) => group.id === "long-list")!;
    expect(short(NO_CHOICES)).toEqual([["short-drop-down", 2, "text", 0], ["long-list", 1, longList.defaultOption, 0], [null, 1, "", 0]]);
  });

  it("keeps the own choice of a question when the group changes, and counts it, also when it is left out", () => {
    const own = setQuestion(setQuestion(NO_CHOICES, id(3), { kind: "option", option: "text" }), id(4), { kind: "leave-out", reason: "Not used." });
    expect(short(setGroup(own, "short-drop-down", "drop-down"))[0]).toEqual(["short-drop-down", 2, "drop-down", 2]);
    const { set } = buildFromUnits({ units, base: baseSet(), choices: setGroup(setGroup(own, "short-drop-down", "drop-down"), "long-list", "lookup") });
    expect(set.questionPages[0].questions.map((question) => question.controlType)).toEqual(["Text", "Text", "FileLookup"]);
  });

  it("gives the limits of a lookup while a question is on a lookup, by the default or by a choice", () => {
    const limits = (choices: BuildChoices) => rowsOf(choices).find((row) => row.group?.id === "long-list")!.limits.join(" ");
    expect(limits(setGroup(NO_CHOICES, "long-list", "lookup"))).toMatch(/refuses a quote when the answer .* is empty, is missing, or is not in the list/);
    const text: BuildChoices = { ...NO_CHOICES, groups: { "long-list": "text" } };
    expect(limits(text)).toBe("");
    expect(limits(setQuestion(text, id(5), { kind: "option", option: "lookup" }))).not.toBe("");
  });
});

describe("the page split", () => {
  const parts = makeUnits({ part: ["Money"], question: "Sum" }, { part: ["Glass"], question: "Sum" }, { part: ["Cyber"], question: "Sum" }, { part: ["Premises"], max: 3, question: "Name" });
  const buildOf = (choices: BuildChoices) => buildFromUnits({ units: parts, base: baseSet(), choices });
  const targets = (choices: BuildChoices) => buildOf(choices).sections.map((section) => pageTargets(buildOf(choices), section).map((target) => target.name));

  it("offers each other page of the result one time, and keeps the page that the section uses", () => {
    expect(targets(NO_CHOICES)).toEqual([["Glass", "Cyber"], ["Money", "Cyber"], ["Money", "Glass"], ["Money", "Glass", "Cyber"]]);
    // Money is on the page "Glass".
    expect(targets(setPage(NO_CHOICES, id(2), id(3)))).toEqual([["Glass", "Cyber"], ["Cyber"], ["Glass"], ["Glass", "Cyber"]]);
    const noGlass = setQuestion(NO_CHOICES, id(3), { kind: "leave-out", reason: "x" });
    expect(targets(noGlass)[0]).toEqual(["Cyber"]);
    const neither = setQuestion(setPage(noGlass, id(2), id(3)), id(2), { kind: "leave-out", reason: "x" });
    expect(targets(neither)[0]).toEqual(["Glass", "Cyber"]);
  });

  it("moves the sections of a page with it, and moves no other section when one goes back", () => {
    const moved = setPage(setPage(NO_CHOICES, id(2), id(3)), id(3), id(4));
    expect(moved.pages).toEqual({ [id(2)]: id(4), [id(3)]: id(4) });
    expect(setPage(moved, id(3), undefined).pages).toEqual({ [id(2)]: id(4) });
  });
});
