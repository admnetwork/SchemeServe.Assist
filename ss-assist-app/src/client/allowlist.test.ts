import { describe, expect, it } from "vitest";
import { canSend, canWrite } from "./allowlist";

const dev = { environment: "dev", base: "https://api.dev.schemeserve.com", readOnly: false } as const;
const live = { environment: "live", base: "https://api.schemeserve.com", readOnly: false } as const;

describe("canWrite", () => {
  it("allows a known base that is not live and not read-only", () => {
    expect(canWrite(dev)).toBe(true);
  });

  it.each([
    ["live", live],
    ["a read-only session", { ...dev, readOnly: true }],
    ["an unknown base", { ...dev, base: "https://api.dev.schemeserve.com.evil.test" }],
    ["a base with a trailing slash", { ...dev, base: "https://api.dev.schemeserve.com/" }],
    ["a live base under another name", { ...dev, base: "https://api.schemeserve.com" }],
  ])("refuses %s", (_name, session) => {
    expect(canWrite(session)).toBe(false);
  });
});

describe("canSend", () => {
  it("allows a GET on live", () => {
    expect(canSend(live, "GET", "/users/self")).toBe(true);
  });

  it.each(["POST", "PUT", "PATCH", "DELETE"])("refuses %s on live", (method) => {
    expect(canSend(live, method, "/schemes/")).toBe(false);
  });

  it.each(["/auth/token", "/auth/refresh"])("allows POST %s on live", (path) => {
    expect(canSend(live, "POST", path)).toBe(true);
  });

  it.each<[string, string]>([
    ["PUT", "/auth/token"],
    ["DELETE", "/auth/refresh"],
    ["POST", "/auth/login"],
    ["POST", "/auth/token/"],
    ["POST", "/auth/token?x=1"],
    ["POST", "/AUTH/TOKEN"],
  ])("refuses %s %s on live", (method, path) => {
    expect(canSend(live, method, path)).toBe(false);
  });

  it("refuses a GET to an unknown base", () => {
    expect(canSend({ ...dev, base: "https://example.test" }, "GET", "/users/self")).toBe(false);
  });
});
