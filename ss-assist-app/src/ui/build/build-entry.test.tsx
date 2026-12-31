// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { SEARCH_SIZE } from "../../client/schemes";
import type { EnvironmentName } from "../../domain/environments";
import { startOnLive } from "../../../test/live-sessions";
import { App } from "../App";
import { BUILD_TEXT } from "./BuildPanel";

// Slice 11 Task 7: the "Build from a source" start card has the rule of the import card. It shows with no scheme open,
// when the session can write (slice 13 Task 4). The read of a workbook sends no request.

const SESSION_URL = "/apps/assist/api/session";
const BASES: Record<EnvironmentName, string> = {
  dev: "https://api.dev.schemeserve.com",
  labs: "https://api.labs.schemeserve.com",
  beta: "https://api.beta.schemeserve.com",
  live: "https://api.schemeserve.com",
};
const HOSTS: Record<EnvironmentName, string> = {
  dev: "acme.dev.schemeserve.com",
  labs: "acme.labs.schemeserve.com",
  beta: "acme.beta.schemeserve.com",
  live: "acme.schemeserve.com",
};
const PROPERTY_OWNERS = resolve("test/fixtures/acturis/Property Owners.xlsx");

// The scheme of the scheme-open case, as in start-view.test.tsx. Synthetic data only.
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic cargo";

function scheme() {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7 };
}

function page(items: unknown[]) {
  return { skip: 0, size: SEARCH_SIZE, sortBy: null, sortDirection: 0, totalItemCount: items.length, items };
}

function routes(environment: EnvironmentName) {
  const base = BASES[environment];
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment, accessGroup: "Administrators", userId: 42 }),
    [`${base}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${base}/schemes/`]: () => json(200, page([scheme()])),
    [`${base}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
    [`${base}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, JSON.parse(validRaw)),
    [`${base}/datalookups/`]: () => json(200, { ...page([]), size: 100 }),
  };
  return fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const key = url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname;
    const handler = table[key];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
}

function openScheme() {
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  return screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }).then((button) => fireEvent.click(button));
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

async function start(environment: EnvironmentName) {
  const api = routes(environment);
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: HOSTS[environment] }} />);
  await screen.findByText("Test Person");
  return api;
}

function proposalPanel() {
  return within(screen.getByRole("region", { name: "Proposal" }));
}

describe("The build from a source entry", () => {
  it("does not show in an own session on live", async () => {
    await startOnLive("own", routes("dev"));
    expect(screen.getByRole("heading", { name: "What must happen?" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Build from a source/ })).toBeNull();
  });

  it.each(["dev", "labs", "beta", "live"] as const)("shows in a cookie session on %s with no scheme open and opens the read view", async (environment) => {
    await start(environment);
    fireEvent.click(screen.getByRole("button", { name: /^Build from a source/ }));
    await proposalPanel().findByRole("heading", { name: BUILD_TEXT.title });
    expect(proposalPanel().getByLabelText("Source workbook")).toBeTruthy();
  });

  it("names no environment on the start cards of the build and of the import", async () => {
    await start("live");
    for (const name of [/^Build from a source/, /^Import a scheme bundle/]) {
      expect(screen.getByRole("button", { name }).textContent).not.toMatch(/\b(dev|labs|beta|live)\b/i);
    }
  });

  it("does not show with a scheme open", async () => {
    await start("dev");
    expect(screen.getByRole("button", { name: /^Build from a source/ })).toBeTruthy();
    await openScheme();
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    expect(screen.queryByRole("button", { name: /^Build from a source/ })).toBeNull();
  });

  it("reads a workbook with no request to the API or the Worker", async () => {
    const api = await start("dev");
    fireEvent.click(screen.getByRole("button", { name: /^Build from a source/ }));
    await proposalPanel().findByRole("heading", { name: BUILD_TEXT.title });
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const callsBefore = api.calls.length;
    const bytes = new Uint8Array(readFileSync(PROPERTY_OWNERS));
    fireEvent.change(proposalPanel().getByLabelText("Source workbook"), { target: { files: [new File([bytes], "Property Owners.xlsx")] } });
    await proposalPanel().findByRole("heading", { name: BUILD_TEXT.readTitle }, { timeout: 15000 });
    expect(api.calls.length).toBe(callsBefore);
    expect(fetchSpy).not.toHaveBeenCalled();
  }, 30000);
});
