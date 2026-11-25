import { capitalize, describeEntry, place, saveCheckCollisions, type Collision } from "../name-collisions";
import { failed, passed, type Check, type Finding } from "../types";

// Core refuses a save when a name that it generates for a composite type is already in its list of names.
// The list holds the names that come before in Core's order, so a later question with a generated name is a
// uniqueness error instead (see unique-form-name). The match is case-sensitive.
// The target is Core's error key: the question form name for a composite question (QuestionSetsService.cs:410),
// and the generated name for a composite column (QuestionSetsService.cs:453).
function finding({ entry, first }: Collision): Finding {
  const target = entry.columnIndex === null ? (entry.owner ?? entry.name) : entry.name;
  return {
    target,
    message: `Core generates the name "${entry.name}" for "${entry.owner ?? ""}" at ${place(entry)}. ${capitalize(describeEntry(first))} has the same name.`,
  };
}

export const compositeSuffixConflict: Check = {
  id: "composite-suffix-conflict",
  level: "fail",
  source:
    "SchemeServe.QuestionSetsApi/BLL/QuestionSetsService.cs:403-413, :446-456; SchemeServe.QuestionSetsApi/Models/SchemeServeObjects/QuestionControlTypes.cs:163-290",
  title: "No generated name of a composite question equals another name",
  run: ({ nameIndex }) => {
    const found = saveCheckCollisions(nameIndex).filter(({ entry }) => entry.kind === "composite");
    return found.length === 0 ? passed() : failed(found.map(finding));
  },
};
