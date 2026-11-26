import { passed } from "../types";
import { shows, type StatusCheck } from "./types";

// Core runs the change for any target, including the current status. The rules run, and documents and emails go out.
// The comparison is exact, because Core writes the label text and the read-back compares the same text.
export const sameStatus: StatusCheck = {
  id: "same-status",
  title: "The same status again",
  source: "QA/BLL/CaseRecordCreationService.cs:2481-2485 (../SchemeServe.Core at 247c7db).",
  run: (input) =>
    input.target === input.status
      ? shows(input, "The status does not change. The rules run again, and documents and emails go out again.")
      : passed(),
};
