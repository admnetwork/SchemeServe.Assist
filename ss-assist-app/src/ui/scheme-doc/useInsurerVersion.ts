import { useCallback, useMemo, useState } from "react";
import { specificationMarkdown, type Specification } from "../../domain/scheme-doc/document";
import { insurersOf, insurerVersion } from "../../domain/scheme-doc/insurer";
import { fixedTexts, insurerSpecification } from "../../domain/scheme-doc/insurer-document";
import { amountsIn, amountsInSummary, asksIn, decisionOf, keptTexts, LEAVE, leavesOf, markdownTexts, insurerWordPlaces, othersIn, othersInSummary, othersNow, otherInsurerSearch, placesOf, withoutSentences, type Decisions, type Match } from "../../domain/scheme-doc/other-insurer-check";
import type { SchemeSummary } from "../../domain/scheme-doc/summary";
import { withSummary } from "../../domain/scheme-doc/summary-section";
import type { SchemeFacts } from "../../domain/scheme-doc/types";

// The reader of the document, and the version for one insurer (slice 13 Task 34). Each choice is for one read of the scheme. It goes with a
// new read. Assist picks no insurer, no note, no answer, and no decision for the person.

export type Reader = "internal" | "insurer";
type Choices = Readonly<{ facts?: SchemeFacts; reader: Reader; insurerId?: number; ratingValues?: boolean; notes: ReadonlySet<string>; decisions: Decisions; looked?: string }>;

const START: Choices = { reader: "internal", notes: new Set(), decisions: new Map() };
const NO_LEAVES = "[]";

// document is the internal document of the last read.
export function useInsurerVersion(document: Specification | undefined) {
  const [last, setChoices] = useState<Choices>(START);
  const facts = document?.facts;
  const made = document?.made;
  const choices = last.facts === facts ? last : START;
  const { reader, insurerId, ratingValues, notes, decisions } = choices;
  const change = useCallback((next: Partial<Choices>) => setChoices((old) => ({ ...(old.facts === facts ? old : START), facts, ...next })), [facts]);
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
    const version = leaves === NO_LEAVES ? before : insurerVersion(facts, { insurerId: before.insurer.insurerId, notes, ratingValues: hasValues, leave: JSON.parse(leaves) as string[] });
    const fixed = fixedTexts(version, made, hasValues);
    const search = otherInsurerSearch(facts, version, fixed);
    const document = insurerSpecification(version, made, hasValues);
    // The texts for the places of the normal words, with no text that Assist wrote.
    const own = new Set(fixed);
    const texts = markdownTexts(specificationMarkdown(document)).filter((text) => !own.has(text));
    const matches = [...asksIn(before, facts), ...othersNow(before, version, facts, search)];
    const amounts = hasValues ? [] : amountsIn(before, facts);
    // An item that had a match only after another decision, and that the person then left out. It stays in view, so the person can take it back.
    const known = new Set([...matches, ...amounts].map(({ removes }) => removes));
    const all = JSON.parse(leaves) as string[];
    const lost = new Set(all.filter((one) => !known.has(one)));
    if (lost.size > 0) matches.push(...othersIn(insurerVersion(facts, { insurerId: before.insurer.insurerId, notes, ratingValues: hasValues, leave: all.filter((one) => !lost.has(one)) }), facts, search).filter(({ removes }) => lost.has(removes!)));
    return { version, search, document, places: placesOf(search, version.insurer, texts), matches, amounts };
  }, [before, facts, made, hasValues, notes, leaves]);
  const own = useMemo(() => {
    if (whole === undefined) return undefined;
    const [inside, left] = [new Set(whole.version.origins), new Set(JSON.parse(leaves) as string[])];
    // An item that went out for another reason needs no decision. A decision of the person stays in view.
    const isShown = ({ key, removes = "" }: Match) => decisions.get(key) === LEAVE || (inside.has(Number(removes.split(":")[0])) && !left.has(removes));
    return { ...whole, matches: whole.matches.filter(isShown), amounts: whole.amounts.filter(isShown) };
  }, [whole, leaves, decisions]);
  const open = own?.matches.filter((match) => decisionOf(match, decisions) === undefined).length ?? 0;
  // True when the new decisions give other facts, so they drop the summary.
  const alters = (next: Decisions): boolean => JSON.stringify(leavesOf(next, hasValues)) !== leaves;
  return { choices, change, insurers, isInsurer, own, open, alters };
}
export type InsurerState = ReturnType<typeof useInsurerVersion>;

// The document for the file, with the summary and the decisions of the person. waits is empty when the person can download it.
export type Wait = "values" | "matches" | "looked";

export function useInsurerFile({ choices, own, open: openFacts }: InsurerState, given: SchemeSummary | undefined) {
  const { decisions, ratingValues, looked } = choices;
  const inSummary = useMemo(() => (own === undefined || given === undefined ? { matches: [], amounts: [] } : { matches: othersInSummary(given, own.search), amounts: ratingValues === true ? [] : amountsInSummary(given) }), [own, given, ratingValues]);
  const made = useMemo(() => {
    if (own === undefined) return undefined;
    const matches = [...own.matches, ...inSummary.matches];
    const amounts = [...own.amounts, ...inSummary.amounts];
    const summary = given && withoutSentences(given, [...matches, ...amounts], decisions);
    return { matches, amounts, document: summary === undefined ? own.document : withSummary(own.document, summary), kept: keptTexts(own.version, summary, own.search, matches, decisions) };
  }, [own, given, inSummary, decisions]);
  const words = useMemo(() => {
    if (own === undefined) return [];
    const sentences = given?.sentences.map(({ text }) => text) ?? [];
    const more = placesOf(own.search, own.version.insurer, sentences);
    return [...own.places.map((one, index) => ({ ...one, places: [...one.places, ...more[index]!.places] })), ...insurerWordPlaces(own.version, sentences).filter(({ places }) => places.length > 0)];
  }, [own, given]);
  if (own === undefined || made === undefined) return undefined;
  const open = openFacts + inSummary.matches.filter((match) => decisionOf(match, decisions) === undefined).length;
  // What the person must look at. A new place, or a new word, asks again.
  const toLook = words.filter(({ places }) => places.length > 0);
  const { unknown } = own.search;
  const sight = toLook.length + unknown.length === 0 ? "" : JSON.stringify([unknown, toLook]);
  const hasLooked = sight === "" || looked === sight;
  const waits: Wait[] = [...(ratingValues === undefined ? ["values" as const] : []), ...(open > 0 ? ["matches" as const] : []), ...(hasLooked ? [] : ["looked" as const])];
  return { ...made, shown: own.document, search: own.search, open, toLook, unknown, sight, notThere: words.filter(({ places }) => places.length === 0).map(({ word }) => word), hasLooked, waits };
}
export type InsurerFile = NonNullable<ReturnType<typeof useInsurerFile>>;
