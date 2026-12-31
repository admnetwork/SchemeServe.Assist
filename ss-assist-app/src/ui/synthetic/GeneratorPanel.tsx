import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { NO_INSURER_REASON } from "../../domain/rule-test/run";
import { RECORD_TYPE } from "../../domain/synthetic/case";
import { MAX_SETS, outcomeName, requestProblem, type GeneratorData, type MadeSet, type SetRequest } from "../../domain/synthetic/make-sets";
import { blockerGroups, nextStep, otherOpenGroups, type RuleGroup } from "../../domain/synthetic/blocker-groups";
import { countText, firedRules, FIXED_NOTE_TEXT, MADE_UP, NOT_SURE_TEXT, openRules, READING_TEXT, reasonsOf, ruleText, shownAnswers, STATE_TEXT, STOP_TEXT, VERDICT_TEXT, verdictCounts } from "../../domain/synthetic/outcome-words";
import type { ScenarioOutcome } from "../../domain/synthetic/scenario";
import type { QuoteType } from "../../domain/ingest/set-behaviour";
import type { EnvironmentName } from "../../domain/environments";
import { EnvTag } from "../EnvTag";
import { dropQuestion } from "../../jobs/leave";
import { makeSetsOffReason } from "../../jobs/off";
import { useLeave } from "../../jobs/useLeave";
import { LeaveBox } from "../parts/LeaveBox";
import { focusTitle, PanelHeader } from "../parts/PanelHeader";
import { WorkingLine } from "../parts/WorkingLine";
import { insurerLabel } from "../rules/insurer-label";
import { statusOptions } from "../../jobs/rules/rule-test-choices";
import { plural } from "../text";
import { useUnsent, type ReportUnsent } from "../useUnsent";
import { BulkResult, type BulkControl } from "./BulkResult";
import { pageWork } from "./page-work";
import "./synthetic.css";
import type { Generator, GeneratorRun } from "./useGenerator";

// The generator panel of the open scheme (slice 13 Task 37). The person picks an outcome and a count, and Assist makes the
// answer sets in the browser. Each set shows that it is made up. Only the bulk check (BulkResult.tsx) sends the sets to
// SchemeServe, and only after a press by the person. Nothing goes to browser storage.
// No design artboard exists, so the panel uses the parts of the export panel.

const TEXT = {
  lead: 'Assist makes up answers for this scheme that give the outcome you choose. It writes nothing to SchemeServe until you press "Check", and the sets go when you open another scheme or close the page.',
  reading: "Assist is reading the question set, the rules, and the data lookups.",
  readAgain: "Read again",
  request: "What to make",
  results: "Answer sets",
  chooseRule: "Choose a rule",
  noRule: "Choose the rule that must fire.",
  noInsurer: "No insurer",
  ruleStatus: "A named rule uses its own status, and its own insurer when it has one.",
  seed: "The same seed gives the same answers on the same day. Another seed gives other answers.",
  keep: 'Optional. One answer on each line, such as "ClaimsYN = Yes". Assist does not change these answers.',
  keepWrong: 'Write each answer as "Name = value". Assist cannot read this line:',
  earlier: "For an adjustment or a renewal, SchemeServe takes the other answers from the earlier record. Assist has no earlier record, so it uses the defaults of the question set.",
  insurerHint: "A rule of a named insurer runs only for the insurer that you choose.",
  stopped: "You stopped the work. The sets that were done stay.",
} as const;

const OUTCOMES: readonly { value: ScenarioOutcome["kind"]; label: string }[] = [
  { value: "clean", label: "Clean: no referral and no decline" },
  { value: "refer", label: "Refer" },
  { value: "decline", label: "Decline" },
  { value: "rule", label: "A rule that you name" },
];

type Fixed = { ok: true; fixed: Record<string, string> | undefined } | { ok: false; line: string };

// The answers to keep, from the text of the person. The value can hold "=".
export function readFixed(text: string): Fixed {
  const fixed: Record<string, string> = {};
  for (const line of text.split("\n").map((item) => item.trim())) {
    if (line === "") continue;
    const at = line.indexOf("=");
    const name = line.slice(0, at).trim();
    if (at < 1 || name === "") return { ok: false, line };
    fixed[name] = line.slice(at + 1).trim();
  }
  return { ok: true, fixed: Object.keys(fixed).length > 0 ? fixed : undefined };
}

export type GeneratorPanelProps = {
  name: string;
  version: "saved" | "published";
  environment: EnvironmentName;
  generator: Generator;
  check: BulkControl;
  // Told while the form has a choice or a text that the last Make did not use.
  onUnsent?: ReportUnsent;
  // The presentation of a set (Task 38).
  presentation?: (set: MadeSet) => ReactNode;
};

export function GeneratorPanel({ name, version, environment, generator, check, onUnsent, presentation }: GeneratorPanelProps) {
  const { state, read } = generator;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => focusTitle(heading.current), []);
  // A new Make and a new read drop the sets.
  const leaving = useLeave();
  const askDrop = (go: () => void) => leaving.ask(dropQuestion("replace", { answerSets: state.status === "ready" ? (state.run?.sets.length ?? 0) : 0 }), go);
  const isNew = state.status === "none";
  useEffect(() => {
    if (isNew) void read();
  }, [isNew, read]);
  return (
    <article className="proposal export-panel synthetic">
      <PanelHeader>
        <h1 ref={heading} className="proposal__title" tabIndex={-1}>
          Answer sets for {name}: no proposal open
        </h1>
        <EnvTag environment={environment} />
      </PanelHeader>
      <p className="compare__lead">{TEXT.lead}</p>
      <p className="compare__note">
        Assist uses the {version} question set. {READING_TEXT}
      </p>
      {(state.status === "none" || state.status === "reading") && <WorkingLine text={TEXT.reading} />}
      {state.status === "failed" && (
        <p role="alert" className="compare__status compare__status--failed">
          {state.text}
        </p>
      )}
      {(state.status === "failed" || (state.status === "ready" && state.run?.working == null && !check.running)) && (
        <div className="export-row">
          <button type="button" className="small-button" onClick={() => askDrop(() => void read())}>
            {TEXT.readAgain}
          </button>
        </div>
      )}
      {state.status === "ready" && <Ready data={state.data} run={state.run} generator={generator} askDrop={askDrop} isChecking={check.running} isNext={check.target === undefined || check.problem !== null} onUnsent={onUnsent} presentation={presentation} />}
      <LeaveBox leaving={leaving} />
      {state.status === "ready" && <BulkResult check={check} data={state.data} environment={environment} />}
    </article>
  );
}

function Ready({ data, run, generator, askDrop, isChecking, isNext, onUnsent, presentation }: { data: GeneratorData; run: GeneratorRun | null; askDrop: (go: () => void) => void; isChecking: boolean; isNext: boolean } & Pick<GeneratorPanelProps, "generator" | "onUnsent" | "presentation">) {
  // The Agent fields that a run asked for, with the values of the person. They come back with the last request.
  const [agent, setAgent] = useState<ReadonlyMap<string, string>>(() => new Map(run?.request.agentAnswers));
  const [problem, setProblem] = useState<string | null>(null);
  const isWorking = run !== null && run.working !== null;
  const asked = new Set([...agent.keys(), ...(run?.sets ?? []).flatMap(({ test }) => test.questions)]);
  return (
    <>
      {data.notRead.length > 0 && (
        <ul className="synthetic__notes" aria-label="Not read">
          {data.notRead.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}
      <RequestForm
        data={data}
        start={run?.request}
        isWorking={isWorking}
        isChecking={isChecking}
        isNext={isNext}
        asked={[...asked]}
        agent={agent}
        onAgent={(field, value) => setAgent(new Map(agent).set(field, value))}
        problem={problem}
        onProblem={setProblem}
        onMake={(request) => {
          const problem = requestProblem(request, data);
          if (problem !== null) return setProblem(problem);
          askDrop(() => setProblem(generator.make(request)));
        }}
        onStop={generator.stop}
        onUnsent={onUnsent}
      />
      {run !== null && <Results run={run} data={data} presentation={presentation} />}
    </>
  );
}

type FormProps = {
  data: GeneratorData;
  // The request of the last run, so that the choices come back with the panel.
  start: SetRequest | undefined;
  isWorking: boolean;
  // True during the bulk check. New sets then wait.
  isChecking: boolean;
  // "Make" is the next action. With sets to check, that is "Check".
  isNext: boolean;
  asked: readonly string[];
  agent: ReadonlyMap<string, string>;
  onAgent: (field: string, value: string) => void;
  problem: string | null;
  onProblem: (problem: string | null) => void;
  onMake: (request: SetRequest) => void;
  onStop: () => void;
  onUnsent?: ReportUnsent;
};

// The choices of a request as one text, to compare the form with the last request.
const choicesOf = (request: Partial<SetRequest>, agent: ReadonlyMap<string, string>): string =>
  JSON.stringify([
    request.outcome ?? { kind: "clean" },
    request.count ?? 1,
    request.quoteType ?? "FirstPremium",
    request.status ?? "Quotation",
    request.insurerId ?? null,
    request.seed ?? "1",
    Object.entries(request.fixed ?? {}),
    [...agent].filter(([, value]) => value.trim() !== "").sort(([a], [b]) => a.localeCompare(b)),
  ]);

function RequestForm({ data, start, isWorking, isChecking, isNext, asked, agent, onAgent, problem, onProblem, onMake, onStop, onUnsent }: FormProps) {
  const id = useId();
  const { rules, insurerNames, questionTexts, checkSources } = data.rules;
  const [kind, setKind] = useState<ScenarioOutcome["kind"]>(start?.outcome.kind ?? "clean");
  const [ruleId, setRuleId] = useState(start?.outcome.kind === "rule" ? String(start.outcome.ruleId) : "");
  const [count, setCount] = useState(String(start?.count ?? 1));
  const [quoteType, setQuoteType] = useState<QuoteType>(start?.quoteType ?? "FirstPremium");
  const [status, setStatus] = useState(start?.status ?? "Quotation");
  const [insurer, setInsurer] = useState(start?.insurerId ? String(start.insurerId) : "");
  const [seed, setSeed] = useState(start?.seed ?? "1");
  const [keep, setKeep] = useState(Object.entries(start?.fixed ?? {}).map(([name, value]) => `${name} = ${value}`).join("\n"));
  const insurers = [...new Set([...(checkSources.insurerIds ?? []), ...rules.flatMap((rule) => (rule.insurerId === 0 ? [] : [rule.insurerId]))])];
  const named = rules.filter((rule) => rule.enabled);

  const fixed = readFixed(keep);
  const chosen = {
    outcome: kind === "rule" ? ({ kind, ruleId: Number(ruleId) } as const) : ({ kind } as const),
    count: Number(count),
    quoteType,
    status,
    insurerId: insurer === "" ? null : Number(insurer),
    // No task reads instructions yet, so the form does not ask for them (the open point of Task 38 in the plan).
    instructions: "",
    seed,
    ...(fixed.ok && fixed.fixed ? { fixed: fixed.fixed } : {}),
  };
  // Only the typed answers need a question before a leave. The other choices take a few seconds.
  const startAgent = new Map(start?.agentAnswers);
  const typedOf = (fixed: SetRequest["fixed"], agent: ReadonlyMap<string, string>) => choicesOf({ fixed }, agent);
  const hasTyped = !fixed.ok || typedOf(fixed.fixed, agent) !== typedOf(start?.fixed, startAgent);
  useUnsent(!fixed.ok || choicesOf(chosen, agent) !== choicesOf(start ?? {}, startAgent), onUnsent, hasTyped ? 1 : 0);

  const off = makeSetsOffReason({ bulkChecking: isChecking });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (isWorking || isChecking) return;
    if (!fixed.ok) return onProblem(`${TEXT.keepWrong} ${fixed.line}`);
    if (kind === "rule" && ruleId === "") return onProblem(TEXT.noRule);
    const agentAnswers = new Map([...agent].filter(([, value]) => value.trim() !== ""));
    onMake({
      ...chosen,
      today: pageWork.today(),
      ...(agentAnswers.size > 0 ? { agentAnswers } : {}),
    });
  };

  return (
    <form className="export-card" aria-labelledby={`${id}-title`} onSubmit={submit}>
      <h2 id={`${id}-title`} className="export-card__title">
        {TEXT.request}
      </h2>
      <div className="compare__choices">
        <div className="compare__choice">
          <label htmlFor={`${id}-outcome`}>Outcome</label>
          <select id={`${id}-outcome`} className="rules-filter__select" value={kind} onChange={(event) => setKind(event.target.value as ScenarioOutcome["kind"])}>
            {OUTCOMES.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        {kind === "rule" && (
          <div className="compare__choice">
            <label htmlFor={`${id}-rule`}>Rule</label>
            <select id={`${id}-rule`} className="rules-filter__select" value={ruleId} aria-describedby={`${id}-rule-hint`} onChange={(event) => setRuleId(event.target.value)}>
              <option value="">{TEXT.chooseRule}</option>
              {named.map((rule) => (
                <option key={rule.ruleId} value={String(rule.ruleId)}>
                  {ruleText(rule, questionTexts)}
                </option>
              ))}
            </select>
            <span id={`${id}-rule-hint`} className="synthetic__hint">
              {TEXT.ruleStatus}
            </span>
          </div>
        )}
        <div className="compare__choice">
          <label htmlFor={`${id}-count`}>Count</label>
          <select id={`${id}-count`} className="rules-filter__select" value={count} onChange={(event) => setCount(event.target.value)}>
            {Array.from({ length: MAX_SETS }, (_, index) => String(index + 1)).map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </div>
        <div className="compare__choice">
          <label htmlFor={`${id}-type`}>Quote type</label>
          <select id={`${id}-type`} className="rules-filter__select" value={quoteType} onChange={(event) => setQuoteType(event.target.value as QuoteType)}>
            {(Object.keys(RECORD_TYPE) as QuoteType[]).map((item) => (
              <option key={item} value={item}>
                {RECORD_TYPE[item]}
              </option>
            ))}
          </select>
        </div>
        {kind !== "rule" && (
          <div className="compare__choice">
            <label htmlFor={`${id}-status`}>Status to test</label>
            <select id={`${id}-status`} className="rules-filter__select" value={status} onChange={(event) => setStatus(event.target.value)}>
              {statusOptions(data.rules, "Quotation").map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>
        )}
        {insurers.length > 0 && (
          <div className="compare__choice">
            <label htmlFor={`${id}-insurer`}>Insurer</label>
            <select id={`${id}-insurer`} className="rules-filter__select" value={insurer} aria-describedby={`${id}-insurer-hint`} onChange={(event) => setInsurer(event.target.value)}>
              <option value="">{TEXT.noInsurer}</option>
              {insurers.map((item) => (
                <option key={item} value={String(item)}>
                  {insurerLabel(item, insurerNames)}
                </option>
              ))}
            </select>
            <span id={`${id}-insurer-hint`} className="synthetic__hint">
              {TEXT.insurerHint}
            </span>
          </div>
        )}
        <div className="compare__choice">
          <label htmlFor={`${id}-seed`}>Seed</label>
          <input id={`${id}-seed`} className="rule-test__value" autoComplete="off" value={seed} aria-describedby={`${id}-seed-hint`} onChange={(event) => setSeed(event.target.value)} />
          <span id={`${id}-seed-hint`} className="synthetic__hint">
            {TEXT.seed}
          </span>
        </div>
      </div>
      {quoteType !== "FirstPremium" && <p className="synthetic__hint">{TEXT.earlier}</p>}
      <div className="export-card__field">
        <label htmlFor={`${id}-keep`}>Answers to keep</label>
        <textarea id={`${id}-keep`} className="synthetic__text" rows={2} value={keep} aria-describedby={`${id}-keep-hint`} onChange={(event) => setKeep(event.target.value)} />
        <span id={`${id}-keep-hint`} className="synthetic__hint">
          {TEXT.keep}
        </span>
      </div>
      {asked.map((field) => (
        <div key={field} className="export-card__field">
          <label htmlFor={`${id}-agent-${field}`}>Value of Agent.{field}</label>
          <input id={`${id}-agent-${field}`} className="rule-test__value" autoComplete="off" value={agent.get(field) ?? ""} onChange={(event) => onAgent(field, event.target.value)} />
        </div>
      ))}
      {problem !== null && (
        <p role="alert" className="compare__status compare__status--failed">
          {problem}
        </p>
      )}
      <div className="export-row">
        <button type="submit" className={isNext ? "primary-button primary-button--small" : "small-button"} disabled={isWorking || isChecking} aria-describedby={off && `${id}-off`}>
          Make
        </button>
        {isWorking && (
          <button type="button" className="small-button" onClick={onStop}>
            Stop
          </button>
        )}
      </div>
      {off !== undefined && (
        <p id={`${id}-off`} className="synthetic__hint">
          {off}
        </p>
      )}
    </form>
  );
}

function Results({ run, data, presentation }: { run: GeneratorRun; data: GeneratorData } & Pick<GeneratorPanelProps, "presentation">) {
  const { sets, working, request, startedAt, stopped, failed } = run;
  return (
    <section className="export-card" aria-label={TEXT.results}>
      <h2 className="export-card__title">
        {TEXT.results}
        <span className="export-card__subtitle">{outcomeName(request.outcome)}</span>
      </h2>
      {working !== null && <WorkingLine text={`Assist is making answer set ${working} of ${request.count}`} startedAt={startedAt} />}
      <p role="status" className="compare__status">
        {working === null && sets.length > 0 ? `${plural(sets.length, "answer set", "answer sets")}: ${countText(sets)}. ${verdictCounts(sets)}. Each set is made up.` : ""}
      </p>
      {stopped && <p className="compare__note">{TEXT.stopped}</p>}
      {failed !== null && (
        <p role="alert" className="compare__status compare__status--failed">
          {failed}
        </p>
      )}
      {sets.map((set) => (
        <SetView key={set.number} set={set} data={data} presentation={presentation?.(set)} />
      ))}
    </section>
  );
}

function Lines({ label, items }: { label: string; items: readonly { key: string; name?: string | null; text: string }[] }) {
  if (items.length === 0) return null;
  return (
    <>
      <h4 className="synthetic__label">{label}</h4>
      <ul className="synthetic__list" aria-label={label}>
        {items.map(({ key, name, text }) => (
          <li key={key}>
            {name != null && <code>{name}</code>} <span>{text}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

// The rules by reason. Each group is one line with its count, and opens to its rules.
function RuleGroups({ label, groups, hint }: { label: string; groups: readonly RuleGroup[]; hint?: string | null }) {
  const id = useId();
  if (groups.length === 0) return null;
  return (
    <section className="synthetic__groups" aria-labelledby={id}>
      <h4 id={id} className="synthetic__label">
        {label}
      </h4>
      {hint != null && <p className="synthetic__next">{hint}</p>}
      {groups.map(({ title, rules }) => (
        <details key={title} className="synthetic__group">
          <summary>
            {title} <span className="synthetic__count">{plural(rules.length, "rule", "rules")}</span>
          </summary>
          <ul className="synthetic__list" aria-label={title}>
            {rules.map(({ key, words, reason, details }) => (
              <li key={key}>
                {words}
                {reason !== null && <span className="synthetic__reason">Reason of the scheme: {reason}</span>}
                {details.map((detail) => (
                  <span key={detail} className="synthetic__reason">
                    {detail}
                  </span>
                ))}
              </li>
            ))}
          </ul>
        </details>
      ))}
    </section>
  );
}

function SetView({ set, data, presentation }: { set: MadeSet; data: GeneratorData; presentation?: ReactNode }) {
  const { number, answers, state, stop, tries, blockers, test, status, insurerId, steered } = set;
  const { rules, questionTexts, insurerNames } = data.rules;
  const verdict = VERDICT_TEXT[answers.verdict];
  const titleId = useId();
  const fired = firedRules(set);
  const open = openRules(set);
  return (
    <article className="synthetic__set" aria-labelledby={titleId}>
      <header className="synthetic__head">
        <h3 id={titleId} className="synthetic__title">
          Answer set {number}
        </h3>
        <span className="synthetic__made-up">{MADE_UP}</span>
        <span className={`synthetic__verdict synthetic__verdict--${answers.verdict}`}>{verdict.label}</span>
        <span className={`synthetic__state synthetic__state--${state === "reached" ? "reached" : "other"}`}>{STATE_TEXT[state]}</span>
      </header>
      <p>{verdict.text}</p>
      <Lines label="Reasons" items={reasonsOf(answers).map(({ name, text }, index) => ({ key: String(index), name, text }))} />
      <Lines label="Notes" items={answers.fixedNotes.map(({ name, note }) => ({ key: name, name, text: FIXED_NOTE_TEXT[note] }))} />
      {state === "not sure" && <p>{NOT_SURE_TEXT}</p>}
      {test.refused !== null && <p>{test.refused === NO_INSURER_REASON ? test.refused : `The rule test gave no result. ${test.refused}`}</p>}
      <p>
        {STOP_TEXT[stop]} It made {plural(tries, "try", "tries")}. The test is at the status {status}
        {insurerId === null ? "" : `, for ${insurerLabel(insurerId, insurerNames)}`}.
      </p>
      <RuleGroups label="What stopped it" groups={blockerGroups(blockers, rules, questionTexts)} hint={nextStep(set, rules, questionTexts)} />
      {test.refused === null && (
        <>
          <p className="synthetic__counts">
            {plural(fired.length, "rule fires", "rules fire")}. {plural(open.length, "rule is", "rules are")} not evaluated.
            {test.coverage.notReached > 0 ? ` The test did not reach ${plural(test.coverage.notReached, "rule", "rules")}.` : ""}
          </p>
          <Lines label="Rules that fire" items={fired.map((rule) => ({ key: String(rule.ruleId), text: ruleText(rule, questionTexts) }))} />
          <RuleGroups label={blockers.length > 0 ? "Other rules that Assist could not evaluate" : "Rules that Assist could not evaluate"} groups={otherOpenGroups(set, questionTexts)} />
        </>
      )}
      {/* The table has its own mark, because a person can copy it without the title of the set. */}
      <details open={number === 1}>
        <summary>
          {plural(answers.answers.length, "answer", "answers")}, {MADE_UP.toLowerCase()}
        </summary>
        <div className="export-table">
          <table aria-label={`Answers of answer set ${number}, made up`}>
            <thead>
              <tr>
                <th scope="col">Question</th>
                <th scope="col">Made-up answer</th>
              </tr>
            </thead>
            <tbody>
              {shownAnswers(answers, data.set).map(({ name, text }) => (
                <tr key={name}>
                  <td>
                    <code>{name}</code>
                  </td>
                  <td>{text}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {steered.length > 0 && <p className="synthetic__hint">Assist set these answers to reach the outcome: {steered.join(", ")}.</p>}
      </details>
      {presentation}
    </article>
  );
}
