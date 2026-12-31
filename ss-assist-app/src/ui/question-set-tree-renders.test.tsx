// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import { fakeAccessToken, fakeFetch, json } from "../../test/fake-fetch";
import { openCookieSession } from "../client/cookie-session";
import { SEARCH_SIZE } from "../client/schemes";
import { LoopWorkspace } from "./LoopWorkspace";

// Counts each render of the tree and of the proposal. The real components render inside the counters.
const renders = vi.hoisted(() => ({ count: 0, proposal: 0 }));
vi.mock("./Proposal", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./Proposal")>();
  return {
    ...actual,
    ProposalView: (props: Parameters<typeof actual.ProposalView>[0]) => {
      renders.proposal += 1;
      return <actual.ProposalView {...props} />;
    },
  };
});
vi.mock("./QuestionSetTree", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./QuestionSetTree")>();
  return {
    QuestionSetTree: (props: Parameters<typeof actual.QuestionSetTree>[0]) => {
      renders.count += 1;
      return <actual.QuestionSetTree {...props} />;
    },
  };
});

const DEV = "https://api.dev.schemeserve.com";
const PAGE = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" };
const SCHEME = { schemeId: 55, name: "Synthetic cargo", description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7 };

function routes() {
  const table: Record<string, () => Response> = {
    [`${DEV}/schemes/`]: () =>
      json(200, { skip: 0, size: SEARCH_SIZE, sortBy: null, sortDirection: 0, totalItemCount: 1, items: [SCHEME] }),
    [`${DEV}/schemes/55`]: () => json(200, SCHEME),
    [`${DEV}/datalookups/`]: () => json(200, { totalItemCount: 0, items: [] }),
    [`${DEV}/questionsets/scheme/55/saved`]: () => json(200, JSON.parse(validRaw)),
  };
  return fakeFetch((url) => {
    const parsed = new URL(url);
    const handler = table[parsed.origin + parsed.pathname];
    return handler ? handler() : json(404, { error: "not_found" });
  });
}

afterEach(cleanup);

// Open the synthetic scheme through the subject bar. Gives the fake fetch, so a test can count the calls.
async function openScheme() {
  const opened = openCookieSession(PAGE);
  if (!opened.ok) throw new Error("no session");
  const fake = routes();
  render(<LoopWorkspace session={opened.session} fetch={fake.fetch} onSessionEnded={vi.fn()} width={1440} />);
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: "Open Synthetic cargo, id 55" }));
  await screen.findByRole("heading", { name: "Proposal 1: Open Synthetic cargo" });
  return fake;
}

describe("QuestionSetTree renders", () => {
  it("does not render the tree again when the person types in the composer", async () => {
    await openScheme();

    const tree = within(screen.getByRole("group", { name: "Question-set pages" }));
    fireEvent.click(tree.getAllByRole("button")[0]);
    expect(screen.getByText("ShopName")).toBeTruthy();

    const before = renders.count;
    expect(before).toBeGreaterThan(0);
    const composer = screen.getByLabelText("Message to Assist");
    for (const value of ["H", "He", "Hel"]) fireEvent.change(composer, { target: { value } });
    expect(renders.count).toBe(before);
  });

  it("does not render the tree or the proposal again when the person types a note", async () => {
    await openScheme();
    fireEvent.click(await screen.findByRole("button", { name: "Add a note to the scheme" }));
    const before = { ...renders };
    const box = screen.getByRole("textbox", { name: "Text of the note on the scheme" });
    for (const value of ["W", "Wh", "Why"]) fireEvent.change(box, { target: { value } });
    expect((box as HTMLTextAreaElement).value).toBe("Why");
    expect(renders).toEqual(before);
  });

  it("does not call SchemeServe or render the proposal again when the person types in the tree search", async () => {
    const fake = await openScheme();
    const calls = fake.calls.length;
    const proposalRenders = renders.proposal;
    const search = screen.getByRole("searchbox", { name: "Search the questions" });
    for (const value of ["S", "Sh", "Shop", "StockItems_Value", ""]) fireEvent.change(search, { target: { value } });
    fireEvent.change(search, { target: { value: "shopname" } });
    expect(screen.getByText("ShopName")).toBeTruthy();
    expect(fake.calls.length).toBe(calls);
    expect(renders.proposal).toBe(proposalRenders);
    expect(screen.getByRole("heading", { name: "Proposal 1: Open Synthetic cargo" })).toBeTruthy();
  });
});
