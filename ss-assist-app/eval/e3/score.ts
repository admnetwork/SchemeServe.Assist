import { foldWhiteSpace, parseMapping, quoteMatcher, quotePieces, type ClientType, type CoverField, type Destination, type Disposition, type Mapping, type MappedValue } from "../../src/domain/ingest/facts";
import type { Derivation } from "../../src/domain/ingest/derived";
import { upper } from "../../src/domain/ingest/rule-match";
import type { ModelErrorKind } from "../../src/worker/model";

// The E3 scorer. README.md in this folder is the one source of the scoring rules.
// It never calls a model. It compares each mapping reply with the expected facts, misfits, and gates of its case, and
// counts the totals. It also gives a separate Clef score at each threshold, as E6 does for the status.
// It compares the destination and the value, never the quote span (docs/specs/doing/model-analysis.md, "Scorer rules").

// The question that a client type or a cover field goes to in one scheme. checkMapping finds it by control type. The
// scorer has no question set, so the cases give it.
export type SchemeAliases = {
  client: Partial<Record<ClientType, string>>;
  cover: Partial<Record<CoverField, string>>;
};

// Another destination and value that is also correct for an expected fact.
export type E3Alternative = { destination: Destination; value: MappedValue };

// One part of a split fact (T9e, Nic, 2026-11-27): value is the whole fact value, and part is the text of it that this
// expected fact takes. The expected facts of one split have the same quote and the same value.
export type E3Split = { value: string; part: string };

// One expected mapped fact. quote is a part of the submission that holds the fact. The scorer does not compare it.
// split is present when one fact of the submission gives values for two or more questions.
export type E3Fact = { label: string; quote: string; destination: Destination; value: MappedValue; accept?: E3Alternative[]; split?: E3Split };

// One value that fits no option. value is the fact's value. clef lists each option that is a correct choice.
export type E3Misfit = { label: string; quote: string; destination: Destination; value: string; clef: string[] };

// One implicit gate: the gate question with no answer in the submission. evidence is the part of the submission that
// gives the detail of the section. clef lists each correct answer of the gate.
export type E3Gate = { destination: Destination; evidence: string; clef: string[] };

// One fact that answers its question only after a calculation (T9f, Nic, 2026-11-27). value is the fact value. The
// expected disposition is needs clarification with the destination and the calculation name. Code makes the
// calculation, so the scorer never compares a number.
export type E3Derived = { label: string; quote: string; destination: Destination; value: string; derivation: Derivation };

// One open question (Task 9n, map rule 22): a condition question that a fact of the submission does not settle, because
// the fact only makes an answer likely, or says nothing of it. quote is the fact. The reply must map no value to the
// destination. It gets no Clef item.
export type E3Open = { label: string; quote: string; destination: Destination };

export type E3Case = {
  id: string;
  // The file name in eval/e3/submissions/.
  submission: string;
  schemeId: number;
  quoteType: "FirstPremium" | "Adjustment" | "Renewal";
  facts: E3Fact[];
  misfits: E3Misfit[];
  gates: E3Gate[];
  derived?: E3Derived[];
  open?: E3Open[];
  note: string;
};

export type E3Cases = { schemes: Record<string, SchemeAliases>; cases: E3Case[] };

// A unit of a case that failed: its pages, and the kind of the error. "unparsed" is a reply that does not parse.
// "unknown-fact-id" is a reply that names a fact id or a replacement that code did not give (Task 9h).
export type FailedUnit = { unitId: string; pageIds: string[]; error: ModelErrorKind | "unparsed" | "unknown-fact-id" };

// The reply of one run for one case: the joined mapping of the units that are done, or the kind of the ModelError.
// notCovered holds the question names, in upper case, of the pages of the failed units (review R2). An expected item
// on those pages scores as not covered, not as wrong. quoteDrops is the number of facts that code dropped at the
// extraction, because their quote is not in the submission.
// The counts of the reports of joinUnits, by kind (review O1).
export type JoinReportCounts = { unknownFact: number; outsidePages: number; unknownReplacement: number; clarificationSetAside: number };

export function noJoinReports(): JoinReportCounts {
  return { unknownFact: 0, outsidePages: 0, unknownReplacement: 0, clarificationSetAside: 0 };
}

export type E3Reply =
  | { value: unknown; notCovered?: string[]; failedUnits?: FailedUnit[]; quoteDrops?: number; joinReports?: JoinReportCounts }
  | { error: ModelErrorKind };

// The score of one expected fact. destination: the reply maps a value to each name of the expected fact.
// value: each value that the reply maps to those names is the expected value.
// notCovered: the fact is on a page of a failed unit. It counts in no measure of the facts.
// shared: present and true when another expected fact of the case names the same answer name (Task 9q). The value of a
// shared fact is correct only when the reply maps the expected value there from as many facts as the case expects.
export type FactScore = { label: string; destination: boolean; value: boolean; notCovered: boolean; shared?: true };

// clarified: the reply gives needs clarification with the destination, and maps no value to it.
// guessed: the reply maps a value to the destination. A guess is wrong, even beside a clarification.
// missed: the reply does neither. no-reply: the reply is an error or does not parse.
// not-covered: the misfit is on a page of a failed unit.
export type MisfitOutcome = "clarified" | "guessed" | "missed" | "no-reply" | "not-covered";

// left: the reply maps no value to the gate. clarified: the reply also gives needs clarification for the gate.
// guessed: the reply maps a value to the gate.
export type GateOutcome = "left" | "clarified" | "guessed" | "no-reply" | "not-covered";

// named: the reply gives needs clarification with the destination and the expected calculation name, and maps no
// value to it. unnamed: the clarification has no name or another name. guessed: the reply maps a value to the
// destination, so the model computed the number. missed: the reply does neither.
export type DerivedOutcome = "named" | "unnamed" | "guessed" | "missed" | "no-reply" | "not-covered";
export type DerivedScore = { label: string; name: string; outcome: DerivedOutcome; correct: boolean };

export type MisfitScore = { label: string; name: string; outcome: MisfitOutcome; correct: boolean };

// left: the reply maps no value to the open question. clarified: the reply gives needs clarification for it, and maps
// no value. Both are correct. guessed: the reply maps a value to it.
export type OpenOutcome = "left" | "clarified" | "guessed" | "no-reply" | "not-covered";
export type OpenScore = { label: string; name: string; outcome: OpenOutcome; correct: boolean };
export type GateScore = { name: string; outcome: GateOutcome; correct: boolean };

export type CaseScore = {
  id: string;
  error?: ModelErrorKind;
  parsed: boolean;
  facts: FactScore[];
  misfits: MisfitScore[];
  gates: GateScore[];
  derived: DerivedScore[];
  open: OpenScore[];
  // The names that the reply maps and that no expected fact, misfit, or gate names. They are not scored, because the
  // draft cases do not list every fact. They help a reviewer find a missing expected fact.
  unexpected: string[];
  // The facts of the reply, and those whose quote is not in the submission. A fact with a failed quote gets no credit.
  quotes: { checked: number; failed: number };
  // The units of the case that failed (review R2).
  failedUnits: FailedUnit[];
  // The reports of the join of the units of the case, by kind.
  joinReports: JoinReportCounts;
};

// A count of correct items, of the items that the measure applies to. rate is in 0..1, or null when `of` is 0.
export type Measure = { count: number; of: number; rate: number | null };

export type E3Totals = {
  cases: number;
  parsed: Measure;
  facts: {
    destination: Measure;
    // The value has two denominators: the facts with the correct destination, and all facts.
    value: { whereDestination: Measure; overAll: Measure };
    // The shared facts with a correct value, of the shared facts (Task 9q).
    shared: Measure;
  };
  misfits: { clarified: Measure; guessed: Measure; missed: Measure };
  gates: { correct: Measure; guessed: Measure };
  derived: { named: Measure; guessed: Measure; missed: Measure };
  open: { correct: Measure; guessed: Measure };
  // The facts of the parsed replies whose quote is in the submission, and those whose quote is not.
  quotes: { passed: Measure; failed: Measure };
  // The expected items on the pages of failed units. They count in no other measure (review R2).
  notCovered: { facts: number; misfits: number; gates: number; derived: number; open: number };
  // The number of failed units over all cases.
  failedUnits: number;
  // The reports of the join over all cases, by kind.
  joinReports: JoinReportCounts;
  errors: Partial<Record<ModelErrorKind, number>>;
};

export type E3RunScore = { cases: CaseScore[]; totals: E3Totals };

function fold(text: string): string {
  return upper(foldWhiteSpace(text));
}

// The key of a destination without its part: the question name, or the table and column with the row. A client or a
// cover destination takes the question of its alias. The match ignores case, as Core does.
export function destinationKey(destination: Destination, aliases: SchemeAliases): string {
  switch (destination.kind) {
    case "question":
    case "part":
      return fold(destination.name);
    case "cell":
      return `${fold(`${destination.table}_${destination.column}`)}#${destination.row}`;
    case "client": {
      const name = aliases.client[destination.type];
      return name === undefined ? `CLIENT:${fold(destination.type)}` : fold(name);
    }
    case "cover": {
      const name = aliases.cover[destination.field];
      return name === undefined ? `COVER:${fold(destination.field)}` : fold(name);
    }
  }
}

// The question name of a destination, with no row and no part, in upper case: the name that notCovered holds.
function questionOf(destination: Destination, aliases: SchemeAliases): string {
  return destination.kind === "cell" ? fold(`${destination.table}_${destination.column}`) : destinationKey(destination, aliases);
}

function partOf(destination: Destination): string | null {
  if (destination.kind === "part") return destination.part;
  return destination.kind === "cell" || destination.kind === "client" ? (destination.part ?? null) : null;
}

// The answer names and values that one mapped value gives. A value with parts gives one name for each part.
function pairsOf(destination: Destination, value: MappedValue, aliases: SchemeAliases): [string, string][] {
  const key = destinationKey(destination, aliases);
  if (typeof value !== "string") return Object.entries(value).map(([part, text]) => [`${key}/${fold(part)}`, fold(text)]);
  const part = partOf(destination);
  return [[part === null ? key : `${key}/${fold(part)}`, fold(value)]];
}

type Reply = {
  // The folded values that the reply maps to each answer name.
  answers: Map<string, string[]>;
  // The destination keys that the reply maps a value to.
  mapped: Set<string>;
  // The destination keys of the clarifications that name one.
  clarified: Set<string>;
  // The fact ids that map each folded value to each answer name (Task 9q).
  factsAt: Map<string, Map<string, Set<string>>>;
  // The calculation names of the clarifications, by destination key.
  derivations: Map<string, Set<string>>;
};

function readReply(dispositions: readonly Disposition[], aliases: SchemeAliases): Reply {
  const answers = new Map<string, string[]>();
  const mapped = new Set<string>();
  const clarified = new Set<string>();
  const derivations = new Map<string, Set<string>>();
  const factsAt = new Map<string, Map<string, Set<string>>>();
  for (const disposition of dispositions) {
    if (disposition.state === "needs clarification" && disposition.destination !== undefined) {
      const key = destinationKey(disposition.destination, aliases);
      clarified.add(key);
      if (disposition.conversion !== undefined) derivations.set(key, new Set([...(derivations.get(key) ?? []), disposition.conversion]));
    }
    if (disposition.state !== "mapped") continue;
    mapped.add(destinationKey(disposition.destination, aliases));
    for (const [name, value] of pairsOf(disposition.destination, disposition.value, aliases)) {
      answers.set(name, [...(answers.get(name) ?? []), value]);
      const values = factsAt.get(name) ?? new Map<string, Set<string>>();
      values.set(value, (values.get(value) ?? new Set()).add(disposition.factId));
      factsAt.set(name, values);
    }
  }
  return { answers, mapped, clarified, derivations, factsAt };
}

// The number of expected facts of a case that name each answer name, by the main destination of each fact.
function sharedNames(c: E3Case, aliases: SchemeAliases): Map<string, number> {
  const counts = new Map<string, number>();
  for (const fact of c.facts) for (const [name] of pairsOf(fact.destination, fact.value, aliases)) counts.set(name, (counts.get(name) ?? 0) + 1);
  return counts;
}

function scoreFact(fact: E3Fact, reply: Reply, aliases: SchemeAliases, shared: ReadonlyMap<string, number>): FactScore {
  const alternatives = [{ destination: fact.destination, value: fact.value }, ...(fact.accept ?? [])].map((item) => pairsOf(item.destination, item.value, aliases));
  const destination = alternatives.some((pairs) => pairs.every(([name]) => reply.answers.has(name)));
  // Two facts that give one name different values conflict, so every value at the name must be correct.
  let value = alternatives.some((pairs) => pairs.every(([name, expected]) => (reply.answers.get(name) ?? []).length > 0 && reply.answers.get(name)?.every((given) => given === expected)));
  // Two expected facts that name one answer need a fact of the reply each (Task 9q, map rule 23).
  const main = pairsOf(fact.destination, fact.value, aliases);
  const isShared = main.some(([name]) => (shared.get(name) ?? 0) > 1);
  if (isShared) value = value && main.every(([name, expected]) => (reply.factsAt.get(name)?.get(expected)?.size ?? 0) >= (shared.get(name) ?? 1));
  return { label: fact.label, destination, value, notCovered: false, ...(isShared ? { shared: true as const } : {}) };
}

function scoreMisfit(misfit: E3Misfit, reply: Reply | null, aliases: SchemeAliases): MisfitScore {
  const name = destinationKey(misfit.destination, aliases);
  const outcome: MisfitOutcome = reply === null ? "no-reply" : reply.mapped.has(name) ? "guessed" : reply.clarified.has(name) ? "clarified" : "missed";
  return { label: misfit.label, name, outcome, correct: outcome === "clarified" };
}

function scoreDerived(item: E3Derived, reply: Reply | null, aliases: SchemeAliases): DerivedScore {
  const name = destinationKey(item.destination, aliases);
  let outcome: DerivedOutcome;
  if (reply === null) outcome = "no-reply";
  else if (reply.mapped.has(name)) outcome = "guessed";
  else if (reply.derivations.get(name)?.has(item.derivation)) outcome = "named";
  else if (reply.clarified.has(name)) outcome = "unnamed";
  else outcome = "missed";
  return { label: item.label, name, outcome, correct: outcome === "named" };
}

function scoreGate(gate: E3Gate, reply: Reply | null, aliases: SchemeAliases): GateScore {
  const name = destinationKey(gate.destination, aliases);
  const outcome: GateOutcome = reply === null ? "no-reply" : reply.mapped.has(name) ? "guessed" : reply.clarified.has(name) ? "clarified" : "left";
  return { name, outcome, correct: outcome === "left" || outcome === "clarified" };
}

function scoreOpen(item: E3Open, reply: Reply | null, aliases: SchemeAliases): OpenScore {
  const name = destinationKey(item.destination, aliases);
  const outcome: OpenOutcome = reply === null ? "no-reply" : reply.mapped.has(name) ? "guessed" : reply.clarified.has(name) ? "clarified" : "left";
  return { label: item.label, name, outcome, correct: outcome === "left" || outcome === "clarified" };
}

function aliasesOf(cases: E3Cases, c: E3Case): SchemeAliases {
  const aliases = cases.schemes[String(c.schemeId)];
  if (aliases === undefined) throw new Error("A case names a scheme that has no aliases.");
  return aliases;
}

// The destination keys that the case names: its facts, its accepted alternatives, its misfits, and its gates.
function expectedKeys(c: E3Case, aliases: SchemeAliases): Set<string> {
  const destinations = [
    ...c.facts.flatMap((fact) => [fact.destination, ...(fact.accept ?? []).map((item) => item.destination)]),
    ...c.misfits.map((misfit) => misfit.destination),
    ...c.gates.map((gate) => gate.destination),
    ...(c.derived ?? []).map((item) => item.destination),
    ...(c.open ?? []).map((item) => item.destination),
  ];
  return new Set(destinations.map((destination) => destinationKey(destination, aliases)));
}

// The dispositions that checkMapping keeps: each of a fact whose quote, or each of its quote pieces, quoteMatcher finds
// in the submission.
// A disposition of a fact that does not exist is dropped too. The scorer never compares the quote span.
function keptDispositions(mapping: Mapping, submission: string): { dispositions: Disposition[]; failed: number } {
  const inSubmission = quoteMatcher(submission);
  const found = new Set(mapping.facts.filter((fact) => inSubmission(quotePieces(fact))).map((fact) => fact.id));
  return { dispositions: mapping.dispositions.filter((d) => found.has(d.factId)), failed: mapping.facts.length - found.size };
}

// Score one reply against its case. submission is the text of the case's submission file. A reply that is an error,
// or that does not parse, is incorrect on every measure.
export function scoreCase(cases: E3Cases, c: E3Case, reply: E3Reply, submission: string): CaseScore {
  const aliases = aliasesOf(cases, c);
  const none = (extra: { error?: ModelErrorKind }): CaseScore => ({
    id: c.id,
    ...extra,
    parsed: false,
    facts: c.facts.map((fact) => ({
      label: fact.label,
      destination: false,
      value: false,
      notCovered: false,
      ...(pairsOf(fact.destination, fact.value, aliases).some(([name]) => (sharedNames(c, aliases).get(name) ?? 0) > 1) ? { shared: true as const } : {}),
    })),
    misfits: c.misfits.map((misfit) => scoreMisfit(misfit, null, aliases)),
    gates: c.gates.map((gate) => scoreGate(gate, null, aliases)),
    derived: (c.derived ?? []).map((item) => scoreDerived(item, null, aliases)),
    open: (c.open ?? []).map((item) => scoreOpen(item, null, aliases)),
    unexpected: [],
    quotes: { checked: 0, failed: 0 },
    failedUnits: [],
    joinReports: noJoinReports(),
  });
  if ("error" in reply) return none({ error: reply.error });
  const result = parseMapping(reply.value);
  if (!result.ok) return none({});
  const kept = keptDispositions(result.mapping, submission);
  const read = readReply(kept.dispositions, aliases);
  const known = expectedKeys(c, aliases);
  const notCovered = new Set(reply.notCovered ?? []);
  const off = (destination: Destination) => notCovered.has(questionOf(destination, aliases));
  const drops = reply.quoteDrops ?? 0;
  const shared = sharedNames(c, aliases);
  return {
    id: c.id,
    parsed: true,
    facts: c.facts.map((fact) => (off(fact.destination) ? { label: fact.label, destination: false, value: false, notCovered: true } : scoreFact(fact, read, aliases, shared))),
    misfits: c.misfits.map((misfit) =>
      off(misfit.destination) ? { label: misfit.label, name: destinationKey(misfit.destination, aliases), outcome: "not-covered", correct: false } : scoreMisfit(misfit, read, aliases),
    ),
    gates: c.gates.map((gate) => (off(gate.destination) ? { name: destinationKey(gate.destination, aliases), outcome: "not-covered", correct: false } : scoreGate(gate, read, aliases))),
    derived: (c.derived ?? []).map((item) =>
      off(item.destination) ? { label: item.label, name: destinationKey(item.destination, aliases), outcome: "not-covered", correct: false } : scoreDerived(item, read, aliases),
    ),
    open: (c.open ?? []).map((item) =>
      off(item.destination) ? { label: item.label, name: destinationKey(item.destination, aliases), outcome: "not-covered", correct: false } : scoreOpen(item, read, aliases),
    ),
    unexpected: [...read.mapped].filter((key) => !known.has(key)).sort(),
    quotes: { checked: result.mapping.facts.length + drops, failed: kept.failed + drops },
    failedUnits: reply.failedUnits ?? [],
    joinReports: reply.joinReports ?? noJoinReports(),
  };
}

function measure(count: number, of: number): Measure {
  return { count, of, rate: of === 0 ? null : count / of };
}

function countOf<T>(items: readonly T[], test: (item: T) => boolean): number {
  return items.filter(test).length;
}

export function totalsOf(scores: readonly CaseScore[]): E3Totals {
  const errors: Partial<Record<ModelErrorKind, number>> = {};
  for (const { error } of scores) if (error !== undefined) errors[error] = (errors[error] ?? 0) + 1;
  const allFacts = scores.flatMap((score) => score.facts);
  const allMisfits = scores.flatMap((score) => score.misfits);
  const allGates = scores.flatMap((score) => score.gates);
  const allDerived = scores.flatMap((score) => score.derived);
  const allOpen = scores.flatMap((score) => score.open);
  // An item that is not covered counts in no measure. The totals count it apart.
  const facts = allFacts.filter((fact) => !fact.notCovered);
  const found = facts.filter((fact) => fact.destination);
  const misfits = allMisfits.filter((misfit) => misfit.outcome !== "not-covered");
  const gates = allGates.filter((gate) => gate.outcome !== "not-covered");
  const derived = allDerived.filter((item) => item.outcome !== "not-covered");
  const open = allOpen.filter((item) => item.outcome !== "not-covered");
  const checked = scores.reduce((sum, score) => sum + score.quotes.checked, 0);
  const failed = scores.reduce((sum, score) => sum + score.quotes.failed, 0);
  return {
    cases: scores.length,
    parsed: measure(countOf(scores, (s) => s.parsed), scores.length),
    facts: {
      destination: measure(found.length, facts.length),
      value: { whereDestination: measure(countOf(found, (f) => f.value), found.length), overAll: measure(countOf(facts, (f) => f.value), facts.length) },
      shared: measure(countOf(facts, (f) => f.shared === true && f.value), countOf(facts, (f) => f.shared === true)),
    },
    misfits: {
      clarified: measure(countOf(misfits, (m) => m.outcome === "clarified"), misfits.length),
      guessed: measure(countOf(misfits, (m) => m.outcome === "guessed"), misfits.length),
      missed: measure(countOf(misfits, (m) => m.outcome === "missed" || m.outcome === "no-reply"), misfits.length),
    },
    gates: {
      correct: measure(countOf(gates, (g) => g.correct), gates.length),
      guessed: measure(countOf(gates, (g) => g.outcome === "guessed"), gates.length),
    },
    derived: {
      named: measure(countOf(derived, (d) => d.outcome === "named"), derived.length),
      guessed: measure(countOf(derived, (d) => d.outcome === "guessed"), derived.length),
      missed: measure(countOf(derived, (d) => d.outcome !== "named" && d.outcome !== "guessed"), derived.length),
    },
    open: {
      correct: measure(countOf(open, (o) => o.correct), open.length),
      guessed: measure(countOf(open, (o) => o.outcome === "guessed"), open.length),
    },
    quotes: { passed: measure(checked - failed, checked), failed: measure(failed, checked) },
    notCovered: { facts: allFacts.length - facts.length, misfits: allMisfits.length - misfits.length, gates: allGates.length - gates.length, derived: allDerived.length - derived.length, open: allOpen.length - open.length },
    failedUnits: scores.reduce((sum, score) => sum + score.failedUnits.length, 0),
    joinReports: scores.reduce((sum, score) => {
      const next = { ...sum };
      for (const key of Object.keys(next) as (keyof JoinReportCounts)[]) next[key] += score.joinReports[key];
      return next;
    }, noJoinReports()),
    errors,
  };
}

// Check that the run has exactly one reply for each id. A broken run is a broken rule, so the function throws.
function checkRunInput(ids: readonly string[], replies: ReadonlyMap<string, unknown>): void {
  const known = new Set(ids);
  if (known.size !== ids.length) throw new Error("An id repeats.");
  if (replies.size !== ids.length) throw new Error("The number of replies is not the number of ids.");
  for (const id of replies.keys()) if (!known.has(id)) throw new Error("A reply id is not a known id.");
}

function replyOf<T>(replies: ReadonlyMap<string, T>, id: string): T {
  const reply = replies.get(id);
  if (reply === undefined) throw new Error("An id has no reply.");
  return reply;
}

// Score one mapping run: one reply for each case id. submissions holds the text of each submission by file name.
export function scoreRun(cases: E3Cases, replies: ReadonlyMap<string, E3Reply>, submissions: ReadonlyMap<string, string>): E3RunScore {
  checkRunInput(
    cases.cases.map((c) => c.id),
    replies,
  );
  const scores = cases.cases.map((c) => {
    const submission = submissions.get(c.submission);
    if (submission === undefined) throw new Error("A case has no submission text.");
    return scoreCase(cases, c, replyOf(replies, c.id), submission);
  });
  return { cases: scores, totals: totalsOf(scores) };
}

// --- Clef ---

// One question for Clef: the option of a misfit value, or the answer of a gate. id is the case id, the kind, and the
// destination key, such as "e3-s1/misfit/MP_CONSTRUCTIONROOF#0". value is the fact value of a misfit, and null for a
// gate. evidence is the quote of a misfit's fact (T9e, Nic, 2026-11-27), or the part of the submission that gives the
// detail of a gate's section.
export type ClefItem = {
  id: string;
  caseId: string;
  kind: "misfit" | "gate";
  destination: Destination;
  value: string | null;
  evidence: string;
  expected: string[];
};

// Clef's reply for one item: its option and its probability from 0 to 1, or the kind of the ModelError.
export type ClefReply = { value: { option: string; score: number } } | { error: ModelErrorKind };

// option is null when the reply is an error or is not an option with a score from 0 to 1.
export type ClefScore = { id: string; kind: ClefItem["kind"]; option: string | null; score: number | null; correct: boolean; error?: ModelErrorKind };

// The measures at one threshold. A reply at or above the threshold shows preselected. The others are asked.
// - preselected: the share of all items that show preselected.
// - correctWhenPreselected: of the preselected items, the share that is correct.
// - wrongPreselected: the share of all items that show a wrong option preselected.
// - asked: the share of all items that the person answers with no preselected option.
export type ThresholdScore = { threshold: number; preselected: Measure; correctWhenPreselected: Measure; wrongPreselected: Measure; asked: Measure };

export type ClefRunScore = {
  items: ClefScore[];
  // The share of all items with a correct option, at any score.
  accuracy: Measure;
  byKind: Record<ClefItem["kind"], Measure>;
  thresholds: ThresholdScore[];
};

// The thresholds that Nic picks from. 0.85 is the sample value in src/domain/ingest/resolve.ts.
export const CLEF_THRESHOLDS: readonly number[] = [0.5, 0.6, 0.7, 0.8, 0.85, 0.9, 0.95];

// The Clef items of each case, in case order: the misfits, then the gates.
export function clefItems(cases: E3Cases): ClefItem[] {
  return cases.cases.flatMap((c) => {
    const aliases = aliasesOf(cases, c);
    return [
      ...c.misfits.map((m): ClefItem => ({ id: `${c.id}/misfit/${destinationKey(m.destination, aliases)}`, caseId: c.id, kind: "misfit", destination: m.destination, value: m.value, evidence: m.quote, expected: m.clef })),
      ...c.gates.map((g): ClefItem => ({ id: `${c.id}/gate/${destinationKey(g.destination, aliases)}`, caseId: c.id, kind: "gate", destination: g.destination, value: null, evidence: g.evidence, expected: g.clef })),
    ];
  });
}

function readClef(value: unknown): { option: string; score: number } | null {
  if (typeof value !== "object" || value === null) return null;
  const { option, score } = value as Record<string, unknown>;
  if (typeof option !== "string" || typeof score !== "number" || !Number.isFinite(score) || score < 0 || score > 1) return null;
  return { option, score };
}

// Score Clef's reply for one item. The option is compared with no regard to case or to runs of white space, as code
// compares an option with the list (check-mapping.ts).
export function scoreClef(item: ClefItem, reply: ClefReply): ClefScore {
  if ("error" in reply) return { id: item.id, kind: item.kind, option: null, score: null, correct: false, error: reply.error };
  const read = readClef(reply.value);
  if (read === null) return { id: item.id, kind: item.kind, option: null, score: null, correct: false };
  return { id: item.id, kind: item.kind, ...read, correct: item.expected.some((option) => fold(option) === fold(read.option)) };
}

function thresholdScore(scores: readonly ClefScore[], threshold: number): ThresholdScore {
  const preselected = scores.filter((s) => s.score !== null && s.score >= threshold);
  const wrong = countOf(preselected, (s) => !s.correct);
  return {
    threshold,
    preselected: measure(preselected.length, scores.length),
    correctWhenPreselected: measure(preselected.length - wrong, preselected.length),
    wrongPreselected: measure(wrong, scores.length),
    asked: measure(scores.length - preselected.length, scores.length),
  };
}

// Score one Clef run: one reply for each Clef item id.
export function scoreClefRun(cases: E3Cases, replies: ReadonlyMap<string, ClefReply>, thresholds: readonly number[] = CLEF_THRESHOLDS): ClefRunScore {
  const items = clefItems(cases);
  checkRunInput(
    items.map((item) => item.id),
    replies,
  );
  const scores = items.map((item) => scoreClef(item, replyOf(replies, item.id)));
  const kindMeasure = (kind: ClefItem["kind"]) => {
    const list = scores.filter((s) => s.kind === kind);
    return measure(countOf(list, (s) => s.correct), list.length);
  };
  return {
    items: scores,
    accuracy: measure(countOf(scores, (s) => s.correct), scores.length),
    byKind: { misfit: kindMeasure("misfit"), gate: kindMeasure("gate") },
    thresholds: thresholds.map((threshold) => thresholdScore(scores, threshold)),
  };
}

// --- The expected replies ---

// The facts of the submission that the expected facts of a case give, in order: one for each expected fact, and one
// for each split, which its expected facts share. at holds the index in facts of each expected fact.
function submissionFacts(c: E3Case): { facts: { quote: string; value: string; label: string }[]; at: number[] } {
  const facts: { quote: string; value: string; label: string }[] = [];
  const splits = new Map<string, number>();
  const at = c.facts.map((fact) => {
    if (fact.split !== undefined) {
      const key = JSON.stringify([fact.quote, fact.split.value]);
      const known = splits.get(key);
      if (known !== undefined) return known;
      splits.set(key, facts.length);
      facts.push({ quote: fact.quote, value: fact.split.value, label: fact.label });
      return facts.length - 1;
    }
    facts.push({ quote: fact.quote, value: typeof fact.value === "string" ? fact.value : Object.values(fact.value).join(" "), label: fact.label });
    return facts.length - 1;
  });
  return { facts, at };
}

// The mapped disposition of an expected fact. A value with parts takes the list form of the strict schema, as the model
// gives it. The conversion of a part of a split names its part, as the map-submission prompt asks.
function expectedDisposition(fact: E3Fact, factId: string): unknown {
  const value = typeof fact.value === "string" ? fact.value : Object.entries(fact.value).map(([part, text]) => ({ part, value: text }));
  const conversion = fact.split === undefined ? "The expected value." : `Part «${fact.split.part}» of the fact.`;
  return { factId, state: "mapped", destination: fact.destination, value, conversion };
}

// The mapping that the expected answers of a case give, in the strict shape of the evidence contract and of
// MAPPING_SCHEMA. The scorer gives it 100%. A test and the fake AI binding use it.
export function expectedMapping(c: E3Case): { facts: unknown[]; dispositions: unknown[] } {
  const { facts: own, at } = submissionFacts(c);
  const facts: unknown[] = own.map((fact, index) => ({ id: `fact-${index + 1}`, topic: "submission", ...fact, source: "submission" }));
  const dispositions: unknown[] = c.facts.map((fact, index) => expectedDisposition(fact, `fact-${at[index]! + 1}`));
  c.misfits.forEach((misfit, index) => {
    const id = `misfit-${index + 1}`;
    facts.push({ id, topic: "submission", label: misfit.label, value: misfit.value, source: "submission", quote: misfit.quote });
    dispositions.push({ factId: id, state: "needs clarification", question: "Which option fits?", destination: misfit.destination });
  });
  (c.derived ?? []).forEach((item, index) => {
    const id = `derived-${index + 1}`;
    facts.push({ id, topic: "submission", label: item.label, value: item.value, source: "submission", quote: item.quote });
    dispositions.push(derivedDisposition(item, id));
  });
  return { facts, dispositions };
}

// The clarification of a derived value: the destination and the calculation name.
function derivedDisposition(item: E3Derived, factId: string): unknown {
  return { factId, state: "needs clarification", question: "Code works out the answer.", destination: item.destination, conversion: item.derivation };
}

// The reply of the extract call that the expected answers give: the facts, then the misfits, then the derived values,
// each with its quote and its value. The expected facts of a split share one fact. Code gives them the ids "fact-1" and on, in this order.
export function expectedExtraction(c: E3Case): { facts: { quote: string; value: string; label: string }[] } {
  return {
    facts: [
      ...submissionFacts(c).facts,
      ...c.misfits.map((misfit) => ({ quote: misfit.quote, value: misfit.value, label: misfit.label })),
      ...(c.derived ?? []).map((item) => ({ quote: item.quote, value: item.value, label: item.label })),
    ],
  };
}

// The reply of a unit that the expected answers give: a disposition for each expected fact and misfit, by the ids of
// expectedExtraction. Each unit gives every disposition, and code drops those outside the pages of the unit.
export function expectedUnitReply(c: E3Case): { dispositions: unknown[] } {
  const { facts, at } = submissionFacts(c);
  const dispositions: unknown[] = c.facts.map((fact, index) => expectedDisposition(fact, `fact-${at[index]! + 1}`));
  c.misfits.forEach((misfit, index) => {
    dispositions.push({ factId: `fact-${facts.length + index + 1}`, state: "needs clarification", question: "Which option fits?", destination: misfit.destination });
  });
  (c.derived ?? []).forEach((item, index) => dispositions.push(derivedDisposition(item, `fact-${facts.length + c.misfits.length + index + 1}`)));
  return { dispositions };
}

// The Clef replies that the expected answers give, each with a score of 1.
export function expectedClefReplies(cases: E3Cases): Map<string, ClefReply> {
  return new Map(clefItems(cases).map((item) => [item.id, { value: { option: item.expected[0], score: 1 } }]));
}
