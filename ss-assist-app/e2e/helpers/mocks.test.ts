import { describe, expect, it } from "vitest";
import { assertAllMocked, classify, findMock, unmockedReport, unusedMocks, type MockFile, type NamedMock } from "./mocks";

// The pure parts of the strict mock router of the e2e tests (slice 5 Task 26). All routes and values are synthetic.

function mock(method: string, route: string, extra: Partial<MockFile> = {}): NamedMock {
  return { name: `${method} ${route}`, file: { openapi: { method, route }, data: { route }, ...extra } };
}

const SCHEME = mock("GET", "/schemes/{schemeId}");
const SEARCH = mock("GET", "/schemes/");
const INITIALISE = mock("GET", "/quote/schemes/{schemeId}:initialise", { query: { quoteType: "FirstPremium" } });
const TOKEN = mock("POST", "/auth/token");
const MOCKS = [SCHEME, SEARCH, INITIALISE, TOKEN];

function url(text: string): URL {
  return new URL(text);
}

describe("findMock", () => {
  it("matches the method and the OpenAPI route, with a parameter for each path segment", () => {
    expect(findMock(MOCKS, "GET", url("https://api.dev.schemeserve.com/schemes/55"))).toBe(SCHEME);
    expect(findMock(MOCKS, "POST", url("https://api.dev.schemeserve.com/schemes/55"))).toBeUndefined();
    expect(findMock(MOCKS, "GET", url("https://api.dev.schemeserve.com/schemes/55/extra"))).toBeUndefined();
  });

  it("matches a route with or without the trailing slash, and ignores a query that the mock does not name", () => {
    expect(findMock(MOCKS, "GET", url("https://api.dev.schemeserve.com/schemes?Search=Synthetic&Size=25"))).toBe(SEARCH);
    expect(findMock(MOCKS, "POST", url("https://api.dev.schemeserve.com/auth/token"))).toBe(TOKEN);
  });

  it("matches a route with an action after the parameter only when the query that the mock names agrees", () => {
    const base = "https://api.dev.schemeserve.com/quote/schemes/55:initialise?quoteStage=Quote";
    expect(findMock(MOCKS, "GET", url(`${base}&quoteType=FirstPremium`))).toBe(INITIALISE);
    expect(findMock(MOCKS, "GET", url(`${base}&quoteType=Renewal`))).toBeUndefined();
  });
});

describe("classify", () => {
  it("gives api for a SchemeServe API base, with the path relative to that base", () => {
    expect(classify(url("https://api.labs.schemeserve.com/users/self"))).toEqual({ kind: "api" });
    expect(classify(url("https://api.schemeserve.com/users/self"))).toEqual({ kind: "api" });
  });

  it("gives loopback for the e2e Worker and its assets", () => {
    expect(classify(url("http://127.0.0.1:8791/apps/assist/api/act"))).toEqual({ kind: "loopback" });
    expect(classify(url("http://localhost:8791/apps/assist/"))).toEqual({ kind: "loopback" });
  });

  it("gives outside for every other host, also a host that only looks like an API base", () => {
    expect(classify(url("https://frontend.schemeserve.com/frontend/fonts/Graphik-Regular.woff2"))).toEqual({ kind: "outside" });
    expect(classify(url("https://api.dev.schemeserve.com.example.invalid/users/self"))).toEqual({ kind: "outside" });
    expect(classify(url("http://api.dev.schemeserve.com/users/self"))).toEqual({ kind: "outside" });
  });
});

describe("unmockedReport", () => {
  it("gives null when every call matched a mock", () => {
    expect(unmockedReport({ unmocked: [], outside: [] })).toBeNull();
    expect(() => assertAllMocked({ unmocked: [], outside: [] })).not.toThrow();
  });

  it("makes the teardown check throw with the URL of a call that came after the last step", () => {
    expect(() => assertAllMocked({ unmocked: ["GET https://api.dev.schemeserve.com/cases/1"], outside: [] })).toThrow(
      "GET https://api.dev.schemeserve.com/cases/1",
    );
  });

  it("names each unmocked call by its method and URL, and each request outside loopback", () => {
    const report = unmockedReport({
      unmocked: ["GET https://api.dev.schemeserve.com/insurers/scheme/55"],
      outside: ["GET https://example.invalid/x"],
    });
    expect(report).toContain("GET https://api.dev.schemeserve.com/insurers/scheme/55");
    expect(report).toContain("GET https://example.invalid/x");
  });
});

describe("unusedMocks", () => {
  it("names each mock that no call used, in the order of the list", () => {
    expect(unusedMocks(MOCKS, { served: new Set([SCHEME.name, TOKEN.name]) })).toEqual([SEARCH.name, INITIALISE.name]);
    expect(unusedMocks(MOCKS, { served: new Set(MOCKS.map((item) => item.name)) })).toEqual([]);
  });
});
