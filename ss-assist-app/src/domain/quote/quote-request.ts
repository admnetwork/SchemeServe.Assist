import { characterCount, SUBMISSION_MAX_CHARACTERS } from "../ingest/submission";
import type { QuoteAnswer } from "./quote-answers";

// A quote request (slice 5 Task 21): the JSON body of a POST /quote/ call, such as a body from Postman. Code reads it
// with no model call. The shape is Core's NewQuoteRequest (QA/Models/CaseRecordCreation/NewQuoteRequest.cs:10-20), with
// Answers of {questionName, value} (QA/Models/Answer.cs:15-16). Key names match with no regard to case, as ASP.NET
// binding does.
// In this task a body with CaseId is refused. Adjustment and renewal bodies come in Task 25.
// The body and its answers stay in React state only. A refusal holds answer names and ids only, never a value.

// cover holds the cover dates as written. Task 22 checks their form. clientId and agentId are the ids as written, when
// they are whole numbers. nullNames are the names of the answers whose value is null. Assist leaves them out.
export type QuoteRequest = {
  kind: "new-business";
  schemeId: number;
  answers: QuoteAnswer[];
  nullNames: string[];
  cover: { inceptionDate?: string; expiryDate?: string };
  clientId?: number;
  agentId?: number;
};

// The refusals of the whole file. position counts the answers from 1. given is the SchemeId of the body as an id. A
// SchemeId that is not an id gives "not-scheme-id", which holds no value of the body.
export type QuoteRequestRefusal =
  | { kind: "not-json" }
  | { kind: "not-object" }
  | { kind: "too-long" }
  | { kind: "case-later" }
  | { kind: "no-scheme" }
  | { kind: "other-scheme"; given: number; open: number }
  | { kind: "not-scheme-id" }
  | { kind: "no-answers" }
  | { kind: "no-name"; position: number }
  | { kind: "value"; name: string }
  | { kind: "duplicate"; names: string[] }
  // A .json file in a drop of several files. The drop gives this refusal. A quote request goes on its own.
  | { kind: "with-other-files" };

export type QuoteRequestResult = { ok: true; request: QuoteRequest } | { ok: false; refusal: QuoteRequestRefusal };

// What the body is read against: the open scheme.
export type QuoteRequestContext = { schemeId: number };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// The value of a key with no regard to case. The first key that matches gives the value.
function field(object: Record<string, unknown>, name: string): unknown {
  const wanted = name.toLowerCase();
  for (const key of Object.keys(object)) if (key.toLowerCase() === wanted) return object[key];
  return undefined;
}

function present(value: unknown): boolean {
  return value !== undefined && value !== null;
}

// An id as Core binds it: Newtonsoft reads an int from a number or from a string of digits.
function idOf(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isSafeInteger(value) && value >= 0 ? value : undefined;
  if (typeof value === "string" && /^\d{1,15}$/.test(value)) return Number(value);
  return undefined;
}

function refuse(refusal: QuoteRequestRefusal): QuoteRequestResult {
  return { ok: false, refusal };
}

export function parseQuoteRequest(text: string, context: QuoteRequestContext): QuoteRequestResult {
  if (characterCount(text) > SUBMISSION_MAX_CHARACTERS) return refuse({ kind: "too-long" });
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return refuse({ kind: "not-json" });
  }
  if (!isObject(parsed)) return refuse({ kind: "not-object" });
  if (present(field(parsed, "CaseId"))) return refuse({ kind: "case-later" });
  const schemeId = field(parsed, "SchemeId");
  if (!present(schemeId)) return refuse({ kind: "no-scheme" });
  const given = idOf(schemeId);
  if (given === undefined) return refuse({ kind: "not-scheme-id" });
  if (given !== context.schemeId) return refuse({ kind: "other-scheme", given, open: context.schemeId });
  const list = field(parsed, "Answers");
  if (!Array.isArray(list)) return refuse({ kind: "no-answers" });

  const answers: QuoteAnswer[] = [];
  const nullNames: string[] = [];
  const seen = new Map<string, string>();
  for (const [index, item] of list.entries()) {
    const name = isObject(item) ? field(item, "questionName") : undefined;
    if (!isObject(item) || typeof name !== "string" || name === "") return refuse({ kind: "no-name", position: index + 1 });
    const earlier = seen.get(name.toLowerCase());
    if (earlier !== undefined) return refuse({ kind: "duplicate", names: [earlier, name] });
    seen.set(name.toLowerCase(), name);
    // A missing value binds as null in Core.
    const value = field(item, "value");
    if (value === undefined || value === null) nullNames.push(name);
    else if (typeof value === "string") answers.push({ questionName: name, value });
    else return refuse({ kind: "value", name });
  }

  const cover: QuoteRequest["cover"] = {};
  const inception = field(parsed, "InceptionDate");
  const expiry = field(parsed, "ExpiryDate");
  if (typeof inception === "string") cover.inceptionDate = inception;
  if (typeof expiry === "string") cover.expiryDate = expiry;
  const request: QuoteRequest = { kind: "new-business", schemeId: context.schemeId, answers, nullNames, cover };
  const clientId = idOf(field(parsed, "ClientId"));
  const agentId = idOf(field(parsed, "AgentId"));
  if (clientId !== undefined) request.clientId = clientId;
  if (agentId !== undefined) request.agentId = agentId;
  return { ok: true, request };
}

// The note of a read body: the count of answers read, and the names of the answers left out with a null value.
export function requestNote(request: QuoteRequest): string {
  const count = request.answers.length;
  const read = `${count} ${count === 1 ? "answer" : "answers"} read.`;
  if (request.nullNames.length === 0) return read;
  return `${read} Left out, because the value is null: ${request.nullNames.join(", ")}.`;
}
