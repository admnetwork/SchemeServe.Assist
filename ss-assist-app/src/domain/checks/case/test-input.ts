import type { StatusCheckInput } from "./types";

// A synthetic input for the status warnings. It gives no warning except rule-test-open, which has no consequences.
// An override replaces a whole field.
export function statusInput(overrides: Partial<StatusCheckInput> = {}): StatusCheckInput {
  return {
    caseRecordId: 900101,
    status: "Quotation",
    referred: false,
    target: "User Saved",
    environment: "dev",
    consequences: { mayRun: 0, unanswered: 0 },
    ...overrides,
  };
}
