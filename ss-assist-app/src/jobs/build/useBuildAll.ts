import { useCallback, useEffect, useRef, useState } from "react";
import type { QuestionSet } from "../../domain/question-set/types";
import { acceptedOf, likeFinder } from "../../domain/build/spec-suggest";
import type { RatingReadState } from "./useRatingRead";
import type { RuleMatchState } from "./useRuleMatch";
import type { SpecBuildState } from "./useSpecBuild";

// "Build everything" (slice 11): Assist starts each step of a specification build in order, and the person decides at the end. Each step is
// the same one that the person can start by hand, so the person can stop here and go on by hand, or the other way round. It makes model
// calls only. It never starts the import, and it never gives an answer that blocks the import.

export type BuildAllPart = "questions" | "rules" | "rating";

export type AllFacts = {
  spec: Pick<SpecBuildState, "plan" | "build" | "work" | "suggest" | "canGoOn">;
  // What did not end well in the questions: a section, or the search for missing questions. The rules then miss questions.
  failed: "section" | "suggest" | undefined;
  // False when the search for missing questions did not start, such as after a failed section that the person then left out.
  isSearched: boolean;
  // The set of the build with the accepted questions.
  set: QuestionSet;
  // The reading of the file or of the reference scheme.
  reading: boolean;
  // False while a step of the questions is open. The rules and the rates then wait.
  isReady: boolean;
  rules: Pick<RuleMatchState, "work" | "canGoOn" | "groups"> & { isOff: boolean };
  rates: Pick<RatingReadState, "work" | "canGoOn" | "read"> & { isOff: boolean };
};

export type NextStep = { do: "pages" | "suggest" | "rules" | "rates" } | { do: "accept"; id: string } | { wait: BuildAllPart } | { stop: BuildAllPart } | { done: true };

// The next suggested question that the run adds. A question that can repeat one of the build stays for the person. tried has the ones that
// the run added before, so a question that the person took out, or that the set refused, does not come back.
function nextQuestion({ spec: { suggest }, set }: AllFacts, tried: ReadonlySet<string>): string | undefined {
  const accepted = new Set(acceptedOf(suggest).map(({ id }) => id));
  const like = likeFinder(set);
  return suggest?.suggestions.find((one) => !accepted.has(one.id) && !tried.has(one.id) && like(one) === null)?.id;
}

export function nextStep(facts: AllFacts, tried: ReadonlySet<string>): NextStep {
  const { spec, failed, isSearched, reading, isReady, rules, rates } = facts;
  if (reading || spec.work !== undefined) return { wait: "questions" };
  if (spec.plan === undefined) return { stop: "questions" };
  if (spec.build === undefined) return { do: "pages" };
  if (spec.canGoOn || failed !== undefined || !isReady) return { stop: "questions" };
  if (!isSearched) return { do: "suggest" };
  if (rules.work !== undefined) return { wait: "rules" };
  const isRead = rules.groups.length > 0;
  // A question after the reading of the rules needs a second reading, so the run adds the questions only before it.
  const id = isRead || rules.isOff ? undefined : nextQuestion(facts, tried);
  if (id !== undefined) return { do: "accept", id };
  if (!rules.isOff && !isRead) return { do: "rules" };
  if (!rules.isOff && rules.canGoOn) return { stop: "rules" };
  if (rates.isOff) return { done: true };
  if (rates.work !== undefined) return { wait: "rating" };
  if (rates.read === undefined) return { do: "rates" };
  return rates.canGoOn ? { stop: "rating" } : { done: true };
}

type Actions = { makePlan: () => void; confirm: () => void; goOn: () => void; runFailed: () => void; suggestAgain: () => void; accept: (id: string) => void; startRules: () => void; goOnRules: () => void; startRates: () => void; goOnRates: () => void };

export type BuildAll = {
  isOn: boolean;
  // The part that the run stopped at, because a step did not end well or the person stopped it.
  stoppedAt?: BuildAllPart;
  // How many of the questions that the run added are still in the build.
  added: number;
  start: () => void;
  stop: () => void;
};

const SETTLE_MS = 50;

type State = { owner: unknown; isOn: boolean; stoppedAt?: BuildAllPart };

// owner: a new file or another reference scheme is a new build, so the run ends.
export function useBuildAll(owner: unknown, facts: AllFacts, actions: Actions): BuildAll {
  const [held, setState] = useState<State>({ owner, isOn: false });
  let state = held;
  if (state.owner !== owner) {
    state = { owner, isOn: false };
    setState(state);
  }
  const tried = useRef({ owner, ids: new Set<string>() });
  if (tried.current.owner !== owner) tried.current = { owner, ids: new Set() };
  const latest = useRef({ facts, actions });
  latest.current = { facts, actions };

  const { isOn } = state;
  // Each step changes the facts, so the next render finds the next step. Between two calls of one step, a render can show no work for a moment.
  // So the run acts only on facts that stay the same for a short time. A new render starts that time again.
  useEffect(() => {
    if (!isOn || "wait" in nextStep(facts, tried.current.ids)) return;
    const timer = setTimeout(() => {
      const { facts, actions } = latest.current;
      const next = nextStep(facts, tried.current.ids);
      if ("wait" in next) return;
      if ("done" in next) return setState((old) => ({ ...old, isOn: false }));
      if ("stop" in next) return setState((old) => ({ ...old, isOn: false, stoppedAt: next.stop }));
      if (next.do === "accept") {
        tried.current.ids.add(next.id);
        actions.accept(next.id);
      } else if (next.do === "pages") actions.confirm();
      else if (next.do === "suggest") actions.suggestAgain();
      else if (next.do === "rules") actions.startRules();
      else actions.startRates();
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  });

  // The press also goes on with a step that stopped.
  const start = useCallback(() => {
    const { facts, actions } = latest.current;
    if (facts.reading) return;
    setState((old) => ({ ...old, isOn: true, stoppedAt: undefined }));
    if (facts.spec.work !== undefined) return;
    if (facts.spec.plan === undefined) actions.makePlan();
    else if (facts.spec.canGoOn) actions.goOn();
    else if (facts.failed === "section") actions.runFailed();
    else if (facts.failed === "suggest") actions.suggestAgain();
    else if (facts.rules.canGoOn && !facts.rules.isOff) actions.goOnRules();
    else if (facts.rates.canGoOn && !facts.rates.isOff) actions.goOnRates();
  }, []);
  const stop = useCallback(() => setState((old) => ({ ...old, isOn: false })), []);
  const added = acceptedOf(facts.spec.suggest).filter(({ id }) => tried.current.ids.has(id)).length;
  // The person can go on by hand after a stop. The message then goes away.
  const next = state.stoppedAt === undefined ? undefined : nextStep(facts, tried.current.ids);
  const stoppedAt = next !== undefined && "stop" in next && next.stop === state.stoppedAt ? state.stoppedAt : undefined;
  return { isOn, stoppedAt, added, start, stop };
}
