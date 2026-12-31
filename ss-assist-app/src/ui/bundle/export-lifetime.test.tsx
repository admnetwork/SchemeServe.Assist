// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { App } from "../App";
import { ExportPanel } from "./ExportPanel";

// Slice 19 Task 5: how long each choice of the export panel lives. These tests passed before the split and after it.
// Synthetic data only.

vi.mock("../../client/retry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../client/retry")>();
  return { ...actual, pacedReads: (api: Parameters<typeof actual.pacedReads>[0]) => actual.pacedReads(api, { pauseMs: 0 }) };
});

const LIVE = "https://api.schemeserve.com";
const SCHEME = { schemeId: 55, name: "Synthetic shop", description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, primaryCategoryId: 4, insurers: [] };
const page = (items: unknown[]) => ({ skip: 0, size: 100, sortBy: null, sortDirection: 0, totalItemCount: items.length, items });
const set = { ...(JSON.parse(validRaw) as Record<string, unknown>), schemeId: 55 };

const ROUTES: Record<string, FetchHandler> = {
  "/apps/assist/api/session": () => json(200, { environment: "live", accessGroup: "Administrators", userId: 42 }),
  [`${LIVE}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
  [`${LIVE}/schemes/`]: () => json(200, page([SCHEME])),
  [`${LIVE}/schemes/55`]: () => json(200, SCHEME),
  [`${LIVE}/questionsets/scheme/55/saved`]: () => json(200, set),
  [`${LIVE}/questionsets/scheme/55/published`]: () => json(200, set),
  [`${LIVE}/datalookups/`]: () => json(200, page([])),
  [`${LIVE}/insurers/`]: () => json(200, page([])),
  [`${LIVE}/ratings/`]: () => json(200, page([])),
};

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});
afterEach(cleanup);

const button = (name: string) => screen.getByRole("button", { name });
const box = (name: string | RegExp) => screen.getByRole<HTMLInputElement>("checkbox", { name });
const radio = (name: string | RegExp) => screen.getByRole<HTMLInputElement>("radio", { name });
const rules = () => screen.getByRole<HTMLInputElement>("spinbutton", { name: "Rules in a batch" });

it("resets the choices of the panel when it closes, and keeps the read and the cut", async () => {
  const api = fakeFetch((url, init) => {
    const { origin, pathname } = new URL(url, "https://assist.invalid");
    const handler = ROUTES[url.startsWith("/") ? pathname : origin + pathname];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  fireEvent.click(button("Open or find"));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(button("Find"));
  fireEvent.click(await screen.findByRole("button", { name: "Open Synthetic shop, id 55" }));
  await screen.findByRole("heading", { name: "Proposal 1: Open Synthetic shop" });
  fireEvent.click(button("Export"));
  fireEvent.click(await screen.findByRole("button", { name: "Read" }));
  await screen.findByRole("button", { name: "Download" });
  fireEvent.click(box("Contents"));
  await screen.findByRole("button", { name: "Download" });
  fireEvent.click(radio("Separate JSON files"));
  fireEvent.click(box("Add summary.md"));
  fireEvent.change(rules(), { target: { value: "7" } });

  // One click makes each choice again, so the page does not ask (Nic, 2026-12-30).
  fireEvent.click(button("Add a submission"));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(screen.queryByRole("heading", { name: "Export Synthetic shop" })).toBeNull();
  const calls = api.calls.length;
  fireEvent.click(button("Export"));
  await screen.findByRole("heading", { name: "Export Synthetic shop" });
  await screen.findByRole("button", { name: "Download" });
  expect(box("Contents").checked).toBe(true);
  expect(radio(/^Zip/).checked).toBe(true);
  expect(box("Add summary.md").checked).toBe(true);
  expect(rules().value).toBe("500");
  expect(api.calls.slice(calls).filter(({ url }) => url.startsWith(LIVE))).toEqual([]);
});

it("resets the choices when the key of the panel changes, and reports each change of the unsent choices", () => {
  // 0: the person edited no rating file, so a leave does not ask.
  const onUnsent = vi.fn();
  const panel = (key: number) => (
    <ExportPanel key={key} name="Synthetic shop" version="saved" state={{ status: "idle" }} off={false} onRead={() => {}} onChoose={() => {}} onDownload={() => {}} onUnsent={onUnsent} />
  );
  const { rerender, unmount, container } = render(panel(55));
  expect(onUnsent).toHaveBeenLastCalledWith(false);
  fireEvent.click(within(container).getByRole("checkbox", { name: "Rules" }));
  expect(onUnsent).toHaveBeenLastCalledWith(true, 0);
  rerender(panel(56));
  expect(box("Rules").checked).toBe(false);
  expect(onUnsent).toHaveBeenLastCalledWith(false);
  fireEvent.click(radio("Published"));
  expect(onUnsent).toHaveBeenLastCalledWith(true, 0);
  unmount();
  expect(onUnsent).toHaveBeenLastCalledWith(false);
});
