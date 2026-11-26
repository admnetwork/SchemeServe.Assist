import { ENVIRONMENTS, isKnownBase, type EnvironmentName } from "./environments";

export type WriteScope = { base: string; environment: EnvironmentName; readOnly: boolean };

// The two POST routes that a read-only session needs to sign in and to keep its token.
// Only auth.ts sends them. createApiClient refuses every /auth route before it calls canSend.
const AUTH_ROUTES = new Set(["/auth/token", "/auth/refresh"]);

// The largest value of a C# int. Core binds the scheme id of a route to an int.
// schemes.ts imports it, so that a scheme id has one upper limit.
export const MAX_ID = 2_147_483_647;

// The only routes that get a call other than GET, apart from the auth routes.
// The id is a whole number from 1, with no leading zero. A route has no query.
// Save: QSA/Controllers/QuestionSetsController.cs:164-184. Publish: QuestionSetsController.cs:192-221.
export const WRITE_ROUTES: readonly Readonly<{ method: "POST"; pattern: RegExp }>[] = Object.freeze([
  Object.freeze({ method: "POST", pattern: /^\/questionsets\/scheme\/([1-9][0-9]{0,9})\/$/ }),
  Object.freeze({ method: "POST", pattern: /^\/questionsets\/scheme\/([1-9][0-9]{0,9}):publish$/ }),
]);

function isWriteRoute(method: string, path: string): boolean {
  return WRITE_ROUTES.some((route) => {
    if (route.method !== method) return false;
    const match = route.pattern.exec(path);
    return match !== null && Number(match[1]) <= MAX_ID;
  });
}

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

// The obsolete route GET questionsets/scheme/{id}/{fileName} can save a set. For the default file, Core saves a new
// set when the file is missing (QSA/Controllers/QuestionSetsController.cs:139-155, QSA/DAL/QuestionSetsData.cs:345-356).
// So a GET under questionsets/scheme/{id}/ may name only "saved" or "published". Core routes ignore case.
const SCHEME_SET_ROUTE = /^\/questionsets\/scheme\/[^/]+\/(.+)$/i;

function isDeniedRead(path: string): boolean {
  const query = path.indexOf("?");
  const route = query === -1 ? path : path.slice(0, query);
  const match = SCHEME_SET_ROUTE.exec(route);
  if (match === null) return false;
  const version = match[1].toLowerCase();
  return version !== "saved" && version !== "published";
}

// A call goes only to a known base. POST to an exact auth route needs nothing more.
// A GET goes out unless isDeniedRead refuses it.
// Any other call that is not GET must match WRITE_ROUTES and also needs canWrite.
export function canSend(session: WriteScope, method: string, path: string): boolean {
  if (!isKnownBase(session.base)) return false;
  if (method === "GET") return !isDeniedRead(path);
  if (method === "POST" && AUTH_ROUTES.has(path)) return true;
  return isWriteRoute(method, path) && canWrite(session);
}
