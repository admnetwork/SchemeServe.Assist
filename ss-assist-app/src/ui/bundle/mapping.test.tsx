// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BUNDLE_SCHEME, syntheticBundle } from "../../../test/bundle";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import type { EnvironmentName } from "../../domain/environments";
import { App } from "../App";

// Slice 7 Task 7: the mapping review. "Map to <env>" reads the insurers and the lookups of the target with GET only,
// and maps each reference by name. The person's choices stay in React state. Nothing is written.
// Synthetic data only. Every target id is the source id plus 1000, so a leaked source id shows.

// The reads of the review go through the read queue. These tests read with no pause.
vi.mock("../../client/retry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../client/retry")>();
  return { ...actual, pacedReads: (api: Parameters<typeof actual.pacedReads>[0]) => actual.pacedReads(api, { pauseMs: 0 }) };
});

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

type Item = { id: number; name: string };

function page(items: unknown[]) {
  return { skip: 0, size: 100, totalItemCount: items.length, items };
}

function routes(environment: EnvironmentName, insurers: Item[], lookups: Item[]) {
  const base = BASES[environment];
  return fakeFetch((url, init) => {
    if (url === SESSION_URL) return json(200, { environment, accessGroup: "Administrators", userId: 42 });
    if (url === `${base}/users/self`) return json(200, { firstname: "Test", surname: "Person" });
    const { pathname } = new URL(url, "https://assist.test");
    if (url.startsWith(base) && pathname === "/insurers/") return json(200, page(insurers.map(({ id, name }) => ({ insurerId: id, name }))));
    if (url.startsWith(base) && pathname === "/datalookups/") return json(200, page(lookups.map(({ id, name }) => ({ dataLookupId: id, displayName: name }))));
    const handler: FetchHandler = () => json(404, { error: "not_found" });
    return handler(url, init);
  });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

function proposalPanel() {
  return within(screen.getByRole("region", { name: "Proposal" }));
}

function filesOf(bundle: Map<string, Uint8Array>): File[] {
  return [...bundle].map(([name, bytes]) => new File([bytes.slice()], name, { type: "application/json" }));
}

async function mapBundle(environment: EnvironmentName, insurers: Item[], lookups: Item[]) {
  const api = routes(environment, insurers, lookups);
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: HOSTS[environment] }} />);
  await screen.findByText("Test Person");
  fireEvent.click(screen.getByRole("button", { name: /^Import a scheme bundle/ }));
  await proposalPanel().findByRole("heading", { name: "Import a bundle: no proposal open" });
  fireEvent.change(proposalPanel().getByLabelText("Bundle files"), { target: { files: filesOf(await syntheticBundle()) } });
  await proposalPanel().findByRole("heading", { name: `Bundle of ${BUNDLE_SCHEME}` });
  const setItem = vi.spyOn(Storage.prototype, "setItem");
  fireEvent.click(proposalPanel().getByRole("button", { name: `Map to ${environment}` }));
  await proposalPanel().findByRole("heading", { name: `Mapping review: ${BUNDLE_SCHEME} to ${environment}` });
  return { api, setItem };
}

function row(name: string) {
  return within(proposalPanel().getByRole("listitem", { name }));
}

describe("The mapping review", () => {
  it("reads the target with GET only, matches by exact name, and writes nothing", async () => {
    const { api, setItem } = await mapBundle("dev", [{ id: 1007, name: "Synth Insurer" }], [{ id: 1003, name: "Synth Postcodes" }]);
    const insurer = row("Insurer Synth Insurer");
    expect(insurer.getByText("Matched")).toBeTruthy();
    expect(insurer.getByText("dev 1007")).toBeTruthy();
    const lookup = row("Lookup Synth Postcodes");
    expect(lookup.getByText("Matched")).toBeTruthy();
    expect(lookup.getByText("dev 1003")).toBeTruthy();
    expect(row("Primary category Synth Category").getByText("Needs a choice")).toBeTruthy();
    expect(row("Risk group Buildings").getByText("Create")).toBeTruthy();
    expect(proposalPanel().getByRole("button", { name: "Build the proposal" }).hasAttribute("disabled")).toBe(true);
    const methods = api.calls.map((call) => (call.init.method ?? "GET").toUpperCase());
    expect(methods.every((method) => method === "GET")).toBe(true);
    expect(api.calls.some((call) => call.url.includes("/insurers/"))).toBe(true);
    expect(api.calls.some((call) => call.url.includes("/datalookups/"))).toBe(true);
    expect(setItem).not.toHaveBeenCalled();
    expect(await screen.findByText(/^I mapped \d+ references to dev by name\./)).toBeTruthy();
  });

  it("lists the reads of the target in Context, and what Assist cannot read", async () => {
    await mapBundle("dev", [{ id: 1007, name: "Synth Insurer" }], []);
    const context = within(screen.getByRole("list", { name: "Sources" }));
    expect(context.getByText("Insurers of the account")).toBeTruthy();
    expect(context.getByText("Lookups of the account")).toBeTruthy();
    expect(context.getByText("Condition and action types")).toBeTruthy();
    expect(context.getByText(/Core has no route that lists the categories/)).toBeTruthy();
  });

  it("creates an insurer from the source record, refuses a name with other characters, and re-targets on purpose", async () => {
    await mapBundle("dev", [{ id: 1050, name: "Other Re" }], []);
    expect(row("Insurer Synth Insurer").getByText("Not resolved")).toBeTruthy();
    fireEvent.click(row("Insurer Synth Insurer").getByRole("button", { name: "Create from the source record" }));
    const create = row("Insurer Synth Insurer");
    expect(create.getByText("Create")).toBeTruthy();
    expect((create.getByLabelText("Name") as HTMLInputElement).value).toBe("Synth Insurer");
    expect((create.getByLabelText("Prefix") as HTMLInputElement).value).toBe("SYN");
    expect((create.getByLabelText("PolicyRefPrefix") as HTMLInputElement).value).toBe("SYNP");
    expect((create.getByLabelText("Fullname") as HTMLInputElement).value).toBe("Synth Insurer Limited");
    fireEvent.change(create.getByLabelText("Name"), { target: { value: "Synth & Co" } });
    expect(row("Insurer Synth Insurer").getByText("Not resolved")).toBeTruthy();
    expect(row("Insurer Synth Insurer").getByText(/Core allows only letters, digits, and spaces in a name/)).toBeTruthy();
    fireEvent.change(row("Insurer Synth Insurer").getByLabelText("Name"), { target: { value: "Synth and Co" } });
    expect(row("Insurer Synth Insurer").getByText("Create")).toBeTruthy();
    fireEvent.change(row("Insurer Synth Insurer").getByLabelText("Insurer on dev for Synth Insurer"), { target: { value: "1050" } });
    const picked = row("Insurer Synth Insurer");
    expect(picked.getByText("Matched")).toBeTruthy();
    expect(picked.getByText("dev 1050")).toBeTruthy();
    expect(picked.getByText(/Your choice, not a name match\./)).toBeTruthy();
  });

  it("takes a category id for the primary category", async () => {
    await mapBundle("dev", [{ id: 1007, name: "Synth Insurer" }], [{ id: 1003, name: "Synth Postcodes" }]);
    fireEvent.change(row("Primary category Synth Category").getByLabelText("Category id on dev"), { target: { value: "1004" } });
    expect(row("Primary category Synth Category").getByText("Matched")).toBeTruthy();
    fireEvent.change(row("Primary category Synth Category").getByLabelText("Category id on dev"), { target: { value: "0" } });
    expect(row("Primary category Synth Category").getByText("Needs a choice")).toBeTruthy();
  });

  it("shows a failed read of the target and keeps no mapping", async () => {
    const api = fakeFetch((url) => {
      if (url === SESSION_URL) return json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 });
      if (url === `${BASES.dev}/users/self`) return json(200, { firstname: "Test", surname: "Person" });
      return json(403, {});
    });
    render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: HOSTS.dev }} />);
    await screen.findByText("Test Person");
    fireEvent.click(screen.getByRole("button", { name: /^Import a scheme bundle/ }));
    await proposalPanel().findByRole("heading", { name: "Import a bundle: no proposal open" });
    fireEvent.change(proposalPanel().getByLabelText("Bundle files"), { target: { files: filesOf(await syntheticBundle()) } });
    await proposalPanel().findByRole("heading", { name: `Bundle of ${BUNDLE_SCHEME}` });
    fireEvent.click(proposalPanel().getByRole("button", { name: "Map to dev" }));
    await waitFor(() => expect(proposalPanel().getByRole("alert").textContent).toMatch(/^Assist could not read the insurers of dev\./));
    expect(proposalPanel().queryByRole("heading", { name: `Mapping review: ${BUNDLE_SCHEME} to dev` })).toBeNull();
  });
});
