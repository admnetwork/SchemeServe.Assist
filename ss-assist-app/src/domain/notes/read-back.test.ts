import { describe, expect, it } from "vitest";
import type { Note } from "./note";
import { differenceText, notesCsv, notesFileName, sameRows, tableDifferences } from "./read-back";
import { NOTES_COLUMNS, notesTable, type NotesTable } from "./table";

// All data here is made up.
function makeNote(overrides: Partial<Note> = {}): Note {
  return { item: { kind: "rule", id: "1234" }, name: "Refer a thatched roof", text: "The insurer asks to see these.", author: "test.author", savedAt: "2026-12-24T10:15Z", ...overrides };
}

function tableOf(...notes: Note[]): NotesTable {
  const result = notesTable(notes);
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.table;
}

const other = makeNote({ item: { kind: "question", id: "RoofAge" }, text: "Old roofs leak." });
const wanted = tableOf(makeNote(), other);

// The table with one cell of one row changed.
function withCell(key: string, column: string, value: unknown) {
  const at = NOTES_COLUMNS.findIndex(({ name }) => name === column);
  return { columns: wanted.columns, rows: wanted.rows.map((row) => (row.items[0] === key ? { ...row, items: row.items.map((cell, index) => (index === at ? value : cell)) } : row)) };
}

describe("tableDifferences", () => {
  it("finds none in the same table, in another order of the rows", () => {
    expect(tableDifferences(wanted, { columns: wanted.columns, rows: [...wanted.rows].reverse() })).toEqual([]);
  });

  it("reads null as an empty cell, as readNotes does", () => {
    expect(tableDifferences(wanted, withCell("rule:1234", "Note 2", null))).toEqual([]);
  });

  it.each(NOTES_COLUMNS.slice(1).map(({ name }) => name))("finds a change in the column %s of a row that the save did not change", (column) => {
    const [difference, ...more] = tableDifferences(wanted, withCell("question:RoofAge", column, "changed"));
    expect(more).toEqual([]);
    expect(difference).toMatchObject({ kind: "cell", row: "question:RoofAge", column, found: "changed" });
    expect(differenceText(difference)).toContain(`Row "question:RoofAge", column "${column}"`);
  });

  it.each([
    ["a line end", "one\r\ntwo", "one\ntwo", 4],
    ["spaces at the end", "text  ", "text", 5],
    ["a longer text", "text", "text ", 5],
  ])("gives the place of the first character that differs: %s", (_, sent, found, at) => {
    const table = tableOf(makeNote({ text: sent }));
    const rows = [{ rowNumber: 1, items: table.rows[0].items.map((cell, index) => (index === 3 ? found : cell)) }];
    const [difference] = tableDifferences(table, { columns: table.columns, rows });
    expect(difference).toEqual({ kind: "cell", row: "rule:1234", column: "Note", wanted: sent, found, at });
    expect(differenceText(difference)).toContain(`from character ${at}`);
  });

  it("shows the two texts where they differ, with the line ends as text", () => {
    const table = tableOf(makeNote({ text: "one\r\ntwo" }));
    const rows = [{ rowNumber: 1, items: table.rows[0].items.map((cell, index) => (index === 3 ? "one\ntwo" : cell)) }];
    expect(differenceText(tableDifferences(table, { columns: table.columns, rows })[0])).toBe(
      'Row "rule:1234", column "Note": the text differs from character 4. Assist sent "\\r\\ntwo" there (8 characters in the cell). SchemeServe has "\\ntwo" there (7 characters in the cell).',
    );
  });

  it("names a row that is missing, a row that is new, a row that came twice, and a row with too few cells", () => {
    const [question, rule] = wanted.rows;
    const extra = { rowNumber: 3, items: ["rule:9", ...rule.items.slice(1)] };
    const read = (rows: unknown[]) => tableDifferences(wanted, { columns: wanted.columns, rows }).map(differenceText);
    expect(read([question])).toEqual(['Row "rule:1234": SchemeServe does not have this row.']);
    expect(read([question, rule, extra])).toEqual(['Row "rule:9": SchemeServe has this row, but Assist did not send it.']);
    expect(read([question, rule, rule])).toEqual(['Row "rule:1234": SchemeServe has this row more than one time.']);
    expect(read([question, { rowNumber: 2, items: ["rule:1234"] }])).toEqual(['Row "rule:1234": the row has 1 cell. Assist sent 9.']);
  });

  it("sees a key in another case as another row", () => {
    const table = { columns: wanted.columns, rows: wanted.rows.map((row) => ({ ...row, items: [row.items[0].toLowerCase(), ...row.items.slice(1)] })) };
    expect(tableDifferences(wanted, table).map(({ kind }) => kind)).toEqual(["row-missing", "row-extra"]);
  });

  it("names a lookup that has no table, and a column that differs", () => {
    expect(tableDifferences(wanted, { columns: [], rows: [] }).map(differenceText)).toEqual(["The lookup has no columns and no rows. SchemeServe can have lost its table."]);
    const columns = wanted.columns.map((column) => (column.position === 4 ? { ...column, name: "Text" } : column));
    const [difference, ...more] = tableDifferences(wanted, { columns, rows: wanted.rows });
    expect(more).toEqual([]);
    expect(differenceText(difference)).toContain('Column 4 has the name "Text"');
  });

  it("names rows that are not a list", () => {
    expect(tableDifferences(wanted, { columns: wanted.columns, rows: null }).map(({ kind }) => kind)).toEqual(["row-missing", "row-missing"]);
  });
});

describe("sameRows", () => {
  it("ignores the order, the row numbers, and null, and sees a changed cell", () => {
    const turned = [...wanted.rows].reverse().map(({ items }, index) => ({ rowNumber: index + 1, items: items.map((cell) => (cell === "" ? null : cell)) }));
    expect(sameRows(wanted.rows, turned)).toBe(true);
    expect(sameRows(wanted.rows, wanted.rows.slice(1))).toBe(false);
    expect(sameRows(wanted.rows, withCell("rule:1234", "Author", "x").rows)).toBe(false);
  });
});

describe("notesCsv", () => {
  it("puts quotes around each cell, and doubles a quote in a cell", () => {
    const csv = notesCsv(tableOf(makeNote({ text: 'a "b", c\r\n=1+1' })));
    expect(csv).toBe(
      '"Item","Kind","Name","Note","Note 2","Note 3","Note 4","Author","Date"\r\n"rule:1234","Rule","Refer a thatched roof","a ""b"", c\r\n=1+1","","","","test.author","2026-12-24T10:15Z"\r\n',
    );
  });

  it("keeps the mark of a cell that Excel can run", () => {
    expect(notesCsv(tableOf(makeNote({ text: "=1+1" })))).toContain(`,"'=1+1",`);
  });

  it("has the scheme in the file name", () => expect(notesFileName(410)).toBe("assist-notes-scheme-410.csv"));
});
