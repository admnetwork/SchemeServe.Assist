import { REAL_EMAIL_ENVIRONMENTS } from "../../environments";
import { passed } from "../types";
import { shows, type StatusCheck } from "./types";

// Core does not read sendAllEmailsTo, so emails go to the scheme's own recipients (R11).
// The check warns on labs, beta, and live, where these emails are real (REAL_EMAIL_ENVIRONMENTS).

export const emailsAreReal: StatusCheck = {
  id: "emails-are-real",
  title: "Real emails",
  source: "QA/BLL/CaseRecordCreationService.cs:2449-2496 (../SchemeServe.Core at 247c7db).",
  run: (input) => (REAL_EMAIL_ENVIRONMENTS.has(input.environment) ? shows(input, "Emails go to the scheme's own recipients.") : passed()),
};
