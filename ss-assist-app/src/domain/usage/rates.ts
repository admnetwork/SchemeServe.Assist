// The rate table of Workers AI. It is the only place with a price figure (docs/specs/doing/slice-14-usage-cost-logging.md,
// Cloudflare prices and Code style). Each figure is in neurons for one million tokens, or for one minute of audio, as the
// pricing page gives it.
// Source: https://developers.cloudflare.com/workers-ai/platform/pricing/, read on 2026-12-24 for each model.
// The GLM 5.3 row also agrees with https://developers.cloudflare.com/workers-ai/models/glm-5.3/, read on 2026-12-04.

// The neurons for one million tokens of each kind. A model with no cached rate charges a cached token at its input
// rate. A model with no output rate has no output price on the pricing page, so its output tokens give no neurons.
export type TokenRate = { input: number; cached?: number; output?: number };
// The neurons for one minute of audio. Such a model has no price for a token.
export type AudioRate = { audioMinute: number };
export type ModelRate = TokenRate | AudioRate;

export const RATES = {
  source: "https://developers.cloudflare.com/workers-ai/platform/pricing/",
  date: "2026-12-24",
  models: {
    "@cf/zai-org/glm-5.3": { input: 127273, cached: 23636, output: 400000 },
    "@cf/cloudflare/clef": { input: 21818 },
    "@cf/cloudflare/clef-flash": { input: 3455 },
    "@cf/meta/llama-4-scout-17b-16e-instruct": { input: 24545, output: 77273 },
    "@cf/openai/whisper-large-v3-turbo": { audioMinute: 46.63 },
  } satisfies Record<string, ModelRate>,
} as const;

export type RatedModel = keyof typeof RATES.models;

// USD for each 1,000 neurons. Source: the same pricing page, read on 2026-12-24. The usage page works out USD from it.
export const USD_PER_1000_NEURONS = 0.011;

export const usdOf = (neurons: number): number => (neurons / 1000) * USD_PER_1000_NEURONS;

export function isRatedModel(model: unknown): model is RatedModel {
  return typeof model === "string" && Object.hasOwn(RATES.models, model);
}

// audioMs is the length of the audio in milliseconds.
export type CallCounts = { promptTokens?: number; cachedPromptTokens?: number; completionTokens?: number; audioMs?: number };

const PER_MILLION = 1_000_000;
const MS_PER_MINUTE = 60_000;

// The neurons of one call: the uncached input at the input rate, the cached input at the cached rate, and the output
// at the output rate. A model with an audio rate costs the length of the audio only. This is a computed value.
// Gives no neurons for a model that the table does not have, for a call with no prompt and no completion count, and
// for a cached count that is more than the prompt count. It also gives none for a recording with no length.
export function neuronsOf(model: string, counts: CallCounts): number | undefined {
  if (!isRatedModel(model)) return undefined;
  const { promptTokens, cachedPromptTokens = 0, completionTokens, audioMs } = counts;
  const rate: ModelRate = RATES.models[model];
  if ("audioMinute" in rate) return audioMs === undefined ? undefined : (audioMs / MS_PER_MINUTE) * rate.audioMinute;
  if (promptTokens === undefined && completionTokens === undefined) return undefined;
  const prompt = promptTokens ?? 0;
  // The cached tokens are a part of the prompt tokens. More cached than prompt tokens is a bad usage reply, and a
  // negative uncached count would give a false figure.
  if (cachedPromptTokens > prompt) return undefined;
  const neurons =
    (prompt - cachedPromptTokens) * rate.input +
    cachedPromptTokens * (rate.cached ?? rate.input) +
    (completionTokens ?? 0) * (rate.output ?? 0);
  return neurons / PER_MILLION;
}
