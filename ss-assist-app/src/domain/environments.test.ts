import { describe, expect, it } from "vitest";
import { ENVIRONMENTS, environmentFromHostname, isKnownBase, REAL_EMAIL_ENVIRONMENTS } from "./environments";

describe("ENVIRONMENTS", () => {
  it("holds exactly the four API bases", () => {
    expect(ENVIRONMENTS).toEqual({
      dev: { name: "dev", base: "https://api.dev.schemeserve.com" },
      labs: { name: "labs", base: "https://api.labs.schemeserve.com" },
      beta: { name: "beta", base: "https://api.beta.schemeserve.com" },
      live: { name: "live", base: "https://api.schemeserve.com" },
    });
  });
});

describe("REAL_EMAIL_ENVIRONMENTS", () => {
  it("holds each environment except dev", () => {
    expect([...REAL_EMAIL_ENVIRONMENTS].sort()).toEqual(["beta", "labs", "live"]);
  });
});

describe("isKnownBase", () => {
  it.each([
    "https://api.dev.schemeserve.com",
    "https://api.labs.schemeserve.com",
    "https://api.beta.schemeserve.com",
    "https://api.schemeserve.com",
  ])("accepts %s", (base) => {
    expect(isKnownBase(base)).toBe(true);
  });

  it.each([
    "https://api.dev.schemeserve.com/",
    "http://api.dev.schemeserve.com",
    "https://API.dev.schemeserve.com",
    "https://api.dev.schemeserve.com.evil.com",
    "https://api.qa.schemeserve.com",
    "",
  ])("refuses %s", (base) => {
    expect(isKnownBase(base)).toBe(false);
  });
});

describe("environmentFromHostname", () => {
  it.each([
    ["acme.dev.schemeserve.com", "dev"],
    ["acme.labs.schemeserve.com", "labs"],
    ["acme.beta.schemeserve.com", "beta"],
    ["acme.schemeserve.com", "live"],
    ["ACME.Dev.SchemeServe.com", "dev"],
    ["my-broker2.schemeserve.com", "live"],
    ["www.schemeserve.com", "live"],
    ["api.schemeserve.com", "live"],
  ])("maps %s to %s", (host, environment) => {
    expect(environmentFromHostname(host)).toBe(environment);
  });

  it.each([
    "",
    "schemeserve.com",
    "dev.schemeserve.com",
    "labs.schemeserve.com",
    "beta.schemeserve.com",
    "schemeserve.com.evil.com",
    "acme.schemeserve.com.evil.com",
    "evilschemeserve.com",
    "acme.evilschemeserve.com",
    "localhost",
    "127.0.0.1",
    "[::1]",
    "acme.dev.schemeserve.com:8443",
    "acme.schemeserve.com:443",
    "a.b.schemeserve.com",
    "a.b.dev.schemeserve.com",
    "acme.qa.schemeserve.com",
    "acme.schemeserve.com.",
    ".schemeserve.com",
    "-acme.schemeserve.com",
    "acme-.schemeserve.com",
    "ac_me.schemeserve.com",
    "\u212Acme.schemeserve.com",
    "acme.schemeserve.\u0130o",
    "acm\u00e9.schemeserve.com",
  ])("returns no result for %j", (host) => {
    expect(environmentFromHostname(host)).toBeUndefined();
  });
});
