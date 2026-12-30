import { afterEach, describe, expect, it, vi } from "vitest";
import { checkUsageEvent } from "../../domain/usage/event";
import type { ModelCallReport } from "../model";
import { usageCollector } from "./collector";

// Synthetic values only.
const OWNER = { siteId: 7, userId: 42, environment: "dev", host: "example.dev.schemeserve.com" } as const;
const REPORT: ModelCallReport = { model: "@cf/zai-org/glm-5.3", task: "echo", outcome: "ok", durationMs: 1500, promptBytes: 10 };

function clock(...times: number[]) {
  const base = Date.parse("2026-12-04T10:00:00.000Z");
  return () => base + (times.length > 1 ? times.shift()! : times[0]!);
}

afterEach(() => vi.restoreAllMocks());

describe("usageCollector", () => {
  it("takes the times of the platform call and the wall time of the route", () => {
    const usage = usageCollector(OWNER, clock(0, 2000, 2100));
    usage.modelCall(REPORT);
    const [event] = usage.finish(200, 5);
    expect(event).toMatchObject({ startedAt: "2026-12-04T10:00:00.500Z", endedAt: "2026-12-04T10:00:02.000Z", durationMs: 1500, wallMs: 2100, responseBytes: 5 });
    expect(checkUsageEvent(event).ok).toBe(true);
  });

  it("gives each call of one request its own event id", () => {
    const usage = usageCollector(OWNER);
    usage.modelCall(REPORT);
    usage.modelCall(REPORT);
    const ids = usage.finish(200, 5).map((event) => event.eventId);
    expect(new Set(ids).size).toBe(2);
  });

  it("writes one failure line and gives no event for a task that is not in the list", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const usage = usageCollector(OWNER);
    usage.modelCall({ ...REPORT, task: "private text" });
    expect(usage.finish(200, 5)).toEqual([]);
    expect(error.mock.calls).toEqual([[JSON.stringify({ service: "ss-assist", code: "usage_event_invalid", messageId: null, correlationId: null })]]);
  });

  it("gives a chat its own route and workflow, and the event id that the reply already named", () => {
    const id = "0b9f6c1e-5a43-4b0e-9d0a-2f6f1c7e8a11";
    const usage = usageCollector(OWNER);
    usage.modelCall({ ...REPORT, task: "chat", outcome: "cut" });
    const events = usage.finish(200, 5, id);
    expect(events).toMatchObject([{ route: "chat", task: "chat", workflow: "chat", outcome: "cut", eventId: id }]);
    expect(checkUsageEvent(events[0]).ok).toBe(true);
  });

  it("gives no event when no platform call ran", () => {
    const usage = usageCollector(OWNER);
    usage.measure({ requestBytes: 4 });
    expect(usage.finish(400, 5)).toEqual([]);
  });
});
