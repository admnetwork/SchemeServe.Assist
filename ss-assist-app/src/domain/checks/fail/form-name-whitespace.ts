import { hasWhiteSpace } from "../../question-set/whitespace";
import { describeEntry } from "../name-collisions";
import { capitalize, SAVE_FAILS } from "../plain-words";
import { newNames, savedNamesNotRead } from "../new-names";
import { failed, passed, type Check } from "../types";

// Core refuses a save when a question name, or a "<question>_<column>" name of a multi-row question, has a character
// that .NET char.IsWhiteSpace accepts and the last saved set does not have the name
// (QuestionSetsService.cs:397-401, :440-444). The target is the name, as in Core's error key.
export const formNameWhitespace: Check = {
  id: "form-name-whitespace",
  level: "fail",
  source: "SchemeServe.QuestionSetsApi/BLL/QuestionSetsService.cs:352-368, :397-401, :415, :440-444",
  title: "No new form name has a space or another blank character",
  savedOnly: true,
  run: ({ set, nameIndex, savedNames }) => {
    if (savedNames === null) return savedNamesNotRead();
    const found = newNames(nameIndex, savedNames).filter((entry) => hasWhiteSpace(entry.name));
    if (found.length === 0) return passed();
    return failed(
      found.map((entry) => ({
        target: entry.name,
        message: `${capitalize(describeEntry(entry, set))} has a space or another blank character in its form name. ${SAVE_FAILS}`,
      })),
    );
  },
};
