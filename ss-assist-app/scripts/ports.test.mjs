import { describe, expect, it } from "vitest";
import { parsePort } from "./ports.mjs";

describe("parsePort", () => {
  it("returns the default when the variable is not set", () => {
    expect(parsePort(undefined, 5174, "ASSIST_PORT")).toBe(5174);
  });

  it.each([
    ["1", 1],
    ["8788", 8788],
    ["65535", 65535],
  ])("accepts %s", (value, port) => {
    expect(parsePort(value, 5174, "ASSIST_PORT")).toBe(port);
  });

  it.each(["", " ", "0", "65536", "-1", "80.5", "1e3", "0x50", "80a", " 80", "abc"])("refuses %j", (value) => {
    expect(() => parsePort(value, 5174, "ASSIST_PORT")).toThrow(
      "ASSIST_PORT must be an integer from 1 to 65535.",
    );
  });
});
