import { describe, expect, it } from "vitest";
import { correction, fieldOf, kennel, q, rows, sectionsOf, version } from "../../../test/spec-kennel";
import { buildCorrectFixedPart, buildCorrectMessages, buildCorrectRequest, readBuildCorrectInput } from "../../worker/prompts/build-correct";
import { specChecklist, type Checklist } from "./spec-checklist";
import { withTextReads, type ListedQuestion } from "./spec-checklist-text";
import { compareBuild } from "./spec-compare";
import { parseCorrectionReply, type CorrectionReply } from "./spec-correct";
import { correctionInputOf, openFaults, recordCorrection, startCorrections, type CorrectionState } from "./spec-correct-loop";
import { MAX_ASKED_CHARS } from "./spec-correct-input";
import type { SpecBuild } from "./spec-build";

// The faults of a question that a model read in the text (slice 11 Task 35, Part B). The correction call can keep the build with a reason,
// and it can name a question that already asks for the fact. All texts are synthetic.

const listed = (quote: string, text: string, fields: Partial<ListedQuestion> = {}): ListedQuestion => ({ quote, text, type: "text", options: [], optionsQuote: "", required: "not said", requiredQuote: "", conditionQuote: "", conditionQuestion: "", conditionAnswers: [], placeQuote: "", ...fields });
const divided = (...bodies: string[]) => sectionsOf(...bodies).map((section) => ({ ...section, isMadeTitle: true as const }));
function read(bodies: string[], ...lists: ListedQuestion[][]): Checklist {
  return readOf(sectionsOf(...bodies), ...lists);
}
function readOf(sections: ReturnType<typeof sectionsOf>, ...lists: ListedQuestion[][]): Checklist {
  const reads = Object.fromEntries(lists.map((questions, index) => [`section-${index + 1}`, { questions }]));
  return withTextReads(specChecklist(sections), sections, Object.keys(reads), reads);
}
const answer = (state: CorrectionState, fields: object) => {
  const parsed = parseCorrectionReply(correction(fields));
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return recordCorrection(state, { reply: parsed.reply as CorrectionReply }, 1);
};
const setting = (state: { build: SpecBuild }, name: string) => fieldOf(state.build, name)!.required;

describe("a question that is left out because the value can be calculated", () => {
  const BODY = "We ask the number of dogs in the last 5 years. It can be calculated from the table or entered.\n";
  const DOGS = listed("We ask the number of dogs in the last 5 years", "Number of dogs in the last 5 years", { type: "number" });
  const REASON = "The number of dogs in the last 5 years is not asked as a question, because SchemeServe can calculate it from the table.";
  const NEAR = q("DogsYN", "Have there been any dogs in the last 5 years?", "YesNo");
  const missing = (state: CorrectionState) => openFaults(state).filter(({ id }) => id.startsWith("missing:"));
  const start = (notBuilt = REASON, operations = [NEAR]) => startCorrections(kennel({ operations, notBuilt }), readOf(divided(BODY), [DOGS]));

  it("goes to the correction one time, with the reason of the build, also when another question is near to it", () => {
    for (const operations of [[NEAR], [q("Vet", "Name of the vet")]]) {
      let state = start(REASON, operations);
      const input = correctionInputOf(state, sectionsOf(BODY))!;
      expect(input.faults).toMatchObject([{ id: "missing:section-1/item:1" }]);
      expect(input.faults[0]!.text).toContain(REASON);
      state = answer(state, { reasons: [{ fault: "missing:section-1/item:1", reason: "The text says that it is only calculated." }] });
      expect(state.next).toBeNull();
      expect(missing(state)).toMatchObject([{ reason: "The text says that it is only calculated." }]);
    }
    expect(missing(start("The number of dogs in the last 5 years is calculated by SchemeServe."))).toHaveLength(1);
  });

  it("stays as it is for each other reason, and when the build has the question", () => {
    expect(missing(start("The number of dogs in the last 5 years is not built, because SchemeServe already has it."))).toEqual([]);
    expect(missing(start("The number of dogs in the last 5 years is added as a question. The text also permits it to be calculated."))).toEqual([]);
    expect(missing(start(REASON, [q("Dogs", "Number of dogs in the last 5 years", "Number")]))).toEqual([]);
  });

  it("stays left out in a specification with headings", () => {
    expect(missing(startCorrections(kennel({ operations: [q("Vet", "Name of the vet")], notBuilt: REASON }), read([BODY], [DOGS])))).toEqual([]);
  });

  it("stays left out for a row of a table", () => {
    const table = specChecklist(sectionsOf(rows("K1 | Number of dogs | Number | Yes | ")));
    expect(missing(startCorrections(kennel({ operations: [q("Vet", "Name of the vet")], notBuilt: "The number of dogs is calculated." }), table))).toEqual([]);
  });
});

describe("a required setting of the model", () => {
  const BODY = "We keep a list of kennels. We must have the breed of the dog. Tell us the colour too.\n";
  const BREED = listed("We must have the breed of the dog", "Breed of the dog", { required: "required", requiredQuote: "We must have the breed of the dog" });
  const FAULT = "required:section-1/item:1";
  const start = () => startCorrections(kennel({ operations: [q("Breed", "Breed of the dog", "Text", { required: false })] }), read([BODY], [BREED]));

  it("never changes the build by itself, and goes to the correction with the whole sentences", () => {
    const state = start();
    expect(setting(state, "Breed")).toBe(false);
    expect(state.required).toEqual([]);
    const input = correctionInputOf(state, sectionsOf(BODY))!;
    expect(input.faults).toMatchObject([{ id: FAULT, question: "Breed" }]);
    expect(input.faults[0]!.text).toContain('"We must have the breed of the dog."');
    expect(input.asked).toEqual([{ name: "Breed", text: "Breed of the dog" }]);
  });

  it("changes when the reply names the fault, also with its conditions, and the view has the change", () => {
    const state = answer(start(), { settings: [FAULT] });
    expect(setting(state, "Breed")).toBe(true);
    expect(state.required).toMatchObject([{ name: "Breed", required: true }]);
    expect(state.calls).toMatchObject([{ outcome: "corrected" }]);
    expect(openFaults(state)).toEqual([]);
    expect(state.next).toBeNull();
  });

  it("stays when the reply gives a reason, or a reason and a change, and the fault shows the reason", () => {
    for (const settings of [[], [FAULT]]) {
      const state = answer(start(), { settings, reasons: [{ fault: FAULT, reason: "The sentence is about another dog." }] });
      expect(setting(state, "Breed")).toBe(false);
      expect(state.next).toBeNull();
      expect(openFaults(state)).toMatchObject([{ id: FAULT, reason: "The sentence is about another dog.", cause: null }]);
    }
  });

  it("refuses a setting that no fault asks for", () => {
    const state = answer(start(), { settings: ["required:section-1/item:9"] });
    expect(state.problems).toMatchObject([{ refused: [{ what: "setting", why: "no-fault" }] }]);
  });

  it("still sets a setting of a table with no call", () => {
    const state = startCorrections(kennel({ operations: [q("Name", "Kennel name", "Text", { required: false })] }), specChecklist(sectionsOf(rows("K1 | Kennel name | Text | Yes | "))));
    expect(setting(state, "Name")).toBe(true);
    expect(state.next).toBeNull();
  });
});

describe("a missing question of the model", () => {
  const BODY = "Tell us if the proposer is a smoker.\n";
  const SMOKER = listed("Tell us if the proposer is a smoker", "Is the proposer a smoker?", { type: "yes/no" });
  const FAULT = "missing:section-1/item:1";
  const bodies = [BODY, "Ask the vet.\n"];
  const build = (more: object[] = []) => kennel({ operations: [q("Smoke", "Does the owner smoke?", "YesNo"), ...more] }, { operations: [q("Vet", "Name of the vet")] });
  const start = (more?: object[]) => startCorrections(build(more), read(bodies, [SMOKER], []));

  it("goes with the questions of its section, and with those of the other sections while they are few", () => {
    expect(correctionInputOf(start(), sectionsOf(...bodies))!.asked).toEqual([{ name: "Smoke", text: "Does the owner smoke?" }, { name: "Vet", text: "Name of the vet" }]);
    const long = q("Long", `A long text ${"of words ".repeat(MAX_ASKED_CHARS / 9)}`);
    expect(correctionInputOf(start([long]), sectionsOf(...bodies))!.asked!.map(({ name }) => name)).toEqual(["Smoke", "Long"]);
  });

  it("closes when the reply names the question that asks for it, and the person sees the two texts", () => {
    const first = start();
    const state = answer(first, { same: [{ fault: FAULT, question: "Smoke" }] });
    expect(state.build.set).toEqual(first.build.set);
    expect(openFaults(state)).toEqual([]);
    expect(state.next).toBeNull();
    expect(compareBuild(state.checklist, state.build)[0]!.unsure).toEqual([{ why: "same", item: { id: "section-1/item:1", text: "Is the proposer a smoker?" }, built: [{ name: "Smoke", text: "Does the owner smoke?" }] }]);
    // The answer stays when the person starts the correction again, and it ends when the question is gone.
    const again = startCorrections(state.build, read(bodies, [SMOKER], []), state);
    expect(openFaults(again)).toEqual([]);
    expect(compareBuild(state.checklist, kennel({ operations: [q("Fence", "Type of fence")] }, { operations: [q("Vet", "Name of the vet")] }))[0]!.faults).toMatchObject([{ kind: "missing" }]);
  });

  it("adds no question that the reply also names as asked", () => {
    const smoker = { ...(q("Smoker", "Is the proposer a smoker?", "YesNo") as Record<string, unknown>) };
    const state = answer(start(), { same: [{ fault: FAULT, question: "Smoke" }], operations: [smoker] });
    expect(fieldOf(state.build, "Smoker")).toBeUndefined();
  });

  it("stays open when the reply names no question of the build", () => {
    const state = answer(start(), { same: [{ fault: FAULT, question: "Other" }] });
    expect(openFaults(state)).toMatchObject([{ id: FAULT }]);
    expect(state.problems).toMatchObject([{ refused: [{ what: "same", name: "Other", why: "unclear-name" }] }]);
  });
});

describe("a fact that is a part of another question", () => {
  const BODY = "Give the address of the kennel. We need the postcode of the kennel for the rates.\n";
  const POSTCODE = listed("We need the postcode of the kennel for the rates", "What is the postcode?");
  const FAULT = "missing:section-1/item:1";
  const start = (type: string, item = POSTCODE) => startCorrections(kennel({ operations: [q("Where", "Where is the kennel?", type)] }), read([BODY], [item]));
  const same = { same: [{ fault: FAULT, question: "Where" }] };

  it.each(["Address", "Client.Address", "ePostcode_Address_Lookup"])("stays missing when the reply names the %s question for the postcode", (type) => {
    const state = answer(start(type), same);
    expect(openFaults(state)).toMatchObject([{ id: FAULT, cause: "refused" }]);
    expect(state.problems).toMatchObject([{ refused: [{ what: "same", name: "Where", why: "one-of-more" }] }]);
  });

  it("closes for a question of the same fact, and for an item that asks for the address too", () => {
    expect(openFaults(answer(start("Postcode"), same))).toEqual([]);
    const both = listed("Give the address of the kennel", "Which address and postcode does it have?");
    expect(openFaults(answer(start("Address", both), same))).toEqual([]);
  });

  it("is in the instructions of a call with such a fault only", () => {
    const input = correctionInputOf(start("Address"), sectionsOf(BODY))!;
    const { asked: _asked, ...old } = input;
    expect(buildCorrectMessages(input)[1]!.content).toContain("a part of another question or control does not count as that question");
    expect(buildCorrectMessages(input)[1]!.content).toContain("A question for two facts is not the same as a question for one of them");
    expect(JSON.stringify(buildCorrectMessages(old))).not.toContain("a part of another question or control");
  });
});

describe("the request", () => {
  const BODY = "Tell us if the proposer is a smoker.\n";
  const state = startCorrections(kennel({ operations: [q("Smoke", "Does the owner smoke?", "YesNo")] }), read([BODY], [listed("Tell us if the proposer is a smoker", "Is the proposer a smoker?")]));
  const input = correctionInputOf(state, sectionsOf(BODY))!;

  it("asks for the two answers only with such a fault, and the fixed part stays the same", () => {
    const keys = (request: object) => Object.keys((request as { output: { schema: { properties: object } } }).output.schema.properties);
    const { asked: _asked, ...old } = input;
    expect(keys(buildCorrectRequest(input))).toEqual([...keys(buildCorrectRequest(old)), "settings", "same"]);
    const [system, user] = buildCorrectMessages(input);
    expect(system!.content).toBe(buildCorrectFixedPart());
    expect(user!.content).toContain(JSON.stringify(input.asked));
    expect(buildCorrectMessages(old)[1]!.content).not.toContain('"same"');
  });

  it("reads the list of the questions in the body, and refuses another form", () => {
    expect(readBuildCorrectInput({ task: "build-correct", ...input }, ["task"])).toEqual(input);
    expect(typeof readBuildCorrectInput({ ...input, asked: [{ name: "Smoke" }] }, [])).toBe("string");
  });

  it("sends no such list for a fault of a table", () => {
    const body = rows("K1 | Kennel name | Text | Yes | ");
    const table = startCorrections(kennel({ operations: [q("Fence", "Type of fence")] }), specChecklist(sectionsOf(body)));
    expect(correctionInputOf(table, sectionsOf(body))).not.toHaveProperty("asked");
  });

  it("reads a reply with the two answers only in their form", () => {
    expect(parseCorrectionReply(correction({ settings: [1] })).ok).toBe(false);
    expect(parseCorrectionReply(correction({ same: [{ fault: "a" }] })).ok).toBe(false);
    expect(parseCorrectionReply({ ...correction({}), questions: [version("Smoke", "Does the owner smoke?")] }).ok).toBe(true);
  });
});
