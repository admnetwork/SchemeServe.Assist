// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deferred, fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { fakeArden, makeCall, usageRow } from "../../../test/usage-rows";
import { App } from "../App";
import mainSource from "../main.tsx?raw";
import usageCss from "./usage.css?raw";

// The Usage entry of the subject bar (slice 14 Task 16). Synthetic values only.

// A fixed day, because the page refuses a To date after today.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-24T12:00:00.000Z"));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

const HOSTS = { dev: "acme.dev.schemeserve.com", live: "acme.schemeserve.com" } as const;
const panel = () => within(screen.getByRole("region", { name: "Proposal" }));
const entry = () => screen.queryByRole<HTMLButtonElement>("button", { name: "Usage" });

async function start(accessGroup: string, environment: keyof typeof HOSTS = "dev", act?: Promise<Response>) {
  const arden = fakeArden([usageRow(makeCall(1))]);
  const api = fakeFetch((url, init) => {
    if (url.endsWith("/api/session")) return json(200, { environment, accessGroup, userId: 42 });
    if (url.endsWith("/users/self")) return json(200, { firstname: "Test", surname: "Person" });
    if (url.endsWith("/logs/search/adm")) return arden(url, init);
    if (url.endsWith("/api/act") && act) return act;
    return json(404, { error: "not_found" });
  });
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken({ AccessGroup: accessGroup })}`, hostname: HOSTS[environment] }} />);
  await screen.findByText("Test Person");
  return api;
}

describe("the Usage entry", () => {
  it("does not show for a person who is not an AdmSuperUser", async () => {
    await start("Administrators");
    expect(entry()).toBeNull();
  });

  it.each(["dev", "live"] as const)("opens the page for an AdmSuperUser on %s, and Start leaves it", async (environment) => {
    const api = await start("AdmSuperUsers", environment);
    fireEvent.click(entry()!);
    const heading = panel().getByRole("heading", { level: 1, name: "Usage" });
    expect(document.activeElement).toBe(heading);
    fireEvent.change(panel().getByLabelText("From"), { target: { value: "2026-12-10" } });
    fireEvent.change(panel().getByLabelText("To"), { target: { value: "2026-12-10" } });
    fireEvent.click(panel().getByRole("button", { name: "Show usage" }));
    expect(await panel().findByRole("table", { name: "Cost for each site and workflow" })).toBeTruthy();
    const search = api.calls.find(({ url }) => url.endsWith("/logs/search/adm"));
    expect(new URL(search!.url).hostname).toBe(environment === "live" ? "api.schemeserve.com" : "api.dev.schemeserve.com");
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(await screen.findByRole("heading", { name: "What must happen?" })).toBeTruthy();
  });

  it("is off while a loop runs", async () => {
    const hold = deferred<Response>();
    await start("AdmSuperUsers", "dev", hold.promise);
    const message = screen.getByLabelText("Message to Assist");
    fireEvent.change(message, { target: { value: "Hello" } });
    fireEvent.keyDown(message, { key: "Enter" });
    await waitFor(() => expect(entry()!.disabled).toBe(true));
    expect(entry()!.title).toMatch(/busy/);
    hold.resolve(json(500, {}));
    await waitFor(() => expect(entry()!.disabled).toBe(false));
  });
});

describe("usage.css", () => {
  it("is in the page, scrolls a wide table in its own area, and takes each colour from the tokens", () => {
    expect(mainSource).toContain('import "./usage/usage.css";');
    expect(usageCss).toMatch(/\.usage-table \{[^}]*overflow-x: auto;/);
    expect(usageCss).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
  });
});
