import { describe, expect, it } from "vitest";
import { correction, kennel, q, sectionsOf, version } from "../../../test/spec-kennel";
import { specChecklist } from "./spec-checklist";
import { withTextReads } from "./spec-checklist-text";
import { compareBuild } from "./spec-compare";
import { parseCorrectionReply } from "./spec-correct";
import { correctionInputOf, openFaults, recordCorrection, startCorrections } from "./spec-correct-loop";
import { insurerAsPerson } from "./spec-insurer";
import { partsNotChecked } from "./spec-not-checked";

// A question that gives the role of the insurer to the person who answers (slice 11 Task 35). All texts are synthetic.

describe("the role of the insurer", () => {
  it.each([
    ["the most we will pay for one boat", "What is the most that you will pay for one boat?", "we will pay", "you will pay"],
    ["the most we will pay for one boat", "How much will you pay for one boat?", "we will pay", "you pay"],
    ["our limit for salvage", "What is your limit for salvage?", "our limit", "your limit"],
    ["our usual limit", "What is your usual limit?", "our usual limit", "your usual limit"],
    ["the share of the repair that we do not pay", "Which share of the repair do you not pay?", "we do not pay", "you not pay"],
    ["the salvage costs paid by us", "What are the salvage costs paid by you?", "paid by us", "paid by you"],
  ])("goes to the person: %s", (words, text, insurer, person) => {
    expect(insurerAsPerson([words], text)).toEqual({ insurer, person });
  });

  it.each([
    ["Ask if they want our cover", "Do you want our cover?"],
    ["Ask if they want our cover", "Do you want your cover to start now?"],
    ["we need your address", "What is your address?"],
    ["We need the address of the mooring", "What address do you need for the mooring?"],
    ["We want to know which cover is wanted for the boat", "Which cover do you want for the boat?"],
    ["We ask whether the boat is raced", "Is your boat raced?"],
    ["We must have the length of the boat", "Do you have the length of the boat?"],
    ["the length of the hull, which we use for the rate", "Do you use the boat for racing?"],
    ["Send the form to our address", "What is your address?"],
    ["Have we had any claims in the last 5 years", "Have you had any claims in the last 5 years?"],
    ["For each collision of the boat, say whether our side was to blame", "Was your side to blame for the collision?"],
    ["the date our policy starts", "When does your policy start?"],
    ["the most we will pay for one boat", "What is the most that we will pay for one boat?"],
    ["the most we will pay for one boat and the most you will pay", "What is the most that you will pay for one boat?"],
  ])("stays right: %s", (words, text) => {
    expect(insurerAsPerson([words], text)).toBeNull();
  });
});

const TEXT = "Tell us the most we will pay for one boat. Give the name of the boat.\n";
const FLIPPED = "What is the most that you will pay for one boat?";
const RIGHT = "What is the most that we will pay for one boat?";
const readItem = (quote: string, text: string) => ({ quote, text, type: "text", options: [], optionsQuote: "", required: "not said", requiredQuote: "", conditionQuote: "", conditionQuestion: "", conditionAnswers: [], placeQuote: "" });
const sections = sectionsOf(TEXT);
const checklistWith = (itemText: string) =>
  withTextReads(specChecklist(sections), sections, ["section-1"], { "section-1": { questions: [readItem("the most we will pay for one boat", itemText), readItem("the name of the boat", "Name of the boat")] } } as Parameters<typeof withTextReads>[3]);
const build = kennel({ operations: [q("Most", FLIPPED), q("BoatName", "Name of the boat")] });
const replyOf = (fields: object) => {
  const parsed = parseCorrectionReply({ ...correction(fields) });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return { reply: parsed.reply };
};

describe("the fault of the wording", () => {
  // The list of the model can have the same text, a rewording, or the same mistake as the build.
  it.each([FLIPPED, RIGHT, "The most we will pay for one boat"])("is there one time when the list has: %s", (itemText) => {
    const faults = compareBuild(checklistWith(itemText), build).flatMap((one) => one.faults);
    expect(faults.filter(({ kind }) => kind === "wording")).toEqual([{ kind: "wording", itemId: "section-1/item:1", name: "Most", insurer: "we will pay", person: "you will pay" }]);
  });

  it.each([RIGHT, FLIPPED])("goes to the correction call with both texts, and the new text corrects it, when the list has: %s", (itemText) => {
    const state = startCorrections(build, checklistWith(itemText));
    const input = correctionInputOf(state, sections)!;
    expect(input.faults).toHaveLength(1);
    expect(input.faults[0]).toMatchObject({ id: "wording:Most", question: "Most" });
    expect(input.faults[0]!.text).toContain(`"${FLIPPED}"`);
    expect(input.faults[0]!.text).toContain('"the most we will pay for one boat"');
    const next = recordCorrection(state, replyOf({ questions: [version("Most", RIGHT, "Number")] }), 1);
    const field = next.build.set.questionPages.flatMap(({ questions }) => questions).find(({ formName }) => formName === "Most")!;
    // The fault is about the text only, so the type stays.
    expect(field).toMatchObject({ text: RIGHT, controlType: "Text" });
    expect(next.corrected.map(({ id }) => id)).toEqual(["wording:Most"]);
    expect(openFaults(next)).toEqual([]);
  });

  it.each(["Name of the skipper", "How much do you pay for one boat?"])("does not take another question as the correction: %s", (text) => {
    const next = recordCorrection(startCorrections(build, checklistWith(RIGHT)), replyOf({ questions: [version("Most", text)] }), 1);
    expect(next.build.set).toEqual(build.set);
    expect(openFaults(next).map(({ id }) => id)).toEqual(["wording:Most"]);
  });

  it("stays as a part to decide", () => {
    const { decide, counts } = partsNotChecked(checklistWith(RIGHT), build);
    const row = decide.find(({ name }) => name === "Most");
    expect(row?.lines).toContain('The specification speaks of the insurer: "we will pay". The build asks the person: "you will pay".');
    expect(counts.decide).toBeGreaterThan(0);
  });
});
