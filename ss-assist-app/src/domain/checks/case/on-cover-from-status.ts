import { passed } from "../types";
import { shows, type StatusCheck } from "./types";

// Core lets a user below Administrator set On Cover only from these statuses. An Administrator skips the guard.
const ON_COVER_FROM: ReadonlySet<string> = new Set(["Pending", "Quotation", "User Saved"]);

export const onCoverFromStatus: StatusCheck = {
  id: "on-cover-from-status",
  title: "On Cover from a status that Core refuses below Administrator",
  source: "QA/BLL/CaseRecordCreationService.cs:2507-2511 (../SchemeServe.Core at 247c7db).",
  run: (input) =>
    input.target === "On Cover" && !ON_COVER_FROM.has(input.status)
      ? shows(input, "Core refuses this for a user below Administrator. Check that this is intended.")
      : passed(),
};
