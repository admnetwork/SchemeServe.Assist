import { REAL_EMAIL_ENVIRONMENTS, type EnvironmentName } from "../domain/environments";

// The email warning, from artboard C05. Core does not read sendAllEmailsTo, so the platform sends emails to the
// scheme's own recipients (CaseRecordCreationService.cs:2449-2496, R11). A new quote sends emails only when the
// scheme sets EmailOnCreation (CaseRecordCreationService.cs:2156-2210, slice 5 spec A8). The words fit a status change
// and a quote, and name no recipient. design/README.md records the difference from C05.
export function emailWarning(environment: EnvironmentName): string | null {
  return REAL_EMAIL_ENVIRONMENTS.has(environment)
    ? `On ${environment} the emails that the platform sends are real: they go to the scheme's own recipients, not to a test inbox.`
    : null;
}
