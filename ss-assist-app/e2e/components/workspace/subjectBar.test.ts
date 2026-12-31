import type { Page } from "@playwright/test";
import { describe, expect, it } from "vitest";
import { SubjectBar } from "./subjectBar";

// The heading of an opened scheme. A real scheme name can hold characters that a pattern reads as syntax.
describe("openedHeading", () => {
  function patternFor(name: string): RegExp {
    let pattern: RegExp | undefined;
    const region = { getByRole: (_role: string, options: { name: RegExp }) => (pattern = options.name) };
    new SubjectBar({ getByRole: () => region } as unknown as Page).openedHeading(name);
    if (pattern === undefined) throw new Error("No heading locator.");
    return pattern;
  }

  it("matches the heading of a scheme name with pattern characters, and no other name", () => {
    for (const name of ["Shops (2026)", "Synthetic [A+B] v1.0?"]) expect(patternFor(name).test(`Proposal 3: Open ${name}`), name).toBe(true);
    expect(patternFor("Shops v1.0").test("Proposal 3: Open Shops v1x0")).toBe(false);
  });
});
