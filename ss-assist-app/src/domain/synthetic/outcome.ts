import type { AgentAnswers } from "../formula/evaluate";
import { upper } from "../ingest/rule-match";
import type { QuestionSet } from "../question-set/types";
import { actionKind } from "../rule-test/actions";
import { columnsOf, keyColumnsOf, runRuleTest, type RuleTestInputs, type RuleTestResult, type TraceEntry } from "../rule-test/run";
import type { Rule } from "../rules/types";
import { generateAnswers, type GeneratedAnswers } from "./answers";
import { RECORD_TYPE, syntheticCase } from "./case";
import { seededRandom, shuffled, type Scenario } from "./scenario";
import { joinSteering, NO_STEERING, Steer, type Goal, type Steering, type Stuck } from "./steer";

// The outcome of a scenario: code makes the answers, runs the rule test on them, and tries other values until the rules
// give the outcome that the person asked for. Spec: docs/specs/doing/slice-13-chat-and-generation.md, "Synthetic
// submissions", point 3. The outcome is Assist's reading of the rules, not a platform run.

export type Unread = { ruleId: number | null; index: number | null };

export type OutcomeSetup = {
  set: QuestionSet;
  rules: readonly Rule[];
  scenario: Scenario;
  lookups: ReadonlyMap<string, readonly string[]>;
  // The status and the insurer of the rule test, as in the rules view.
  status: string;
  insurerId: number | null;
  insurerName: string | null;
  // The rules that Assist could not read, with their places in the list from 0. The rule test does not have them.
  unread?: readonly Unread[];
  // The answers of the person to Agent questions, by field name.
  agentAnswers?: AgentAnswers;
};

// The caller gives the clock and the pause, because this folder has neither. pause gives the control back to the page.
export type OutcomeControl = { now(): number; pause(): Promise<void>; stopped(): boolean };

// One try makes one set of answers, and takes about 200 ms on a large scheme.
export const OUTCOME_LIMITS = { tries: 40, ms: 15_000 } as const;
export type OutcomeLimits = { tries: number; ms: number };

// The changes of one rule before the search goes to another rule.
const STEPS = 8;
// The time that a plan works before it gives the control back.
const WORK_MS = 50;
// The sets of answers with no plan for any rule before the search ends.
const FRUITLESS = 3;

// not sure: the answers give the outcome, but a rule that Assist did not read or evaluate can change it.
export type OutcomeState = "reached" | "not sure" | "not reached" | "question" | "refused";

// no value: code knows no value that makes the conditions hold. no rule: no rule of the test can give the outcome.
export type OutcomeStop = "reached" | "try limit" | "time limit" | "stopped" | "no value" | "no rule" | "question" | "refused";

// What stands between the answers and the outcome. A rule comes with each condition that stopped it. "fired" is a rule
// that fires and must not.
export type Blocker =
  | { kind: "condition"; ruleId: number; conditionId: number; state: "false" }
  | { kind: "condition"; ruleId: number; conditionId: number; state: "not evaluated"; reason: string }
  // conflict: Assist can meet the condition alone, and knows no value that meets it with the other conditions.
  | { kind: "condition"; ruleId: number; conditionId: number; state: "conflict" }
  | { kind: "not evaluated"; ruleId: number; reason: string }
  | { kind: "fired"; ruleId: number }
  // Assist found no change that suits both rules.
  | { kind: "opposes"; ruleId: number; otherId: number }
  | ({ kind: "not read" } & Unread)
  | { kind: "not in test"; ruleId: number; reason: string }
  | { kind: "no rule" };

export type OutcomeResult = {
  // The scenario of these answers. Its fixed answers and its counts of rows hold the values that the search set, so
  // generateAnswers gives the same answers again.
  scenario: Scenario;
  answers: GeneratedAnswers;
  // The rule test on the answers: the rules that fire, and the rules that are not evaluated.
  test: RuleTestResult;
  state: OutcomeState;
  stop: OutcomeStop;
  tries: number;
  blockers: Blocker[];
  // The names that the search set, with no answer that the person fixed.
  steered: string[];
};

// open is there when the wanted action is there. It counts the rules that must not fire: those that fire, and those that are not evaluated.
type Judged = { state: OutcomeState; blockers: Blocker[]; goals: Goal[][]; open?: { fired: number; notEvaluated: number } };
type Try = { scenario: Scenario; steering: Steering; answers: GeneratedAnswers; test: RuleTestResult; judged: Judged };

const MAX_BLOCKED_RULES = 3;

const has = (rule: Rule, kinds: readonly string[]): boolean => rule.actions.some((action) => kinds.includes(actionKind(action)));

// The conditions that stop a rule. A false condition decides a rule, so it comes before a condition with no result.
function conditionBlockers({ rule, outcome, conditions }: TraceEntry): Blocker[] {
  const isOff = conditions.filter((item) => item.outcome.kind === "false");
  if (isOff.length > 0) return isOff.map(({ condition }) => ({ kind: "condition", ruleId: rule.ruleId, conditionId: condition.conditionId, state: "false" }));
  const open = conditions.flatMap(({ condition, outcome: { kind, ...rest } }): Blocker[] =>
    kind === "not evaluated" ? [{ kind: "condition", ruleId: rule.ruleId, conditionId: condition.conditionId, state: "not evaluated", reason: "reason" in rest ? rest.reason : "" }] : [],
  );
  // Each condition is true, and no row of a table matches all of them.
  if (open.length === 0 && outcome.kind === "did not fire") return conditions.map(({ condition }) => ({ kind: "condition", ruleId: rule.ruleId, conditionId: condition.conditionId, state: "conflict" }));
  return open.length > 0 ? open : outcome.kind === "not evaluated" ? [{ kind: "not evaluated", ruleId: rule.ruleId, reason: outcome.reason }] : [];
}

const openCount = ({ conditions }: TraceEntry): number => conditions.filter(({ outcome }) => outcome.kind !== "true").length;

// Why the rule test does not hold the rule.
function absentReason(ruleId: number, { rules, status, scenario }: OutcomeSetup): string {
  const rule = rules.find((item) => item.ruleId === ruleId);
  if (rule === undefined) return `No rule of the scheme has the id ${ruleId}.`;
  if (!rule.enabled) return "The rule is switched off.";
  if (rule.caseRecordStatus !== status) return `The rule is at the status ${rule.caseRecordStatus ?? "(none)"}, and the test is at the status ${status}.`;
  if (rule.caseRecordType !== "All" && rule.caseRecordType !== RECORD_TYPE[scenario.quoteType]) return `The rule is for the record type ${rule.caseRecordType ?? "(none)"}, and the test is for ${RECORD_TYPE[scenario.quoteType]}.`;
  return "The rule is under another insurer than the test.";
}

// Compare the rule test with the outcome of the scenario. goals has one list for each way to come nearer.
function judge(setup: OutcomeSetup, test: RuleTestResult): Judged {
  const { outcome } = setup.scenario;
  if (test.refused !== null) return { state: "refused", blockers: [], goals: [] };
  const fired = test.trace.filter((entry) => entry.outcome.kind === "fired");
  const open = test.trace.filter((entry) => entry.outcome.kind === "not evaluated");
  const mustFire = (entry: TraceEntry): Goal => ({ rule: entry.rule, want: "fires" });
  const mustNot = (entry: TraceEntry): Goal => ({ rule: entry.rule, want: "does not fire" });
  const isAsked = test.stoppedAt !== null;

  if (outcome.kind === "rule") {
    const entry = test.trace.find(({ rule }) => rule.ruleId === outcome.ruleId);
    if (entry?.outcome.kind === "fired") return { state: "reached", blockers: [], goals: [] };
    if (isAsked) return { state: "question", blockers: [], goals: [] };
    if (entry === undefined) return { state: "not reached", blockers: [{ kind: "not in test", ruleId: outcome.ruleId, reason: absentReason(outcome.ruleId, setup) }], goals: [] };
    return { state: "not reached", blockers: conditionBlockers(entry), goals: [[mustFire(entry)]] };
  }

  // A decline wins over a referral, so a set that refers must have no decline.
  const bad = outcome.kind === "clean" ? ["refer", "decline"] : outcome.kind === "refer" ? ["decline"] : [];
  const firedBad = fired.filter(({ rule }) => has(rule, bad));
  const openBad = open.filter(({ rule }) => has(rule, bad));
  const avoid = [...firedBad, ...openBad];
  const badBlockers = [...firedBad.map(({ rule }): Blocker => ({ kind: "fired", ruleId: rule.ruleId })), ...openBad.flatMap(conditionBlockers)];
  const isWanted = outcome.kind === "clean" || fired.some(({ rule }) => has(rule, [outcome.kind]));
  if (isWanted && avoid.length === 0 && (!isAsked || outcome.kind === "decline")) return { state: "reached", blockers: [], goals: [] };
  if (isAsked) return { state: "question", blockers: [], goals: [] };
  if (isWanted) return { state: firedBad.length === 0 ? "not sure" : "not reached", blockers: badBlockers, goals: [avoid.map(mustNot)], open: { fired: firedBad.length, notEvaluated: openBad.length } };

  const able = test.trace.filter(({ rule }) => has(rule, [outcome.kind]) && !has(rule, bad)).sort((a, b) => openCount(a) - openCount(b));
  if (able.length === 0) return { state: "not reached", blockers: [{ kind: "no rule" }], goals: [] };
  return {
    state: "not reached",
    blockers: [...badBlockers, ...able.slice(0, MAX_BLOCKED_RULES).flatMap(conditionBlockers)],
    goals: able.map((entry) => [...firedBad.map(mustNot), mustFire(entry)]),
  };
}

// The search knows which condition it could not change, so that condition says more than the conditions of one try.
function withStuck({ judged, test }: Try, stuck: readonly Stuck[]): Blocker[] {
  const found = new Map<number, Blocker>();
  for (const { ruleId, conditionId, otherId } of stuck) {
    if (found.has(ruleId) || found.size >= MAX_BLOCKED_RULES) continue;
    if (otherId !== undefined) found.set(ruleId, { kind: "opposes", ruleId, otherId });
    if (conditionId === null || otherId !== undefined) continue;
    const outcome = test.trace.find(({ rule }) => rule.ruleId === ruleId)?.conditions.find(({ condition }) => condition.conditionId === conditionId)?.outcome;
    const at = { kind: "condition", ruleId, conditionId } as const;
    found.set(ruleId, outcome?.kind === "not evaluated" ? { ...at, state: "not evaluated", reason: outcome.reason } : { ...at, state: outcome?.kind === "false" ? "false" : "conflict" });
  }
  return found.size === 0 ? judged.blockers : [...judged.blockers.filter(({ kind }) => kind === "fired"), ...found.values()];
}

// The line of two rules that oppose says why each one still fires.
function withoutOpposed(blockers: readonly Blocker[]): Blocker[] {
  const named = new Set(blockers.flatMap((item) => (item.kind === "opposes" ? [item.ruleId, item.otherId] : [])));
  return blockers.filter((item) => item.kind !== "fired" || !named.has(item.ruleId));
}

const rowless = (name: string): string => name.replace(/_Row#\d+$/, "");

const VERDICT_RANK = { valid: 2, unknown: 1, invalid: 0 } as const;
const STATE_RANK = { reached: 3, "not sure": 2, "not reached": 1, question: 0, refused: 0 } as const;

// The state comes first, then the verdict. Next is a set with the wanted action, which has open. The last is the set with the
// fewest rules that stand in the way.
const isAbove = (a: Try, b: Try): boolean => {
  const marks = ({ judged, answers }: Try) => [STATE_RANK[judged.state], VERDICT_RANK[answers.verdict], judged.open === undefined ? 0 : 1, -(judged.open?.fired ?? 0), -(judged.open?.notEvaluated ?? 0)];
  const other = marks(b);
  const difference = marks(a).map((mark, index) => mark - other[index]!).find((item) => item !== 0);
  return difference !== undefined && difference > 0;
};

export async function reachOutcome(setup: OutcomeSetup, control: OutcomeControl, limits: Partial<OutcomeLimits> = {}): Promise<OutcomeResult> {
  const { set, rules, scenario, lookups, status, insurerId, insurerName, agentAnswers } = setup;
  const { tries: maxTries, ms: maxMs } = { ...OUTCOME_LIMITS, ...limits };
  const start = control.now();
  const inputs: RuleTestInputs = { status, insurerId, insurerName, now: new Date(`${scenario.today}T00:00:00Z`), columns: columnsOf(set), hasKeyColumn: keyColumnsOf(set), agentAnswers };
  const steer = new Steer(set, scenario, inputs, lookups);
  let tries = 0;

  const attempt = (seed: string, steering: Steering): Try => {
    tries += 1;
    const fixed = { ...scenario.fixed, ...Object.fromEntries(steering.fixed) };
    const rows = { ...scenario.rows, ...Object.fromEntries(steering.rows) };
    const own: Scenario = { ...scenario, seed, ...(Object.keys(fixed).length > 0 ? { fixed } : {}), ...(Object.keys(rows).length > 0 ? { rows } : {}) };
    const answers = generateAnswers(set, own, { lookups });
    const test = runRuleTest(rules, syntheticCase(set, answers.answers, own, status), inputs);
    return { scenario: own, steering, answers, test, judged: judge(setup, test) };
  };

  const first = attempt(scenario.seed, NO_STEERING);
  let best = first;
  const stuck = new Map<string, { at: Stuck; count: number }>();
  // The pairs of rules where a change for one made the other fire, and no try suited both. suits says if a try suits both.
  const opposed = new Map<string, { blocker: Blocker; suits: (item: Try) => boolean; isSuited: boolean }>();
  const noteOpposed = (goals: readonly Goal[], item: Try): void => {
    const fired = new Set(item.test.trace.filter(({ outcome }) => outcome.kind === "fired").map(({ rule }) => rule.ruleId));
    for (const [key, pair] of opposed) if (!pair.isSuited && isAcceptable(item) && pair.suits(item)) opposed.set(key, { ...pair, isSuited: true });
    const others = item.judged.blockers.flatMap((blocker) => (blocker.kind === "fired" && goals.every(({ rule }) => rule.ruleId !== blocker.ruleId) ? [blocker.ruleId] : []));
    for (const { rule, want } of goals) {
      if (fired.has(rule.ruleId) !== (want === "fires")) continue;
      for (const other of others) {
        const [ruleId, otherId] = [rule.ruleId, other].sort((a, b) => a - b) as [number, number];
        const key = `${ruleId},${otherId}`;
        const suits = ({ test }: Try) => {
          const has = (id: number) => test.trace.some((entry) => entry.rule.ruleId === id && entry.outcome.kind === "fired");
          return has(rule.ruleId) === (want === "fires") && !has(other);
        };
        if (!opposed.has(key)) opposed.set(key, { blocker: { kind: "opposes", ruleId, otherId }, suits, isSuited: false });
      }
    }
  };
  // A rule that Assist could not read can refer or decline. A named rule and a decline stand whatever it does.
  const unread = scenario.outcome.kind === "clean" || scenario.outcome.kind === "refer" ? (setup.unread ?? []) : [];
  const finish = (stop: OutcomeStop): OutcomeResult => ({
    scenario: best.scenario,
    answers: best.answers,
    test: best.test,
    state: best.judged.state === "reached" && unread.length > 0 ? "not sure" : best.judged.state,
    stop,
    tries,
    blockers: withoutOpposed([
      ...(best.judged.state === "not reached" ? [...[...opposed.values()].flatMap(({ blocker, isSuited }) => (isSuited ? [] : [blocker])).slice(0, MAX_BLOCKED_RULES), ...withStuck(best, [...stuck.values()].sort((a, b) => b.count - a.count).map(({ at }) => at))] : best.judged.blockers),
      ...unread.map(({ ruleId, index }): Blocker => ({ kind: "not read", ruleId, index })),
    ]),
    steered: [...best.steering.fixed.keys(), ...best.steering.rows.keys()],
  });
  // A set that Core refuses does not end the search when the question set also gives better answers.
  // So the best set is never worse than the first one, and a set that is worse never counts as reached.
  const isAcceptable = (item: Try): boolean => VERDICT_RANK[item.answers.verdict] >= VERDICT_RANK[first.answers.verdict];
  const isDone = (item: Try): boolean => item.judged.state === "reached" && isAcceptable(item);
  const isBetter = (item: Try): boolean => isAcceptable(item) && isAbove(item, best);
  const ends = (item: Try): OutcomeStop | null =>
    item.judged.state === "refused" ? "refused" : item.judged.state === "question" ? "question" : isDone(item) ? "reached" : item.judged.goals.length === 0 && item.judged.state !== "reached" ? "no rule" : null;
  let worked = control.now();
  // The reason to stop now. Each call gives the control back first.
  const limit = async (): Promise<OutcomeStop | null> => {
    await control.pause();
    worked = control.now();
    return control.stopped() ? "stopped" : control.now() - start >= maxMs ? "time limit" : tries >= maxTries ? "try limit" : null;
  };
  const end = ends(first);
  if (end !== null) return finish(end);

  // How often a question of the search stayed out of play, and the try that counted last. Two rows of one try count once.
  const outOfPlay = new Map<string, { count: number; tries: number }>();
  let base = first;
  for (let round = 0, fruitless = 0; ; round += 1) {
    if (round > 0) {
      const stop = await limit();
      if (stop !== null) return finish(stop);
      base = attempt(`${scenario.seed}|${round}`, NO_STEERING);
      if (isBetter(base)) best = base;
      if (isDone(base)) return finish("reached");
    }
    const random = seededRandom(`${base.scenario.seed}|rules`);
    let isPlanned = false;
    for (const goals of shuffled(random, base.judged.goals)) {
      const target = goals.find(({ want }) => want === "fires");
      let current = base;
      let steering = NO_STEERING;
      const seen = new Set<string>();
      for (let step = 0; step < STEPS; step += 1) {
        const stop = await limit();
        if (stop !== null) return finish(stop);
        const seed = `${current.scenario.seed}|${step}`;
        // The rules that must not fire can change with the answers.
        const now = current.judged.goals.find((item) => target === undefined || item.some(({ rule, want }) => want === "fires" && rule === target.rule)) ?? goals;
        // A plan for many rules takes some time, so it rests too.
        let ended: OutcomeStop | null = null;
        const plan = await steer.plan(now, current.answers.answers, seed, () =>
          control.now() - worked < WORK_MS
            ? null
            : limit().then((reason) => {
                ended = reason;
                return reason === null;
              }),
        );
        if (ended !== null) return finish(ended);
        for (const at of plan.ok ? plan.stuck : [plan.stuck]) {
          const key = JSON.stringify(at);
          stuck.set(key, { at, count: (stuck.get(key)?.count ?? 0) + 1 });
        }
        if (!plan.ok) break;
        steering = joinSteering(steering, plan.steering);
        // The generator says which of the new values the question set refuses, and which questions are not in play.
        for (const { name } of current.answers.fixedIssues.filter(({ problem }) => problem === "not-in-play")) {
          const own = rowless(name);
          // A set with a value for a question out of play is not valid. A rule that must fire needs that question. A rule that
          // must stop can use another one, so after two tries the search leaves the question alone.
          const isSpare = target === undefined && steering.fixed.has(name);
          const count = (outOfPlay.get(own)?.count ?? 0) + (isSpare && outOfPlay.get(own)?.tries !== tries ? 1 : 0);
          if (isSpare) outOfPlay.set(own, { count, tries });
          const opened = count > 1 ? null : steer.open(name, current.answers.answers, seed);
          if (opened !== null) steering = joinSteering(steering, opened);
          else if (isSpare) {
            steer.close(own);
            steering = { ...steering, fixed: new Map([...steering.fixed].filter(([item]) => rowless(item) !== own)) };
          }
        }
        const key = JSON.stringify([[...steering.fixed], [...steering.rows]]);
        if (seen.has(key)) break;
        seen.add(key);
        current = attempt(base.scenario.seed, steering);
        if (current.judged.state === "question" || current.judged.state === "refused") break;
        const refused = learn(steer, steering, current.answers);
        // A plan that leaves a rule out is of use only when it gives a better set.
        isPlanned ||= isBetter(current) || (refused.size === 0 && plan.stuck.length === 0);
        if (isBetter(current)) best = current;
        noteOpposed(now, current);
        if (isDone(current)) return finish("reached");
        steering = { fixed: new Map([...steering.fixed].filter(([name]) => !refused.has(upper(name)))), rows: new Map([...steering.rows].filter(([name]) => !refused.has(upper(name)))) };
      }
    }
    fruitless = isPlanned ? 0 : fruitless + 1;
    if (fruitless >= FRUITLESS) return finish("no value");
  }
}

// Ban each value of the search that the question set refused, and give the names. The next plan takes other values.
function learn(steer: Steer, steering: Steering, answers: GeneratedAnswers): Set<string> {
  const refused = new Set<string>();
  const names = new Map([...steering.fixed.keys()].map((name) => [upper(name), name]));
  for (const { name, problem } of answers.fixedIssues) {
    const own = names.get(upper(name));
    if (own === undefined || problem === "not-in-play") continue;
    steer.ban(rowless(own), steering.fixed.get(own)!);
    refused.add(upper(own));
  }
  for (const { name, reason, required } of answers.unfilled) {
    const own = names.get(upper(name));
    if (required && own !== undefined && steering.fixed.get(own) === "") {
      steer.ban(rowless(own), "");
      refused.add(upper(own));
    }
    const count = steering.rows.get(name);
    if (count === undefined || reason !== "too-few-rows") continue;
    steer.ban(name, String(count));
    refused.add(upper(name));
  }
  return refused;
}
