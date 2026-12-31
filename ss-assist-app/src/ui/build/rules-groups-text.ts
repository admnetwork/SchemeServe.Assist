import type { GroupAnswer, GroupKind } from "../../domain/build/rules/decision-groups";
import { plural } from "../text";

// The words of the groups of the decisions (slice 18 Task 8c), for an underwriter. The other words of the review are in
// rules-review-text.ts.

const rules = (count: number) => plural(count, "rule", "rules");

type Words = {
  // The question of the group. question is the suggested question of the group.
  title: (count: number, question: string) => string;
  // What the person must know before the choice.
  note: string;
  // For a screen reader, because the groups have the same buttons.
  name: string;
};

const KINDS: Record<GroupKind, Words> = {
  "missing-question": {
    title: (count, question) => `Do you add the question “${question}” for ${rules(count)}?`,
    note: "These rules need its answer. Assist adds the question to the build, and reads the texts again.",
    name: "rules that need one question",
  },
  exception: {
    title: (count) => `Do you build ${rules(count)} with no exception?`,
    note: "The text of each rule has an exception that no question tests. The rule then also applies to a case with the exception.",
    name: "rules with an exception",
  },
  "partly-tested": {
    title: (count) => `Do you build ${rules(count)} that test only a part of their text?`,
    note: "Such a rule can miss cases, because no question tests the part below it.",
    name: "rules that test only a part",
  },
  "underwriter-decision": {
    title: (count) => `Do you leave out ${rules(count)} that depend on a decision of the underwriter?`,
    note: "No answer of a case can start such a rule.",
    name: "rules that depend on the underwriter",
  },
  process: {
    title: (count) => `Do you leave out ${rules(count)} about a step, such as a renewal?`,
    note: "A step is not an answer of a case, so Assist cannot test it.",
    name: "rules about a step",
  },
  limits: {
    title: (count) => `Do you keep both rules in ${plural(count, "pair", "pairs")}, where one limit is inside the other one?`,
    note: "Both rules of a pair do the same. If you keep both, the two of them can apply to one case.",
    name: "pairs of limits",
  },
  level: {
    title: (count) => `Which authority level do ${plural(count, "referral", "referrals")} get?`,
    note: "The specification gives no level for them.",
    name: "referrals with no level",
  },
  default: {
    title: (count) => `${rules(count)} ${count === 1 ? "adds" : "add"} an endorsement for something that the underwriter accepted`,
    note: "",
    name: "endorsements for something accepted",
  },
  remark: {
    title: (count) => `Do you build ${rules(count)} with a remark?`,
    note: "A remark is only a note about the text. If it is part of the rule, leave the rule out, or add a question.",
    name: "rules with a remark",
  },
  "remark-referral": {
    title: (count) => `${plural(count, "referral", "referrals")} with a remark`,
    note: "A remark is only a note about the text. If it is part of the rule, change the answer below.",
    name: "referrals with a remark",
  },
};

// all: the count of the group. count: the rules that the choice changes.
const some = (count: number, all: number) => (count === all ? "all" : `${count} of the ${all}`);
const CHOICES: Record<Exclude<GroupAnswer, "set-level">, (kind: GroupKind, count: number, all: number) => string> = {
  "build-all": (kind, count, all) => `Build ${some(count, all)}${kind === "exception" ? " with no exception" : kind === "partly-tested" ? " as they are" : ""}`,
  "leave-out-all": (_kind, count, all) => `Leave ${some(count, all)} out`,
  "keep-all": (_kind, count, all) => `Keep ${some(count, all)}`,
  "add-question": (_kind, count) => `Add the question and read ${plural(count, "text", "texts")} again`,
};

export type Answer = { built: number; leftOut: number; keptBoth: number; keptOne: number; levels: ReadonlyMap<number, number> };

export const GROUP_TEXT = {
  kinds: KINDS,
  choices: CHOICES,
  listOf: (name: string) => `Each of the ${name}`,
  // The choice does not change each rule of the group.
  changes: (count: number, all: number, unit: "rules" | "pairs") => `This choice changes ${count} of the ${all} ${unit}. The other ones keep your answer.`,
  answer: ({ built, leftOut, keptBoth, keptOne, levels }: Answer) => {
    const parts = [
      ...(built > 0 ? [`build ${built}`] : []),
      ...(keptBoth > 0 ? [`keep both rules in ${plural(keptBoth, "pair", "pairs")}`] : []),
      ...(keptOne > 0 ? [`keep one rule in ${plural(keptOne, "pair", "pairs")}`] : []),
      ...[...levels].sort(([a], [b]) => a - b).map(([level, count]) => `authority level ${level} for ${count}`),
      ...(leftOut > 0 ? [`leave out ${leftOut}`] : []),
    ];
    return parts.length === 0 ? "" : `Your answer: ${parts.join(", ")}.`;
  },
  isNew: "New after your answer.",
  // added: the rules that were not in the group at the time of the answer. back: the ones that the person set back.
  openAgain: (added: number, back: number) =>
    `This question is open again: ${[...(added > 0 ? [`${rules(added)} ${added === 1 ? "is" : "are"} new, or ${added === 1 ? "has" : "have"} a new result`] : []), ...(back > 0 ? [`you set back ${rules(back)}`] : [])].join(", and ")}.`,
  change: "Change",
  oneByOne: "One by one",
  allTogether: "Close one by one",
  setLevel: (count: number, all: number) => `Set the level of ${some(count, all)}`,
  isDefault: "Added by default from the answer. The underwriter's acceptance is not tested.",
  elsewhere: { list: "Its actions are in the lists below.", group: "Its actions are in a group above." },
  notInLists: "A rule in a question above is not in the lists below.",
  done: (choice: string, name: string) => `${choice}: ${name}.`,

  select: {
    title: (count: number) => `${rules(count)} ${count === 1 ? "needs" : "need"} a fact that no question asks for`,
    // A person cannot add a question to a build by hand.
    noSuggestion: (count: number) => `Assist has no suggested question for ${count === 1 ? "it" : "them"}. Leave ${count === 1 ? "the rule" : "the rules"} out, and add the question and ${count === 1 ? "the rule" : "the rules"} in SchemeServe after the import. Or add the question to the specification, and load it again. A new load removes this build and your decisions.`,
    note: "One question can give the fact for more than one rule. Select these rules, and choose the question.",
    open: (isOpen: boolean) => (isOpen ? "Close the selection" : "Select rules for one question"),
    legend: "Rules that need the same question",
    question: "Question for the selected rules",
    choose: "Choose a question",
  },
} as const;
