import { describe, expect, it } from "vitest";
import { kennel, q, sectionsOf } from "../../../test/spec-kennel";
import { specChecklist } from "../../domain/build/spec-checklist";
import { withTextReads, type ListedQuestion } from "../../domain/build/spec-checklist-text";
import { correctionInputOf, startCorrections } from "../../domain/build/spec-correct-loop";
import { buildCorrectFixedPart, buildCorrectMessages, buildCorrectRequest, readBuildCorrectInput } from "./build-correct";

// The prompt of a correction call with a fault of a question that a model read in the text (slice 11 Task 35, Part B). The test is here
// because a file of the domain does not import from the Worker. All texts are synthetic.

const listed = (quote: string, text: string, fields: Partial<ListedQuestion> = {}): ListedQuestion => ({ quote, text, type: "text", options: [], optionsQuote: "", required: "not said", requiredQuote: "", conditionQuote: "", conditionQuestion: "", conditionAnswers: [], placeQuote: "", ...fields });

function inputOf(body: string, question: ListedQuestion, operations: object[]) {
  const sections = sectionsOf(body);
  const checklist = withTextReads(specChecklist(sections), sections, ["section-1"], { "section-1": { questions: [question] } });
  return correctionInputOf(startCorrections(kennel({ operations }), checklist), sections)!;
}

describe("a fact that is a part of another question", () => {
  it("is in the instructions of a call with such a fault only", () => {
    const input = inputOf("Give the address of the kennel. We need the postcode of the kennel for the rates.\n", listed("We need the postcode of the kennel for the rates", "What is the postcode?"), [q("Where", "Where is the kennel?", "Address")]);
    const { asked: _asked, ...old } = input;
    expect(buildCorrectMessages(input)[1]!.content).toContain("a part of another question or control does not count as that question");
    expect(buildCorrectMessages(input)[1]!.content).toContain("A question for two facts is not the same as a question for one of them");
    expect(JSON.stringify(buildCorrectMessages(old))).not.toContain("a part of another question or control");
  });
});

describe("the request", () => {
  const input = inputOf("Tell us if the proposer is a smoker.\n", listed("Tell us if the proposer is a smoker", "Is the proposer a smoker?"), [q("Smoke", "Does the owner smoke?", "YesNo")]);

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
});
