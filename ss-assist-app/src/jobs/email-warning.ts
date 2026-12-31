import type { Operation } from "../domain/proposal";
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

// The operations that can make the platform send emails. The Confirm box shows the email warning for them on labs and
// beta (artboard C05). A new quote sends emails when the scheme sets EmailOnCreation (slice 5 spec A8). An adjustment
// runs the same notifications (QA/BLL/CaseRecordCreationService.cs:819, :2158). A renewal goes through the same
// ProcessQuoteRequest (:286-290), so it runs them too.
export const EMAIL_OPERATIONS: ReadonlySet<Operation> = new Set<Operation>(["case.set-status", "quote.create", "quote.adjust", "quote.renew"]);
