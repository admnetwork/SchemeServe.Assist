import type { QuestionSet } from "../../question-set/types";
import { compositeOwner, describeEntry, entryPage, saveCheckCollisions, type Collision } from "../name-collisions";
import { capitalize, SAVE_FAILS } from "../plain-words";
import { failed, passed, type Check, type Finding } from "../types";

// Core refuses a save when a name that it generates for a composite type is already in its list of names.
// The list holds the names that come before in Core's order, so a later question with a generated name is a
// uniqueness error instead (see unique-form-name). The match is case-sensitive.
// The target is Core's error key: the question form name for a composite question (QuestionSetsService.cs:410),
// and the generated name for a composite column (QuestionSetsService.cs:453).
function finding({ entry, first }: Collision, set: QuestionSet): Finding {
  const target = entry.columnIndex === null ? (entry.owner ?? entry.name) : entry.name;
  const added = `SchemeServe adds the name ${entry.name} for ${compositeOwner(entry)} on ${entryPage(entry, set)}.`;
  return { target, message: `${added} ${capitalize(describeEntry(first, set))} already has this name. ${SAVE_FAILS}` };
}

export const compositeSuffixConflict: Check = {
  id: "composite-suffix-conflict",
  level: "fail",
  source:
    "SchemeServe.QuestionSetsApi/BLL/QuestionSetsService.cs:403-413, :446-456; SchemeServe.QuestionSetsApi/Models/SchemeServeObjects/QuestionControlTypes.cs:163-290",
  title: "No form name is the same as a name that SchemeServe adds for a question with parts",
  run: ({ set, nameIndex }) => {
    const found = saveCheckCollisions(nameIndex).filter(({ entry }) => entry.kind === "composite");
    return found.length === 0 ? passed() : failed(found.map((collision) => finding(collision, set)));
  },
};
