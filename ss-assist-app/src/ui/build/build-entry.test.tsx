// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import type { EnvironmentName } from "../../domain/environments";
import { App } from "../App";
import { BUILD_TEXT } from "./BuildPanel";

// Slice 11 Task 7: the "Build from a source" start card has the rule of the import card. It shows with no scheme open,
// on dev, labs, and beta. It never shows on live. The read of a workbook sends no request.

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

function routes(environment: EnvironmentName) {
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment, accessGroup: "Administrators", userId: 42 }),
    [`${BASES[environment]}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
  };
  return fakeFetch((url, init) => {
    const handler = table[url];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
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
  it("does not show on live", async () => {
    await start("live");
    expect(screen.getByRole("heading", { name: "What must happen?" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Build from a source/ })).toBeNull();
  });

  it.each(["dev", "labs", "beta"] as const)("shows on %s with no scheme open and opens the read view", async (environment) => {
    await start(environment);
    fireEvent.click(screen.getByRole("button", { name: /^Build from a source/ }));
    await proposalPanel().findByRole("heading", { name: BUILD_TEXT.title });
    expect(proposalPanel().getByLabelText("Source workbook")).toBeTruthy();
  });

  it("reads a workbook with no request to the API or the Worker", async () => {
    const api = await start("dev");
    fireEvent.click(screen.getByRole("button", { name: /^Build from a source/ }));
    await proposalPanel().findByRole("heading", { name: BUILD_TEXT.title });
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const callsBefore = api.calls.length;
    const bytes = new Uint8Array(readFileSync(PROPERTY_OWNERS));
    fireEvent.change(proposalPanel().getByLabelText("Source workbook"), { target: { files: [new File([bytes], "Property Owners.xlsx")] } });
    await proposalPanel().findByRole("heading", { name: BUILD_TEXT.readTitle });
    expect(api.calls.length).toBe(callsBefore);
    expect(fetchSpy).not.toHaveBeenCalled();
  }, 30000);
});
