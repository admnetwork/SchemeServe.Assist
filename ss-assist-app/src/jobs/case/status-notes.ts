import { ruleTestOpen } from "../../domain/checks/case/rule-test-open";
import type { CheckResult } from "../../domain/checks/types";
import { ruleList, ruleListAtStart } from "../../domain/rules/rule-list";
import type { ConsequencesView } from "./useConsequences";

// The notes of a status change, beside Confirm (CA6 of slice 19, artboards C04 and C05). They are the status checks that did not
// pass. None blocks Confirm. Each note says where it comes from, and the note about the consequences names its rules.

export const STATUS_NOTES_TEXT = {
  title: "Notes on this change",
  neverBlock: "A note never blocks Confirm.",
  inChange: (count: number) => `${count === 1 ? "1 note is" : `${count} notes are`} below, in Change.`,
  notDecided: (ids: readonly number[]) => `Assist cannot say if ${ruleList(ids)} ${ids.length === 1 ? "fires" : "fire"}. The consequences may run.`,
  question: (ids: readonly number[]) => `${ruleListAtStart(ids)} ${ids.length === 1 ? "waits" : "wait"} for your answer. Assist cannot say the consequences before it.`,
  reading: "Assist reads the rules now, so it cannot say the consequences yet.",
  platform: "Fact from the platform",
  assumption: "An assumption of Assist",
  rules: "Assist's reading of the rules",
} as const;

export type StatusNote = { result: CheckResult; from: string };

function fromOf({ id, source }: CheckResult): string {
  if (id === ruleTestOpen.id) return STATUS_NOTES_TEXT.rules;
  return source.startsWith("Assumption") ? STATUS_NOTES_TEXT.assumption : STATUS_NOTES_TEXT.platform;
}

const unique = (ids: readonly number[]) => [...new Set(ids)];

function named(result: CheckResult, view: ConsequencesView | undefined): CheckResult {
  if (result.id !== ruleTestOpen.id || view === undefined) return result;
  if (view.kind === "reading" && result.state === "not evaluated") return { ...result, reason: STATUS_NOTES_TEXT.reading };
  if (view.kind !== "ready" || result.state !== "failed") return result;
  const { lines, questions } = view.consequences;
  const notDecided = unique(lines.filter((line) => line.notEvaluated).map(({ ruleId }) => ruleId));
  const stopped = unique(questions.map(({ stoppedAt }) => stoppedAt));
  const messages = [...(notDecided.length > 0 ? [STATUS_NOTES_TEXT.notDecided(notDecided)] : []), ...(stopped.length > 0 ? [STATUS_NOTES_TEXT.question(stopped)] : [])];
  const target = result.findings[0]?.target ?? "";
  return messages.length === 0 ? result : { ...result, findings: messages.map((message) => ({ target, message })) };
}

export function statusNotes(checks: readonly CheckResult[], view: ConsequencesView | undefined): StatusNote[] {
  return checks.filter(({ state }) => state !== "passed").map((result) => ({ result: named(result, view), from: fromOf(result) }));
}
