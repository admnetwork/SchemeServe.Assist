import { describe, expect, it } from "vitest";
import { isOtherBlock } from "../../../../test/rating-amounts";
import { givenCell, givenItem, type UnitId } from "../../../../test/rating-read";
import { readOf } from "../../../../test/rating-fixed";
import { caseOf, COVERS, netsOf, rate, school, set } from "../../../../test/rating-school";
import { changeResult, changeSumOf, leaveOut, placeOf, referCover, undoEdit, type RatingEdit } from "./edits";
import { ratingReferrals } from "./hand-over-ratings";
import type { GivenMatch } from "./reply";
import { reviewRating, withTax } from "./review";
import { RATING_SETTINGS } from "./settings";

// The limits of slices can be for each property, or for the total of all properties (slice 12 Part B Task 24). Two yards have stables of 20,000
// each. For each yard: 2 x 20 x 3 = 120. For the total: 20 x 3 + 20 x 1 = 80.

const band = (from: string | null, to: string | null): GivenMatch => ({ answers: null, from, to });
const LINES = "- First £20,000: £3.00 for each £1,000\n- Above that: £1.00 for each £1,000";
const LEAD = "The stables have these rates:";
const FOOT = "\n\n## 2. Premiums\n\n- A policy has a fee of £30\n- Commission is 20% of the premium\n";
const others = (id: UnitId) => [givenItem("Policy fee", "fee", [givenCell(id("- A policy"), "Policy fee", "30")]), givenItem("Commission", "commission", [givenCell(id("- Commission"), "Commission", "20")])];
const slices = (id: UnitId, name = "Stables", question = "Yard_StableSI", starts: [string, string] = ["- First", "- Above"]) =>
  rate(name, "rate-per-1000", "", "3.00", { factors: [{ question, fact: "The value" }], cells: [givenCell(id(starts[0]), "Low", "3.00", [band(null, "20000")]), givenCell(id(starts[1]), "High", "1.00", [band("20000.01", null)])] });
const read = (text: string, starts?: [string, string]) => readOf(`# Riding School Scheme\n\n## 1. Rates\n\n${text}${FOOT}`, set, (id) => ({ covers: COVERS.slice(0, 1), items: [slices(id, "Stables", "Yard_StableSI", starts), ...others(id)] }));
const yard = { Yard_StableSI: "20000", Yard_Alarm: "None" };
const review = ({ spec }: ReturnType<typeof read>, edits: RatingEdit[] = []) => reviewRating({ read: withTax(spec), set, edits, settings: RATING_SETTINGS, cases: [{ id: "a", label: "", priced: caseOf({}, [yard, yard]) }], rules: { levels: [7] } });
const asked = (found: ReturnType<typeof review>) => found.open.filter(({ sums }) => sums !== undefined);

describe("The limits of slices of a sum of each property", () => {
  it.each([
    "The rates are on the total sum insured of all the stables.",
    "The rates are on the total sum insured.",
    "The rates apply to the total sum insured.",
    "Rates apply to the combined sum insured of all stables.",
    "The rates are for the total value of the stables.",
    "The rates are for each £1,000 of the total sum insured.",
    "Rates are on the total sum insured of all properties.",
    "The premium is on the total sum insured of all the stables.",
    "All rates are for the total sum insured of the client.",
    "We add up what each yard has.",
    "",
  ])("ask with a block when the line below is: %s", (line) => {
    const got = read(`${LEAD}\n\n${LINES}\n\n${line}`);
    expect([got.aside, got.wrong]).toEqual([[], []]);
    const [one, ...more] = asked(review(got));
    expect([more, one?.blocks, one?.label]).toEqual([[], true, "Stables"]);
    expect(one!.reason).toContain("Are these limits for each property, or for the total of all properties? Two properties of £20,000 each give £120.00 for each property, and £80.00 for the total.");
  });

  it("build the slices for each property", () => {
    const { spec } = read(`${LEAD}\n\n${LINES}`);
    const edits = changeSumOf(spec, [], [spec.items[0]!.id], "each");
    const found = review({ spec } as ReturnType<typeof read>, edits);
    expect([asked(found), found.open.filter(isOtherBlock), found.faults, found.notEqual, netsOf(found)]).toEqual([[], [], [], [], ["120.00"]]);
  });

  it("put the item aside for the total, and the cover refers", () => {
    const { spec } = read(`${LEAD}\n\n${LINES}`);
    const found = review({ spec } as ReturnType<typeof read>, changeSumOf(spec, [], [spec.items[0]!.id], "total"));
    expect([asked(found), found.faults, found.notEqual]).toEqual([[], [], []]);
    expect(found.spec.items.map(({ label }) => label)).not.toContain("Stables");
    expect(found.noPrice).toMatchObject([{ cover: "Stables", state: "refers" }]);
    expect(ratingReferrals(found)[0]!.result.rules.flat()).toMatchObject([{ question: "Yard", column: "StableSI", operator: "Greater_Than", testValue: "0" }, { operator: "Equal_To", testValue: "" }]);
    expect(found.notBuilt.find(({ label }) => label === "Stables")?.reason).toContain("the total of all properties");
  });

  it("ask after the answer that the rates are for the parts", () => {
    const { spec } = read(`${LEAD}\n\n- Up to £20,000: £3.00 for each £1,000\n- Above £20,000: £1.00 for each £1,000`, ["- Up", "- Above"]);
    const id = spec.items[0]!.id;
    const bands: RatingEdit = { kind: "bands", item: id, was: null, to: "slices" };
    expect([asked(review({ spec } as ReturnType<typeof read>)), asked(review({ spec } as ReturnType<typeof read>, [bands])).length]).toEqual([[], 1]);
    expect(netsOf(review({ spec } as ReturnType<typeof read>, [bands, ...changeSumOf(spec, [], [id], "each")]))).toEqual(["120.00"]);
  });

  const own = (words: string, more = "") => read(`- Stables: £3.00 for each £1,000 of the first £20,000 ${words}, and £1.00 for each £1,000 above that${more}`, ["- Stables", "- Stables"]);
  it.each(["for each property", "of each building", "for each yard", "for every stable"])("ask nothing when the text of the price says: %s", (words) => {
    const got = own(words);
    expect([got.aside, got.wrong, asked(review(got)), netsOf(review(got))]).toEqual([[], [], [], ["120.00"]]);
  });

  it.each([["for each policy", ""], ["for each property", "\n\nThe rates are on the total sum insured."], ["of the sum insured", ""], ["for each of the years", ""]])("ask for: %s %s", (words, more) => {
    expect(asked(review(own(words, more)))).toHaveLength(1);
  });

  it("ask nothing for a plain rate", () => {
    const got = readOf(`# Riding School Scheme\n\n## 1. Rates\n\n- Stables: £3.00 for each £1,000${FOOT}`, set, (id) => ({ covers: COVERS.slice(0, 1), items: [rate("Stables", "rate-per-1000", id("- Stables"), "3.00"), ...others(id)] }));
    expect([asked(review(got)), netsOf(review(got))]).toEqual([[], ["120.00"]]);
  });

  it("ask nothing for a sum of the policy", () => {
    const got = readOf(`# Riding School Scheme\n\n## 1. Rates\n\n${LINES}${FOOT}`, set, (id) => ({ covers: [COVERS[2]!], items: [slices(id, "Tickets", "TicketSales"), ...others(id)] }));
    expect([got.aside, got.wrong, asked(review(got))]).toEqual([[], [], []]);
    expect(got.spec.items[0]!.bands?.used).toBe("slices");
  });
});

describe("Two covers with slices", () => {
  const columns = { ...set, questionPages: set.questionPages.map((page) => ({ ...page, questions: page.questions.map((one) => (one.formName === "Yard" ? { ...one, columns: [...one.columns, { ...one.columns[0]!, formName: "HaySI", text: "Hay" }] } : one)) })) };
  const both = (between: string, foot = FOOT) =>
    readOf(`# Riding School Scheme\n\n## 1. Rates\n\n${LINES}${between}\n\n- Hay first £20,000: £3.00 for each £1,000\n- Hay above that: £1.00 for each £1,000${foot}`, columns, (id) => ({
      covers: [COVERS[0]!, { ...COVERS[0]!, name: "Hay", sumInsured: "Yard_HaySI" }],
      items: [slices(id), slices(id, "Hay", "Yard_HaySI", ["- Hay first", "- Hay above"]), ...others(id)],
    })).spec;
  const reviewed = (spec: ReturnType<typeof both>, edits: RatingEdit[] = []) => asked(reviewRating({ read: withTax(spec), set: columns, edits, settings: RATING_SETTINGS, cases: [], rules: { levels: [7] } }));

  it("have one question in one section, and one answer", () => {
    const spec = both("");
    const [one, ...more] = reviewed(spec);
    expect([more, one?.label, one?.sums]).toEqual([[], "Stables and Hay", spec.items.slice(0, 2).map(({ id }) => id)]);
    expect(reviewed(spec, changeSumOf(spec, [], one!.sums!, "each"))).toEqual([]);
    expect(reviewed(spec, changeSumOf(spec, [], one!.sums!, "total"))).toEqual([]);
  });

  it("have one question each in two sections", () => {
    expect(reviewed(both("\n\n## 2. Hay rates", FOOT.replace("## 2.", "## 3."))).map(({ label }) => label)).toEqual(["Stables", "Hay"]);
  });
});

describe("A person who does not know the answer", () => {
  const UP: [string, string] = ["- Up", "- Above"];
  const bandsText = `${LEAD}\n\n- Up to £20,000: £3.00 for each £1,000\n- Above £20,000: £1.00 for each £1,000`;

  it.each([["the limits", `${LEAD}\n\n${LINES}`, undefined], ["the bands", bandsText, UP]] as const)("can refer each case with the cover for %s", (_, text, starts) => {
    const { spec } = read(text, starts as [string, string] | undefined);
    const found = review({ spec } as ReturnType<typeof read>, leaveOut(spec, [], spec.items[0]!.id));
    expect([found.open.filter(isOtherBlock), found.faults, found.notEqual]).toEqual([[], [], []]);
    expect(found.noPrice).toMatchObject([{ cover: "Stables", state: "refers" }]);
    expect(ratingReferrals(found)).toHaveLength(1);
    expect(found.notBuilt).toContainEqual({ label: "Stables", reason: "You left it out.", item: spec.items[0]!.id });
  });

  it("has no question about the bands or the limits when each band refers", () => {
    for (const [text, starts] of [[bandsText, UP], [`${LEAD}\n\n${LINES}`, undefined]] as const) {
      const { spec } = read(text, starts as [string, string] | undefined);
      const id = spec.items[0]!.id;
      const one = changeResult(spec, [], id, 0, { state: "refer" });
      const both = changeResult(spec, one, id, 1, { state: "refer" });
      const about = (edits: RatingEdit[]) => review({ spec } as ReturnType<typeof read>, edits).open.filter(({ bands, sums }) => bands || sums).length;
      expect([about([]), about(one), about(both)]).toEqual([1, 1, 0]);
    }
  });
});

describe("Leave out the only price of a cover", () => {
  const { spec } = school();
  const idOf = (label: string) => spec.items.find((item) => item.label === label)!.id;
  const left = (...labels: string[]) =>
    reviewRating({ read: withTax(spec), set, edits: labels.reduce<RatingEdit[]>((edits, label) => leaveOut(spec, edits, idOf(label)), []), settings: RATING_SETTINGS, cases: [{ id: "a", label: "", priced: caseOf({ SaddlesYN: "No", TicketsYN: "No" }) }], rules: { levels: [7] } });

  it("refers the case that takes the cover", () => {
    const found = left("Saddles");
    expect([found.faults, found.notEqual, found.noPrice.map(({ cover, state, chosenBy }) => [cover, state, chosenBy])]).toEqual([[], [], [["Saddles", "refers", [{ question: "SaddlesYN", answer: "Yes" }]]]]);
    expect(netsOf(found)).toEqual(["400.00"]);
  });

  it("changes no cover for a loading", () => {
    const found = left("Alarm");
    expect([found.faults, found.noPrice]).toEqual([[], []]);
    expect(found.spec.covers).toHaveLength(3);
  });

  it("gives no fault when each cover is out", () => {
    const found = left("Stables", "Saddles", "Tickets");
    expect(found.faults).toEqual([]);
    expect(found.noPrice.map(({ cover, state }) => [cover, state])).toEqual([["Stables", "refers"], ["Saddles", "refers"], ["Tickets", "refers"]]);
  });
});

// Each rate is on the full sum. For each yard: 2 x 20 x 3 = 120. For the total: 40 x 1 = 40.
describe("The bands of a rate on the full sum of each property", () => {
  const NOTE = "Assist uses the band of each property on its own.";
  const FULL: [string, string] = ["- Up", "- Above"];
  const rows = (end = "") => `- Up to £20,000: £3.00 for each £1,000${end}\n- Above £20,000: £1.00 for each £1,000${end}`;
  const full = (before: string, after: string, title = "1. Rates") => readOf(`# Riding School Scheme\n\n## ${title}\n\n${before}\n\n${rows(" of the full value")}\n\n${after}${FOOT}`, set, (id) => ({ covers: COVERS.slice(0, 1), items: [slices(id, "Stables", "Yard_StableSI", FULL), ...others(id)] }));
  const noteOf = (found: ReturnType<typeof review>) => found.open.filter(({ reason }) => reason === NOTE);

  it.each([
    [LEAD, "The rates are on the total sum insured of all the stables.", undefined],
    [LEAD, "Rates apply to the combined sum insured.", undefined],
    [LEAD, "The bands are for all the stables together.", undefined],
    ["The stables have these rates on the total sum insured.", "", undefined],
    [LEAD, "", "1. Rates on the aggregate value"],
  ])("ask with a block when the section speaks of a total: %s %s %s", (before, after, title) => {
    const got = full(before, after, title);
    expect([got.aside, got.wrong, got.spec.items[0]?.bands?.used]).toEqual([[], [], "full"]);
    const found = review(got);
    const [one, ...more] = asked(found);
    expect([more, one?.blocks, noteOf(found)]).toEqual([[], true, []]);
    expect(one!.reason).toContain("Are these limits for each property, or for the total of all properties? Two properties of £20,000 each give £120.00 for each property, and £40.00 for the total.");
  });

  it("take each answer", () => {
    const { spec } = full(LEAD, "The rates are on the total sum insured of all the stables.");
    const id = spec.items[0]!.id;
    const each = review({ spec } as ReturnType<typeof read>, changeSumOf(spec, [], [id], "each"));
    expect([asked(each), noteOf(each), each.notEqual, netsOf(each)]).toEqual([[], [], [], ["120.00"]]);
    for (const edits of [changeSumOf(spec, [], [id], "total"), leaveOut(spec, [], id)]) {
      const found = review({ spec } as ReturnType<typeof read>, edits);
      expect([asked(found), found.faults, found.noPrice.map(({ cover, state }) => [cover, state])]).toEqual([[], [], [["Stables", "refers"]]]);
    }
  });

  it.each(["", "These rates are for all covers.", "All premiums are before tax.", "We insure all properties in the country."])("give a note and no question for: %s", (after) => {
    const found = review(full(LEAD, after));
    expect([asked(found), noteOf(found).map(({ label, blocks }) => [label, blocks ?? false]), netsOf(found)]).toEqual([[], [["Stables", false]], ["120.00"]]);
  });

  it.each([["The rates are on the total sum insured of all the stables.", 1, 0], ["", 0, 1]] as const)("follow the answer that the rate is on the full sum: %s", (after, questions, notes) => {
    const { spec } = read(`${LEAD}\n\n${rows()}\n\n${after}`, FULL);
    const id = spec.items[0]!.id;
    expect(spec.items[0]!.bands?.used).toBeNull();
    const found = review({ spec } as ReturnType<typeof read>, [{ kind: "bands", item: id, was: null, to: "full" }]);
    expect([asked(found).length, noteOf(found).length, found.notEqual]).toEqual([questions, notes, []]);
  });

  it("give no note for a sum of the policy", () => {
    const got = readOf(`# Riding School Scheme\n\n## 1. Rates\n\n${rows(" of the full sales")}${FOOT}`, set, (id) => ({ covers: [COVERS[2]!], items: [slices(id, "Tickets", "TicketSales", FULL), ...others(id)] }));
    expect([got.spec.items[0]?.bands?.used, noteOf(review(got)), asked(review(got))]).toEqual(["full", [], []]);
  });
});

// The item of a renewal or an adjustment comes in place of the item of a new policy. So its referral is for that type of quote only.
describe.each([["renewal", "Renewal"], ["adjustment", "Adjustment"]] as const)("Slices for one type of quote only: %s", (type, recordType) => {
  const text = `${LEAD}\n\n- First £20,000 of each stable: £3.00 for each £1,000\n- Above that for each stable: £1.00 for each £1,000\n- ${recordType} first £20,000: £2.00 for each £1,000\n- ${recordType} above that: £0.50 for each £1,000`;
  const typed = (id: UnitId) => {
    const item = slices(id, "Stables", "Yard_StableSI", [`- ${recordType} first`, `- ${recordType} above`]);
    return { ...item, appliesTo: type, cells: item.cells.map((cell, index) => ({ ...cell, value: ["2.00", "0.50"][index]! })) };
  };
  const got = readOf(`# Riding School Scheme\n\n## 1. Rates\n\n${text}${FOOT}`, set, (id) => ({ covers: COVERS.slice(0, 1), items: [slices(id), typed(id), ...others(id)] }));
  const own = got.spec.items.find(({ appliesTo }) => appliesTo === type)!;

  it("ask with a block", () => {
    expect([got.aside, got.wrong, asked(review(got)).map(({ sums, blocks }) => [sums, blocks])]).toEqual([[], [], [[[own.id], true]]]);
  });

  it.each([["the refer button", referCover(got.spec, [], own.id)], ["the total", changeSumOf(got.spec, [], [own.id], "total")]] as const)("refer each of these quotes, and no other one, for %s", (_, edits) => {
    const found = review(got, [...edits]);
    expect([asked(found), found.faults, found.notEqual, found.noPrice, netsOf(found)]).toEqual([[], [], [], [], ["120.00"]]);
    const rules = ratingReferrals(found);
    expect(rules.map((rule) => rule.recordType)).toEqual([recordType, recordType]);
    expect(rules.flatMap(({ result }) => result.rules.map(([first]) => [first!.column, first!.operator, first!.testValue]))).toEqual([["StableSI", "Less_Than_Or_Equal_To", "20000"], ["StableSI", "Greater_Than_Or_EqualTo", "20000.01"]]);
  });

  it("refer nothing for each property", () => {
    const found = review(got, changeSumOf(got.spec, [], [own.id], "each"));
    expect([asked(found), ratingReferrals(found)]).toEqual([[], []]);
  });
});

it("asks about the slices of a renewal apart from the slices of a new policy", () => {
  const { spec } = readOf(`# Riding School Scheme\n\n## 1. Rates\n\n${LEAD}\n\n${LINES}\n- Renewal first £20,000: £3.00 for each £1,000\n- Renewal above that: £1.00 for each £1,000${FOOT}`, set, (id) => ({
    covers: COVERS.slice(0, 1),
    items: [slices(id), { ...slices(id, "Stables", "Yard_StableSI", ["- Renewal first", "- Renewal above"]), appliesTo: "renewal" as const }, ...others(id)],
  }));
  const [first, second] = spec.items;
  const about = (edits: RatingEdit[]) => asked(review({ spec } as ReturnType<typeof read>, edits)).map(({ sums }) => sums);
  expect(about([])).toEqual([[first!.id], [second!.id]]);
  // With no price for a new policy, each type of quote refers.
  expect(about(referCover(spec, [], first!.id))).toEqual([]);
});

// The button says that each case with the cover refers. So no other price of the cover can stay, because the case then has a price that is too low.
describe("A cover with a second price", () => {
  const { spec: one } = read(`${LEAD}\n\n${LINES}\n\n- Each stable policy also has £45`);
  const bands = one.items[0]!;
  const plain = { target: bands.target, factors: [], source: bands.source };
  const seconds = {
    "a fixed charge": { ...plain, id: "charge", label: "Stable charge", basis: "fixed" as const, cells: [{ label: "Stable charge", when: [], state: "built" as const, value: "45" }] },
    "a rate for a second sum": { ...plain, id: "second", label: "Stable contents", basis: "per-1000" as const, factors: [{ question: "TicketSales", kind: "range" as const }], cells: [{ label: "Contents", when: [{ kind: "range" as const, to: "50000" }], state: "built" as const, value: "2" }] },
  };
  const withSecond = (name: keyof typeof seconds) => ({ spec: { ...one, items: [...one.items, seconds[name]] } }) as ReturnType<typeof read>;
  const names = ["a fixed charge", "a rate for a second sum"] as const;

  it.each(names.flatMap((name) => [[name, "the refer button"], [name, "the total"]] as const))("refers each case with the cover, with %s, for %s", (name, button) => {
    const got = withSecond(name);
    const edits = button === "the total" ? changeSumOf(got.spec, [], [bands.id], "total") : referCover(got.spec, [], bands.id);
    const found = review(got, edits);
    expect(found.noPrice).toMatchObject([{ cover: "Stables", state: "refers" }]);
    expect(ratingReferrals(found)).toHaveLength(1);
    expect(found.spec.items.filter(({ target }) => target.kind === "cover")).toEqual([]);
    expect(found.notBuilt.map(({ label }) => label)).toEqual(expect.arrayContaining([bands.label, seconds[name].label]));
    expect(found.examples[0]!.now).toMatchObject({ kind: "none", text: "Refers, no price.", reasons: ["Stables has no price."] });
    // "Put Stables back" takes the one change away.
    expect(edits).toHaveLength(1);
    expect(review(got, undoEdit(edits, placeOf(edits[0]!))).noPrice).toEqual([]);
  });

  it.each(names)("keeps the other price when the person leaves out one item only, with %s", (name) => {
    const got = withSecond(name);
    const found = review(got, leaveOut(got.spec, [], bands.id));
    expect([found.noPrice, found.spec.items.some(({ id }) => id === seconds[name].id)]).toEqual([[], true]);
  });

  it("refers each renewal, also with a second price for a renewal", () => {
    const got = { spec: { ...one, items: [...one.items, ...[bands, seconds["a rate for a second sum"]].map((item) => structuredClone({ ...item, id: `renewal-${item.id}`, appliesTo: "renewal" as const }))] } };
    const edits = referCover(got.spec, [], `renewal-${bands.id}`);
    const { spec } = review(got as ReturnType<typeof read>, edits);
    expect(spec.items.filter(({ target }) => target.kind === "cover").map(({ appliesTo, cells }) => [appliesTo, cells.every(({ state }) => state === "refer")])).toEqual([[undefined, false], ["renewal", true], ["renewal", true]]);
  });
});

describe("The example price of a case with a cover that refers", () => {
  const { spec } = school();
  const saddles = spec.items.find(({ label }) => label === "Saddles")!.id;
  const priceOf = (answer: string, settings = RATING_SETTINGS) => {
    const found = reviewRating({ read: withTax(spec), set, edits: referCover(spec, [], saddles), settings, cases: [{ id: "a", label: "", priced: caseOf({ SaddlesYN: answer, TicketsYN: "No" }) }], rules: { levels: [7] } });
    const { kind, text } = found.examples[0]!.now;
    return [kind, text];
  };

  it("says that the case refers, only when the case has the cover and a rule refers it", () => {
    expect(priceOf("Yes")).toEqual(["part", "Refers. The price leaves out a part of the case."]);
    expect(priceOf("No")).toEqual(["price", null]);
    expect(priceOf("Yes", { ...RATING_SETTINGS, pricedWithout: ["Saddles"] })).toEqual(["price", null]);
  });
});
