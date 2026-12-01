// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeFetch, json, type FetchHandler } from "../../test/fake-fetch";
import { openSession, StaleSessionError, type Session } from "../client/session";
import { bindToken } from "../client/token-access";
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
  const state = openSession({ mode: "cookie", environment: "dev", accountId: 7, userId: 42 });
  const identity = state.identity;
  const session: Session = {
    identity,
    current: () => identity,
    assertCurrent: (seen) => {
      if (seen !== identity) throw new StaleSessionError();
    },
    signOut: () => {},
  };
  bindToken(session, () => "t-1");
  return session;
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
    fireEvent.click(within(row).getByRole("button", { name: "Show" }));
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
    fireEvent.click(within(row).getByRole("button", { name: "Show" }));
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
    fireEvent.click(within(row).getByRole("button", { name: "Show" }));
    await within(row).findByRole("table");
    fireEvent.click(within(row).getByRole("button", { name: "More" }));
    await within(row).findByText("Rows 1 to 100 of 120.");
    fireEvent.click(within(row).getByRole("button", { name: "Hide" }));
    expect(within(row).queryByRole("table")).toBeNull();
    expect(within(row).queryByText("C1")).toBeNull();
    fireEvent.click(within(row).getByRole("button", { name: "Show" }));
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
    fireEvent.click(within(row).getByRole("button", { name: "Show" }));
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
    fireEvent.click(within(row).getByRole("button", { name: "Show" }));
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
    fireEvent.click(within(card("Synthetic lookup")).getByRole("button", { name: "Show" }));
    await waitFor(() => expect(onSessionEnded).toHaveBeenCalledTimes(1));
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
    fireEvent.click(within(row).getByRole("button", { name: "Show" }));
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
    expect(within(card("Lookups of the account")).getByRole("button", { name: "Show" })).toBeTruthy();
  });
});

describe("sources with no viewer", () => {
  it("has no Show control for a kind with no viewer, a summary of many reads, or a page with no reader", () => {
    setup(
      <ul>
        <SourceRow source={source("ingest-question-set", "Question set, Quote", "/questionsets/7")} />
        <SourceRow source={source("export-lookups", "Lookups that the set and the rules name", "/datalookups/{id}")} />
        <SourceRow source={source("map-columns", "Columns of lookups", "/datalookups/{id}?Size=1")} />
      </ul>,
    );
    expect(screen.queryByRole("button", { name: "Show" })).toBeNull();
    cleanup();
    render(
      <ul>
        <SourceRow source={LOOKUP} />
      </ul>,
    );
    expect(screen.queryByRole("button", { name: "Show" })).toBeNull();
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
