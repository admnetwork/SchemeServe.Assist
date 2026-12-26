import { describe, expect, it } from "vitest";
import { specChecklist } from "./spec-checklist";
import type { ListedQuestion } from "./spec-checklist-text";
import { earlySections, leftOutAsks, startEarly } from "./spec-early-reads";
import { specSections, type SpecSection } from "./spec-sections";

// The calls that list the questions in a text, before the plan is known (slice 11 Task 35). Synthetic values only.

const TEXTS = ["The owner gives a name.\n", "Each dog needs a breed.\n", "We never cover a dog that bites.\n"];
const sectionsWith = (...asks: (boolean | undefined)[]): SpecSection[] =>
  asks.map((one, index) => {
    const start = TEXTS.slice(0, index).join("").length;
    return { id: `section-${index + 1}`, title: `Title ${index + 1}`, start, end: start + TEXTS[index]!.length, text: TEXTS[index]!, isMadeTitle: true as const, ...(one === undefined ? {} : { asks: one }) };
  });
const early = (sections: SpecSection[]) => earlySections(specChecklist(sections), sections);

describe("earlySections", () => {
  it("gives the sections that ask, and the ones that nobody knows about", () => {
    expect(early(sectionsWith(true, undefined, false))).toEqual(["section-1", "section-2"]);
  });

  it("gives none for a specification with headings", () => {
    expect(early(specSections("1. Owner\nThe owner gives a name.\n2. Dogs\nEach dog needs a breed.\n"))).toEqual([]);
  });

  it("gives none for a section whose questions code read in a table", () => {
    const text = "| Ref | Question | Type | Required |\n| --- | --- | --- | --- |\n| K1 | Is there a dog? | Yes/No | Yes |\n";
    expect(early([{ id: "section-1", title: "Dogs", start: 0, end: text.length, text, isMadeTitle: true, asks: true }])).toEqual([]);
  });
});

const until = () => new Promise((done) => setTimeout(done, 0));
function held() {
  const ends = new Map<string, (value: string) => void>();
  const fails = new Map<string, (error: unknown) => void>();
  return { ends, fails, call: (id: string) => new Promise<string>((end, fail) => (ends.set(id, end), fails.set(id, fail))) };
}

describe("startEarly", () => {
  it("makes the calls in order, at most limit at one time, and gives each result", async () => {
    const { ends, call } = held();
    const results: string[] = [];
    const run = startEarly(["a", "b", "c"], call, { limit: 2, onEnd: (id, value) => (results.push(`${id} ${value}`), "next") });
    await until();
    expect([...ends.keys()]).toEqual(["a", "b"]);
    ends.get("a")!("1");
    await until();
    expect([...ends.keys()]).toEqual(["a", "b", "c"]);
    ends.get("b")!("2");
    ends.get("c")!("3");
    await run.ended;
    expect(results).toEqual(["a 1", "b 2", "c 3"]);
  });

  it("gives the calls in progress to the build, starts no other one, and does not hear of their end", async () => {
    const { ends, call } = held();
    const results: string[] = [];
    const run = startEarly(["a", "b", "c"], call, { limit: 2, onEnd: (id) => (results.push(id), "next") });
    await until();
    ends.get("a")!("1");
    await until();
    const left = run.close();
    expect([...left.keys()]).toEqual(["b", "c"]);
    ends.get("b")!("2");
    ends.get("c")!("3");
    expect(await left.get("b")).toBe("2");
    await run.ended;
    expect(results).toEqual(["a"]);
    expect(run.close().size).toBe(0);
  });

  it("loses no result when the build takes over at the moment that a call ends", async () => {
    for (let ticks = 0; ticks < 8; ticks += 1) {
      const { ends, call } = held();
      const heard: string[] = [];
      const run = startEarly(["a"], call, { limit: 1, onEnd: (id) => (heard.push(id), "next") });
      await until();
      ends.get("a")!("1");
      for (let tick = 0; tick < ticks; tick += 1) await Promise.resolve();
      expect([...run.close().keys(), ...heard]).toEqual(["a"]);
      await run.ended;
    }
  });

  it("stops at a stop, and after three failures in a row", async () => {
    const made: string[] = [];
    const run = (end: "stop" | "failed") => startEarly(["a", "b", "c", "d", "e"], async (id) => (made.push(id), id), { limit: 1, onEnd: () => end }).ended;
    await run("stop");
    expect(made.splice(0)).toEqual(["a"]);
    await run("failed");
    expect(made).toEqual(["a", "b", "c"]);
  });

  it("gives a fault of a call to the one who waits", async () => {
    const { fails, call } = held();
    const run = startEarly(["a"], call, { limit: 1, onEnd: () => "next" });
    await until();
    fails.get("a")!(new Error("no Worker"));
    await expect(run.ended).rejects.toThrow("no Worker");
  });
});

describe("leftOutAsks", () => {
  const listed = (quote: string, text: string): ListedQuestion => ({ quote, text, type: "text", options: [], optionsQuote: "", required: "not said", requiredQuote: "", conditionQuote: "", conditionQuestion: "", conditionAnswers: [], placeQuote: "" });
  const plan = (...ids: string[]) => ({ notUsed: ids.map((sectionId) => ({ sectionId })) });
  const asks = (sections: SpecSection[], ids: string[], reads: Parameters<typeof leftOutAsks>[3]) => leftOutAsks(specChecklist(sections), sections, plan(...ids), reads);

  it("gives the questions that the model read in a section on no page", () => {
    const sections = sectionsWith(true, true, false);
    const reads = { "section-1": { questions: [listed("The owner gives a name", "Name of the owner")] }, "section-2": { questions: [listed("Each dog needs a breed", "Breed of the dog")] } };
    expect(asks(sections, ["section-2", "section-3"], reads)).toEqual([{ sectionId: "section-2", questions: ["Breed of the dog"] }]);
  });

  it("says that a section asks when no call read it, and is silent when the call found nothing", () => {
    expect(asks(sectionsWith(true, true, undefined), ["section-1", "section-2", "section-3"], { "section-2": { questions: [] } })).toEqual([{ sectionId: "section-1", questions: null }]);
    expect(asks(sectionsWith(true), ["section-1"], { "section-1": { failure: "The call failed." } })).toEqual([{ sectionId: "section-1", questions: null }]);
  });

  it("does not hide questions that code refused", () => {
    expect(asks(sectionsWith(true), ["section-1"], { "section-1": { questions: [listed("We ask the colour", "Colour")] } })).toEqual([{ sectionId: "section-1", questions: null }]);
  });
});
