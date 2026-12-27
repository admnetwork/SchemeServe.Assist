import { useCallback, useMemo, useState } from "react";
import type { Specification } from "../../domain/scheme-doc/document";
import { insurersOf, insurerVersion } from "../../domain/scheme-doc/insurer";
import { insurerSpecification } from "../../domain/scheme-doc/insurer-document";
import { amountsIn, othersIn, otherInsurerSearch, withDecisions, type Decision } from "../../domain/scheme-doc/other-insurer-check";
import type { SchemeSummary } from "../../domain/scheme-doc/summary";
import { withSummary } from "../../domain/scheme-doc/summary-section";
import type { SchemeFacts } from "../../domain/scheme-doc/types";

// The reader of the document, and the version for one insurer (slice 13 Task 34). Each choice is for one read of the scheme. It goes with a
// new read. Assist picks no insurer, no note, no answer, and no decision for the person.

export type Reader = "internal" | "insurer";
type Choices = Readonly<{ facts?: SchemeFacts; reader: Reader; insurerId?: number; ratingValues?: boolean; notes: ReadonlySet<string>; decisions: ReadonlyMap<string, Decision>; looked?: string }>;

const START: Choices = { reader: "internal", notes: new Set(), decisions: new Map() };

// document is the internal document of the last read.
export function useInsurerVersion(document: Specification | undefined) {
  const [last, setChoices] = useState<Choices>(START);
  const facts = document?.facts;
  const made = document?.made;
  const choices = last.facts === facts ? last : START;
  const { reader, insurerId, ratingValues, notes } = choices;
  const change = useCallback((next: Partial<Choices>) => setChoices((old) => ({ ...(old.facts === facts ? old : START), facts, ...next })), [facts]);
  const isInsurer = reader === "insurer";
  // No answer gives the facts of the answer No, so the answer No does not drop the summary.
  const hasValues = ratingValues === true;
  const insurers = useMemo(() => (facts === undefined ? [] : insurersOf(facts)), [facts]);
  const version = useMemo(
    () => (!isInsurer || facts === undefined || insurerId === undefined ? undefined : insurerVersion(facts, { insurerId, notes, ratingValues: hasValues })),
    [isInsurer, facts, insurerId, notes, hasValues],
  );
  const own = useMemo(() => {
    if (version === undefined || facts === undefined || made === undefined) return undefined;
    return { version, search: otherInsurerSearch(facts, version), document: insurerSpecification(version, made, hasValues) };
  }, [version, facts, made, hasValues]);
  return { choices, change, insurers, isInsurer, own };
}
export type InsurerState = ReturnType<typeof useInsurerVersion>;

// The document for the file, with the summary and the decisions of the person. waits is empty when the person can download it.
export type Wait = "values" | "matches" | "looked";

export function useInsurerFile({ choices, own }: InsurerState, summary: SchemeSummary | undefined) {
  const { decisions, ratingValues, looked } = choices;
  const whole = useMemo(() => (own === undefined ? undefined : summary === undefined ? own.document : withSummary(own.document, summary)), [own, summary]);
  const found = useMemo(
    () => (own === undefined || whole === undefined ? undefined : { matches: othersIn(whole, own.search), amounts: ratingValues === true ? [] : amountsIn(whole) }),
    [own, whole, ratingValues],
  );
  const made = useMemo(() => {
    if (own === undefined || whole === undefined) return undefined;
    // The page shows the same texts as the file. The summary has a card of its own there.
    return { document: withDecisions(whole, own.search, decisions), shown: withDecisions(own.document, own.search, decisions), search: own.search };
  }, [own, whole, decisions]);
  if (own === undefined || found === undefined || made === undefined) return undefined;
  const open = found.matches.filter(({ key }) => !decisions.has(key)).length;
  const blind = own.search.blind.join("\n");
  const hasLooked = blind === "" || looked === blind;
  const waits: Wait[] = [...(ratingValues === undefined ? ["values" as const] : []), ...(open > 0 ? ["matches" as const] : []), ...(hasLooked ? [] : ["looked" as const])];
  return { ...found, ...made, open, blind, hasLooked, waits };
}
export type InsurerFile = NonNullable<ReturnType<typeof useInsurerFile>>;
