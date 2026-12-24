import { describe, expect, it } from "vitest";
import { itemKey, NOTE_LIMIT, type Note } from "./note";
import { NOTES_COLUMNS, noteFit, noteIssueText, notesLookupName, notesTable, readNotes, sameNotes, type NotesTable } from "./table";

// All data here is made up.
function makeNote(overrides: Partial<Note> = {}): Note {
  return { item: { kind: "rule", id: "1234" }, name: "Refer a thatched roof", text: "The insurer asks to see these.", author: "test.author", savedAt: "2026-12-24T10:15Z", ...overrides };
}

function tableOf(notes: readonly Note[]): NotesTable {
  const result = notesTable(notes);
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.table;
}

// What Core does to a table between PUT /datalookups/{id} and GET /datalookups/{id}. DL is SchemeServe.DataLookupsApi.
// A run of Newtonsoft.Json 13.0.3 and a .NET DataTable gave the date results.
function throughCore(table: NotesTable): NotesTable {
  const sent = JSON.parse(JSON.stringify(table)) as NotesTable;
  const keys = new Set<string>();
  const rows = sent.rows
    // Core drops a row with fewer items than columns, with no error (DL/DAL/DataLookupDb.cs:355-365).
    .filter((row) => row.items.length >= sent.columns.length)
    .map((row) =>
      row.items.map((cell, index) => {
        let text = cell;
        // The JSON read turns a text that is an ISO date and time, or a /Date()/ text, into a date.
        if (/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/.test(text) && text.length >= 19 && text.length <= 40 && !Number.isNaN(Date.parse(text))) text = "24/12/2026 10:15:30";
        if (/^\/Date\(-?\d+([+-]\d{4})?\)\/$/.test(text)) text = "14/11/2023 22:13:20";
        if (index === 0) {
          text = text.replace(/[^\u0000-\u00ff]/g, "?");
          const key = text.toLowerCase().trimEnd();
          if (text.length > 900 || keys.has(key)) throw new Error("400");
          keys.add(key);
        } else if (text.length > 4000) throw new Error("500");
        // The reply is UTF-8, so half of a surrogate pair is lost.
        return new TextDecoder().decode(new TextEncoder().encode(text));
      }),
    )
    // The order of the rows is not defined (DL/DAL/DataLookupDb.cs:158-161).
    .reverse()
    .map((items, index) => ({ rowNumber: index + 1, items }));
  return { columns: sent.columns, rows };
}

function roundTrip(notes: readonly Note[]): Note[] {
  const read = readNotes(throughCore(tableOf(notes)));
  if (!read.ok) throw new Error(JSON.stringify(read.issues));
  return read.notes;
}

const textBack = (text: string) => roundTrip([makeNote({ text })])[0].text;

describe("the shape of the table", () => {
  it("has the name and the columns of the spec", () => {
    expect(notesLookupName(410)).toBe("Assist notes - scheme 410");
    expect(NOTES_COLUMNS).toEqual([
      { position: 1, name: "Item", dataType: "VarChar" },
      ...["Kind", "Name", "Note", "Note 2", "Note 3", "Note 4", "Author", "Date"].map((name, index) => ({ position: index + 2, name, dataType: "NVarChar" })),
    ]);
  });

  it("gives one row for each item, in the order of the keys", () => {
    const question = makeNote({ item: { kind: "question", id: "RoofAge" }, name: "Age of the roof", text: "- old\n- older" });
    expect(tableOf([makeNote(), question]).rows).toEqual([
      { rowNumber: 1, items: ["question:RoofAge", "Question", "Age of the roof", "'- old\n- older", "", "", "", "test.author", "2026-12-24T10:15Z"] },
      { rowNumber: 2, items: ["rule:1234", "Rule", "Refer a thatched roof", "The insurer asks to see these.", "", "", "", "test.author", "2026-12-24T10:15Z"] },
    ]);
  });

  it("continues a long text in the next column", () => {
    const [row] = tableOf([makeNote({ text: "a".repeat(4000) + "b" })]).rows;
    expect(row.items.slice(3, 7)).toEqual(["a".repeat(4000), "b", "", ""]);
  });
});

describe("the round trip through Core", () => {
  it("keeps an empty table", () => expect(roundTrip([])).toEqual([]));

  it.each([
    ["line ends", "one\r\ntwo\nthree\rfour\n\n"],
    ["spaces at the ends", "  text \t "],
    ["quotes and commas", "\"a\", 'b', \"\"c\"\""],
    ["letters outside ASCII", "caf\u00e9 \u4e2d\u6587 \u0639 \ud83c\udfe0 e\u0301"],
    ["an empty text", ""],
    ["a formula", "=1+1"],
    ["a list", "- one\n- two"],
    ["a formula after an apostrophe", "''=1+1"],
    ["a formula after spaces", " \t=1+1"],
    ["an apostrophe", "'Thatched' means straw"],
    ["only an ISO time", "2026-12-24T10:15:30Z"],
    ["only an ISO time after an apostrophe", "'2026-12-24T10:15:30Z"],
    ["only a JSON date", "/Date(1700000000000)/"],
    ["an ISO time in the second column", `${"a".repeat(4000)}2026-12-24T10:15:30Z`],
    ["a pair of code units at the edge of a column", `${"a".repeat(3999)}\ud83c\udfe0b`],
    ["a formula character at the start of the second column", `${"a".repeat(4000)}=b`],
  ])("keeps %s", (_, text) => expect(textBack(text)).toBe(text));

  it("keeps a text of 16,000 characters with line ends, quotes, and other letters", () => {
    const text = "\"\u00e9\u4e2d'\r\nabcdef,;".repeat(2000).slice(0, NOTE_LIMIT);
    expect(text).toHaveLength(16000);
    expect(textBack(text)).toBe(text);
  });

  it("protects the name and the author too", () => {
    const note = makeNote({ name: "=1+1", author: "@test" });
    expect(tableOf([note]).rows[0].items[2]).toBe("'=1+1");
    expect(roundTrip([note])).toEqual([note]);
  });

  it("keeps generated notes", () => {
    // A fixed seed, so a failure repeats.
    let seed = 26;
    const next = (limit: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return Math.floor((seed / 2 ** 32) * limit);
    };
    const parts = ["=", "+", "-", "@", "'", "''", "\"", ",", "\r\n", "\n", "\r", "\t", " ", "\u00a0", "\ud83c\udfe0", "\u00e9", "\u4e2d", "e\u0301", "a", "word ", "2026-12-24T10:15:30Z", "/Date(1)/", "\u2028", "\\", "</", "x".repeat(997), "y".repeat(3998)];
    const text = (limit: number) => {
      let made = "";
      for (let count = next(12); count > 0; count -= 1) made += parts[next(parts.length)];
      return made.length > limit ? "" : made;
    };
    for (let run = 0; run < 400; run += 1) {
      const notes = Array.from({ length: next(5) }, (_, index) =>
        makeNote({ item: { kind: "rule", id: String(index + 1) }, name: text(3999), text: text(NOTE_LIMIT - 8), author: text(3999) }),
      );
      expect(sameNotes(roundTrip(notes), notes)).toBe(true);
    }
  });
});

describe("a text that the table cannot hold", () => {
  it("refuses 16,001 characters and never cuts", () => {
    const text = "a".repeat(16001);
    expect(noteFit(text)).toEqual({ ok: false, kind: "too-long", length: 16001 });
    expect(notesTable([makeNote(), makeNote({ item: { kind: "rule", id: "9" }, text })])).toEqual({ ok: false, issues: [{ kind: "too-long", key: "rule:9", length: 16001 }] });
  });

  it("refuses a text of 16,000 characters that needs a mark, and says how much is over", () => {
    expect(noteFit(`-${"a".repeat(15999)}`)).toEqual({ ok: false, kind: "no-room", over: 1 });
    expect(noteFit(`-${"a".repeat(15998)}`)).toEqual({ ok: true });
  });

  it("refuses half of a surrogate pair", () => {
    expect(noteFit("a\ud83c")).toEqual({ ok: false, kind: "broken-character" });
  });

  it("refuses a name or an author over 4,000 characters", () => {
    expect(notesTable([makeNote({ name: "a".repeat(4001) })])).toEqual({ ok: false, issues: [{ kind: "cell-too-long", key: "rule:1234", column: "Name" }] });
    expect(notesTable([makeNote({ author: `=${"a".repeat(3999)}` })])).toEqual({ ok: false, issues: [{ kind: "cell-too-long", key: "rule:1234", column: "Author" }] });
  });

  it("refuses two keys that differ only in case, because Core sees one key", () => {
    const notes = ["RoofAge", "roofage"].map((id) => makeNote({ item: { kind: "question", id } }));
    expect(notesTable(notes)).toEqual({ ok: false, issues: [{ kind: "duplicate", key: "question:roofage" }] });
  });

  it("refuses an id or a time that a read would refuse", () => {
    expect(notesTable([makeNote({ item: { kind: "rule", id: "x" } })])).toEqual({ ok: false, issues: [{ kind: "bad-key", key: "rule:x" }] });
    expect(notesTable([makeNote({ savedAt: "2026-12-24T10:15:30Z" })])).toEqual({ ok: false, issues: [{ kind: "bad-date", key: "rule:1234" }] });
  });
});

describe("a strict read", () => {
  const good = () => tableOf([makeNote(), makeNote({ item: { kind: "rule", id: "1235" } })]);
  // The table with one cell of its second row changed.
  const withCell = (index: number, value: unknown) => {
    const table = good();
    return { columns: table.columns, rows: [table.rows[0], { rowNumber: 2, items: table.rows[1].items.map((cell, at) => (at === index ? value : cell)) }] };
  };
  const issuesOf = (table: { columns: unknown; rows: unknown }) => {
    const read = readNotes(table);
    expect(read).not.toHaveProperty("notes");
    return read.ok ? [] : read.issues;
  };

  it.each([
    ["a column less", NOTES_COLUMNS.slice(0, 8)],
    ["a column more", [...NOTES_COLUMNS, { position: 10, name: "Version", dataType: "NVarChar" }]],
    ["another name", NOTES_COLUMNS.map((column) => (column.position === 4 ? { ...column, name: "Text" } : column))],
    ["another type", NOTES_COLUMNS.map((column) => (column.position === 4 ? { ...column, dataType: "VarChar" } : column))],
    ["another order", [...NOTES_COLUMNS].reverse()],
    ["no columns", null],
  ])("refuses %s", (_, columns) => expect(issuesOf({ columns, rows: good().rows })).toEqual([{ kind: "columns" }]));

  it.each([
    ["an unknown kind in the key", 0, "option:3", { kind: "bad-key", row: 2, key: "option:3" }],
    ["an unknown kind", 1, "Option", { kind: "bad-kind", row: 2, key: "rule:1235" }],
    ["a kind that is not the kind of the key", 1, "Question", { kind: "bad-kind", row: 2, key: "rule:1235" }],
    ["a duplicate key", 0, "rule:1234", { kind: "duplicate", row: 2, key: "rule:1234" }],
    ["a date that Core changed", 8, "24/12/2026 10:15:30", { kind: "bad-date", row: 2, key: "rule:1235" }],
    ["a missing first part of a note", 3, null, undefined],
    ["a later part with no earlier part", 5, "part 3", { kind: "gap", row: 2, key: "rule:1235" }],
    ["a cell that is not text", 3, 12, { kind: "bad-row", row: 2 }],
    ["no key", 0, null, { kind: "bad-key", row: 2, key: "" }],
  ])("checks %s", (_, index, value, issue) => {
    if (issue === undefined) expect(readNotes(withCell(index as number, value)).ok).toBe(true);
    else expect(issuesOf(withCell(index as number, value))).toEqual([issue]);
  });

  it("sees two keys that differ only in case or in spaces at the end as one key", () => {
    const table = tableOf([makeNote({ item: { kind: "question", id: "A" } }), makeNote({ item: { kind: "question", id: "B" } })]);
    const rows = [table.rows[0], { rowNumber: 2, items: ["question:a ", ...table.rows[1].items.slice(1)] }];
    expect(issuesOf({ columns: table.columns, rows })).toEqual([{ kind: "duplicate", row: 2, key: "question:a " }]);
  });

  it("refuses a row with too few items, and rows that are not a list", () => {
    expect(issuesOf({ columns: NOTES_COLUMNS, rows: [{ rowNumber: 1, items: ["rule:1"] }] })).toEqual([{ kind: "bad-row", row: 1 }]);
    expect(issuesOf({ columns: NOTES_COLUMNS, rows: null })).toEqual([{ kind: "bad-row", row: 1 }]);
  });

  it("names every bad row", () => {
    const { columns, rows } = good();
    const bad = rows.map(({ rowNumber, items }) => ({ rowNumber, items: [items[0], "?", ...items.slice(2)] }));
    expect(issuesOf({ columns, rows: bad })).toEqual([1234, 1235].map((id, index) => ({ kind: "bad-kind", row: index + 1, key: `rule:${id}` })));
  });

  it("reads null as an empty cell, and keeps a text that a person typed", () => {
    const read = readNotes(withCell(3, "=typed by a person"));
    expect(read.ok && read.notes[1].text).toBe("=typed by a person");
    const empty = readNotes(withCell(4, null));
    expect(empty.ok && empty.notes[1].text).toBe(makeNote().text);
  });

  it("gives a text for each issue, with the row and at most 80 characters of the key", () => {
    expect(noteIssueText({ kind: "duplicate", row: 2, key: "rule:1234" })).toBe('Row 2, "rule:1234": Another row has the same item.');
    expect(noteIssueText({ kind: "too-long", key: "rule:9", length: 16001 })).toBe('"rule:9": The note has 16,001 characters. The limit is 16,000.');
    expect(noteIssueText({ kind: "bad-key", row: 1, key: "x".repeat(200) })).toContain(`"${"x".repeat(80)}..."`);
  });
});

describe("sameNotes", () => {
  it("ignores the order, and sees a change of one field", () => {
    const a = makeNote();
    const b = makeNote({ item: { kind: "scheme", id: "410" } });
    expect(sameNotes([a, b], [b, a])).toBe(true);
    expect(sameNotes([a], [a, b])).toBe(false);
    for (const change of [{ name: "x" }, { text: "x" }, { author: "x" }, { savedAt: "2026-12-24T10:16Z" }]) expect(sameNotes([a], [{ ...a, ...change }])).toBe(false);
    expect(itemKey(a.item)).toBe("rule:1234");
  });
});
