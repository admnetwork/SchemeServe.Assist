import { describe, expect, it } from "vitest";
import { garage, garageReply, garageSet, yesNo } from "../../../../test/rating-fixed";
import { answers } from "../../../../test/rating-read";
import { exampleCases } from "./example-cases";
import { reviewRating, withTax } from "./review";
import { RATING_SETTINGS } from "./settings";

// One rate for the normal case, and another case with no number (slice 12 Part B Task 24). The scheme is made up.

const set = garageSet(yesNo("DealYN", "Is there a special deal?"));
type Reply = ReturnType<typeof garageReply>;
type Item = Reply["items"][number];
const LINES = { "- Commission": "- Commission is 20% of the premium unless a deal applies", "- A policy": "- A policy has a fee of £30 unless a deal applies", "- The smallest": "- The smallest premium of a policy is £100 unless a deal applies", "- A renewal": "- A renewal has an uplift of 5% unless a deal applies", "- Breakdown": "- Breakdown costs £48 for the policy unless a deal applies" };
const open = { result: "not-decided" as const, reason: "The specification does not give the number." };
// The item with its number for "No", and no number for "Yes".
const normal = (item: Item, question: string | null = "DealYN", yes: object = open): Item => {
  const [cell] = item.cells;
  return { ...item, factors: [{ question, fact: "A deal applies" }], cells: [{ ...cell!, label: "No deal", when: [answers("No")] }, { ...cell!, label: "A deal applies", value: null, when: [answers("Yes")], ...yes }] };
};
const withItem = (label: string, change: (item: Item) => Item, lines: Record<string, string> = LINES) => {
  const start = { Commission: "- Commission", "Policy fee": "- A policy", "Smallest premium": "- The smallest", "Renewal uplift": "- A renewal", Breakdown: "- Breakdown" }[label]!;
  return garage(set, null, start in lines ? { [start]: lines[start as keyof typeof lines]! } : {}, (reply) => ({ ...reply, items: reply.items.map((item) => (item.label === label ? change(item) : item)) }));
};
const review = ({ spec }: ReturnType<typeof garage>) => reviewRating({ read: withTax(spec), set, edits: [], settings: RATING_SETTINGS, cases: exampleCases(withTax(spec), set), rules: { levels: [7] } });
const valuesOf = ({ spec }: ReturnType<typeof garage>, label: string) => spec.items.find((item) => item.label === label)?.cells.map((cell) => (cell.state === "built" ? cell.value : cell.state));

describe("A commission with a normal rate and another case with no rate", () => {
  const read = withItem("Commission", (item) => normal(item));

  it("has the normal rate for each case, and a question that does not block", () => {
    expect(valuesOf(read, "Commission")).toEqual(["20"]);
    expect(read.spec.notBuilt?.filter(({ label }) => label === "Commission") ?? []).toEqual([]);
    const own = review(read).open.filter(({ label, texts }) => label === "Commission" || texts?.some((one) => one.label === "Commission"));
    expect(own).toHaveLength(1);
    expect(own[0]!.blocks).toBeUndefined();
    expect(own[0]!.reason).toContain("Commission is 20% of the premium unless a deal applies");
    expect(own[0]!.reason).toContain('no number for "A deal applies"');
    expect(own[0]!.reason).toContain("by hand");
  });

  it("changes no price of the client, and shows its amount", () => {
    const amounts = (one: typeof read) => review(one).examples.map(({ now }) => ("amounts" in now ? now.amounts : undefined));
    const without = withItem("Commission", (item) => ({ ...item, cells: item.cells.map((cell) => ({ ...cell, ...open, value: null })) }), {});
    const [own, none] = [amounts(read), amounts({ ...without, spec: { ...without.spec, items: without.spec.items.filter(({ label }) => label !== "Commission") } })];
    expect(own.length).toBeGreaterThan(0);
    expect(own.map((one) => one?.total)).toEqual(none.map((one) => one?.total));
    own.forEach((one) => expect(Number(one!.insurerCommission)).toBeCloseTo(Number(one!.net) * 0.2, 1));
    expect(none.every((one) => Number(one!.insurerCommission) === 0)).toBe(true);
  });

  it("wins over an item of another part that has no number, in each order", () => {
    const empty = (item: Item): Item => ({ ...item, cells: [{ ...item.cells[0]!, ...open, value: null, reason: "The specification does not give the commission percentage." }] });
    for (const isFirst of [true, false]) {
      const both = garage(set, null, { "- Commission": LINES["- Commission"] }, (reply) => ({ ...reply, items: reply.items.flatMap((item) => (item.label !== "Commission" ? [item] : isFirst ? [empty(item), normal(item)] : [normal(item), empty(item)])) }));
      expect(valuesOf(both, "Commission")).toEqual(["20"]);
      expect(JSON.stringify([both.spec.notBuilt ?? [], review(both).open])).not.toContain("does not give the commission");
    }
  });
});

describe("Two rates that depend on an answer", () => {
  const two = (item: Item): Item => normal(item, "DealYN", { result: "number", value: "15", reason: null });
  const text = "- Commission is 20% of the premium, or 15% when a deal applies";

  it("are not built, with each rate and its text", () => {
    const { spec } = withItem("Commission", two, { "- Commission": text });
    expect(spec.items.some(({ basis }) => basis === "commission")).toBe(false);
    const [line] = spec.notBuilt!.filter(({ label }) => label === "Commission");
    expect(line!.reason).toBe(`Assist cannot build a commission that depends on an answer yet. The specification gives 20% for "No deal" and 15% for "A deal applies": "${text.slice(2)}".`);
  });

  it("are never the text that the specification gives no number", () => {
    const read = garage(set, null, { "- Commission": text }, (reply) => ({ ...reply, items: reply.items.flatMap((item) => (item.label !== "Commission" ? [item] : [two(item), { ...item, cells: [{ ...item.cells[0]!, ...open, value: null }] }])) }));
    expect(read.spec.items.some(({ basis }) => basis === "commission")).toBe(false);
    expect(JSON.stringify(read.spec.notBuilt)).not.toContain("does not give");
  });
});

describe("The other items with a normal rate", () => {
  it.each([
    ["Policy fee", "30", "DealYN"],
    ["Policy fee", "30", null],
    ["Smallest premium", "100", "DealYN"],
    ["Renewal uplift", "5", null],
    ["Breakdown", "48", null],
  ])("keep it, and the list of the unused words names the other case: %s", (label, value, question) => {
    const read = withItem(label, (item) => normal(item, question));
    expect(valuesOf(read, label)).toEqual([value]);
    expect(read.spec.notBuilt?.filter((one) => one.label === label) ?? []).toEqual([]);
    const texts = review(read).open.filter(({ blocks }) => blocks).flatMap(({ texts: all }) => all ?? []).filter((one) => one.label === label);
    expect(texts).toHaveLength(1);
    expect(texts[0]!.note).toContain('no number for "A deal applies"');
  });

  it("keep it for a fee that refers in the other case, and say so", () => {
    const read = withItem("Policy fee", (item) => normal(item, "DealYN", { result: "refer" }));
    expect(valuesOf(read, "Policy fee")).toEqual(["30"]);
    expect(review(read).open.flatMap(({ texts }) => texts ?? [])[0]!.note).toContain("refers");
  });

  // A fixed price has a price or a referral for each answer, so the other case refers.
  it("keep the price of a cover for its answer, and refer the other answer", () => {
    const [first, second] = valuesOf(withItem("Breakdown", (item) => normal(item)), "Breakdown")!;
    expect([first, second]).toEqual(["48", "refer"]);
  });

  it("do not take the number of a special case as the normal one", () => {
    const special = (item: Item): Item => ({ ...normal(item), cells: [{ ...item.cells[0]!, label: "A charity", when: [answers("Yes")] }, { ...item.cells[0]!, label: "Others", when: [answers("No")], ...open, value: null }] });
    const { spec } = withItem("Policy fee", special, { "- A policy": "- A policy of a charity has a fee of £30, otherwise the fee is to be agreed" });
    expect(spec.items.some(({ basis }) => basis === "fee")).toBe(false);
    expect(spec.notBuilt!.find(({ label }) => label === "Policy fee")!.reason).toContain('£30 for "A charity" and no number for "Others"');
  });

  it("do not take a case with nothing to pay as a case with no number", () => {
    const { spec } = withItem("Policy fee", (item) => normal(item, "DealYN", { result: "no-change" }));
    expect(spec.items.some(({ basis }) => basis === "fee")).toBe(false);
  });
});

// The model gives the other text as an item of its own, with no number.
describe("An item for another case with no number", () => {
  const START = { "Policy fee": "- A policy", Commission: "- Commission", "Renewal uplift": "- A renewal", "Smallest premium": "- The smallest", Breakdown: "- Breakdown" } as const;
  const PLAIN = { "Policy fee": "- A policy has a fee of £30", Commission: "- Commission is 20% of the premium", "Renewal uplift": "- A renewal has an uplift of 5%", "Smallest premium": "- The smallest premium of a policy is £100", Breakdown: "- Breakdown costs £48 for the policy" } as const;
  type Label = keyof typeof START;
  const withOther = (label: Label, text: string, isFirst: boolean, result: "not-decided" | "refer") =>
    garage(set, null, { [START[label]]: isFirst ? `- ${text}\n${PLAIN[label]}` : `${PLAIN[label]}\n- ${text}` }, (reply, id) => ({
      ...reply,
      items: reply.items.flatMap((item) => {
        if (item.label !== label) return [item];
        const other: Item = { ...item, label: "Other", cells: [{ ...item.cells[0]!, unitId: id(`- ${text}`), label: "Other", result, value: null, reason: result === "refer" ? null : open.reason }] };
        return isFirst ? [other, item] : [item, other];
      }),
    }));
  const linesOf = (read: ReturnType<typeof garage>, label: string) => review(read).open.flatMap((one) => (one.label === label ? [one.reason] : (one.texts ?? []).filter((text) => text.label === label).map(({ note = "" }) => note)));

  it.each([
    ["Policy fee", "The fee for a taxi firm is to be agreed", "£30"],
    ["Commission", "The commission for a taxi firm is to be agreed", "20%"],
    ["Renewal uplift", "The uplift for a taxi firm is to be agreed", "5%"],
    ["Smallest premium", "The minimum for a taxi firm is to be agreed", "£100"],
    ["Breakdown", "The breakdown premium for a taxi firm is to be agreed", "£48"],
  ] as const)("goes with the number, in each order: %s", (label, text, value) => {
    for (const isFirst of [true, false]) {
      for (const result of ["not-decided", "refer"] as const) {
        const read = withOther(label, text, isFirst, result);
        expect(valuesOf(read, label)).toEqual([value.replace(/[£%]/, "")]);
        const lines = linesOf(read, label);
        expect(lines).toHaveLength(1);
        expect(lines[0]).toContain(`The rating uses ${value} for each case.`);
        expect(lines[0]).toContain(`"${text}"`);
        expect(lines[0]!.includes("no rule")).toBe(result === "refer");
      }
    }
  });

  const NAMES = { "Policy fee": "fee", Commission: "commission", "Renewal uplift": "uplift", "Smallest premium": "minimum" } as const;
  const CASES = ["for policies of £1,000,000", "for each additional insured", "with optional cover"];
  it.each((Object.keys(NAMES) as (keyof typeof NAMES)[]).flatMap((label) => CASES.map((words) => [label, `The ${NAMES[label]} ${words} is to be agreed`] as const)))("keeps a text with a number or a general word: %s, %s", (label, text) => {
    for (const isFirst of [true, false]) {
      const read = withOther(label, text, isFirst, "not-decided");
      expect(valuesOf(read, label)).toHaveLength(1);
      const lines = linesOf(read, label);
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain(`"${text}"`);
    }
  });

  it("keeps a text that says that nothing is due", () => expect(linesOf(withOther("Policy fee", "No policy fee", false, "not-decided"), "Policy fee")).toHaveLength(1));

  it.each(["Flat fee", "The policy fee is to be confirmed", "The policy fee is to be agreed", "The specification gives no number for the policy fee yet"])("goes when it says nothing more: %s", (text) => {
    for (const isFirst of [true, false]) {
      const read = withOther("Policy fee", text, isFirst, "not-decided");
      expect(valuesOf(read, "Policy fee")).toEqual(["30"]);
      expect(linesOf(read, "Policy fee")).toEqual([]);
    }
  });

  it("does not go with another loading", () => {
    const read = garage(set, null, { "- Previous": "- Previous claims: 10% loading\n- Special deal: the loading is to be agreed" }, (reply, id) => ({ ...reply, items: reply.items.flatMap((item) => (item.label !== "Previous claims" ? [item] : [item, { ...item, label: "Special deal", factors: [{ question: "DealYN", fact: "Deal" }], cells: ["Yes", "No"].map((answer) => ({ ...item.cells[0]!, unitId: id("- Special"), label: answer, when: [answers(answer)], ...open, value: null })) }])) }));
    expect(valuesOf(read, "Special deal")).toEqual(["refer", "refer"]);
  });

  it("has a line of its own beside two rates that are not built", () => {
    const text = "The commission for a taxi firm is to be agreed";
    const read = garage(set, null, { "- Commission": `- Commission is 20% of the premium, or 15% when a deal applies\n- ${text}` }, (reply, id) => ({ ...reply, items: reply.items.flatMap((item) => (item.label !== "Commission" ? [item] : [normal(item, "DealYN", { result: "number", value: "15", reason: null }), { ...item, cells: [{ ...item.cells[0]!, unitId: id(`- ${text}`), ...open, value: null }] }])) }));
    expect(read.spec.notBuilt!.filter(({ label }) => label === "Commission").map(({ source }) => source)).toContain(`- ${text}`);
  });
});

describe("The words about the number that the rating uses", () => {
  it("name the number and the case that has it", () => {
    const special = withItem("Commission", (item) => ({ ...normal(item), cells: normal(item).cells.map((cell, index) => ({ ...cell, label: index === 0 ? "Special" : "Others" })) }));
    expect(review(special).open.find(({ label }) => label === "Commission")!.reason).toContain('The rating uses 20% (given for "Special") for each case.');
    const fee = withItem("Policy fee", (item) => normal(item));
    expect(review(fee).open.flatMap(({ texts }) => texts ?? [])[0]!.note).toContain('The rating uses £30 (given for "No deal") for each case.');
  });
});
