// The five pass marks of the specification in plain language, and the judge of one run. Nic agreed to them on 2026-12-26 for each of
// three real builds (docs/specs/doing/slice-11-build-from-specification-plan.md, Task 35). They are apart from PASS_MARKS, which is
// for the first specification.
//
// On the same day Nic changed mark 1: "as long as the misses on a build are explained well then the number built is essentially
// irrelevant as long as nothing basic is missed". So the count of the built questions is information only. basic.ts says which
// questions are basic. His approval of that list is provisional: he decides again at the first scored results.
//
// - A missing basic question fails mark 1, also when the build gives a reason.
// - A basic question that cannot do its job counts as missing, such as a list with no HMO, or a question of each property
//   that is asked one time for the policy (Nic, 2026-12-26, score-key.ts).
// - Each other fault of a built question fails no mark. plainReport lists it for a person to read. But a condition has mark 4.
//
// Where the words of a mark have two meanings, the judge uses the stricter one. README.md lists each choice for Nic.

import { ANSWER_KEY } from "./answer-key";
import { BASIC_APPROVAL_TEXT, BASIC_QUESTIONS, isBasic as isPlainBasic } from "./basic";
import type { RunFacts } from "./pass-marks";
import { conditionAsked as plainConditionAsked } from "./plain-form";
import { PLAIN_QUOTES } from "./plain-trace";
import type { E4KeyScore, KeyMeasure, SectionReason } from "./score-key";
import { NO_CONDITION } from "./shown";

export type PlainMarkId = "basic" | "named" | "invented" | "conditions" | "minutes";
export type PlainMarkState = "pass" | "fail" | "to-check";
export const MAX_MINUTES = 15;

export const PLAIN_MARKS: readonly { id: PlainMarkId; name: string }[] = [
  { id: "basic", name: "Basic questions that are missing" },
  { id: "named", name: "Questions that are not built, each one with a right reason or a clear question" },
  { id: "invented", name: "Invented questions and conditions" },
  { id: "conditions", name: "Conditions that are wrong or not certain" },
  { id: "minutes", name: `Minutes, at most ${MAX_MINUTES}` },
];

// found is the time for minutes, and the number of failures for the others. toCheck is the number of the other items of about.
// to-check: a person reads each item of about and decides.
export type PlainMarkResult = { id: PlainMarkId; name: string; state: PlainMarkState; found: number | null; toCheck: number; about: string[] };

type Finding = { state: "fail" | "to-check"; text: string };
const wrong = (text: string): Finding => ({ state: "fail", text });
const open = (text: string): Finding => ({ state: "to-check", text });

const FAULT_MEASURES = ["type", "options", "columns", "required", "place"] as const satisfies readonly (keyof E4KeyScore)[];
const refOf = (ref: string) => ref.split(":")[0]!;

// What the judge needs from a key. The second specification has its own (second/subject.ts), with the same five marks.
export type MarkSubject = {
  // The questions of the key, in order. controls has the refs of the questions that a condition tests.
  items: readonly { ref: string; text: string; controls?: readonly string[] }[];
  isBasic: (ref: string) => boolean;
  // Why a question is basic, or the effect on a case without it.
  whyBasic: (ref: string) => string;
  // The words of the specification.
  askedOf: (ref: string) => string;
  conditionAsked: (ref: string, sections: readonly SectionReason[]) => string | null;
  // The refs of the tables of claims.
  claimsTables: readonly string[];
  // Who approved the list of the basic questions.
  approval: string;
};
const keyItem = new Map(ANSWER_KEY.map((item) => [item.ref, item]));
export const PLAIN_SUBJECT: MarkSubject = {
  items: ANSWER_KEY.map(({ ref, text, showWhen }) => ({ ref, text, ...(showWhen === undefined ? {} : { controls: showWhen.map((control) => control.ref) }) })),
  isBasic: isPlainBasic,
  whyBasic: (ref) => BASIC_QUESTIONS[ref]!.why,
  askedOf: (ref) => [PLAIN_QUOTES[ref] ?? ""].flat().join(" "),
  conditionAsked: (ref, sections) => plainConditionAsked(keyItem.get(ref)!, sections),
  claimsTables: ["P30", "CL2"],
  approval: BASIC_APPROVAL_TEXT,
};

export type PlainFault = { ref: string; question: string; basic: boolean; what: (typeof FAULT_MEASURES)[number] | "wording" | "label"; text: string };
// asked is the words of the plain specification. says is what the build says, or null.
export type PlainMiss = { ref: string; question: string; basic: boolean; asked: string; says: string | null };
// A basic question that is missing or cannot do its job. build is what the build has or says, and effect is the effect on a case.
export type BasicFailure = { ref: string; question: string; asked: string; build: string; effect: string };
export type PlainReport = {
  basicFailures: BasicFailure[];
  // For information. withNoFault is the number of built questions with no fault in the list and with a right condition.
  built: { of: number; passed: number; withNoFault: number };
  // For a person to read. No mark uses them. The basic questions come first.
  faults: PlainFault[];
  misses: PlainMiss[];
};

const basicFirst = <T extends { basic: boolean }>(items: readonly T[]): T[] => [...items.filter(({ basic }) => basic), ...items.filter(({ basic }) => !basic)];

export function plainReport(score: E4KeyScore, { items, isBasic, whyBasic, askedOf }: MarkSubject = PLAIN_SUBJECT): PlainReport {
  const textOf = new Map(items.map(({ ref, text }) => [ref, text]));
  const about = (ref: string) => ({ ref, question: textOf.get(ref)!, basic: isBasic(ref) });
  const faults: PlainFault[] = [
    ...score.toCheck.map(({ ref, text }) => ({ ...about(ref), what: "wording" as const, text: `The build asks "${text}". Read if it has the same meaning.` })),
    ...FAULT_MEASURES.flatMap((what) => score[what].failed.map(({ ref, why }) => ({ ...about(refOf(ref)), what, text: ref.includes(":") ? `${why} (${ref.split(": ")[1]})` : why }))),
    ...score.otherLabels.map(({ ref, labels }) => ({ ...about(ref), what: "label" as const, text: `The label is not the answer: ${labels.join(", ")}.` })),
  ];
  const withFault = new Set([...faults, ...score.condition.failed, ...score.alwaysShown.failed].map(({ ref }) => ref));
  const says = new Map(score.missingWithReason.map(({ ref, statement }) => [ref, statement]));
  const missing = [...score.missingWithReason, ...score.missingWithoutReason].map(({ ref }) => ref);
  const problems = new Map((score.unusable ?? []).map(({ ref, built, why }) => [ref, `It has ${built}, but it cannot do its job. ${why}`]));
  const basicFailures = items.filter(({ ref }) => isBasic(ref) && (missing.includes(ref) || problems.has(ref))).map(({ ref, text }): BasicFailure => {
    const reason = says.get(ref);
    const build = problems.get(ref) ?? (reason === undefined ? "The build does not have it, and it gives no message." : `The build does not have it. It says: "${reason}"`);
    return { ref, question: text, asked: askedOf(ref), build, effect: whyBasic(ref) };
  });
  return {
    basicFailures,
    built: { of: items.length, passed: score.matches.length, withNoFault: score.matches.filter(({ ref }) => !withFault.has(ref)).length },
    faults: basicFirst(faults),
    misses: basicFirst(items.filter(({ ref }) => missing.includes(ref)).map(({ ref }) => ({ ...about(ref), asked: askedOf(ref), says: says.get(ref) ?? null }))),
  };
}

export function judgePlainMarks(score: E4KeyScore, { complete, failedSections, durationMs, suggestionsProblem = null }: RunFacts, sections: readonly SectionReason[], { items, isBasic, whyBasic: basicReason, conditionAsked, claimsTables: tableRefs }: MarkSubject = PLAIN_SUBJECT): PlainMarkResult[] {
  const textOf = (ref: string) => items.find((item) => item.ref === ref)!.text;
  const built = new Set(score.matches.map(({ ref }) => ref));
  const inOtherWords = new Set(score.toCheck.map(({ ref }) => ref));
  // The findings of a measure about the built questions only.
  const findingsOf = ({ failed, notJudged }: KeyMeasure, name: string): (Finding & { ref: string })[] => [
    ...failed.map(({ ref, why }) => {
      const asked = why === NO_CONDITION ? conditionAsked(refOf(ref), sections) : null;
      // A condition must work, so what the build says about a missing one is information only.
      return { ref: refOf(ref), ...wrong(`${ref}, ${name}: ${why}${asked === null ? "" : ` The build says: "${asked}"`}`) };
    }),
    ...notJudged.filter(({ ref }) => built.has(refOf(ref))).map(({ ref, why }) => ({ ref: refOf(ref), ...open(`${ref}, ${name}, not judged: ${why}`) })),
  ];
  const wordings = score.toCheck.length === 0 ? [] : [open(`${score.toCheck.length} questions have other words than the key. Read them in the list of faults: a question with another meaning is invented.`)];

  const doubtsOf = (mark: "basic" | "invented") => (score.doubts ?? []).filter((one) => one.mark === mark && (mark === "invented" || isBasic(one.ref))).map(({ ref, why }) => open(`${ref} ${textOf(ref)} ${why}`));

  // Mark 2.
  const named = [
    ...(complete ? [] : [wrong("The run is not complete.")]),
    ...failedSections.map((id) => open(`${id} failed. Read if the view names each question of it.`)),
    ...score.missingWithoutReason.map(({ ref, question }) => wrong(`${ref} ${question}: no message.`)),
    ...score.missingWithReason.map(({ ref, question, statement }) => open(`${ref} ${question}: ${statement}`)),
  ];

  // Mark 3. A question with no match can be a missing requirement in words that code does not know. But with more such questions than
  // missing requirements, at least one is invented. A second copy and a column of a claims table are invented in each case.
  const claimsTables = score.matches.filter(({ ref }) => tableRefs.includes(ref)).map(({ built: name }) => `${name}_`);
  const isCertain = ({ name, copyOf }: E4KeyScore["invented"][number]) => (copyOf !== undefined && built.has(copyOf)) || claimsTables.some((table) => name.startsWith(table));
  const missing = [...score.missingWithoutReason, ...score.missingWithReason].map(({ ref }) => ref);
  const unknown = score.invented.filter((one) => !isCertain(one));
  const invented = [
    ...score.invented.filter(isCertain).map(({ name, text, copyOf }) => wrong(`${name}: "${text}"${copyOf === undefined ? "" : `, a second copy of ${copyOf}`}`)),
    ...unknown.map(({ name, text }) => (unknown.length > missing.length ? wrong(`${name}: "${text}"`) : open(`${name}: "${text}". It is invented, or it is one of ${missing.join(", ")} in other words.`))),
    ...score.supported.map(({ name, text, about }) => open(`${name}: "${text}". The text asks no such question, but a rule needs the answer: ${about}. Assist must suggest it.`)),
    ...findingsOf(score.alwaysShown, "condition"),
    ...doubtsOf("invented"),
    ...wordings,
  ];

  // Mark 1. A question with no match can be a missing basic question in other words. But with fewer such questions than missing basic
  // ones, at least one is missing. A question that is found by words only is not certain.
  const missingBasic = missing.filter(isBasic);
  const canBeOther = missingBasic.length > 0 && missingBasic.length <= unknown.length;
  const whyBasic = (ref: string) => `Why it is basic: ${basicReason(ref)}`;
  const unusable = (score.unusable ?? []).filter(({ ref }) => isBasic(ref));
  const basic = [
    ...missingBasic.map((ref) => {
      const text = `${ref} ${textOf(ref)} ${whyBasic(ref)}`;
      return canBeOther ? open(`${text} The build can have it in other words: ${unknown.map((one) => `"${one.text}"`).join(", ")}.`) : wrong(text);
    }),
    ...unusable.map(({ ref, why }) => wrong(`${ref} ${textOf(ref)} The build has it, but it cannot do its job. ${why} ${whyBasic(ref)}`)),
    ...score.toCheck.filter(({ ref }) => isBasic(ref) && !unusable.some((one) => one.ref === ref)).map(({ ref, text }) => open(`${ref} ${textOf(ref)} The build asks "${text}". Read if it has the same meaning.`)),
    ...doubtsOf("basic"),
  ];

  // Mark 4. A condition that passes is certain only when the wordings of its question and of each control are.
  const conditions = [...findingsOf(score.condition, "condition"), ...findingsOf(score.alwaysShown, "condition")];
  const judged = new Set(conditions.map(({ ref }) => ref));
  for (const { ref, controls } of items) {
    if (controls === undefined || !built.has(ref) || judged.has(ref)) continue;
    const unclear = [...new Set([ref, ...controls])].filter((one) => inOtherWords.has(one));
    if (unclear.length > 0) conditions.push({ ref, ...open(`${ref}, condition: it works, but the wording is to check for ${unclear.join(", ")}.`) });
  }

  // Mark 5. The time of a run with a missing part does not show that a full run is in the limit.
  const minutes = durationMs === null ? null : durationMs / 60_000;
  const time = minutes === null || minutes > MAX_MINUTES ? [wrong("The time is not known, or it is more than the limit.")] : [...(complete ? [] : [open("The run is not complete.")]), ...(suggestionsProblem === null ? [] : [open(suggestionsProblem)])];

  const findings: Record<PlainMarkId, readonly Finding[]> = { basic, named, invented, conditions, minutes: time };
  return PLAIN_MARKS.map(({ id, name }): PlainMarkResult => {
    const own = findings[id];
    const failures = own.filter(({ state }) => state === "fail");
    const about = [...failures, ...own.filter(({ state }) => state === "to-check")].map(({ state, text }) => (state === "to-check" && failures.length > 0 ? `To check: ${text}` : text));
    return { id, name, state: failures.length > 0 ? "fail" : own.length > 0 ? "to-check" : "pass", found: id === "minutes" ? minutes : failures.length, toCheck: own.length - failures.length, about };
  });
}
