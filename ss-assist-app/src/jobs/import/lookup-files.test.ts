import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import type { ManualLookup } from "../../domain/bundle/large-lookups";
import type { BundleRecord } from "../../domain/bundle/types";
import { LOOKUP_FILES_TEXT, lookupFilesZip, manualLookupLines } from "./lookup-files";

// Slice 19 Task 28: the files that the person uploads by hand. Synthetic data only.

// The columns are not in the order of their positions.
const COLUMNS = [
  { position: 1, name: "Label", dataType: "NVarChar" },
  { position: 0, name: "Code", dataType: "NVarChar" },
];
const lookup = (sourceId: number, name: string, rows: number, uses: string[] = []): ManualLookup => ({ key: `lookup:${sourceId}`, sourceId, name, targetId: 2000 + sourceId, rows, rowsNow: 0, bytes: 122 * 1024 * 1024, uses, columns: COLUMNS });
const record = (sourceId: number, items: unknown[][], part?: number): BundleRecord => ({
  unit: { kind: "lookup", sourceId, ...(part === undefined ? {} : { part, parts: 2 }) },
  sourceIds: [],
  body: { displayName: "x", columns: COLUMNS, rows: items.map((row, at) => ({ rowNumber: at + 1, items: row })) },
});
const read = async (zip: Blob) => Object.entries(unzipSync(new Uint8Array(await zip.arrayBuffer()))).map(([name, bytes]) => [name, new TextDecoder().decode(bytes)] as const);

const TOWNS = lookup(5, "Synth Towns / North", 3, ["Rule 42", "question Town"]);
const BANDS = lookup(8, "Synth Bands", 2);
// The second part comes first.
const RECORDS = [record(5, [["C3", "Gamma"]], 1), record(5, [["A1", "Alpha"], ["B2", null]], 0), record(8, [["D4", 'Zoë, "D"'], ["E5"]]), record(9, [["No", "No"]])];

describe("lookupFilesZip", () => {
  it("has one CSV file for each lookup, with the columns in position order and the rows of each part", async () => {
    const files = await read(await lookupFilesZip([TOWNS, BANDS], RECORDS, "dev"));
    expect(files.map(([name]) => name)).toEqual(["lookup-2005-synth-towns-north.csv", "lookup-2008-synth-bands.csv", "lookup-files.txt"]);
    expect(files[0][1]).toBe("Code,Label\r\nA1,Alpha\r\nB2,\r\nC3,Gamma\r\n");
    // Only a value that needs quotes has them.
    expect(files[1][1]).toBe('Code,Label\r\nD4,"Zoë, ""D"""\r\nE5\r\n');
  });

  it("has a list with the id, the expected row count, the uses, the checks, and how to upload", async () => {
    const list = (await read(await lookupFilesZip([TOWNS, BANDS], RECORDS, "dev"))).at(-1)![1];
    expect(list).toMatch(/^These 2 lookups need a manual upload\r\n/);
    expect(list).toContain("  Id on dev: 2005\r\n  Rows on dev: 0. Expected row count: 3.\r\n  Used by Rule 42, question Town.\r\n");
    expect(list).toContain("The lookups are on dev already. Add the rows to them. Do not add new lookups.");
    expect(list).toContain("Upload one file at a time.");
    expect(list).toContain("For a large file, the SchemeServe page can time out or show an error page, such as 520. The upload can still be in progress. Do not upload the file again because of that page. Wait some minutes, then reload the lookup. Use the row count to see if the upload worked.");
    expect(list).toContain("The right row count does not prove the values. Look at some rows too.");
    const [towns, bands] = [list.slice(list.indexOf("lookup-2005"), list.indexOf("lookup-2008")), list.slice(list.indexOf("lookup-2008"))];
    expect(towns).not.toContain("Check:");
    expect(bands).toContain("  Check: 1 value has quotes");
    expect(bands).toContain("  Check: 1 row has fewer values than columns.");
  });

  it("gives no zip when the bundle does not have each row", async () => {
    await expect(lookupFilesZip([{ ...TOWNS, rows: 4 }], RECORDS, "dev")).rejects.toThrow();
  });
});

describe("A table with one column", () => {
  const one = { ...lookup(5, "Synth One", 3), columns: [{ position: 0, name: "Code", dataType: "NVarChar" }] };

  it("has quotes for an empty value, because an upload can skip a blank line, and the list says so", async () => {
    const files = await read(await lookupFilesZip([one], [record(5, [["A1"], [""], [null]])], "dev"));
    expect(files[0][1]).toBe('Code\r\nA1\r\n""\r\n""\r\n');
    expect(files[1][1]).toContain("  Check: 2 rows have only an empty value. The file has \"\" for each one, because SchemeServe can skip a blank line.");
    expect(files[1][1]).not.toContain("because of a comma");
  });
});

describe("The words for what is on the target", () => {
  const partly = { ...TOWNS, rowsNow: 1 };
  const unknown = { ...TOWNS, rowsNow: undefined };

  it("never say that a lookup with rows is empty", () => {
    expect(LOOKUP_FILES_TEXT.counts(partly, "dev")).toBe("Rows on dev: 1. Expected row count: 3.");
    expect(manualLookupLines([partly], "dev").join("\n")).not.toMatch(/created it empty|, empty/);
    expect(LOOKUP_FILES_TEXT.steps([partly], "dev").join()).toContain("has some of its rows");
    expect(LOOKUP_FILES_TEXT.steps([TOWNS], "dev").join()).not.toContain("has some of its rows");
  });

  it("say that the count is not known, and do not claim that an upload is necessary", () => {
    expect(LOOKUP_FILES_TEXT.counts(unknown, "dev")).toBe("Assist does not know the row count on dev. Expected row count: 3.");
    expect(LOOKUP_FILES_TEXT.title([unknown])).toBe("Check if this lookup needs a manual upload");
    expect(LOOKUP_FILES_TEXT.title([TOWNS, unknown])).toBe("Check if these 2 lookups need a manual upload");
  });

  it("name the batches to load for a lookup that is not loaded, and give no file for it", async () => {
    const away = { ...BANDS, rows: undefined, bytes: 0, uses: [], notLoaded: ["lookups-1.json", "lookups-2.json"] };
    const line = manualLookupLines([away], "dev").at(-1);
    expect(line).toContain("Synth Bands (id 2008 on dev). Rows on dev: 0. To get its CSV file, load lookups-1.json and lookups-2.json too, and map the bundle again.");
    expect(line).not.toContain("No unit");
    expect((await read(await lookupFilesZip([TOWNS, away], RECORDS, "dev"))).map(([name]) => name)).toEqual(["lookup-2005-synth-towns-north.csv", "lookup-files.txt"]);
  });
});

describe("manualLookupLines", () => {
  it("has the same steps and each lookup with its id, rows, and uses", () => {
    const text = manualLookupLines([TOWNS], "dev").join("\n");
    expect(text).toMatch(/^## This lookup needs a manual upload\n/);
    expect(text).toContain("prices and rule results that use it can be wrong, with no error");
    expect(text).toContain("Upload one file at a time.");
    expect(text).toContain("- Synth Towns / North (id 2005 on dev; 3 rows, 122.0 MB). Rows on dev: 0. Expected row count: 3. Used by Rule 42, question Town.");
    expect(manualLookupLines([], "dev")).toEqual([]);
  });
});
