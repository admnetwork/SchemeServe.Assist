import { fireEvent, screen, waitFor, within } from "@testing-library/dom";
import type { GivenResult } from "../../src/domain/build/rules/match-reply";
import type { FetchHandler } from "../fake-fetch";
import type { UntestedKind } from "../../src/domain/build/rules/result";
import { given, noOpposites } from "../rule-match";
import { test } from "../rule-result";
import { addPage, addQuestion, planReply, questionsReply, sectionReply, type ActBody } from "../spec-build";
import { PATH_SPEC, pathCore, pathModel, UNPRICED_SPEC } from "../rules-path";
import type { BoardState } from "./board";
import { change as changeRate } from "./rating";
import { ACCOUNT_ID } from "./scheme";
import { press, proposal } from "./steps";

// The review of the rules of a specification (slice 18 Task 8b). No artboard shows it, so the picture stands beside a build. All values are
// made up.

const SPEC = `# Kennel scheme

## 1. Questions
Ask the number of dogs, if a vet visits, if the site has a fence, and the material of the roof.

## 2. Referral rules

These rules apply to each new policy, unless the owner of the scheme agrees in writing.

A kennel in Scotland has its own form.

| Ref | Rule | Level |
| --- | --- | --- |
| R1 | Refer more than 20 dogs | |
| R2 | Refer more than 30 dogs | |
| R3 | Refer a site with no fence | 5 |
| R4 | Refer when no vet visits | 5 |
| R5 | Refer more than 10 runs | 5 |
| R5a | Refer 11 to 15 runs | 5 |
| R5b | Refer more than 5 workers | 5 |
| R5c | Refer 6 to 9 workers | 5 |
| R6 | Refer a heated kennel with an old boiler | 5 |
| R7 | Refer an outdoor run with a low wall | 5 |
| R8 | Refer a night guard with no radio | |
| R9 | Refer a training school | |
| R10 | Refer more than 12 cats | 5 |
| R11 | Refer when the buildings are empty | 5 |
| R12 | Refer more than 80 cages | 5 |
| N1 | A kennel with a pool | 5 |
| L1 | Refer more than 60 pens | |
| L2 | Refer more than 40 pens | 5 |

## 3. Unacceptable risks

The scheme is not intended for:

- Decline when no vet visits
- Decline a thatch roof, unless the underwriter agreed
- Decline a kennel outside England, and a kennel on an island
- Decline a kennel for pets that are ill, unless the underwriter agreed
- Decline a breeder with no licence, unless it is applied for
- Decline a site near a river that flooded
- Decline a kennel with a pond, and see the leaflet about ponds
- Decline a hot or damp kennel
- Decline a kennel that is for sale
- Decline a kennel when the underwriter does not like the manager
- Decline a kennel when the underwriter does not like the site
- Decline at renewal when the premium is not paid
- Decline at renewal when the survey is late
- Kennels beside a busy road
- Kennels in an old mill
- Kennels on a farm with bulls

## 4. Warnings

- Warn the broker when the roof is flat

## 5. Endorsements

| ID | Title | Summary |
| --- | --- | --- |
| 0001 | Fence condition | The site must have a fence in 30 days. |
| 0002 | Night guard | A person must be on the site each night. |

## 6. When to add an endorsement

- Add 0001 when the site has no fence
- Add 0001 when the underwriter accepted a site with no night guard
- A site with no fence needs an endorsement
- A kennel with a thatch roof needs an endorsement
- Add the Night noise clause when a road is near
- Add the Water clause when there is a pond

## 7. The manager

- Refer a manager under 21
- Decline a manager under 18
`;

const more = (quote: string, limit: string) => given(quote, { anyOf: [[test("Dogs", "more-than", limit)]], reason: `More than ${limit} dogs`, authorityLevel: null });
const no = (quote: string, name: string, reason: string, fields: Partial<GivenResult> = {}) => given(quote, { anyOf: [[test(name, "is", "No")]], reason, authorityLevel: 5, ...fields });
const DECLINE = { kind: "decline", authorityLevel: null } as const;
const yes = (quote: string, name: string, reason: string, fields: Partial<GivenResult> = {}) => no(quote, name, reason, { anyOf: [[test(name, "is", "Yes")]], ...fields });
const lacks = (untested: string, ...untestedKinds: UntestedKind[]) => ({ untested, untestedKinds });
const limits = (quote: string, ...tests: ReturnType<typeof test>[]) => given(quote, { anyOf: [tests], reason: quote.replace("Refer ", ""), authorityLevel: 5 });
const never = (quote: string, untested: string, kind: UntestedKind) => given(quote, { ...DECLINE, anyOf: [], reason: quote, ...lacks(untested, kind) });
const UNNAMED = { kind: "endorsement-trigger", reason: null, authorityLevel: null, endorsement: null } as const;
const young = (quote: string, number: number, fields: Partial<GivenResult>) => given(quote, { anyOf: [[{ question: "BornOn", measure: "age", test: "less-than", answers: [String(number)], measuredAt: "not-said" }]], reason: `The manager is under ${number}`, authorityLevel: 5, ...fields });
const adds = (quote: string, name: string, endorsement: string) => yes(quote, name, "", { ...UNNAMED, endorsement });
const RESULTS: readonly (readonly [string, GivenResult])[] = [
  ["| R1", more("Refer more than 20 dogs", "20")],
  ["| R2", more("Refer more than 30 dogs", "30")],
  ["| R3", no("Refer a site with no fence", "FenceYN", "The site has no fence")],
  ["| R4", no("Refer when no vet visits", "VetYN", "No vet visits")],
  ["- Decline when", no("Decline when no vet visits", "VetYN", "No vet visits", DECLINE)],
  ["- Decline a thatch", given("Decline a thatch roof", { ...DECLINE, anyOf: [[test("Roof", "is", "Thatch")]], reason: "Thatch roof", ...lacks("If the underwriter agreed to the roof", "exception") })],
  ["- Decline a kennel outside", never("Decline a kennel outside England", "The country of the kennel", "missing-fact")],
  ["- Decline a kennel outside", never("a kennel on an island", "If the kennel is on an island", "missing-fact")],
  ["- Decline a kennel for pets", yes("Decline a kennel for pets that are ill, unless the underwriter agreed", "IllYN", "Pets that are ill", { ...DECLINE, ...lacks("If the underwriter agreed", "exception") })],
  ["- Decline a breeder", no("Decline a breeder with no licence, unless it is applied for", "LicenceYN", "No licence", { ...DECLINE, ...lacks("If the breeder applied for the licence", "exception") })],
  ["- Decline a site near", never("Decline a site near a river that flooded", "The distance to the river, and if it flooded", "missing-fact")],
  ["- Decline a kennel with a pond", yes("Decline a kennel with a pond, and see the leaflet about ponds", "PondYN", "A pond", { ...DECLINE, ...lacks("The text names a leaflet about ponds", "remark") })],
  ["- Decline a hot", yes("Decline a hot or damp kennel", "HotYN", "Hot kennel", DECLINE)],
  ["- Decline a hot", yes("Decline a hot or damp kennel", "DampYN", "Damp kennel", DECLINE)],
  ["- Decline a kennel that is", never("Decline a kennel that is for sale", "If the kennel is for sale", "missing-fact")],
  ["- Decline a kennel when the underwriter does not like the manager", never("Decline a kennel when the underwriter does not like the manager", "The opinion of the underwriter about the manager", "underwriter-decision")],
  ["- Decline a kennel when the underwriter does not like the site", never("Decline a kennel when the underwriter does not like the site", "The opinion of the underwriter about the site", "underwriter-decision")],
  // These texts name a risk and give no action.
  ["- Kennels beside", yes("Kennels beside a busy road", "RoadYN", "Busy road", { authorityLevel: null, ...lacks("The text gives no action.", "doubt") })],
  ["- Kennels in an old", yes("Kennels in an old mill", "MillYN", "Old mill", { authorityLevel: null, ...lacks("The text gives no action.", "doubt") })],
  ["- Kennels on a farm", yes("Kennels on a farm with bulls", "FarmYN", "Farm", { authorityLevel: null, ...lacks("No question asks for the bulls, and the text gives no action.", "doubt", "missing-fact") })],
  ["- Decline at renewal when the premium", never("Decline at renewal when the premium is not paid", "The payment at the renewal", "process")],
  ["- Decline at renewal when the survey", never("Decline at renewal when the survey is late", "The survey at the renewal", "process")],
  ["| R5 ", limits("Refer more than 10 runs", test("Runs", "more-than", "10"))],
  ["| R5a", limits("Refer 11 to 15 runs", test("Runs", "at-least", "11"), test("Runs", "at-most", "15"))],
  ["| R5b", limits("Refer more than 5 workers", test("Workers", "more-than", "5"))],
  ["| R5c", limits("Refer 6 to 9 workers", test("Workers", "at-least", "6"), test("Workers", "at-most", "9"))],
  ["| R6", yes("Refer a heated kennel with an old boiler", "HeatedYN", "Old boiler", lacks("The age of the boiler", "missing-fact"))],
  ["| R7", yes("Refer an outdoor run with a low wall", "RunYN", "Low wall", lacks("The height of the wall", "missing-fact"))],
  ["| R8", yes("Refer a night guard with no radio", "GuardYN", "No radio", { authorityLevel: null, ...lacks("The scheme pays for the radio", "remark") })],
  ["| R9", yes("Refer a training school", "SchoolYN", "Training school", { authorityLevel: null })],
  // A referral with no level goes under L2.
  ["| L1", given("Refer more than 60 pens", { anyOf: [[test("Pens", "more-than", "60")]], reason: "Many pens", authorityLevel: null })],
  ["| L2", given("Refer more than 40 pens", { anyOf: [[test("Pens", "more-than", "40")]], reason: "Many pens", authorityLevel: 5 })],
  // The model gives a number that the text does not have.
  ["| R12", given("Refer more than 80 cages", { anyOf: [[test("Cages", "more-than", "8")]], reason: "Many cages", authorityLevel: 5 })],
  // The model gives no number, and two texts name no endorsement.
  ["| R10", given("Refer more than 12 cats", { anyOf: [[test("Cats", "more-than")]], reason: "Many cats", authorityLevel: 5 })],
  ["| R11", yes("Refer when the buildings are empty", "EmptyYN", "Empty buildings", lacks("If all the buildings are empty, or only some of them", "all-rows"))],
  // The specification gives no wording for these two, and it does not say on which date an age counts.
  ["- Add the Night", adds("Add the Night noise clause when a road is near", "RoadYN", "Night noise clause")],
  ["- Add the Water", adds("Add the Water clause when there is a pond", "PondYN", "Water clause")],
  ["- Refer a manager", young("Refer a manager under 21", 21, {})],
  ["- Decline a manager", young("Decline a manager under 18", 18, DECLINE)],
  ["- A site with", no("A site with no fence needs an endorsement", "FenceYN", "", UNNAMED)],
  ["- A kennel with a thatch", given("A kennel with a thatch roof needs an endorsement", { ...UNNAMED, anyOf: [[test("Roof", "is", "Thatch")]] })],
  ["- Add 0001 when the underwriter", no("Add 0001 when the underwriter accepted a site with no night guard", "GuardYN", "", { kind: "endorsement-trigger", reason: null, authorityLevel: null, endorsement: "0001", ...lacks("The underwriter accepted the site", "acceptance") })],
  ["- Warn", given("Warn the broker when the roof is flat", { kind: "warning", anyOf: [[test("Roof", "is", "Flat")]], reason: "Give the age of the flat roof", authorityLevel: null })],
  ["- Add 0001 when the site", no("Add 0001 when the site has no fence", "FenceYN", "", { kind: "endorsement-trigger", reason: null, authorityLevel: null, endorsement: "0001" })],
];

const question = (name: string, text: string, controlType: string, ...values: string[]) => addQuestion("PageKennel", name, { text, controlType, options: values.map((value) => ({ key: value, value })) });
const BUILT = {
  operations: [
    addPage("PageKennel", "Kennel"),
    question("Dogs", "How many dogs are there?", "Number"),
    question("VetYN", "Does a vet visit each month?", "YesNo"),
    question("FenceYN", "Does the site have a fence?", "YesNo"),
    question("Cats", "How many cats are there?", "Number"),
    question("Cages", "How many cages are there?", "Number"),
    question("Pens", "How many pens are there?", "Number"),
    question("EmptyYN", "Are the buildings empty?", "YesNo"),
    question("Runs", "How many runs are there?", "Number"),
    question("Workers", "How many workers are there?", "Number"),
    question("IllYN", "Are there pets that are ill?", "YesNo"),
    question("LicenceYN", "Does the breeder have a licence?", "YesNo"),
    question("PondYN", "Is there a pond?", "YesNo"),
    question("HotYN", "Is the kennel hot?", "YesNo"),
    question("DampYN", "Is the kennel damp?", "YesNo"),
    question("HeatedYN", "Is the kennel heated?", "YesNo"),
    question("RunYN", "Is there an outdoor run?", "YesNo"),
    question("GuardYN", "Is there a night guard?", "YesNo"),
    question("SchoolYN", "Is there a training school?", "YesNo"),
    question("RoadYN", "Is the kennel beside a busy road?", "YesNo"),
    question("MillYN", "Is the kennel in an old mill?", "YesNo"),
    question("FarmYN", "Is the kennel on a farm?", "YesNo"),
    question("BornOn", "What is the date of birth of the manager?", "DatePicker"),
    question("Roof", "What is the material of the roof?", "DropDown", "Tile", "Thatch", "Flat"),
  ],
  notBuilt: null,
};
const COUNTRY = { quotes: ["Decline a kennel outside England", "A kennel in Scotland has its own form"], question: "In which country is the kennel?", controlType: "DropDown", options: ["England", "Scotland", "Wales"], table: null, page: "PageKennel", reason: "The rule needs the country." };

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
    case "build-opposites":
      return sectionReply(noOpposites(body));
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
  // One group with its answer.
  fireEvent.click(proposal().getByRole("button", { name: /^Leave all out: rules that apply at a step/ }));
  // The form for a question of the person. The button is off while Assist looks for the questions of these rules.
  await waitFor(() => {
    if (proposal().getByRole("button", { name: /^Add one question for these rules/ }).matches(":disabled")) throw new Error("Assist looks for the questions.");
  });
  fireEvent.click(proposal().getByRole("button", { name: /^Add one question for these rules/ }));
  await proposal().findByRole("form", { name: /^New question/ });
  // The form for a wording.
  fireEvent.click(proposal().getByRole("button", { name: /^Decide each rule: rules with no wording/ }));
  fireEvent.click(await proposal().findByRole("button", { name: /^Type or paste the wording: Adds endorsement Night/ }));
  // The two rules of one text are ready to build, so their list is closed.
  fireEvent.click(proposal().getByRole("button", { name: "Open the list: Declines" }));
  fireEvent.click(proposal().getByRole("button", { name: "Open the list: Rules that add an endorsement" }));
  // One item with its details open, for the row of a table.
  fireEvent.click(proposal().getAllByRole("button", { name: /^Open details/ })[0]!);
}

// The whole way of a small specification (test/rules-path.ts): the decisions, the hand over, and the import.
async function openPath() {
  await buildPath(PATH_SPEC);
  await press("Read the rules", proposal());
  await screen.findByRole("list", { name: "Rules to decide" });
  await readingEnds("Stop the reading");
}

async function readingEnds(stop: string) {
  await waitFor(() => {
    if (proposal().queryByRole("button", { name: stop }) !== null) throw new Error("Assist reads the specification.");
  });
}

// The rates of the same scheme (slice 12). The person imports with no rules, changes one rate, and has a value that needs an answer.
async function openRates() {
  await buildPath(UNPRICED_SPEC);
  fireEvent.click(proposal().getByRole("checkbox", { name: "Import with no rules" }));
  await press("Read the rates", proposal());
  await proposal().findByRole("grid", { name: "Buildings rate" });
  await readingEnds("Stop the reading of the rates");
  await changeRate("Buildings rate", "Thatch", "value", "3.10");
  await changeRate("Buildings rate", "Tile", "value", "850");
}

async function buildPath(text: string) {
  await press(/^Build from a source/);
  fireEvent.change(await proposal().findByLabelText("Source specification"), { target: { files: [new File([text], "Kennel scheme.md")] } });
  await press("Make the page plan", proposal());
  await press("Confirm the plan and build", proposal());
}

const itemWith = (words: RegExp) => within(proposal().getAllByRole("group").find((one) => one.dataset.rule !== undefined && words.test(one.textContent ?? ""))!);

async function decidePath() {
  const level = proposal().getByRole("combobox", { name: /^Authority level: .*no level/ });
  fireEvent.change(level, { target: { value: "4" } });
  fireEvent.submit(level.closest("form")!);
  fireEvent.click(itemWith(/Thatch/).getByRole("button", { name: /^Build it without that part/ }));
  fireEvent.click(itemWith(/ask again about the vet/).getByRole("button", { name: /^Leave out/ }));
  fireEvent.click(itemWith(/15 cats/).getByRole("button", { name: /^Accept the number/ }));
  fireEvent.change(itemWith(/A tiled roof needs/).getByRole("combobox", { name: /^Endorsement/ }), { target: { value: "0001" } });
  await waitFor(() => {
    if (proposal().getByRole("button", { name: "Import as a new scheme" }).matches(":disabled")) throw new Error("The import is off.");
  });
  fireEvent.click(proposal().getByRole("button", { name: "Open the list: Warnings" }));
}

async function proposePath() {
  await press("Import as a new scheme", proposal());
  await press("Map to dev", proposal());
  await proposal().findByRole("heading", { name: /^Mapping review/ });
  fireEvent.change(await proposal().findByLabelText("Category id on dev"), { target: { value: "4" } });
  await press("Build the proposal", proposal());
  const step = (await proposal().findByText(/^Create \d+ rules/)).closest("li")!;
  fireEvent.click(within(step).getByRole("button", { name: /^Show the details/ }));
  await within(step).findByRole("list", { name: /^Rules of step/ });
}

const path = { environment: "dev", like: "A04", at: "2026-12-31T10:00:00Z", answers: { "POST /apps/assist/api/act": pathModel }, target: () => pathCore(ACCOUNT_ID).answer } as const;
const DECIDED = [openPath, decidePath];

export const SPEC_RULES_BOARDS: Record<string, BoardState> = {
  RulesReview: { environment: "dev", like: "A04", at: "2026-12-30T10:00:00Z", answers: { "POST /apps/assist/api/act": act }, steps: [buildKennel, readRules] },
  RulesOpen: { ...path, steps: [openPath] },
  RatesInBuild: { ...path, steps: [openRates] },
  RulesHandOver: { ...path, steps: DECIDED },
  RulesImport: { ...path, steps: [...DECIDED, proposePath] },
};
