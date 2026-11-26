import { describe, expect, it } from "vitest";
import { NO_DELETED_MARKER, READINGS } from "./readings";

describe("READINGS", () => {
  it("starts with the reading that Core's list gives no marker for a deleted condition", () => {
    expect(READINGS[0]).toBe(NO_DELETED_MARKER);
    expect(NO_DELETED_MARKER.reading).toMatch(/^Core's list gives no marker for a deleted condition/);
  });

  it("gives each reading a unique id, a basis, and a source", () => {
    const ids = READINGS.map((reading) => reading.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const reading of READINGS) {
      expect(["source", "assumption"]).toContain(reading.basis);
      expect(reading.source.length).toBeGreaterThan(0);
    }
  });
});
