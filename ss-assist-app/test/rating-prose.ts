import { newSchemeSet } from "../src/domain/build/new-scheme-set";
import type { GivenCover, GivenItem } from "../src/domain/build/ratings/reply";
import type { QuestionSet } from "../src/domain/question-set/types";
import { column, question } from "./question-set-builder";
import { list, readOf, workshopSet, yesNo } from "./rating-fixed";
import { answers, anyAnswer, givenCell, givenItem, type UnitId } from "./rating-read";

// A made-up scheme for kennels, with all its prices in two paragraphs, and with its rate table in another file (slice 12 Part B Task 24).

export const KENNEL_FIRST = [
  "Here is the money part.",
  "The tables come in another file, but this is the idea of it.",
  "The boarding price comes from the size of the kennel and the breed group.",
  "Each walker adds a charge that depends on age.",
  "Please let the page find the age from the birthday, so nobody has to type it.",
  "A walker with a second job costs another £45.",
  "Grooming cover is a flat £60.",
  "A fence takes 4% off and a camera takes off another 4%.",
  "An excess of £100 takes 2% off, and £200 takes 5% off.",
  "We add 12% for a kennel near a river.",
];
export const KENNEL_SECOND = ["Feed cover is charged at £2.10 for every £100 of the feed.", "The smallest premium of a policy is £200.", "Transport cover is a flat £75."];
const textOf = (first: readonly string[], second: readonly string[]) => `# Kennel Scheme\n\n## 1. Charges\n\n${first.join(" ")}\n\n${second.join(" ")}\n`;

export function kennelSet(): QuestionSet {
  const set = newSchemeSet();
  const [page, ...rest] = set.questionPages;
  const walkers = question("Walkers", "MultiPage", [{ ...column("Birthday", "DatePicker"), text: "Birthday" }, { ...column("SecondJobYN", "YesNo"), text: "Second job", options: [] }]);
  const own = [yesNo("LicensedYN", "Licensed by the council"), list("KennelSize", "Small", "Large"), list("BreedGroup", "Toy", "Working"), yesNo("GroomingYN"), yesNo("FeedYN"), yesNo("TransportYN"), yesNo("FenceYN", "Fence"), yesNo("CameraYN", "Camera"), list("Excess", "Nil", "£100", "£200")];
  return { ...set, questionPages: [{ ...page!, questions: [...own.map((one) => ({ ...one, required: true })), { ...walkers, text: "Walkers", charges: [], modifiers: [] }] }, ...rest] };
}

const cover = (name: string, by: string | null): GivenCover => ({ name, sumInsured: null, chosenBy: by === null ? null : { question: by, answer: "Yes" } });
const OPEN = { result: "not-decided" as const, reason: "The tables come in another file." };

function kennelReply(id: UnitId, start: string) {
  const [first, second] = [id(start), id("Feed cover")];
  const flat = (label: string, name: string, cells: GivenItem["cells"], more: Partial<GivenItem> = {}) => givenItem(label, "flat-premium", cells, { target: "cover", cover: name, ...more });
  const takesOff = (label: string, form: string) =>
    givenItem(label, "loading", [givenCell(first, label, "4", [answers("Yes")], { isDiscount: true }), givenCell(first, `No ${label.toLowerCase()}`, null, [answers("No")], { result: "no-change" })], { factors: [{ question: form, fact: label }] });
  return {
    covers: [cover("Boarding", null), cover("Walkers", null), cover("Grooming", "GroomingYN"), cover("Feed", "FeedYN"), cover("Transport", "TransportYN")],
    items: [
      flat("Boarding price", "Boarding", [givenCell(first, "Boarding price", null, [anyAnswer, anyAnswer], OPEN)], { factors: [{ question: "KennelSize", fact: "The size of the kennel" }, { question: "BreedGroup", fact: "The breed group" }] }),
      flat("Charge for each walker", "Walkers", [givenCell(first, "Charge for each walker", null, [anyAnswer, anyAnswer], OPEN)], { factors: [{ question: null, fact: "The age of the walker, which the page finds from the birthday and no question asks" }, { question: "Walkers_SecondJobYN", fact: "A second job" }] }),
      flat("Walker with a second job", "Walkers", [givenCell(first, "Second job", "45", [answers("Yes")])], { factors: [{ question: "Walkers_SecondJobYN", fact: "A second job" }] }),
      flat("Grooming", "Grooming", [givenCell(first, "Grooming", "60")]),
      takesOff("Fence", "FenceYN"),
      takesOff("Camera", "CameraYN"),
      givenItem("Excess", "loading", [givenCell(first, "Nil", null, [answers("Nil")], { result: "no-change" }), givenCell(first, "£100", "2", [answers("£100")], { isDiscount: true }), givenCell(first, "£200", "5", [answers("£200")], { isDiscount: true })], { factors: [{ question: "Excess", fact: "The excess" }] }),
      givenItem("Feed", "rate-per-1000", [givenCell(second, "Feed", "2.10")], { target: "cover", cover: "Feed" }),
      givenItem("Smallest premium", "minimum", [givenCell(second, "Smallest premium", "200")]),
      flat("Transport", "Transport", [givenCell(second, "Transport", "75")]),
    ],
  };
}

type Reply = ReturnType<typeof kennelReply>;
// first and second: other sentences for the two paragraphs. change: another reply.
export const kennel = ({ first = KENNEL_FIRST, second = KENNEL_SECOND, change = (reply) => reply }: { first?: readonly string[]; second?: readonly string[]; change?: (reply: Reply) => Reply } = {}, set = kennelSet()) =>
  readOf(textOf(first, second), set, (id) => change(kennelReply(id, first[0]!)));

// A made-up scheme for weddings in one paragraph. The hand price of the full case is 10 x 10.00 + 5 x 20.00 = 200, plus 25% = 250, plus 70 + 15 = 335.00.
const WEDDING = {
  marquee: "The marquee is £10.00 for each £1,000 of its value.",
  gifts: "The gifts are £20.00 for each £1,000 of their value.",
  guest: "Guest injury is a flat £70.",
  keys: "Key loss is a flat £15.",
  losses: "Previous claims add a 25% loading.",
  minimum: "The minimum premium is £50.",
  fee: "The fee is £20.",
  commission: "Commission is 30% of the premium.",
};
export const WEDDING_CASE = { answers: { GuestYN: "Yes", KeysYN: "Yes", ClaimsYN: "Yes" }, properties: [{ MP_BuildingSI: "10000", MP_ToolsSI: "5000", MP_GlassYN: "No", MP_TransitYN: "No" }] };

export function weddingSet(): QuestionSet {
  const set = workshopSet();
  const [page, ...rest] = set.questionPages;
  return { ...set, questionPages: [{ ...page!, questions: [...page!.questions, yesNo("GuestYN"), yesNo("KeysYN")] }, ...rest] };
}

// extra: more sentences at the end of the paragraph. apart: a paragraph of its own for each of them.
export function wedding({ lines = {}, extra = [], apart = [] }: { lines?: Partial<typeof WEDDING>; extra?: readonly string[]; apart?: readonly string[] } = {}) {
  const all = [...Object.values({ ...WEDDING, ...lines }), ...extra];
  return readOf(`# Wedding Scheme\n\n## 1. Premiums\n\n${all.join(" ")}\n${apart.map((one) => `\n${one}\n`).join("")}`, weddingSet(), (id) => {
    const unit = id(all[0]!);
    const priced = (name: string, basis: GivenItem["basis"], value: string) => givenItem(name, basis, [givenCell(unit, name, value)], { target: "cover", cover: name });
    return {
      covers: [{ ...cover("Marquee", null), sumInsured: "MP_BuildingSI" }, { ...cover("Gifts", null), sumInsured: "MP_ToolsSI" }, cover("Guest injury", "GuestYN"), cover("Key loss", "KeysYN")],
      items: [
        priced("Marquee", "rate-per-1000", "10.00"),
        priced("Gifts", "rate-per-1000", "20.00"),
        priced("Guest injury", "flat-premium", "70"),
        priced("Key loss", "flat-premium", "15"),
        givenItem("Previous claims", "loading", [givenCell(unit, "Claims", "25", [answers("Yes")]), givenCell(unit, "None", null, [answers("No")], { result: "no-change" })], { factors: [{ question: "ClaimsYN", fact: "Claims" }] }),
        givenItem("Minimum", "minimum", [givenCell(unit, "Minimum", "50")]),
        givenItem("Fee", "fee", [givenCell(unit, "Fee", "20")]),
        givenItem("Commission", "commission", [givenCell(unit, "Commission", "30")]),
      ],
    };
  });
}
