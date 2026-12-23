// The delivery of one usage event to Arden: POST /logs/sink (slice 14, spec "Delivery to Arden").
// The method follows sendArdenLog in workers/api-framework/src/logging.ts:43-78 of the Workers repo.
//
// This file has the only call of the global fetch in the Worker. It is the one exception to "The Worker never calls
// SchemeServe" in CLAUDE.md: one route, a System identity, and usage events only. one-fetch.test.ts pins it.
// It sends once. It never tries again and never uses another host.
// Never log a token, a payload, a reply, or an error.

import { ENVIRONMENTS, isEnvironmentName } from "../../domain/environments";
import { toArdenRecord } from "../../domain/usage/arden-record";
import { checkUsageEvent, type UsageEvent } from "../../domain/usage/event";
import type { AccessAllowed } from "../access";
import type { KeyEnv } from "../keys";
import { signSystemToken } from "./signing";
import { writeFailure, type UsageSink } from "./sink";

export type ArdenSinkEnv = KeyEnv & { DEPLOYMENT_ENV: string; ARDEN_LOG_DISABLED?: string };

export type ArdenSinkOptions = {
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  // The HTTP status of the usage route. The record of a job summary needs it.
  summaryStatus?: number;
};

const TIME_LIMIT_MS = 3000;
const REPLY_LIMIT_BYTES = 32;

// Make one sink for each request. `access` is the verified access of that request, or "local" in local dev mode.
// For a user with no site, the caller still delivers its event, with siteId 0. The sink then sends nothing.
export function ardenSink(env: ArdenSinkEnv, access: AccessAllowed | "local", options: ArdenSinkOptions = {}): UsageSink {
  const send = options.fetch ?? ((url, init) => fetch(url, init));
  let noSiteWritten = false;

  return {
    async deliver(event) {
      if (env.ARDEN_LOG_DISABLED === "true" || access === "local") return;
      const { userId, accountId } = access;
      if (accountId === null) {
        if (!noSiteWritten) writeFailure("usage_no_site", event?.eventId, event?.jobId);
        noSiteWritten = true;
        return;
      }

      if (!isEnvironmentName(env.DEPLOYMENT_ENV)) return writeFailure("arden_delivery_failed", event?.eventId, event?.jobId);
      const { base } = ENVIRONMENTS[env.DEPLOYMENT_ENV];

      const record = recordOf(event, { siteId: accountId, userId, environment: access.environment }, options.summaryStatus);
      if (record === null) return writeFailure("usage_event_invalid", event?.eventId, event?.jobId);

      try {
        const token = await signSystemToken(env, { userId, accountId });
        if (token === null) throw new Error();
        const response = await send(`${base}/logs/sink`, {
          method: "POST",
          redirect: "manual",
          signal: AbortSignal.timeout(TIME_LIMIT_MS),
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify(record),
        });
        if (!(await isTrue(response)) || !response.ok) throw new Error();
      } catch {
        writeFailure("arden_delivery_failed", record.messageId, record.correlationId);
      }
    },
  };
}

// The record of a good event. Null for an event that fails its check, or that is not of the verified user, site, and
// environment.
function recordOf(event: UsageEvent, owner: { siteId: number; userId: number; environment: string }, summaryStatus = 0) {
  if (!checkUsageEvent(event).ok) return null;
  if (event.siteId !== owner.siteId || event.userId !== owner.userId || event.environment !== owner.environment) return null;
  return toArdenRecord(event, { newGuid: () => crypto.randomUUID(), summaryStatus });
}

// The sink answers with the JSON value true. Read at most 32 bytes, as api-framework does.
async function isTrue(response: Response): Promise<boolean> {
  if (response.body === null) return false;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) return text.trim() === "true";
    size += part.value.length;
    if (size > REPLY_LIMIT_BYTES) {
      void reader.cancel().catch(() => {});
      return false;
    }
    text += decoder.decode(part.value, { stream: true });
  }
}
