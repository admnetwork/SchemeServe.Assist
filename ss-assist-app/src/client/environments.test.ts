import { describe, expect, it } from "vitest";
import * as domain from "../domain/environments";
import { ENVIRONMENTS, isKnownBase } from "./environments";

describe("client environments", () => {
  it("re-exports the domain table and adds no base", () => {
    expect(ENVIRONMENTS).toBe(domain.ENVIRONMENTS);
    expect(isKnownBase).toBe(domain.isKnownBase);
  });
});
