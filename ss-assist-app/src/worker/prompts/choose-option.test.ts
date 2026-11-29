import { describe, expect, it } from "vitest";
import { CLEF, CLEF_FLASH, decisionInputs } from "../decision";
import { CHOOSE_OPTION_MAX_OPTIONS, chooseOptionDecision, optionAnswerId, optionOfAnswerId, type ChooseOptionInput } from "./choose-option";

// All names and values are synthetic.

const MISFIT: ChooseOptionInput = {
  kind: "misfit",
  question: "Roof construction",
  value: "Long straw thatch",
  evidence: "Main roof | Long straw thatch",
  options: ["Slate", "Thatch - Reed", "Thatch - Fibre"],
};
const GATE: ChooseOptionInput = { kind: "gate", question: "Do you want loss of rent cover?", evidence: "Rent of £9,000 each year. Rent cover period 12 months.", options: ["Yes", "No"] };

describe("chooseOptionDecision", () => {
  // T9e (Nic, 2026-11-27): the state of a misfit also holds the quote of its fact, so that Clef sees the label.
  it("gives Clef the fact value, the quote of its fact as evidence, and the question as the state, and one answer id for each option", () => {
    const decision = chooseOptionDecision(MISFIT);
    expect(decision.model).toBe(CLEF);
    expect(decision.state).toEqual({ question: "Roof construction", value: "Long straw thatch", evidence: "Main roof | Long straw thatch" });
    expect(Object.keys(decision.answers)).toEqual(["option_1", "option_2", "option_3"]);
    expect(Object.values(decision.answers)).toEqual(['The option "Slate".', 'The option "Thatch - Reed".', 'The option "Thatch - Fibre".']);
    expect(decision.instructions).toMatch(/fits no option/);
  });

  // Task 9k (Nic, 2026-11-29): a misfit of a business status goes to Clef with the quote of its fact. Clef gets the
  // same "t/a" rule as rule 20 of the map-submission prompt.
  it('tells Clef that a name "t/a" a trade name shows a sole trader', () => {
    const decision = chooseOptionDecision(MISFIT);
    expect(decision.instructions).toContain('followed by "t/a", "t/as", or "trading as" and a trade name shows a sole trader');
    expect(decision.instructions).toContain("a question of business status or legal status");
  });

  it("gives Clef the gate question and its evidence as the state", () => {
    const decision = chooseOptionDecision(GATE);
    expect(decision.state).toEqual({ question: "Do you want loss of rent cover?", evidence: GATE.kind === "gate" ? GATE.evidence : "" });
    expect(Object.keys(decision.answers)).toEqual(["option_1", "option_2"]);
    expect(decision.instructions).toMatch(/does not answer/);
  });

  it("uses Clef-flash when the caller names it", () => {
    expect(chooseOptionDecision(MISFIT, CLEF_FLASH).model).toBe(CLEF_FLASH);
  });

  it("builds inputs that the decider accepts, with answer ids that pass Clef's id pattern", () => {
    const options = Array.from({ length: CHOOSE_OPTION_MAX_OPTIONS }, (_v, index) => `Option ${index} with (brackets) & signs`);
    const built = decisionInputs(chooseOptionDecision({ ...MISFIT, options }));
    expect("inputs" in built).toBe(true);
    for (let index = 0; index < options.length; index += 1) expect(optionAnswerId(index)).toMatch(/^[A-Za-z0-9_.-]{1,100}$/);
  });

  it("maps an answer id back to the list's own option, and gives undefined for any other text", () => {
    expect(optionOfAnswerId(MISFIT.options, "option_2")).toBe("Thatch - Reed");
    for (const id of ["option_0", "option_4", "Slate", "__proto__", "option_1x", "option_01"]) expect(optionOfAnswerId(MISFIT.options, id)).toBeUndefined();
  });
});
