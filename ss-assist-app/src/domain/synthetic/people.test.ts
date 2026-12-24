import { describe, expect, it } from "vitest";
import { madeUpCompany, madeUpPerson, madeUpPlace, isMadeUpEmail } from "./people";
import { seededRandom } from "./scenario";

const SEEDS = Array.from({ length: 1200 }, (_, index) => `people-${index}`);

// The ranges of Ofcom, read on 2026-12-24:
// https://www.ofcom.org.uk/phones-and-broadband/phone-numbers/numbers-for-drama
describe("the made-up people", () => {
  it("gives the same person, company, and place for the same seed", () => {
    for (const make of [madeUpPerson, madeUpCompany, madeUpPlace]) {
      expect(make(seededRandom("a"))).toEqual(make(seededRandom("a")));
    }
  });

  it("uses only the reserved email domain and the numbers for drama", () => {
    for (const seed of SEEDS) {
      const person = madeUpPerson(seededRandom(seed));
      expect(person.email).toMatch(/^[a-z]+\.[a-z]+@example\.com$/);
      expect(isMadeUpEmail(person.email)).toBe(true);
      expect(person.phone).toMatch(/^01632 960\d{3}$/);
      expect(person.mobile).toMatch(/^07700 900\d{3}$/);
    }
  });

  it("refuses an email outside the reserved domain", () => {
    for (const email of ["a@example.com.test", "a@notexample.com", "a b@example.com", "@example.com", ""]) expect(isMadeUpEmail(email)).toBe(false);
  });

  // The letters Q, V, and X are not used in the first position of a real postcode (NHS Data Dictionary, POSTCODE).
  it("gives a postcode that has the form of Core and no real postcode area", () => {
    const core = /^(([a-z]{1,2}[0-9][0-9a-z]{0,1} {0,1}[0-9][a-z]{2})|(bfpo [0-9]{1,3}|eire|ire|ireland))$/i;
    for (const seed of SEEDS) {
      const { postcode } = madeUpPlace(seededRandom(seed));
      expect(postcode).toMatch(core);
      expect(postcode).toMatch(/^[QVX][A-Z]\d \d[ABD-HJLNP-UW-Z]{2}$/);
    }
  });
});
