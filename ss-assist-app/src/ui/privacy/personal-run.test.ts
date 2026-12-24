import { describe, expect, it, vi } from "vitest";
import { json } from "../../../test/fake-fetch";
import { documentParts, partsCover, type DocumentPart } from "../../domain/privacy/find";
import { runParts, waitingPart, type PartProgress } from "./personal-run";

// The calls that list the personal data of a document (slice 13 Task 42). Each value is made up. No call goes to a model.

// Each line is different, so no two parts have the same text.
const TEXT = Array.from({ length: 1500 }, (_, line) => `${line}: Jane Testley runs the shop.\n`).join("");
const ok = (items: unknown = []) => json(200, { items, model: "glm", durationMs: 1, issues: [] });
const WAITS = { firstDelayMs: 1, stepMs: 0 };

async function run(answer: (text: string, call: number) => Response | Promise<Response>, over: { parts?: PartProgress[]; signal?: AbortSignal } = {}) {
  const bodies: { task: string; text: string }[] = [];
  const onSessionEnded = vi.fn();
  const shown: (readonly PartProgress[])[] = [];
  const parts = await runParts({
    send: async (_url, init) => {
      const body = JSON.parse(String(init.body)) as { task: string; text: string };
      bodies.push(body);
      return answer(body.text, bodies.length);
    },
    signal: over.signal ?? new AbortController().signal,
    current: () => true,
    text: TEXT,
    parts: over.parts ?? documentParts(TEXT).map(waitingPart),
    onProgress: (progress) => shown.push(progress),
    onSessionEnded,
    retryWaits: WAITS,
  });
  return { bodies, parts, shown, onSessionEnded };
}
const textOf = ({ start, end }: DocumentPart) => TEXT.slice(start, end);

describe("runParts", () => {
  it("sends each part one time, with its text only, and keeps each answer", async () => {
    const { bodies, parts } = await run(() => ok([{ kind: "Person", quote: "Jane Testley" }]));
    expect(parts.length).toBeGreaterThan(4);
    expect(bodies.map(({ text }) => text).sort()).toEqual(parts.map(textOf).sort());
    expect(Object.keys(bodies[0]!).sort()).toEqual(["task", "text"]);
    expect(partsCover(parts, TEXT)).toBe(true);
    expect(parts.every(({ state, items }) => state === "answered" && items?.length === 1)).toBe(true);
  });

  it("makes one more call for a part that failed, and then marks it as failed", async () => {
    const { bodies, parts } = await run((text) => (text === textOf(documentParts(TEXT)[1]!) ? json(503, { error: "unavailable" }) : ok()));
    expect(bodies).toHaveLength(parts.length + 1);
    expect(parts.map(({ state }) => state).filter((state) => state !== "answered")).toEqual(["failed"]);
    expect(parts[1]).toMatchObject({ state: "failed", items: null, failure: "unavailable" });
  });

  it("marks a part as failed when Assist cannot read the reply", async () => {
    const { parts } = await run(() => json(200, { items: null, model: "glm", durationMs: 1, issues: [{}] }));
    expect(parts.every(({ state, failure }) => state === "failed" && failure === "bad-reply")).toBe(true);
  });

  it("sends only the parts with no answer again", async () => {
    const parts: PartProgress[] = documentParts(TEXT).map((part, index) => (index === 0 ? { ...part, state: "failed", items: null, failure: "failed" } : { ...part, state: "answered", items: [], failure: null }));
    const again = await run(() => ok([{ kind: "Person", quote: "Jane Testley" }]), { parts });
    expect(again.bodies).toHaveLength(1);
    expect(again.parts.map(({ items }) => items?.length)).toEqual(parts.map((_, index) => (index === 0 ? 1 : 0)));
  });

  it("sends no more after Stop, and says which parts have no answer", async () => {
    const control = new AbortController();
    const { bodies, parts } = await run((_text, call) => {
      if (call === 1) return ok();
      control.abort();
      throw new DOMException("stop", "AbortError");
    }, { signal: control.signal });
    expect(bodies.length).toBeLessThan(parts.length);
    expect(parts.filter(({ state }) => state === "answered").length).toBeLessThanOrEqual(1);
    expect(parts.every(({ state }) => state === "answered" || state === "stopped")).toBe(true);
  });

  it("tells the page when the session ended", async () => {
    const { onSessionEnded, parts } = await run(() => json(401, {}));
    expect(onSessionEnded).toHaveBeenCalled();
    expect(parts.some(({ state }) => state === "answered")).toBe(false);
  });
});
