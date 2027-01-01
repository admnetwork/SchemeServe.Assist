import { describe, expect, it } from "vitest";
import { kennel, q } from "../../../test/spec-kennel";
import type { Suggestion } from "../../domain/build/spec-suggest";
import { nextStep, type AllFacts } from "./useBuildAll";

// The order of "Build everything" (slice 11).

const { set } = kennel({ operations: [q("KennelName", "Kennel name")] });
const some = {} as never;
const suggestion = (id: string, text: string) => ({ id, text, type: "Number", options: [], table: null }) as unknown as Suggestion;
const built = { plan: some, build: some, work: undefined, suggest: undefined, stopped: undefined, canGoOn: false };
const facts = (more: Partial<AllFacts> = {}): AllFacts => ({ spec: built, failed: undefined, isSearched: true, set, reading: false, isReady: true, rules: { work: undefined, canGoOn: false, groups: [], isOff: false }, rates: { work: undefined, canGoOn: false, read: undefined, isOff: false }, ...more });
const read = { work: undefined, canGoOn: false, groups: [some], isOff: false };
const step = (more?: Partial<AllFacts>, tried: string[] = []) => nextStep(facts(more), new Set(tried));

describe("the next step of the whole build", () => {
  it("goes through the questions, the rules, and the rates in this order", () => {
    expect(step({ spec: { ...built, build: undefined } })).toEqual({ do: "pages" });
    expect(step({ spec: { ...built, work: some } })).toEqual({ wait: "questions" });
    expect(step()).toEqual({ do: "rules" });
    expect(step({ rules: { ...read, work: some } })).toEqual({ wait: "rules" });
    expect(step({ rules: read })).toEqual({ do: "rates" });
    expect(step({ rules: read, rates: { work: some, canGoOn: false, read: some, isOff: false } })).toEqual({ wait: "rating" });
    expect(step({ rules: read, rates: { work: undefined, canGoOn: false, read: some, isOff: false } })).toEqual({ done: true });
  });

  it("stops at a step that did not end well, and never starts the next one", () => {
    expect(step({ spec: { ...built, plan: undefined, build: undefined } })).toEqual({ stop: "questions" });
    expect(step({ spec: { ...built, canGoOn: true } })).toEqual({ stop: "questions" });
    expect(step({ isReady: false })).toEqual({ stop: "questions" });
    expect(step({ failed: "section" })).toEqual({ stop: "questions" });
    expect(step({ failed: "suggest" })).toEqual({ stop: "questions" });
    expect(step({ rules: { ...read, canGoOn: true } })).toEqual({ stop: "rules" });
    expect(step({ rules: read, rates: { work: undefined, canGoOn: true, read: some, isOff: false } })).toEqual({ stop: "rating" });
  });

  it("looks for the missing questions before the rules when that search did not start", () => {
    expect(step({ isSearched: false })).toEqual({ do: "suggest" });
    expect(step({ isSearched: false, failed: "section" })).toEqual({ stop: "questions" });
  });

  it("waits while a file or the reference scheme loads", () => {
    expect(step({ reading: true })).toEqual({ wait: "questions" });
  });

  it("leaves out the rules or the rates when the person chose the import without them", () => {
    expect(step({ rules: { ...read, groups: [], isOff: true } })).toEqual({ do: "rates" });
    expect(step({ rules: read, rates: { work: undefined, canGoOn: false, read: undefined, isOff: true } })).toEqual({ done: true });
  });

  it("adds each missing question one time before the rules, and leaves a possible repeat for the person", () => {
    const suggest = { suggestions: [suggestion("same", "Name of the kennel"), suggestion("dogs", "How many dogs live here?")], accepted: [] } as never;
    const spec = { ...built, suggest };
    expect(step({ spec })).toEqual({ do: "accept", id: "dogs" });
    expect(step({ spec }, ["dogs"])).toEqual({ do: "rules" });
    // After the reading of the rules, a new question is the decision of the person.
    expect(step({ spec, rules: read })).toEqual({ do: "rates" });
  });
});
