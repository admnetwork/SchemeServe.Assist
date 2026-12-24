import { between, pick, type Random } from "./scenario";

// The made-up people, companies, and places. No value can belong to a real person. Each surname, company, street, town,
// and county uses an invented word.
//
// - Emails use example.com, which RFC 2606 (section 3) reserves for examples.
// - Phone numbers use the ranges that Ofcom keeps for drama, read on 2026-12-24:
//   https://www.ofcom.org.uk/phones-and-broadband/phone-numbers/numbers-for-drama
//   01632 960000 to 960999 for no area, and 07700 900000 to 900999 for a mobile.
// - Postcodes start with Q, V, or X. No real postcode starts with these letters, and no real postcode has C, I, K, M, O,
//   or V in its last two letters. Source: the NHS Data Dictionary, "POSTCODE", read on 2026-12-24:
//   https://v2.datadictionary.nhs.uk/data_dictionary/data_field_notes/p/postcode_de.asp@shownav=0.html
//   The form passes the default postcode check of Core (QuoteApi/DAL/ValidationData.cs:27).

const FIRST_NAMES = ["Ada", "Bilal", "Carys", "Dev", "Elin", "Femi", "Grace", "Hamish", "Imogen", "Jonas", "Kezia", "Liam", "Mei", "Nadia", "Owen", "Priya"] as const;
const SURNAMES = ["Testerby", "Samplewick", "Examplethorpe", "Fictonbury", "Dummerfold", "Mocksworth", "Placeholme", "Trialby", "Specimore", "Pretendle"] as const;
const COMPANY_WORDS = ["Samplewick", "Testerham", "Fictonford", "Mocksworth", "Placeholme", "Specimore"] as const;
const TRADES = ["Joinery", "Bakery", "Florists", "Print Works", "Bookshop", "Garden Supplies", "Upholstery", "Cycle Repairs"] as const;
const STREETS = ["Specimen Street", "Sampler Lane", "Placeholder Road", "Exampleton Avenue", "Mocksworth Close"] as const;
const TOWNS = ["Testerham", "Samplebridge", "Examplemouth", "Fictonford", "Mockhaven"] as const;
const COUNTIES = ["Exampleshire", "Sampleshire", "Testershire"] as const;

const POSTCODE_FIRST = "QVX";
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const POSTCODE_LAST = "ABDEFGHJLNPQRSTUWXYZ";

// The titles of a contact name whose question gives none.
export const TITLES: readonly string[] = ["Mr", "Mrs", "Ms", "Dr"];

export type MadeUpPerson = { firstName: string; surname: string; email: string; phone: string; mobile: string };
export type MadeUpCompany = { name: string; description: string };
export type MadeUpPlace = { line1: string; town: string; county: string; postcode: string };

const threeDigits = (random: Random) => String(between(random, 0, 999)).padStart(3, "0");

export function madeUpPerson(random: Random): MadeUpPerson {
  const firstName = pick(random, FIRST_NAMES);
  const surname = pick(random, SURNAMES);
  return {
    firstName,
    surname,
    email: `${firstName}.${surname}@example.com`.toLowerCase(),
    phone: `01632 960${threeDigits(random)}`,
    mobile: `07700 900${threeDigits(random)}`,
  };
}

export function madeUpCompany(random: Random): MadeUpCompany {
  const trade = pick(random, TRADES);
  return { name: `${pick(random, COMPANY_WORDS)} ${trade} Ltd`, description: `Synthetic business: ${trade.toLowerCase()}` };
}

export function madeUpPlace(random: Random): MadeUpPlace {
  const outward = `${pick(random, [...POSTCODE_FIRST])}${pick(random, [...LETTERS])}${between(random, 1, 9)}`;
  const inward = `${between(random, 1, 9)}${pick(random, [...POSTCODE_LAST])}${pick(random, [...POSTCODE_LAST])}`;
  return {
    line1: `${between(random, 1, 199)} ${pick(random, STREETS)}`,
    town: pick(random, TOWNS),
    county: pick(random, COUNTIES),
    postcode: `${outward} ${inward}`,
  };
}

// True for an email of the reserved domain in a plain form, which Core's email check accepts
// (Core.Common/Tools/EmailAddressValidator.cs).
export function isMadeUpEmail(value: string): boolean {
  return /^[a-z0-9]+(?:[.+_-][a-z0-9]+)*@example\.com$/i.test(value);
}
