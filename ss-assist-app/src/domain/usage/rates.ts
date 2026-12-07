// The rate table of Workers AI. It is the only place with a price figure (docs/specs/doing/slice-14-usage-cost-logging.md,
// Cloudflare prices and Code style). Each figure is in neurons for one million tokens, as the pricing page gives it.
// Source: https://developers.cloudflare.com/workers-ai/platform/pricing/, read on 2026-12-04.
// The GLM 5.3 row also agrees with https://developers.cloudflare.com/workers-ai/models/glm-5.3/, read on 2026-12-04.

// The neurons for one million tokens of each kind. A model with no cached rate charges a cached token at its input
// rate. A model with no output rate has no output price on the pricing page, so its output tokens give no neurons.
export type ModelRate = { input: number; cached?: number; output?: number };

export const RATES = {
  source: "https://developers.cloudflare.com/workers-ai/platform/pricing/",
  date: "2026-12-04",
  models: {
    "@cf/zai-org/glm-5.3": { input: 127273, cached: 23636, output: 400000 },
    "@cf/cloudflare/clef": { input: 21818 },
    "@cf/cloudflare/clef-flash": { input: 3455 },
    "@cf/meta/llama-4-scout-17b-16e-instruct": { input: 24545, output: 77273 },
  } satisfies Record<string, ModelRate>,
} as const;

export type RatedModel = keyof typeof RATES.models;

// USD for each 1,000 neurons. Source: the same pricing page, read on 2026-12-04. The usage page works out USD from it.
export const USD_PER_1000_NEURONS = 0.011;

export function isRatedModel(model: unknown): model is RatedModel {
  return typeof model === "string" && Object.hasOwn(RATES.models, model);
}

export type TokenCounts = { promptTokens?: number; cachedPromptTokens?: number; completionTokens?: number };

const PER_MILLION = 1_000_000;

// The neurons of one call: the uncached input at the input rate, the cached input at the cached rate, and the output
// at the output rate. The binding reply has no neuron count, so this is a computed value.
// Gives no neurons for a model that the table does not have, for a call with no prompt and no completion count, and
// for a cached count that is more than the prompt count.
export function neuronsOf(model: string, tokens: TokenCounts): number | undefined {
  if (!isRatedModel(model)) return undefined;
  const { promptTokens, cachedPromptTokens = 0, completionTokens } = tokens;
  if (promptTokens === undefined && completionTokens === undefined) return undefined;
  const prompt = promptTokens ?? 0;
  // The cached tokens are a part of the prompt tokens. More cached than prompt tokens is a bad usage reply, and a
  // negative uncached count would give a false figure.
  if (cachedPromptTokens > prompt) return undefined;
  const rate: ModelRate = RATES.models[model];
  const neurons =
    (prompt - cachedPromptTokens) * rate.input +
    cachedPromptTokens * (rate.cached ?? rate.input) +
    (completionTokens ?? 0) * (rate.output ?? 0);
  return neurons / PER_MILLION;
}
