// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { Source } from "../domain/proposal";
import { ContextPart, groupSources } from "./ContextPart";
import { formatTime } from "./parts/SourceRow";

// Task 9ae (Nic, 2026-11-30): the Context panel shows the main sources as cards and folds the data lookups into one row.
// A source with a note and a part not read stay visible. All names and values are synthetic.

afterEach(cleanup);

function source(id: string, name: string, path: string, readAt = "2026-11-30T10:00:00Z", extra: Partial<Source> = {}): Source {
  return { id, name, environment: "dev", path, readAt, size: { rows: 3 }, ...extra };
}

const SUBMISSION = source("ingest-submission", "synthetic-submission.pdf", "(local file, converted from PDF)", "2026-11-30T09:59:00Z", { size: { characters: 900 } });
const SET = source("ingest-question-set", "Question set, Quote", "/questionsets/7");
const LOOKUPS = [
  source("ingest-lookup-1", "Synthetic lookup A", "/datalookups/1", "2026-11-30T10:01:00Z"),
  source("ingest-lookup-2", "Synthetic lookup B", "/datalookups/2", "2026-11-30T10:03:00Z"),
  source("ingest-lookup-3", "Synthetic lookup C", "/datalookups/3", "2026-11-30T10:02:00Z"),
];

describe("groupSources", () => {
  it("keeps the main sources as cards and folds the data lookups into one group at the place of the first", () => {
    const items = groupSources([SUBMISSION, LOOKUPS[0]!, SET, LOOKUPS[1]!, LOOKUPS[2]!]);
    expect(items.map((item) => (item.kind === "card" ? item.source.id : `group:${item.sources.length}`))).toEqual(["ingest-submission", "group:3", "ingest-question-set"]);
  });

  it("keeps one data lookup as a card", () => {
    expect(groupSources([SUBMISSION, LOOKUPS[0]!]).every((item) => item.kind === "card")).toBe(true);
  });

  it("keeps a data lookup with a note visible, so a problem is never behind the fold", () => {
    const noted = { ...LOOKUPS[0]!, note: "2 convention rows not used" };
    const items = groupSources([noted, LOOKUPS[1]!, LOOKUPS[2]!]);
    expect(items.map((item) => (item.kind === "card" ? item.source.id : `group:${item.sources.length}`))).toEqual(["ingest-lookup-1", "group:2"]);
  });

  it("does not fold the lookup list of an account or the lookups of an export", () => {
    const list = source("map-lookups", "Lookups of the account", "/datalookups/");
    const exported = source("export-lookups", "Lookups that the set and the rules name", "/datalookups/{id}");
    expect(groupSources([list, exported]).every((item) => item.kind === "card")).toBe(true);
  });
});

describe("ContextPart", () => {
  it("shows the group as one collapsed row with the count and the newest read time, and opens it on click", () => {
    render(<ContextPart context={{ sources: [SUBMISSION, SET, ...LOOKUPS], notRead: ["Synthetic part not read."] }} />);
    const list = screen.getByRole("list", { name: "Sources" });
    expect(within(list).getByText("synthetic-submission.pdf")).toBeTruthy();
    expect(within(list).getByText("Question set, Quote")).toBeTruthy();
    expect(within(list).getByText("Synthetic part not read.")).toBeTruthy();
    const summary = within(list).getByText("3 data lookups read");
    const details = summary.closest("details")!;
    expect(details.open).toBe(false);
    expect(details.querySelector("summary")!.textContent).toContain(`last read ${formatTime("2026-11-30T10:03:00Z")}`);
    // The cards of the group stay in the page, inside the fold.
    expect(within(details).getByText("Synthetic lookup B")).toBeTruthy();
    fireEvent.click(details.querySelector("summary")!);
    expect(details.open).toBe(true);
  });
});
