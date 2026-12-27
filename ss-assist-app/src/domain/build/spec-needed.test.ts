import { describe, expect, it } from "vitest";
import { addTable, item } from "../../../test/spec-build";
import { kennel, q, sectionsOf, when, list } from "../../../test/spec-kennel";
import { specChecklist } from "./spec-checklist";
import { withTextReads } from "./spec-checklist-text";
import { compareBuild } from "./spec-compare";
import { faultWords } from "./spec-fault-words";
import { partsNotChecked } from "./spec-not-checked";
import { withNeeded } from "./spec-needed";

// A sentence that says that each answer is needed (slice 11 Task 35): a build with too many optional questions is never silent. All texts are
// synthetic: a made-up cover for beekeepers.

const HEAD = "| Question | Answer type | Notes |\n| --- | --- | --- |\n";
const TABLE = `${HEAD}| Name of the beekeeper | Text | |\n| Colour of the hive | Text | |\n`;
const CERTAIN = "The client must answer all questions, unless the text calls one optional.";

function check(sentence: string, body = TABLE) {
  const sections = sectionsOf(body, `${sentence}\n`);
  return withNeeded(specChecklist(sections), sections, [{ text: sentence }]);
}
const optional = { required: false };
const build = (fields: object, ...more: object[]) => kennel({ operations: [q("Keeper", "Name of the beekeeper"), q("Colour", "Colour of the hive", "Text", fields), ...more] });
const requiredFaults = (sentence: string, fields: object, body?: string) => compareBuild(check(sentence, body), build(fields)).flatMap(({ faults }) => faults.filter(({ kind }) => kind === "required"));

describe("a sentence that needs each answer", () => {
  it("gives a fault for the correction for an optional question, with the sentence", () => {
    const faults = requiredFaults(CERTAIN, optional);
    expect(faults).toEqual([expect.objectContaining({ name: "Colour", expected: true, built: false, by: "model" })]);
    const item = check(CERTAIN).sections[0]!.items[1]!;
    expect(faultWords(faults[0]!, item, { text: "Colour of the hive", type: "Text" })).toContain(CERTAIN);
  });

  it("gives no fault and no row when each question is required", () => {
    expect(requiredFaults(CERTAIN, {})).toEqual([]);
    expect(partsNotChecked(check(CERTAIN), build({}))).toMatchObject({ optional: [], counts: { decide: 0 } });
  });

  it.each([
    ["its row", `${HEAD}| Name of the beekeeper | Text | |\n| Colour of the hive | Text | Optional |\n`],
    ["a sentence about it", `${TABLE}\nThe colour of the hive is optional.\n`],
    ["a condition", `${HEAD}| Name of the beekeeper | Text | |\n| Colour of the hive | Text | Only if the hive is painted |\n`],
  ])("gives no fault when %s makes the question optional or conditional", (_name, body) => {
    expect(requiredFaults(CERTAIN, optional, body)).toEqual([]);
  });

  it.each(["Every answer in this part is needed.", "All answers are required if the keeper has staff.", "Each question here must have an answer.", "All questions about claims must be answered.", "Every question on the driver is mandatory.", "For renewals all questions must be answered.", "All questions must fit on one screen.", "All questions must be answered, except the ones about bees that say so."])("gives a row to decide and no fault when it is not certain: %s", (sentence) => {
    expect(requiredFaults(sentence, optional)).toEqual([]);
    const parts = partsNotChecked(check(sentence), build(optional));
    expect(parts.optional).toEqual([{ sentence, questions: ["Colour of the hive"] }]);
    expect(parts.counts.decide).toBe(1);
    expect(partsNotChecked(check(sentence), build({})).optional).toEqual([]);
  });

  it("gives a row for an optional question that has no certain match", () => {
    const parts = partsNotChecked(check(CERTAIN, `${TABLE}| Weight of the honey sold in a year | Number | |\n`), build({}, q("Honey", "How much honey do you sell in a year?", "Number", optional)));
    expect(parts.optional).toEqual([{ sentence: CERTAIN, questions: ["How much honey do you sell in a year?"] }]);
  });

  it("gives no row for an optional question that has a condition", () => {
    const sections = check("Every answer in this part is needed.");
    const conditional = kennel({ operations: [q("Keeper", "Name of the beekeeper", "DropDown", list("A", "B")), q("Colour", "Colour of the hive", "Text", optional)], conditions: [when("Keeper", ["A"], "Colour")] });
    expect(partsNotChecked(sections, conditional).optional).toEqual([]);
  });

  describe("for a question that the specification asks only in some cases", () => {
    const SOME = `${HEAD}| Name of the beekeeper | Text | |\n| Colour of the hive | Text | Only if the hive is painted |\n`;
    const shownBuild = (fields: object, conditions = [when("Keeper", ["A"], "Colour")]) => kennel({ operations: [q("Keeper", "Name of the beekeeper", "DropDown", list("A", "B")), q("Colour", "Colour of the hive", "Text", fields)], conditions });

    it.each([CERTAIN, "Every answer in this part is needed."])("gives a row when the build has the condition and the question is optional: %s", (sentence) => {
      expect(partsNotChecked(check(sentence, SOME), shownBuild(optional)).optional).toEqual([{ sentence, questions: ["Colour of the hive"] }]);
      expect(requiredFaults(sentence, optional, SOME)).toEqual([]);
    });

    it("gives no row for a column of a table that can have no row, because SchemeServe then refuses the quote", () => {
      const text = "We ask for a list of the hives. If the keeper sells honey, we also want the colour of the lid.\n";
      const sections = sectionsOf(text, `${CERTAIN}\n`);
      const listed = { quote: "we also want the colour of the lid", text: "Colour of the lid", type: "text", options: [], optionsQuote: "", required: "not said", requiredQuote: "", conditionQuote: "If the keeper sells honey", conditionQuestion: "", conditionAnswers: [], placeQuote: "" };
      const list1 = withNeeded(withTextReads(specChecklist(sections), sections, ["section-1"], { "section-1": { questions: [listed] } }), sections, [{ text: CERTAIN }]);
      const rowsOf = (controlType: string) => {
        const hives = addTable("PageKennel", "Hives", [], { text: "Hives", controlType, columns: [item("Lid", { text: "What is the lid colour?", required: false })] });
        return partsNotChecked(list1, kennel({ operations: [q("Honey", "Do you sell honey?", "YesNo"), hives], conditions: [when("Honey", ["Yes"], "Hives_Lid")] })).optional.flatMap(({ questions }) => questions);
      };
      expect(rowsOf("TableControl")).toEqual([]);
      expect(rowsOf("MultiPage")).toEqual(["What is the lid colour?"]);
    });

    it("gives no row when it is required, when it always shows, or when the text calls it optional", () => {
      expect(partsNotChecked(check(CERTAIN, SOME), shownBuild({})).optional).toEqual([]);
      expect(partsNotChecked(check(CERTAIN, SOME), shownBuild(optional, [])).optional).toEqual([]);
      expect(partsNotChecked(check(CERTAIN, `${SOME}\nThe colour of the hive is optional.\n`), shownBuild(optional)).optional).toEqual([]);
    });
  });

  it("changes nothing for a sentence that makes the answers optional", () => {
    const sentence = "All answers are optional.";
    expect(check(sentence)).toEqual(specChecklist(sectionsOf(TABLE, `${sentence}\n`)));
  });
});
