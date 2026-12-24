// POST /apps/assist/api/usage (slice 14 Task 12). The browser sends one summary when a job ends, and the route gives one
// job-summary event. The entry (index.ts) delivers the event. This file never imports the sink.
// The body holds what the browser reports: the job id, the workflow, the outcome, and the numbers and the kind of the
// input. The site, the user, the environment, the host, and the times come from the token and the Worker. Spec:
// docs/specs/doing/slice-14-usage-cost-logging.md, "The usage event" and "Who measures each number".
//
// Statuses: 204 for a good summary. 405, 403, and 415 as in act.ts. 400 for a body with another key or a bad value, or
// over 4 KiB. 429 over the rate limit. 503 when the rate limit binding is absent or fails, so that a lost binding never
// removes the limit. The browser ignores each status. The route logs nothing.
// Local dev mode has no verified user, so it checks the body only. It uses no limit and gives no event.
//
// The rate limit binding. Source, read on 2026-12-24:
// https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/
// limit({ key }) resolves to { success }. The limit and the period are in wrangler.api.toml. The count is approximate,
// and each Cloudflare location has its own.

import { isEnvironmentName } from "../../domain/environments";
import { checkUsageEvent, USAGE_EVENT_MAX_BYTES, type JobSummaryBody, type JobSummaryEvent } from "../../domain/usage/event";
import { originAllowed, type AccessAllowed, type AccessEnv } from "../access";
import { isJson, readLimited } from "./act";

// The part of the RateLimit binding that the route uses (@cloudflare/workers-types).
export type RateLimiter = { limit(options: { key: string }): Promise<{ success: boolean }> };

export type UsageEnv = AccessEnv & { USAGE_RATE_LIMIT?: RateLimiter };

// event is there only with the status 204, for a verified user.
export type UsageResult = { status: number; body?: unknown; event?: JobSummaryEvent };

const BODY_KEYS: Readonly<Record<keyof JobSummaryBody, true>> = {
  jobId: true,
  workflow: true,
  outcome: true,
  browserMs: true,
  browserEvents: true,
  browserInputKind: true,
  browserInputBytes: true,
  browserInputPages: true,
  browserInputChars: true,
  browserInputFiles: true,
};

function refuse(status: number, error: string, message: string): UsageResult {
  return { status, body: { error, message } };
}

const bad = (): UsageResult => refuse(400, "bad_request", "The request body must be one job summary of at most 4 KiB.");

// The JSON object of the body, or null when it is over the limit, is not JSON, or has a key that a summary does not have.
async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  const read = await readLimited(request, USAGE_EVENT_MAX_BYTES);
  if (read === null) return null;
  let body: unknown;
  try {
    body = JSON.parse(read.text);
  } catch {
    return null;
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  // The event can have no job. A summary always has one.
  if (!Object.hasOwn(body, "jobId") || Object.keys(body).some((key) => !Object.hasOwn(BODY_KEYS, key))) return null;
  return body as Record<string, unknown>;
}

export async function usage(request: Request, env: UsageEnv, access: AccessAllowed | "local"): Promise<UsageResult> {
  if (request.method !== "POST") return refuse(405, "method_not_allowed", "Use POST.");
  const url = new URL(request.url);
  if (!originAllowed(request, url, env, access === "local")) return refuse(403, "forbidden_origin", "The request must come from the Assist page.");
  if (!isJson(request)) return refuse(415, "unsupported_media_type", "The request must be application/json.");
  if (access !== "local") {
    if (!isEnvironmentName(access.environment)) return refuse(500, "unknown_environment", "The Worker environment is not known.");
    if (access.accountId === null) return refuse(403, "no_account", "Your SchemeServe session has no account id.");
  }

  const startedAt = new Date(Date.now()).toISOString();
  const body = await readBody(request);
  if (body === null) return bad();
  // The values of the Worker come last. Local dev mode has none, so fixed values stand in for the check of the body.
  const check = checkUsageEvent({
    ...body,
    v: 1,
    kind: "job-summary",
    eventId: crypto.randomUUID(),
    startedAt,
    endedAt: new Date(Date.now()).toISOString(),
    host: url.host,
    ...(access === "local"
      ? { environment: "dev", siteId: 1, userId: 1 }
      : { environment: access.environment, siteId: access.accountId, userId: access.userId }),
  });
  if (!check.ok || check.event.kind !== "job-summary") return bad();
  if (access === "local") return { status: 204 };

  let allowed: boolean;
  try {
    if (env.USAGE_RATE_LIMIT === undefined) throw new Error();
    allowed = (await env.USAGE_RATE_LIMIT.limit({ key: String(access.userId) })).success;
  } catch {
    return refuse(503, "limit_unavailable", "Assist could not check the limit of the summaries.");
  }
  if (!allowed) return refuse(429, "rate_limited", "Too many job summaries in one minute.");
  return { status: 204, event: check.event };
}
