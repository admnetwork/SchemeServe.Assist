import { afterEach, describe, expect, it, vi } from "vitest";
import type { ConversionEvent } from "../../domain/usage/event";
import { deferred } from "../../../test/fake-fetch";
import { fakeUsageSink } from "../../../test/fake-usage-sink";
import { deliver, type UsageSink } from "./sink";

// Synthetic values only.
const EVENT: ConversionEvent = {
  v: 1,
  eventId: "0b9f6c1e-5a43-4b0e-9d0a-2f6f1c7e8a11",
  kind: "conversion",
  startedAt: "2026-12-04T10:14:21.070Z",
  endedAt: "2026-12-04T10:14:22.070Z",
  environment: "dev",
  siteId: 7,
  userId: 42,
  host: "example.dev.schemeserve.com",
  jobId: "5d3c2a90-7b1e-4f6a-8c55-0e9a41b7d302",
  workflow: "ingestion",
  route: "convert",
  task: "convert",
  status: 200,
  model: "toMarkdown",
  outcome: "ok",
  durationMs: 900,
  wallMs: 950,
  requestBytes: 50000,
  responseBytes: 900,
  promptBytes: 0,
  rates: "2026-12-04",
};
const LINE = { service: "ss-assist", code: "arden_delivery_failed", messageId: EVENT.eventId, correlationId: EVENT.jobId };

function context() {
  const tasks: Promise<unknown>[] = [];
  return { tasks, waitUntil: (task: Promise<unknown>) => void tasks.push(task) };
}

const lines = () => vi.spyOn(console, "error").mockImplementation(() => {});

afterEach(() => vi.restoreAllMocks());

describe("deliver", () => {
  it("gives the event to the sink inside waitUntil", async () => {
    const sink = fakeUsageSink();
    const ctx = context();
    expect(deliver(sink, EVENT, ctx)).toBeUndefined();
    expect(ctx.tasks).toHaveLength(1);
    await Promise.all(ctx.tasks);
    expect(sink.events).toEqual([EVENT]);
  });

  it("keeps the request open until the sink ends", async () => {
    const { promise, resolve } = deferred<void>();
    const ctx = context();
    deliver({ deliver: () => promise }, EVENT, ctx);
    let ended = false;
    const task = ctx.tasks[0]!.then(() => (ended = true));
    await new Promise((done) => setTimeout(done, 0));
    expect(ended).toBe(false);
    resolve();
    await task;
    expect(ended).toBe(true);
  });

  const broken: [string, UsageSink][] = [
    ["throws", { deliver: () => { throw new Error("private text"); } }],
    ["rejects", { deliver: () => Promise.reject(new Error("private text")) }],
  ];
  for (const [name, sink] of broken) {
    it(`writes one failure line and does not fail when the sink ${name}`, async () => {
      const error = lines();
      const ctx = context();
      expect(() => deliver(sink, EVENT, ctx)).not.toThrow();
      await expect(Promise.all(ctx.tasks)).resolves.toBeDefined();
      expect(error.mock.calls).toEqual([[JSON.stringify(LINE)]]);
    });
  }

  it("does not throw when waitUntil throws", () => {
    const ctx = { waitUntil: () => { throw new Error("no context"); } };
    expect(() => deliver(fakeUsageSink(), EVENT, ctx)).not.toThrow();
  });
});
