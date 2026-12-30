// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BUNDLE_SCHEME, SYNTH_COLUMNS, syntheticBundle } from "../../../test/bundle";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { withoutSummaries } from "../../../test/usage-jobs";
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

// The columns of each target lookup by id, for GET /datalookups/{id}?Size=1.
type Columns = Record<number, { position: number; name: string; dataType: string }[]>;

function routes(environment: EnvironmentName, insurers: Item[], lookups: Item[], columns: Columns = {}) {
  const base = BASES[environment];
  const created = new Map<number, Record<string, unknown>>();
  return fakeFetch((url, init) => {
    if (url === SESSION_URL) return json(200, { environment, accessGroup: "Administrators", userId: 42 });
    if (url === `${base}/users/self`) return json(200, { firstname: "Test", surname: "Person" });
    const { pathname } = new URL(url, "https://assist.test");
    if (url.startsWith(base) && pathname === "/insurers/") return json(200, page(insurers.map(({ id, name }) => ({ insurerId: id, name }))));
    if (url.startsWith(base) && pathname === "/datalookups/") return json(200, page(lookups.map(({ id, name }) => ({ dataLookupId: id, displayName: name }))));
    // Slice 7 Task 10: the scheme create of a Confirm, and its reads by name and by id.
    if (url.startsWith(base) && pathname === "/schemes/" && (init.method ?? "GET") === "GET") return json(200, page([...created.values()].map(({ schemeId, name }) => ({ schemeId, name }))));
    if (url.startsWith(base) && pathname === "/schemes/" && init.method === "POST") {
      const record = { ...(JSON.parse(String(init.body)) as Record<string, unknown>), schemeId: 90001 };
      created.set(90001, record);
      return json(200, record);
    }
    // Slice 7 Task 11: the save of the question set gives the set that Core reads again.
    if (url.startsWith(base) && pathname === "/questionsets/scheme/90001/" && init.method === "POST") return json(200, { schemeId: 90001, questionSetId: 0, ...(JSON.parse(String(init.body)) as Record<string, unknown>) });
    const scheme = /^\/schemes\/([0-9]+)$/.exec(pathname);
    if (url.startsWith(base) && scheme && created.has(Number(scheme[1]))) return json(200, created.get(Number(scheme[1])));
    const one = /^\/datalookups\/([0-9]+)$/.exec(pathname);
    if (url.startsWith(base) && one && columns[Number(one[1])]) return json(200, { dataLookupId: Number(one[1]), columns: columns[Number(one[1])], rows: [], rowCount: 0 });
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

async function mapBundle(environment: EnvironmentName, insurers: Item[], lookups: Item[], { columns = {}, referenceOnly = false }: { columns?: Columns; referenceOnly?: boolean } = {}) {
  const api = routes(environment, insurers, lookups, columns);
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: HOSTS[environment] }} />);
  await screen.findByText("Test Person");
  fireEvent.click(screen.getByRole("button", { name: /^Import a scheme bundle/ }));
  await proposalPanel().findByRole("heading", { name: "Import a bundle: no proposal open" });
  fireEvent.change(proposalPanel().getByLabelText("Bundle files"), { target: { files: filesOf(await syntheticBundle({ referenceOnly })) } });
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
    const { api, setItem } = await mapBundle("dev", [{ id: 1007, name: "Synth Insurer" }], [{ id: 1003, name: "Synth Postcodes" }], { columns: { 1003: SYNTH_COLUMNS } });
    const insurer = row("Insurer Synth Insurer");
    expect(insurer.getByText("Matched")).toBeTruthy();
    expect(insurer.getByText("dev 1007")).toBeTruthy();
    const lookup = row("Lookup Synth Postcodes");
    expect(lookup.getByText("Matched")).toBeTruthy();
    expect(lookup.getByText("dev 1003")).toBeTruthy();
    expect(row("Primary category Synth Category").getByText("Matched")).toBeTruthy();
    expect(row("Risk group Buildings").getByText("Create")).toBeTruthy();
    // Slice 7 Task 8: "Build the proposal" is on. The proposal writes nothing. Slice 7 Task 10: Confirm is on for a
    // ready proposal, and only a press of it writes.
    const build = proposalPanel().getByRole("button", { name: "Build the proposal" });
    expect(build.hasAttribute("disabled")).toBe(false);
    fireEvent.click(build);
    expect(proposalPanel().getByRole("button", { name: /^Confirm/ })).toBeTruthy();
    const methods = api.calls.map((call) => (call.init.method ?? "GET").toUpperCase());
    expect(methods.every((method) => method === "GET")).toBe(true);
    expect(api.calls.some((call) => call.url.includes("/insurers/"))).toBe(true);
    expect(api.calls.some((call) => call.url.includes("/datalookups/"))).toBe(true);
    expect(setItem).not.toHaveBeenCalled();
    expect(await screen.findByText(/^I mapped \d+ mappings to dev by name\. On this first mapping, \d+ (match|matches)\./)).toBeTruthy();
  });

  it("runs the scheme step on Confirm, shows the result, and keeps the import map in browser storage", async () => {
    const { api } = await mapBundle("dev", [{ id: 1007, name: "Synth Insurer" }], [{ id: 1003, name: "Synth Postcodes" }], { columns: { 1003: SYNTH_COLUMNS } });
    fireEvent.click(proposalPanel().getByRole("button", { name: "Build the proposal" }));
    const confirm = proposalPanel().getByRole("button", { name: /^Confirm/ });
    expect(confirm.hasAttribute("disabled")).toBe(false);
    expect(api.calls.some((call) => (call.init.method ?? "GET") !== "GET")).toBe(false);
    // A double click sends one write (review O6).
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    // The run waits 1 second between two writes (WRITE_PAUSE_MS), and Task 11 adds the save of the question set.
    const result = within(await proposalPanel().findByRole("list", { name: "Result" }, { timeout: 5000 }));
    expect(within(result.getByRole("listitem", { name: "Result of step 1" })).getByText("Done")).toBeTruthy();
    const posts = withoutSummaries(api.calls).filter((call) => call.init.method === "POST");
    expect(posts.map((call) => new URL(call.url).pathname)).toEqual(["/schemes/", "/questionsets/scheme/90001/"]);
    const body = JSON.parse(String(posts[0].init.body)) as Record<string, unknown>;
    expect(body).toEqual({ name: BUNDLE_SCHEME, primaryCategoryId: 4, insurers: [1007], colourRef: "" });
    const stored = Object.keys(localStorage).filter((key) => key.startsWith("assist.import-map.dev."));
    expect(stored).toHaveLength(1);
    expect(localStorage.getItem(stored[0])).toContain('"targetId":90001');
    expect(proposalPanel().getByRole("button", { name: "Download the import map" })).toBeTruthy();
  });

  // Slice 7 Task 16, review O1: the run waits for the lock of the browser before its Confirm starts. Start and
  // Import a bundle are off for that wait too.
  it("keeps Start and Import a bundle off while the run waits for its lock", async () => {
    let open: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const locks = {
      request: async <T,>(name: string, _options: { ifAvailable: true }, callback: (lock: { name: string } | null) => Promise<T>): Promise<T> => {
        await gate;
        return callback({ name });
      },
    };
    Object.defineProperty(navigator, "locks", { value: locks, configurable: true });
    try {
      await mapBundle("dev", [{ id: 1007, name: "Synth Insurer" }], [{ id: 1003, name: "Synth Postcodes" }], { columns: { 1003: SYNTH_COLUMNS } });
      fireEvent.click(proposalPanel().getByRole("button", { name: "Build the proposal" }));
      fireEvent.click(proposalPanel().getByRole("button", { name: /^Confirm/ }));
      const startButton = () => screen.getByRole("button", { name: "Start" });
      const importButton = () => screen.getByRole("button", { name: "Import a bundle" });
      await waitFor(() => expect(startButton().hasAttribute("disabled")).toBe(true));
      expect(importButton().hasAttribute("disabled")).toBe(true);
      open();
      await proposalPanel().findByRole("list", { name: "Result" }, { timeout: 5000 });
      await waitFor(() => expect(startButton().hasAttribute("disabled")).toBe(false));
      expect(importButton().hasAttribute("disabled")).toBe(false);
    } finally {
      delete (navigator as { locks?: unknown }).locks;
    }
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

  it("warns that a create of an insurer that matched by name makes a second insurer with that name", async () => {
    await mapBundle("dev", [{ id: 1007, name: "Synth Insurer" }], []);
    fireEvent.click(row("Insurer Synth Insurer").getByRole("button", { name: "Create from the source record" }));
    expect(row("Insurer Synth Insurer").getByText("dev already has an insurer with this name: Synth Insurer (1007). Create makes a second insurer with the same name.")).toBeTruthy();
  });

  it("reads the columns of a lookup that the person picks for a reference-only lookup, and refuses other columns", async () => {
    const lookups = [
      { id: 1003, name: "Synth Postcodes" },
      { id: 1050, name: "Other Flood" },
      { id: 1051, name: "Flood Copy" },
    ];
    const columns: Columns = {
      1050: [{ position: 0, name: "Code", dataType: "NVarChar" }],
      1051: [{ position: 0, name: "Postcode", dataType: "NVarChar" }],
    };
    const { api } = await mapBundle("dev", [{ id: 1007, name: "Synth Insurer" }], lookups, { columns, referenceOnly: true });
    expect(row("Lookup Synth Flood").getByText("Not resolved")).toBeTruthy();
    fireEvent.change(row("Lookup Synth Flood").getByLabelText("Lookup on dev for Synth Flood"), { target: { value: "1050" } });
    await waitFor(() => expect(row("Lookup Synth Flood").getByText(/other columns/)).toBeTruthy());
    expect(row("Lookup Synth Flood").getByText("Not resolved")).toBeTruthy();
    fireEvent.change(row("Lookup Synth Flood").getByLabelText("Lookup on dev for Synth Flood"), { target: { value: "1051" } });
    await waitFor(() => expect(row("Lookup Synth Flood").getByText("Matched")).toBeTruthy());
    expect(api.calls.filter((call) => /\/datalookups\/105[01]\?Skip=0&Size=1/.test(call.url))).toHaveLength(2);
    expect(api.calls.every((call) => (call.init.method ?? "GET").toUpperCase() === "GET")).toBe(true);
  });

  it("needs a choice for a held lookup whose target lookup of the same name has other columns, and creates it from the bundle", async () => {
    const { api } = await mapBundle("dev", [{ id: 1007, name: "Synth Insurer" }], [{ id: 1003, name: "Synth Postcodes" }], {
      columns: { 1003: [{ position: 0, name: "Code", dataType: "NVarChar" }] },
    });
    expect(api.calls.some((call) => call.url.endsWith("/datalookups/1003?Skip=0&Size=1&SortDirection=ASC"))).toBe(true);
    const lookup = row("Lookup Synth Postcodes");
    expect(lookup.getByText("Needs a choice")).toBeTruthy();
    expect(lookup.getByText(/other columns/)).toBeTruthy();
    expect(lookup.queryByRole("button", { name: "Use Synth Postcodes (dev 1003)" })).toBeNull();
    fireEvent.click(lookup.getByRole("button", { name: "Create it from the bundle" }));
    expect(row("Lookup Synth Postcodes").getByText("Create")).toBeTruthy();
    // Slice 7 Task 19: the card of the column reads lists each lookup that it read, and each opens its rows.
    const context = within(screen.getByRole("list", { name: "Sources" }));
    const columns = context.getByText("Columns of lookups").closest("li")!;
    fireEvent.click(within(columns).getByRole("button", { name: "Show Columns of lookups" }));
    expect(within(columns).getByRole("button", { name: "Show rows of Synth Postcodes" })).toBeTruthy();
  });

  it("matches the primary category to the same id, and lets the person change it", async () => {
    await mapBundle("dev", [{ id: 1007, name: "Synth Insurer" }], [{ id: 1003, name: "Synth Postcodes" }], { columns: { 1003: SYNTH_COLUMNS } });
    expect(row("Primary category Synth Category").getByText("Matched")).toBeTruthy();
    expect(row("Primary category Synth Category").getByText("dev 4")).toBeTruthy();
    expect(row("Primary category Synth Category").getByText("The scheme type ids are the same on every environment (Nic, 2026-11-29).")).toBeTruthy();
    fireEvent.change(row("Primary category Synth Category").getByLabelText("Category id on dev"), { target: { value: "1004" } });
    expect(row("Primary category Synth Category").getByText("dev 1004")).toBeTruthy();
    expect(row("Primary category Synth Category").getByText("Your id, not the source id.")).toBeTruthy();
    expect(row("Primary category Synth Category").queryByText(/Your choice, not a name match/)).toBeNull();
    fireEvent.change(row("Primary category Synth Category").getByLabelText("Category id on dev"), { target: { value: "abc" } });
    expect(row("Primary category Synth Category").getByText("Give a whole number from 1.")).toBeTruthy();
    fireEvent.change(row("Primary category Synth Category").getByLabelText("Category id on dev"), { target: { value: "0" } });
    expect(row("Primary category Synth Category").getByText("dev 4")).toBeTruthy();
    expect(row("Primary category Synth Category").getByText("Matched")).toBeTruthy();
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
