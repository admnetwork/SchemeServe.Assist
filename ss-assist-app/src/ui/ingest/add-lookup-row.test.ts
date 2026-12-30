import { describe, expect, it } from "vitest";
import { boundSession } from "../../../test/bound-session";
import { fakeFetch, json } from "../../../test/fake-fetch";
import { fakeLookups, type FakeLookup } from "../../../test/fake-lookups";
import { createApiClient } from "../../client/api";
import type { DataLookupRecord } from "../../client/data-lookups";
import { rowsWith, tableIssue, valueIssue } from "../../domain/ingest/lookup-row";
import { LOOKUP_ROW_TEXT, readForRow, saveLookupRow } from "./add-lookup-row";

// docs/specs/idea/add-lookup-row.md. The fake Core is in test/fake-lookups.ts. All data is made up.

const column = (dataType = "NVarChar", position = 1) => ({ position, name: `Name${position}`, dataType });
const lookupOf = (values: string[] = ["Alpha", "Beta"], change: Partial<FakeLookup> = {}): FakeLookup => ({ id: 71, displayName: "Insurers", organiseDirectory: "Lists", columns: [column()], rows: values.map((value) => [value]), ...change });

function page(core: ReturnType<typeof fakeLookups>, environment: "dev" | "live" = "dev", mode: "cookie" | "own" = "cookie") {
  return createApiClient(boundSession(mode, environment), { fetch: fakeFetch(core.handler).fetch });
}
async function shownOf(api: ReturnType<typeof page>): Promise<DataLookupRecord> {
  const read = await readForRow(api, 71);
  if (!read.ok) throw new Error(read.text);
  return read.record;
}
const writes = (core: ReturnType<typeof fakeLookups>) => core.sent.filter((line) => !line.startsWith("GET"));

describe("the rows to send", () => {
  const table = { columns: [column()], rows: [{ rowNumber: 4, items: ["Beta"] }, { rowNumber: 2, items: ["Alpha"] }] };
  it("are each old row, in the same order, and one new row", () => {
    expect(rowsWith(table, " Gamma ")).toEqual([...table.rows, { rowNumber: 5, items: ["Gamma"] }]);
  });
  it.each([
    ["more than one column", { ...table, columns: [column(), column("NVarChar", 2)] }, "columns"],
    ["a column that is not text", { ...table, columns: [column("Date")] }, "type"],
    ["no rows", { ...table, rows: [] }, "no-rows"],
    ["a row that Core would drop", { ...table, rows: [{ rowNumber: 1, items: [] }] }, "bad-row"],
  ])("are none for %s", (_name, bad, issue) => {
    expect(tableIssue(bad)).toBe(issue);
    expect(rowsWith(bad, "Gamma")).toBeUndefined();
  });
  it.each([
    ["  ", "empty"],
    [" ALPHA ", "same"],
    ["Gamma [old]", "bracket"],
    ["Please select", "placeholder"],
    ["x".repeat(451), "too-long"],
  ])("are none for the value %j", (value, issue) => {
    expect(valueIssue(table, value)).toBe(issue);
    expect(rowsWith(table, value)).toBeUndefined();
  });
  it("are none for a character that a VarChar column cannot store", () => {
    expect(valueIssue({ ...table, columns: [column("VarChar")] }, "Ωmega")).toBe("characters");
    expect(valueIssue(table, "Ωmega")).toBeUndefined();
  });
});

describe("saveLookupRow", () => {
  it("sends one write with each old row and the new one, and reads the list again", async () => {
    const core = fakeLookups([lookupOf()]);
    const api = page(core);
    const result = await saveLookupRow(api, await shownOf(api), " Other or Unknown ");
    expect(result).toMatchObject({ state: "added", value: "Other or Unknown" });
    expect(writes(core)).toEqual(["PUT /datalookups/71"]);
    expect(core.bodies[0]).toMatchObject({ displayName: "Insurers", organiseDirectory: "Lists", columns: [column()] });
    expect(core.bodies[0].rows.map(({ items }) => items)).toEqual([["Beta"], ["Alpha"], ["Other or Unknown"]]);
    expect(core.sent.at(-1)).toBe("GET /datalookups/71");
  });

  it("sends nothing when the lookup changed after the person saw it, and gives the new lookup", async () => {
    const core = fakeLookups([lookupOf()]);
    const api = page(core);
    const shown = await shownOf(api);
    core.lookups[0].rows.push(["Delta"]);
    const result = await saveLookupRow(api, shown, "Gamma");
    expect(result.state === "changed" && result.record.rows).toHaveLength(3);
    expect(writes(core)).toEqual([]);
  });

  it("sends nothing for a value that the list has, or after a read that is not complete", async () => {
    const core = fakeLookups([lookupOf()]);
    const api = page(core);
    const shown = await shownOf(api);
    expect(await saveLookupRow(api, shown, "alpha")).toMatchObject({ state: "not-saved" });
    const short = fakeLookups([lookupOf()], { onRead: () => json(200, { dataLookupId: 71, displayName: "Insurers", columns: [column()], rowCount: 3, rows: [{ rowNumber: 1, items: ["Alpha"] }] }) });
    expect(await saveLookupRow(page(short), shown, "Gamma")).toMatchObject({ state: "not-saved", text: expect.stringContaining(LOOKUP_ROW_TEXT.noRead) });
    expect([...writes(core), ...writes(short)]).toEqual([]);
  });

  it("sends nothing on a read-only session", async () => {
    const core = fakeLookups([lookupOf()]);
    const api = page(core, "live", "own");
    expect(await saveLookupRow(api, await shownOf(api), "Gamma")).toEqual({ state: "not-saved", text: LOOKUP_ROW_TEXT.notSent });
    expect(writes(core)).toEqual([]);
  });

  it("says that the person has no permission", async () => {
    const core = fakeLookups([lookupOf()], { onWrite: () => json(403, {}) });
    const api = page(core);
    expect(await saveLookupRow(api, await shownOf(api), "Gamma")).toEqual({ state: "not-saved", text: LOOKUP_ROW_TEXT.noAccess });
  });

  it("takes the result from the read-back when the answer is lost", async () => {
    const lose = (applies: boolean) => fakeLookups([lookupOf()], { onWrite: (apply) => { if (applies) apply(); throw new TypeError("connection lost"); } });
    for (const [applies, state] of [[true, "added"], [false, "unclear"]] as const) {
      const core = lose(applies);
      const api = page(core);
      expect(await saveLookupRow(api, await shownOf(api), "Gamma")).toMatchObject({ state });
      expect(writes(core)).toHaveLength(1);
    }
  });

  it("gives the file of the sent list when a row is lost", async () => {
    const core = fakeLookups([lookupOf()], { onWrite: (apply, lookups) => { const answer = apply(); lookups[0].rows = [["Gamma"]]; return answer; } });
    const api = page(core);
    const result = await saveLookupRow(api, await shownOf(api), "Gamma");
    expect(result).toMatchObject({ state: "unclear", text: LOOKUP_ROW_TEXT.differs(2) });
    expect(result.state === "unclear" && new TextDecoder().decode(result.file?.bytes)).toBe('"Name1"\r\n"Beta"\r\n"Alpha"\r\n"Gamma"\r\n');
  });
});
