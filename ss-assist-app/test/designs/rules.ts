import { fireEvent, screen, within } from "@testing-library/dom";
import type { GivenResult } from "../../src/domain/build/rules/match-reply";
import type { FetchHandler } from "../fake-fetch";
import { given } from "../rule-match";
import { test } from "../rule-result";
import { addPage, addQuestion, planReply, questionsReply, sectionReply, type ActBody } from "../spec-build";
import type { BoardState } from "./board";
import { press, proposal } from "./steps";

// The review of the rules of a specification (slice 18 Task 8b). No artboard shows it, so the picture stands beside a build. All values are
// made up.

const SPEC = `# Kennel scheme

## 1. Questions
Ask the number of dogs, if a vet visits, if the site has a fence, and the material of the roof.

## 2. Referral rules

| Ref | Rule | Level |
| --- | --- | --- |
| R1 | Refer more than 20 dogs | |
| R2 | Refer more than 30 dogs | |
| R3 | Refer a site with no fence | 5 |
| R4 | Refer when no vet visits | 5 |

## 3. Unacceptable risks

- Decline when no vet visits
- Decline a thatch roof, unless the underwriter agreed
- Decline a kennel outside England

## 4. Warnings

- Warn the broker when the roof is flat

## 5. Endorsements

| ID | Title | Summary |
| --- | --- | --- |
| 0001 | Fence condition | The site must have a fence in 30 days. |

## 6. When to add an endorsement

- Add 0001 when the site has no fence
`;

const more = (quote: string, limit: string) => given(quote, { anyOf: [[test("Dogs", "more-than", limit)]], reason: `More than ${limit} dogs`, authorityLevel: null });
const no = (quote: string, name: string, reason: string, fields: Partial<GivenResult> = {}) => given(quote, { anyOf: [[test(name, "is", "No")]], reason, authorityLevel: 5, ...fields });
const DECLINE = { kind: "decline", authorityLevel: null } as const;
const RESULTS: readonly (readonly [string, GivenResult])[] = [
  ["| R1", more("Refer more than 20 dogs", "20")],
  ["| R2", more("Refer more than 30 dogs", "30")],
  ["| R3", no("Refer a site with no fence", "FenceYN", "The site has no fence")],
  ["| R4", no("Refer when no vet visits", "VetYN", "No vet visits")],
  ["- Decline when", no("Decline when no vet visits", "VetYN", "No vet visits", DECLINE)],
  ["- Decline a thatch", given("Decline a thatch roof", { ...DECLINE, anyOf: [[test("Roof", "is", "Thatch")]], reason: "Thatch roof", untested: "If the underwriter agreed to the roof" })],
  ["- Decline a kennel", given("Decline a kennel outside England", { ...DECLINE, anyOf: [], reason: "Outside England", untested: "The country of the kennel" })],
  ["- Warn", given("Warn the broker when the roof is flat", { kind: "warning", anyOf: [[test("Roof", "is", "Flat")]], reason: "Give the age of the flat roof", authorityLevel: null })],
  ["- Add 0001", no("Add 0001 when the site has no fence", "FenceYN", "", { kind: "endorsement-trigger", reason: null, authorityLevel: null, endorsement: "0001" })],
];

const question = (name: string, text: string, controlType: string, ...values: string[]) => addQuestion("PageKennel", name, { text, controlType, options: values.map((value) => ({ key: value, value })) });
const BUILT = {
  operations: [
    addPage("PageKennel", "Kennel"),
    question("Dogs", "How many dogs are there?", "Number"),
    question("VetYN", "Does a vet visit each month?", "YesNo"),
    question("FenceYN", "Does the site have a fence?", "YesNo"),
    question("Roof", "What is the material of the roof?", "DropDown", "Tile", "Thatch", "Flat"),
  ],
  notBuilt: null,
};
const COUNTRY = { quote: "Decline a kennel outside England", question: "In which country is the kennel?", controlType: "DropDown", options: ["England", "Scotland", "Wales"], table: null, page: "PageKennel", reason: "The rule needs the country." };

// The model: one page with the first section of questions.
const act: FetchHandler = (_url, init) => {
  const body = JSON.parse(String(init.body)) as ActBody & { units?: { id: string; text: string }[] };
  switch (body.task) {
    case "build-plan": {
      const [asks, ...others] = body.sections.filter(({ title }) => title !== "Start").sort((a, b) => Number(!a.title.includes("Questions")) - Number(!b.title.includes("Questions")));
      const start = body.sections.filter(({ title }) => title === "Start");
      return planReply({ pages: [{ title: "Kennel", sectionIds: asks === undefined ? [] : [asks.id] }], notUsed: [...start, ...others].map(({ id }) => ({ sectionId: id, reason: "It asks no question." })) });
    }
    case "build-page":
      return sectionReply(BUILT);
    case "build-checklist":
      return questionsReply([]);
    case "build-suggest":
      return sectionReply({ suggestions: [COUNTRY], notes: [] });
    case "build-rules":
      return sectionReply({ units: (body.units ?? []).map(({ id, text }) => ({ unitId: id, results: RESULTS.flatMap(([start, result]) => (text.startsWith(start) ? [result] : [])) })) });
    default:
      return sectionReply({ questions: [], remove: [], operations: [], conditions: [], reasons: [] });
  }
};

async function buildKennel() {
  await press(/^Build from a source/);
  fireEvent.change(await proposal().findByLabelText("Source specification"), { target: { files: [new File([SPEC], "Kennel scheme.md")] } });
  await press("Make the page plan", proposal());
  await press("Confirm the plan and build", proposal());
}

async function readRules() {
  await press("Read the rules", proposal());
  await within(await proposal().findByRole("group", { name: "Count of the texts" })).findByText("Ready to build");
  await screen.findByRole("list", { name: "Rules to decide" });
  // One item with its details open, for the row of a table.
  fireEvent.click(proposal().getAllByRole("button", { name: /^Open details/ })[0]!);
}

export const RULES_BOARDS: Record<string, BoardState> = {
  RulesReview: { environment: "dev", like: "A04", at: "2026-12-30T10:00:00Z", answers: { "POST /apps/assist/api/act": act }, steps: [buildKennel, readRules] },
};
