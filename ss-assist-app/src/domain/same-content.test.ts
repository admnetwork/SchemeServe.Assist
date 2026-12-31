import { describe, expect, it } from "vitest";
import { sameContent } from "./same-content";

describe("The same content", () => {
  it("compares each level, and takes a key with no value as absent", () => {
    expect(sameContent({ a: [1, { b: null }], c: undefined }, { a: [1, { b: null }] })).toBe(true);
    for (const other of [{ a: [1, { b: 0 }] }, { a: [1] }, { a: [1, { b: null }], c: 1 }, { d: [1, { b: null }] }, { a: { 0: 1 } }, null]) expect(sameContent({ a: [1, { b: null }] }, other)).toBe(false);
  });

  it("does not walk a part that both values share", () => {
    const shared = { get big(): unknown { throw new Error("walked"); } };
    expect(sameContent({ name: "a", shared }, { name: "a", shared })).toBe(true);
    expect(sameContent({ name: "a", shared }, { name: "b", shared: { ...{ big: 1 } } })).toBe(false);
  });
});
