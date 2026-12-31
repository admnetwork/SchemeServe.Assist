import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createApiClient, type ApiClient } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import { StaleSessionError, type Session } from "../../client/session";
import type { TargetStatus } from "../../domain/case/statuses";
import type { AgentAnswers } from "../../domain/formula/evaluate";
import type { CaseRead } from "../../domain/rule-test/case";
import { consequencesOf, type Consequences } from "../../domain/rule-test/consequences";
import { isPublishedSetNotRead, loadRules, rulesNotReadText, type RulesData } from "../rules/useRules";
import { defaultInsurer, loadCase } from "../rules/useRuleTest";
import type { OpenSchemeRef } from "../loop";
import type { OpenCase } from "./useOpenCase";

// The Load of the consequences block of a status proposal. Plan Task 11.
// When a proposal opens, Assist reads the rules of the case's scheme with loadRules, and the matrix and the endorsements
// of the case record with loadCase, as the slice 3 rule test does. The answers come from the open case. Each read is
// a GET. A read gives one result for each scheme open or case open, and a failed read is not tried again.
// The rules and the case parts stay in React state only. An answer to a question is held for its proposal only,
// never stored, and never changes the record.

export const CONSEQUENCES_LOAD_TEXT = {
  unexpected: "Assist stopped because of an unexpected error, so it did not run the rule test.",
} as const;

type RulesRead = { kind: "read"; data: RulesData } | { kind: "not-read"; text: string };
type PartsRead = { kind: "read"; read: CaseRead; matrixInsurers: number[] | null; notRead: string[] } | { kind: "not-read"; text: string };

// One proposal: the target, the reads, and the answers of the person.
type Entry = {
  target: TargetStatus;
  rules: RulesRead | null;
  parts: PartsRead | null;
  answers: AgentAnswers;
  // The Agent fields in the order that the person answered them. The number of a question is its place here.
  questionOrder: string[];
};

export type ConsequencesView =
  | { kind: "reading"; target: TargetStatus }
  | { kind: "not-read"; target: TargetStatus; notRead: string[] }
  | {
      kind: "ready";
      target: TargetStatus;
      consequences: Consequences;
      notRead: string[];
      answers: AgentAnswers;
      questionOrder: readonly string[];
      // The names of the document templates by id, from the rules read. Empty when Assist did not read the list.
      templates: ReadonlyMap<number, string>;
    };

type Options = { session: Session; fetch: FetchLike; onSessionEnded: () => void };

// The scheme of the case: the rules view's data when it is the case's scheme, else the scheme open of the case, else
// a reference with the case's scheme id only.
export type CaseRules = { rulesData: RulesData | undefined; schemeRef: OpenSchemeRef | undefined };

function templateNames({ checkSources: { templates } }: RulesData): ReadonlyMap<number, string> {
  return new Map((templates ?? []).flatMap(({ documentTemplateId, name }) => (name === null || name.trim() === "" ? [] : [[documentTemplateId, name] as const])));
}

function viewOf(entry: Entry): ConsequencesView {
  const { target, rules, parts } = entry;
  if (rules === null || parts === null) return { kind: "reading", target };
  const notRead = [rules.kind === "not-read" ? rules.text : null, parts.kind === "not-read" ? parts.text : null].filter(
    (text): text is string => text !== null,
  );
  if (rules.kind === "not-read" || parts.kind === "not-read") return { kind: "not-read", target, notRead };
  const { data } = rules;
  const insurerId = defaultInsurer(parts.matrixInsurers);
  const consequences = consequencesOf(data.rules, parts.read, {
    status: target,
    insurerId,
    insurerName: insurerId === null ? null : (data.insurerNames.get(insurerId) ?? null),
    now: new Date(),
    columns: data.columns,
    hasKeyColumn: data.hasKeyColumn,
    agentAnswers: entry.answers,
  });
  // The parse problems of the rules and the Published set change the test. The other lines of loadRules do not.
  const ruleNotRead = [...(data.problems.length > 0 ? [rulesNotReadText(data.problems.length)] : []), ...data.notRead.filter(isPublishedSetNotRead)];
  return { kind: "ready", target, consequences, notRead: [...ruleNotRead, ...parts.notRead], answers: entry.answers, questionOrder: entry.questionOrder, templates: templateNames(data) };
}

export function useConsequences({ session, fetch, onSessionEnded }: Options) {
  const api = useMemo(() => createApiClient(session, { fetch }), [session, fetch]);
  const [entries, setEntries] = useState<ReadonlyMap<string, Entry>>(() => new Map());
  // One read for each scheme open and each case open. A failed read stays, so it is not tried again.
  const rulesReads = useRef(new Map<string, Promise<RulesRead | "ended" | "dropped">>());
  const partsReads = useRef(new Map<string, Promise<PartsRead | "ended" | "dropped">>());
  const mounted = useRef(false);
  const endedRef = useRef(onSessionEnded);
  endedRef.current = onSessionEnded;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // A late answer of a session that is gone changes nothing.
  const current = useCallback(() => mounted.current && session.current() === session.identity, [session]);

  const readRules = useCallback(
    (openCase: OpenCase, { rulesData, schemeRef }: CaseRules, client: ApiClient): Promise<RulesRead | "ended" | "dropped"> => {
      const schemeId = openCase.record.schemeId;
      if (rulesData && rulesData.scheme.schemeId === schemeId) return Promise.resolve({ kind: "read", data: rulesData });
      const ref: OpenSchemeRef =
        schemeRef && schemeRef.schemeId === schemeId
          ? schemeRef
          : { schemeId, name: `scheme ${schemeId}`, insurerIds: null, openId: `case-scheme:${openCase.openId}` };
      const key = `${session.identity.revision}:${ref.openId}`;
      const known = rulesReads.current.get(key);
      if (known) return known;
      const read = (async (): Promise<RulesRead | "ended" | "dropped"> => {
        try {
          const outcome = await loadRules(client, session.identity, ref, current);
          if (outcome.kind === "session-ended") return "ended";
          if (outcome.kind === "dropped") return "dropped";
          if (outcome.kind === "failed") return { kind: "not-read", text: outcome.issue.reason };
          return { kind: "read", data: outcome.data };
        } catch (error) {
          return error instanceof StaleSessionError ? "dropped" : { kind: "not-read", text: CONSEQUENCES_LOAD_TEXT.unexpected };
        }
      })();
      rulesReads.current.set(key, read);
      // A dropped read gives no result, so a later proposal may read again.
      void read.then((value) => {
        if (value === "dropped") rulesReads.current.delete(key);
      });
      return read;
    },
    [session, current],
  );

  const readParts = useCallback(
    (openCase: OpenCase, client: ApiClient): Promise<PartsRead | "ended" | "dropped"> => {
      const key = `${session.identity.revision}:${openCase.openId}`;
      const known = partsReads.current.get(key);
      if (known) return known;
      const read = (async (): Promise<PartsRead | "ended" | "dropped"> => {
        try {
          const outcome = await loadCase(client, session.identity, openCase, current);
          if (outcome.kind === "session-ended") return "ended";
          if (outcome.kind === "dropped") return "dropped";
          if (outcome.kind === "failed") return { kind: "not-read", text: outcome.text };
          if (outcome.kind !== "loaded") return { kind: "not-read", text: CONSEQUENCES_LOAD_TEXT.unexpected };
          // The lines of the case open already show in Context. Only the lines of the matrix and the endorsements stay.
          return { kind: "read", read: outcome.read, matrixInsurers: outcome.matrixInsurers, notRead: outcome.notRead.slice(openCase.notRead.length) };
        } catch (error) {
          return error instanceof StaleSessionError ? "dropped" : { kind: "not-read", text: CONSEQUENCES_LOAD_TEXT.unexpected };
        }
      })();
      partsReads.current.set(key, read);
      void read.then((value) => {
        if (value === "dropped") partsReads.current.delete(key);
      });
      return read;
    },
    [session, current],
  );

  // Start the reads of one proposal. The proposal id is new for each pick, so each proposal reads once. client is the
  // client of the usage job of a request in words.
  const start = useCallback(
    (id: string, openCase: OpenCase, target: TargetStatus, caseRules: CaseRules, client: ApiClient = api) => {
      setEntries((old) => new Map(old).set(id, { target, rules: null, parts: null, answers: new Map(), questionOrder: [] }));
      const settle = (patch: Partial<Entry>) =>
        setEntries((old) => {
          const entry = old.get(id);
          return entry ? new Map(old).set(id, { ...entry, ...patch }) : old;
        });
      const finish = <T,>(read: Promise<T | "ended" | "dropped">, apply: (value: T) => void) =>
        void read.then((value) => {
          if (!mounted.current) return;
          if (value === "ended") return endedRef.current();
          if (value === "dropped" || !current()) return;
          apply(value);
        });
      finish(readRules(openCase, caseRules, client), (rules) => settle({ rules }));
      finish(readParts(openCase, client), (parts) => settle({ parts }));
    },
    [api, readRules, readParts, current],
  );

  // An answer of the person to an Agent question, for this proposal only. The test runs again at render.
  const answer = useCallback((id: string, field: string, value: string) => {
    setEntries((old) => {
      const entry = old.get(id);
      if (!entry) return old;
      const answers = new Map(entry.answers).set(field, value);
      const questionOrder = entry.questionOrder.includes(field) ? entry.questionOrder : [...entry.questionOrder, field];
      return new Map(old).set(id, { ...entry, answers, questionOrder });
    });
  }, []);

  // Change answer: remove the answer, so the question shows again with its number.
  const changeAnswer = useCallback((id: string, field: string) => {
    setEntries((old) => {
      const entry = old.get(id);
      if (!entry) return old;
      const answers = new Map(entry.answers);
      answers.delete(field);
      return new Map(old).set(id, { ...entry, answers });
    });
  }, []);

  const views = useMemo(() => new Map([...entries].map(([id, entry]) => [id, viewOf(entry)])), [entries]);
  const viewFor = useCallback((id: string): ConsequencesView | undefined => views.get(id), [views]);

  return { start, viewFor, answer, changeAnswer };
}
