// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { StrictMode, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import rulesRaw from "../../test/fixtures/rules/scheme-rules.json?raw";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../test/fake-fetch";
import { openCookieSession } from "../client/cookie-session";
import { documentTemplatesPath, endorsementLibraryPath } from "../client/library";
import { rulesPath } from "../client/rules";
import type { Session } from "../client/session";
import type { Source } from "../domain/proposal";
import { DebugProvider } from "./debug";
import { RulesControlProvider, SourceReaderProvider, viewerOf } from "./parts/source-reader";
import { SourceRow } from "./parts/SourceRow";

// Task 19 of slice 7 (Nic, 2026-12-02): each card of a question set, insurers, rules, endorsements, lookups, or document
// templates has Show, in every loop. Document templates have Show in debug only. The viewers use the rules of Task 9af
// of slice 5. All names and values are synthetic.

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const DEV = "https://api.dev.schemeserve.com";

function devSession(): Session {
  const result = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!result.ok) throw new Error(`no session: ${result.kind}`);
  return result.session;
}

function source(id: string, name: string, path: string, extra: Partial<Source> = {}): Source {
  return { id, name, environment: "dev", path, readAt: "2026-12-02T10:00:00Z", size: {}, ...extra };
}

function setup(
  children: ReactNode,
  handler: FetchHandler,
  options: { debug?: boolean; rules?: { schemeId: number; open: () => void; disabled?: boolean }; strict?: boolean } = {},
) {
  const fake = fakeFetch(handler);
  const onSessionEnded = vi.fn();
  const storage = { getItem: () => String(options.debug ?? false), setItem: () => {} };
  const page = (
    <DebugProvider available storage={storage}>
      <SourceReaderProvider session={devSession()} fetch={fake.fetch} onSessionEnded={onSessionEnded}>
        <RulesControlProvider value={options.rules}>
          <ul>{children}</ul>
        </RulesControlProvider>
      </SourceReaderProvider>
    </DebugProvider>
  );
  // StrictMode mounts each component twice, as pnpm dev does (src/ui/main.tsx).
  render(options.strict ? <StrictMode>{page}</StrictMode> : page);
  return { calls: fake.calls, onSessionEnded };
}

function card(name: string): HTMLElement {
  return screen.getByText(name, { selector: ".source-row__name" }).closest("li")!;
}

function show(name: string): HTMLElement {
  const row = card(name);
  fireEvent.click(within(row).getByRole("button", { name: `Show ${name}` }));
  return row;
}

function pathOf(url: string): string {
  return new URL(url).pathname;
}

function query(url: string): Record<string, string> {
  return Object.fromEntries(new URL(url).searchParams.entries());
}

function pageOf<T>(items: T[], totalItemCount: number, skip = 0) {
  return { skip, size: 50, sortBy: null, sortDirection: "ASC", totalItemCount, items };
}

function noRoute(url: string): Response {
  throw new Error(`no route for ${url}`);
}

describe("viewerOf finds each kind from the path of each loop", () => {
  const LOOKUPS = [{ id: 12, name: "Synthetic lookup" }];
  const INSURERS = [{ id: 41, name: "Synthetic Mutual" }];
  const TEMPLATES = [{ id: 31, name: "Synthetic schedule" }];
  // [loop, path, records, expected viewer]. Each path is the path that the loop gives its source.
  const CASES: [string, string, Source["records"], Record<string, unknown>][] = [
    // Export: src/jobs/export/useExport.ts.
    ["export", "/questionsets/scheme/12/saved", undefined, { kind: "question-set", schemeId: 12, version: "saved" }],
    ["export", "/insurers?schemes=12", undefined, { kind: "insurers", schemeId: 12 }],
    ["export", "/datalookups", undefined, { kind: "lookup-list" }],
    ["export", documentTemplatesPath(12), undefined, { kind: "templates", schemeId: 12 }],
    ["export", rulesPath(12), undefined, { kind: "rules", schemeId: 12 }],
    ["export", endorsementLibraryPath(12), undefined, { kind: "endorsements", schemeId: 12 }],
    ["export", "/datalookups/{id}", LOOKUPS, { kind: "lookups", lookups: LOOKUPS }],
    ["export", "/documenttemplates/{id}", TEMPLATES, { kind: "templates-by-id", templates: TEMPLATES }],
    // The mapping review: src/jobs/import/useMapping.ts.
    ["mapping review", "/insurers/", undefined, { kind: "insurers", schemeId: null }],
    ["mapping review", "/datalookups/", undefined, { kind: "lookup-list" }],
    ["mapping review", "/datalookups/{id}?Size=1", LOOKUPS, { kind: "lookups", lookups: LOOKUPS }],
    // The rules loop: src/ui/rules/useRules.ts.
    ["rules loop", rulesPath(12), undefined, { kind: "rules", schemeId: 12 }],
    ["rules loop", "/insurers/{id}", INSURERS, { kind: "insurers-by-id", insurers: INSURERS }],
    ["rules loop", "/questionsets/scheme/12/published", undefined, { kind: "question-set", schemeId: 12, version: "published" }],
    ["rules loop", endorsementLibraryPath(12), undefined, { kind: "endorsements", schemeId: 12 }],
    ["rules loop", documentTemplatesPath(12), undefined, { kind: "templates", schemeId: 12 }],
    // The scheme edit: src/jobs/scheme/useOpenScheme.ts and src/jobs/scheme/scheme-edit-proposal.ts.
    ["scheme edit", "/questionsets/scheme/12/saved", undefined, { kind: "question-set", schemeId: 12, version: "saved" }],
    ["scheme edit", "/datalookups", undefined, { kind: "lookup-list" }],
    ["scheme edit", "/insurers?schemes=12", undefined, { kind: "insurers", schemeId: 12 }],
    ["scheme edit", "/insurers", undefined, { kind: "insurers", schemeId: null }],
    // The compare: src/jobs/scheme/useCompareVersions.ts.
    ["compare", "/questionsets/scheme/12/published", undefined, { kind: "question-set", schemeId: 12, version: "published" }],
    ["compare", "/questionsets/88", undefined, { kind: "question-set", questionSetId: 88 }],
    // The case: src/jobs/case/useCaseQuestions.ts.
    ["case", "/questionsets/scheme/12/published", undefined, { kind: "question-set", schemeId: 12, version: "published" }],
    // The ingestion: src/jobs/submission/useIngest.ts.
    ["ingestion", "/datalookups/12", undefined, { kind: "lookup", id: 12 }],
    ["ingestion", "/questionsets/7", undefined, { kind: "question-set", questionSetId: 7 }],
  ];

  it.each(CASES)("%s: %s", (_loop, path, records, expected) => {
    expect(viewerOf(source("s", "Synthetic", path, records === undefined ? {} : { records }))).toEqual(expected);
  });

  it.each([
    ["the scheme record", "/schemes/12", undefined],
    ["a summary of many reads with no records", "/datalookups/{id}", undefined],
    ["the insurers by id with no records", "/insurers/{id}", undefined],
    ["the template files with no records", "/documenttemplates/{id}", undefined],
    ["a committed table", "committed table", undefined],
    ["a question set of a version that a GET must not name", "/questionsets/scheme/12/default", undefined],
  ])("gives no viewer for %s", (_what, path, records) => {
    expect(viewerOf(source("s", "Synthetic", path, records === undefined ? {} : { records }))).toBeUndefined();
  });
});

describe("the question-set viewer", () => {
  it("reads the set of the scheme on Show and shows the question-set tree with its search", async () => {
    const { calls } = setup(<SourceRow source={source("question-set", "Question set, Saved", "/questionsets/scheme/12/saved")} />, () =>
      json(200, JSON.parse(validRaw)),
    );
    const row = show("Question set, Saved");
    expect(await within(row).findByRole("searchbox", { name: "Search the questions" })).toBeTruthy();
    expect(within(row).getByRole("group", { name: "Question-set pages" })).toBeTruthy();
    expect(calls.map((call) => call.url)).toEqual([`${DEV}/questionsets/scheme/12/saved`]);
    fireEvent.click(within(row).getByRole("button", { name: "Hide Question set, Saved" }));
    expect(within(row).queryByRole("group", { name: "Question-set pages" })).toBeNull();
  });

  it("reads a set by its id", async () => {
    const { calls } = setup(<SourceRow source={source("ingest-question-set", "Question set, Quote", "/questionsets/7")} />, () => json(200, JSON.parse(validRaw)));
    const row = show("Question set, Quote");
    await within(row).findByRole("group", { name: "Question-set pages" });
    expect(calls.map((call) => call.url)).toEqual([`${DEV}/questionsets/7`]);
  });

  it("says that the set does not parse, and offers Try again", async () => {
    setup(<SourceRow source={source("question-set", "Question set, Saved", "/questionsets/scheme/12/saved")} />, () => json(200, { synthetic: true }));
    const row = show("Question set, Saved");
    expect(await within(row).findByText(/Assist could not read this source/)).toBeTruthy();
    expect(within(row).getByRole("button", { name: "Try again" })).toBeTruthy();
  });
});

describe("the insurers viewer", () => {
  function insurers(skip: number, count: number, total: number) {
    return Array.from({ length: count }, (_value, index) => ({ insurerId: skip + index + 1, name: `Synthetic insurer ${skip + index + 1}`, masterAccountId: 7 }));
  }

  it("lists the id and the name of each insurer of the scheme, one page at a time", async () => {
    const { calls } = setup(<SourceRow source={source("export-insurers", "Insurers of the scheme", "/insurers?schemes=12")} />, (url) => {
      const skip = Number(query(url).Skip);
      return json(200, pageOf(insurers(skip, Math.min(50, 60 - skip), 60), 60, skip));
    });
    const row = show("Insurers of the scheme");
    const table = await within(row).findByRole("table", { name: "Insurers of the scheme" });
    expect(within(table).getByRole("columnheader", { name: "Id" })).toBeTruthy();
    expect(within(table).getByRole("columnheader", { name: "Name" })).toBeTruthy();
    expect(within(table).getByText("Synthetic insurer 1")).toBeTruthy();
    expect(within(row).getByText("Insurers 1 to 50 of 60.")).toBeTruthy();
    expect(pathOf(calls[0]!.url)).toBe("/insurers/");
    expect(query(calls[0]!.url)).toEqual({ schemes: "12", Skip: "0", Size: "50", SortBy: "InsurerId", SortDirection: "ASC" });
    fireEvent.click(within(row).getByRole("button", { name: "More" }));
    await within(row).findByText("Insurers 1 to 60 of 60.");
    expect(query(calls[1]!.url).Skip).toBe("50");
  });

  it("lists the insurers of the account with no scheme filter", async () => {
    const { calls } = setup(<SourceRow source={source("map-insurers", "Insurers of the account", "/insurers/")} />, () => json(200, pageOf(insurers(0, 2, 2), 2)));
    const row = show("Insurers of the account");
    await within(row).findByText("Synthetic insurer 2");
    expect(query(calls[0]!.url)).toEqual({ Skip: "0", Size: "50", SortBy: "InsurerId", SortDirection: "ASC" });
  });

  it("reads again each insurer that the rules loop read by id", async () => {
    const records = [
      { id: 41, name: "Synthetic Mutual" },
      { id: 42, name: "" },
    ];
    const { calls } = setup(<SourceRow source={source("insurers", "Insurers on the scheme", "/insurers/{id}", { records })} />, (url) => {
      if (pathOf(url) === "/insurers/41") return json(200, { insurerId: 41, name: "Synthetic Mutual" });
      if (pathOf(url) === "/insurers/42") return json(404, {});
      return noRoute(url);
    });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const row = show("Insurers on the scheme");
    // The paced queue waits 1 second between two reads.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    const table = await within(row).findByRole("table", { name: "Insurers on the scheme" });
    await within(table).findByText("Synthetic Mutual");
    expect(within(table).getByText("Not read. SchemeServe returned status 404.")).toBeTruthy();
    expect(calls.map((call) => pathOf(call.url)).sort()).toEqual(["/insurers/41", "/insurers/42"]);
  });
});

describe("the reads by id go through the paced queue", () => {
  function insurerRecords(count: number) {
    return Array.from({ length: count }, (_value, index) => ({ id: 41 + index, name: `Synthetic insurer ${41 + index}` }));
  }

  function insurerById(url: string): Response {
    const id = Number(pathOf(url).split("/").pop());
    return json(200, { insurerId: id, name: `Synthetic insurer ${id}` });
  }

  it("reads each record once under StrictMode, which mounts the viewer twice", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { calls } = setup(<SourceRow source={source("insurers", "Insurers on the scheme", "/insurers/{id}", { records: insurerRecords(2) })} />, insurerById, {
      strict: true,
    });
    const row = show("Insurers on the scheme");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    const table = await within(row).findByRole("table", { name: "Insurers on the scheme" });
    expect(within(table).getByText("Synthetic insurer 42")).toBeTruthy();
    expect(calls.map((call) => pathOf(call.url))).toEqual(["/insurers/41", "/insurers/42"]);
  });

  it("reads 10 records a page, and More reads the next page after a full page", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { calls } = setup(<SourceRow source={source("insurers", "Insurers on the scheme", "/insurers/{id}", { records: insurerRecords(12) })} />, insurerById);
    const row = show("Insurers on the scheme");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    await within(row).findByText("Insurers 1 to 10 of 12.");
    expect(calls).toHaveLength(10);
    fireEvent.click(within(row).getByRole("button", { name: "More" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    await within(row).findByText("Insurers 1 to 12 of 12.");
    expect(calls).toHaveLength(12);
    expect(within(row).queryByRole("button", { name: "More" })).toBeNull();
  });

  it("reads one record at a time, waits after a 429, and reads the record again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const records = [
      { id: 41, name: "Synthetic Mutual" },
      { id: 42, name: "Synthetic Re" },
    ];
    let open = 0;
    let most = 0;
    let refused = false;
    const { calls } = setup(<SourceRow source={source("insurers", "Insurers on the scheme", "/insurers/{id}", { records })} />, async (url) => {
      open += 1;
      most = Math.max(most, open);
      await Promise.resolve();
      open -= 1;
      if (pathOf(url) === "/insurers/41") return json(200, { insurerId: 41, name: "Synthetic Mutual" });
      if (pathOf(url) === "/insurers/42" && !refused) {
        refused = true;
        return json(429, {});
      }
      if (pathOf(url) === "/insurers/42") return json(200, { insurerId: 42, name: "Synthetic Re" });
      return noRoute(url);
    });
    const row = show("Insurers on the scheme");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    const table = await within(row).findByRole("table", { name: "Insurers on the scheme" });
    expect(within(table).getByText("Synthetic Re")).toBeTruthy();
    expect(within(table).queryByText(/Not read/)).toBeNull();
    expect(calls.map((call) => pathOf(call.url))).toEqual(["/insurers/41", "/insurers/42", "/insurers/42"]);
    expect(most).toBe(1);
  });
});

describe("the rules viewer", () => {
  function rules(): Record<string, unknown>[] {
    return JSON.parse(rulesRaw) as Record<string, unknown>[];
  }

  // count rules, each a copy of the first fixture rule with its own id.
  function manyRules(count: number): Record<string, unknown>[] {
    const first = rules()[0]!;
    return Array.from({ length: count }, (_value, index) => ({ ...first, ruleId: 9001 + index }));
  }

  it("lists each rule with its id, summary, insurer, and on or off", async () => {
    const { calls } = setup(<SourceRow source={source("export-rules", "Rules", rulesPath(12))} />, () => json(200, rules()));
    const row = show("Rules");
    const table = await within(row).findByRole("table", { name: "Rules" });
    for (const name of ["Id", "Summary", "Insurer", "On or off"]) expect(within(table).getByRole("columnheader", { name })).toBeTruthy();
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((item) => within(item).getAllByRole("cell")[0]!.textContent)).toEqual(["5001", "5002", "5003"]);
    expect(rows.map((item) => within(item).getAllByRole("cell")[2]!.textContent)).toEqual(["Any insurer", "Any insurer", "Any insurer"]);
    expect(rows.map((item) => within(item).getAllByRole("cell")[3]!.textContent)).toEqual(["On", "Off", "On"]);
    expect(within(rows[0]!).getAllByRole("cell")[1]!.textContent).not.toBe("");
    expect(calls.map((call) => call.url)).toEqual([`${DEV}/rules/?Schemes=12`]);
  });

  it("filters the rules with the rule search of the rules view, and sends no request", async () => {
    const { calls } = setup(<SourceRow source={source("export-rules", "Rules", rulesPath(12))} />, () => json(200, rules()));
    const row = show("Rules");
    const table = await within(row).findByRole("table", { name: "Rules" });
    fireEvent.change(within(row).getByRole("searchbox", { name: "Search the rules" }), { target: { value: "5002" } });
    expect(within(table).getAllByRole("row").slice(1).map((item) => within(item).getAllByRole("cell")[0]!.textContent)).toEqual(["5002"]);
    expect(calls).toHaveLength(1);
  });

  it("shows 50 rules at a time with More, and keeps at most 1,000 rules", async () => {
    setup(<SourceRow source={source("export-rules", "Rules", rulesPath(12))} />, () => json(200, manyRules(1030)));
    const row = show("Rules");
    await within(row).findByText("Rules 1 to 50 of 1030.");
    fireEvent.click(within(row).getByRole("button", { name: "More" }));
    await within(row).findByText("Rules 1 to 100 of 1030.");
    expect(within(row).getByRole("table", { name: "Rules" }).querySelectorAll("tbody tr")).toHaveLength(100);
    for (let page = 3; page <= 20; page += 1) {
      fireEvent.click(within(row).getByRole("button", { name: "More" }));
      await within(row).findByText(`Rules 1 to ${page * 50} of 1030.`);
    }
    expect(within(row).queryByRole("button", { name: "More" })).toBeNull();
    expect(within(row).getByText("Assist keeps at most 1,000 rows. Hide and show again to start over.")).toBeTruthy();
    // 20 pages of rows in jsdom take some seconds under load.
  }, 20_000);

  it("has the Rules control that opens the rules view, when the scheme of the rules is open", () => {
    const open = vi.fn();
    const { calls } = setup(<SourceRow source={source("export-rules", "Rules", rulesPath(12))} />, noRoute, { rules: { schemeId: 12, open } });
    fireEvent.click(within(card("Rules")).getByRole("button", { name: "Rules" }));
    expect(open).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(0);
  });

  it("shows the Rules control off while a loop or a Confirm runs", () => {
    const open = vi.fn();
    setup(<SourceRow source={source("export-rules", "Rules", rulesPath(12))} />, noRoute, { rules: { schemeId: 12, open, disabled: true } });
    const button = within(card("Rules")).getByRole("button", { name: "Rules" });
    expect(button).toHaveProperty("disabled", true);
    fireEvent.click(button);
    expect(open).not.toHaveBeenCalled();
  });

  it("has no Rules control when no scheme is open, or another scheme is open", () => {
    setup(<SourceRow source={source("export-rules", "Rules", rulesPath(12))} />, noRoute, { rules: { schemeId: 13, open: vi.fn() } });
    expect(within(card("Rules")).queryByRole("button", { name: "Rules" })).toBeNull();
    cleanup();
    setup(<SourceRow source={source("export-rules", "Rules", rulesPath(12))} />, noRoute);
    expect(within(card("Rules")).queryByRole("button", { name: "Rules" })).toBeNull();
  });
});

describe("the endorsements viewer", () => {
  it("lists the id, the code, the title, and the insurer of each endorsement", async () => {
    const items = [
      { endorsementLibId: 1, schemeId: 12, insurerId: 0, title: "Synthetic flood clause", body: "B", type: "Conditions", identifier: "SYN01" },
      { endorsementLibId: 2, schemeId: 12, insurerId: 41, title: "Synthetic theft clause", body: "B", type: "Conditions", identifier: "SYN02" },
    ];
    const { calls } = setup(<SourceRow source={source("export-endorsements", "Endorsement library", endorsementLibraryPath(12))} />, () => json(200, pageOf(items, 2)));
    const row = show("Endorsement library");
    const table = await within(row).findByRole("table", { name: "Endorsement library" });
    for (const name of ["Id", "Code", "Title", "Insurer"]) expect(within(table).getByRole("columnheader", { name })).toBeTruthy();
    const cells = within(table).getAllByRole("row").slice(1).map((item) => within(item).getAllByRole("cell").map((cell) => cell.textContent));
    expect(cells).toEqual([
      ["1", "SYN01", "Synthetic flood clause", "Any insurer"],
      ["2", "SYN02", "Synthetic theft clause", "Insurer 41"],
    ]);
    expect(pathOf(calls[0]!.url)).toBe("/endorsements/");
    expect(query(calls[0]!.url)).toEqual({ Schemes: "12", Skip: "0", Size: "50", SortBy: "EndorsementLibId", SortDirection: "ASC" });
  });
});

describe("the document-templates viewer", () => {
  const TEMPLATES = source("export-templates", "Document templates", documentTemplatesPath(12));
  const ITEMS = [{ documentTemplateId: 31, type: "Docx", name: "Synthetic schedule", schemeId: 12, insurerId: 41, history: 1 }];

  it("has no Show control with Debug off", () => {
    setup(<SourceRow source={TEMPLATES} />, noRoute);
    expect(within(card("Document templates")).queryByRole("button", { name: /^Show\b/ })).toBeNull();
  });

  it("lists the id, the name, and the insurer of each template in debug, and reads no template file", async () => {
    const { calls } = setup(<SourceRow source={TEMPLATES} />, () => json(200, pageOf(ITEMS, 1)), { debug: true });
    const row = show("Document templates");
    const table = await within(row).findByRole("table", { name: "Document templates" });
    for (const name of ["Id", "Name", "Insurer", "File"]) expect(within(table).getByRole("columnheader", { name })).toBeTruthy();
    expect(within(table).getAllByRole("row").slice(1).map((item) => within(item).getAllByRole("cell").map((cell) => cell.textContent))).toEqual([
      ["31", "Synthetic schedule", "Insurer 41", "View"],
    ]);
    expect(calls).toHaveLength(1);
    expect(pathOf(calls[0]!.url)).toBe("/documenttemplates/");
    expect(query(calls[0]!.url)).toEqual({ Schemes: "12", Skip: "0", Size: "50", SortBy: "DocumentTemplateId", SortDirection: "ASC" });
  });

  it("reads again each template of the export files by id in debug, and does not follow its file link before View", async () => {
    const files = source("export-template-files", "Document templates and their files", "/documenttemplates/{id}", { records: [{ id: 31, name: "Synthetic schedule" }] });
    const link = "https://files.example.invalid/synthetic.docx?sig=synthetic";
    const { calls } = setup(<SourceRow source={files} />, (url) => {
      if (pathOf(url) === "/documenttemplates/31") return json(200, { documentTemplateId: 31, schemeId: 12, insurerId: 0, name: "Synthetic schedule", fileUrl: link });
      return noRoute(url);
    }, { debug: true });
    const row = show("Document templates and their files");
    const table = await within(row).findByRole("table", { name: "Document templates and their files" });
    await within(table).findByText("Any insurer");
    expect(within(table).getByText("Synthetic schedule")).toBeTruthy();
    expect(calls.map((call) => call.url)).toEqual([`${DEV}/documenttemplates/31`]);
    expect(row.textContent).not.toContain("sig=synthetic");
  });

  it("has no Show control for the template files with Debug off", () => {
    setup(<SourceRow source={source("export-template-files", "Template files", "/documenttemplates/{id}", { records: [{ id: 31, name: "Synthetic schedule" }] })} />, noRoute);
    expect(within(card("Template files")).queryByRole("button", { name: /^Show\b/ })).toBeNull();
  });
});

describe("the lookups that a job reads", () => {
  const RECORDS = [
    { id: 12, name: "Synthetic occupations" },
    { id: 13, name: "" },
  ];

  function rowsPage(id: number) {
    return {
      dataLookupId: id,
      displayName: "Synthetic occupations",
      rowCount: 2,
      columns: [{ position: 1, name: "Code", dataType: "varchar" }],
      rows: [
        { rowNumber: 1, items: ["OCC1"] },
        { rowNumber: 2, items: ["OCC2"] },
      ],
    };
  }

  it("lists each lookup with no request, and opens the row viewer of one lookup", async () => {
    const { calls } = setup(
      <SourceRow source={source("export-lookups", "Lookups that the set and the rules name", "/datalookups/{id}", { records: RECORDS, size: { lookups: 2, rows: 40 } })} />,
      (url) => (pathOf(url) === "/datalookups/12" ? json(200, rowsPage(12)) : noRoute(url)),
    );
    const row = show("Lookups that the set and the rules name");
    const list = within(row).getByRole("table", { name: "Lookups that the set and the rules name" });
    expect(within(list).getByText("Synthetic occupations")).toBeTruthy();
    expect(within(list).getByText("Data lookup 13")).toBeTruthy();
    expect(calls).toHaveLength(0);
    fireEvent.click(within(list).getByRole("button", { name: "Show rows of Synthetic occupations" }));
    const rows = await within(row).findByRole("table", { name: "Rows of Synthetic occupations" });
    expect(within(rows).getByText("OCC2")).toBeTruthy();
    expect(calls.map((call) => call.url)).toEqual([`${DEV}/datalookups/12?Skip=0&Size=50&SortDirection=ASC`]);
    fireEvent.click(within(list).getByRole("button", { name: "Hide rows of Synthetic occupations" }));
    expect(within(row).queryByText("OCC2")).toBeNull();
  });

  it("also lists the lookups of the column reads of the mapping review", () => {
    setup(<SourceRow source={source("map-columns", "Columns of lookups", "/datalookups/{id}?Size=1", { records: RECORDS })} />, noRoute);
    const row = show("Columns of lookups");
    expect(within(row).getByRole("button", { name: "Show rows of Synthetic occupations" })).toBeTruthy();
  });
});

describe("the lookups of the account", () => {
  it("opens the row viewer of each lookup in the list", async () => {
    const { calls } = setup(<SourceRow source={source("export-lookup-names", "Lookups of the account", "/datalookups", { size: { lookups: 1 } })} />, (url) => {
      if (pathOf(url) === "/datalookups/") return json(200, pageOf([{ dataLookupId: 4, displayName: "Synthetic list A" }], 1));
      if (pathOf(url) === "/datalookups/4") {
        return json(200, { dataLookupId: 4, displayName: "Synthetic list A", rowCount: 1, columns: [{ position: 1, name: "Code", dataType: "varchar" }], rows: [{ rowNumber: 1, items: ["A1"] }] });
      }
      return noRoute(url);
    });
    const row = show("Lookups of the account");
    await within(row).findByText("Synthetic list A");
    fireEvent.click(within(row).getByRole("button", { name: "Show rows of Synthetic list A" }));
    const rows = await within(row).findByRole("table", { name: "Rows of Synthetic list A" });
    expect(within(rows).getByText("A1")).toBeTruthy();
    await waitFor(() => expect(calls.map((call) => pathOf(call.url))).toEqual(["/datalookups/", "/datalookups/4"]));
  });
});

describe("the viewers keep nothing in browser storage and read no other environment", () => {
  it("writes nothing to browser storage, and sends no request for a source of another environment", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const { calls } = setup(<SourceRow source={source("export-rules", "Rules", rulesPath(12), { environment: "beta" })} />, noRoute);
    const row = show("Rules");
    expect(within(row).getByText("Assist reads this source only in a session on beta. This session is on dev.")).toBeTruthy();
    expect(calls).toHaveLength(0);
    expect(setItem).not.toHaveBeenCalled();
  });
});
