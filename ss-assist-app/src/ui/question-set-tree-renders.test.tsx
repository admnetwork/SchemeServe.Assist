// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import { fakeAccessToken, fakeFetch, json } from "../../test/fake-fetch";
import { openCookieSession } from "../client/cookie-session";
import { SEARCH_SIZE } from "../client/schemes";
import { LoopWorkspace } from "./LoopWorkspace";

// Counts each render of the tree. The real tree renders inside the counter.
const renders = vi.hoisted(() => ({ count: 0 }));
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
    [`${DEV}/questionsets/scheme/55/saved`]: () => json(200, JSON.parse(validRaw)),
  };
  return fakeFetch((url) => {
    const parsed = new URL(url);
    const handler = table[parsed.origin + parsed.pathname];
    return handler ? handler() : json(404, { error: "not_found" });
  });
}

afterEach(cleanup);

describe("QuestionSetTree renders", () => {
  it("does not render the tree again when the person types in the composer", async () => {
    const opened = openCookieSession(PAGE);
    if (!opened.ok) throw new Error("no session");
    render(<LoopWorkspace session={opened.session} fetch={routes().fetch} onSessionEnded={vi.fn()} width={1440} />);
    fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
    fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    fireEvent.click(await screen.findByRole("button", { name: "Open Synthetic cargo, id 55" }));
    await screen.findByRole("heading", { name: "Proposal 1: Open Synthetic cargo" });

    fireEvent.click(screen.getByRole("button", { name: "Pages and questions" }));
    const tree = within(screen.getByRole("list", { name: "Question-set pages" }));
    fireEvent.click(tree.getAllByRole("button")[0]);
    expect(screen.getByText("ShopName")).toBeTruthy();

    const before = renders.count;
    expect(before).toBeGreaterThan(0);
    const composer = screen.getByLabelText("Message to Assist");
    for (const value of ["H", "He", "Hel"]) fireEvent.change(composer, { target: { value } });
    expect(renders.count).toBe(before);
  });
});
