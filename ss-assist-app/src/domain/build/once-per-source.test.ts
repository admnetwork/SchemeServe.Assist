import { describe, expect, it } from "vitest";
import { ACTURIS_FIXTURES, loadActurisFixture } from "../../../test/acturis-units";
import { acturisResult } from "./acturis-result";
import { NO_CHOICES, type BuildChoices } from "./choices";
import { lastOf, oncePer } from "./once-per-source";

describe("oncePer and lastOf", () => {
  it("make a value one time for each key, also when the value is undefined", () => {
    const keys: object[] = [];
    const get = oncePer((key: object) => void keys.push(key));
    const [a, b] = [{}, {}];
    for (const key of [a, b, a, b]) get(key);
    expect(keys).toEqual([a, b]);
  });

  it("make the value again when an input changes", () => {
    const last = lastOf<number>();
    let made = 0;
    const input = {};
    expect([[input, "a"], [input, "a"], [input, "b"], [{}, "b"], [input, "a"]].map((inputs) => last(inputs, () => (made += 1)))).toEqual([1, 1, 2, 3, 4]);
  });
});

describe("the builds of one source after each other", () => {
  it("give the result that a new read of the source gives", () => {
    const source = loadActurisFixture(ACTURIS_FIXTURES.propertyOwners);
    const listUnit = source.units.find((unit) => unit.answerType === "Power List")!;
    const steps: BuildChoices[] = [
      NO_CHOICES,
      { ...NO_CHOICES, groups: { "long-list": "text" } },
      { groups: { "long-list": "lookup" }, questions: { [listUnit.id]: { kind: "leave-out", reason: "Not used." } } },
      { groups: { "short-drop-down": "drop-down" }, questions: { [listUnit.id]: { kind: "option", option: "text" } } },
      { groups: { "short-drop-down": "drop-down" }, questions: { [source.units[0].id]: { kind: "leave-out", reason: "Not used." } } },
      NO_CHOICES,
    ];
    for (const choices of steps) expect(acturisResult({ source, choices })).toEqual(acturisResult({ source: structuredClone(source), choices }));
  });
});
