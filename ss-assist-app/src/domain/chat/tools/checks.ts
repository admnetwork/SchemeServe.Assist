import { checkSummary, plainState, STATE_LABEL } from "../../checks/check-words";
import { openSetChecks } from "../../checks/open-set-checks";
import { runRuleChecks, RULE_CHECKS } from "../../checks/rules/run-rule-checks";
import type { RuleCheckResult, RuleFinding } from "../../checks/rules/types";
import { ALL_CHECKS } from "../../checks/run-checks";
import type { CheckResult } from "../../checks/types";
import { parseQuestionSet, type ParseIssue } from "../../question-set/parse";
import { pageFrom, PAGE_CHARS } from "../index-text";
import { sourceText } from "../source-text";
import { readArgs, type ChatReads, type ChatTool, type OpenScheme, type ReadResult, type SchemeRules, type ToolFailure } from "../tool";
import { endsSession, failed, failureText, FROM_SCHEMA, needsScheme, onOpenScheme, optionalNumber, pastEnd } from "./common";
import { RULES_VERSION, rulesNote } from "./rules";

// The tool that gives the results of the checks (slice 13 Task 13). It runs the checks of the open and of the rules view on the
// same reads. A check is code, so it needs no write and no model.

const UNREADABLE = "Assist could not run the checks.";

export const CHECK_LEFT_OUT = { source: "the source of each check in the code of SchemeServe", debug: "the debug text of a finding" } as const;

type Use = "shown" | keyof typeof CHECK_LEFT_OUT;

export const CHECK_USE = {
  // level and state give the word of the state.
  result: { id: "shown", level: "shown", title: "shown", state: "shown", findings: "shown", source: "source", reason: "shown", note: "shown" } satisfies Record<keyof CheckResult | "reason" | "note", Use>,
  finding: { target: "shown", message: "shown", ruleIds: "shown", debug: "debug" } satisfies Record<keyof RuleFinding, Use>,
} as const;

type Part = "question set" | "rules";
type Row = { part: Part; result: CheckResult | RuleCheckResult };
type FindingRow = { target: string; message: string; ruleIds?: number[] };

const findingsOf = (result: CheckResult | RuleCheckResult): FindingRow[] =>
  result.findings.map((finding: CheckResult["findings"][number] | RuleFinding) => ({ target: finding.target, message: finding.message, ...("ruleIds" in finding ? { ruleIds: finding.ruleIds } : {}) }));

function rowOf({ part, result }: Row, findings?: readonly FindingRow[]) {
  return {
    id: result.id,
    part,
    title: result.title,
    state: STATE_LABEL[plainState(result)],
    ...(result.state === "not evaluated" ? { reason: result.reason } : {}),
    findingCount: result.findings.length,
    ...(result.state === "failed" && result.note !== undefined ? { note: result.note } : {}),
    ...(findings && findings.length > 0 ? { findings } : {}),
  };
}

type Checked = { ok: true; rows: Row[]; notes: string[] } | { ok: false; note: string; failure: ToolFailure };

function setPart(read: ReadResult<unknown>, version: OpenScheme["version"]): Checked {
  const fail = (failure: ToolFailure): Checked => ({ ok: false, failure, note: `The question set checks did not run, because Assist could not read the question set (${failureText(failure)}).` });
  if (!read.ok) return fail(read);
  const parsed = parseQuestionSet(read.data);
  if (!parsed.ok) return fail({ kind: "bad-json" });
  const { results, note, riskGroupsRead } = openSetChecks(parsed.set, version);
  return {
    ok: true,
    rows: results.map((result) => ({ part: "question set", result })),
    notes: [
      `The question set checks read the ${version} question set. They do not read a draft of the person.`,
      ...(note === null ? [] : [note]),
      ...(riskGroupsRead ? [] : ["SchemeServe gave no risk groups, so the checks of the risk groups did not run in full. SchemeServe gives them only to a user of the account that owns the scheme."]),
    ],
  };
}

export const ruleCheckResults = ({ checkSources, insurerNames, rules }: SchemeRules): RuleCheckResult[] => runRuleChecks({ ...checkSources, insurerNames, rules });

function rulesPart(read: ReadResult<SchemeRules>): Checked {
  if (!read.ok) return { ok: false, failure: read, note: `The rule checks did not run, because Assist could not read the rules (${failureText(read)}).` };
  return {
    ok: true,
    rows: ruleCheckResults(read.data).map((result) => ({ part: "rules", result })),
    notes: [`The rule checks read only the rules that are switched on. ${rulesNote(read.data)} ${RULES_VERSION}`],
  };
}

export type SchemeChecks = { ok: true; rows: Row[]; notes: string[]; missing: { part: Part; note: string }[] } | { ok: false; failure: ToolFailure };

// The results of both parts. It fails when both reads fail, or when the session ended in one of them.
export async function schemeChecks(scheme: OpenScheme, reads: ChatReads): Promise<SchemeChecks> {
  const set = setPart(await reads.getQuestionSet(scheme.schemeId, scheme.version), scheme.version);
  if (!set.ok && endsSession(set.failure)) return { ok: false, failure: set.failure };
  const rules = rulesPart(await reads.loadRules(scheme.schemeId));
  if (!rules.ok && (endsSession(rules.failure) || !set.ok)) return { ok: false, failure: endsSession(rules.failure) || set.ok ? rules.failure : set.failure };
  const checked: SchemeChecks = { ok: true, rows: [], notes: [], missing: [] };
  for (const [part, result] of [["question set", set], ["rules", rules]] as const) {
    if (result.ok) {
      checked.rows.push(...result.rows);
      checked.notes.push(...result.notes);
    } else {
      checked.notes.push(result.note);
      checked.missing.push({ part, note: `The ${part === "rules" ? "rule" : part} checks did not run` });
    }
  }
  return checked;
}

const NOTE = [
  "A Problem blocks the sign-off of a change. A Note is a warning.",
  "Not run means that the check gave no result, so do not say that it passed.",
  "The checks do not test everything. A scheme with no finding can still have an error.",
  `The result leaves out ${Object.values(CHECK_LEFT_OUT).join("; ")}.`,
].join(" ");

const CHECK_IDS: readonly string[] = [...ALL_CHECKS, ...RULE_CHECKS].map(({ id }) => id);

export const readChecks: ChatTool<{ checkId?: string; from?: number }> = {
  name: "read_checks",
  class: "read",
  source: "scheme",
  description:
    "Run the checks of Assist on the open scheme, and give the results: the checks of the question set and the warnings on the rules. With no argument, it gives each check. With checkId, it gives the findings of one check.",
  help: "Gives the results of the checks on the question set and the rules of the open scheme.",
  schema: {
    type: "object",
    properties: { checkId: { type: "string", enum: CHECK_IDS, description: "The id of one check." }, from: FROM_SCHEMA },
    required: [],
    additionalProperties: false,
  },
  parse(value) {
    const read = readArgs(value, ["checkId", "from"]);
    if (!read.ok) return read;
    const issues: ParseIssue[] = [];
    const given = Object.hasOwn(read.fields, "checkId");
    const checkId = CHECK_IDS.find((id) => id === read.fields.checkId);
    if (given && checkId === undefined) issues.push({ path: "$.checkId", message: `expected one of ${CHECK_IDS.join(", ")}` });
    const from = optionalNumber(read.fields, "from", issues);
    if (!given && from !== undefined) issues.push({ path: "$.from", message: "expected no from without checkId" });
    return issues.length > 0 ? { ok: false, issues } : { ok: true, args: { checkId, from } };
  },
  blocked: needsScheme,
  run: onOpenScheme(UNREADABLE, async ({ checkId, from = 1 }, { environment, scheme }, { reads }) => {
    const checked = await schemeChecks(scheme, reads);
    if (!checked.ok) return failed(UNREADABLE, checked.failure);
    const missing = checked.missing.map(({ note }) => `. ${note}`).join("");
    const answer = (note: string, checks: unknown[], line: string) =>
      ({ state: "done", text: sourceText({ source: "the checks of Assist on the open scheme", environment, scheme, note: `${note} ${checked.notes.join(" ")} ${NOTE}`, data: { checks } }), line: `${line}${missing}` }) as const;

    if (checkId !== undefined) {
      const row = checked.rows.find(({ result }) => result.id === checkId);
      if (!row) return answer("This check has no result.", [], "Read no result of the check");
      const page = pageFrom(findingsOf(row.result), from, "finding");
      if (!page) return pastEnd(row.result.findings.length);
      return answer(`One check. Findings: ${page.note}`, [rowOf(row, page.items)], `Read the check "${row.result.title}"`);
    }

    const results = checked.rows.map(({ result }) => result);
    const whole = checked.rows.map((row) => rowOf(row, findingsOf(row.result)));
    const fits = JSON.stringify(whole).length <= PAGE_CHARS;
    const note = fits ? "The list has each finding." : "The list gives the number of findings only. Read one check by its id for its findings.";
    return answer(`Checks: ${checkSummary(results)} ${note}`, fits ? whole : checked.rows.map((row) => rowOf(row)), `Read ${checkSummary(results).slice(0, -1)}`);
  }),
};
