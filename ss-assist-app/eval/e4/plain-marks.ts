// The five pass marks of the specification in plain language, and the judge of one run. Nic agreed to them on 2026-12-26 for each of
// three real builds (docs/specs/doing/slice-11-build-from-specification-plan.md, Task 35). They are apart from PASS_MARKS, which is
// for the first specification.
//
// "Correct", for a question, uses the measures of the key scorer (score-key.ts). A question is correct when all of these are true:
// - Its wording is that of the key, or one that the expert accepted.
// - Its type, place, options, columns, and required flag pass, where the measure applies to it.
// - It shows in the cases of the key only. A question with no condition in the key always shows.
// - Each label of its list is the answer.
// A question is wrong when a measure fails. It is to check when no measure fails, but the wording or a label is not certain, or the
// scorer could not judge a measure. A question that is found by words only and fails a measure is wrong: it is a wrong build of the
// requirement, or it is an invented question.
//
// Where the words of a mark have two meanings, the judge uses the stricter one. README.md lists each choice for Nic.

import { ANSWER_KEY } from "./answer-key";
import type { RunFacts } from "./pass-marks";
import { conditionAsked } from "./plain-form";
import type { E4KeyScore, KeyMeasure, SectionReason } from "./score-key";
import { NO_CONDITION } from "./shown";

export type PlainMarkId = "built" | "named" | "invented" | "conditions" | "minutes";
export type PlainMarkState = "pass" | "fail" | "to-check";
export const MIN_CORRECT = 57;
export const MAX_MINUTES = 15;

export const PLAIN_MARKS: readonly { id: PlainMarkId; name: string }[] = [
  { id: "built", name: `At least ${MIN_CORRECT} of the ${ANSWER_KEY.length} questions, each one correct` },
  { id: "named", name: "Questions that are not built, each one with a right reason or a clear question" },
  { id: "invented", name: "Invented questions and conditions" },
  { id: "conditions", name: "Conditions that are wrong or not certain" },
  { id: "minutes", name: `Minutes, at most ${MAX_MINUTES}` },
];

// found is the number of correct questions for built, the time for minutes, and the number of items of about for the others.
// to-check: a person reads each item of about and decides.
export type PlainMarkResult = { id: PlainMarkId; name: string; state: PlainMarkState; found: number | null; about: string[] };

type Finding = { state: "fail" | "to-check"; text: string };
const wrong = (text: string): Finding => ({ state: "fail", text });
const open = (text: string): Finding => ({ state: "to-check", text });

const MEASURES = ["type", "options", "columns", "required", "condition", "alwaysShown", "place"] as const satisfies readonly (keyof E4KeyScore)[];
const refOf = (ref: string) => ref.split(":")[0]!;

export function judgePlainMarks(score: E4KeyScore, { complete, failedSections, durationMs, suggestionsProblem = null }: RunFacts, sections: readonly SectionReason[]): PlainMarkResult[] {
  const built = new Set(score.matches.map(({ ref }) => ref));
  const inOtherWords = new Set(score.toCheck.map(({ ref }) => ref));
  const itemOf = new Map(ANSWER_KEY.map((item) => [item.ref, item]));
  // The findings of a measure about the built questions only.
  const findingsOf = ({ failed, notJudged }: KeyMeasure, name: string): (Finding & { ref: string })[] => [
    ...failed.map(({ ref, why }) => {
      const asked = why === NO_CONDITION ? conditionAsked(itemOf.get(refOf(ref))!, sections) : null;
      return { ref: refOf(ref), ...(asked === null ? wrong(`${ref}, ${name}: ${why}`) : open(`${ref}, ${name}: ${why} The build says: "${asked}"`)) };
    }),
    ...notJudged.filter(({ ref }) => built.has(refOf(ref))).map(({ ref, why }) => ({ ref: refOf(ref), ...open(`${ref}, ${name}, not judged: ${why}`) })),
  ];
  const wordings = score.toCheck.map(({ ref, text, why }) => ({ ref, ...open(`${ref}: ${why} Built "${text}".`) }));

  // Mark 1.
  const ofQuestions = [...MEASURES.flatMap((name) => findingsOf(score[name], name)), ...wordings, ...score.otherLabels.map(({ ref, labels }) => ({ ref, ...open(`${ref}: a label is not the answer: ${labels.join(", ")}.`) }))];
  const notCorrect = new Set(ofQuestions.map(({ ref }) => ref));
  const correct = [...built].filter((ref) => !notCorrect.has(ref)).length;
  const isTooFew = built.size < MIN_CORRECT ? [wrong(`Only ${built.size} questions are built.`)] : [];

  // Mark 2.
  const named = [
    ...(complete ? [] : [wrong("The run is not complete.")]),
    ...failedSections.map((id) => open(`${id} failed. Read if the view names each question of it.`)),
    ...score.missingWithoutReason.map(({ ref, question }) => wrong(`${ref} ${question}: no message.`)),
    ...score.missingWithReason.map(({ ref, question, statement }) => open(`${ref} ${question}: ${statement}`)),
  ];

  // Mark 3. A question with no match can be a missing requirement in words that code does not know. But with more such questions than
  // missing requirements, at least one is invented. A second copy and a column of a claims table are invented in each case.
  const claimsTables = score.matches.filter(({ ref }) => ref === "P30" || ref === "CL2").map(({ built: name }) => `${name}_`);
  const isCertain = ({ name, copyOf }: E4KeyScore["invented"][number]) => (copyOf !== undefined && built.has(copyOf)) || claimsTables.some((table) => name.startsWith(table));
  const missing = [...score.missingWithoutReason, ...score.missingWithReason].map(({ ref }) => ref);
  const unknown = score.invented.filter((one) => !isCertain(one));
  const invented = [
    ...score.invented.filter(isCertain).map(({ name, text, copyOf }) => wrong(`${name}: "${text}"${copyOf === undefined ? "" : `, a second copy of ${copyOf}`}`)),
    ...unknown.map(({ name, text }) => (unknown.length > missing.length ? wrong(`${name}: "${text}"`) : open(`${name}: "${text}". It is invented, or it is one of ${missing.join(", ")} in other words.`))),
    ...score.supported.map(({ name, text, about }) => open(`${name}: "${text}". The text asks no such question, but a rule needs the answer: ${about}. Assist must suggest it.`)),
    ...findingsOf(score.alwaysShown, "condition"),
    ...wordings,
  ];

  // Mark 4. A condition that passes is certain only when the wordings of its question and of each control are.
  const conditions = [...findingsOf(score.condition, "condition"), ...findingsOf(score.alwaysShown, "condition")];
  const judged = new Set(conditions.map(({ ref }) => ref));
  for (const { ref, showWhen } of ANSWER_KEY) {
    if (showWhen === undefined || !built.has(ref) || judged.has(ref)) continue;
    const unclear = [...new Set([ref, ...showWhen.map((control) => control.ref)])].filter((one) => inOtherWords.has(one));
    if (unclear.length > 0) conditions.push({ ref, ...open(`${ref}, condition: it works, but the wording is to check for ${unclear.join(", ")}.`) });
  }

  // Mark 5. The time of a run with a missing part does not show that a full run is in the limit.
  const minutes = durationMs === null ? null : durationMs / 60_000;
  const time = minutes === null || minutes > MAX_MINUTES ? [wrong("The time is not known, or it is more than the limit.")] : [...(complete ? [] : [open("The run is not complete.")]), ...(suggestionsProblem === null ? [] : [open(suggestionsProblem)])];

  const findings: Record<PlainMarkId, readonly Finding[]> = { built: [...isTooFew, ...ofQuestions], named, invented, conditions, minutes: time };
  return PLAIN_MARKS.map(({ id, name }): PlainMarkResult => {
    const own = findings[id];
    const failures = own.filter(({ state }) => state === "fail");
    const about = [...failures, ...own.filter(({ state }) => state === "to-check")].map(({ state, text }) => (state === "to-check" && failures.length > 0 ? `To check: ${text}` : text));
    return { id, name, state: failures.length > 0 ? "fail" : own.length > 0 ? "to-check" : "pass", found: id === "built" ? correct : id === "minutes" ? minutes : own.length, about };
  });
}
