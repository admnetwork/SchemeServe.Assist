import { describe, expect, it } from "vitest";
import { json } from "../../test/fake-fetch";
import { documentParts, MODEL_KINDS, partsCover, type ModelItem } from "../../src/domain/privacy/find";
import { DOCUMENTS, markedDocument } from "./documents";
import { DOCUMENT_NAMES, readPartChars, runDocument } from "./run";
import { scoreDocument, totalOf } from "./score";

// The evaluation of the personal data search (slice 13 Task 42), with a model that makes no mistake and with one that makes
// known mistakes. No call goes to a model. Each value is made up.

const isModelKind = (kind: string): kind is ModelItem["kind"] => (MODEL_KINDS as readonly string[]).includes(kind);
const perfect = (name: string) => async (_url: string, init: RequestInit) => {
  const { text } = JSON.parse(String(init.body)) as { text: string };
  const items = DOCUMENTS[name]!.key.filter(({ kind, value }) => isModelKind(kind) && text.includes(value)).map(({ kind, value }) => ({ kind, quote: value }));
  return json(200, { items, model: "fake", durationMs: 1, issues: [] });
};

describe("markedDocument", () => {
  it("gives the text with no mark, and the key", () => {
    expect(markedDocument("Ask {{Person:Jane Testley}} on {{Phone:07700 900123}}. {{Person:Jane Testley}} knows.")).toEqual({
      text: "Ask Jane Testley on 07700 900123. Jane Testley knows.",
      key: [{ kind: "Person", value: "Jane Testley" }, { kind: "Phone", value: "07700 900123" }],
    });
  });
});

describe("the documents", () => {
  it.each(Object.entries(DOCUMENTS))("%s has a key and no mark", (_name, { text, key }) => {
    expect(text).not.toMatch(/\{\{|\}\}/);
    expect(key.length).toBeGreaterThan(3);
    for (const { value } of key) expect(text).toContain(value);
  });

  it("have a document of more than two parts, and each kind of the model", () => {
    expect(Math.max(...Object.values(DOCUMENTS).map(({ text }) => documentParts(text, 8000).length))).toBeGreaterThan(2);
    const kinds = new Set(Object.values(DOCUMENTS).flatMap(({ key }) => key.map(({ kind }) => kind)));
    for (const kind of MODEL_KINDS) expect(kinds).toContain(kind);
  });
});

describe("runDocument", () => {
  it.each(Object.keys(DOCUMENTS))("gives a full score for %s with a model that makes no mistake", async (name) => {
    const { score, calls } = await runDocument(name, 1, perfect(name));
    expect(score.missed).toEqual([]);
    expect(score.wrong).toEqual([]);
    expect(score.notChecked).toBe(0);
    expect(calls).toHaveLength(documentParts(DOCUMENTS[name]!.text).length);
  });

  it("cuts a document in parts of the given size, and gives the cost and the waiting time", async () => {
    // The size of the product gives another count of parts, so this proves that the given size applies.
    const parts = documentParts(DOCUMENTS.fleet!.text, 4000);
    expect(parts.length).toBeGreaterThan(documentParts(DOCUMENTS.fleet!.text).length);
    const { score, calls, measures } = await runDocument("fleet", 1, perfect("fleet"), 4000);
    expect(score.missed).toEqual([]);
    expect(calls).toHaveLength(parts.length);
    expect(measures).toMatchObject({ calls: parts.length, callsWithNoTokens: parts.length, usdFullRate: null, waitSeconds: expect.any(Number) });
  });
});

it("reads the size of a part", () => {
  expect([undefined, "none", "8000"].map(readPartChars)).toEqual([undefined, Number.POSITIVE_INFINITY, 8000]);
  for (const value of ["0", "400", "1999", "all", ""]) expect(() => readPartChars(value)).toThrow(/--part-chars/);
  // The smallest size still covers each document, and ends.
  for (const { text } of Object.values(DOCUMENTS)) expect(partsCover(documentParts(text, 2000), text)).toBe(true);
});

it("finds a person whole when the model leaves the title out", async () => {
  for (const name of DOCUMENT_NAMES) {
    const bare: Parameters<typeof runDocument>[2] = async (url, init) => {
      const { items } = (await (await perfect(name)(url, init)).json()) as { items: ModelItem[] };
      return json(200, { items: items.map(({ kind, quote }) => ({ kind, quote: quote.replace(/^(?:mr|mrs|ms) /i, "") })), model: "fake", durationMs: 1, issues: [] });
    };
    expect((await runDocument(name, 1, bare)).score.missed).toEqual([]);
  }
});

describe("scoreDocument", () => {
  const document = markedDocument("{{Person:Jane Testley}} of {{Company:Made Up Bakers}}, 1 roof. Jane Testley, {{Phone:07700 900123}}.");
  const score = (items: ModelItem[]) => scoreDocument(document, items, { refused: 0, notChecked: 0 });

  it("counts found, missed, and wrong by kind", () => {
    const { byKind, missed, wrong } = score([{ kind: "Person", quote: "Jane Testley" }, { kind: "Other", quote: "1 roof" }]);
    expect(byKind).toEqual({ Person: { found: 1, missed: 0, wrong: 0 }, Company: { found: 0, missed: 1, wrong: 0 }, Phone: { found: 1, missed: 0, wrong: 0 }, Other: { found: 0, missed: 0, wrong: 1 } });
    expect(missed).toEqual([{ kind: "Company", value: "Made Up Bakers", part: false }]);
    expect(wrong).toEqual([{ kind: "Other", value: "1 roof" }]);
  });

  it("counts a value as missed when a part of it stays", () => {
    expect(score([{ kind: "Person", quote: "Jane" }, { kind: "Company", quote: "Made Up Bakers" }]).missed).toEqual([{ kind: "Person", value: "Jane Testley", part: true }]);
  });

  it("counts a value as found when two items cover it, or when the item has another kind", () => {
    expect(score([{ kind: "Person", quote: "Jane" }, { kind: "Person", quote: "Testley" }, { kind: "Other", quote: "Made Up Bakers" }]).missed).toEqual([]);
  });

  it("adds the scores by kind", () => {
    const one = score([]);
    expect(totalOf([one, one])).toEqual({ Person: { found: 0, missed: 2, wrong: 0 }, Company: { found: 0, missed: 2, wrong: 0 }, Phone: { found: 2, missed: 0, wrong: 0 } });
  });
});
