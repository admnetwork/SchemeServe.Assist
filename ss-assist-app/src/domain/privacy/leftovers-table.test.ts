import { describe, expect, it } from "vitest";
import { cleanDocument } from "./clean-file";
import { findPersonal, type ModelItem } from "./find";
import { findLeftovers } from "./leftovers";
import { cleanCopy, readSource, reviewValues } from "./replace";

// Texts that a search of the clean copy must find, and normal texts that it must leave (slice 13 Task 43). Each value is
// made up. The first line of each document has the values, and code replaces them. The second line has the text.

const FIRST = "Asha Patel, John Smith, Gwen Jones, Jane Penworth, Rose Baker, Sam Ashe-Quill, Li Wen. Tel 01632 960789, account number 12345678, card 4111 1111 1111 1111, dob 03/05/1980, mail kofi@quillby.example.";
const NAMES = ["Asha Patel", "John Smith", "Gwen Jones", "Jane Penworth", "Rose Baker", "Sam Ashe-Quill", "Li Wen"];

function search(second: string) {
  const text = `${FIRST}\n${second}`;
  const items = NAMES.map((quote): ModelItem => ({ kind: "Person", quote }));
  const source = readSource(text, false);
  const values = reviewValues(findPersonal(text, items).values, text);
  const copy = cleanCopy(source, values, new Map(), 7);
  return findLeftovers(source, copy, cleanDocument(copy.text), values, new Map()).filter(({ line }) => line === 2);
}

describe("the texts that the search finds", () => {
  it.each<[string, "value" | "word"]>([
    // Plurals and joined forms of a short name.
    ["the Patels", "value"],
    ["the PATELS", "value"],
    ["Patel's shop", "value"],
    ["the Patels' shop", "value"],
    ["the Smiths", "word"],
    ["the Joneses", "value"],
    ["Patel2", "value"],
    ["2patel", "value"],
    ["Patel_2", "value"],
    ["patel_2026_final", "value"],
    ["MrSmith", "word"],
    ["mrssmith", "word"],
    ["MrsPatel", "value"],
    ["AshaP", "value"],
    ["johnPatel", "value"],
    ["Ashas", "value"],
    ["the Bakers", "word"],
    ["the roses", "word"],
    ["Quills", "value"],
    ["MsWen", "word"],
    ["Penworths", "value"],
    ["Penworthshire", "value"],
    // A last name with an initial, in each letter case.
    ["APATEL", "word"],
    ["apatel", "word"],
    ["Ask APatel now", "word"],
    ["PATELA", "word"],
    ["patela2", "word"],
    ["PATELJ", "word"],
    ["RSMITH", "word"],
    ["KWEN", "word"],
    ["SMITHR", "word"],
    // It can also be "Smith Y", so the person decides.
    ["THE SMITHY", "word"],
    ["JPatel", "word"],
    ["the TPatels", "word"],
    ["JBaker", "word"],
    ["JPenworth", "value"],
    ["gpenworth", "value"],
    ["jsmith", "word"],
    ["JSMITH", "word"],
    ["SmithJ", "word"],
    ["RBaker", "word"],
    ["gjones", "word"],
    ["LWen", "word"],
    ["lwen", "word"],
    // Marks and tags inside a name.
    ["Pa[tel](link)", "value"],
    ["P a t e l", "value"],
    ["J**ane** left", "value"],
    ["Ja__ne__ left", "value"],
    ["J*an*e left", "value"],
    ["J<b>ane</b> left", "value"],
    ["Pa<span class='x'>tel</span>", "value"],
    ["Pat\\el", "value"],
    ["Pa`tel`", "value"],
    ["- Pa**tel**", "value"],
    ["| x | Pa**tel** |", "value"],
    ["P.a.t.e.l", "value"],
    // Parts of numbers.
    ["Call 960789", "word"],
    ["Call ext 0789", "word"],
    ["Call 60789 now", "word"],
    ["Account ending 5678", "word"],
    ["Account ****5678", "word"],
    ["ending 345678", "word"],
    ["card ending 1111", "word"],
    // Initials.
    ["Signed J.P.", "word"],
    ["Signed J. P.", "word"],
    ["Signed J P", "word"],
    ["Signed JP", "word"],
    ["Signed A.P. today", "word"],
    ["Signed SAQ", "word"],
    ["Signed SQ", "word"],
    // A date of birth in words, or with no year.
    ["The third of May 1980", "word"],
    ["third May nineteen eighty", "word"],
    ["May the third", "word"],
    ["on 3rd May", "word"],
    ["birthday 03/05", "word"],
    ["birthday 3 May", "word"],
    // The parts of an email.
    ["ask Kofi", "value"],
    ["ask Quillby", "value"],
  ])("finds %s", (text, sign) => {
    const found = search(text);
    expect(found.length).toBeGreaterThan(0);
    expect(found.every(({ inNew }) => !inNew)).toBe(true);
    expect(found.some(({ isWord }) => isWord === (sign === "word"))).toBe(true);
  });
});

describe("the normal texts that the search leaves", () => {
  it.each([
    "The roof is slate and the walls are brick.",
    "The buildings sum insured is £640,000.",
    "The sum is £5,678 and £1111.",
    "The rate is 0.5678 and 1.1111.",
    "The reference is 9601111789.",
    "Cover starts on 03/05/2027.",
    "Cover starts on 3 May 2027.",
    "The third claim was in May.",
    "He wants a jp file and a sq metre.",
    "The JPEG and the SQL file.",
    "The ashen floor is dry.",
    "The bakery is open.",
    "She rang the wenlock office.",
    "The rosette has a pin.",
    "A smithy stands beside the yard.",
    "Two flats above the shop, both empty.",
    "The excess is 500 for each claim.",
    "The policy has 12 sections and 5 schedules.",
    "Liability, limit, and list.",
    "The samples came from the sampler.",
    "The shop has janitors, and the quilt is old.",
    "Built in 1980 with a flat roof.",
    "Section 3.5 and clause 5.3.1 apply.",
    "The johnny lock is new.",
    "THE BAKERY AND THE OVEN",
    "The awen and the switch are old.",
    "The jsmithson lock is new.",
    "The work takes 3-5 days, and 3.5 metres.",
  ])("leaves %s", (text) => {
    expect(search(text).map((one) => one.text)).toEqual([]);
  });
});
