import { FakeAi } from "../../test/fake-ai";
import { OCCUPANCY_LOOKUP, propertyOwnersSet, RESIDENTIAL_LOOKUP } from "../../test/property-owners-set";
import { mappingContext, type MappingContext } from "../../src/domain/ingest/mapping-context";
import { setBehaviour } from "../../src/domain/ingest/set-behaviour";
import app, { type Env } from "../../src/worker/index";
import type { ModelCall } from "./key";

// A test helper of the recorder tests (slice 5 Task 28). It is not a test. It sends a synthetic act body to the real
// Worker entry in local dev mode, with a FakeAi that refuses the call, and gives the env.AI call that the adapter made.
// So each request has the exact shape that the act route sends. All names and values are synthetic.

const ORIGIN = "http://127.0.0.1:8791";
const MODEL = "@cf/zai-org/glm-5.3";

const unusedStore = {
  get: async (): Promise<string> => {
    throw new Error("Local dev mode must not read a key.");
  },
};

export async function modelCallOf(body: Record<string, unknown>): Promise<ModelCall> {
  const ai = new FakeAi([{ error: new Error("synthetic refusal") }]);
  const env: Env = {
    ASSETS: { fetch: async () => new Response("asset") },
    DEPLOYMENT_ENV: "dev",
    AI_MODEL: MODEL,
    AI: ai,
    JWT_SIGNING_KEY_A_STORE: unusedStore,
    JWT_SIGNING_KEY_B_STORE: unusedStore,
    JWT_AUDIENCE_STORE: unusedStore,
    JWT_ISSUER_STORE: unusedStore,
  };
  const request = new Request(`${ORIGIN}/apps/assist/api/act`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN },
    body: JSON.stringify(body),
  });
  await app.fetch(request, env);
  const call = ai.calls[0];
  if (call === undefined) throw new Error(`The act route made no model call for the task ${String(body.task)}.`);
  return { model: call.model, inputs: call.inputs };
}

export const SUBMISSION = "Synthetic broker submission.\nCover starts on 1 June 2026. The property is a detached house.";

export const FACTS = [
  { id: "fact-1", label: "Start date", value: "1 June 2026", quote: "Cover starts on 1 June 2026" },
  { id: "fact-2", label: "Property type", value: "detached house", quote: "a detached house" },
];

const LOOKUPS = new Map<string, readonly string[]>([
  [RESIDENTIAL_LOOKUP, ["Residential - House", "Commercial - Shop"]],
  [OCCUPANCY_LOOKUP, ["Private Rental", "Holiday Let"]],
]);

// The curated context of one unit: the first page of the synthetic property owners set.
export function unitContext(): MappingContext {
  const context = mappingContext(setBehaviour(propertyOwnersSet(), "FirstPremium"), LOOKUPS);
  return { pages: context.pages.slice(0, 1), lookups: context.lookups };
}

export function extractFactsBody(submission = SUBMISSION): Record<string, unknown> {
  return { task: "extract-facts", submission };
}

export function mapSubmissionBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { task: "map-submission", submission: SUBMISSION, context: unitContext(), facts: FACTS, ...overrides };
}

export function misfitBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    task: "choose-option",
    kind: "misfit",
    question: "Roof construction",
    value: "Long straw thatch",
    evidence: "Main roof | Long straw thatch",
    options: ["Slate", "Thatch - Reed", "Thatch - Fibre"],
    ...overrides,
  };
}

function base64(bytes: number[]): string {
  return btoa(String.fromCharCode(...bytes));
}

export const PNG = `data:image/png;base64,${base64([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])}`;
export const OTHER_PNG = `data:image/png;base64,${base64([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 5, 6, 7, 8])}`;

export function readPageBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { task: "read-page", image: PNG, options: ["Monitored", "Bells", "None"], ...overrides };
}
