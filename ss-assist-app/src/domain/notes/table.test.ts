import { describe, expect, it } from "vitest";
import { fitsVarChar } from "../varchar";
import { itemKey, NOTE_LIMIT, type Note } from "./note";
import { isNotesLookupName, NOTES_COLUMNS, noteFit, noteIssueText, notesLookupName, notesTable, readNotes, sameNotes, type NotesTable } from "./table";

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
          text = [...text].map((letter) => (fitsVarChar(letter) ? letter : "?")).join("");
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

describe("isNotesLookupName", () => {
  it.each([["Assist notes - scheme 1"], ["Assist notes - scheme 40001"], [notesLookupName(55)]])("is true for %s", (name) => expect(isNotesLookupName(name)).toBe(true));
  it.each([["Assist notes - scheme"], ["Assist notes - scheme 0"], ["Assist notes - scheme 41 old"], ["Notes - scheme 41"], ["Postcodes"], [""]])("is false for %j", (name) => expect(isNotesLookupName(name)).toBe(false));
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

  it.each(["Pr\u20ac", "R\u2019s"])("keeps the note of the question %s", (id) => {
    const note = makeNote({ item: { kind: "question", id } });
    expect(roundTrip([note])).toEqual([note]);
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
    expect(notesTable(notes)).toEqual({ ok: false, issues: [{ kind: "same-key", key: "question:roofage", other: "question:RoofAge" }] });
  });

  it("names the letter of a key and the column of a broken character", () => {
    expect(notesTable([makeNote({ item: { kind: "question", id: "Caf\u0113" } })])).toEqual({ ok: false, issues: [{ kind: "bad-letter", key: "question:Caf\u0113", letter: "\u0113" }] });
    for (const [field, column] of [["text", "Note"], ["name", "Name"], ["author", "Author"]] as const) {
      expect(notesTable([makeNote({ [field]: "a\udfe0" })])).toEqual({ ok: false, issues: [{ kind: "broken-character", key: "rule:1234", column }] });
    }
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

  const changed = (position: number, change: object) => NOTES_COLUMNS.map((column) => (column.position === position ? { ...column, ...change } : column));
  it.each([
    ["a column less", NOTES_COLUMNS.slice(0, 8), 'Column 9 is missing. It must be "Date".'],
    ["a column more", [...NOTES_COLUMNS, { position: 10, name: "Version", dataType: "NVarChar" }], 'Column 10, "Version", is not a column of the notes table.'],
    ["another name", changed(4, { name: "Text" }), 'Column 4 has the name "Text". It must be "Note".'],
    ["another type", changed(4, { dataType: "VarChar" }), 'Column 4, "Note", has the type "VarChar". It must be "NVarChar".'],
    ["a type that is not text", changed(4, { dataType: null }), 'Column 4, "Note", has the type "". It must be "NVarChar".'],
    ["another order", [...NOTES_COLUMNS].reverse(), 'The column "Item" has the position 9. It must have the position 1.'],
    ["another position", changed(4, { position: 12 }), 'The column "Note" has the position 12. It must have the position 4.'],
    ["a swap of two columns with their positions", NOTES_COLUMNS.map((column) => (column.position === 4 ? { ...NOTES_COLUMNS[8], position: 14 } : column.position === 9 ? { ...NOTES_COLUMNS[3], position: 19 } : column)), 'The column "Note" has the position 19. It must have the position 4.'],
    ["an extra column with its own position", [...NOTES_COLUMNS, { position: 12, name: "Version", dataType: "NVarChar" }], 'Column 12, "Version", is not a column of the notes table.'],
    ["no columns", null, 'Column 1 is missing. It must be "Item".'],
  ])("refuses %s and names the first column that differs", (_, columns, text) => {
    const [issue, ...others] = issuesOf({ columns, rows: good().rows });
    expect(others).toEqual([]);
    expect(noteIssueText(issue)).toBe(`${text} Correct the columns of the lookup in SchemeServe, then load the notes again.`);
  });

  it("uses the order of the list when a column has no position", () => {
    const columns = NOTES_COLUMNS.map(({ name, dataType }) => ({ name, dataType }));
    expect(readNotes({ columns, rows: good().rows }).ok).toBe(true);
  });

  it("takes a type name in any case, as Core does", () => {
    const columns = NOTES_COLUMNS.map((column) => ({ ...column, dataType: column.dataType.toLowerCase() }));
    expect(readNotes({ columns, rows: good().rows }).ok).toBe(true);
  });

  it.each([
    ["an unknown kind in the key", 0, "option:3", { kind: "bad-key", row: 2, key: "option:3" }],
    ["an unknown kind", 1, "Option", { kind: "bad-kind", row: 2, key: "rule:1235" }],
    ["a kind that is not the kind of the key", 1, "Question", { kind: "bad-kind", row: 2, key: "rule:1235" }],
    ["a duplicate key", 0, "rule:1234", { kind: "duplicate", row: 2, key: "rule:1234" }],
    ["a date that Core changed", 8, "24/12/2026 10:15:30", { kind: "bad-date", row: 2, key: "rule:1235" }],
    ["a key that is not text", 0, 12, { kind: "not-text", row: 2, column: "Item" }],
    ["a missing first part of a note", 3, null, undefined],
    ["a later part with no earlier part", 5, "part 3", { kind: "gap", row: 2, key: "rule:1235", column: "Note 2" }],
    ["a cell that is not text", 3, 12, { kind: "not-text", row: 2, key: "rule:1235", column: "Note" }],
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
    expect(issuesOf({ columns: NOTES_COLUMNS, rows: [{ rowNumber: 1, items: ["rule:1"] }] })).toEqual([{ kind: "cell-count", row: 1, key: "rule:1", cells: 1 }]);
    expect(issuesOf({ columns: NOTES_COLUMNS, rows: ["x"] })).toEqual([{ kind: "cell-count", row: 1, cells: 0 }]);
    expect(issuesOf({ columns: NOTES_COLUMNS, rows: null })).toEqual([{ kind: "no-rows" }]);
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

  const next = "Correct the row in the lookup in SchemeServe, then load the notes again.";
  it.each([
    [{ kind: "duplicate", row: 2, key: "rule:1234" }, `Row 2, "rule:1234": Another row has the same item. ${next}`],
    [{ kind: "gap", row: 2, key: "rule:1", column: "Note 2" }, `Row 2, "rule:1": The column "Note 2" is empty, but a later part of the note has text. ${next}`],
    [{ kind: "cell-count", row: 3, key: "rule:1", cells: 8 }, `Row 3, "rule:1": The row has 8 cells. It must have 9. ${next}`],
    [{ kind: "not-text", row: 3, column: "Item" }, `Row 3: The cell in the column "Item" is not text. ${next}`],
    [{ kind: "bad-key", row: 1, key: "option:3" }, `Row 1, "option:3": The item does not have a known kind and a valid id. ${next}`],
    [{ kind: "bad-kind", row: 1, key: "rule:1" }, `Row 1, "rule:1": The Kind column does not agree with the item. ${next}`],
    [{ kind: "bad-date", row: 1, key: "rule:1" }, `Row 1, "rule:1": The date does not have the form "2026-12-24T10:15Z". ${next}`],
    [{ kind: "no-rows" }, "SchemeServe sent no list of rows. Load the notes again."],
    [{ kind: "too-long", key: "rule:9", length: 16001 }, '"rule:9": The note has 16,001 characters. The limit is 16,000. Make the note shorter.'],
    [{ kind: "bad-letter", key: "question:Caf\u0113", letter: "\u0113" }, '"question:Caf\u0113": A lookup of SchemeServe cannot hold the character "\u0113" (U+0113) in the key of a note. Change the system id or the page id.'],
    [{ kind: "same-key", key: "question:a", other: "question:A" }, '"question:a": This key and "question:A" differ only in case. SchemeServe sees them as one key, so only one of them can have a note. Load the scheme again. If it has both ids, change one of them.'],
    [{ kind: "same-key", key: "question:A ", other: "question:A" }, '"question:A ": This key and "question:A" differ only in spaces at the end. SchemeServe sees them as one key, so only one of them can have a note. Load the scheme again. If it has both ids, change one of them.'],
    [{ kind: "same-key", key: "question:a ", other: "question:A" }, '"question:a ": This key and "question:A" differ only in case and in spaces at the end. SchemeServe sees them as one key, so only one of them can have a note. Load the scheme again. If it has both ids, change one of them.'],
    [{ kind: "broken-character", key: "rule:1", column: "Author" }, '"rule:1": The Author text has a broken character. Remove the character.'],
  ] as const)("gives a text for %j", (issue, text) => expect(noteIssueText(issue)).toBe(text));

  it("shows at most 80 characters of a value from the lookup", () => {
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
