import type { Operation } from "../proposal";
import { isGuid, WORKFLOWS, type Workflow } from "../usage/event";
import { routeOf, type RequestAction, type RouteName } from "./routes";

// The session log (slice 13 Task 21). Spec: docs/specs/doing/slice-13-chat-and-generation.md, "Debug and feedback".
// It is a list in page memory of what Assist did. A line has fixed fields only, and no text of a person, a record, a reply,
// or an error. Each field is a value of a list in this folder, a number in a range, or a GUID. add checks this for each line,
// so a value that is not in a list becomes "other" or goes away. Add no field with free text.

export const MAX_LINES = 500;
// The longest time of a line: one day. A larger number is not a time of a request.
const MAX_MS = 86_400_000;

export const ERROR_CODES = [
  // The failures of the SchemeServe client (ApiFailureKind in src/client/api.ts).
  "signed-out", "unknown-base", "bad-path", "auth-route", "read-only", "no-token", "network", "unauthorized", "unauthorized-after-send",
  "timeout", "session-ended", "http", "bad-json", "bad-request",
  // The codes of the Assist Worker (error-codes.test.ts in src/worker/ checks them) and of a chat reply (src/domain/chat/stream.ts, src/ui/chat/send-chat.ts).
  "access_unavailable", "bad-reply", "bad_request", "conversion_failed", "convert_unavailable", "failed", "forbidden", "forbidden_origin",
  "internal", "invalid_proposal", "limit_unavailable", "limited-token", "lost", "method_not_allowed", "no_account", "no-binding", "not_convertible", "not_found", "not-hidden",
  "rate-limited", "rate_limited", "refused", "time-limit", "too-large", "too_large", "too_large_for_model", "too_long", "too-many-requests",
  "unauthenticated", "unavailable", "unknown_environment", "unreachable", "unreadable-audio", "unreadable_body", "unsupported_media_type",
  "unsupported_type",
  // The other ends of a chat turn or a tool.
  "cut", "stopped", "dropped", "incomplete", "not-opened", "not-read", "unexpected", "model-calls", "repeated-call", "many-calls", "repeated",
  // The states of a step that is not done.
  "step-failed", "step-held", "step-not-run", "step-outcome-unknown",
  "other",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const errorCodeOf = (value: unknown): ErrorCode => ERROR_CODES.find((code) => code === value) ?? "other";

// A record, so that a new operation without a line here does not compile.
const OPERATIONS: Readonly<Record<Operation, true>> = {
  create: true,
  update: true,
  delete: true,
  "question-set.save": true,
  "question-set.publish": true,
  "scheme.add-insurer": true,
  "case.set-status": true,
  "quote.create": true,
  "quote.adjust": true,
  "quote.renew": true,
  "case.attach-file": true,
  "rules.update": true,
  "ratings.replace": true,
  "endorsements.update": true,
  "email-templates.update": true,
  "notes.move": true,
};

// sent: a SchemeServe call that went out. not-sent: the client refused it first. An Assist call has its workflow.
export type RequestStage = "sent" | "not-sent" | Workflow;
const REQUEST_STAGES: readonly RequestStage[] = ["sent", "not-sent", ...WORKFLOWS];

export type LogLine = Readonly<{
  // The time of the end, in milliseconds since 1970.
  at: number;
  action: RequestAction | "step" | "tool" | "chat" | "other";
  // The stage of a request, the operation of a step, the name of a tool, or "reply" for the chat.
  stage: string;
  route?: RouteName;
  status?: number;
  ms?: number;
  code?: ErrorCode;
  correlationId?: string;
  // The number of an Assist call in this page. Two lines with one number are one call: the status first, then its body.
  call?: number;
}>;

// method, url, and name are for the lists only. A line never holds them.
export type LogInput = Readonly<
  (
    | { kind: "request"; method: string; url: string; stage: RequestStage }
    | { kind: "step"; operation: Operation }
    // tools is the registry of the chat tools. The model gives name, so the line takes the name of the registry.
    | { kind: "tool"; name: string; tools: readonly Readonly<{ name: string }>[] }
    | { kind: "chat" }
  ) & { status?: number; ms?: number; code?: ErrorCode; correlationId?: string; call?: number }
>;

function sourceOf(input: LogInput): Pick<LogLine, "action" | "stage" | "route"> {
  switch (input.kind) {
    case "request": {
      const { name, action } = routeOf(input.method, input.url);
      return { action, stage: REQUEST_STAGES.find((stage) => stage === input.stage) ?? "other", route: name };
    }
    case "step":
      return { action: "step", stage: Object.keys(OPERATIONS).find((operation) => operation === input.operation) ?? "other" };
    case "tool":
      return { action: "tool", stage: input.tools.find(({ name }) => name === input.name)?.name ?? "unknown-tool" };
    case "chat":
      return { action: "chat", stage: "reply" };
    default:
      return { action: "other", stage: "other" };
  }
}

const isIn = (value: unknown, from: number, to: number): value is number => typeof value === "number" && value >= from && value <= to;

function lineOf(input: LogInput, at: number): LogLine {
  const { status, ms, code, correlationId, call } = input;
  return Object.freeze({
    at,
    ...sourceOf(input),
    ...(isIn(status, 100, 599) && Number.isInteger(status) ? { status } : {}),
    ...(isIn(ms, 0, MAX_MS) ? { ms: Math.round(ms) } : {}),
    ...(code === undefined ? {} : { code: errorCodeOf(code) }),
    ...(isGuid(correlationId) ? { correlationId } : {}),
    ...(isIn(call, 1, Number.MAX_SAFE_INTEGER) && Number.isInteger(call) ? { call } : {}),
  });
}

// dropped is the count of the older lines that went away.
export type SessionLogView = Readonly<{ lines: readonly LogLine[]; dropped: number }>;

export function createSessionLog(now: () => number = Date.now) {
  const lines: LogLine[] = [];
  let dropped = 0;
  return {
    add(input: LogInput): void {
      lines.push(lineOf(input, now()));
      if (lines.length <= MAX_LINES) return;
      lines.shift();
      dropped += 1;
    },
    read: (): SessionLogView => ({ lines: [...lines], dropped }),
  };
}

// The sentence for a reader of the log. Empty when the log has each line of the session.
export function droppedText(dropped: number): string {
  if (dropped === 0) return "";
  return `The log keeps the last ${MAX_LINES} lines of the session. ${dropped} older ${dropped === 1 ? "line" : "lines"} went away.`;
}
