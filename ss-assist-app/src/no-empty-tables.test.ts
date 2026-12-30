import { describe, expect, it, test } from "vitest";
import { mayBeEmpty } from "../test/no-empty-tables";

// The setup file test/no-empty-tables.ts. Without it, vitest makes no test for an empty table and reports a pass.
const none: string[] = [];

describe("an empty table", () => {
  it("throws for it, test, and describe", () => {
    expect(() => it.each(none)).toThrow(/table of \.each is empty/);
    expect(() => it.for(none)).toThrow(/table of \.for is empty/);
    expect(() => test.each(none)).toThrow(/is empty/);
    expect(() => describe.each(none)).toThrow(/is empty/);
  });

  it("does not throw when the test marks the table", () => {
    expect(() => it.each(mayBeEmpty([]))).not.toThrow();
  });
});

it.each(["a", "b"])("still runs a table with rows: %s", (value) => expect(value).toMatch(/^[ab]$/));
