import { describe, expect, it } from "vitest";
import { json } from "../../test/fake-fetch";
import { proveSection } from "../../src/domain/synthetic/proof";
import type { SubmissionItem } from "../../src/domain/synthetic/submission-items";
import { planOf, readSectionItems, runDocument, SET_NAMES } from "./run";

// The presentation evaluation with a writer that makes no mistake. It shows that the proof accepts a correct document of each
// made-up set, in a tidy and in an untidy form. No call goes to a model.

type Item = Pick<SubmissionItem, "id" | "label" | "kind" | "values" | "row">;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function valueOf({ kind, values }: Item, style: string): string {
  const value = values.join(" ");
  if (kind === "date") {
    const [year, month, day] = value.split("-").map(Number);
    return style === "tidy" ? `${day} ${MONTHS[month! - 1]} ${year}` : `${day}/${month}/${String(year).slice(2)}`;
  }
  return kind === "number" && !value.includes(".") ? Number(value).toLocaleString("en-GB") : value;
}

function groupBy<T>(items: Iterable<T>, keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(keyOf(item), [...(groups.get(keyOf(item)) ?? []), item]);
  return groups;
}

// The tidy form has a table for rows. The untidy form has the answers in the reverse order, and a list for each row.
function write({ items, style }: { items: Item[]; style: string }) {
  const statement = (item: Item) => ({ text: `${item.label}${style === "tidy" ? ": " : " - "}${valueOf(item, style)}`, ids: [item.id] });
  const flat = items.filter(({ row }) => row === null);
  const rows = groupBy(items.filter(({ row }) => row !== null), ({ row }) => `${row!.table} ${row!.number}`);
  if (style === "untidy") return [{ kind: "text", title: null, statements: flat.reverse().map(statement) }, ...[...rows].map(([title, own]) => ({ kind: "list", title, statements: own.reverse().map(statement) }))].filter(({ statements }) => statements.length > 0);
  const tables = [...groupBy(rows.values(), (own) => own[0]!.row!.table)].map(([title, list]) => {
    const head = [...new Set(list.flat().map(({ label }) => label))];
    return { kind: "table", title, head, rows: list.map((own) => head.map((label) => { const item = own.find((one) => one.label === label); return item ? { text: valueOf(item, style), ids: [item.id] } : { text: "", ids: [] }; })) };
  });
  return [...(flat.length > 0 ? [{ kind: "list", title: null, statements: flat.map(statement) }] : []), ...tables];
}

describe("the presentation evaluation", () => {
  it.each(SET_NAMES.flatMap((name) => (["tidy", "untidy"] as const).map((style) => [name, style] as const)))("proves a correct %s document in the %s style", async (name, style) => {
    for (const run of [1, 2, 3]) {
      const { result, files } = await runDocument(name, style, run, async (_url, init) => json(200, { blocks: write(JSON.parse(String(init.body))), model: "fake", durationMs: 1, issues: [] }));
      expect(result.sections.flatMap(({ failed, extras }) => [...failed, ...extras])).toEqual([]);
      expect(result.passed).toBe(true);
      expect(result.calls.every(({ second }) => !second)).toBe(true);
      expect(files.map((file) => file.name)).toEqual([expect.stringMatching(/synthetic.*\.md$/), expect.stringMatching(/synthetic.*\.docx$/)]);
    }
  });

  it("has a set with a page of more than 40 answers, slices it at the given size, and gives the cost and the waiting time", async () => {
    const sizes = (maxItems?: number) => planOf("long", "eval-1", maxItems).sections.map(({ items }) => items.length);
    expect(sizes()).toEqual([48]);
    expect(sizes(20)).toEqual([20, 20, 8]);
    const { result } = await runDocument("long", "tidy", 1, async (_url, init) => json(200, { blocks: write(JSON.parse(String(init.body))), model: "fake", durationMs: 1, issues: [] }), 20);
    expect(result).toMatchObject({ passed: true, answers: 48, measures: { calls: 3, callsWithNoTokens: 3, usdFullRate: null, waitSeconds: expect.any(Number) } });
  });

  it("reads the size of a section", () => {
    expect([undefined, "none", "20"].map(readSectionItems)).toEqual([undefined, Number.POSITIVE_INFINITY, 20]);
    for (const value of ["0", "1.5", "all"]) expect(() => readSectionItems(value)).toThrow(/--section-items/);
  });

  it("finds a changed value in each kind of answer", async () => {
    const wrong: Record<string, (value: string) => string> = { date: () => "4 May 1999", number: (value) => String(Number(value) + 1), "yes-no": (value) => (value === "Yes" ? "No" : "Yes"), text: () => "something else" };
    const items = planOf("shop", "eval-1").sections.flatMap((section) => section.items);
    for (const kind of Object.keys(wrong)) {
      const target = items.find((item) => item.kind === kind)!;
      const { result } = await runDocument("shop", "tidy", 1, async (_url, init) => {
        const body = JSON.parse(String(init.body)) as { items: Item[]; style: string };
        const text = JSON.stringify(write(body), (_key, value: unknown) => (typeof value === "object" && value !== null && "ids" in value && (value.ids as string[]).includes(target.id) ? { ids: [target.id], text: `${target.label}: ${wrong[kind]!(target.values[0]!)}` } : value));
        return json(200, { blocks: JSON.parse(text), model: "fake", durationMs: 1, issues: [] });
      });
      expect(result.sections.flatMap(({ failed }) => failed.map(({ id }) => id))).toEqual([target.id]);
      expect(result.passed).toBe(false);
    }
  });
});

// The check of the review of Task 38: take out one answer, and put its id on the statement before it.
it("finds each answer that is not in the text, when the statement before it names it", () => {
  const held: string[] = [];
  let tried = 0;
  for (const name of SET_NAMES) {
    for (let seed = 1; seed <= 12; seed += 1) {
      const { sections } = planOf(name, `gone-${seed}`);
      const all = sections.flatMap(({ items }) => items);
      for (const { items } of sections) {
        for (const [index, gone] of items.entries()) {
          const before = items[index - 1];
          if (before === undefined || before.row?.number !== gone.row?.number) continue;
          tried += 1;
          const own = items.filter(({ row }) => row?.table === gone.row?.table && row?.number === gone.row?.number);
          const statements = own.filter((one) => one !== gone).map((one) => ({ text: `${one.label}: ${valueOf(one, "tidy")}`, ids: one === before ? [one.id, gone.id] : [one.id] }));
          const title = gone.row === null ? null : `${gone.row.table} ${gone.row.number}`;
          const { answers } = proveSection([{ kind: "list", title, statements }], own, all);
          if (answers.find(({ id }) => id === gone.id)!.state === "held") held.push(`${gone.label} after ${before.label}`);
        }
      }
    }
  }
  expect(tried).toBeGreaterThan(200);
  expect(held).toEqual([]);
});
