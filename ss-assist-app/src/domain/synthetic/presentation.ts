// The text of one section of a made-up presentation, as the model gives it (slice 13 Task 38). Spec:
// docs/specs/doing/slice-13-chat-and-generation.md, "Synthetic submissions", points 4 and 5.
// The text is a list of statements, and each statement names the answers that it gives. The names only tell the proof where
// to look. They prove nothing: proof.ts reads the text of the statement itself.

// One statement: a sentence, an item of a list, or a cell of a table. ids is empty for a cell that only names a question.
export type Statement = { text: string; ids: string[] };

export type SectionBlock =
  | { kind: "text" | "list"; title: string | null; statements: Statement[] }
  | { kind: "table"; title: string | null; head: string[]; rows: Statement[][] };

export const WRITING_STYLES = ["tidy", "untidy"] as const;
export type WritingStyle = (typeof WRITING_STYLES)[number];

const object = (properties: Record<string, unknown>) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });

// The schema of a reply. ids permits only the answers of the section. The prompt shows the schema with no ids, so that its
// fixed part is the same for each call.
export function sectionSchema(ids?: readonly string[]): Record<string, unknown> {
  const id = ids === undefined ? { type: "string" } : { type: "string", enum: ids };
  const statement = object({ text: { type: "string" }, ids: { type: "array", items: id } });
  const title = { type: ["string", "null"] };
  return object({
    blocks: {
      type: "array",
      items: {
        anyOf: [
          object({ kind: { type: "string", enum: ["text", "list"] }, title, statements: { type: "array", items: statement } }),
          object({ kind: { type: "string", enum: ["table"] }, title, head: { type: "array", items: { type: "string" } }, rows: { type: "array", items: { type: "array", items: statement } } }),
        ],
      },
    },
  });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const hasExactly = (value: Record<string, unknown>, keys: readonly string[]) => Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));

// One line of text, with no control character.
const line = (value: string) => value.replace(/[\s\p{Cc}\p{Cf}]+/gu, " ").trim();

function readStatement(value: unknown, ids: ReadonlySet<string>): Statement | null {
  if (!isObject(value) || !hasExactly(value, ["text", "ids"]) || typeof value.text !== "string" || !Array.isArray(value.ids)) return null;
  if (!value.ids.every((id) => typeof id === "string" && ids.has(id))) return null;
  return { text: line(value.text), ids: [...new Set(value.ids as string[])] };
}

function readAll<T>(value: unknown, read: (item: unknown) => T | null): T[] | null {
  if (!Array.isArray(value)) return null;
  const items = value.map(read);
  return items.some((item) => item === null) ? null : (items as T[]);
}

function readBlock(value: unknown, ids: ReadonlySet<string>): SectionBlock | null {
  if (!isObject(value) || (value.title !== null && typeof value.title !== "string")) return null;
  const title = value.title === null ? null : line(value.title) || null;
  if (value.kind === "text" || value.kind === "list") {
    const statements = hasExactly(value, ["kind", "title", "statements"]) ? readAll(value.statements, (item) => readStatement(item, ids)) : null;
    return statements === null ? null : { kind: value.kind, title, statements: statements.filter(({ text }) => text !== "") };
  }
  if (value.kind !== "table" || !hasExactly(value, ["kind", "title", "head", "rows"])) return null;
  const head = readAll(value.head, (item) => (typeof item === "string" ? line(item) : null));
  const rows = readAll(value.rows, (row) => readAll(row, (cell) => readStatement(cell, ids)));
  if (head === null || rows === null || head.length === 0 || rows.some((row) => row.length > head.length)) return null;
  return { kind: "table", title, head, rows };
}

// Read a reply strictly, or give null. ids are the answers of the section.
export function parseBlocks(value: unknown, ids: readonly string[]): SectionBlock[] | null {
  const known = new Set(ids);
  const blocks = readAll(value, (item) => readBlock(item, known));
  const hasText = blocks?.some((block) => (block.kind === "table" ? block.rows.length > 0 : block.statements.length > 0));
  return hasText ? blocks : null;
}
