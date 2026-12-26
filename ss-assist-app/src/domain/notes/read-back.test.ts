import { describe, expect, it } from "vitest";
import type { Note } from "./note";
import { differenceTexts, notesCsv, notesFileName, sameRows, tableDifferences } from "./read-back";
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
    expect(differenceTexts([difference], [])).toEqual([
      column.startsWith("Note") ? "The note on the question RoofAge has another text in SchemeServe." : "The note on the question RoofAge has another name, author, or date in SchemeServe.",
    ]);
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
  });

  it("gives one line for each note, with its name when the name is known", () => {
    const note = makeNote({ item: { kind: "rule", id: "1234" }, name: "Refer a thatched roof", text: "one" });
    const cell = (column: string) => ({ kind: "cell", row: "rule:1234", column, wanted: "a", found: "b", at: 1 }) as const;
    const name = 'the rule 1234, "Refer a thatched roof",';
    expect(differenceTexts([cell("Author"), cell("Note"), cell("Note 2"), { kind: "row-missing", row: "scheme:410" }], [note])).toEqual([
      `The note on ${name} has another text in SchemeServe.`,
      "The note on the scheme is missing in SchemeServe.",
    ]);
    expect(differenceTexts([{ kind: "row-missing", row: "nothing" }], [])).toEqual(['The note on the item "nothing" is missing in SchemeServe.']);
  });

  it("names a row that is missing, a row that is new, a row that came twice, and a row with too few cells", () => {
    const [question, rule] = wanted.rows;
    const extra = { rowNumber: 3, items: ["rule:9", ...rule.items.slice(1)] };
    const read = (rows: unknown[]) => differenceTexts(tableDifferences(wanted, { columns: wanted.columns, rows }), []);
    expect(read([question])).toEqual(["The note on the rule 1234 is missing in SchemeServe."]);
    expect(read([question, rule, extra])).toEqual(["SchemeServe has a note on the rule 9 that Assist did not send."]);
    expect(read([question, rule, rule])).toEqual(["SchemeServe has the note on the rule 1234 more than one time."]);
    expect(read([question, { rowNumber: 2, items: ["rule:1234"] }])).toEqual(["The note on the rule 1234 is not complete in SchemeServe."]);
  });

  it("sees a key in another case as another row", () => {
    const table = { columns: wanted.columns, rows: wanted.rows.map((row) => ({ ...row, items: [row.items[0].toLowerCase(), ...row.items.slice(1)] })) };
    expect(tableDifferences(wanted, table).map(({ kind }) => kind)).toEqual(["row-missing", "row-extra"]);
  });

  it("names a lookup that has no table, and a column that differs", () => {
    expect(differenceTexts(tableDifferences(wanted, { columns: [], rows: [] }), [])).toEqual(["SchemeServe has no notes of this scheme now. It can have lost them."]);
    const columns = wanted.columns.map((column) => (column.position === 4 ? { ...column, name: "Text" } : column));
    const [difference, ...more] = tableDifferences(wanted, { columns, rows: wanted.rows });
    expect(more).toEqual([]);
    expect(difference).toMatchObject({ kind: "columns" });
    expect(differenceTexts([difference], [])).toEqual(["The lookup of the notes has another form in SchemeServe, so Assist cannot read the notes there."]);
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
