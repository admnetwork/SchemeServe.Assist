import { canSend } from "../../src/client/allowlist";
import { isAuthRoute, isSafePath } from "../../src/client/api";
import { ENVIRONMENTS, isKnownBase, type EnvironmentName } from "../../src/domain/environments";
import { OTHER_ROUTE, routeOf } from "../../src/domain/session-log/routes";
import type { MockFile, NamedMock } from "./mocks";

// The filter of pnpm e2e:capture (slice 5 Task 31). It is pure: it sends nothing and writes nothing. It decides which
// requests of the browser may go out, and which replies become mocks. It is closed by default.
// - Requests: the UI, and the API base of the chosen environment. There, canSend of src/client/allowlist.ts decides, with
//   a read-only session. So a GET, sign-in, and a POST that only reads may go out, and each write is aborted. The check of
//   a quote is aborted too, because SchemeServe keeps a copy of its request, with client data (Nic, 2026-12-31). Its mock
//   is a made-up Valid reply, the same as in the synthetic corpus.
// - Replies: only a GET reply is saved. Sign-in and GET /users/self are never saved, because e2e/data/signIn.ts mocks
//   them. A reply that holds something like a credential is not saved.
// - A mock holds the route, the query, the status, and the data. It never holds a header.
// - A note names a route from the route list of the session log, never an id, a query, or a body.
//
// How findMock (mocks.ts) serves the right reply:
// - The route of a mock is the real path, not a template. So two records of one route each keep their own reply.
// - The query of a mock is the whole query. The mock with the most query values wins, so an exact match always wins.
// - The mock of a client search leaves the search text out. The text is the client name that the model read, so a mock
//   with it would stop a run that reads the name in another way (Nic, 2026-12-31).
// - A repeated GET gives one mock. A good reply replaces an error reply. Else the first reply stays, with a note.
// - An error that lasts, such as 404, is saved with its status, because the UI can depend on it. An error that passes, a
//   sign-in error, a redirect, and a good reply that is not JSON are not saved. A note names each one.

export type CaptureScope = { environment: EnvironmentName; uiOrigin: string };

export type CaptureDecision = { action: "allow"; save: boolean } | { action: "abort"; reason: "refused" | "check" | "other-environment" | "outside" };

// body is null when the body could not be read.
export type CaptureReply = { url: string; status: number; body: string | null };

export type CaptureResult = { mocks: NamedMock[]; notes: string[] };

const abort = (reason: "refused" | "check" | "other-environment" | "outside"): CaptureDecision => ({ action: "abort", reason });
const allow = (save: boolean): CaptureDecision => ({ action: "allow", save });

const CHECK_ROUTE = "POST /quote/{requestId}:validate-all";
const CHECK_MOCK: NamedMock = {
  name: "quote-validate-all.json",
  file: { openapi: { api: "QuoteApi", method: "POST", route: "/quote/{requestId}:validate-all", tag: "Validation" }, data: { status: "Valid", questions: {}, pages: {} } },
};

function isSelf(path: string): boolean {
  return /^\/users\/self\/?$/i.test(path);
}

export function decideRequest(scope: CaptureScope, method: string, address: string): CaptureDecision {
  if (!URL.canParse(address)) return abort("outside");
  const url = new URL(address);
  if (url.origin === scope.uiOrigin) return allow(false);
  const { base } = ENVIRONMENTS[scope.environment];
  if (url.origin !== base) return abort(isKnownBase(url.origin) ? "other-environment" : "outside");
  if (method === "OPTIONS") return allow(false);
  const path = `${url.pathname}${url.search}`;
  if (!isSafePath(path) || !canSend({ base, environment: scope.environment, readOnly: true }, method, path)) return abort("refused");
  if (method === "POST" && routeName(method, address) === CHECK_ROUTE) return abort("check");
  if (method !== "GET") return allow(false);
  // The API client refuses each GET under /auth before canSend, so no such GET is part of a run.
  if (isAuthRoute(path)) return abort("refused");
  return allow(!isSelf(url.pathname));
}

// The name of a route for a note. It holds no part of the URL.
function routeName(method: string, url: string): string {
  const { name } = routeOf(method, url);
  return name === OTHER_ROUTE ? `a ${/^[A-Z]{1,10}$/.test(method) ? method : "request"} route that Assist does not list` : name;
}

const CREDENTIAL_TEXT: readonly RegExp[] = [
  // A JWT.
  /\beyJ[\w-]{4,}\.[\w-]{4,}\.[\w-]*/,
  /\bbearer\s+[\w.~+/=-]{8,}/i,
  // The signature of a signed link to a file.
  /[?&]sig=/i,
];
const CREDENTIAL_FIELD = /(?:token|jwt|password|secret|apikey|authorization|cookie)$/;

function hasCredentialText(text: string): boolean {
  return CREDENTIAL_TEXT.some((pattern) => pattern.test(text));
}

export function holdsCredential(value: unknown): boolean {
  if (typeof value === "string") return hasCredentialText(value);
  if (Array.isArray(value)) return value.some(holdsCredential);
  if (typeof value !== "object" || value === null) return false;
  return Object.entries(value).some(([key, item]) => {
    const field = key.toLowerCase().replace(/[^a-z0-9]/g, "");
    return hasCredentialText(key) || (typeof item === "string" && item !== "" && CREDENTIAL_FIELD.test(field)) || holdsCredential(item);
  });
}

// 401 and 403 differ: a 401 starts a refresh of the token, so a replay of it would never end. A 403 is an answer.
const PASSING_ERRORS: ReadonlySet<number> = new Set([401, 408, 425, 429]);

function isGood(status: number): boolean {
  return status >= 200 && status < 300;
}

type Outcome = { file: MockFile } | { reason: string };

function outcomeOf(reply: CaptureReply): Outcome {
  const { status, body } = reply;
  if (status === 0 || body === null) return { reason: "Assist could not read the reply" };
  if (!isGood(status) && (status < 400 || status >= 500 || PASSING_ERRORS.has(status))) return { reason: `HTTP ${status}` };
  let data: unknown = null;
  try {
    data = JSON.parse(body);
  } catch {
    // A 204 has no body. The API client reads only the status of an error with no JSON body.
    if (isGood(status) && status !== 204) return { reason: "the reply is not JSON" };
  }
  const url = new URL(reply.url);
  const query: Record<string, string> = {};
  // findMock reads the first value of a name.
  for (const name of url.searchParams.keys()) query[name] = url.searchParams.get(name) ?? "";
  if (/^\/clients\/?$/i.test(url.pathname)) delete query.search;
  if (holdsCredential([url.pathname, query, data])) return { reason: "it holds something that looks like a credential" };
  return {
    file: {
      openapi: { method: "GET", route: url.pathname, ...(status === 200 ? {} : { status }) },
      ...(Object.keys(query).length === 0 ? {} : { query }),
      data,
    },
  };
}

function keyOf(file: MockFile): string {
  return JSON.stringify([file.openapi.route, Object.entries(file.query ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))]);
}

// "GET /quote/schemes/{id}:initialise" gives "quote-schemes-id-initialise". It holds no id and no search text, because
// a report prints the name of a mock that no call used.
function fileStem(url: string): string {
  const { name } = routeOf("GET", url);
  return name.replace(/^GET /, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

// The file that the person adds for a POST. "POST /logs/search/adm" gives "logs-search-adm.json".
function handFile(route: string): string {
  const stem = route.replace(/^POST /, "").replace(/\{\w+\}/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `mocks/${stem}.json`;
}

type Saved = { file: MockFile; stem: string; route: string; differs: boolean };

function times(count: number): string {
  return count === 1 ? "1 time" : `${count} times`;
}

/** What one capture saw: the mocks to write, and the notes for the person. */
export class CaptureLog {
  readonly #saved = new Map<string, Saved>();
  readonly #notSaved = new Set<string>();
  readonly #byHand = new Set<string>();
  readonly #blocked = new Map<string, number>();
  #checks = 0;
  readonly #sockets = new Map<string, number>();

  constructor(readonly scope: CaptureScope) {}

  // decideRequest, with a record of each aborted request and of each POST that needs a mock by hand.
  decide(method: string, address: string): CaptureDecision {
    const decision = decideRequest(this.scope, method, address);
    if (decision.action === "abort" && decision.reason === "check") {
      this.#checks += 1;
    } else if (decision.action === "abort") {
      const what =
        decision.reason === "outside"
          ? `${URL.canParse(address) ? new URL(address).host : "an unknown host"} (%, not the SchemeServe API)`
          : `${routeName(method, address)} (%, ${decision.reason === "refused" ? "not a read" : "other environment"})`;
      this.#blocked.set(what, (this.#blocked.get(what) ?? 0) + 1);
    } else if (method === "POST" && new URL(address).origin !== this.scope.uiOrigin && !isAuthRoute(new URL(address).pathname)) {
      this.#byHand.add(routeName(method, address));
    }
    return decision;
  }

  // Only the UI may open a WebSocket: Vite uses one in local dev. Assist opens no WebSocket to SchemeServe.
  blocksSocket(address: string): boolean {
    return !URL.canParse(address) || new URL(address).origin !== this.scope.uiOrigin.replace(/^http/, "ws");
  }

  addSocket(address: string): void {
    const host = URL.canParse(address) ? new URL(address).host : "an unknown host";
    this.#sockets.set(host, (this.#sockets.get(host) ?? 0) + 1);
  }

  // Adds the reply of a GET. It checks the URL again, so a reply that must not be saved cannot get in.
  add(reply: CaptureReply): void {
    const decision = decideRequest(this.scope, "GET", reply.url);
    if (decision.action === "abort" || !decision.save) return;
    const route = routeName("GET", reply.url);
    const outcome = outcomeOf(reply);
    if ("reason" in outcome) {
      this.#notSaved.add(`${route} (${outcome.reason})`);
      return;
    }
    const { file } = outcome;
    const key = keyOf(file);
    const held = this.#saved.get(key);
    if (held === undefined) {
      this.#saved.set(key, { file, stem: fileStem(reply.url), route, differs: false });
      return;
    }
    if (JSON.stringify([held.file.openapi.status, held.file.data]) === JSON.stringify([file.openapi.status, file.data])) return;
    held.differs = true;
    if (!isGood(held.file.openapi.status ?? 200) && isGood(file.openapi.status ?? 200)) held.file = file;
  }

  result(): CaptureResult {
    const counts = new Map<string, number>();
    const mocks = [...this.#saved.values()].map(({ file, stem }) => {
      const count = (counts.get(stem) ?? 0) + 1;
      counts.set(stem, count);
      return { name: `${stem}${count === 1 ? "" : `-${count}`}.json`, file };
    });
    const differs = new Set([...this.#saved.values()].filter((item) => item.differs).map((item) => item.route));
    return {
      mocks: this.#checks > 0 ? [...mocks, CHECK_MOCK] : mocks,
      notes: [
        ...(this.#checks > 0 ? [`Blocked: ${CHECK_ROUTE} (${times(this.#checks)}, the check of a quote). The mock is a made-up Valid reply.`] : []),
        ...[...this.#byHand].map((route) => `Needs a mock by hand: ${route}. Add ${handFile(route)}. Its data must be the real reply of this capture.`),
        ...[...this.#notSaved].map((text) => `Not saved: ${text}.`),
        ...[...differs].map((route) => `${route} gave different replies to the same request. The mock holds the first good reply.`),
        ...[...this.#blocked].map(([text, count]) => `Blocked: ${text.replace("%", times(count))}.`),
        ...[...this.#sockets].map(([host, count]) => `Blocked: a WebSocket to ${host} (${times(count)}).`),
      ],
    };
  }
}
