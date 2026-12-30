// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../test/fake-fetch";
import { openCookieSession } from "../client/cookie-session";
import type { Session } from "../client/session";
import type { Source } from "../domain/proposal";
import { ContextPart } from "./ContextPart";
import { SourceReaderProvider } from "./parts/source-reader";
import { SourceRow } from "./parts/SourceRow";

// Task 9af (Nic, 2026-12-01): a source opens to its content in the Context panel. Assist reads one page on open, more
// on request, and drops the data on close. All names and values are synthetic.

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const DEV = "https://api.dev.schemeserve.com";

function devSession(): Session {
  const result = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!result.ok) throw new Error(`no session: ${result.kind}`);
  return result.session;
}

function source(id: string, name: string, path: string, extra: Partial<Source> = {}): Source {
  return { id, name, environment: "dev", path, readAt: "2026-12-01T10:00:00Z", size: { rows: 120 }, ...extra };
}

const LOOKUP = source("ingest-lookup-12", "Synthetic lookup", "/datalookups/12");

function lookupPage(skip: number, count: number, rowCount = 120) {
  return {
    dataLookupId: 12,
    displayName: "Synthetic lookup",
    rowCount,
    columns: [
      { position: 1, name: "Code", dataType: "varchar" },
      { position: 2, name: "Name", dataType: "varchar" },
    ],
    rows: Array.from({ length: count }, (_value, index) => ({ rowNumber: skip + index + 1, items: [`C${skip + index + 1}`, `Row name ${skip + index + 1}`] })),
  };
}

function pagedLookups(url: string) {
  const skip = Number(new URL(url).searchParams.get("Skip"));
  return json(200, lookupPage(skip, Math.min(50, 120 - skip)));
}

function setup(children: ReactNode, handler: FetchHandler = pagedLookups) {
  const fake = fakeFetch(handler);
  const onSessionEnded = vi.fn();
  render(
    <SourceReaderProvider session={devSession()} fetch={fake.fetch} onSessionEnded={onSessionEnded}>
      {children}
    </SourceReaderProvider>,
  );
  return { calls: fake.calls, onSessionEnded };
}

function card(name: string): HTMLElement {
  return screen.getByText(name).closest("li")!;
}

function skips(calls: { url: string }[]): number[] {
  return calls.map((call) => Number(new URL(call.url).searchParams.get("Skip")));
}

describe("the data lookup viewer", () => {
  it("reads one page of 50 rows on Show, and the next page on More", async () => {
    const { calls } = setup(
      <ul>
        <SourceRow source={LOOKUP} />
      </ul>,
    );
    const row = card("Synthetic lookup");
    // The size shows before the card opens, and no read goes.
    expect(within(row).getByText("120 rows")).toBeTruthy();
    expect(calls).toHaveLength(0);
    fireEvent.click(within(row).getByRole("button", { name: /^Show\b/ }));
    const table = await within(row).findByRole("table");
    expect(calls.map((call) => call.url)).toEqual([`${DEV}/datalookups/12?Skip=0&Size=50&SortDirection=ASC`]);
    expect(within(table).getByRole("columnheader", { name: "Code" })).toBeTruthy();
    expect(within(table).getByRole("columnheader", { name: "Name" })).toBeTruthy();
    expect(within(table).getAllByRole("row")).toHaveLength(51);
    expect(within(row).getByText("Rows 1 to 50 of 120.")).toBeTruthy();
    expect(within(row).getByText(/More can show a row twice or miss a row/)).toBeTruthy();
    fireEvent.click(within(row).getByRole("button", { name: "More" }));
    await within(row).findByText("Rows 1 to 100 of 120.");
    expect(skips(calls)).toEqual([0, 50]);
    fireEvent.click(within(row).getByRole("button", { name: "More" }));
    await within(row).findByText("Rows 1 to 120 of 120.");
    expect(skips(calls)).toEqual([0, 50, 100]);
    // All rows are read, so More goes.
    expect(within(row).queryByRole("button", { name: "More" })).toBeNull();
  });

  it("filters only the rows read so far, and sends no request", async () => {
    const { calls } = setup(
      <ul>
        <SourceRow source={LOOKUP} />
      </ul>,
    );
    const row = card("Synthetic lookup");
    fireEvent.click(within(row).getByRole("button", { name: /^Show\b/ }));
    const table = await within(row).findByRole("table");
    expect(within(row).getByText("Filters the 50 rows read so far.")).toBeTruthy();
    fireEvent.change(within(row).getByRole("searchbox", { name: "Filter rows" }), { target: { value: "row name 7" } });
    // Row name 7 only. Rows 70 to 79 are not read yet.
    expect(within(table).getAllByRole("row")).toHaveLength(2);
    expect(within(table).getByText("C7")).toBeTruthy();
    fireEvent.change(within(row).getByRole("searchbox", { name: "Filter rows" }), { target: { value: "" } });
    expect(within(table).getAllByRole("row")).toHaveLength(51);
    expect(calls).toHaveLength(1);
  });

  it("drops the rows on Hide, reads again from the first page on the next Show, and writes nothing to browser storage", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const { calls } = setup(
      <ul>
        <SourceRow source={LOOKUP} />
      </ul>,
    );
    const row = card("Synthetic lookup");
    fireEvent.click(within(row).getByRole("button", { name: /^Show\b/ }));
    await within(row).findByRole("table");
    fireEvent.click(within(row).getByRole("button", { name: "More" }));
    await within(row).findByText("Rows 1 to 100 of 120.");
    fireEvent.click(within(row).getByRole("button", { name: /^Hide\b/ }));
    expect(within(row).queryByRole("table")).toBeNull();
    expect(within(row).queryByText("C1")).toBeNull();
    fireEvent.click(within(row).getByRole("button", { name: /^Show\b/ }));
    await within(row).findByText("Rows 1 to 50 of 120.");
    expect(skips(calls)).toEqual([0, 50, 0]);
    expect(setItem).not.toHaveBeenCalled();
  });

  it("shows the reason of a failed read, and reads again on Try again", async () => {
    let fail = true;
    const { calls } = setup(
      <ul>
        <SourceRow source={LOOKUP} />
      </ul>,
      (url) => {
        if (fail) return json(500, {});
        return pagedLookups(url);
      },
    );
    const row = card("Synthetic lookup");
    fireEvent.click(within(row).getByRole("button", { name: /^Show\b/ }));
    await within(row).findByText("Assist could not read this source. SchemeServe returned status 500.");
    fail = false;
    fireEvent.click(within(row).getByRole("button", { name: "Try again" }));
    await within(row).findByRole("table");
    expect(calls.map((call) => new URL(call.url).origin)).toEqual([DEV, DEV]);
  });

  it("sends no request when the source is from another environment", async () => {
    const { calls } = setup(
      <ul>
        <SourceRow source={{ ...LOOKUP, environment: "beta" }} />
      </ul>,
    );
    const row = card("Synthetic lookup");
    fireEvent.click(within(row).getByRole("button", { name: /^Show\b/ }));
    expect(within(row).getByText("Assist reads this source only in a session on beta. This session is on dev.")).toBeTruthy();
    expect(calls).toHaveLength(0);
  });

  it("follows the session-ended path on a 401", async () => {
    const { onSessionEnded } = setup(
      <ul>
        <SourceRow source={LOOKUP} />
      </ul>,
      () => json(401, {}),
    );
    fireEvent.click(within(card("Synthetic lookup")).getByRole("button", { name: /^Show\b/ }));
    await waitFor(() => expect(onSessionEnded).toHaveBeenCalledTimes(1));
  });
});

describe("the task 9af review points", () => {
  it("calls the session-ended path for a 401 that arrives after Hide", async () => {
    const reply = deferred<Response>();
    const { onSessionEnded } = setup(
      <ul>
        <SourceRow source={LOOKUP} />
      </ul>,
      () => reply.promise,
    );
    const row = card("Synthetic lookup");
    fireEvent.click(within(row).getByRole("button", { name: "Show Synthetic lookup" }));
    fireEvent.click(within(row).getByRole("button", { name: "Hide Synthetic lookup" }));
    reply.resolve(json(401, {}));
    await waitFor(() => expect(onSessionEnded).toHaveBeenCalledTimes(1));
  });

  it("drops a reply of an earlier open: only the page of the second Show shows", async () => {
    const first = deferred<Response>();
    let count = 0;
    setup(
      <ul>
        <SourceRow source={LOOKUP} />
      </ul>,
      (url) => {
        count += 1;
        if (count === 1) return first.promise;
        return pagedLookups(url);
      },
    );
    const row = card("Synthetic lookup");
    fireEvent.click(within(row).getByRole("button", { name: "Show Synthetic lookup" }));
    fireEvent.click(within(row).getByRole("button", { name: "Hide Synthetic lookup" }));
    fireEvent.click(within(row).getByRole("button", { name: "Show Synthetic lookup" }));
    const table = await within(row).findByRole("table", { name: "Synthetic lookup" });
    const other = lookupPage(0, 3);
    other.rows = other.rows.map((value, index) => ({ ...value, items: [`Stale ${index}`, "Stale"] }));
    first.resolve(json(200, other));
    await new Promise((done) => setTimeout(done, 20));
    expect(within(table).queryByText("Stale 0")).toBeNull();
    expect(within(table).getByText("C1")).toBeTruthy();
    expect(within(row).getByText("Rows 1 to 50 of 120.")).toBeTruthy();
  });

  it("keeps at most 1,000 rows: at the cap, More goes and the card says how to start over", async () => {
    const { calls } = setup(
      <ul>
        <SourceRow source={{ ...LOOKUP, size: { rows: 5000 } }} />
      </ul>,
      (url) => {
        const skip = Number(new URL(url).searchParams.get("Skip"));
        return json(200, lookupPage(skip, 50, 5000));
      },
    );
    const row = card("Synthetic lookup");
    fireEvent.click(within(row).getByRole("button", { name: "Show Synthetic lookup" }));
    await within(row).findByText("Rows 1 to 50 of 5000.");
    for (let page = 2; page <= 20; page += 1) {
      fireEvent.click(within(row).getByRole("button", { name: "More" }));
      await within(row).findByText(`Rows 1 to ${page * 50} of 5000.`);
    }
    expect(calls).toHaveLength(20);
    expect(within(row).queryByRole("button", { name: "More" })).toBeNull();
    expect(within(row).getByText("Assist keeps at most 1,000 rows. Hide and show again to start over.")).toBeTruthy();
    // It loads 20 pages, so it needs more than 5 s when the computer is busy.
  }, 30_000);

  it("hides More when the last page gave fewer than 50 rows, even when the count says more", async () => {
    setup(
      <ul>
        <SourceRow source={LOOKUP} />
      </ul>,
      () => json(200, lookupPage(0, 30, 120)),
    );
    const row = card("Synthetic lookup");
    fireEvent.click(within(row).getByRole("button", { name: "Show Synthetic lookup" }));
    await within(row).findByText("Rows 1 to 30 of 120.");
    expect(within(row).queryByRole("button", { name: "More" })).toBeNull();
  });

  it("hides More when the last page gave no rows", async () => {
    setup(
      <ul>
        <SourceRow source={LOOKUP} />
      </ul>,
      () => json(200, lookupPage(0, 0, 120)),
    );
    const row = card("Synthetic lookup");
    fireEvent.click(within(row).getByRole("button", { name: "Show Synthetic lookup" }));
    await within(row).findByText("No rows of 120.");
    expect(within(row).queryByRole("button", { name: "More" })).toBeNull();
  });

  it("names the control and the table with the source name, and puts the state lines in a status region", async () => {
    setup(
      <ul>
        <SourceRow source={LOOKUP} />
      </ul>,
    );
    const row = card("Synthetic lookup");
    const show = within(row).getByRole("button", { name: "Show Synthetic lookup" });
    expect(show.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(show);
    expect(within(row).getByRole("status").textContent).toContain("Reading");
    await within(row).findByRole("table", { name: "Synthetic lookup" });
    expect(within(row).getByRole("status").textContent).toContain("Rows 1 to 50 of 120.");
    const hide = within(row).getByRole("button", { name: "Hide Synthetic lookup" });
    expect(hide.getAttribute("aria-expanded")).toBe("true");
  });

  it("names the list table with the source name", async () => {
    setup(
      <ul>
        <SourceRow source={source("map-lookups", "Lookups of the account", "/datalookups/", { size: { lookups: 1 } })} />
      </ul>,
      () => json(200, { skip: 0, size: 50, totalItemCount: 1, items: [{ dataLookupId: 4, displayName: "Synthetic list A" }] }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Show Lookups of the account" }));
    expect(await screen.findByRole("table", { name: "Lookups of the account" })).toBeTruthy();
  });
});

describe("the lookup list viewer", () => {
  it("reads one page of ids and names, and filters the names read so far", async () => {
    const list = source("map-lookups", "Lookups of the account", "/datalookups/", { size: { lookups: 2 } });
    const { calls } = setup(
      <ul>
        <SourceRow source={list} />
      </ul>,
      () =>
        json(200, {
          skip: 0,
          size: 50,
          totalItemCount: 2,
          items: [
            { dataLookupId: 4, displayName: "Synthetic list A" },
            { dataLookupId: 5, displayName: "Synthetic list B" },
          ],
        }),
    );
    const row = card("Lookups of the account");
    fireEvent.click(within(row).getByRole("button", { name: /^Show\b/ }));
    const table = await within(row).findByRole("table");
    expect(calls.map((call) => call.url)).toEqual([`${DEV}/datalookups/?Skip=0&Size=50&SortBy=DataLookupId&SortDirection=ASC`]);
    expect(within(table).getByText("Synthetic list A")).toBeTruthy();
    expect(within(row).getByText("Lookups 1 to 2 of 2.")).toBeTruthy();
    expect(within(row).getByText("Filters the 2 lookups read so far.")).toBeTruthy();
    fireEvent.change(within(row).getByRole("searchbox", { name: "Filter lookups" }), { target: { value: "list b" } });
    expect(within(table).queryByText("Synthetic list A")).toBeNull();
    expect(within(table).getByText("Synthetic list B")).toBeTruthy();
    expect(within(row).queryByRole("button", { name: "More" })).toBeNull();
    expect(calls).toHaveLength(1);
  });

  it("also opens the export source of the lookup names", () => {
    setup(
      <ul>
        <SourceRow source={source("export-lookup-names", "Lookups of the account", "/datalookups", { size: { lookups: 2 } })} />
      </ul>,
    );
    expect(within(card("Lookups of the account")).getByRole("button", { name: /^Show\b/ })).toBeTruthy();
  });
});

describe("sources with no viewer", () => {
  it("has no Show control for a kind with no viewer, a summary of many reads, or a page with no reader", () => {
    setup(
      <ul>
        <SourceRow source={source("export-scheme", "Scheme", "/schemes/7")} />
        <SourceRow source={source("export-lookups", "Lookups that the set and the rules name", "/datalookups/{id}")} />
        <SourceRow source={source("map-columns", "Columns of lookups", "/datalookups/{id}?Size=1")} />
      </ul>,
    );
    expect(screen.queryByRole("button", { name: /^Show\b/ })).toBeNull();
    cleanup();
    render(
      <ul>
        <SourceRow source={LOOKUP} />
      </ul>,
    );
    expect(screen.queryByRole("button", { name: /^Show\b/ })).toBeNull();
  });
});

describe("the search of the Context list", () => {
  const SET = source("ingest-question-set", "Question set, Quote", "/questionsets/7");
  const LOOKUPS = [
    source("ingest-lookup-1", "Synthetic occupations", "/datalookups/1"),
    source("ingest-lookup-2", "Synthetic regions", "/datalookups/2"),
    source("ingest-lookup-3", "Synthetic trades", "/datalookups/3"),
  ];

  function names(): string[] {
    const list = screen.getByRole("list", { name: "Sources" });
    return within(list)
      .queryAllByText(/^(Question set, Quote|Synthetic \w+)$/)
      .map((node) => node.textContent ?? "");
  }

  it("filters the cards and the groups by name, id, and path, opens a group with a match, and sends no request", () => {
    const { calls } = setup(<ContextPart context={{ sources: [SET, ...LOOKUPS], notRead: ["Synthetic part not read."] }} />);
    const search = screen.getByRole("searchbox", { name: "Search sources" });
    const group = screen.getByText("3 data lookups read").closest("details")!;
    expect(group.open).toBe(false);

    fireEvent.change(search, { target: { value: "regions" } });
    expect(names()).toEqual(["Synthetic regions"]);
    expect(screen.getByText("Synthetic regions").closest("details")!.open).toBe(true);
    // A part not read stays visible.
    expect(screen.getByText("Synthetic part not read.")).toBeTruthy();

    fireEvent.change(search, { target: { value: "/questionsets/" } });
    expect(names()).toEqual(["Question set, Quote"]);

    fireEvent.change(search, { target: { value: "ingest-lookup-3" } });
    expect(names()).toEqual(["Synthetic trades"]);

    fireEvent.change(search, { target: { value: "nothing like it" } });
    expect(names()).toEqual([]);
    expect(screen.getByText("No source matches.")).toBeTruthy();

    fireEvent.change(search, { target: { value: "" } });
    expect(names()).toEqual(["Question set, Quote", "Synthetic occupations", "Synthetic regions", "Synthetic trades"]);
    expect(calls).toHaveLength(0);
  });
});
