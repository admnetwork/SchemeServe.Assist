import { lookupIdsOfSet } from "../bundle/scheme";
import type { ChatReads, OpenScheme, SchemeRules, ToolFailure } from "../chat/tool";
import type { EnvironmentName } from "../environments";
import type { AgentAnswers } from "../formula/evaluate";
import { lookupOptions, type QuoteType } from "../ingest/set-behaviour";
import { parseQuestionSet } from "../question-set/parse";
import type { QuestionSet } from "../question-set/types";
import { isReferralRuleStatus } from "../rules/status-groups";
import { reachOutcome, type OutcomeControl, type OutcomeLimits, type OutcomeResult } from "./outcome";
import { unreadName } from "./outcome-words";
import type { ScenarioOutcome } from "./scenario";

// The answer sets of one request (slice 13 Task 37). The generator panel and the chat tool use the same reads and the same
// functions, so the same request gives the same sets in both. A time limit can end a search earlier on a slow machine.

export const MAX_SETS = 10;

// The reads of the generator. Each one is a read of the chat tools, so it cannot write.
export type GeneratorReads = Pick<ChatReads, "getQuestionSet" | "loadRules" | "getLookupRows">;

export type GeneratorData = {
  set: QuestionSet;
  rules: SchemeRules;
  // The options of each data lookup that Assist read in full, by lookup id.
  lookups: ReadonlyMap<string, readonly string[]>;
  // One fixed text for each part that Assist did not read.
  notRead: string[];
};

export type GeneratorRead = { ok: true; data: GeneratorData } | { ok: false; what: string; failure: ToolFailure };

// The most rows of one read (LOOKUP_ROWS_PAGE_SIZE in src/client/data-lookups.ts). A lookup with more rows is not read.
const LOOKUP_ROWS = 250_000;
const LOOKUPS_AT_ONCE = 4;

const endsSession = ({ kind }: ToolFailure): boolean => kind === "session-ended" || kind === "signed-out";

export async function readGenerator(scheme: Pick<OpenScheme, "schemeId" | "version">, reads: GeneratorReads, stopped: () => boolean): Promise<GeneratorRead> {
  const [set, rules] = await Promise.all([reads.getQuestionSet(scheme.schemeId, scheme.version), reads.loadRules(scheme.schemeId)]);
  const noRules = "Assist could not read the rules.";
  if (!rules.ok && endsSession(rules)) return { ok: false, what: noRules, failure: rules };
  if (!set.ok) return { ok: false, what: "Assist could not read the question set.", failure: set };
  if (!rules.ok) return { ok: false, what: noRules, failure: rules };
  const parsed = parseQuestionSet(set.data);
  if (!parsed.ok) return { ok: false, what: "Assist could not read the question set.", failure: { kind: "bad-json" } };

  const ids = lookupIdsOfSet(set.data);
  const read = new Map<number, string[]>();
  let next = 0;
  let ended: ToolFailure | null = null;
  const worker = async () => {
    while (next < ids.length && ended === null && !stopped()) {
      const id = ids[next++]!;
      const rows = await reads.getLookupRows(id, 0, LOOKUP_ROWS);
      if (!rows.ok && endsSession(rows)) ended = rows;
      if (rows.ok && rows.data.rows.length === rows.data.rowCount) read.set(id, lookupOptions(rows.data.rows));
    }
  };
  await Promise.all(Array.from({ length: Math.min(LOOKUPS_AT_ONCE, ids.length) }, worker));
  if (ended !== null) return { ok: false, what: "Assist could not read the data lookups.", failure: ended };
  if (stopped()) return { ok: false, what: "The read stopped.", failure: { kind: "stopped" } };
  return {
    ok: true,
    data: {
      set: parsed.set,
      rules: rules.data,
      lookups: new Map(ids.flatMap((id) => (read.has(id) ? [[String(id), read.get(id)!] as const] : []))),
      notRead: [
        ...ids.filter((id) => !read.has(id)).map((id) => `Assist did not read data lookup ${id}.`),
        ...(rules.data.problems.length > 0 ? [`Assist could not read ${rules.data.problems.map(unreadName).join(", ")}. The rule test does not run ${rules.data.problems.length === 1 ? "it" : "them"}.`] : []),
      ],
    },
  };
}

export type SetRequest = {
  outcome: ScenarioOutcome;
  count: number;
  quoteType: QuoteType;
  // The status and the insurer of the rule test. A named rule uses its own status, and its own insurer when it has one.
  status: string;
  insurerId: number | null;
  instructions: string;
  seed: string;
  today: string;
  fixed?: Record<string, string>;
  agentAnswers?: AgentAnswers;
  // Make only this set of the count, from 1.
  only?: number;
};

// number is the place of the set in its request, from 1.
export type MadeSet = OutcomeResult & { number: number; status: string; insurerId: number | null };

const namedRule = ({ outcome }: SetRequest, { rules }: GeneratorData) => (outcome.kind === "rule" ? rules.rules.find(({ ruleId }) => ruleId === outcome.ruleId) : undefined);

// Why the generator cannot use the request, for the person and the model. Null when it can.
export function requestProblem(request: SetRequest, data: GeneratorData): string | null {
  const { outcome, count, seed } = request;
  if (!Number.isInteger(count) || count < 1 || count > MAX_SETS) return `Choose a whole number of answer sets from 1 to ${MAX_SETS}.`;
  if (seed.trim() === "") return "Give a seed.";
  const rule = namedRule(request, data);
  if (outcome.kind === "rule" && rule === undefined) return `The scheme has no rule ${outcome.ruleId} that Assist can read.`;
  if (isReferralRuleStatus(rule?.caseRecordStatus ?? request.status)) return "The rule test does not run at the status Referral. The rules apply this status, and a change to it does not run the rules.";
  return null;
}

const OUTCOME_NAME = { clean: "Clean", refer: "Refer", decline: "Decline" } as const;

export const outcomeName = (outcome: ScenarioOutcome): string => (outcome.kind === "rule" ? `Rule ${outcome.ruleId} fires` : OUTCOME_NAME[outcome.kind]);

export type SetsProgress = { sets: readonly MadeSet[]; working: number | null };

// Make the sets one after the other. The seed of each set is the seed of the request and its number, so one set alone is
// the same as in the list. When the person stops the work, the sets that are done stay.
export async function makeSets(
  data: GeneratorData,
  scheme: Pick<OpenScheme, "schemeId">,
  environment: EnvironmentName,
  request: SetRequest,
  control: OutcomeControl,
  onProgress: (progress: SetsProgress) => void = () => undefined,
  limits: Partial<OutcomeLimits> = {},
): Promise<{ sets: MadeSet[]; stopped: boolean }> {
  const rule = namedRule(request, data);
  const status = rule?.caseRecordStatus ?? request.status;
  const insurerId = rule !== undefined && rule.insurerId !== 0 ? rule.insurerId : request.insurerId;
  const name = outcomeName(request.outcome);
  const sets: MadeSet[] = [];
  const numbers = request.only === undefined ? Array.from({ length: request.count }, (_, index) => index + 1) : [request.only];
  for (const number of numbers) {
    onProgress({ sets: [...sets], working: number });
    await control.pause();
    if (control.stopped()) return { sets, stopped: true };
    const result = await reachOutcome(
      {
        set: data.set,
        rules: data.rules.rules,
        unread: data.rules.problems,
        lookups: data.lookups,
        status,
        insurerId,
        insurerName: insurerId === null ? null : (data.rules.insurerNames.get(insurerId) ?? null),
        agentAnswers: request.agentAnswers,
        scenario: {
          name: `${name}, set ${number}`,
          purpose: `Made-up answers for the outcome "${name}".`,
          schemeId: scheme.schemeId,
          environment,
          questionSetId: data.set.questionSetId ?? null,
          quoteType: request.quoteType,
          outcome: request.outcome,
          instructions: request.instructions,
          seed: `${request.seed.trim()}-${number}`,
          today: request.today,
          ...(request.fixed ? { fixed: request.fixed } : {}),
        },
      },
      control,
      limits,
    );
    if (result.stop === "stopped") return { sets, stopped: true };
    sets.push({ ...result, number, status, insurerId });
    // Each other set would stop at the same place.
    if (result.stop === "question" || result.stop === "refused") break;
  }
  onProgress({ sets: [...sets], working: null });
  return { sets, stopped: false };
}
