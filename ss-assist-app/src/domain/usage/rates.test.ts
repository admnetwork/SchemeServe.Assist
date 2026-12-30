import { describe, expect, it } from "vitest";
import { RATES, USD_PER_1000_NEURONS, neuronsOf, usdOf } from "./rates";

// The neurons per M tokens of the Workers AI pricing page, read on 2026-12-24
// (docs/specs/doing/slice-14-usage-cost-logging.md, Cloudflare prices).
const M = 1_000_000;

describe("RATES", () => {
  it("names its source and the date read", () => {
    expect(RATES.source).toBe("https://developers.cloudflare.com/workers-ai/platform/pricing/");
    expect(RATES.date).toBe("2026-12-24");
    expect(USD_PER_1000_NEURONS).toBe(0.011);
  });

  it("holds exactly the five models", () => {
    expect(Object.keys(RATES.models).sort()).toEqual([
      "@cf/cloudflare/clef",
      "@cf/cloudflare/clef-flash",
      "@cf/meta/llama-4-scout-17b-16e-instruct",
      "@cf/openai/whisper-large-v3-turbo",
      "@cf/zai-org/glm-5.3",
    ]);
  });
});

it("gives the USD of a number of neurons", () => {
  expect(usdOf(2000)).toBeCloseTo(0.022, 9);
});

describe("neuronsOf", () => {
  it.each([
    ["@cf/zai-org/glm-5.3", { promptTokens: M }, 127273],
    ["@cf/zai-org/glm-5.3", { promptTokens: M, cachedPromptTokens: M }, 23636],
    ["@cf/zai-org/glm-5.3", { completionTokens: M }, 400000],
    ["@cf/cloudflare/clef", { promptTokens: M }, 21818],
    ["@cf/cloudflare/clef-flash", { promptTokens: M }, 3455],
    ["@cf/meta/llama-4-scout-17b-16e-instruct", { promptTokens: M }, 24545],
    ["@cf/meta/llama-4-scout-17b-16e-instruct", { completionTokens: M }, 77273],
  ])("gives the pricing page neurons for one million tokens: %s %j", (model, tokens, neurons) => {
    expect(neuronsOf(model, tokens)).toBeCloseTo(neurons, 6);
  });

  it("adds the uncached input, the cached input, and the output", () => {
    // 14800 prompt tokens and 6900 completion tokens of GLM 5.3: 1883.6404 + 2760.
    expect(neuronsOf("@cf/zai-org/glm-5.3", { promptTokens: 14800, completionTokens: 6900 })).toBeCloseTo(4643.6404, 6);
    // 1000 cached of 3000 prompt tokens: 2000 at the input rate and 1000 at the cached rate.
    expect(neuronsOf("@cf/zai-org/glm-5.3", { promptTokens: 3000, cachedPromptTokens: 1000 })).toBeCloseTo(
      (2000 * 127273 + 1000 * 23636) / M,
      6,
    );
  });

  // The two streams of 2026-12-24 (docs/model-results.md, "Streaming removes the time limit"). The platform sent these neurons.
  it.each([
    [{ promptTokens: 11_419, cachedPromptTokens: 11_328, completionTokens: 42_659 }, 17_342.93],
    [{ promptTokens: 7_363, cachedPromptTokens: 6_272, completionTokens: 35_406 }, 14_449.5],
  ])("gives the neurons that the platform gave for the total of a stream: %j", (tokens, neurons) => {
    expect(neuronsOf("@cf/zai-org/glm-5.3", tokens)).toBeCloseTo(neurons, 1);
  });

  it("uses the input rate for cached tokens of a model with no cached rate", () => {
    expect(neuronsOf("@cf/meta/llama-4-scout-17b-16e-instruct", { promptTokens: M, cachedPromptTokens: M })).toBeCloseTo(24545, 6);
  });

  it("gives no neurons for output tokens of a model with no output rate", () => {
    expect(neuronsOf("@cf/cloudflare/clef", { promptTokens: M, completionTokens: M })).toBeCloseTo(21818, 6);
    expect(neuronsOf("@cf/cloudflare/clef-flash", { completionTokens: M })).toBe(0);
  });

  it("bills Whisper for the length of the audio, and never for tokens", () => {
    const whisper = "@cf/openai/whisper-large-v3-turbo";
    expect(neuronsOf(whisper, { audioMs: 60_000 })).toBeCloseTo(46.63, 6);
    // The probe of slice 13 Task 24: 5 minutes gave 233.7394 neurons on the platform.
    expect(neuronsOf(whisper, { audioMs: 300_757 })).toBeCloseTo(233.7383, 3);
    expect(neuronsOf(whisper, { promptTokens: 0, completionTokens: 0 })).toBeUndefined();
    expect(neuronsOf("@cf/zai-org/glm-5.3", { audioMs: 60_000 })).toBeUndefined();
  });

  it("gives no neurons for a model id that is not in the table", () => {
    expect(neuronsOf("@cf/other/model", { promptTokens: M, completionTokens: M })).toBeUndefined();
    expect(neuronsOf("toMarkdown", { promptTokens: M })).toBeUndefined();
    expect(neuronsOf("constructor", { promptTokens: M })).toBeUndefined();
  });

  it("gives no neurons when the platform gave no token count", () => {
    expect(neuronsOf("@cf/zai-org/glm-5.3", {})).toBeUndefined();
  });

  it("gives no neurons when the cached tokens are more than the prompt tokens", () => {
    expect(neuronsOf("@cf/zai-org/glm-5.3", { promptTokens: 10, cachedPromptTokens: 11 })).toBeUndefined();
    expect(neuronsOf("@cf/zai-org/glm-5.3", { cachedPromptTokens: 11 })).toBeUndefined();
  });
});
