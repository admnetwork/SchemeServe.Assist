import type { UsageEvent } from "../../domain/usage/event";

// Slice 14, "Delivery to Arden". A route never imports this file and never awaits a sink.

// A sink takes one usage event. It never throws, and it never slows the reply.
export interface UsageSink {
  deliver(event: UsageEvent): Promise<void>;
}

// arden_delivery_failed is the code of api-framework (workers/api-framework/src/logging.ts:63 in the Workers repo), so
// one query counts the failures of every Worker.
export type FailureCode = "arden_delivery_failed" | "usage_event_invalid" | "usage_no_site";

const GUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const guidOrNull = (value: unknown): string | null => (typeof value === "string" && GUID.test(value) ? value : null);

// Write the one failure line of an event. It holds four keys and no payload, token, or error text.
// An id that is not a GUID becomes null, because an event that failed its check can hold any text.
export function writeFailure(code: FailureCode, messageId: unknown, correlationId: unknown): void {
  console.error(
    JSON.stringify({ service: "ss-assist", code, messageId: guidOrNull(messageId), correlationId: guidOrNull(correlationId) }),
  );
}

// Deliver an event after the reply. A fault of the sink or of the context changes no reply.
export function deliver(sink: UsageSink, event: UsageEvent, ctx: { waitUntil(task: Promise<unknown>): void }): void {
  const task = (async () => sink.deliver(event))().catch(() => writeFailure("arden_delivery_failed", event.eventId, event.jobId));
  try {
    ctx.waitUntil(task);
  } catch {
    // The delivery still runs, but the platform can stop it with the request.
  }
}
