import { strFromU8, unzipSync } from "fflate";

// Reads the sheets of a finished .xlsx for a test (slice 13 Task 46). It does not use the code of the writer or of the check. readWorkbook
// of slice 11 refuses a workbook with no "Risk capture" sheet. A text cell gives a string, and a number cell gives a number.

export type SheetBack = Readonly<{ head: string[]; rows: (string | number)[][]; xml: string }>;

const plain = (text: string): string =>
  text.replace(/&#(\d+);/g, (_all, code: string) => String.fromCharCode(Number(code))).replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&amp;", "&").replace(/_x005F_/g, "_");

function columnOf(reference: string): number {
  return [...reference.replace(/\d+$/, "")].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1;
}

export function sheetsOf(bytes: Uint8Array): Map<string, SheetBack> {
  const parts = unzipSync(bytes);
  const names = [...strFromU8(parts["xl/workbook.xml"]!).matchAll(/<sheet name="([^"]*)"/g)].map(([, name]) => plain(name!));
  return new Map(
    names.map((name, index) => {
      const xml = strFromU8(parts[`xl/worksheets/sheet${index + 1}.xml`]!);
      const rows = [...xml.matchAll(/<row [^>]*>(.*?)<\/row>/gs)].map(([, row]) => {
        const cells: (string | number)[] = [];
        for (const [, reference, attributes, inside] of row!.matchAll(/<c r="([A-Z]+\d+)"([^>]*)>(.*?)<\/c>/gs)) {
          const text = /<t [^>]*>(.*)<\/t>/s.exec(inside!)?.[1];
          cells[columnOf(reference!)] = attributes!.includes('t="inlineStr"') ? plain(text ?? "") : Number(/<v>(.*)<\/v>/.exec(inside!)?.[1]);
        }
        return Array.from(cells, (cell) => cell ?? "");
      });
      const head = rows[0]!.map(String);
      return [name, { head, rows: rows.slice(1).map((row) => head.map((_, at) => row[at] ?? "")), xml }];
    }),
  );
}

// The values of one column.
export function columnBack({ head, rows }: SheetBack, name: string): (string | number)[] {
  const at = head.indexOf(name);
  if (at === -1) throw new Error(`No column "${name}" in: ${head.join(", ")}`);
  return rows.map((row) => row[at]!);
}
// Each row as an object with the names of the columns.
export const recordsBack = ({ head, rows }: SheetBack): Record<string, string | number>[] => rows.map((row) => Object.fromEntries(head.map((name, index) => [name, row[index]!])));
