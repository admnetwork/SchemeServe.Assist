import type { AccessAllowed } from "../access";

// clarityProjectId is present only when the Worker configuration gives a Clarity project id (slice 2a Task 19).
export type Session =
  | { environment: string; accessGroup: string; userId: number; clarityProjectId?: string }
  | { mode: "local"; clarityProjectId?: string };

// A Clarity project id is letters and digits. The UI puts it in the URL of the Clarity script.
const CLARITY_PROJECT_ID = /^[A-Za-z0-9]{1,32}$/;

// The Clarity project id of the configuration, or undefined when the var is absent or not a valid id. No id means that
// Clarity is off.
export function clarityProjectId(value: string | undefined): string | undefined {
  return value !== undefined && CLARITY_PROJECT_ID.test(value) ? value : undefined;
}

// GET /apps/assist/api/session. The values come from the verified claims only.
// In local dev mode no claims exist, so the answer is { mode: "local" }.
export function session(access: AccessAllowed | "local", clarity?: string): Session {
  const extra = clarity === undefined ? {} : { clarityProjectId: clarity };
  if (access === "local") return { mode: "local", ...extra };
  return { environment: access.environment, accessGroup: access.accessGroup, userId: access.userId, ...extra };
}
