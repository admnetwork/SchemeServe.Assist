import type { PriceCase } from "../../../src/domain/build/ratings/case";
import { expectedPrice } from "../../../src/domain/build/ratings/expected-price";
import { openReadGroups, ratingSpecOf, readInput, recordRead, startRead } from "../../../src/domain/build/ratings/read";
import { ratedQuestions } from "../../../src/domain/build/ratings/questions";
import { parseRatingsReply } from "../../../src/domain/build/ratings/reply";
import { reviewRating, withTax } from "../../../src/domain/build/ratings/review";
import { RATING_SETTINGS } from "../../../src/domain/build/ratings/settings";
import { specSections } from "../../../src/domain/build/spec-sections";
import { DEV_TYPE_TABLE } from "../../../src/domain/bundle/type-table";
import type { RuleSource } from "../../../src/domain/build/rules/record";
import type { RuleTest } from "../../../src/domain/build/rules/result";
import type { QuestionSet } from "../../../src/domain/question-set/types";

// The hand prices of the third specification beside the rating of a saved run. See eval/replay-e4-third.mjs.

// covers: the hand price of each cover. A cover of the rating counts for the first name that its own name starts with.
type HandCase = PriceCase & { name: string; covers: Record<string, string> };
type SavedReply = { request: { inputs: { messages: { role: string; content: string }[] } }; reply: { sse: string } };
// otherCovers: the name of a cover in another run, with the name in the hand prices.
// otherNames: the name of a question in another run, with the name in the cases. moreAnswers: the answers to questions that only another run has.
type HandKey = { status: string; cases: HandCase[]; otherCovers?: Record<string, string>; otherNames?: Record<string, string>; moreAnswers?: Record<string, string> };
export type ReplayInput = { spec: string; posts: { path: string; body: unknown }[]; replies: SavedReply[]; key: HandKey };

const pence = (amount: string) => Math.round(Number(amount) * 100);
const pounds = (amount: number) => (amount / 100).toFixed(2);

function jsonOf({ reply }: SavedReply): unknown {
  const text = reply.sse.split("\n").filter((line) => line.startsWith("data: {")).flatMap((line) => (JSON.parse(line.slice(6)) as { choices?: { delta?: { content?: string } }[] }).choices ?? []).map(({ delta }) => delta?.content ?? "").join("");
  return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
}

// Gives each saved reply to the group whose texts its call had.
function readOf(spec: string, replies: readonly SavedReply[], set: QuestionSet) {
  let read = startRead(specSections(spec));
  const left = [...replies];
  const problems: string[] = [];
  for (let isMoved = true; isMoved && left.length > 0; ) {
    isMoved = false;
    for (const group of openReadGroups(read, set)) {
      const ids = readInput(read, group, set)?.units.map(({ id }) => id) ?? [];
      const at = left.findIndex(({ request }) => { const asked = request.inputs.messages.filter(({ role }) => role === "user").map(({ content }) => content).join("\n"); return ids.length > 0 && ids.every((id) => asked.includes(id)); });
      const [one] = at === -1 ? [] : left.splice(at, 1);
      if (one === undefined) continue;
      const parsed = parseRatingsReply(jsonOf(one));
      read = recordRead(read, group, parsed.ok ? { reply: parsed.reply } : { failure: { kind: "unreadable" } }, set);
      isMoved = true;
    }
  }
  const open = openReadGroups(read, set);
  if (open.length > 0) problems.push(`These groups have no saved reply: ${open.join(", ")}.`);
  if (left.length > 0) problems.push(`${left.length} saved replies fit no group.`);
  return { ...ratingSpecOf(read, set), problems };
}

// The rules of the specification that the run posted. The review of the ratings gets them too, because the person accepts the rules first. A rule
// that the rating made has the reason of the rating, and it is not one of them.
const OF_RATING = /has no price in the rating|is below its smallest premium|has no premium, because|gives no (?:rate|loading|premium)|the rating refers this case/;
type PostedRule = { conditions: { conditionTypeId: number; operator: RuleTest["operator"]; testValue: string; parameters: { name: string; value: string }[] }[]; actions: { actionTypeId: number; parameters: { name: string; value: string }[] }[] };
export function acceptedOf(posts: ReplayInput["posts"]): RuleSource[] {
  const nameOf = (kind: string, id: number) => DEV_TYPE_TABLE.find((type) => type.kind === kind && type.id === id)?.name ?? "";
  return posts.filter(({ path }) => path === "/rules/").flatMap(({ body }, index): RuleSource[] => {
    const { conditions, actions } = body as PostedRule;
    const [action] = actions;
    const reason = action?.parameters.find(({ name }) => name === "Reason")?.value ?? null;
    const kind = ({ Refer: "refer", Decline: "decline", "Include Endorsement": "endorsement-trigger" } as const)[nameOf("action-type", action?.actionTypeId ?? 0)];
    if (kind === undefined || OF_RATING.test(reason ?? "")) return [];
    const tests = conditions.flatMap(({ conditionTypeId, operator, testValue, parameters }): RuleTest[] => {
      const valueOf = (key: string) => parameters.find(({ name }) => name === key)?.value;
      const question = valueOf("QuestionName");
      return question === undefined ? [] : [{ measure: nameOf("condition-type", conditionTypeId) === "Table Row Count" ? "row-count" : "answer", question, column: valueOf("ColumnName") ?? null, operator, testValue: /AddYears\(-(\d+)\)/.exec(testValue)?.[1] ?? testValue }];
    });
    return [{ reference: null, result: { unitId: `posted-${index}`, kind, reason, authorityLevel: kind === "refer" ? 1 : null, endorsement: null, untested: null, untestedKinds: [], rules: [tests] } }];
  });
}

// The case with the names of this run. It gets only the questions that the run has.
function withNames(one: HandCase, { otherNames = {}, moreAnswers = {} }: HandKey, set: QuestionSet): HandCase {
  const questions = ratedQuestions(set);
  const renamed = (answers: Record<string, string>) => ({ ...answers, ...Object.fromEntries(Object.entries(otherNames).flatMap(([name, own]) => (questions.has(name) && !Object.hasOwn(answers, name) && answers[own] !== undefined ? [[name, answers[own]]] : []))) });
  const more = Object.fromEntries(Object.entries(moreAnswers).filter(([name]) => questions.has(name) && !Object.hasOwn(one.answers, name)));
  return { ...one, answers: { ...more, ...renamed(one.answers) }, properties: one.properties.map(renamed) };
}

export function replayText({ spec: text, posts, replies, key }: ReplayInput): string {
  const set = posts.find(({ path }) => path.startsWith("/questionsets/"))?.body as QuestionSet | undefined;
  if (set === undefined) throw new Error("The run posted no question set.");
  const cases = key.cases.map((one) => withNames(one, key, set));
  const { spec: read, aside, wrong, problems } = readOf(text, replies, set);
  const spec = withTax(read);
  const review = reviewRating({ read: spec, set, edits: [], settings: RATING_SETTINGS, cases: cases.map(({ name, answers, properties }) => ({ id: name, label: name, priced: { answers, properties } })), rules: { levels: [1], accepted: acceptedOf(posts) } });
  const lines = [`HAND PRICES: ${key.status}`, ...problems];
  for (const [index, { name, covers, answers, properties }] of cases.entries()) {
    const found = expectedPrice(spec, { answers, properties });
    const now = review.examples[index]?.now;
    lines.push("", `CASE ${name}${found.ok ? "" : `: ${found.reason}`}`, `${"Cover".padEnd(46)}${"Hand".padStart(11)}${"Rating".padStart(11)}${"Difference".padStart(12)}`);
    const own = new Map<string, number>();
    for (const [cover, amount] of Object.entries(found.ok ? found.price.covers : {})) {
      const place = key.otherCovers?.[cover] ?? Object.keys(covers).filter((one) => cover === one || cover.startsWith(one)).sort((a, b) => b.length - a.length)[0] ?? cover;
      own.set(place, (own.get(place) ?? 0) + pence(amount));
    }
    const row = (label: string, hand: number, rating: number | undefined) => `${label.padEnd(46)}${pounds(hand).padStart(11)}${(rating === undefined ? "none" : pounds(rating)).padStart(11)}${(hand === (rating ?? 0) ? "" : pounds((rating ?? 0) - hand)).padStart(12)}`;
    for (const cover of new Set([...Object.keys(covers), ...own.keys()])) lines.push(row(cover, pence(covers[cover] ?? "0"), own.get(cover)));
    const total = Object.values(covers).reduce((all, amount) => all + pence(amount), 0);
    // The second calculation reads the rating itself.
    lines.push(row("Total", total, now !== undefined && "amounts" in now ? pence(now.amounts.net) : undefined), ...(now === undefined ? [] : [`The person sees: ${[now.text ?? "a price", ...now.reasons, ...("notes" in now ? (now.notes ?? []) : [])].join(" ")}`]));
  }
  lines.push(
    "", "QUESTIONS THAT BLOCK", ...review.open.flatMap((one) => ("blocks" in one && one.blocks ? [`- ${one.label}: ${one.reason}`] : [])),
    "", "OTHER QUESTIONS", ...review.open.flatMap((one) => ("blocks" in one && one.blocks ? [] : [`- ${one.label}: ${one.reason}`])),
    "", "COVERS WITH NO PRICE", ...review.noPrice.map(({ cover, state }) => `- ${cover}: ${state}`),
    "", "NOT IN THE RATING", ...aside.map(({ given, reasons }) => `- ${given.label}: ${reasons.join(" ")}`), ...wrong.map(({ given, faults }) => `- ${given.label}: ${faults.join(" ")}`),
    "", `Faults: ${review.faults.length}. Places where the two calculations differ: ${review.notEqual.length}.`,
  );
  return lines.join("\n");
}
