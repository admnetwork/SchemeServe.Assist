import { describe, expect, it } from "vitest";
import { fakeFetch, json, type FetchHandler } from "../../test/fake-fetch";
import { NOTES_COLUMNS } from "../domain/notes/table";
import { createApiClient } from "./api";
import { replaceNotesLookup, type NotesLookupBody } from "./data-lookups";
import { openSession, type Session, type SessionMode } from "./session";
import { bindToken } from "./token-access";

// Slice 13 Task 27: PUT /datalookups/{id} (DataLookupsApi/Controllers/DataLookupsController.cs:283-315). All data is made up.

function client(handler: FetchHandler, mode: SessionMode = "cookie", environment: "dev" | "live" = "dev") {
  const session: Session = { ...openSession({ mode, environment, accountId: 7, userId: 42 }), signOut: () => {} };
  bindToken(session, () => "t-1");
  const fake = fakeFetch(handler);
  return { api: createApiClient(session, { fetch: fake.fetch }), fake };
}

const body: NotesLookupBody = {
  displayName: "Assist notes - scheme 410",
  organiseDirectory: "Notes",
  columns: [...NOTES_COLUMNS],
  rows: [{ rowNumber: 1, items: ["rule:1", "Rule", "Name", "Text", "", "", "", "test.author", "2026-12-24T10:15Z"] }],
};

describe("replaceNotesLookup", () => {
  it("sends one PUT with the whole body", async () => {
    const { api, fake } = client(() => json(200, {}));
    expect(await replaceNotesLookup(api, 71, body)).toMatchObject({ ok: true, status: 200 });
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0].url).toBe("https://api.dev.schemeserve.com/datalookups/71");
    expect(fake.calls[0].init.method).toBe("PUT");
    expect(JSON.parse(String(fake.calls[0].init.body))).toEqual(body);
  });

  it.each<[string, number, Partial<NotesLookupBody>]>([
    ["id 0", 0, {}],
    ["an id that is not whole", 1.5, {}],
    ["an id above the largest id", 2_147_483_648, {}],
    ["the name of another lookup", 71, { displayName: "Postcodes" }],
    ["a name that only holds the name", 71, { displayName: "Old Assist notes - scheme 410" }],
    ["other columns", 71, { columns: NOTES_COLUMNS.slice(0, 8) }],
    ["a row that Core would drop", 71, { rows: [{ rowNumber: 1, items: ["rule:1"] }] }],
  ])("sends nothing for %s", async (_name, id, change) => {
    const { api, fake } = client(() => json(200, {}));
    expect(await replaceNotesLookup(api, id, { ...body, ...change })).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toHaveLength(0);
  });

  it("sends nothing on a read-only session", async () => {
    const { api, fake } = client(() => json(200, {}), "own", "live");
    expect(await replaceNotesLookup(api, 71, body)).toEqual({ ok: false, kind: "read-only" });
    expect(fake.calls).toHaveLength(0);
  });

  it("gives the text of a refusal, and never sends again after an error", async () => {
    const refused = client(() => json(400, { title: "The duplicate key value is (rule:1)." }));
    expect(await replaceNotesLookup(refused.api, 71, body)).toEqual({ ok: false, kind: "http", status: 400, body: '{"title":"The duplicate key value is (rule:1)."}' });
    const lost = client(() => {
      throw new TypeError("connection lost");
    });
    expect(await replaceNotesLookup(lost.api, 71, body)).toEqual({ ok: false, kind: "network" });
    expect([refused.fake.calls.length, lost.fake.calls.length]).toEqual([1, 1]);
  });
});

describe("the places that send the PUT", () => {
  const files = import.meta.glob<string>(["../**/*.{ts,tsx}", "!../**/*.test.{ts,tsx}"], { query: "?raw", import: "default", eager: true });
  const withText = (text: RegExp) => Object.keys(files).filter((file) => text.test(files[file])).sort();

  it("are one client function, and only the save of a note uses it", () => {
    expect(withText(/\.put\(/)).toEqual(["./data-lookups.ts"]);
    expect(withText(/\breplaceNotesLookup\b/)).toEqual(["../ui/notes/save-note.ts", "./data-lookups.ts"]);
  });
});
