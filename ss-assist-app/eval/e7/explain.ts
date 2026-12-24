import keyJson from "./explain-key.json";

// The key for the explanation of a scheme (slice 13 Task 18): the facts that a good reply must have, and the statements that are wrong.
// docs/model-quality.md has the reason. explain-key.json is the key of the made-up scheme. A key of a real scheme stays in inputs/, and
// it has the same form.

// says is the fact in words, for the expert. all: the reply must match each pattern.
export type KeyFact = Readonly<{ id: string; says: string; all: readonly string[] }>;
// One sentence that matches a pattern of any, and does not match except, makes the reply wrong.
export type KeyWrong = Readonly<{ id: string; says: string; any: readonly string[]; except?: string }>;
export type ExplainKey = Readonly<{ scheme: string; state: "draft" | "approved"; approvedBy: string | null; approvedOn: string | null; facts: readonly KeyFact[]; wrong: readonly KeyWrong[] }>;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
const isPattern = (value: unknown): boolean => {
  if (!isText(value)) return false;
  try {
    return new RegExp(value, "iu") instanceof RegExp;
  } catch {
    return false;
  }
};
const hasOnly = (value: Record<string, unknown>, keys: readonly string[]) => Object.keys(value).every((key) => keys.includes(key));

function problemOf(key: unknown): string | undefined {
  if (!isObject(key)) return "it is not a JSON object";
  if (!hasOnly(key, ["scheme", "state", "approvedBy", "approvedOn", "facts", "wrong"])) return "it has a field that a key does not have";
  if (!isText(key.scheme)) return "scheme must be a text";
  if (key.state !== "draft" && key.state !== "approved") return "state must be draft or approved";
  if (key.state === "approved" ? !isText(key.approvedBy) || !isText(key.approvedOn) : key.approvedBy !== null || key.approvedOn !== null) return "an approved key needs approvedBy and approvedOn, and a draft has null in both";
  for (const [name, patterns, keys] of [["facts", "all", ["id", "says", "all"]], ["wrong", "any", ["id", "says", "any", "except"]]] as const) {
    const items = key[name];
    if (!Array.isArray(items) || items.length === 0) return `${name} must have one item or more`;
    for (const item of items as unknown[]) {
      if (!isObject(item) || !isText(item.id) || !isText(item.says) || !hasOnly(item, keys)) return `each item of ${name} must have only ${keys.join(", ")}`;
      const list = item[patterns];
      if (!Array.isArray(list) || list.length === 0 || !list.every(isPattern) || (item.except !== undefined && !isPattern(item.except))) return `${item.id} has a pattern that is not correct`;
    }
    if (new Set(items.map(({ id }: { id: string }) => id)).size !== items.length) return `${name} has an id two times`;
  }
  return undefined;
}

// Read a key. read gives undefined for a file that does not exist. An error stops the run, so a missing key is never a pass.
export function loadKey(path: string, read: (path: string) => string | undefined): ExplainKey {
  const text = read(path);
  if (text === undefined) throw new Error(`The key file ${path} does not exist, so no reply has a score. This is not a pass. Ask the expert for the key, or give another path.`);
  let key: unknown;
  try {
    key = JSON.parse(text);
  } catch {
    throw new Error(`The key file ${path} is not correct JSON.`);
  }
  const problem = problemOf(key);
  if (problem !== undefined) throw new Error(`The key file ${path} is not correct: ${problem}.`);
  return key as ExplainKey;
}

const matches = (pattern: string, text: string) => new RegExp(pattern, "iu").test(text);
// The marks of a list, a table, and bold text do not count.
const plain = (text: string) => text.replace(/[*`_]/g, "");
const sentences = (text: string) => plain(text).split(/(?<=[.!?])\s+|\n+/);

export const hasFact = ({ all }: KeyFact, text: string): boolean => all.every((pattern) => matches(pattern, plain(text)));
export const saysWrong = ({ any, except }: KeyWrong, text: string): boolean => sentences(text).some((sentence) => any.some((pattern) => matches(pattern, sentence)) && !(except !== undefined && matches(except, sentence)));

export type KeyScore = Readonly<{ facts: number; missing: string[]; wrong: string[] }>;

export function scoreKey(key: ExplainKey, text: string): KeyScore {
  return { facts: key.facts.length, missing: key.facts.filter((fact) => !hasFact(fact, text)).map(({ id }) => id), wrong: key.wrong.filter((item) => saysWrong(item, text)).map(({ id }) => id) };
}

export const MADE_UP_KEY: ExplainKey = loadKey("eval/e7/explain-key.json", () => JSON.stringify(keyJson));
