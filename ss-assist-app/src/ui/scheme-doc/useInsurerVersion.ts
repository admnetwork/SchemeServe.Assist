import { useCallback, useMemo, useState } from "react";
import { specificationMarkdown, type Specification } from "../../domain/scheme-doc/document";
import { insurersOf, insurerVersion, ratingsWithout, type InsurerChoice, type InsurerVersion } from "../../domain/scheme-doc/insurer";
import { fixedTexts, insurerSpecification } from "../../domain/scheme-doc/insurer-document";
import { countedPlaces, amountsIn, amountsInSummary, asksIn, decisionOf, keptTexts, LEAVE, leavesOf, markdownTexts, insurerWordPlaces, othersIn, othersInSummary, othersNow, otherInsurerSearch, placesOf, fieldsOf, placesToSee, warningsIn, writtenField, withoutSentences, type Decisions, type Match, type WordPlaces } from "../../domain/scheme-doc/other-insurer-check";
import type { SchemeSummary } from "../../domain/scheme-doc/summary";
import { withSummary } from "../../domain/scheme-doc/summary-section";
import type { SchemeFacts } from "../../domain/scheme-doc/types";

// The reader of the document, and the version for one insurer (slice 13 Task 34). Each choice is for one read of the scheme. It goes with a
// new read. Assist picks no insurer, no note, no answer, and no decision for the person.

export type Reader = "internal" | "insurer" | "build";
type Choices = Readonly<{ facts?: SchemeFacts; reader: Reader; insurerId?: number; ratingValues?: boolean; notes: ReadonlySet<string>; decisions: Decisions; looked?: ReadonlySet<string> }>;

const START: Choices = { reader: "internal", notes: new Set(), decisions: new Map() };
const NO_LEAVES = "[]";

// Where the person left an item out, when that is not at the match itself. gone: it needs an item that stays out.
export type Out = "matches" | "amounts" | "summary" | "gone";
type Outs = ReadonlyMap<string, Out>;
const rootOf = ({ removes = "" }: Match): string => removes.split(":")[0]!;
const sentenceOf = ({ key }: Match): string => key.slice(key.indexOf(":sentence:"));
// True when a decision to leave out one takes the text of the other away.
const takes = (one: Match, other: Match): boolean => (one.removes === undefined || other.removes === undefined ? one.removes === other.removes && sentenceOf(one) === sentenceOf(other) : one.removes === other.removes || one.removes === rootOf(other));
function outsOf(blocks: readonly { block: Out; items: readonly Match[] }[], decisions: Decisions): Map<string, Out> {
  const left = blocks.flatMap(({ block, items }) => items.filter((match) => decisionOf(match, decisions) === "leave").map((match) => ({ block, match })));
  return new Map(blocks.flatMap(({ items }) => items.flatMap((match) => {
    if (decisionOf(match, decisions) === "leave") return [];
    const by = left.find((one) => one.match.key !== match.key && takes(one.match, match));
    return by === undefined ? [] : [[match.key, by.block] as const];
  })));
}
const isOpen = (match: Match, decisions: Decisions, outs: Outs): boolean => decisionOf(match, decisions) === undefined && !outs.has(match.key);

// A place of a word. The numbers of the items can change with a decision, and that gives no new place.
const placeKey = (word: string, text: string): string => `${word}\n${text.replace(/((?:question|page|rule|endorsement|rating) )\d+/gi, "$1")}`;
export type WordLine = Readonly<{ text: string; count: number; isNew: boolean }>;
// see has the lines that the person must look at. normal has the other uses of the word.
export type WordToSee = Pick<WordPlaces, "word" | "of"> & Readonly<{ see: readonly WordLine[]; normal: readonly WordLine[]; isOpen: boolean }>;
function wordToSee(places: WordPlaces, looked: ReadonlySet<string> | undefined): WordToSee {
  const { word, of } = places;
  const must = new Set(placesToSee(places));
  const isSeen = (text: string) => looked?.has(placeKey(word, text)) ?? false;
  const see = countedPlaces([...must]).map((line) => ({ ...line, isNew: looked !== undefined && !isSeen(line.text) }));
  return { word, of, see: [...see.filter(({ isNew }) => isNew), ...see.filter(({ isNew }) => !isNew)], normal: countedPlaces(places.places.filter((place) => !must.has(place))).map((line) => ({ ...line, isNew: false })), isOpen: see.some(({ text }) => !isSeen(text)) };
}

// What the panel makes of a version: the product specification, or the scheme tables (slice 13 Task 46). all has the facts of all insurers.
// - fixed: the texts that Assist itself writes in it.
// - texts: each text of it.
// - only: the version with no fact that the output cannot show. The search still knows each item that stays out.
// - hasRatings: the output has the values of the ratings.
export type InsurerOutput<Made> = Readonly<{
  make: (version: InsurerVersion, made: Date, hasValues: boolean, all: SchemeFacts) => Made;
  fixed: (version: InsurerVersion, made: Date, hasValues: boolean, all: SchemeFacts) => string[];
  texts: (document: Made) => string[];
  only: (version: InsurerVersion) => InsurerVersion;
  hasRatings: boolean;
}>;
const SPECIFICATION: InsurerOutput<Specification> = { make: insurerSpecification, fixed: fixedTexts, texts: (document) => markdownTexts(specificationMarkdown(document)), only: (version) => version, hasRatings: true };

export const useInsurerVersion = (document: Specification | undefined) => useInsurerOutput(document, SPECIFICATION);

// document has the facts of the last read. output must be the same object in each render.
export function useInsurerOutput<Made>(document: Pick<Specification, "facts" | "made"> | undefined, output: InsurerOutput<Made>) {
  const [last, setChoices] = useState<Choices>(START);
  const facts = document?.facts;
  const made = document?.made;
  const choices = last.facts === facts ? last : START;
  const { reader, insurerId, ratingValues, notes, decisions } = choices;
  // A function gets the choices at the time of the change, because a question can stand between the press and the change.
  const change = useCallback(
    (next: Partial<Choices> | ((now: Choices) => Partial<Choices>)) =>
      setChoices((old) => {
        const now = old.facts === facts ? old : START;
        return { ...now, facts, ...(typeof next === "function" ? next(now) : next) };
      }),
    [facts],
  );
  const isInsurer = reader === "insurer";
  // No answer gives the facts of the answer No, so the answer No does not drop the summary.
  const hasValues = ratingValues === true;
  const insurers = useMemo(() => (facts === undefined ? [] : insurersOf(facts)), [facts]);
  // The version before the decisions. Its matches stay on the page after a decision, so the person can change it.
  const before = useMemo(
    () => (!isInsurer || facts === undefined || insurerId === undefined ? undefined : insurerVersion(facts, { insurerId, notes, ratingValues: hasValues })),
    [isInsurer, facts, insurerId, notes, hasValues],
  );
  // One text for the same decisions, so a decision that changes no fact keeps the summary.
  const leaves = JSON.stringify(leavesOf(decisions, hasValues));
  const whole = useMemo(() => {
    if (before === undefined || facts === undefined || made === undefined) return undefined;
    const versionOf = (leave: InsurerChoice["leave"]) => insurerVersion(facts, { insurerId: before.insurer.insurerId, notes, ratingValues: hasValues, leave });
    const all = JSON.parse(leaves) as string[];
    const full = leaves === NO_LEAVES ? before : versionOf(all);
    const [first, version] = [output.only(before), output.only(full)];
    const fixed = output.fixed(version, made, hasValues, facts);
    const search = otherInsurerSearch(facts, full, fixed);
    const document = output.make(version, made, hasValues, facts);
    // The texts for the places of the normal words, with no text that Assist wrote.
    const own = new Set(fixed);
    const texts = output.texts(document).filter((text) => !own.has(text));
    const fields = fieldsOf(version);
    const matches = [...asksIn(first, facts), ...othersNow(first, version, facts, search)];
    const amounts = hasValues ? [] : amountsIn(first, facts);
    // An item that had a match only after another decision, and that the person then left out. It stays in view, so the person can take it back.
    const known = new Set([...matches, ...amounts].map(({ removes }) => removes));
    const lost = new Set(all.filter((one) => !known.has(one)));
    if (lost.size > 0) matches.push(...othersIn(output.only(versionOf(all.filter((one) => !lost.has(one)))), facts, search).filter(({ removes }) => lost.has(removes!)));
    return { version, search, document, fields, places: placesOf(search, version.insurer, texts, fields), matches, amounts, ratings: hasValues && output.hasRatings ? ratingsWithout(facts, version) : undefined };
  }, [before, facts, made, hasValues, notes, leaves, output]);
  const own = useMemo(() => {
    if (whole === undefined) return undefined;
    const inside = new Set(whole.version.origins);
    const outs = outsOf([{ block: "matches", items: whole.matches }, { block: "amounts", items: whole.amounts }], decisions);
    // An item that went out with another item needs no decision. A decision of the person stays in view.
    const isShown = (match: Match) => {
      if (outs.has(match.key) || decisions.get(match.key) === LEAVE || inside.has(Number(rootOf(match)))) return true;
      if (decisionOf(match, decisions) === undefined) return false;
      outs.set(match.key, "gone");
      return true;
    };
    return { ...whole, matches: whole.matches.filter(isShown), amounts: whole.amounts.filter(isShown), outs };
  }, [whole, decisions]);
  const open = own?.matches.filter((match) => isOpen(match, decisions, own.outs)).length ?? 0;
  // True when the new decisions give other facts, so they drop the summary.
  const alters = (next: Decisions): boolean => JSON.stringify(leavesOf(next, hasValues)) !== leaves;
  return { choices, change, insurers, isInsurer, own, open, alters };
}
export type InsurerState<Made = unknown> = ReturnType<typeof useInsurerOutput<Made>>;

// The document for the file, with the summary and the decisions of the person. waits is empty when the person can download it.
export type Wait = "values" | "matches" | "warnings" | "looked";

export const useInsurerFile = (state: InsurerState<Specification>, given: SchemeSummary | undefined) => useOutputFile(state, given, withSummary);

// add puts the summary in the output.
export function useOutputFile<Made>({ choices, own, open: openFacts }: InsurerState<Made>, given: SchemeSummary | undefined, add: (document: Made, summary: SchemeSummary) => Made) {
  const { decisions, ratingValues, looked } = choices;
  const inSummary = useMemo(() => (own === undefined || given === undefined ? { matches: [], amounts: [], warnings: [] } : { matches: othersInSummary(given, own.search), warnings: warningsIn(given), amounts: ratingValues === true ? [] : amountsInSummary(given) }), [own, given, ratingValues]);
  const made = useMemo(() => {
    if (own === undefined) return undefined;
    const matches = [...own.matches, ...inSummary.matches];
    const amounts = [...own.amounts, ...inSummary.amounts];
    const summary = given && withoutSentences(given, [...matches, ...amounts, ...inSummary.warnings], decisions);
    const outs: Outs = new Map([...own.outs, ...outsOf([{ block: "matches", items: inSummary.matches }, { block: "amounts", items: inSummary.amounts }, { block: "summary", items: inSummary.warnings }], decisions)]);
    // The keys of the sentences that a decision takes out of the document.
    const leftSentences = new Set(summary?.sentences.flatMap(({ key, text }, index) => (text === "" && given!.sentences[index]!.text !== "" ? [key] : [])));
    return { matches, amounts, warnings: inSummary.warnings, leftSentences, outs, document: summary === undefined ? own.document : add(own.document, summary), kept: keptTexts(own.version, summary, own.search, matches, decisions) };
  }, [own, given, inSummary, decisions, add]);
  const words = useMemo(() => {
    if (own === undefined) return [];
    const sentences = given?.sentences.map(({ text }) => text) ?? [];
    // A person can write about another insurer.
    const edited = given?.sentences.flatMap(({ text, isEdited }) => (isEdited ? [writtenField(text)] : [])) ?? [];
    const more = placesOf(own.search, own.version.insurer, sentences, [...own.fields, ...edited]);
    return [...own.places.map((one, index) => ({ ...one, places: [...one.places, ...more[index]!.places] })), ...insurerWordPlaces(own.version, sentences).filter(({ places }) => places.length > 0)];
  }, [own, given]);
  if (own === undefined || made === undefined) return undefined;
  const openIn = (matches: readonly Match[]) => matches.filter((match) => isOpen(match, decisions, made.outs)).length;
  const [open, openWarnings] = [openFacts + openIn(inSummary.matches), openIn(made.warnings)];
  const toLook = words.filter(({ places }) => places.length > 0).map((one) => wordToSee(one, looked));
  const { unknown } = own.search;
  // What the person must look at. A new place, a new word, or a new line about an insurer asks again. A place that goes away does not.
  const sight = [...unknown, ...toLook.flatMap(({ word, see }) => see.map(({ text }) => placeKey(word, text)))];
  const openWords = [...unknown.filter((text) => !looked?.has(text)), ...toLook.filter((one) => one.isOpen)].length;
  const newPlaces = toLook.flatMap(({ see }) => see.filter(({ isNew }) => isNew)).length;
  const hasLooked = openWords === 0;
  const waits: Wait[] = [...(ratingValues === undefined ? ["values" as const] : []), ...(open > 0 ? ["matches" as const] : []), ...(openWarnings > 0 ? ["warnings" as const] : []), ...(hasLooked ? [] : ["looked" as const])];
  const look = () => new Set([...(looked ?? []), ...sight]);
  return { ...made, shown: own.document, search: own.search, open, openWarnings, toLook, unknown, sight, openWords, newPlaces, look, notThere: words.filter(({ places }) => places.length === 0).map(({ word }) => word), hasLooked, waits };
}
export type InsurerFile<Made = unknown> = NonNullable<ReturnType<typeof useOutputFile<Made>>>;
