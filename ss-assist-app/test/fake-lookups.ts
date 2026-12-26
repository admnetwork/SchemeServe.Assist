import { fitsVarChar } from "../src/domain/varchar";
import { json, type FetchHandler } from "./fake-fetch";

// A fake of the lookup service of Core, in memory, for the notes (slice 13 Task 27). It does what the code of Core does
// at 8274e3ec7. DL is SchemeServe.DataLookupsApi. Nobody has proved PUT on a real Core, so a pass here is not that proof.
// - PUT replaces every row and column (DL/BLL/DataLookupService.cs:150-169).
// - A row with fewer cells than columns goes away with no error (DL/DAL/DataLookupDb.cs:355-365). A row with more cells
//   becomes a row with one cell, because Core puts the list of cells in a new list as one item (:363). The cell is then
//   the name of the list type, and the other cells are null. This comes from the code, and nobody ran it.
// - Two keys that differ only in case, or in spaces at the end, give 400 before the drop of the old table (:412-437).
// The fake has no file of the lookup. Core writes that file before the table, so a refused save changes it
// (DL/DAL/DataLookupData.cs:66-70). A test can only check that nothing asks for it.
// - A cell that is only an ISO date and time, or only a /Date()/ text, comes back as a date.
// - A user who is not a master user cannot create (BaseApi/Controllers/CrudController.cs:158-161), and gets 403 for each
//   lookup of the account (DataLookupsController.cs:65-73).

export type FakeColumn = { position: number; name: string; dataType: string };
export type FakeLookup = { id: number; displayName: string; organiseDirectory: string | null; columns: FakeColumn[]; rows: (string | null)[][] };
type Body = { displayName: string; organiseDirectory: string | null; columns: FakeColumn[]; rows: { rowNumber: number; items: (string | null)[] }[] };

// What a test does to one write. apply runs the write and gives the answer of Core.
export type OnWrite = (apply: () => Response, lookups: FakeLookup[]) => Response;

export type FakeLookups = {
  handler: FetchHandler;
  lookups: FakeLookup[];
  // The method and the path of each request, in order.
  sent: string[];
  // The body of each write.
  bodies: Body[];
};

// ToString() of a .NET List<object>.
const LIST_NAME = "System.Collections.Generic.List`1[System.Object]";

function throughCell(cell: string | null, isKey: boolean): string | null {
  if (cell === null) return null;
  if (/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/.test(cell) && cell.length <= 40 && !Number.isNaN(Date.parse(cell))) return "24/12/2026 10:15:30";
  if (/^\/Date\(-?\d+\)\/$/.test(cell)) return "01/01/1970 00:00:00";
  return isKey ? [...cell].map((letter) => (fitsVarChar(letter) ? letter : "?")).join("") : cell;
}

export function fakeLookups(start: FakeLookup[] = [], options: { master?: boolean; onWrite?: OnWrite; onRead?: (path: string, count: number) => Response | undefined } = {}): FakeLookups {
  const lookups = start;
  const sent: string[] = [];
  const bodies: Body[] = [];
  const master = options.master ?? true;
  let reads = 0;

  const record = (lookup: FakeLookup, skip = 0, size = 250_000) => ({
    dataLookupId: lookup.id,
    displayName: lookup.displayName,
    organiseDirectory: lookup.organiseDirectory,
    columns: lookup.columns,
    // The order of the rows is not defined. The fake turns it round.
    rows: [...lookup.rows].reverse().slice(skip, skip + size).map((items, index) => ({ rowNumber: skip + index + 1, items })),
    // Core leaves out a count of 0 (DL/Models/DataLookup.cs:76-77).
    ...(lookup.rows.length === 0 ? {} : { rowCount: lookup.rows.length }),
  });

  const refuse = (title: string) => json(400, { title, status: 400 });
  const keep = (lookup: FakeLookup, body: Body): Response => {
    lookup.displayName = body.displayName;
    lookup.organiseDirectory = body.organiseDirectory ?? lookup.organiseDirectory;
    const width = body.columns.length;
    const rows = body.rows
      .filter(({ items }) => items.length >= width)
      .map(({ items }) => (items.length > width ? body.columns.map((_, index) => (index === 0 ? LIST_NAME : null)) : items.map((cell, index) => throughCell(cell, index === 0))));
    const keys = new Set<string>();
    for (const [key] of rows) {
      const fold = String(key).toLowerCase().trimEnd();
      if (keys.has(fold)) return refuse(`The duplicate key value is (${key}).`);
      keys.add(fold);
    }
    lookup.columns = body.columns;
    lookup.rows = rows;
    return json(200, record(lookup));
  };

  const handler: FetchHandler = (url, init) => {
    const { pathname, searchParams } = new URL(url);
    const method = init.method ?? "GET";
    sent.push(`${method} ${pathname}`);
    const id = Number(/^\/datalookups\/(\d+)$/.exec(pathname)?.[1]);
    const lookup = lookups.find((item) => item.id === id);
    if (method === "GET") {
      reads += 1;
      const given = options.onRead?.(pathname, reads);
      if (given !== undefined) return given;
      if (pathname === "/datalookups/") {
        const found = lookups.filter((item) => item.displayName.toLowerCase().includes((searchParams.get("search") ?? "").toLowerCase())).sort((a, b) => a.id - b.id);
        if (!master && found.length > 0) return json(403, {});
        return json(200, { totalItemCount: found.length, items: found.map((item) => ({ dataLookupId: item.id, displayName: item.displayName })) });
      }
      if (lookup === undefined) return json(404, {});
      return master ? json(200, record(lookup, Number(searchParams.get("Skip")), Number(searchParams.get("Size")))) : json(403, {});
    }
    const body = JSON.parse(String(init.body)) as Body;
    bodies.push(body);
    const apply = (): Response => {
      if (method === "PUT") return lookup === undefined ? json(404, {}) : keep(lookup, body);
      if (!master) return new Response('"Auth to create DataLookup forbidden"', { status: 403 });
      const made: FakeLookup = { id: Math.max(70, ...lookups.map((item) => item.id)) + 1, displayName: "", organiseDirectory: null, columns: [], rows: [] };
      lookups.push(made);
      return keep(made, body);
    };
    return options.onWrite === undefined ? apply() : options.onWrite(apply, lookups);
  };
  return { handler, lookups, sent, bodies };
}
