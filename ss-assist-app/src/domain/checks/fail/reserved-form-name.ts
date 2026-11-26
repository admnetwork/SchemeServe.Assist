import { isReservedName } from "../../question-set/reserved-names";
import { describeEntry } from "../name-collisions";
import { capitalize, SAVE_FAILS } from "../plain-words";
import { newNames, savedNamesNotRead } from "../new-names";
import { failed, passed, type Check } from "../types";

// Core refuses a save when a question name, or a "<question>_<column>" name of a multi-row question, is in its
// reserved list and the last saved set does not have it (QuestionSetsService.cs:377-381, :419-425).
// The match is exact and case-sensitive. The target is the name, as in Core's error key.
export const reservedFormName: Check = {
  id: "reserved-form-name",
  level: "fail",
  source: "SchemeServe.QuestionSetsApi/BLL/QuestionSetsService.cs:23-292, :352-368, :377-381, :415-425",
  title: "No new form name is one that SchemeServe keeps for its own use",
  savedOnly: true,
  run: ({ set, nameIndex, savedNames }) => {
    if (savedNames === null) return savedNamesNotRead();
    const found = newNames(nameIndex, savedNames).filter((entry) => isReservedName(entry.name));
    if (found.length === 0) return passed();
    return failed(found.map((entry) => ({ target: entry.name, message: `${capitalize(describeEntry(entry, set))} has a form name that SchemeServe keeps for its own use. ${SAVE_FAILS}` })));
  },
};
