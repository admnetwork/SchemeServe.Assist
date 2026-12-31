import { DEV_TYPE_TABLE } from "../../src/domain/bundle/type-table";
import type { Row } from "../../test/fake-core";
import { WORDING_NEEDED } from "../../src/domain/bundle/wording-needed";

// The counts of the records that the import wrote to the fake SchemeServe.

export type Post = { path: string; body: Row };
// A file of a document template that the import sent.
export type SentDocument = { name: string; text: string };
export type RecordCounts = { schemes: number; questions: number; questionsByPage: Record<string, number>; rules: number; rulesByAction: Record<string, number>; rulesThatMakeADocument: number; endorsements: number; templates: number; wordingNeeded: Record<string, number>; ratings: number; paths: Record<string, number> };

// The fake Core has the types of dev.
const NAMES = new Map(DEV_TYPE_TABLE.filter(({ kind }) => kind === "action-type").map(({ id, name }) => [id, name]));
const actionName = (id: number) => NAMES.get(id) ?? `type ${id}`;
const listOf = (value: unknown): Row[] => (Array.isArray(value) ? (value as Row[]) : []);
const tally = (names: readonly string[]) => names.reduce<Record<string, number>>((all, name) => ({ ...all, [name]: (all[name] ?? 0) + 1 }), {});

export function recordCounts(posts: readonly Post[], documents: readonly SentDocument[] = []): RecordCounts {
  const own = (pattern: RegExp) => posts.filter(({ path }) => pattern.test(path));
  // The import can save the set more than one time. The last one is the set of the scheme.
  const set = own(/^\/questionsets\/scheme\/\d+\/$/).at(-1)?.body;
  const pages = listOf(set?.questionPages).map((page) => ({ title: String(page.pageTitle ?? page.questionPageId), count: listOf(page.questions).length }));
  const actions = own(/^\/rules\/$/).flatMap(({ body }) => listOf(body.actions).map(({ actionTypeId }) => actionTypeId as number));
  return {
    schemes: own(/^\/schemes\/$/).length,
    questions: pages.reduce((sum, { count }) => sum + count, 0),
    questionsByPage: Object.fromEntries(pages.map(({ title, count }) => [title, count])),
    rules: own(/^\/rules\/$/).length,
    rulesByAction: tally(actions.map(actionName)),
    rulesThatMakeADocument: actions.filter((id) => actionName(id).startsWith("Generate ")).length,
    endorsements: own(/^\/endorsements\/$/).length,
    templates: own(/^\/documenttemplates\/$/).length,
    // The words are also in an endorsement whose full wording the specification does not give.
    wordingNeeded: Object.fromEntries([...documents, { name: "endorsements", text: JSON.stringify(own(/^\/endorsements\/$/).map(({ body }) => body)) }].map(({ name, text }) => [name, text.split(WORDING_NEEDED).length - 1])),
    ratings: own(/^\/ratings\/$/).length,
    paths: tally(posts.map(({ path }) => path.replace(/\d+/g, "{id}"))),
  };
}
