import { describe, expect, it, vi } from "vitest";
import { ACT_SILENCE_LIMIT_MS, ACT_STREAM_TYPE, ACT_WORKING_LINE, ActNoAnswer } from "../src/domain/act-stream";
import { costsOf, costText, measuredAct, measuredCall, unitsWaitMs, usageOf, type MeasuredCall } from "./measures";

// The cost and the waiting time of a run. Each figure is synthetic.

const GLM = "@cf/zai-org/glm-5.3";
const M = 1_000_000;

describe("costsOf", () => {
  it("adds the tokens, and gives the cost with all input at the full rate", () => {
    const costs = costsOf([{ model: GLM, promptTokens: M, completionTokens: M }, { model: GLM, promptTokens: M }]);
    expect(costs).toMatchObject({ calls: 2, callsWithNoTokens: 0, tokensIn: 2 * M, tokensOut: M, cachedTokensIn: null, reasoningTokens: null, usd: null });
    // 2 x 127273 + 400000 neurons, at 0.011 USD for each 1,000.
    expect(costs.usdFullRate).toBeCloseTo(7.200006, 6);
  });

  it("gives the real cost beside it, and counts each call that has no cached tokens", () => {
    const cached = { model: GLM, promptTokens: M, cachedPromptTokens: M, completionTokens: 0, reasoningTokens: 5 };
    const known = costsOf([cached]);
    expect(known).toMatchObject({ cachedTokensIn: M, callsWithNoCacheCount: 0, reasoningTokens: 5 });
    expect(known.usdFullRate).toBeCloseTo(1.400003, 6);
    expect(known.usd).toBeCloseTo(0.259996, 6);
    // A stream that broke gives no cached tokens. All its input is at the full rate, so the cost is a high estimate.
    const broken = costsOf([cached, { model: GLM, promptTokens: M }]);
    expect(broken).toMatchObject({ cachedTokensIn: M, callsWithNoCacheCount: 1, reasoningTokens: null });
    expect(broken.usd).toBeCloseTo(1.659999, 6);
    expect(costText({ ...broken, waitSeconds: 7 })).toBe("waits 7 s, 2000000 tokens in, 0 out, $2.8000 at the full rate, $1.6600 with the cache (a high estimate: 1 calls with no cached count), 0 calls with no tokens, 1 calls with one token count only, replies at the output limit not known");
    expect(costText({ ...known, waitSeconds: 7 })).toContain("$0.2600 with the cache, 0 calls");
    expect(costText({ ...costsOf([{ model: GLM }]), waitSeconds: 7 })).toContain("0 out, cost not known, 1 calls with no tokens");
  });

  it("counts a call with no tokens, so that a cost that is too low shows", () => {
    expect(costsOf([{ model: GLM }, { model: GLM, promptTokens: 0, completionTokens: 0 }])).toMatchObject({ calls: 2, callsWithNoTokens: 1, usdFullRate: 0 });
    expect(costsOf([{ model: GLM }])).toMatchObject({ callsWithNoTokens: 1, usdFullRate: null, usd: null });
  });

  it("counts a call with only one of the two token counts, because its cost is too low", () => {
    const whole = { model: GLM, promptTokens: 9, completionTokens: 4 };
    const costs = costsOf([whole, { model: GLM, promptTokens: 9 }, { model: GLM, completionTokens: 4 }, { model: GLM }]);
    expect(costs).toMatchObject({ calls: 4, callsWithNoTokens: 1, callsWithOneCount: 2, tokensIn: 18, tokensOut: 8 });
    expect(costsOf([whole])).toMatchObject({ callsWithOneCount: 0 });
    expect(costText({ ...costs, waitSeconds: 7 })).toContain("1 calls with no tokens, 2 calls with one token count only");
  });

  it("counts each reply that reached the output limit, and gives null when no call says it", () => {
    const whole = { model: GLM, promptTokens: 9, completionTokens: 4 };
    const mixed = costsOf([{ ...whole, atLimit: true }, { ...whole, atLimit: false }, whole]);
    expect(mixed).toMatchObject({ repliesAtLimit: 1, callsWithNoLimitMark: 1 });
    expect(costText({ ...mixed, waitSeconds: 7 })).toMatch(/, 1 replies at the output limit \(1 calls do not say it\)$/);
    // A 0 with a call that has no mark is not a complete 0.
    expect(costText({ ...costsOf([{ ...whole, atLimit: false }, whole, whole]), waitSeconds: 7 })).toMatch(/, 0 replies at the output limit \(2 calls do not say it\)$/);
    expect(costsOf([{ ...whole, atLimit: false }])).toMatchObject({ repliesAtLimit: 0, callsWithNoLimitMark: 0 });
    expect(costsOf([whole])).toMatchObject({ repliesAtLimit: null, callsWithNoLimitMark: 1 });
    expect(costText({ ...costsOf([{ ...whole, atLimit: true }]), waitSeconds: 7 })).toMatch(/, 1 replies at the output limit$/);
  });
});

describe("unitsWaitMs", () => {
  it("runs the units in order, at most 4 at one time, as the browser does", () => {
    expect(unitsWaitMs([])).toBe(0);
    expect(unitsWaitMs([[10], [40], [30], [20]])).toBe(40);
    // The fifth unit starts after the first one, and the sixth one after the fourth.
    expect(unitsWaitMs([[10], [40], [30], [20], [35], [5]])).toBe(45);
  });

  it("adds a second call and the wait of the browser before it, in the same place", () => {
    expect(unitsWaitMs([[100, 50]])).toBe(100 + 5_000 + 50);
    expect(unitsWaitMs([[100, 50], [100, 50]])).toBe(100 + 7_000 + 50);
  });
});

describe("measuredAct with a connection that stays open", () => {
  // The stream gives its lines and never ends, as a connection does when the computer has no memory.
  const open = (...parts: string[]) => {
    let isCancelled = false;
    const body = new ReadableStream<Uint8Array>({ start: (controller) => parts.forEach((part) => controller.enqueue(new TextEncoder().encode(part))), cancel: () => void (isCancelled = true) });
    return { response: new Response(body, { headers: { "Content-Type": ACT_STREAM_TYPE } }), isCancelled: () => isCancelled };
  };
  const envelope = `${JSON.stringify({ type: "result", status: 200, body: { a: "é" }, usage: { model: GLM, promptTokens: 9, completionTokens: 4 } })}\n`;

  it("ends at the line with the result, and closes the connection", async () => {
    const { response, isCancelled } = open(ACT_WORKING_LINE, envelope.slice(0, 20), envelope.slice(20));
    const { response: result, usage } = await measuredAct(async () => response, "/x", {});
    expect([result.status, usage]).toEqual([200, { model: GLM, promptTokens: 9, completionTokens: 4 }]);
    await expect.poll(isCancelled).toBe(true);
  }, 3000);

  it("stops after the limit when the first line comes and then nothing", async () => {
    vi.useFakeTimers();
    try {
      const failed = measuredAct(async () => open(ACT_WORKING_LINE).response, "/x", {}).catch((error: unknown) => error);
      let ended: unknown;
      void failed.then((error) => (ended = error));
      await vi.advanceTimersByTimeAsync(ACT_SILENCE_LIMIT_MS - 1);
      expect(ended).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      expect(ended).toBeInstanceOf(ActNoAnswer);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("usageOf", () => {
  it("reads the counts beside the body", () => {
    const usage = { model: GLM, promptTokens: 9, cachedPromptTokens: 2, completionTokens: 4 };
    expect(usageOf({ status: 200, body: {}, usage: { ...usage, other: "x" } })).toEqual(usage);
    expect(usageOf({ usage: { ...usage, atLimit: true } })).toEqual({ ...usage, atLimit: true });
  });

  it.each([undefined, null, "text", {}, { usage: null }, { usage: { model: 4, promptTokens: "9", completionTokens: -1 } }])("gives no count for %j", (value) => {
    expect(usageOf(value)).toEqual({ model: null });
  });
});

describe("measuredCall", () => {
  const usage = { model: GLM, promptTokens: 9, completionTokens: 4 };
  const streamed = (...lines: unknown[]) => new Response(ACT_WORKING_LINE + lines.map((line) => `${JSON.stringify(line)}\n`).join(""), { headers: { "Content-Type": ACT_STREAM_TYPE } });
  const send = async (reply: () => Response | Promise<Response>) => {
    const calls: MeasuredCall[] = [];
    const response = await measuredCall(async () => reply(), "/x", {}, (call) => calls.push(call)).catch(() => null);
    return { calls, response };
  };

  it("gives the reply of the envelope, and records the usage beside it", async () => {
    const { calls, response } = await send(() => streamed({ type: "result", status: 429, body: { error: "rate-limited" }, usage }));
    expect([response!.status, await response!.json()]).toEqual([429, { error: "rate-limited" }]);
    expect(calls).toMatchObject([{ status: 429, usage }]);
  });

  it.each<[string, () => Response | Promise<Response>]>([
    ["a stream with no envelope", () => streamed()],
    ["a connection that fails", () => Promise.reject(new TypeError("fetch failed"))],
  ])("records %s as a call with no tokens, and fails", async (_name, reply) => {
    const { calls, response } = await send(reply);
    expect(response).toBeNull();
    expect(calls).toMatchObject([{ status: null, usage: { model: null } }]);
  });
});
