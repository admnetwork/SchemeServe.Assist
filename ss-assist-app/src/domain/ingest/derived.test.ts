import { describe, expect, it } from "vitest";
import { derive, DERIVATIONS, isYearQuestion, matchOption, parseDate, parseOptionLabel, wholeYears, type DeriveInput } from "./derived";

// Derived values (T9f, Nic, 2026-11-27): an age or a number of years from a date. All values are synthetic.

describe("parseDate", () => {
  it.each([
    ["13/10/1972", "1972-10-13"],
    ["5/6/1972", "1972-06-05"],
    ["05/06/1972", "1972-06-05"],
    ["1972-10-13", "1972-10-13"],
    ["Born 13/10/1972 in a town", "1972-10-13"],
  ])("reads %s as %s", (text, iso) => {
    expect(parseDate(text)?.iso).toBe(iso);
  });

  // The platform and the brokers are UK, so an order that is ambiguous reads day first.
  it("reads an ambiguous order as UK day first", () => {
    expect(parseDate("05/06/1972")).toMatchObject({ year: 1972, month: 6, day: 5 });
  });

  it.each(["31/02/1972", "13/13/1972", "1972-02-30", "13/10/72", "October 1972", "", "13/10/1972 and 01/01/1980"])("gives null for %j", (text) => {
    expect(parseDate(text)).toBeNull();
  });
});

describe("wholeYears", () => {
  it("counts whole years, and a year starts on the day of the month", () => {
    expect(wholeYears({ year: 1972, month: 10, day: 13 }, { year: 2026, month: 12, day: 1 })).toBe(54);
    expect(wholeYears({ year: 1972, month: 12, day: 2 }, { year: 2026, month: 12, day: 1 })).toBe(53);
    expect(wholeYears({ year: 1972, month: 12, day: 1 }, { year: 2026, month: 12, day: 1 })).toBe(54);
  });
});

describe("parseOptionLabel", () => {
  it.each([
    ["5", { min: 5, max: 5 }],
    ["50-59", { min: 50, max: 59 }],
    ["50 to 59", { min: 50, max: 59 }],
    ["5+", { min: 5, max: null }],
    ["60+", { min: 60, max: null }],
    ["Over 60", { min: 60, max: null, minOpen: true }],
    ["Under 25", { min: null, max: 25, maxOpen: true }],
    ["Less than 1", { min: null, max: 1, maxOpen: true }],
    ["None", { min: 0, max: 0 }],
    ["Nil", { min: 0, max: 0 }],
    ["5 years", { min: 5, max: 5 }],
    ["5+ years", { min: 5, max: null }],
  ])("reads %s as a count", (label, range) => {
    expect(parseOptionLabel(label, false)).toEqual({ minOpen: false, maxOpen: false, ...range });
  });

  it.each([
    ["1850-1919", { min: 1850, max: 1919 }],
    ["Pre 1850", { min: null, max: 1850, maxOpen: true }],
    ["Post 1850", { min: 1850, max: null, minOpen: true }],
  ])("reads %s as calendar years for a question about a year", (label, range) => {
    expect(parseOptionLabel(label, true)).toEqual({ minOpen: false, maxOpen: false, ...range });
  });

  // A year in a label is a calendar year only when the question is about a year.
  it("does not read Pre or Post as a count", () => {
    expect(parseOptionLabel("Pre 1850", false)).toBeNull();
    expect(parseOptionLabel("Post 1850", false)).toBeNull();
  });

  it.each(["Unknown", "Fifty", "59-50", ""])("gives null for %j", (label) => {
    expect(parseOptionLabel(label, false)).toBeNull();
  });
});

describe("matchOption", () => {
  const ages = [
    { value: "A1", label: "Under 25" },
    { value: "A2", label: "25-49" },
    { value: "A3", label: "50-59" },
    { value: "A4", label: "60+" },
  ];

  it("gives the one option that holds the value, by its own value", () => {
    expect(matchOption(54, ages, false)).toEqual({ ok: true, option: "A3" });
    expect(matchOption(24, ages, false)).toEqual({ ok: true, option: "A1" });
    expect(matchOption(60, ages, false)).toEqual({ ok: true, option: "A4" });
  });

  it("refuses when no option holds the value", () => {
    expect(matchOption(54, ages.slice(0, 2), false)).toEqual({ ok: false, reason: "no-option-fits" });
  });

  it("refuses when two options hold the value", () => {
    expect(matchOption(55, [...ages, { value: "B", label: "55+" }], false)).toEqual({ ok: false, reason: "many-options-fit" });
  });

  it("refuses an option set that does not parse, and leaves out a select prompt", () => {
    expect(matchOption(54, [...ages, { value: "U", label: "Unknown" }], false)).toEqual({ ok: false, reason: "options-unparsed" });
    expect(matchOption(54, [{ value: "- Select -", label: "- Select -" }, ...ages], false)).toEqual({ ok: true, option: "A3" });
  });

  it("reads the value of an option when its label does not parse", () => {
    expect(matchOption(3, [{ value: "0-4", label: "Up to four" }, { value: "5+", label: "Five or more" }], false)).toEqual({ ok: true, option: "0-4" });
  });

  it("treats Over as more than, and None as 0", () => {
    expect(matchOption(60, [{ value: "a", label: "Under 60" }, { value: "b", label: "Over 60" }], false)).toEqual({ ok: false, reason: "no-option-fits" });
    expect(matchOption(0, [{ value: "n", label: "None" }, { value: "s", label: "1+" }], false)).toEqual({ ok: true, option: "n" });
  });

  // Calendar years against a count: 54 years is not in 1850-1919, and Pre 1850 is not a count.
  it("matches calendar years only for a question about a year", () => {
    const built = [
      { value: "p", label: "Pre 1850" },
      { value: "v", label: "1850-1919" },
      { value: "m", label: "1920 to 2026" },
    ];
    expect(matchOption(1905, built, true)).toEqual({ ok: true, option: "v" });
    expect(matchOption(1849, built, true)).toEqual({ ok: true, option: "p" });
    expect(matchOption(54, built, false)).toEqual({ ok: false, reason: "options-unparsed" });
  });
});

describe("isYearQuestion", () => {
  it("is true for a question about a calendar year, and false for a count of years", () => {
    expect(isYearQuestion("What year was this property built?")).toBe(true);
    expect(isYearQuestion("Year of construction")).toBe(true);
    expect(isYearQuestion("How many years have you owned the Property?")).toBe(false);
    expect(isYearQuestion("Proposer's Date of Birth")).toBe(false);
    expect(isYearQuestion(null)).toBe(false);
  });
});

describe("derive", () => {
  const ages = [
    { value: "18-49", label: "18-49" },
    { value: "50-59", label: "50-59" },
    { value: "60+", label: "60+" },
  ];
  const base: DeriveInput = {
    derivation: "age at inception",
    value: "13/10/1972",
    quote: "Date of birth (DD/MM/YYYY) | 13/10/1972",
    reference: { date: "2026-12-01", source: "inception" },
    options: ages,
    yearQuestion: false,
  };

  it("has the closed set of calculation names", () => {
    expect(DERIVATIONS).toEqual(["age at inception", "years since"]);
  });

  it("gives the age on the inception date, the one option that holds it, and the calculation", () => {
    expect(derive(base)).toEqual({ ok: true, value: "50-59", computed: 54, note: "Age 54 on 2026-12-01, from the date of birth." });
  });

  it("says when the reference date is today, because no inception date is known", () => {
    const result = derive({ ...base, reference: { date: "2026-11-27", source: "today" } });
    expect(result).toMatchObject({ ok: true, note: "Age 54 on 2026-11-27, today, because no inception date is known, from the date of birth." });
  });

  it("gives a number of years since a date or a year", () => {
    const owned = { ...base, derivation: "years since" as const, options: null };
    expect(derive({ ...owned, value: "01/03/2018", quote: "Purchased: 01/03/2018" })).toEqual({ ok: true, value: "8", computed: 8, note: "8 years on 2026-12-01, from the date 2018-03-01." });
    expect(derive({ ...owned, value: "2019", quote: "Year purchased | 2019" })).toEqual({ ok: true, value: "7", computed: 7, note: "7 years on 2026-12-01, from the year 2019." });
  });

  it("gives the calendar year for a question about a year", () => {
    const built = [
      { value: "p", label: "Pre 1850" },
      { value: "v", label: "1850-1919" },
    ];
    expect(derive({ ...base, derivation: "years since", value: "1905", quote: "Built 1905", options: built, yearQuestion: true })).toEqual({
      ok: true,
      value: "v",
      computed: 1905,
      note: "The year 1905, from the year 1905.",
    });
  });

  it("refuses a value that does not parse", () => {
    expect(derive({ ...base, value: "the early seventies", quote: "the early seventies" })).toEqual({ ok: false, reason: "value-unparsed" });
    expect(derive({ ...base, derivation: "years since", value: "a while", quote: "a while" })).toEqual({ ok: false, reason: "value-unparsed" });
  });

  // Code computes only from a value that the quote proves.
  it("refuses a date that is not in the quote", () => {
    expect(derive({ ...base, quote: "Date of birth | 14/10/1972" })).toEqual({ ok: false, reason: "not-in-quote" });
  });

  it("refuses a date after the reference date", () => {
    expect(derive({ ...base, value: "01/01/2030", quote: "01/01/2030" })).toEqual({ ok: false, reason: "after-reference" });
  });

  it("refuses when no option fits, two options fit, or the options do not parse", () => {
    expect(derive({ ...base, options: ages.slice(0, 1) })).toEqual({ ok: false, reason: "no-option-fits" });
    expect(derive({ ...base, options: [...ages, { value: "x", label: "50+" }] })).toEqual({ ok: false, reason: "many-options-fit" });
    expect(derive({ ...base, options: [{ value: "x", label: "Middle aged" }, ...ages] })).toEqual({ ok: false, reason: "options-unparsed" });
  });
});
