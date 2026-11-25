import { ENVIRONMENTS, isKnownBase, type EnvironmentName } from "./environments";

export type WriteScope = { base: string; environment: EnvironmentName; readOnly: boolean };

// The two POST routes that a read-only session needs to sign in and to keep its token.
// Only auth.ts sends them. createApiClient refuses every /auth route before it calls canSend.
const AUTH_ROUTES = new Set(["/auth/token", "/auth/refresh"]);

// The base must also be the table's base for the named environment.
// Without this check, a live base under the name "dev" could get a write.
export function canWrite(session: WriteScope): boolean {
  return (
    isKnownBase(session.base) &&
    Object.hasOwn(ENVIRONMENTS, session.environment) &&
    ENVIRONMENTS[session.environment].base === session.base &&
    session.environment !== "live" &&
    !session.readOnly
  );
}

// A call goes only to a known base. A call other than GET also needs canWrite,
// except POST to an exact auth route.
export function canSend(session: WriteScope, method: string, path: string): boolean {
  if (!isKnownBase(session.base)) return false;
  if (method === "GET") return true;
  if (method === "POST" && AUTH_ROUTES.has(path)) return true;
  return canWrite(session);
}
