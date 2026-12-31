import { newSchemeSet } from "../src/domain/build/new-scheme-set";
import type { PriceCase } from "../src/domain/build/ratings/case";
import { changeResult } from "../src/domain/build/ratings/edits";
import type { GivenCover, GivenItem } from "../src/domain/build/ratings/reply";
import { reviewRating, withTax } from "../src/domain/build/ratings/review";
import { RATING_SETTINGS, type RatingSettings } from "../src/domain/build/ratings/settings";
import type { SpecReferrals } from "../src/domain/build/rules/no-price-rules";
import type { QuestionSet } from "../src/domain/question-set/types";
import { column, question } from "./question-set-builder";
import { list, readOf, yesNo } from "./rating-fixed";
import { answers, givenCell, givenItem, type UnitId } from "./rating-read";

// A made-up scheme for riding schools, with a sum insured of each yard and sums insured of the policy (slice 12 Part B Task 24).

export const TEXT = (tickets = "- Ticket income: £3.00 for each £1,000 of the ticket sales") =>
  `# Riding School Scheme\n\n## 1. Rates\n\n- The stables: £2.00 for each £1,000 of the value\n- Saddles: 0.50% of the value of the saddles\n${tickets}\n\n## 2. Premiums\n\n- Previous claims: 10% loading\n- A fitted alarm: 5% discount\n- The smallest premium of a policy is £100\n- A policy has a fee of £30\n- Commission is 20% of the premium\n`;

export function schoolSet(): QuestionSet {
  const set = newSchemeSet();
  const [first, ...rest] = set.questionPages;
  const yards = question("Yard", "MultiPage", [{ ...column("StableSI", "Money"), text: "Stables" }, { ...column("Alarm", "DropDown"), text: "Alarm", options: ["None", "Fitted"].map((value) => ({ key: value, value })) }]);
  const own = [yesNo("SaddlesYN"), question("SaddleValue", "Money"), yesNo("TicketsYN"), question("TicketSales", "Money"), yesNo("ClaimsYN", "Previous claims"), list("Discipline", "Dressage", "Jumping"), { ...question("Horses", "Number"), text: "Number of horses" }];
  return { ...set, questionPages: [{ ...first!, questions: [{ ...yards, charges: [], modifiers: [] }, ...own] }, ...rest] };
}
export const set = schoolSet();

export const cover = (name: string, sumInsured: string | null, by: string | null): GivenCover => ({ name, sumInsured, chosenBy: by === null ? null : { question: by, answer: "Yes" } });
export const COVERS = [cover("Stables", "Yard_StableSI", null), cover("Saddles", "SaddleValue", "SaddlesYN"), cover("Tickets", "TicketSales", "TicketsYN")];
export const rate = (name: string, basis: GivenItem["basis"], unit: string, value: string, more: Partial<GivenItem> = {}) => givenItem(name, basis, [givenCell(unit, name, value)], { target: "cover", cover: name, ...more });
export const saddles = (id: UnitId) => rate("Saddles", "percent-of-sum-insured", id("- Saddles"), "0.50");
export const itemsOf = (id: UnitId, hasTickets = true): GivenItem[] => [
  rate("Stables", "rate-per-1000", id("- The stables"), "2.00"),
  saddles(id),
  ...(hasTickets ? [rate("Tickets", "rate-per-1000", id("- Ticket"), "3.00")] : []),
  givenItem("Previous claims", "loading", [givenCell(id("- Previous"), "Claims", "10", [answers("Yes")]), givenCell(id("- Previous"), "None", null, [answers("No")], { result: "no-change" })], { factors: [{ question: "ClaimsYN", fact: "Claims" }] }),
  givenItem("Alarm", "loading", [givenCell(id("- A fitted"), "Fitted", "5", [answers("Fitted")], { isDiscount: true }), givenCell(id("- A fitted"), "None", null, [answers("None")], { result: "no-change" })], { factors: [{ question: "Yard_Alarm", fact: "The alarm" }] }),
  givenItem("Smallest premium", "minimum", [givenCell(id("- The smallest"), "Smallest premium", "100")]),
  givenItem("Policy fee", "fee", [givenCell(id("- A policy"), "Policy fee", "30")]),
  givenItem("Commission", "commission", [givenCell(id("- Commission"), "Commission", "20")]),
];
export const school = (change: (items: GivenItem[], id: UnitId) => GivenItem[] = (items) => items, tickets?: string, covers = COVERS, own = set, rewrite: (text: string) => string = (text) => text) => readOf(rewrite(TEXT(tickets)), own, (id) => ({ covers, items: change(itemsOf(id, tickets?.startsWith("- Ticket") ?? true), id) }));

export const caseOf = (own: Record<string, string> = {}, yards = [{ Yard_StableSI: "200000", Yard_Alarm: "None" }]): PriceCase => ({
  answers: { SaddlesYN: "Yes", SaddleValue: "8000", TicketsYN: "Yes", TicketSales: "30000", ClaimsYN: "No", Discipline: "Jumping", Horses: "4", ...own },
  properties: yards,
});
export function review(cases: PriceCase[], { spec }: Pick<ReturnType<typeof school>, "spec"> = school(), settings: RatingSettings = RATING_SETTINGS, own = set, rules: SpecReferrals = {}) {
  const read = withTax(spec);
  return reviewRating({ read, set: own, edits: changeResult(read, [], "ipt", 0, { state: "built", value: "12" }), settings, cases: cases.map((priced, index) => ({ id: `case-${index}`, label: "", priced })), rules: { levels: [7], ...rules } });
}
export const netsOf = (found: ReturnType<typeof review>) => found.examples.map(({ now }) => ("amounts" in now ? now.amounts.net : now.text));
