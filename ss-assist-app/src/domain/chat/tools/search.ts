import { parseQuestionSet, type ParseIssue } from "../../question-set/parse";
import { insurerLabel } from "../../rules/insurer-label";
import { isAnyInsurer } from "../../rules/run-order";
import type { Rule } from "../../rules/types";
import { matchPlaces, searchFields, searchQuery, type SearchField } from "../../rules/search";
import { counted, pageFrom } from "../index-text";
import { sourceText } from "../source-text";
import { readArgs, type ChatPorts, type ChatReads, type ChatTool, type OpenScheme, type ReadResult, type SchemeRules, type ToolFailure } from "../tool";
import { safeRule, type SafeRule } from "../withheld";
import { CHECK_LEFT_OUT, schemeChecks } from "./checks";
import { endsSession, failed, failureText, FROM_SCHEMA, needsScheme, onOpenScheme, optionalNumber, pastEnd } from "./common";
import {
  ENDORSEMENT_LEFT_OUT,
  endorsementItem,
  insurerNamesFor,
  LOOKUP_BLOCK,
  LOOKUP_LEFT_OUT,
  lookupBlock,
  lookupsOfScheme,
  NO_ENDORSEMENTS,
  NO_RATINGS,
  RATING_LEFT_OUT,
  ratingRows,
  ratingScope,
  readOneRating,
  riskGroupNamesFor,
} from "./library";
import { LEFT_OUT, questionPages } from "./question-set";
import { actionTypesOf, ANY_INSURER_NOTE, COUNTS_NOTE, NO_RULES, RULE_LEFT_OUT, ruleCounts, ruleLine } from "./rules";

// One search across the sources of the open scheme (slice 13 Task 13). It searches what the read tools show, with the reads
// that they use. So a second call for a hit sends no new read in the same turn. The match is that of the rules view: a part
// of the text, with no regard to case.
// Each source gives its own state, so that a source that was not read never looks like a source with no hit.

export const SEARCH_SOURCES = ["questions", "rules", "endorsements", "lookups", "ratings", "checks"] as const;
type SourceName = (typeof SEARCH_SOURCES)[number];

// One read for each lookup and each rating. More than this for each source would be a long wait, and SchemeServe can answer
// 429 to a burst of reads (client/retry.ts:3-11). The result says how many were not read.
export const READS_FOR_SOURCE = 40;
// The same number as RULE_READS_AT_ONCE of the rules load.
export const READS_AT_ONCE = 4;
// The places of one hit in the result. The hit says how many more it has.
const PLACES = 10;

type Hit = { source: SourceName; id: number | string; name?: string; code?: string; page?: string; off?: true; places: string[]; morePlaces?: number };
// gaps has one text for each part of the source that the search did not cover.
type InsurerCount = ReturnType<typeof ruleCounts>["insurers"][number] & { notSearchedInFull?: number };
type MatchedRules = { all: ReturnType<typeof ruleCounts>["all"]; insurers: InsurerCount[]; insurersNotShown?: number; offRuleIds: Record<string, number[]>; offRuleIdsNotShown?: number };
// hasRows: the search read rows of a lookup. A hit, or no hit, then says something about a cell.
type Searched = { kind: "searched"; hits: Hit[]; count: number; of: number; gaps: string[]; notes?: string[]; matchedRules?: MatchedRules; hasRows?: true };
type Outcome = Searched | { kind: "failed"; failure: ToolFailure } | { kind: "skipped" };
// hide is true with "Hide personal data", and with no choice yet.
type Search = (query: string, scheme: OpenScheme, ports: ChatPorts, hide: boolean) => Promise<Outcome>;

const failure = (result: ToolFailure): Outcome => ({ kind: "failed", failure: result });

// Each text and each number of a value, with its place. A list gives the place of the list, and an object in a list gives
// its name too.
function strings(value: unknown, place: string, toText: (text: string) => string): SearchField[] {
  if (typeof value === "string") return [{ place, text: toText(value).toLowerCase() }];
  if (typeof value === "number") return [{ place, text: String(value) }];
  if (Array.isArray(value)) {
    return value.flatMap((item: unknown) => {
      const name = typeof item === "object" && item !== null && "name" in item && typeof item.name === "string" ? ` ${item.name}` : "";
      return strings(item, `${place}${name}`, toText);
    });
  }
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([key, item]) => strings(item, place === "" ? key : `${place}, ${key}`, toText));
}

function hit(query: string, fields: readonly SearchField[], item: Omit<Hit, "places">): Hit[] {
  const places = matchPlaces(fields, query);
  if (places.length === 0) return [];
  return [{ ...item, places: places.slice(0, PLACES), ...(places.length > PLACES ? { morePlaces: places.length - PLACES } : {}) }];
}

type Each<T> = { read: Map<number, T>; gaps: string[] } | { failure: ToolFailure };

// One read for each id, a few at one time. It stops at a session that ended, at a turn that ended, and at a 429.
async function readEach<T>(ids: readonly number[], read: (id: number) => Promise<ReadResult<T>>): Promise<Each<T>> {
  const asked = ids.slice(0, READS_FOR_SOURCE);
  const answers = new Map<number, T>();
  const failures: ToolFailure[] = [];
  let next = 0;
  let stop: ToolFailure | undefined;
  const worker = async () => {
    while (next < asked.length && stop === undefined) {
      const id = asked[next++];
      const result = await read(id);
      if (result.ok) answers.set(id, result.data);
      else {
        failures.push(result);
        if (endsSession(result) || result.kind === "stopped" || result.status === 429) stop ??= result;
      }
    }
  };
  await Promise.all(Array.from({ length: READS_AT_ONCE }, worker));
  const ended = failures.find((item) => endsSession(item) || item.kind === "stopped");
  if (ended) return { failure: ended };
  const gaps: string[] = [];
  if (failures.length > 0) gaps.push(`${failures.length} could not be read (${[...new Set(failures.map(failureText))].join("; ")}).`);
  if (next < asked.length) gaps.push(`${counted(ids.length - next, "item")} were not read, because SchemeServe refused more calls for now.`);
  else if (ids.length > asked.length) gaps.push(`${ids.length - asked.length} were not read, because one search reads ${READS_FOR_SOURCE} at most.`);
  return { read: answers, gaps };
}

// The parts that a read tool shows or leaves out, and that no search covers.
const notSearched = (...parts: string[]): string => `Not in the search: ${parts.join("; ")}.`;
const UNKNOWN_FIELD = "a field that this tool does not know";

const heldBack = (count: number): string[] => (count === 0 ? [] : [`Code held back the parameters or the value of ${counted(count, "item")}, so they are not in the search.`]);

const searchQuestions: Search = async (query, scheme, { reads, plainText }) => {
  const read = await reads.getQuestionSet(scheme.schemeId, scheme.version);
  if (!read.ok) return failure(read);
  const parsed = parseQuestionSet(read.data);
  if (!parsed.ok) return failure({ kind: "bad-json" });
  const pages = questionPages(parsed.set);
  const hits = pages.flatMap(({ id, title, questions, ...settings }) => {
    const page = title === null ? undefined : plainText(title);
    return [
      ...hit(query, [...strings(title, "page title", plainText), ...strings({ id, ...settings }, "page", plainText)], { source: "questions", id: id ?? "", name: page }),
      ...questions.flatMap((question) => {
        const full = (question.columns ?? []).map(({ name }) => ({ place: `columns ${name}, full name`, text: `${question.name}_${name}`.toLowerCase() }));
        const fields = [...strings(question, "", plainText), ...full];
        return hit(query, fields, { source: "questions", id: question.name ?? "", name: question.text === null ? undefined : plainText(question.text), page });
      }),
    ];
  });
  const count = pages.reduce((sum, { questions }) => sum + questions.length, 0);
  return { kind: "searched", hits, count, of: count, gaps: [], notes: [`This is the ${scheme.version} question set.`, notSearched(...Object.values(LEFT_OUT), "the yes/no settings, such as required")] };
};

const MATCHED = `matchedRules is about each rule that matches, also on other pages: how many are on and off, for each insurer and each action. An insurer with 0 rules has no rule of its own that matches. notSearchedInFull counts the other rules of the insurer with a part that code held back: do not say that such an insurer has no rule of its own that matches. insurersNotShown counts the insurers that are not in the list. off is true for a hit that is switched off. offRuleIds has, for each action, the ids of the rules that match and are off. offRuleIdsNotShown counts those that are not in the list. A rule with two actions is in each of the two lists. Name the rules that are off only from these lists. Use these counts, and do not count the hits. ${COUNTS_NOTE}`;

const MAX_INSURERS = 20;
const MAX_OFF_IDS = 50;

// A rule with two actions is in the list of each one.
function offByAction(rules: readonly Rule[]): Record<string, number[]> {
  const typesOf = (rule: Rule) => (rule.actions.length === 0 ? ["no action"] : actionTypesOf(rule));
  return Object.fromEntries([...new Set(rules.flatMap(typesOf))].map((type) => [type, rules.filter((rule) => typesOf(rule).includes(type)).map(({ ruleId }) => ruleId)]));
}

// The counts of the rules that match. An insurer with a match, or with a rule that was not searched in full, comes first.
function matchedCounts(data: SchemeRules, safe: readonly SafeRule[], matched: ReadonlySet<number | string>): MatchedRules {
  const open = safe.filter(({ rule, withheld }) => withheld.size > 0 && !matched.has(rule.ruleId)).map(({ rule }) => rule.insurerId);
  // An insurer with such a rule is in the list also when the list of the insurers does not have it.
  const insurerIds = [...new Set([...(data.checkSources.insurerIds ?? []), ...open])];
  const { all, insurers } = ruleCounts({ ...data, checkSources: { ...data.checkSources, insurerIds }, rules: data.rules.filter(({ ruleId }) => matched.has(ruleId)) });
  if (open.includes(0) && !insurers.some(({ id }) => id === undefined)) insurers.push({ insurer: insurerLabel(0, data.insurerNames), rules: 0 });
  const list = insurers
    .map((item): InsurerCount => {
      const count = open.filter((id) => id === (item.id ?? 0)).length;
      return count === 0 ? item : { ...item, notSearchedInFull: count };
    })
    .sort((a, b) => b.rules - a.rules || (b.notSearchedInFull ?? 0) - (a.notSearchedInFull ?? 0));
  const off = data.rules.filter(({ ruleId, enabled }) => !enabled && matched.has(ruleId));
  return {
    all,
    insurers: list.slice(0, MAX_INSURERS),
    ...(list.length > MAX_INSURERS ? { insurersNotShown: list.length - MAX_INSURERS } : {}),
    offRuleIds: offByAction(off.slice(0, MAX_OFF_IDS)),
    ...(off.length > MAX_OFF_IDS ? { offRuleIdsNotShown: off.length - MAX_OFF_IDS } : {}),
  };
}

const searchRules: Search = async (query, scheme, { reads }) => {
  const read = await reads.loadRules(scheme.schemeId);
  if (!read.ok) return failure(read);
  const { data } = read;
  const names = { questionTexts: data.questionTexts, insurerLabel: (id: number) => insurerLabel(id, data.insurerNames) };
  const safe = data.rules.map((rule) => safeRule(rule, data.choiceQuestions));
  const hits = safe.flatMap((item) => {
    // The words of a rule with a part that code held back would not be the whole rule.
    const shown = searchFields(item.rule, names).filter(({ place }) => item.withheld.size === 0 || (place !== "summary" && !place.endsWith("words")));
    const fields = [...shown, { place: "priority", text: String(item.rule.priority) }];
    return hit(query, fields, { source: "rules", id: item.rule.ruleId, name: ruleLine(item, data), ...(item.rule.enabled ? {} : { off: true }) });
  });
  const matched = new Set(hits.map(({ id }) => id));
  return {
    kind: "searched",
    hits,
    count: data.rules.length,
    of: data.total,
    gaps: [
      ...(data.total === 0 ? [NO_RULES] : []),
      ...(data.notRead.length > 0 ? [`Assist did not read these parts: ${data.notRead.join(" ")}`] : []),
      ...heldBack(safe.reduce((sum, { withheld }) => sum + withheld.size, 0)),
    ],
    ...(hits.length === 0 ? {} : { matchedRules: matchedCounts(data, safe, matched) }),
    notes: [...(hits.length === 0 ? [] : [...(data.rules.some((rule) => isAnyInsurer(rule) && matched.has(rule.ruleId)) ? [ANY_INSURER_NOTE] : []), MATCHED, ...(data.checkSources.insurerIds ? [] : ["Assist did not read the list of insurers, so an insurer with no match can be absent."])]), notSearched(...Object.values(RULE_LEFT_OUT), "the names of the parameters", "if a rule is on or off", "the place in the run order")],
  };
};

const searchEndorsements: Search = async (query, scheme, { reads, plainText }) => {
  const read = await reads.listEndorsements(scheme.schemeId);
  if (!read.ok) return failure(read);
  const { items, reported } = read.data;
  const insurers = await insurerNamesFor(items.map((raw) => raw.insurerId), scheme.schemeId, reads);
  if (!insurers.ok) return failure(insurers.failure);
  const hits = items.flatMap((raw) => {
    const item = endorsementItem(raw, insurers.names);
    return hit(query, strings({ ...item, body: raw.body }, "", plainText), { source: "endorsements", id: item.id, name: item.title, code: item.code });
  });
  return {
    kind: "searched",
    hits,
    count: items.length,
    of: reported,
    gaps: [...(reported === 0 ? [NO_ENDORSEMENTS] : []), ...(items.length === reported ? [] : ["The list from SchemeServe is not complete."]), ...insurers.notes],
    notes: [notSearched(...Object.values(ENDORSEMENT_LEFT_OUT), UNKNOWN_FIELD)],
  };
};

// A hit in a row says that the lookup has the text. So with hidden data, the search leaves out the rows (slice 13 Task 49).
const ROWS_HIDDEN = 'It did not search the rows of the lookups, because the person did not choose "Use real data".';

const searchLookups: Search = async (query, scheme, { reads }, hide) => {
  const named = await lookupsOfScheme(scheme, reads);
  if (!named.ok) return failure(named.failure);
  const each = await readEach(named.lookups.map(({ id }) => id), (id) => lookupBlock(id, 0, reads));
  if ("failure" in each) return failure(each.failure);
  let long = 0;
  const hits = named.lookups.flatMap(({ id, name }) => {
    const table = each.read.get(id);
    if (!hide && table && table.rowCount > table.rows.length) long += 1;
    const fields = [
      ...strings([name, table?.displayName], "name", (text) => text),
      ...strings(table?.columns, "column name", (text) => text),
      ...(hide ? [] : (table?.rows ?? [])).flatMap((row, index) => row.flatMap((cell, column) => (cell === null ? [] : [{ place: `row ${index + 1}, column ${table?.columns[column] ?? column + 1}`, text: cell.toLowerCase() }]))),
    ];
    return hit(query, fields, { source: "lookups", id, name: name ?? table?.displayName });
  });
  const gaps = [...each.gaps, ...(long > 0 ? [`In ${counted(long, "lookup")}, it searched the first ${LOOKUP_BLOCK} rows only.`] : []), ...(hide && named.lookups.length > 0 ? [ROWS_HIDDEN] : []), ...named.notes];
  return { kind: "searched", ...(!hide && [...each.read.values()].some(({ rows }) => rows.length > 0) ? { hasRows: true } : {}), hits, count: each.read.size, of: named.lookups.length, gaps, notes: ["These are the lookups that the question set names. A rule or a rating can name another lookup.", notSearched(...Object.values(LOOKUP_LEFT_OUT))] };
};

const searchRatings: Search = async (query, scheme, { reads }) => {
  const list = await reads.listRatings(scheme.schemeId);
  if (!list.ok) return failure(list);
  const insurers = await insurerNamesFor(list.data.map(({ insurerId }) => insurerId), scheme.schemeId, reads);
  if (!insurers.ok) return failure(insurers.failure);
  const groups = await riskGroupNamesFor(list.data, scheme.schemeId, reads);
  if (!groups.ok) return failure(groups.failure);
  const ids = [...new Set(list.data.map(({ ratingId }) => ratingId))];
  const each = await readEach(ids, async (id): Promise<ReadResult<ReturnType<typeof ratingRows>>> => {
    const one = await readOneRating(id, scheme.schemeId, reads);
    return one.ok ? { ok: true, data: ratingRows(one.read) } : { ok: false, ...one.failure };
  });
  if ("failure" in each) return failure(each.failure);
  let held = 0;
  const hits = ids.flatMap((id) => {
    // A rating can be in the list for more than one record type. One hit is enough.
    const scopes = list.data.filter(({ ratingId }) => ratingId === id).map((entry) => ratingScope(entry, insurers.names, groups.names));
    const rows = (each.read.get(id) ?? []).flatMap(({ table, row, conditions, actions }) =>
      ([["condition", conditions], ["action", actions]] as const).flatMap(([kind, items]) =>
        items.flatMap((item) => {
          if ("withheld" in item) held += 1;
          const { rangeMin, rangeMax, ...texts } = { rangeMin: undefined, rangeMax: undefined, ...item };
          const place = `table ${table}, row ${row}, ${kind} ${item.name}`;
          return [...strings(Object.values(texts), place, (text) => text), ...strings({ rangeMin, rangeMax }, place, (text) => text)];
        }),
      ),
    );
    const [scope] = scopes;
    const fields = [...scopes.flatMap((item) => strings(item, "", (text) => text)), ...rows];
    return hit(query, fields, { source: "ratings", id, name: [scope.recordType, scope.riskGroup, scope.insurer].filter((text) => text !== undefined).join(", ") });
  });
  const values = "A hit in a rating gives the place only, because the values are commercial data. Read the rating for them.";
  return { kind: "searched", hits, count: each.read.size, of: ids.length, gaps: [...(ids.length === 0 ? [NO_RATINGS] : []), ...each.gaps, ...insurers.notes, ...groups.notes, ...heldBack(held)], notes: [values, notSearched(...Object.values(RATING_LEFT_OUT), "the draft ratings", UNKNOWN_FIELD)] };
};

const searchChecks: Search = async (query, scheme, { reads }) => {
  const checked = await schemeChecks(scheme, reads);
  if (!checked.ok) return failure(checked.failure);
  const hits = checked.rows.flatMap(({ result }) => {
    const findings = result.findings.map((finding, index) => ({ place: `finding ${index + 1}`, text: `${finding.target} ${finding.message}`.toLowerCase() }));
    const reason = result.state === "not evaluated" ? strings(result.reason, "reason", (text) => text) : [];
    return hit(query, [{ place: "title", text: result.title.toLowerCase() }, ...reason, ...findings], { source: "checks", id: result.id, name: result.title });
  });
  const notRun = checked.rows.filter(({ result }) => result.state === "not evaluated").length;
  return {
    kind: "searched",
    hits,
    count: checked.rows.length,
    of: checked.rows.length,
    gaps: checked.missing.map(({ note }) => `${note}.`),
    notes: [
      ...(notRun > 0 ? [`${counted(notRun, "check")} gave no result, so no finding of ${notRun === 1 ? "it" : "them"} is in the search.`] : []),
      notSearched(...Object.values(CHECK_LEFT_OUT), "the state of a check", "the rule ids of a finding"),
    ],
  };
};

const SEARCHES: Readonly<Record<SourceName, Search>> = {
  questions: searchQuestions,
  rules: searchRules,
  endorsements: searchEndorsements,
  lookups: searchLookups,
  ratings: searchRatings,
  checks: searchChecks,
};

const isWhole = (outcome: Outcome): boolean => outcome.kind === "searched" && outcome.gaps.length === 0 && outcome.count === outcome.of;

function stateText(name: SourceName, outcome: Outcome): string {
  if (outcome.kind === "skipped") return `${name}: not searched, because SchemeServe refused more calls for now.`;
  if (outcome.kind === "failed") return `${name}: not searched, because the read failed (${failureText(outcome.failure)}).`;
  const { count, of, gaps, notes = [] } = outcome;
  return [isWhole(outcome) ? `${name}: searched ${count}.` : `${name}: searched in part, ${count} of ${of}.`, ...gaps, ...notes].join(" ");
}

// The reads of one search. After a 429, no new read starts, and refused gives true.
function readsUntilRefused(reads: ChatReads): { reads: ChatReads; refused: () => boolean } {
  let refused = false;
  const guarded = Object.entries(reads).map(([name, read]) => [
    name,
    async (...args: never[]): Promise<ReadResult<unknown>> => {
      if (refused) return { ok: false, kind: "http", status: 429 };
      const result = await (read as (...given: never[]) => Promise<ReadResult<unknown>>)(...args);
      if (!result.ok && result.status === 429) refused = true;
      return result;
    },
  ]);
  // Each entry has the name and the answer of the read that it calls.
  return { reads: Object.fromEntries(guarded) as ChatReads, refused: () => refused };
}

const COVER = "The search does not cover the document templates, the email templates, the settings of the scheme, or the cases.";
const COMPARES = "The search compares the text only. Another word or another spelling can be in the scheme. Try a shorter part of the word, or another word, before you say that the scheme does not have it.";

const UNREADABLE = "Assist could not search the scheme.";

export const searchScheme: ChatTool<{ text: string; source?: SourceName; from?: number }> = {
  name: "search_scheme",
  class: "read",
  source: "scheme",
  description:
    "Search the open scheme for a text: the questions, the rules, the endorsements, the lookups, the ratings, and the findings of the checks. It gives the id and the place of each match. Use a short part of a word, such as thatch for a thatched roof. Then read the match with the tool of its source. source limits the search to one source.",
  help: "Searches the questions, rules, endorsements, lookups, ratings, and checks of the open scheme.",
  schema: {
    type: "object",
    properties: {
      text: { type: "string", description: "The text to find. The search has no regard to case." },
      source: { type: "string", enum: [...SEARCH_SOURCES], description: "One source. Without it, the search uses each source." },
      from: FROM_SCHEMA,
    },
    required: ["text"],
    additionalProperties: false,
  },
  parse(value) {
    const read = readArgs(value, ["text", "source", "from"]);
    if (!read.ok) return read;
    const issues: ParseIssue[] = [];
    const text = typeof read.fields.text === "string" ? searchQuery(read.fields.text) : null;
    if (text === null) issues.push({ path: "$.text", message: "expected a text that is not blank" });
    const source = SEARCH_SOURCES.find((name) => name === read.fields.source);
    if (Object.hasOwn(read.fields, "source") && source === undefined) issues.push({ path: "$.source", message: `expected one of ${SEARCH_SOURCES.join(", ")}` });
    const from = optionalNumber(read.fields, "from", issues);
    return text === null || issues.length > 0 ? { ok: false, issues } : { ok: true, args: { text, source, from } };
  },
  blocked: needsScheme,
  run: onOpenScheme(UNREADABLE, async ({ text, source, from = 1 }, { environment, scheme, hide }, ports) => {
    const outcomes: { name: SourceName; outcome: Outcome }[] = [];
    // One source after the other, so that a later source uses the reads of an earlier one, and the calls stay few at one time.
    const names = source ? [source] : SEARCH_SOURCES;
    const { reads, refused } = readsUntilRefused(ports.reads);
    for (const name of names) {
      const outcome: Outcome = refused() ? { kind: "skipped" } : await SEARCHES[name](text, scheme, { ...ports, reads }, hide === true);
      if (outcome.kind === "failed" && (endsSession(outcome.failure) || outcome.failure.kind === "stopped")) return failed(UNREADABLE, outcome.failure);
      outcomes.push({ name, outcome });
    }
    const [first] = outcomes;
    if (first.outcome.kind === "failed" && outcomes.every(({ outcome }) => outcome.kind !== "searched")) {
      const result = failed(UNREADABLE, first.outcome.failure);
      return { ...result, text: `${result.text} Assist did not search these sources: ${names.join(", ")}.` };
    }

    const hits = outcomes.flatMap(({ outcome }) => (outcome.kind === "searched" ? outcome.hits : []));
    const page = pageFrom(hits, from, "hit");
    if (!page) return pastEnd(hits.length);
    const partly = outcomes.filter(({ outcome }) => !isWhole(outcome)).map(({ name }) => name);
    const conclusion =
      partly.length > 0
        ? `The search is not complete. Do not say that the scheme does not have the text. Say which sources were not searched in full: ${partly.join(", ")}.`
        : "Assist searched each item that it read. The line of each source names the parts that are not in the search.";
    const matchedRules = outcomes.map(({ outcome }) => (outcome.kind === "searched" ? outcome.matchedRules : undefined)).find((counts) => counts !== undefined);
    const hitsBySource = Object.fromEntries(outcomes.flatMap(({ name, outcome }) => (outcome.kind === "searched" ? [[name, outcome.hits.length]] : [])));
    const matches = hits.length === 0 ? "no match" : counted(hits.length, "match", "matches");
    return {
      state: "done",
      text: sourceText({
        source: "the search of the open scheme",
        environment,
        scheme,
        note: [
          `Hits: ${hits.length}. ${page.note} hitsBySource has the number of all the hits of each source that was searched.`,
          conclusion,
          ...outcomes.map(({ name, outcome }) => stateText(name, outcome)),
          ...(source ? ["The search did not look in the other sources."] : []),
          COVER,
          COMPARES,
          "A hit gives the places of the text, and not the item. Read the item before you say what it does.",
        ]
          .filter((part) => part !== "")
          .join(" "),
        data: { hitsBySource, ...(matchedRules === undefined ? {} : { matchedRules }), hits: page.items },
      }),
      // After a change to "Hide personal data", such a result leaves the conversation.
      ...(outcomes.some(({ outcome }) => outcome.kind === "searched" && outcome.hasRows) ? { personal: { complete: false } } : {}),
      line: `Found ${matches} in ${counted(outcomes.length, "source")}${partly.length > 0 ? `, and ${partly.length} ${partly.length === 1 ? "was" : "were"} not searched in full` : ""}`,
    };
  }),
};
