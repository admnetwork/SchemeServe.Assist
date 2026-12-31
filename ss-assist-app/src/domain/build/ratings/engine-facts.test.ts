import { describe, expect, it } from "vitest";
import priceSource from "./price.ts?raw";
import { ENGINE_FACTS } from "./engine-facts";

// Slice 12 Task 18: one list of the engine facts that the build and the calculator rely on.

describe("ENGINE_FACTS", () => {
  it("gives each fact an id, a source, and what shows it", () => {
    expect(ENGINE_FACTS.map(({ id }) => id)).toEqual(ENGINE_FACTS.map((_, index) => `F${index + 1}`));
    for (const { id, fact, source, check } of ENGINE_FACTS) expect([fact, source, check].every((text) => text.length > 10), id).toBe(true);
  });

  it("has each fact that the calculator names", () => {
    const named = new Set((priceSource.match(/\bF[0-9]+\b/g) ?? []));
    expect(named.size).toBeGreaterThan(10);
    for (const id of named) expect(ENGINE_FACTS.some((fact) => fact.id === id), id).toBe(true);
  });

  it("names the Publish code for a fixed premium, and the setting that stops the calculation for the days", () => {
    const [group, days] = ["F31", "F32"].map((id) => ENGINE_FACTS.find((fact) => fact.id === id)!);
    expect(group!.source).toContain("QuestionSetsData.cs:478-495, :551-577");
    expect(group!.source).toContain("add-on");
    expect(group!.fact).toContain("group 0");
    expect(days!.fact).toContain("DoNotProRataMTA");
  });

  it("says that nobody tested a fact on dev", () => {
    expect(ENGINE_FACTS.filter(({ confirmedOnDev }) => confirmedOnDev)).toEqual([]);
  });
});
