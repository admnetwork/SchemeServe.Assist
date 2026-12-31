import { json, type FetchHandler } from "./fake-fetch";
import { fakeCore } from "./fake-core";
import { given } from "./rule-match";
import { test } from "./rule-result";
import { addPage, addQuestion, planReply, questionsReply, sectionReply, type ActBody } from "./spec-build";
import type { GivenResult } from "../src/domain/build/rules/match-reply";

// A small made-up specification with each kind of rule and the two documents, and the fake model and the fake Core for its whole way: the build, the review of the
// rules, the hand over, and the import (slice 18 Task 9). The test of the whole way and the design pictures use it.

export const PATH_SPEC = `# Kennel scheme

## 1. Questions

Ask the number of dogs, the number of cats, if a vet visits, if the site has a fence, and the material of the roof.

## 2. Referral rules

- Refer more than 20 dogs
- Refer when no vet visits
- Refer a thatch roof, after a talk with the client
- Refer more than 15 cats

## 3. Warnings

- Warn the broker when the roof is flat
- Warn the broker to ask again about the vet

## 4. Endorsements

| ID | Title | Wording |
| --- | --- | --- |
| 0001 | Fence condition | The site must have a fence in 30 days. |

## 5. When to add an endorsement

- Add 0001 when the site has no fence
- A tiled roof needs an endorsement

## 6. Statement of Fact

- Number of dogs
- Material of the roof

## 7. Policy Schedule

- Number of dogs
`;

export const FLAT = "Give the age of the flat roof";
const VET = "Does a vet visit each month?";
const refer = (quote: string, one: ReturnType<typeof test>, reason: string, more: Partial<GivenResult> = {}) => given(quote, { anyOf: [[one]], reason, authorityLevel: null, ...more });
// The results of each text, by its start. The second warning has the words of a question that the build has, so it has no place.
// The model gives no number for the cats, and the text about the tiled roof names no endorsement.
const RESULTS: readonly (readonly [string, GivenResult])[] = [
  ["- Refer more than 20", refer("Refer more than 20 dogs", test("Dogs", "more-than", "20"), "More than 20 dogs")],
  ["- Refer when", refer("Refer when no vet visits", test("VetYN", "is", "No"), "No vet visits")],
  ["- Refer a thatch", refer("Refer a thatch roof", test("Roof", "is", "Thatch"), "Thatch roof", { authorityLevel: 5, untested: "A talk with the client", untestedKinds: [] })],
  ["- Refer more than 15", refer("Refer more than 15 cats", test("Cats", "more-than"), "More than 15 cats", { authorityLevel: 5 })],
  ["- Warn the broker when", refer("Warn the broker when the roof is flat", test("Roof", "is", "Flat"), FLAT, { kind: "warning" })],
  ["- Warn the broker to", refer("Warn the broker to ask again about the vet", test("VetYN", "is", "No"), VET, { kind: "warning" })],
  ["- Add 0001", given("Add 0001 when the site has no fence", { kind: "endorsement-trigger", anyOf: [[test("FenceYN", "is", "No")]], reason: null, authorityLevel: null, endorsement: "0001" })],
  ["- A tiled", given("A tiled roof needs an endorsement", { kind: "endorsement-trigger", anyOf: [[test("Roof", "is", "Tile")]], reason: null, authorityLevel: null, endorsement: null })],
];

const question = (name: string, text: string, controlType: string, ...values: string[]) => addQuestion("PageKennel", name, { text, controlType, options: values.map((value) => ({ key: value, value })) });
const BUILT = {
  operations: [
    addPage("PageKennel", "Kennel"),
    question("Dogs", "How many dogs are there?", "Number"),
    question("Cats", "How many cats are there?", "Number"),
    question("VetYN", VET, "YesNo"),
    question("FenceYN", "Does the site have a fence?", "YesNo"),
    question("Roof", "What is the material of the roof?", "DropDown", "Tile", "Thatch", "Flat"),
  ],
  notBuilt: null,
};

export const pathModel: FetchHandler = (_url, init) => {
  const body = JSON.parse(String(init.body)) as ActBody & { units?: { id: string; text: string }[] };
  switch (body.task) {
    case "build-plan": {
      const asks = body.sections.filter(({ title }) => title.includes("Questions"));
      const others = body.sections.filter((section) => !asks.includes(section));
      return planReply({ pages: [{ title: "Kennel", sectionIds: asks.map(({ id }) => id) }], notUsed: others.map(({ id }) => ({ sectionId: id, reason: "It asks no question." })) });
    }
    case "build-page":
      return sectionReply(BUILT);
    case "build-checklist":
      return questionsReply([]);
    case "build-suggest":
      return sectionReply({ suggestions: [], notes: [] });
    case "build-rules":
      return sectionReply({ units: (body.units ?? []).map(({ id, text }) => ({ unitId: id, results: RESULTS.flatMap(([start, result]) => (text.startsWith(start) ? [result] : [])) })) });
    default:
      return sectionReply({ questions: [], remove: [], operations: [], conditions: [], reasons: [] });
  }
};

// The fake Core with the account id in its reads of a scheme and of a set, as Core gives them.
export function pathCore(accountId: number) {
  const core = fakeCore();
  const answer: FetchHandler = async (url, init) => {
    const { pathname } = new URL(url);
    const response = await core.fake.fetch(url, init);
    return (pathname.endsWith("/saved") || (init.method !== "POST" && /^\/schemes\/\d+$/.test(pathname))) && response.ok ? json(200, { ...((await response.json()) as object), masterAccountId: accountId }) : response;
  };
  return { ...core, answer };
}
