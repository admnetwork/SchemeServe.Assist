import { ENVIRONMENTS, TEMPLATE_FILE_ORIGINS, TEMPLATE_FILE_PATH } from "../environments";

// The route names of the session log (slice 13 Task 21). A name comes from this list only, never from a URL: a URL can hold a
// search text, an id, or a file name. A URL that is not in the list gets the name "other".
// A new route needs a line here. session-log.test.ts in src/client checks each route of the allow list.

export type RequestAction = "read" | "write" | "check" | "sign-in" | "model" | "convert" | "usage";
type Method = "GET" | "POST" | "PUT" | "PATCH";

const ROUTES = [
  ["GET", "/agents", "read"],
  ["GET", "/agents/{id}", "read"],
  ["GET", "/cases/{id}/history", "read"],
  ["GET", "/cases/caserecords", "read"],
  ["GET", "/cases/caserecords/{id}", "read"],
  ["GET", "/cases/caserecords/{id}/answers", "read"],
  ["GET", "/cases/caserecords/{id}/matrix", "read"],
  ["GET", "/cases/caserecords/{id}/referrals", "read"],
  ["GET", "/clients", "read"],
  ["GET", "/clients/{id}", "read"],
  ["GET", "/datalookups", "read"],
  ["GET", "/datalookups/{id}", "read"],
  ["POST", "/datalookups", "write"],
  ["POST", "/datalookups/fromfile", "write"],
  ["PUT", "/datalookups/{id}", "write"],
  ["GET", "/documents", "read"],
  ["POST", "/documents", "write"],
  ["GET", "/documenttemplates", "read"],
  ["GET", "/documenttemplates/{id}", "read"],
  ["POST", "/documenttemplates", "write"],
  ["POST", "/documenttemplates/{id}:uploaddocument", "write"],
  ["GET", "/emails/templates", "read"],
  ["GET", "/emails/templates/{id}", "read"],
  ["PATCH", "/emails/templates/{id}", "write"],
  ["GET", "/endorsements", "read"],
  ["GET", "/endorsements/{id}", "read"],
  ["POST", "/endorsements", "write"],
  ["PATCH", "/endorsements/{id}", "write"],
  ["POST", "/fileuploads/upload", "write"],
  ["GET", "/insurers", "read"],
  ["GET", "/insurers/{id}", "read"],
  ["POST", "/insurers", "write"],
  ["POST", "/interfaceaccess/access", "write"],
  ["POST", "/interfaceaccess/access/{accessId}:release", "write"],
  ["POST", "/logs/search/adm", "read"],
  ["GET", "/questionsets/{id}", "read"],
  ["GET", "/questionsets/scheme/{id}", "read"],
  ["GET", "/questionsets/scheme/{id}/saved", "read"],
  ["GET", "/questionsets/scheme/{id}/published", "read"],
  ["POST", "/questionsets/scheme/{id}", "write"],
  ["POST", "/questionsets/scheme/{id}:publish", "write"],
  ["GET", "/quote/schemes/{id}:initialise", "read"],
  ["POST", "/quote", "write"],
  ["POST", "/quote/adjustment", "write"],
  ["POST", "/quote/renewal", "write"],
  ["POST", "/quote/{id}:setstatus", "write"],
  ["POST", "/quote/{id}:setoncover", "write"],
  ["POST", "/quote/{id}:proceed", "write"],
  ["POST", "/quote/{requestId}:validate-all", "check"],
  ["GET", "/ratings", "read"],
  ["GET", "/ratings/{id}", "read"],
  ["GET", "/ratings/drafts", "read"],
  ["GET", "/ratings/drafts/{id}", "read"],
  ["POST", "/ratings", "write"],
  ["GET", "/riskgroups/scheme/{id}", "read"],
  ["GET", "/rules", "read"],
  ["GET", "/rules/{id}", "read"],
  ["POST", "/rules", "write"],
  ["PATCH", "/rules/{id}", "write"],
  ["GET", "/schemes", "read"],
  ["GET", "/schemes/{id}", "read"],
  ["POST", "/schemes", "write"],
  ["GET", "/users/self", "read"],
  ["POST", "/auth/refresh", "sign-in"],
  // The routes of the Assist Worker.
  ["POST", "/apps/assist/api/act", "model"],
  ["POST", "/apps/assist/api/chat", "model"],
  ["POST", "/apps/assist/api/transcribe", "model"],
  ["POST", "/apps/assist/api/convert", "convert"],
  ["POST", "/apps/assist/api/usage", "usage"],
] as const satisfies readonly (readonly [Method, `/${string}`, RequestAction])[];

type Route = (typeof ROUTES)[number];

export const OTHER_ROUTE = "other";
// The file of a document template, from the signed link to the storage account.
const TEMPLATE_FILE = "GET {template file}";
export type RouteName = `${Route[0]} ${Route[1]}` | typeof OTHER_ROUTE | typeof TEMPLATE_FILE;
export type RouteOfRequest = Readonly<{ name: RouteName; action: RequestAction }>;

const PARTS: Readonly<Record<string, string>> = {
  "{id}": "[0-9]{1,10}",
  "{requestId}": "[0-9a-fA-F-]{36}",
  "{accessId}": "[A-Za-z0-9+]{1,256}={0,2}",
};

const TABLE = ROUTES.map(([method, template, action]) => ({
  method,
  pattern: new RegExp(`^${template.replace(/\{\w+\}/g, (part) => PARTS[part])}$`),
  route: { name: `${method} ${template}` as RouteName, action },
}));

export const ROUTE_NAMES: readonly RouteName[] = [...TABLE.map(({ route }) => route.name), TEMPLATE_FILE, OTHER_ROUTE];

const BASES = Object.values(ENVIRONMENTS).map(({ base }) => base);
const TEMPLATE_FILES = Object.values(TEMPLATE_FILE_ORIGINS).map((origin) => `${origin}${TEMPLATE_FILE_PATH}`);

// url is a path, or a URL of a SchemeServe API or of a template file. The result holds no part of it.
export function routeOf(method: string, url: string): RouteOfRequest {
  if (method === "GET" && TEMPLATE_FILES.some((start) => url.startsWith(start))) return { name: TEMPLATE_FILE, action: "read" };
  const base = BASES.find((known) => url.startsWith(`${known}/`)) ?? "";
  const [route] = url.slice(base.length).split("?", 1);
  const path = route.replace(/\/$/, "");
  const found = TABLE.find((entry) => entry.method === method && entry.pattern.test(path));
  return found?.route ?? { name: OTHER_ROUTE, action: method === "GET" ? "read" : "write" };
}
