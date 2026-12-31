import type { NotWritten } from "../../domain/build/spec-suggest";
import type { GroupAnswer, GroupKind } from "../../domain/build/rules/decision-groups";
import { plural } from "../text";
import { START_ON_ADJUSTMENT } from "./rules-review-text";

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
    note: "Its answer gives the fact that the text needs. Assist adds the question to the build, and reads the text again.",
    name: "rules that need one question",
  },
  "missing-fact": {
    title: (count) => `${rules(count)} ${count === 1 ? "needs" : "need"} a fact that no question asks for. Do you add a question?`,
    note: "One question can give the fact for more than one rule. SchemeServe does not check a fact with no question. If you leave a rule out, the underwriter must check it by hand on each case.",
    name: "rules that need a fact",
  },
  "no-action": {
    title: (count) => `${plural(count, "text", "texts")} ${count === 1 ? "does" : "do"} not say what to do. Is ${count === 1 ? "it" : "each one"} a rule?`,
    note: "Until you choose, each one shows as a referral. Read each text first. It can also be a note, and not a rule. If you leave a text out, SchemeServe does nothing about it, and the underwriter must check it by hand.",
    name: "texts with no action",
  },
  "one-cover": {
    title: (count) => `${plural(count, "decline applies", "declines apply")} only when the client wants a cover. ${count === 1 ? "Does it" : "Do they"} stop the cover, or the whole case?`,
    note: "Read each text. If it stops the whole case, decline. SchemeServe has no rule that stops only the cover. If the text stops only the cover, you can refer: an underwriter then takes the cover off, and the case can go on. A referral is weaker than a decline, because an underwriter can accept the case. If you leave a text out, SchemeServe can give a price with this cover.",
    name: "declines for a client who wants a cover",
  },
  exception: {
    title: (count) => `${rules(count)} ${count === 1 ? "has" : "have"} an exception that no question tests. Do you build ${count === 1 ? "it without the exception" : "them without it"}?`,
    note: "A rule without its exception also applies to a case that has the exception. An underwriter can take an endorsement off such a case. SchemeServe can add it again when the rules of the case run again.",
    name: "rules with an exception",
  },
  "partly-tested": {
    title: (count) => `Do you build ${rules(count)} that ${count === 1 ? "tests only a part of its text" : "test only a part of their text"}?`,
    note: "Such a rule can apply to too many cases, or miss some. Read the part below each rule.",
    name: "rules that test only a part",
  },
  "underwriter-decision": {
    title: (count) => `Do you leave out ${rules(count)} that ${count === 1 ? "depends" : "depend"} on a decision of the underwriter?`,
    note: "The underwriter decides this on each case, so SchemeServe cannot. If you leave it out, the underwriter must do it by hand.",
    name: "rules that depend on the underwriter",
  },
  process: {
    title: (count) => `${rules(count)} ${count === 1 ? "applies" : "apply"} only at a step, such as a renewal. Do you leave ${count === 1 ? "it" : "them"} out?`,
    note: "A step is not an answer of a case, so Assist cannot test it.",
    name: "rules that apply at a step",
  },
  limits: {
    title: (count) => `Do you keep both rules in ${plural(count, "pair", "pairs")}, where one limit is inside the other one?`,
    note: "Both rules of a pair do the same. If you keep both, the two of them can apply to one case.",
    name: "pairs of limits",
  },
  level: {
    title: (count) => `Which authority level ${count === 1 ? "does" : "do"} ${plural(count, "referral", "referrals")} get?`,
    note: "The specification gives no level.",
    name: "referrals with no level",
  },
  "measured-at": {
    title: (count) => `On which date ${count === 1 ? "does the age or the period" : "do the ages and the periods"} of ${rules(count)} count?`,
    note: "The specification does not say it. SchemeServe works out each age or period from the date in the answers, so nobody types it. With the start of the policy, a birthday between the quote and the start counts. " + START_ON_ADJUSTMENT,
    name: "rules on an age or a period",
  },
  amount: {
    title: (count) => `Which question gives the amount for ${rules(count)}?`,
    note: "The words of each rule do not say which question they mean, or a question that you chose is not in the build now. Assist used one of the questions. Read the rules below, and choose the question.",
    name: "rules with an amount that fits more than one question",
  },
  "no-wording": {
    title: (count) => `${rules(count)} ${count === 1 ? "adds an endorsement that has" : "add endorsements that have"} no wording. Do you leave ${count === 1 ? "it" : "them"} out?`,
    note: "The specification names these endorsements, and gives no wording. To type or paste a wording, use “Decide each rule”. One wording is for each rule of its endorsement. If you leave a rule out, its endorsement goes to the list to add by hand, with its rule.",
    name: "rules with no wording for the endorsement",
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
const CHOICES: Record<Exclude<GroupAnswer, "set-level" | "set-question">, (kind: GroupKind, count: number, all: number) => string> = {
  "build-all": (kind, count, all) => `Build ${some(count, all)}${kind === "exception" ? " without the exception" : kind === "partly-tested" ? " as they are" : ""}`,
  "refer-all": (kind, count, all) => `Refer ${some(count, all)}${kind === "one-cover" ? ", and decline none of them" : ""}`,
  "decline-all": (kind, count, all) => `Decline ${kind === "one-cover" ? "the whole case for " : ""}${some(count, all)}`,
  "leave-out-all": (_kind, count, all) => `Leave ${some(count, all)} out`,
  "keep-all": (_kind, count, all) => `Keep ${some(count, all)}`,
  "at-start-all": (_kind, count, all) => `Use the start of the policy for ${some(count, all)}`,
  "at-today-all": (_kind, count, all) => `Use the day of the quote for ${some(count, all)}`,
  "add-question": (_kind, count) => `Add the question and read ${plural(count, "text", "texts")} again`,
};

export type Answer = { built: number; referred: number; declined: number; leftOut: number; keptBoth: number; keptOne: number; atStart: number; atToday: number; levels: ReadonlyMap<number, number>; questions: ReadonlyMap<string, number> };

export const GROUP_TEXT = {
  kinds: KINDS,
  choices: CHOICES,
  // The note of a group for an amount, when other text of the specification gives a period.
  saidNote: "Other text of the specification gives a period, or a question that you chose is not in the build now. Assist used one of the questions. Read this text and the rules below, and choose the question.",
  said: "The specification also says",
  saidOf: (words: string, section: string) => `“${words}” (${section})`,
  saidMore: (shown: number, all: number) => `This list shows ${shown} of ${all} sentences.`,
  listOf: (name: string) => `Each of the ${name}`,
  // The choice does not change each rule of the group.
  changes: (count: number, all: number, unit: "rules" | "pairs") => `This choice changes ${count} of the ${all} ${unit}. The other ones keep your answer.`,
  answer: ({ built, referred, declined, leftOut, keptBoth, keptOne, atStart, atToday, levels, questions }: Answer) => {
    const parts = [
      ...(built > 0 ? [`build ${built}`] : []),
      ...(referred > 0 ? [`refer ${referred}`] : []),
      ...(declined > 0 ? [`decline ${declined}`] : []),
      ...(keptBoth > 0 ? [`keep both rules in ${plural(keptBoth, "pair", "pairs")}`] : []),
      ...(keptOne > 0 ? [`keep one rule in ${plural(keptOne, "pair", "pairs")}`] : []),
      ...(atStart > 0 ? [`the start of the policy for ${atStart}`] : []),
      ...(atToday > 0 ? [`the day of the quote for ${atToday}`] : []),
      ...[...levels].sort(([a], [b]) => a - b).map(([level, count]) => `authority level ${level} for ${count}`),
      ...[...questions].map(([text, count]) => `“${text}” for ${count}`),
      ...(leftOut > 0 ? [`leave out ${leftOut}`] : []),
    ];
    return parts.length === 0 ? "" : `Your answer: ${parts.join(", ")}.`;
  },
  // The specification declines these, and the list below has each one.
  // joined: the ones that Assist put at a referral of another text.
  weaker: (count: number, joined: number) =>
    `You made ${plural(count, "decline", "declines")} of the specification weaker. Each such case now goes to an underwriter.${count > joined ? " The rules below that refer are these ones." : ""}${joined === 0 ? "" : ` ${joined} of them ${joined === 1 ? "is" : "are"} now part of a rule of another text that refers the same cases.`}`,
  // The members that a choice of an action does not change.
  noCondition: (count: number) => `Assist cannot build ${rules(count)}, because ${count === 1 ? "it has" : "they have"} no condition. ${count === 1 ? "It stays open until you leave it" : "They stay open until you leave them"} out.`,
  notAll: (count: number) => `“Refer” and “Decline” do not change ${rules(count)}, because no question tests a part of ${count === 1 ? "its text" : "their texts"}. The rule would then apply to too many cases. To build ${count === 1 ? "it" : "one"}, use “Decide each rule”.`,
  // No member can get an action, so the group has no button for it.
  noneTestsAll: "No question tests a part of each text. To build one of these rules, use “Decide each rule”.",
  // A decline that goes out needs more care than a referral.
  declines: (count: number) => `${count} of these rules ${count === 1 ? "declines" : "decline"} a case. With no such rule, SchemeServe can give a price for that case.`,
  lostDeclines: (count: number) => `You left out ${plural(count, "decline", "declines")}. SchemeServe can now give a price for such a case.`,
  // For a rule with no condition, because it has no rule in words.
  textAction: { refer: "The text asks for a referral.", decline: "The text declines the case.", "endorsement-trigger": "The text adds an endorsement.", none: "The text gives no action." },
  noSuggestion: "Assist has no suggested question for these rules, so write the question here.",
  factsFailed: "The call for the missing questions did not end. Assist does not know if it can suggest a question.",
  askFactsAgain: "Ask Assist again for the questions",
  askedFactsAgain: "Assist asks again for the questions.",
  isNew: "New after your answer.",
  // added: the rules that were not in the group at the time of the answer. back: the ones whose answer the person took back.
  openAgain: (added: number, back: number) =>
    `This question is open again: ${[...(added > 0 ? [`${rules(added)} ${added === 1 ? "is" : "are"} new, or ${added === 1 ? "has" : "have"} a new result`] : []), ...(back > 0 ? [`you took back your answer for ${rules(back)}`] : [])].join(", and ")}.`,
  change: "Change",
  // Opens the form for a question of the person.
  writeQuestion: "Add one question for these rules",
  oneByOne: "Decide each rule",
  allTogether: "Close the single rules",
  // After "Change", when no choice for all of the group is left.
  noChoice: "All of these rules have this answer. To change one, use “Decide each rule”.",
  ownLevels: "You set the level of each rule yourself. To change one, use “Decide each rule”.",
  setQuestion: (text: string, count: number, all: number) => `Use “${text}” for ${some(count, all)}`,
  setLevel: (count: number, all: number) => `Set the level of ${some(count, all)}`,
  isDefault: "Assist adds the endorsement each time the answer is given. It does not check that the underwriter accepted it.",
  elsewhere: { list: "Its actions are in the lists below.", group: "Its actions are in a group above." },
  notInLists: "A rule in a question above is not in the lists below.",
  done: (choice: string, name: string) => `${choice}: ${name}.`,

  select: {
    title: (count: number) => `${rules(count)} ${count === 1 ? "needs" : "need"} a fact that no question asks for`,
    forSome: (count: number) => `Can one suggested question give the fact for some of these ${rules(count)}?`,
    // These rules have conditions, so the person can also build them as they are.
    partTitle: (count: number) => `${rules(count)} ${count === 1 ? "tests only a part of its text" : "test only a part of their text"}, and no question asks for the other part`,
    part: "Assist has no suggested question for the other part. Add a question at the rule, build the rule without the part, or leave it out.",
    noSuggestion: (count: number) => `Assist has no suggested question for ${count === 1 ? "it" : "them"}. Use “Add a question” at ${count === 1 ? "the rule" : "each rule"}, and write the question. Or leave ${count === 1 ? "the rule" : "the rules"} out.`,
    note: "One question can give the fact for more than one rule. Select these rules, and choose the question.",
    open: (isOpen: boolean) => (isOpen ? "Close the selection" : "Select rules for one question"),
    legend: "Rules that need the same question",
    question: "Question for the selected rules",
    choose: "Choose a question",
  },
} as const;

// The form for a question that the person writes.
const PROBLEMS: Partial<Record<NotWritten["why"], string>> = {
  "no-text": "Type the question.",
  unsafe: "The question or an answer has HTML that can run code. Take it out.",
  options: "Give two or more different answers, each one on its own line.",
  "long-option": "An answer is too long. Make it shorter.",
  table: "The build does not have this table now. Choose another place.",
};
export const QUESTION_TEXT = {
  form: (name: string) => `New question: ${name}`,
  note: "Ask for the fact, and not for the decision. The question is optional in the question set. After the reading, look at each rule again.",
  legend: "Rules that need the question",
  text: "Question",
  type: "Answer",
  answers: "Answers to choose, one on each line",
  place: "Place",
  choosePlace: "Choose a place",
  page: (title: string) => `Page “${title}”, one time for the policy`,
  table: (text: string) => `Each row of “${text}”`,
  send: "Add the question",
  suggested: "Or write a new question:",
  notAdded: "You typed a question here and did not add it yet.",
  problem: ({ why, same }: NotWritten, text: string) => (why === "asked" ? `The build already asks “${same ?? text}” at this place.` : (PROBLEMS[why] ?? "The build cannot have this question. Change the words or the place.")),
} as const;
