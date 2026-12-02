import { describe, expect, it } from "vitest";
import { callKey, canonicalJson, partHashes, type ModelCall } from "./key";
import { extractFactsBody, mapSubmissionBody, misfitBody, modelCallOf, readPageBody, unitContext } from "./sample-requests";

// The key of one env.AI call (slice 5 Task 28): the call kind, the unit or the page, and a SHA-256 hash of a canonical
// JSON of the model, the inputs, and the options. All requests are synthetic and come from the real act route.

function changed(call: ModelCall, edit: (inputs: Record<string, unknown>) => void): ModelCall {
  const copy = structuredClone(call);
  edit(copy.inputs);
  return copy;
}

function messages(inputs: Record<string, unknown>): { role: string; content: unknown }[] {
  return inputs.messages as { role: string; content: unknown }[];
}

describe("canonicalJson", () => {
  it("sorts the keys at each level, so the order of the keys has no effect", () => {
    expect(canonicalJson({ b: 1, a: { d: [2, { y: 1, x: 2 }], c: null } })).toBe(canonicalJson({ a: { c: null, d: [2, { x: 2, y: 1 }] }, b: 1 }));
    expect(canonicalJson({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');
  });

  it("keeps the order of a list", () => {
    expect(canonicalJson([1, 2])).not.toBe(canonicalJson([2, 1]));
  });
});

describe("callKey", () => {
  it("gives the same key for the same request in two runs", async () => {
    const first = await callKey(await modelCallOf(extractFactsBody()));
    const second = await callKey(await modelCallOf(extractFactsBody()));
    expect(second).toEqual(first);
    expect(first.hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("gives the same key when only the order of the keys differs", async () => {
    const call = await modelCallOf(extractFactsBody());
    const reordered: ModelCall = { inputs: Object.fromEntries(Object.entries(call.inputs).reverse()), model: call.model };
    expect(await callKey(reordered)).toEqual(await callKey(call));
  });

  it("changes the hash for a change to the effort", async () => {
    const call = await modelCallOf(extractFactsBody());
    expect(call.inputs.reasoning_effort).toBe("high");
    const other = changed(call, (inputs) => {
      inputs.reasoning_effort = "max";
    });
    expect((await callKey(other)).hash).not.toBe((await callKey(call)).hash);
  });

  it("changes the hash for a change to the schema", async () => {
    const call = await modelCallOf(mapSubmissionBody());
    const other = changed(call, (inputs) => {
      const format = inputs.response_format as { json_schema: { strict: boolean } };
      format.json_schema.strict = false;
    });
    expect((await callKey(other)).hash).not.toBe((await callKey(call)).hash);
  });

  it("changes the hash for a change to one character of a message", async () => {
    const call = await modelCallOf(extractFactsBody());
    const other = changed(call, (inputs) => {
      const system = messages(inputs)[0]!;
      system.content = `${String(system.content).slice(0, -1)}#`;
    });
    expect((await callKey(other)).hash).not.toBe((await callKey(call)).hash);
  });

  it("changes the hash for a change to the model or to the options", async () => {
    const call = await modelCallOf(extractFactsBody());
    const hash = (await callKey(call)).hash;
    expect((await callKey({ ...call, model: "@cf/synthetic/other" })).hash).not.toBe(hash);
    expect((await callKey({ ...call, options: { gateway: { id: "synthetic" } } })).hash).not.toBe(hash);
  });

  it("names the kind of each call from the request itself", async () => {
    expect((await callKey(await modelCallOf(extractFactsBody()))).kind).toBe("extract-facts");
    expect((await callKey(await modelCallOf(mapSubmissionBody()))).kind).toBe("map-submission");
    expect((await callKey(await modelCallOf(misfitBody()))).kind).toBe("choose-option");
    expect((await callKey(await modelCallOf(readPageBody()))).kind).toBe("read-page");
  });

  it("keeps the kind when the system prompt changes", async () => {
    const call = await modelCallOf(mapSubmissionBody());
    const other = changed(call, (inputs) => {
      messages(inputs)[0]!.content = "A new synthetic system prompt.";
    });
    expect((await callKey(other)).kind).toBe("map-submission");
  });

  it("names the unit of a map-submission call by the page ids of its context", async () => {
    const key = await callKey(await modelCallOf(mapSubmissionBody()));
    expect(key.unit).toBe(unitContext().pages.map((page) => page.pageId).join(","));
    expect((await callKey(await modelCallOf(extractFactsBody()))).unit).toBeUndefined();
  });

  it("puts the kind, the unit, and the hash in the id", async () => {
    const key = await callKey(await modelCallOf(mapSubmissionBody()));
    expect(key.id).toBe(`${key.kind}|${key.unit}|${key.hash}`);
  });
});

describe("partHashes", () => {
  it("gives the parts of each call kind", async () => {
    expect(Object.keys(await partHashes(await modelCallOf(extractFactsBody()))).sort()).toEqual(["settings", "system", "transcript"]);
    expect(Object.keys(await partHashes(await modelCallOf(mapSubmissionBody()))).sort()).toEqual(["context", "settings", "system", "transcript"]);
    expect(Object.keys(await partHashes(await modelCallOf(misfitBody()))).sort()).toEqual(["context", "settings", "system", "transcript"]);
    expect(Object.keys(await partHashes(await modelCallOf(readPageBody()))).sort()).toEqual(["context", "settings", "system", "transcript"]);
  });

  it("changes only the transcript part for a change to the submission of a map-submission call", async () => {
    const a = await partHashes(await modelCallOf(mapSubmissionBody()));
    const b = await partHashes(await modelCallOf(mapSubmissionBody({ submission: "Another synthetic submission. Cover starts on 1 June 2026. The property is a detached house." })));
    expect((Object.keys(a) as (keyof typeof a)[]).filter((part) => a[part] !== b[part])).toEqual(["transcript"]);
  });
});
