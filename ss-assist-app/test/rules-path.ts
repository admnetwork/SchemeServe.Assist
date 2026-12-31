import { json, type FetchHandler } from "./fake-fetch";
import { fakeCore, type Row } from "./fake-core";
import { given, noOpposites } from "./rule-match";
import { test } from "./rule-result";
import { answers, givenCell, givenItem, unitIdIn } from "./rating-read";
import { addPage, addQuestion, addTable, item, planReply, questionsReply, sectionReply, type ActBody } from "./spec-build";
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

// The same specification with a rate table on the properties, a rule for one of its cells, and the amounts of the policy.
export const RATED_SPEC = `${PATH_SPEC.replace("the material of the roof.\n", "the material of the roof. For each property, ask for the cover of the buildings, the sum insured, and the roof.\n").replace("- Refer more than 15 cats\n", "- Refer more than 15 cats\n- Refer a property with a flat roof\n")}
## 8. Rates

The rate for each £1,000 of the sum insured of the buildings:

| Roof | Rate |
| --- | --- |
| Tile | £0.85 |
| Thatch | £2.40 |
| Flat | Refer |

- The smallest premium of a policy is £200
- A new policy has a fee of £35
- Commission is 20% of the premium
- IPT is 12%
`;

// The same again with a cover that the client can choose and that has no rate.
export const UNPRICED_SPEC = `${RATED_SPEC}- The scheme covers the liability of a vet who visits. An underwriter sets its price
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
  ["- Refer a property", refer("Refer a property with a flat roof", test("MP_Roof", "is", "Flat"), "Flat roof of a property", { authorityLevel: 5 })],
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

const ROOFS = ["Tile", "Thatch", "Flat"].map((value) => ({ key: value, value }));
const PROPERTIES = addTable("PageKennel", "MP", [], {
  text: "Properties",
  columns: [
    item("BuildingsCover", { text: "Do you want cover for the buildings?", controlType: "YesNo" }),
    item("BuildingsSI", { text: "Sum insured of the buildings", controlType: "Money" }),
    item("Roof", { text: "Roof of the property", controlType: "DropDown", options: ROOFS }),
  ],
});

function ratesOf(units: readonly { id: string; text: string }[]) {
  const id = unitIdIn(units);
  const cell = (start: string, label: string, value: string | null) => givenCell(id(start), label, value, [answers(label)]);
  const one = (start: string, label: string, basis: "minimum" | "fee" | "commission" | "tax", value: string) => givenItem(label, basis, [givenCell(id(start), label, value)]);
  return {
    covers: [
      { name: "Buildings", sumInsured: "MP_BuildingsSI", chosenBy: { question: "MP_BuildingsCover", answer: "Yes" } },
      ...(units.some(({ text }) => text.includes("liability")) ? [{ name: "Vet liability", sumInsured: null, chosenBy: { question: "VetYN", answer: "Yes" } }] : []),
    ],
    items: [
      givenItem("Buildings rate", "rate-per-1000", [cell("| Tile", "Tile", "0.85"), cell("| Thatch", "Thatch", "2.40"), cell("| Flat", "Flat", null)], { target: "cover", cover: "Buildings", factors: [{ question: "MP_Roof", fact: "The roof" }], alsoFrom: [id("The rate")] }),
      one("- The smallest", "Smallest premium", "minimum", "200"),
      one("- A new policy", "Policy fee", "fee", "35"),
      one("- Commission", "Commission", "commission", "20"),
      one("- IPT", "IPT", "tax", "12"),
    ],
    noRate: units.filter(({ text }) => text.includes("liability")).map(({ id: unitId }) => ({ unitId, reason: "open-point" })),
  };
}

// The same rates, with a loading for the text about the guard. question: the question that asks for the guard. without: null for a
// site with no guard that refers.
export function guardRates(units: readonly { id: string; text: string }[], question: string, without: string | null = "0") {
  const [rates, id] = [ratesOf(units), unitIdIn(units)];
  return { ...rates, items: [...rates.items, givenItem("Night guard", "loading", [givenCell(id("- A site with a night"), "Night guard", "10", [answers("Yes")]), givenCell(id("- A site with a night"), "No guard", without, [answers("No")])], { target: "policy", factors: [{ question, fact: "The guard at night" }] })] };
}

export const pathModel: FetchHandler = (_url, init) => {
  const body = JSON.parse(String(init.body)) as ActBody & { units?: { id: string; text: string }[] };
  switch (body.task) {
    case "build-plan": {
      const asks = body.sections.filter(({ title }) => title.includes("Questions"));
      const others = body.sections.filter((section) => !asks.includes(section));
      return planReply({ pages: [{ title: "Kennel", sectionIds: asks.map(({ id }) => id) }], notUsed: others.map(({ id }) => ({ sectionId: id, reason: "It asks no question." })) });
    }
    case "build-page":
      return sectionReply(body.section.text.includes("For each property") ? { ...BUILT, operations: [...BUILT.operations, PROPERTIES] } : BUILT);
    case "build-checklist":
      return questionsReply([]);
    case "build-suggest":
      return sectionReply({ suggestions: [], notes: [] });
    case "build-opposites":
      return sectionReply(noOpposites(body));
    case "build-rules":
      return sectionReply({ units: (body.units ?? []).map(({ id, text }) => ({ unitId: id, results: RESULTS.flatMap(([start, result]) => (text.startsWith(start) ? [result] : [])) })) });
    case "build-ratings":
      return sectionReply(ratesOf(body.units ?? []));
    default:
      return sectionReply({ questions: [], remove: [], operations: [], conditions: [], reasons: [] });
  }
};

// The fake Core with the account id in its reads of a scheme and of a set, as Core gives them. It also holds the live ratings.
export function pathCore(accountId: number) {
  const ratings = new Map<number, Row>();
  const page = (items: object[]) => json(200, { skip: 0, size: 100, totalItemCount: items.length, items });
  const core = fakeCore((method, path, body) => {
    if (method === "POST" && path === "/ratings/" && body) {
      const id = 60_001 + ratings.size;
      const tables = (body.tables as { rows: unknown[] }[]).map(({ rows }, runIndex) => ({ runIndex, rows }));
      ratings.set(id, { ...body, tables, ratingId: id, isMainRiskGroup: body.riskGroupId === 0 });
      return json(200, ratings.get(id));
    }
    if (method !== "GET" || !path.startsWith("/ratings/")) return undefined;
    if (path !== "/ratings/") return ratings.has(Number(path.slice(9))) ? json(200, ratings.get(Number(path.slice(9)))) : json(404, {});
    const [first] = ratings.values();
    return page(first === undefined ? [] : [{ schemeId: first.schemeId, recordTypes: { FirstPremium: { main: [...ratings.keys()].map((ratingId) => ({ ratingId })), riskGroups: {} } } }]);
  });
  const answer: FetchHandler = async (url, init) => {
    const { pathname } = new URL(url);
    const response = await core.fake.fetch(url, init);
    return (pathname.endsWith("/saved") || (init.method !== "POST" && /^\/schemes\/\d+$/.test(pathname))) && response.ok ? json(200, { ...((await response.json()) as object), masterAccountId: accountId }) : response;
  };
  return { ...core, answer };
}
