import { passed } from "../types";
import { shows, type StatusCheck } from "./types";

// Core refuses On Cover for a referred record, but an Administrator skips the guard.
export const referredToOnCover: StatusCheck = {
  id: "referred-to-on-cover",
  title: "On Cover for a referred case",
  source: "QA/BLL/CaseRecordCreationService.cs:2501-2506, :2513-2516 (../SchemeServe.Core at 247c7db).",
  run: (input) =>
    input.target === "On Cover" && input.referred
      ? shows(input, "This case is referred. Core lets an Administrator set it On Cover anyway.")
      : passed(),
};
