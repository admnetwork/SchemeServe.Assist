import type { MatchFailure, WrongResult } from "../../domain/build/rules/match";
import type { ResultKind } from "../../domain/build/rules/result";
import type { OppositeKind } from "../../domain/build/rules/opposite-reply";
import type { NotBuiltReason, OpenReason } from "../../domain/build/rules/review";
import type { SumInParts } from "../../domain/build/rules/sum-in-parts";
import { plural } from "../text";
import type { GroupId, StateFilter } from "./rules-review-list";

// The words of the review of the rules (slice 18 Task 8b), for an underwriter. A "text" is one row, one list item, or one paragraph of the
// specification.

type FaultKind = WrongResult["faults"][number]["kind"];

// The page asks for the date of an age at a rule, and at a group of rules.
export const START_ON_ADJUSTMENT = "On an adjustment, the start of the policy is the start of the current term.";
const isAre = (count: number) => (count === 1 ? "is" : "are");

const SUM_ACTS: Partial<Record<ResultKind, string>> = { refer: "refers", decline: "declines", "endorsement-trigger": "adds the endorsement to", warning: "shows the warning for" };
const SUM_MISSES: Partial<Record<ResultKind, string>> = { refer: "refer", decline: "decline", "endorsement-trigger": "add the endorsement to", warning: "show the warning for" };

export const RULES_TEXT = {
  title: "Rules, declines, warnings, and endorsements",
  statusLabel: "State of the rules",
  lead: "Assist reads the specification again, and lists each rule that it finds. Compare each one with its text.",
  today: "This review writes nothing to SchemeServe. The import creates the rules, declines, warnings, and endorsements that are ready to build.",
  withoutRules: "You chose to import with no rules, so the import creates nothing from this list. Your decisions stay on this page.",
  enabled: "The import creates the rules enabled. They work immediately after you press Confirm.",
  start: "Read the rules",
  startNote: "The model gets the text of the whole specification in parts, with the questions of the build.",
  notReady: "Assist can read the rules when the build is complete and no other model call runs.",
  working: (done: number, of: number, atWork: string) => `Assist reads the rules: ${done} of ${of} texts complete${atWork}.`,
  tryingAgain: (count: number) => ` The model gave no sign for ${plural(count, "call", "calls")}. Assist makes ${count === 1 ? "it" : "each one"} one more time.`,
  keepOpen: "Keep this page open. If you close or reload it, Assist loses the rules and your decisions.",
  stop: "Stop the reading",
  goOn: "Go on with the reading",
  stopped: {
    person: "You stopped the reading. The results so far stay.",
    failures: "The reading stopped, because too many calls in a row failed. The results so far stay.",
  },
  notComplete: "Assist did not read each text.",
  decisions: (count: number) => `${plural(count, "decision", "decisions")} ${isAre(count)} open.`,
  noDecision: "No decision is open.",
  // Assist did not read each text, so more decisions can come.
  noDecisionYet: "No decision is open so far.",
  // Also after a failed call, so that the status never says that all is complete.
  unfinished: (count: number) => `Assist did not read ${plural(count, "text", "texts")}.`,
  failedCall: (count: number, message: string) => `Assist could not read ${plural(count, "text", "texts")}. ${message}`,
  unreadable: "The model gave a reply that Assist cannot read.",
  tooLarge: (count: number) => `${plural(count, "text and the questions", "texts and the questions")} are too large for one call of the model. A new try fails again. Read ${count === 1 ? "this text" : "these texts"} in the list below, and then leave ${count === 1 ? "it" : "them"} out.`,
  leaveOutPart: (count: number) => `Leave out ${count === 1 ? "this text" : `these ${count} texts`}`,
  unknown: (count: number) => `The model gave ${plural(count, "result", "results")} for a text that was not in the call. Assist did not use ${count === 1 ? "it" : "them"}.`,

  counts: "Count of the texts",
  countsNote: "Count of the texts. A text is one row, one list item, or one paragraph of the specification. One text can give more than one rule.",
  count: {
    needsDecision: "Texts with an open decision",
    built: "Ready to build",
    leftOut: "Left out",
    notBuilt: "Not built",
    notRead: "Not read",
    noRule: "With no rule",
    total: "All texts",
  },

  toFirst: "Go to the first open decision",
  stateLabel: "Show",
  kindLabel: "Kind",
  searchLabel: "Search the rules",
  filterNote: "An item that you decide stays in the list until you change a filter.",
  noMatch: "No item agrees with these filters.",
  clear: "Show all items",
  filters: { all: "All items", decision: "Needs a decision", built: "Ready to build", "left-out": "Left out", "not-built": "Not built" } satisfies Record<StateFilter, string>,
  allKinds: "All kinds",
  groups: {
    broken: "Rules that Assist can no longer build",
    decisions: "Rules to decide",
    refer: "Referrals",
    decline: "Declines",
    trigger: "Rules that add an endorsement",
    endorsement: "Endorsements",
    warning: "Warnings",
    text: "Texts with no usable result",
  } satisfies Record<GroupId, string>,
  heading: (title: string, count: number, open: number) => `${title} (${count})${open === 0 ? "" : `, ${plural(open, "decision", "decisions")} open`}`,
  openGroup: (title: string, isOpen: boolean) => `${isOpen ? "Close" : "Open"} the list: ${title}`,
  more: (count: number) => `Show ${count} more`,
  brokenCount: (count: number) => `Assist could build ${plural(count, "rule", "rules")} before, and cannot build ${count === 1 ? "it" : "them"} now. A change of the questions caused this. The first list below has ${count === 1 ? "it" : "them"}.`,

  states: { built: "Ready to build", decision: "Needs a decision", "left-out": "Left out", "not-built": "Not built", broken: "Not built now" },
  place: (section: string, reference: string | null) => `"${section}"${reference === null ? "" : `, ${reference}`}`,
  from: (place: string) => `Text of the section ${place}:`,
  // One line for each text of an item.
  sources: "Texts of the item",
  source: (place: string, level: number | null) => `From the section ${place}.${level === null ? "" : ` Authority level ${level}.`}`,
  wholeText: "Whole text",
  row: "Row of the table",
  details: (isOpen: boolean) => (isOpen ? "Close details" : "Open details"),
  // The points in the closed details that the person must look at.
  toCheck: (count: number) => `${plural(count, "point", "points")} to check in the details.`,
  noWords: "Assist has no words for this rule.",
  eachRow: (tables: readonly string[]) => `This rule works for each row of ${tables.map((text) => `"${text}"`).join(" and ")}, and not for the full policy.`,
  sameText: (count: number) => `${count} rules from one text`,
  eachRule: "Assist makes one rule for each of these lines:",
  reason: (reason: string) => `Reason on the case: ${reason}`,
  warningText: (text: string) => `Text of the warning: ${text}`,
  notTested: "No question of the build tests this:",
  // The person named a question of the build for the rule, and the next reading did not use it.
  stillUntested: (question: string) => `Assist read the text again with the question "${question}" of the build. The rule still has a part that no question tests. Assist gives the reason. You can still add a question, or leave the rule out.`,
  remark: "A remark about this text, and not a part of the rule:",
  // A text that gives no action, at a rule of another text that gives one.
  actionElsewhere: "Another text of this rule gives the action. About this text:",
  // A narrower rule inside the rule of the item.
  coveredByLevel: "The rule above, or another rule with an authority level, already refers each case of this text. So Assist does not build it:",
  covered: "This narrower rule is inside the rule above, so Assist does not build it:",
  coveredSame: "This text gives the same rule as the one above, so Assist builds only one rule:",
  // A text that says only "endorsement", at the trigger that Assist put it at.
  unnamed: "This text names no endorsement. Assist matched it because the conditions are the same.",
  unnamedInside: "This text names no endorsement. Assist matched it because its conditions are inside the conditions of this rule.",
  takeOut: "Take it out",
  // A referral with no level, beside a rule that refers only some of its cases. Both can be right.
  narrower: (quote: string, place: string, level: number) => `Another text already refers some of these cases, at authority level ${level}: “${quote}”. ${place}`,
  tookNumber: (numbers: readonly string[]) => `Assist took this number from the text: ${numbers.join(", ")}.`,
  // A rule on an age or a period.
  noDate: (question: string, { isDecline, isInEach, isMandatory }: { isDecline: boolean; isInEach: boolean; isMandatory: boolean }) =>
    `${isDecline && isInEach ? `This rule never declines when “${question}” is empty.` : isInEach ? `When “${question}” is empty, this rule does nothing.` : `When “${question}” is empty, the age or the period from it never starts this rule.`} ${isMandatory ? "The question is mandatory in the question set." : "The question is not mandatory, so a person can leave it empty."}`,
  // The number of the model, and the numbers of the text.
  doubtful: (question: string, number: string, inText: readonly string[]) => `The rule has the number ${number} for “${question}”. The text does not have this number. It has ${inText.length < 2 ? inText.join("") : `${inText.slice(0, -1).join(", ")} and ${inText.at(-1)}`}.`,
  // Code adds the text about the effect, and this question goes with it.
  otherSide: (question: string, words: string) => `The rule for “${question}” is on the wrong side of the limit. The text says “${words}”.`,
  edge: (question: string, words: string) => `The limit of the rule for “${question}” is wrong by one. The text says “${words}”.`,
  aboveList: (words: string) => `Above the list: “${words}”`,
  rowsOrAll: "Is this text about one row of the table, or about all the rows together? For all the rows together, this rule applies to too many cases.",
  // The text can be about the full policy, and the rule tests each property alone.
  allRows: "This rule also applies when only some of the rows match.",
  levels: (levels: readonly number[]) => `Which authority level? The texts give ${levels.join(" and ")}.`,
  hidden: (questions: readonly string[]) => `SchemeServe can hide ${questions.map((text) => `"${text}"`).join(" and ")}, and an old answer can then start this rule. Check when the question shows.`,
  formulas: (options: readonly string[]) => `SchemeServe can read ${options.map((option) => `"${option}"`).join(" and ")} as a calculation or a date. Test this rule on the first quote.`,
  someLines: "A part of this text has no rule. See the list of lines that no rule uses.",
  questions: (questions: readonly string[]) => `The model used ${questions.map((text) => `"${text}"`).join(", ")}.`,
  modelSaid: (reason: string) => `This text gives a rule with the reason: ${reason}`,
  broken: "Assist could build this rule before. A change of the questions stopped it. Change the questions back, or add the rule in SchemeServe after the import.",
  needsWording: "Wording needed. The specification does not say that this text is the full wording.",
  endorsement: (identifier: string, title: string) => `Endorsement ${identifier === "" ? "with no identifier" : identifier}${title === "" ? "" : `: ${title}`}`,
  wording: "Text of the endorsement:",
  why: {
    changed: "Do you still want this? The result or your choices are not the same as before.",
    pair: "Which rule do you keep? Another rule is about the same answers.",
    opposite: "Is this rule right? Another text of the specification does not agree with it. If the other text is right, leave the rule out.",
    untested: "Do you build the rule without the part that no question tests?",
    number: "Is the number in this rule correct? Compare it with the text.",
    endorsement: "Which endorsement does this text mean?",
    reasons: "Is this one rule? Its texts give reasons with different levels, names, or amounts. As one rule, a case shows these reasons together. You can also divide the rule, or take a text out.",
    level: "Which authority level? The specification gives none.",
    levels: "Which authority level?",
    "measured-at": `On which date does the age or the period count? The text does not say it. ${START_ON_ADJUSTMENT}`,
    amount: "Which question gives the amount? The text does not say it clearly, or it does not agree with the question in the rule, or the question that you chose is not in the build now.",
    record: "Do you leave out this rule? Its endorsement is not ready to build. You can also undo your answer for the endorsement.",
    place: "Do you leave out this warning? Its question has no place in the build. You can also change the questions of the build.",
    together: "Do you leave out this warning, or the other one? The build cannot have the questions of both.",
    missing: "Does this text have a rule? The model gave no result that Assist can use.",
    waiting: "Assist did not read this text again yet.",
    failed: "The call for this text failed.",
  } satisfies Record<OpenReason, string>,
  // The check of the rules against the whole specification. place has its own full stop (source).
  opposite: {
    opposite: (words: string, place: string) => `Another text of the specification gives another outcome for the same case: “${words}”. ${place}`,
    "other-amount": (words: string, place: string) => `Another text of the specification gives another amount for the same limit: “${words}”. ${place}`,
  } satisfies Record<OppositeKind, unknown>,
  oppositeRule: (rule: string, isOpen: boolean, isWider: boolean) => `${isWider ? "A wider rule covers the rule of the other text" : "The other text also gives a rule"}: “${rule}”. ${isOpen ? "That rule has a decision of its own" : "That rule stays"}, also when you leave out this one.`,
  // The import ran before Assist found the other text. An answer on the page does not change the scheme.
  inScheme: (scheme: string) => `The scheme “${scheme}” already has this rule, because you imported it before Assist found the other text. Your answer here does not change that scheme. Compare the rule with the other text by hand in SchemeServe.`,
  sentToImport: "You sent this rule to the import before Assist found the other text. If the import ran, the scheme already has the rule, and your answer here does not change it. Then compare the rule with the other text by hand in SchemeServe.",
  oppositeLater: "You accepted this rule before Assist found the other text.",
  opposites: {
    running: "Assist now compares each decline and each referral with the whole specification. You can work on this page. A rule opens again only if another text does not agree with it.",
    failed: "Assist did not compare the rules with the whole specification, because the call failed. You can continue without this check.",
    missing: (count: number) => `The model did not compare ${plural(count, "rule", "rules")} with the whole specification. You can continue without this check.`,
    done: "Assist compared each decline and each referral with the whole specification.",
    again: "Compare again",
  },
  // In place of why.record, when the specification gives no text for the endorsement.
  noWording: "Do you give the wording of this endorsement? The specification names it, and gives no wording. You can also leave the rule out. The endorsement is then in the list to add by hand.",
  typeWording: "Type or paste the wording",
  typeNewWording: "Type or paste the wording of a new endorsement",
  changeWording: "Change the wording",
  removeWording: "Remove the wording",
  saveWording: "Use this wording",
  typed: {
    notUsed: "You typed a wording here and did not use it yet.",
    note: "Use the approved wording. Assist does not write it and does not change its words.",
    fields: { identifier: "Identifier, at most 25 characters", title: "Title", text: "Wording" },
  },
  oneCover: "This rule applies only when the client wants a cover. Does the text stop the cover, or the whole case? SchemeServe can stop only the case. For the cover alone, refer it, and an underwriter takes the cover off.",
  noRoom: (reason: string) => `The reason of the rule has no room for this reason of another text: “${reason}”.`,
  noAction: "The text does not say what to do. Do you refer or decline such a case?",
  tooWide: {
    refer: "This rule refers each case with these answers. The text is about only some of them. Do you add a question for the missing fact?",
    decline: "This rule declines each case with these answers. The text is about only some of them. Do you add a question for the missing fact?",
  },
  // The conditions do not test all of the text.
  declineTooMany: "No question tests a part of this text. A decline can then apply to too many cases.",
  // The rule has no other condition, so Assist cannot build it without that part.
  untestedOnly: "Do you add a question, or leave the rule out? No question of the build tests it.",
  always: "This endorsement has no condition, so it goes on every case. Does the text say that? If the text has a condition, leave this rule out, and add it in SchemeServe with that condition.",
  sum: ({ isClear, isBelow }: SumInParts, kind: ResultKind) => {
    const lost = isBelow ? `SchemeServe also ${SUM_ACTS[kind] ?? "uses this rule for"} a case whose total is not under the limit.` : `SchemeServe does not ${SUM_MISSES[kind] ?? "use this rule for"} a case where only the total passes the limit.`;
    return isClear
      ? `SchemeServe cannot add these answers in a rule, so this rule tests each one alone. ${lost} Do you add one question for the total?`
      : `The text gives one limit for these answers. Does it mean each one alone, or their total? This rule tests each one alone. If the text means the total, ${lost}`;
  },
  notBuilt: {
    refused: "Assist cannot build this endorsement:",
    "no-record": "The specification names this endorsement, and gives no wording. Type or paste it here, or add the endorsement by hand after the import.",
    fault: "Assist cannot build this rule:",
    waiting: "Assist did not read this text yet.",
    failed: "The call for this text failed.",
    unread: "This text is about endorsements, but it gave no endorsement and no rule.",
  } satisfies Record<NotBuiltReason, string>,
  // rules/result.ts has the words for the model. They name fields and tests, so the person gets these.
  faults: {
    question: "The rule needs an answer that no question asks for.",
    option: "The rule needs an answer that its question does not have.",
    tick: "The rule tests a tick box with an answer that is not a tick.",
    type: "Assist builds no rule on this type of answer.",
    notNumber: "The rule compares an answer with a limit, but the answer is not a number.",
    number: "The limit of the rule is not one plain number.",
    unit: "The limit has the wrong sign for the answer, such as % or £.",
    noAnswer: "A condition of the rule has no answer to compare.",
    rowCount: "The rule counts the items of a question that has no list of items.",
    total: "The rule adds up answers that are not numbers in a table.",
    date: "The rule tests a date with no age and no period. Assist can build only a rule on an age or a period from a date.",
    notDate: "The rule needs an age or a period, but the answer is not a date.",
    wholePeriod: "The age or the period of the rule is not a whole number.",
    sameDate: "The rule tests the time from the start of the policy to that same start.",
    noKey: "The table has no key question. SchemeServe can then mix the answers of two items.",
    twoTables: "The rule uses two tables. SchemeServe can then mix the answers of their items.",
    hiddenTick: "SchemeServe can hide the tick box, and the rule does not say when the box shows.",
    always: "The rule is true for each answer.",
    never: "The rule can never be true.",
    noCondition: "The rule has no condition, so it would apply to each case.",
    everyCase: "The rule has no condition, so it would apply to each case.",
    canTest: "The text has an exception, and a question of the build can possibly test it. The rule does not test it.",
    reason: "The rule has no reason.",
    longReason: "The reason of the rule is too long.",
    warning: "The warning has no text.",
    level: "The authority level is not a whole number from 1 to 10.",
    endorsement: "The specification does not have this endorsement.",
    noEndorsement: "The rule names no endorsement.",
    quote: "The words that the model gave are not in this text.",
    added: "The rule does not use the new question.",
  } satisfies Record<FaultKind, string>,

  accept: "Accept",
  acceptWithout: "Build it without that part",
  // For a text that can be about all the rows. Each part of it has a condition, so nothing is left out.
  acceptRows: "Build it for each row",
  rowsNote: "“Build it for each row” applies the rule when one or more rows match, also when the other rows do not match. With no rows, or with an empty answer, this rule does nothing.",
  acceptAlways: "Build it for every case",
  acceptSum: "Build it for each answer alone",
  acceptEachAlone: "Each one alone",
  acceptNumberSum: "Accept the number, for each answer alone",
  acceptWide: { refer: "Refer each case with these answers", decline: "Decline each case with these answers" },
  acceptNumber: "Accept the number",
  acceptReasons: "Build one rule",
  acceptOpposite: "The rule is right",
  // For another text that gave a rule too.
  acceptOpposites: "The rules are right",
  onlyThis: "Build only this rule",
  onlyOther: "Leave out this rule only",
  acceptNumberWithout: "Accept the number, and build it without that part",
  acceptAfterAll: "Build it after all",
  acceptNotBuilt: "Continue without this rule",
  acceptRead: "I read this text, go on",
  accepted: "You accepted this.",
  actions: { refer: "Refer it", decline: "Decline it" },
  numberActions: { refer: "Accept the number, and refer it", decline: "Accept the number, and decline it" },
  // The action put the text at a rule of another text.
  joinedAt: { refer: "You chose to refer for this text. Assist put it at this rule, because the answers are the same.", decline: "You chose to decline for this text. Assist put it at this rule, because the answers are the same." },
  choseOneCover: { refer: "You chose to refer. This rule is weaker than the decline of the specification.", decline: "You chose to decline the whole case." },
  chose: { refer: "You chose to refer. The text gives no action.", decline: "You chose to decline. The text gives no action." },
  wasRead: "You read this text. Assist makes nothing more from it.",
  lostPair: "You kept the other rule.",
  leaveOut: "Leave out",
  setBack: "Undo my answer",
  readAgain: "Read this text again",
  readAgainNote: "Assist also reads the other open texts of the same call again.",
  divide: "Divide into one rule for each text",
  join: "Join the divided rules",
  levelLabel: "Authority level",
  noLevel: "Choose a level",
  endorsementLabel: "Endorsement",
  chooseEndorsement: "Choose an endorsement",
  noEndorsements: "The specification has no endorsement that is ready to build. Give the wording of the endorsement here, or leave the rule out.",
  noneMatches: "No endorsement in the list matches the words of this text. Type the wording of a new one, or choose one from the list.",
  amountLabel: "Question for the amount",
  chooseAmount: "Choose a question",
  amountPeriod: {
    title: (words: string) => `A title above gives a period: “${words}”.`,
    header: (words: string) => `The header of the column gives a period: “${words}”.`,
    sentence: (words: string) => `A sentence above gives a period: “${words}”.`,
    text: (words: string) => `Other words of this text give a period: “${words}”.`,
  },
  amountBoth: "The text names both periods, and the rule tests only one of them.",
  measuredAtLabel: "Date of the age or the period",
  measuredAt: { start: "The start of the policy", today: "The day of the quote" },
  chooseDate: "Choose a date",
  insurerLabel: "Insurer",
  anyInsurer: "Any insurer",
  anyInsurerOnly: "Each rule applies to any insurer, because the build has no insurer to choose from.",
  addQuestion: "Add a question",
  addTotal: "Their total: add a question",
  askAgain: "Add it and read the text again",
  questionLabel: "Question to add",
  // One suggested question can be for many rules of the specification.
  questionFor: (count: number) => `One question for ${plural(count, "rule", "rules")}:`,
  questionAlsoFor: (count: number) => `${plural(count, "other text", "other texts")} of the specification ${count === 1 ? "needs" : "need"} this answer. Assist does not read ${count === 1 ? "it" : "them"} again:`,
  questionPlace: (section: string, words: string) => `From the section "${section}": “${words}”`,
  otherQuestions: "No suggested question comes from this text. These are all the suggestions:",
  noQuestions: "Assist has no suggested question to add here, so write one:",
  notAdded: "You accepted this question, but it is not in the build. See the list of suggested questions.",

  pairTitle: (count: number) => `${count} rules to compare`,
  pair: {
    conflict: "One rule refers and the other one declines for the same answer. Which one do you keep?",
    limits: "These rules do the same, but their limits are different. Which one do you keep?",
    wider: "These rules add the same endorsement, and one of them applies to more cases. With both, the other one does nothing. Which one do you keep?",
    "maybe-same": "These rules can be the same rule. Which one do you keep?",
  },
  keep: (rule: string) => `Keep: ${rule}`,
  alreadyOut: (rule: string, kept: string) => `You already left out “${rule}” for “${kept}”.`,
  keepBoth: "Keep the two rules",
  // For a screen reader, because each pair has the same button.
  keepBothOf: (names: readonly string[]) => `Keep the two rules: ${names.join(", and ")}`,

  notes: "Notes for a full section",
  notesNote: "The model found no rule in these texts, but they can change each rule of their section. Read them before you decide. Assist does not add them to a rule.",
  // The referrals with no level that make no rule of their own.
  byLevel: (count: number) => (count === 1 ? "1 referral has no authority level. A rule with a level already refers its cases." : `${count} referrals have no authority level. A rule with a level already refers their cases.`),
  byLevelRule: (rule: string, level: number, texts: readonly string[]) => `${rule}. Authority level ${level}. Its ${texts.length === 1 ? "text" : "texts"} with no level: ${texts.map((text) => `“${text}”`).join(", ")}.`,
  byHand: (count: number) => `An underwriter must add ${count === 1 ? "this endorsement" : `these ${count} endorsements`} by hand.`,
  byHandFor: (insurers: readonly string[]) => `Its rule adds it only for ${insurers.join(" and ")}. Add it by hand for each other insurer.`,
  // rules: each rule that adds the endorsement, in words.
  byHandNoWording: (rules: readonly string[]) => `The import does not create it, because it has no wording. Add the endorsement in SchemeServe after the import. ${rules.length === 0 ? "The specification gives no rule for it that Assist can build." : `Also add its ${rules.length === 1 ? "rule" : "rules"}: ${rules.join("; ")}.`}`,
  byHandNoName: "Endorsement with no name in the text",
  byHandWhy: { leftOut: "You left out its rule.", none: "The specification gives no rule for it that Assist can build." },
  missedRows: "Rows with no rule in a table of referrals or declines",
  missedRowsNote: "The model found no rule in these rows, but each row of such a table is normally a rule. Read each row. If it has a rule, add the rule in SchemeServe after the import.",
  noRule: "Texts with no rule",
  noRuleNote: "The model found no rule in these texts. If one of them has a rule, add the rule in SchemeServe after the import.",
  besideRules: "Assist made no rule from this text, and its section has rules.",
  noRuleFirst: "The texts in sections with rules come first.",
  noRuleNotes: "The other texts with no rule are in the open lists above the rules.",
  openLines: "Lines that no rule uses",
  openLinesNote: "Another line of the same text has a rule. If one of these lines also has a rule, add that rule in SchemeServe after the import.",

  done: {
    accept: (name: string) => `Accepted: ${name}.`,
    joined: (names: readonly string[]) => `${names.length === 1 ? "It is now one rule with another text" : `${names.length} texts are now at rules of other texts`}: ${names.join("; ")}.`,
    action: { refer: (name: string) => `You chose to refer: ${name}.`, decline: (name: string) => `You chose to decline: ${name}.` },
    leaveOut: (name: string) => `Left out: ${name}.`,
    onlyThis: (name: string) => `Only this rule stays: ${name}.`,
    // Rules that an answer or its undo brings back.
    back: (names: readonly string[]) => (names.length === 0 ? "" : `${names.length === 1 ? "Assist builds this rule again" : "Assist builds these rules again"}: ${names.join("; ")}.`),
    backOpen: (names: readonly string[]) => (names.length === 0 ? "" : `${names.length === 1 ? "This rule has an open decision again" : "These rules have an open decision again"}: ${names.join("; ")}.`),
    setBack: (name: string) => `You took back your answer: ${name}.`,
    level: (level: number, name: string) => `Authority level ${level}: ${name}.`,
    amount: (question: string, name: string) => `The amount comes from “${question}”: ${name}.`,
    measuredAt: { start: (name: string) => `The age or the period counts at the start of the policy: ${name}.`, today: (name: string) => `The age or the period counts on the day of the quote: ${name}.` },
    endorsement: (endorsement: string, name: string) => `${endorsement}: ${name}.`,
    wording: (identifier: string) => `The endorsement ${identifier} has its wording, and it is ready to build.`,
    removeWording: (name: string) => `You removed the wording: ${name}.`,
    insurer: (insurer: string, name: string) => `${insurer}: ${name}.`,
    pair: (rule: string | null) => (rule === null ? "You kept the two rules." : `You kept: ${rule}.`),
    divide: (name: string) => `Divided: ${name}.`,
    takeOut: (name: string) => `Taken out as a rule of its own: ${name}.`,
    join: (name: string) => `Joined: ${name}.`,
    start: "Assist reads the texts.",
    notAdded: (question: string) => `The question "${question}" does not fit the build, so Assist does not read the text again.`,
    question: (question: string) => `Assist reads the text again with the question "${question}".`,
    questions: (question: string, count: number) => `Assist reads ${plural(count, "text", "texts")} again with the question "${question}".`,
    read: "Assist read the texts.",
    texts: (count: number) => `Left out: ${plural(count, "text", "texts")}.`,
  },
} as const;

export const failureText = (failure: MatchFailure, count: number): string =>
  failure.kind === "too-large" ? RULES_TEXT.tooLarge(count) : RULES_TEXT.failedCall(count, failure.kind === "call-failed" ? failure.message : RULES_TEXT.unreadable);
