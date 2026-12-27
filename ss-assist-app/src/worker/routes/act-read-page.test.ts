import { createHash } from "node:crypto";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { FakeAi, choicesReply, platformError, type FakeAiStep } from "../../../test/fake-ai";
import { AUDIENCE, ISSUER, bundle, makeKeyPair, secret, signToken, validClaims, type TestKeyPair } from "../../../test/jwt";
import worker, { type Env } from "../index";
import { READ_PAGE_SCHEMA, VISION_MODEL, VISION_WINDOW_TOKENS, readPageMessages } from "../prompts/read-page";
import { MAX_BODY_BYTES, MAX_PAGE_IMAGE_CHARS, type ReadPageReply } from "./act";

// The read-page task of the act route (slice 5 Task 18c, Nic's decisions of 2026-11-28). The browser sends an image of
// one PDF page that code could not read, and the option words of its text layer. The route calls the vision model once
// and returns the lines of the page. It stores nothing and logs no field. All values are synthetic.

const MODEL = "@cf/zai-org/glm-5.3";
const DEV = "https://acme.dev.schemeserve.com";
const LOCAL = "http://127.0.0.1:8787";
const VITE = "http://127.0.0.1:5173";
const ACT = "/apps/assist/api/act";

let pair: TestKeyPair;
let token: string;

beforeAll(async () => {
  pair = await makeKeyPair("a".repeat(40));
  token = await signToken(pair, validClaims({ MasterAccountId: "7" }));
});

function makeEnv(steps: FakeAiStep[]): { env: Env; ai: FakeAi } {
  const ai = new FakeAi(steps);
  const env: Env = {
    DEPLOYMENT_ENV: "dev",
    AI_MODEL: MODEL,
    AI: ai,
    JWT_SIGNING_KEY_A_STORE: secret(bundle(pair, "public")),
    JWT_SIGNING_KEY_B_STORE: secret("null"),
    JWT_ISSUER_STORE: secret(ISSUER),
    JWT_AUDIENCE_STORE: secret(AUDIENCE),
  };
  return { env, ai };
}

function post(site: string, raw: string, options: { origin?: string } = {}): Request {
  const headers = new Headers({ "Content-Type": "application/json", Origin: options.origin ?? site });
  if (site !== LOCAL) headers.set("Cookie", `ss_access=${token}`);
  return new Request(`${site}${ACT}`, { method: "POST", headers, body: new TextEncoder().encode(raw) });
}

function base64(bytes: number[]): string {
  return btoa(String.fromCharCode(...bytes));
}

const PNG = `data:image/png;base64,${base64([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])}`;
const JPEG = `data:image/jpeg;base64,${base64([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5])}`;
const OPTIONS = ["Monitored", "Bells", "None"];

function body(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({ task: "read-page", image: PNG, options: OPTIONS, ...overrides });
}

const LINES = ["Alarm type [x] Monitored [ ] Bells only [ ] None"];

function reply(value: unknown): FakeAiStep {
  return { reply: choicesReply(JSON.stringify(value)) };
}

describe("POST /apps/assist/api/act, task read-page", () => {
  it("returns the lines of the page", async () => {
    const { env, ai } = makeEnv([reply({ lines: LINES })]);
    const response = await worker.fetch(post(DEV, body()), env);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    const result = (await response.json()) as ReadPageReply;
    expect(result).toEqual({ lines: LINES, model: VISION_MODEL, durationMs: expect.any(Number), issues: [] });
    expect(ai.calls).toHaveLength(1);
  });

  it("calls the vision model once with the image, the option words, the bare schema, max_tokens at the room of the window, and no effort", async () => {
    const { env, ai } = makeEnv([reply({ lines: LINES })]);
    await worker.fetch(post(DEV, body()), env);
    const call = ai.calls[0]!;
    expect(call.model).toBe(VISION_MODEL);
    expect(VISION_MODEL).toBe("@cf/meta/llama-4-scout-17b-16e-instruct");
    expect(Object.keys(call.inputs).sort()).toEqual(["max_tokens", "messages", "response_format", "stream", "stream_options"]);
    expect(call.inputs.response_format).toEqual({ type: "json_schema", json_schema: READ_PAGE_SCHEMA });
    expect(call.inputs.messages).toEqual(readPageMessages(PNG, OPTIONS));
    const max = call.inputs.max_tokens as number;
    expect(max).toBeGreaterThan(100_000);
    expect(max).toBeLessThan(VISION_WINDOW_TOKENS);
  });

  it("puts the image in the user message, and the option words in the prompt only when the page has them", () => {
    const [, user] = readPageMessages(JPEG, OPTIONS);
    expect(user?.content).toEqual([
      { type: "text", text: expect.stringContaining('"Monitored", "Bells", "None"') },
      { type: "image_url", image_url: { url: JPEG } },
    ]);
    const [, scan] = readPageMessages(JPEG, []);
    const parts = scan?.content as { type: string; text?: string }[];
    expect(parts.map((part) => part.type)).toEqual(["text", "image_url"]);
    expect(parts[0]?.text).not.toContain("option words");
  });

  // docs/model-results.md has the measured results of the prompt of a submission.
  it("keeps the prompt of a submission as it was, byte for byte", () => {
    const hash = createHash("sha256").update(JSON.stringify(readPageMessages("i", ["Bells"]))).digest("hex");
    expect(hash).toBe("4dff6900542dbef00ccb015478aae5ec1300bba7ca012592baf8bd8aa45bdd38");
  });

  it("asks for the cells of a table for a page of a specification, and takes no other document", async () => {
    const { env, ai } = makeEnv([reply({ lines: LINES })]);
    expect((await worker.fetch(post(DEV, body({ document: "specification" })), env)).status).toBe(200);
    const messages = ai.calls[0]!.inputs.messages;
    expect(messages).toEqual(readPageMessages(PNG, OPTIONS, "specification"));
    const [system, user] = readPageMessages(PNG, OPTIONS, "specification");
    expect(system.content).toMatch(/one page of the specification of an insurance question set/);
    expect(system.content).toMatch(/\| --- \| --- \|/);
    expect(system.content).not.toMatch(/broker submission/);
    expect(user).toEqual(readPageMessages(PNG, OPTIONS)[1]);
    for (const document of ["submission", "", 1]) expect((await worker.fetch(post(DEV, body({ document })), env)).status).toBe(400);
    expect(ai.calls).toHaveLength(1);
  });

  it("takes a JPEG and a page with no option words", async () => {
    const { env } = makeEnv([reply({ lines: ["Scanned text"] })]);
    const response = await worker.fetch(post(DEV, body({ image: JPEG, options: [] })), env);
    expect(response.status).toBe(200);
    expect(((await response.json()) as ReadPageReply).lines).toEqual(["Scanned text"]);
  });

  it.each([
    ["no lines", {}],
    ["lines that are not text", { lines: [1, 2] }],
    ["an extra field", { lines: LINES, note: "x" }],
  ])("returns no lines and one blocking issue for a reply with %s, which does not parse", async (_name, value) => {
    const { env } = makeEnv([reply(value)]);
    const response = await worker.fetch(post(DEV, body()), env);
    expect(response.status).toBe(200);
    const result = (await response.json()) as ReadPageReply;
    expect(result.lines).toBeNull();
    expect(result.issues).toEqual([{ id: "act:unreadable-page", title: expect.any(String), reason: expect.any(String), blocking: true }]);
  });

  it("gives bad-reply for a reply that is not JSON", async () => {
    const { env } = makeEnv([{ reply: choicesReply("The page says hello.") }]);
    const response = await worker.fetch(post(DEV, body()), env);
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "bad-reply", message: expect.any(String) });
  });

  it.each([
    [platformError(429), 429, "rate-limited"],
    [platformError(504), 502, "unavailable"],
    [new Error("boom"), 502, "failed"],
  ] as const)("maps a model error to its status and kind", async (error, status, kind) => {
    const { env } = makeEnv([{ error }]);
    const response = await worker.fetch(post(DEV, body()), env);
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: kind, message: expect.any(String) });
  });

  it.each([
    ["an extra field", body({ page: 3 })],
    ["no image", JSON.stringify({ task: "read-page", options: [] })],
    ["an image that is not a data URI", body({ image: "https://example.com/page.png" })],
    ["a GIF", body({ image: `data:image/gif;base64,${base64([0x47, 0x49, 0x46, 0x38, 0x39, 0x61])}` })],
    ["a PNG data URI with other bytes", body({ image: `data:image/png;base64,${base64([0xff, 0xd8, 0xff, 0xe0, 1, 2])}` })],
    ["a JPEG data URI with other bytes", body({ image: `data:image/jpeg;base64,${base64([0x89, 0x50, 0x4e, 0x47, 1, 2])}` })],
    ["an image that is not base64", body({ image: "data:image/png;base64,iVBOR w0KGgo=" })],
    ["an image over its limit", body({ image: PNG + "A".repeat(MAX_PAGE_IMAGE_CHARS) })],
    ["options that are not a list", body({ options: "None" })],
    ["an option that is not text", body({ options: [1] })],
    ["an empty option", body({ options: [""] })],
    ["an option over 80 characters", body({ options: ["a".repeat(81)] })],
    ["an option with a control character", body({ options: ["No\u0000ne"] })],
    ["too many options", body({ options: Array.from({ length: 1001 }, () => "Yes") })],
    ["an effort", body({ effort: "low" })],
  ])("gives 400 for %s, and calls no model", async (_name, raw) => {
    const { env, ai } = makeEnv([reply({ lines: LINES })]);
    const response = await worker.fetch(post(DEV, raw), env);
    expect(response.status).toBe(400);
    expect(ai.calls).toEqual([]);
  });

  it("gives 413 for a body over the body limit, and calls no model", async () => {
    const { env, ai } = makeEnv([reply({ lines: LINES })]);
    const response = await worker.fetch(post(DEV, body({ image: "A".repeat(MAX_BODY_BYTES) })), env);
    expect(response.status).toBe(413);
    expect(ai.calls).toEqual([]);
  });

  it("keeps the image limit under the body limit", () => {
    // The UTF-8 worst case of the option words: 1000 words of 80 UTF-16 units, at most 3 bytes for each unit (a pair of
    // surrogates is 2 units and 4 bytes), each with 2 quotes and a comma. The rest of the body is under 100 bytes.
    const words = 1000 * (80 * 3 + 3);
    expect(MAX_PAGE_IMAGE_CHARS + words + 100).toBeLessThan(MAX_BODY_BYTES);
  });

  it("works in local dev mode", async () => {
    const { env } = makeEnv([reply({ lines: LINES })]);
    expect((await worker.fetch(post(LOCAL, body(), { origin: VITE }), env)).status).toBe(200);
  });
});

describe("act privacy, task read-page", () => {
  afterEach(() => vi.restoreAllMocks());

  it("writes no byte of the image, no option word, and no model text to the console", async () => {
    const methods = ["log", "info", "warn", "error", "debug", "trace"] as const;
    const spies = methods.map((method) => vi.spyOn(console, method).mockImplementation(() => {}));
    const image = `data:image/png;base64,${base64([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array.from("Unique image 4301", (char) => char.charCodeAt(0))])}`;
    const markers = { image: image.slice(22), option: "Calloway4302", model: "Unique model text 4303" };
    const steps: FakeAiStep[] = [
      reply({ lines: [markers.model] }),
      reply({ lines: [markers.model], extra: markers.model }),
      { reply: choicesReply(markers.model) },
      { error: platformError(502, markers.model) },
      { error: new Error(markers.model) },
    ];
    const { env } = makeEnv(steps);
    for (let i = 0; i < steps.length; i += 1) await worker.fetch(post(DEV, body({ image, options: [markers.option] })), env);
    await worker.fetch(post(DEV, body({ image, options: [markers.option], extra: markers.option })), env);
    expect(spies.some((spy) => spy.mock.calls.length > 0)).toBe(true);
    for (const spy of spies) {
      for (const call of spy.mock.calls) {
        const text = call.map((arg) => (arg instanceof Error ? `${arg.message} ${arg.stack}` : JSON.stringify(arg) ?? String(arg))).join(" ");
        for (const value of [...Object.values(markers), "Calloway"]) expect(text).not.toContain(value);
      }
    }
  });
});
