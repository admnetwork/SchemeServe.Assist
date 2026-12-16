// The conventions of the Acturis build (slice 11 Task 8). Plan:
// docs/specs/doing/slice-11-build-from-specification-plan.md. docs/acturis-conventions.md gives the evidence and the
// limits of each one, in the same order. Change the two together. conventions.test.ts compares the ids, the kind of
// each source, and the open questions. It does not compare the rules or the evidence.
//
// A source starts with one of these:
// - "James": James's own answer, or an answer of Nic that James's sign-off accepts.
// - "Ben": an answer from Ben.
// - "Newsagents reference scheme": a pattern that Assist read from the question set export of 2026-12-04. James did not
//   confirm these patterns one by one. "Workbook questions" in a source are the questions of the two fixture workbooks
//   whose text also occurs in the set. Equal text does not prove that Acturis gives both products the same type.
// A convention with no such source does not go in this list. Ask Nic.

export type Convention = {
  id: string;
  rule: string;
  source: string;
  // Set on a convention that is not confirmed: the number of its question under "Open questions" in
  // docs/acturis-conventions.md. The build must not use the convention until Nic answers.
  openQuestion?: number;
};

export const CONVENTIONS = [
  {
    id: "reference-scheme",
    rule: "The Newsagents scheme on the Shops and Salons framework is the reference for the conventions, the fixed pages, and the compare.",
    source: "James, 2026-12-16: his sign-off accepts Nic's answer to question 1.",
  },
  {
    id: "follows-not-built",
    rule: 'Make no trigger from FOLLOWS. Each one is not built, with the reason "trigger left to Acturis".',
    source: "James, 2026-12-16: his own answer to question 2.",
  },
  {
    id: "power-list-lookup",
    rule: "Hold the answers of a Power List as a lookup in the bundle. The question is a DropDown on that lookup.",
    source: "James, 2026-12-16: his own answer to question 3. The DropDown is from Nic's answer of 2026-12-03.",
  },
  {
    id: "repeated-part-multipage",
    rule: "The outermost part with a repeat limit above 1 becomes a MultiPage with one column for each question.",
    source: "James, 2026-12-16: his sign-off accepts Nic's answer to question 4.",
  },
  {
    id: "fixed-pages-copied",
    rule: "Copy the pages that the workbook does not hold from the reference scheme. Each copied page names the reference as its source.",
    source: "James, 2026-12-16: his sign-off accepts Nic's answer to question 5.",
  },
  {
    id: "yes-no-text",
    rule: "A question whose only answers are Yes and No becomes a Text question that stores what Acturis sends.",
    source: "James, 2026-12-16: his sign-off accepts Nic's answer to question 6.",
  },
  {
    id: "page-per-section",
    rule: 'The questions of the top part itself become the first page, "Client Details". Each part one level below the top part becomes a page with the name of the part.',
    source: "Newsagents reference scheme: 7 of 9 Acturis pages hold one section. The other 2 each join two small sections.",
  },
  {
    id: "multipage-own-page",
    rule: "The outermost repeated part gets a page of its own. Its MultiPage is the only question on that page.",
    source: "Newsagents reference scheme: 3 of 3 MultiPages.",
  },
  {
    id: "nested-part-columns",
    rule: "A part inside a repeated part, with a repeat limit of 1, adds its questions as columns of the same MultiPage.",
    source: "Newsagents reference scheme: the premises MultiPage holds the building, contents, stock, and other covers as columns.",
  },
  {
    id: "nested-repeat-numbered",
    rule: "A repeated part inside a repeated part adds one set of columns for each instance. The instance number ends the form name.",
    source:
      "Newsagents reference scheme: 5 of 5 nested repeats. James's accepted answer to question 4 conflicts: it names the commercial occupants of each premises, and it chooses a table in place of numbered copies.",
    openQuestion: 6,
  },
  {
    id: "form-name-style",
    rule: "A form name has letters and digits only, with a capital letter at the start of each word.",
    source:
      "Newsagents reference scheme: 1,490 of 1,490 names on the Acturis pages have letters and digits only and start with a capital. A few have a lower-case word inside.",
  },
  {
    id: "form-name-prefix",
    rule: "A form name starts with the name of the part of the question, then the question. The top part gives the product name.",
    source:
      "Newsagents reference scheme: 62 of 64 questions and 1,365 of 1,386 columns. The 23 others hold the Acturis value of a question.",
  },
  {
    id: "question-text",
    rule: "The text is the question text of the workbook. A column of a nested part also names its part when the text alone does not identify it.",
    source:
      "Newsagents reference scheme: 72 of the 334 question texts of the two workbooks occur in it. 13 of 14 sum insured columns name their part or item.",
  },
  {
    id: "not-required",
    rule: "No built question or column is required.",
    source: "Newsagents reference scheme: 0 of 64 questions and 0 of 1,426 columns on the Acturis pages are required.",
  },
  {
    id: "type-text",
    rule: "Text becomes Text.",
    source:
      "Newsagents reference scheme: 15 of 16 workbook questions, which are 8 different questions without the numbered copies. The other one is a TextArea.",
  },
  {
    id: "type-drop-down",
    rule: "Drop Down becomes a Text question with no options.",
    source:
      "Newsagents reference scheme: 26 of 26 workbook questions, without the Yes/No rows. They are 18 different questions without the numbered copies. No Acturis page has a DropDown.",
    openQuestion: 1,
  },
  {
    id: "type-currency",
    rule: "Currency 0.dp in a MultiPage becomes Money.",
    source: "Newsagents reference scheme: 24 of 28 amount columns. The other 4 are Text.",
  },
  {
    id: "type-currency-question",
    rule: "Currency 0.dp outside a MultiPage becomes Money.",
    source: "Newsagents reference scheme: weak. Only 2 of 12 amount questions are Money. The other 10 are Text, against this rule.",
    openQuestion: 13,
  },
  {
    id: "type-number",
    rule: "Number 0.dp in a MultiPage becomes Number.",
    source: "Newsagents reference scheme: 122 of 124 count and period columns. The other 2 are Text.",
  },
  {
    id: "type-number-question",
    rule: "Number 0.dp outside a MultiPage becomes Number.",
    source: "Newsagents reference scheme: weak. Only 1 of 7 count questions is a Number. The other 6 are Text, against this rule.",
    openQuestion: 13,
  },
  {
    id: "type-percentage",
    rule: "Percentage 2.dp in a MultiPage becomes Percentage.",
    source:
      "Newsagents reference scheme: 5 of 6 percentage columns. The 7 of 7 workbook questions are numbered copies of 3 questions.",
  },
  {
    id: "type-address",
    rule: "Address becomes Address, as a question or as a column.",
    source: "Newsagents reference scheme: 2 of 2 addresses, one question and one column.",
  },
  {
    id: "type-year",
    rule: "Year becomes Text.",
    source: "Newsagents reference scheme: weak. 1 of 1 column that asks for a year.",
  },
  {
    id: "type-date",
    rule: "Date becomes DatePicker.",
    source: "Newsagents reference scheme: weak. 1 question and 1 column that ask for a date.",
  },
  {
    id: "type-multiple-answers",
    rule: "Multiple Answers becomes one CheckBox for each answer. The text is the answer. The form name is the question, then the answer.",
    source:
      "Newsagents reference scheme: 7 groups with 81 CheckBoxes. 3 other questions of this kind are one Text. 55 of the 81 names use an Acturis code in place of the answer.",
  },
  {
    id: "multiple-answers-hidden",
    rule: "Each CheckBox of a Multiple Answers question is off for new business, adjustment, and renewal.",
    source: "Newsagents reference scheme: 81 of 81 CheckBoxes. All the other Acturis questions are on for the three.",
    openQuestion: 12,
  },
  {
    id: "fixed-page-list",
    rule: "The fixed pages are Underwriting, Commercial Adjustments, Excess, Requested Acturis SI, Rate Versions, Calculations, Cover Details, and Endorsements. They follow the built pages.",
    source: "Newsagents reference scheme: 8 of 17 pages, with 92 questions, hold no question that Acturis asks.",
  },
  {
    id: "fixed-pages-hidden",
    rule: 'Copy the page triggers of the fixed pages. Each one shows its page only for an answer that never occurs. Point each one at a built question of "Client Details".',
    source:
      "Newsagents reference scheme: 6 page triggers on 6 of the 8 fixed pages. Each one tests a question of the first page. 5 of the 6 test a name that starts with the product name. Cover Details and Endorsements have none.",
  },
  {
    id: "fixed-page-risk-groups",
    rule: "Copy the risk groups of the reference scheme with the fixed pages.",
    source: "Newsagents reference scheme: 30 of the 92 questions on the fixed pages name 12 of its 13 risk groups.",
  },
] as const satisfies readonly Convention[];

export type ConventionId = (typeof CONVENTIONS)[number]["id"];

const PERMITTED_SOURCE = /^(James|Ben|Newsagents reference scheme)\b/;

// The faults of a list of conventions, as fixed text with the id. An empty list means that each record has an id that
// occurs once, a rule, and a permitted source.
export function conventionProblems(conventions: readonly Convention[]): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const { id, rule, source } of conventions) {
    if (id.trim() === "") problems.push("A convention has no id.");
    else if (seen.has(id)) problems.push(`${id}: the id occurs more than once.`);
    seen.add(id);
    if (rule.trim() === "") problems.push(`${id}: the rule is empty.`);
    if (source.trim() === "") problems.push(`${id}: the source is empty.`);
    else if (/experiment/i.test(source)) problems.push(`${id}: the experiment is not a source.`);
    else if (!PERMITTED_SOURCE.test(source)) {
      problems.push(`${id}: the source does not start with James, Ben, or the Newsagents reference scheme.`);
    }
  }
  return problems;
}
