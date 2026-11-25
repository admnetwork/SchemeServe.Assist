import type { AccessAllowed } from "../access";

export type Session =
  | { environment: string; accessGroup: string; userId: number }
  | { mode: "local" };

// GET /apps/assist/api/session. The values come from the verified claims only.
// In local dev mode no claims exist, so the answer is { mode: "local" }.
export function session(access: AccessAllowed | "local"): Session {
  if (access === "local") return { mode: "local" };
  return { environment: access.environment, accessGroup: access.accessGroup, userId: access.userId };
}
