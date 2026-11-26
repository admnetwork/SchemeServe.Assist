// Readers for the case parsers. Each parser checks the JSON of one Core response and never throws.
// The style follows src/domain/rules/parse.ts.
// These readers keep the good items and report each bad one, because the UI shows one page and names each left-out
// item. client/paged-list.ts rejects the whole list, because its callers need every item of every page.

// A place where the JSON does not match Core's model. The path starts at "$", such as "$.items[3].status".
// The message names the expected shape. It never holds a value from the input.
export type CaseIssue = { path: string; message: string };

// One item that the parser left out, or the whole response when it has the wrong shape.
// index is the position of the item in the list, or null for the whole response.
// id is the id of the item, or null when it cannot be read.
export type CaseProblem = { index: number | null; id: number | null; issues: CaseIssue[] };

// One page of a Core PagedList (Core.Data/DataStructures/PagedList.cs:13-20).
// Assist does not read sortBy and sortDirection. The history says "DESC" and returns its items oldest first.
export type Page<T> = { skip: number; size: number; totalItemCount: number; items: T[] };

// page is null when the response is not a page. No item is left out without a problem.
export type ParsedPage<T> = { page: Page<T> | null; problems: CaseProblem[] };

// A reader returns INVALID and adds issues when the value has the wrong shape.
export const INVALID = Symbol("invalid");
export type Invalid = typeof INVALID;
export type Reader<T> = (value: unknown, path: string, issues: CaseIssue[]) => T | Invalid;

// A field that is absent from the JSON.
const ABSENT = Symbol("absent");

// One reader for each key of T, so the compiler finds a field that the parser does not read.
export type Shape<T> = { [K in keyof T]-?: Reader<T[K]> };

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function check<T>(test: (value: unknown) => value is T, message: string): Reader<T> {
  return (value, path, issues) => {
    if (test(value)) return value;
    issues.push({ path, message: value === ABSENT ? "missing" : message });
    return INVALID;
  };
}

export const integer = check((v): v is number => Number.isInteger(v), "expected a whole number");
export const boolean = check((v): v is boolean => typeof v === "boolean", "expected true or false");
export const string = check((v): v is string => typeof v === "string", "expected a string");
export const text = check((v): v is string | null => typeof v === "string" || v === null, "expected a string or null");
export const number = check(
  (v): v is number => typeof v === "number" && Number.isFinite(v),
  "expected a number",
);

export function list<T>(item: Reader<T>): Reader<T[]> {
  return (value, path, issues) => {
    if (!Array.isArray(value)) {
      issues.push({ path, message: value === ABSENT ? "missing" : "expected a list" });
      return INVALID;
    }
    const out: T[] = [];
    let valid = true;
    for (let index = 0; index < value.length; index += 1) {
      const read = item(value[index], `${path}[${index}]`, issues);
      if (read === INVALID) valid = false;
      else out.push(read);
    }
    return valid ? out : INVALID;
  };
}

// A list that Core can send as null. Null is an empty list.
export function listOrNull<T>(item: Reader<T>): Reader<T[]> {
  const read = list(item);
  return (value, path, issues) => {
    if (value === null) return [];
    if (Array.isArray(value)) return read(value, path, issues);
    issues.push({ path, message: value === ABSENT ? "missing" : "expected a list or null" });
    return INVALID;
  };
}

// Reads the known fields of an object. It ignores an unknown field and leaves it out of the result.
export function object<T>(shape: Shape<T>): Reader<T> {
  const fields: [string, Reader<unknown>][] = Object.entries(shape);
  return (value, path, issues) => {
    if (!isRecord(value)) {
      issues.push({ path, message: value === ABSENT ? "missing" : "expected an object" });
      return INVALID;
    }
    const out: Record<string, unknown> = {};
    let valid = true;
    for (const [key, field] of fields) {
      const present = Object.prototype.hasOwnProperty.call(value, key);
      const read = field(present ? value[key] : ABSENT, `${path}.${key}`, issues);
      if (read === INVALID) valid = false;
      else out[key] = read;
    }
    // The shape has one reader for each key of T, and each reader returned its type.
    return valid ? (out as T) : INVALID;
  };
}

// Changes the value that a reader returns.
export function map<T, U>(reader: Reader<T>, change: (value: T) => U): Reader<U> {
  return (value, path, issues) => {
    const read = reader(value, path, issues);
    return read === INVALID ? INVALID : change(read);
  };
}

function readableId(value: unknown, idKey: string): number | null {
  if (!isRecord(value)) return null;
  const id = value[idKey];
  return Number.isInteger(id) ? (id as number) : null;
}

// Reads each item of a list. An item with the wrong shape stays out and gives one problem that names it.
export function readItems<T>(
  entries: unknown[],
  path: string,
  item: Reader<T>,
  idKey: string,
): { items: T[]; problems: CaseProblem[] } {
  const items: T[] = [];
  const problems: CaseProblem[] = [];
  for (let index = 0; index < entries.length; index += 1) {
    const entry: unknown = entries[index];
    const issues: CaseIssue[] = [];
    const read = item(entry, `${path}[${index}]`, issues);
    if (read === INVALID) problems.push({ index, id: readableId(entry, idKey), issues });
    else items.push(read);
  }
  return { items, problems };
}

const pageFields = object<Omit<Page<unknown>, "items"> & { items: unknown[] }>({
  skip: integer,
  size: integer,
  totalItemCount: integer,
  items: list((value) => value),
});

// Reads one page. A wrong page field gives no page and one problem for the whole response.
export function readPage<T>(json: unknown, item: Reader<T>, idKey: string): ParsedPage<T> {
  const issues: CaseIssue[] = [];
  const fields = pageFields(json, "$", issues);
  if (fields === INVALID) return { page: null, problems: [{ index: null, id: null, issues }] };
  const { items, problems } = readItems(fields.items, "$.items", item, idKey);
  return { page: { skip: fields.skip, size: fields.size, totalItemCount: fields.totalItemCount, items }, problems };
}
