import { describe, expect, it } from "vitest";
import { costsOf, unitsWaitMs, usageOf } from "./measures";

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

  it("gives the real cost beside it only when each call has its cached tokens", () => {
    const cached = { model: GLM, promptTokens: M, cachedPromptTokens: M, completionTokens: 0, reasoningTokens: 5 };
    const known = costsOf([cached]);
    expect(known).toMatchObject({ cachedTokensIn: M, reasoningTokens: 5 });
    expect(known.usdFullRate).toBeCloseTo(1.400003, 6);
    expect(known.usd).toBeCloseTo(0.259996, 6);
    expect(costsOf([cached, { model: GLM, promptTokens: M }])).toMatchObject({ cachedTokensIn: null, reasoningTokens: null, usd: null });
  });

  it("counts a call with no tokens, so that a cost that is too low shows", () => {
    expect(costsOf([{ model: GLM }, { model: GLM, promptTokens: 0, completionTokens: 0 }])).toMatchObject({ calls: 2, callsWithNoTokens: 1, usdFullRate: 0 });
    expect(costsOf([{ model: GLM }])).toMatchObject({ callsWithNoTokens: 1, usdFullRate: null, usd: null });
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

describe("usageOf", () => {
  it("reads the counts beside the body", () => {
    const usage = { model: GLM, promptTokens: 9, cachedPromptTokens: 2, completionTokens: 4 };
    expect(usageOf({ status: 200, body: {}, usage: { ...usage, other: "x" } })).toEqual(usage);
  });

  it.each([undefined, null, "text", {}, { usage: null }, { usage: { model: 4, promptTokens: "9", completionTokens: -1 } }])("gives no count for %j", (value) => {
    expect(usageOf(value)).toEqual({ model: null });
  });
});
