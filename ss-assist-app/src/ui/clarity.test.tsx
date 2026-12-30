// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { deferred, fakeAccessToken, fakeFetch, json, tokenResponse, type FetchHandler } from "../../test/fake-fetch";
import type { SessionIdentity } from "../client/session";
import { App } from "./App";
import { isClarityProjectId } from "../domain/clarity";
import { clarityTags, loadClarity, pageClarityProjectId, startClarity, type ClarityApi, type ClarityLoader } from "./clarity";
import appSource from "./App.tsx?raw";
import claritySource from "./clarity.ts?raw";

// Slice 2a Task 19: Clarity records Assist sessions of Administrators and AdmSuperUsers. No id means Clarity is off, and
// then Assist loads no Clarity code. All ids and values are synthetic.

const fakeClarity = vi.hoisted(() => ({ calls: [] as unknown[][] }));
vi.mock("@microsoft/clarity", () => ({
  default: {
    init: (...args: unknown[]) => fakeClarity.calls.push(["init", ...args]),
    consentV2: (...args: unknown[]) => fakeClarity.calls.push(["consentV2", ...args]),
    identify: (...args: unknown[]) => fakeClarity.calls.push(["identify", ...args]),
    setTag: (...args: unknown[]) => fakeClarity.calls.push(["setTag", ...args]),
  },
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  fakeClarity.calls.length = 0;
  localStorage.clear();
  sessionStorage.clear();
  document.head.querySelector('meta[name="clarity-project-id"]')?.remove();
});

// The UI Worker writes this tag into the page (src/worker/ui.ts).
function setPageId(content: string): void {
  const meta = document.createElement("meta");
  meta.name = "clarity-project-id";
  meta.content = content;
  document.head.append(meta);
}

const ID = "synthid42";
const SESSION_URL = "/apps/assist/api/session";
const DEV = "https://api.dev.schemeserve.com";
const DEV_HOST = "acme.dev.schemeserve.com";

function identity(fields: Partial<SessionIdentity> = {}): SessionIdentity {
  return {
    mode: "cookie",
    environment: "dev",
    base: DEV,
    accountId: 7,
    userId: 42,
    revision: 1,
    readOnly: false,
    accessGroup: "Administrators",
    ...fields,
  };
}

// A fake of the four calls that Assist makes, which records each call in order.
function recorder(): { api: ClarityApi; calls: unknown[][]; load: ReturnType<typeof vi.fn<ClarityLoader>> } {
  const calls: unknown[][] = [];
  const api: ClarityApi = {
    init: (...args) => void calls.push(["init", ...args]),
    consentV2: (...args) => void calls.push(["consentV2", ...args]),
    identify: (...args) => void calls.push(["identify", ...args]),
    setTag: (...args) => void calls.push(["setTag", ...args]),
  };
  return { api, calls, load: vi.fn<ClarityLoader>(() => Promise.resolve(api)) };
}

const DEV_PAGE = { hostname: DEV_HOST, origin: `https://${DEV_HOST}` };
const LOCAL_PAGE = { hostname: "localhost", origin: "http://localhost:5174" };

describe("isClarityProjectId", () => {
  it.each([undefined, null, 42, "", " ", "bad id", "a/b", "x".repeat(33)])("refuses %j", (value) => {
    expect(isClarityProjectId(value)).toBe(false);
  });

  it("accepts letters and digits", () => {
    expect(isClarityProjectId(ID)).toBe(true);
  });
});

describe("pageClarityProjectId", () => {
  it("gives undefined when the page has no tag", () => {
    expect(pageClarityProjectId()).toBeUndefined();
  });

  it("reads the id from the tag of the page", () => {
    setPageId(ID);
    expect(pageClarityProjectId()).toBe(ID);
  });

  it("refuses a value that is not an id", () => {
    setPageId("bad id");
    expect(pageClarityProjectId()).toBeUndefined();
  });
});

describe("clarityTags", () => {
  it("copies the staff tags of the SchemeServe frontend, with no email and no user name", () => {
    expect(clarityTags(identity(), DEV_PAGE)).toEqual([
      ["masterAccountId", "7"],
      ["userId", "42"],
      ["accessGroup", "Administrators"],
      ["masterUrl", `https://${DEV_HOST}`],
      ["app", "assist"],
    ]);
  });

  it("adds app=assist-local on localhost", () => {
    expect(clarityTags(identity({ mode: "own" }), LOCAL_PAGE)).toContainEqual(["app", "assist-local"]);
  });

  it("gives one app tag per session, so a filter on app=assist leaves out local sessions", () => {
    const appTags = (page: typeof DEV_PAGE) => clarityTags(identity(), page).filter(([key]) => key === "app");
    expect(appTags(DEV_PAGE)).toEqual([["app", "assist"]]);
    expect(appTags(LOCAL_PAGE)).toEqual([["app", "assist-local"]]);
  });
});

describe("startClarity", () => {
  it("does not load Clarity with no id", async () => {
    const fake = recorder();
    expect(await startClarity(undefined, identity(), DEV_PAGE, fake.load)).toBe(false);
    expect(fake.load).not.toHaveBeenCalled();
  });

  it("does not load Clarity for a group that may not open Assist", async () => {
    const fake = recorder();
    expect(await startClarity(ID, identity({ accessGroup: "Brokers" }), DEV_PAGE, fake.load)).toBe(false);
    expect(await startClarity(ID, identity({ accessGroup: undefined }), DEV_PAGE, fake.load)).toBe(false);
    expect(fake.load).not.toHaveBeenCalled();
  });

  it("calls init, consentV2, identify with the user id only, then the tags", async () => {
    const fake = recorder();
    expect(await startClarity(ID, identity(), DEV_PAGE, fake.load)).toBe(true);
    expect(fake.calls).toEqual([
      ["init", ID],
      ["consentV2", { ad_Storage: "denied", analytics_Storage: "granted" }],
      ["identify", "42"],
      ["setTag", "masterAccountId", "7"],
      ["setTag", "userId", "42"],
      ["setTag", "accessGroup", "Administrators"],
      ["setTag", "masterUrl", `https://${DEV_HOST}`],
      ["setTag", "app", "assist"],
    ]);
  });

  it("returns false and throws nothing when the load fails", async () => {
    const load = vi.fn<ClarityLoader>(() => Promise.reject(new Error("offline")));
    expect(await startClarity(ID, identity(), DEV_PAGE, load)).toBe(false);
  });

  it("loads the package with a dynamic import", async () => {
    const api = await loadClarity();
    api.init(ID);
    expect(fakeClarity.calls).toEqual([["init", ID]]);
  });
});

describe("Clarity code split", () => {
  // A static import puts Clarity in the main chunk. Only the dynamic import in clarity.ts may name the package.
  const files = import.meta.glob<string>(["../**/*.{ts,tsx}", "!../**/*.test.{ts,tsx}"], { query: "?raw", import: "default", eager: true });

  it("has no static import of @microsoft/clarity in any source file", () => {
    for (const [file, text] of Object.entries(files)) {
      if (/\.test\.tsx?$/.test(file)) continue;
      expect(text, file).not.toMatch(/(?:^|\n)\s*import\s[^;]*["']@microsoft\/clarity["']/);
      expect(text, file).not.toMatch(/export\s[^;]*from\s*["']@microsoft\/clarity["']/);
    }
    expect(claritySource).toMatch(/import\(\s*["']@microsoft\/clarity["']\s*\)/);
    expect(appSource).not.toContain("@microsoft/clarity");
  });
});

describe("App and Clarity", () => {
  function routes(table: Record<string, FetchHandler>) {
    return fakeFetch((url, init) => {
      const handler = table[url];
      return handler ? handler(url, init) : json(404, { error: "not_found" });
    });
  }

  const COOKIE_PAGE = { cookie: `ss_access=${fakeAccessToken()}`, hostname: DEV_HOST };

  it("loads no Clarity code when the page has no id", async () => {
    const fake = recorder();
    const api = routes({ [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }) });
    render(<App fetch={api.fetch} page={COOKIE_PAGE} clarity={fake.load} />);
    await screen.findByText("DEV");
    await act(async () => {});
    expect(fake.load).not.toHaveBeenCalled();
  });

  it("loads no Clarity code when the access check fails", async () => {
    setPageId(ID);
    const fake = recorder();
    const api = routes({ [SESSION_URL]: () => json(403, { error: "forbidden" }) });
    render(<App fetch={api.fetch} page={COOKIE_PAGE} clarity={fake.load} />);
    await screen.findByText("You do not have access to SchemeServe Assist.");
    await act(async () => {});
    expect(fake.load).not.toHaveBeenCalled();
  });

  it("starts Clarity only after the access check passes", async () => {
    setPageId(ID);
    const fake = recorder();
    const answer = deferred<Response>();
    const api = routes({ [SESSION_URL]: () => answer.promise });
    render(<App fetch={api.fetch} page={COOKIE_PAGE} clarity={fake.load} />);
    await act(async () => {});
    expect(fake.load).not.toHaveBeenCalled();
    answer.resolve(json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }));
    await screen.findByText("DEV");
    await vi.waitFor(() => expect(fake.calls[0]).toEqual(["init", ID]));
    expect(fake.calls).toContainEqual(["identify", "42"]);
    expect(fake.calls).toContainEqual(["consentV2", { ad_Storage: "denied", analytics_Storage: "granted" }]);
    expect(fake.calls).toContainEqual(["setTag", "masterUrl", `https://${DEV_HOST}`]);
  });

  it("starts Clarity in local dev mode only after the own sign-in, with app=assist-local", async () => {
    setPageId(ID);
    const fake = recorder();
    const api = routes({
      [SESSION_URL]: () => json(200, { mode: "local" }),
      [`${DEV}/auth/token`]: () => tokenResponse(),
      [`${DEV}/users/self`]: () => json(200, { firstname: "Ada", surname: "Lovelace" }),
    });
    render(<App fetch={api.fetch} page={{ cookie: "", hostname: "localhost" }} clarity={fake.load} />);
    await screen.findByRole("heading", { name: "Sign in" });
    await act(async () => {});
    expect(fake.load).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("User name"), { target: { value: "ada.l" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "synthetic-pass" } });
    fireEvent.change(screen.getByLabelText("Account id"), { target: { value: "7" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in to dev" }));
    await screen.findByText("Ada Lovelace");
    await vi.waitFor(() => expect(fake.calls[0]).toEqual(["init", ID]));
    expect(fake.calls).toContainEqual(["setTag", "app", "assist-local"]);
  });

  it("does not start Clarity after an own sign-in of a group that may not open Assist", async () => {
    setPageId(ID);
    const fake = recorder();
    const api = routes({
      [SESSION_URL]: () => json(200, { mode: "local" }),
      [`${DEV}/auth/token`]: () => tokenResponse(fakeAccessToken({ AccessGroup: "Brokers" })),
      [`${DEV}/users/self`]: () => json(200, { firstname: "Ada", surname: "Lovelace" }),
    });
    render(<App fetch={api.fetch} page={{ cookie: "", hostname: "localhost" }} clarity={fake.load} />);
    await screen.findByRole("heading", { name: "Sign in" });
    fireEvent.change(screen.getByLabelText("User name"), { target: { value: "ada.l" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "synthetic-pass" } });
    fireEvent.change(screen.getByLabelText("Account id"), { target: { value: "7" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in to dev" }));
    await screen.findByText("Ada Lovelace");
    await act(async () => {});
    expect(fake.load).not.toHaveBeenCalled();
  });
});
