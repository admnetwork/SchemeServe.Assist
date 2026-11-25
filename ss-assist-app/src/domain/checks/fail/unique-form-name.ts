import { CALCULATION_PAGE_ID } from "../../question-set/calculation-page";
import { capitalize, describeEntry, saveCheckCollisions, serializerCollisions, type Collision } from "../name-collisions";
import { failed, passed, type Check, type Finding } from "../types";

// Core refuses a save when a question name or a "<question>_<column>" name occurs twice.
// The save check counts the column names of a multi-row question only, and also counts the generated names that come
// before (QuestionSetsService.cs:383-395, :427-437). The serializer counts the column names of every question
// (QuestionSetSerializerService.cs:954-957, :1099-1102). When the set has no page with the id PageCalculation, the
// serializer adds that page after the last page, so its question names also count (QuestionSetSerializerService.cs:924-936,
// QuestionPage.cs:42-166). The check reports a name that either pass refuses.
// Each match is case-sensitive. The target is the name, as in Core's error key.
function finding({ entry, first, addedByCore }: Collision): Finding {
  const subject = addedByCore
    ? `The question "${entry.name}" that Core adds on the page "${CALCULATION_PAGE_ID}", because the set has no page with that id,`
    : capitalize(describeEntry(entry));
  return { target: entry.name, message: `${subject} has the same name as ${describeEntry(first)}.` };
}

export const uniqueFormName: Check = {
  id: "unique-form-name",
  level: "fail",
  source:
    "SchemeServe.QuestionSetsApi/BLL/QuestionSetsService.cs:383-395, :427-437; SchemeServe.QuestionSetsApi/BLL/QuestionSetSerializerService.cs:924-936, :954-957, :1099-1102; SchemeServe.QuestionSetsApi/Models/QuestionSets/QuestionPage.cs:42-166",
  title: "Each form name is unique",
  run: ({ nameIndex }) => {
    const save = saveCheckCollisions(nameIndex).filter(({ entry }) => entry.kind !== "composite");
    const reported = new Set(save.map(({ entry }) => entry));
    const more = serializerCollisions(nameIndex).filter(({ entry }) => !reported.has(entry));
    // Show the findings in the order of the set. A name of the added calculation page is not in the index, so it
    // comes after the names of the set, in Core's order.
    const order = new Map(nameIndex.entries.map((entry, position) => [entry, position]));
    const last = nameIndex.entries.length;
    const all = [...save, ...more].sort((a, b) => (order.get(a.entry) ?? last) - (order.get(b.entry) ?? last));
    return all.length === 0 ? passed() : failed(all.map(finding));
  },
};
