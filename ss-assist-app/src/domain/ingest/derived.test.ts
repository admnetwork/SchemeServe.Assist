import { describe, expect, it } from "vitest";
import { asksYearCount, derive, DERIVATIONS, isPreviousAddressQuestion, isYearQuestion, matchOption, parseDate, parseOptionLabel, previousAddressYears, wholeYears, type DeriveInput, type YearFact } from "./derived";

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

  // Task 9p (Nic, 2026-11-30): with the options "N" and "N+", the exact number wins for N, and "N+" takes the counts
  // above N. Any other overlap still refuses.
  it("gives N to the exact option and the counts above N to N+", () => {
    const counts = ["0", "1", "2", "5", "5+"].map((label) => ({ value: `c${label}`, label }));
    expect(matchOption(5, counts, false)).toEqual({ ok: true, option: "c5" });
    expect(matchOption(6, counts, false)).toEqual({ ok: true, option: "c5+" });
    expect(matchOption(5, [{ value: "r", label: "3-5" }, ...counts], false)).toEqual({ ok: false, reason: "many-options-fit" });
    expect(matchOption(5, [{ value: "d", label: "5" }, ...counts], false)).toEqual({ ok: false, reason: "many-options-fit" });
  });

  it("refuses an option set that does not parse, and leaves out a select prompt", () => {
    expect(matchOption(54, [...ages, { value: "U", label: "Unknown" }], false)).toEqual({ ok: false, reason: "options-unparsed" });
    expect(matchOption(54, [{ value: "- Select -", label: "- Select -" }, ...ages], false)).toEqual({ ok: true, option: "A3" });
  });

  // Review of T9f: the value of an option is often a code, so code never reads it in place of the label.
  it("refuses the whole set when a label does not parse, and never reads the option value", () => {
    expect(matchOption(3, [{ value: "0-4", label: "Up to four" }, { value: "5+", label: "Five or more" }], false)).toEqual({ ok: false, reason: "options-unparsed" });
    expect(matchOption(0, [{ value: "0", label: "Not known" }, { value: "1", label: "1-5" }], false)).toEqual({ ok: false, reason: "options-unparsed" });
    expect(matchOption(99, [{ value: "99", label: "Unknown" }, { value: "a", label: "0-10" }, { value: "b", label: "11-50" }], false)).toEqual({ ok: false, reason: "options-unparsed" });
  });

  // Review of T9f: in calendar mode, a count such as "0-10 years" is not a calendar year.
  it("refuses a calendar match unless every bound is a four-digit year", () => {
    const counts = [
      { value: "a", label: "0-10 years" },
      { value: "b", label: "11-50 years" },
      { value: "c", label: "Over 50 years" },
    ];
    expect(matchOption(1990, counts, true)).toEqual({ ok: false, reason: "options-unparsed" });
    expect(matchOption(1990, [{ value: "n", label: "None" }, { value: "p", label: "Pre 1850" }, { value: "v", label: "1850-2026" }], true)).toEqual({ ok: false, reason: "options-unparsed" });
  });

  // A count of years never reaches 1000. A bound that is a four-digit year names a calendar year, so a count refuses.
  it("refuses a count match when a bound is a four-digit year", () => {
    const years = [
      { value: "a", label: "Under 2000" },
      { value: "b", label: "2000-2010" },
      { value: "c", label: "Over 2010" },
    ];
    expect(matchOption(7, years, false)).toEqual({ ok: false, reason: "options-unparsed" });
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

// Task 9r, sub-task 2 (Nic, 2026-11-30): code derived the years at a previous address from the year that the business
// started. Code must not work out years for a question about a previous or former address, premises, or location.
describe("isPreviousAddressQuestion", () => {
  it("is true for a question about a previous or former address, premises, or location", () => {
    expect(isPreviousAddressQuestion("Number of years trading at a previous address?")).toBe(true);
    expect(isPreviousAddressQuestion("How many years at your former premises?")).toBe(true);
    expect(isPreviousAddressQuestion("Years at the <b>previous</b> trading location")).toBe(true);
    expect(isPreviousAddressQuestion("Number of years at prior business premises")).toBe(true);
  });

  // Review R3 (2026-11-30): more words for a previous place, HTML entities, and a camelCase name.
  it("is true for the probes of the review", () => {
    for (const text of [
      "Years at last address",
      "Years trading at old premises",
      "Years in previous pub",
      "How long at your former place of business",
      "Previous&nbsp;address years",
      "PreviousAddressYears",
      "Years at earlier property",
      "Years at the shop previously occupied",
      "Prior unit: years trading",
      "Years at previous&#160;site",
    ]) {
      expect(isPreviousAddressQuestion(text), text).toBe(true);
    }
  });

  it("is false for a question about this address, and for other questions", () => {
    expect(isPreviousAddressQuestion("Number of years trading at this address?")).toBe(false);
    expect(isPreviousAddressQuestion("Any previous claims?")).toBe(false);
    expect(isPreviousAddressQuestion("Previous insurer")).toBe(false);
    expect(isPreviousAddressQuestion("Last year's turnover")).toBe(false);
    expect(isPreviousAddressQuestion("Old policy number")).toBe(false);
    expect(isPreviousAddressQuestion("YearsAtThisAddress")).toBe(false);
    expect(isPreviousAddressQuestion(null)).toBe(false);
  });
});

describe("derive: a question about a previous address (Task 9r)", () => {
  const input: DeriveInput = {
    derivation: "years since",
    value: "2023",
    quote: "Year business established | 2023",
    reference: { date: "2026-12-19", source: "inception" },
    options: [0, 1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: String(n) })).concat([{ value: "5+", label: "5+" }]),
    yearQuestion: false,
  };

  it("refuses the derivation for a question about a previous address", () => {
    expect(derive(input)).toMatchObject({ ok: true, value: "3" });
    expect(derive({ ...input, previousAddress: true })).toEqual({ ok: false, reason: "previous-address" });
    expect(derive({ ...input, options: null, previousAddress: true })).toEqual({ ok: false, reason: "previous-address" });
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

  // Review of Task 9p: the underwriter convention counts from the inception year. With no inception date, a year alone
  // gives no count, and the decision stays a misfit. A full date still counts to today, and a year question still
  // takes the calendar year.
  it("refuses a count from a year alone when no inception date is known", () => {
    const today = { date: "2026-11-27", source: "today" as const };
    const owned = { ...base, derivation: "years since" as const, reference: today };
    expect(derive({ ...owned, value: "2019", quote: "Year purchased | 2019", options: null })).toEqual({ ok: false, reason: "year-without-inception" });
    expect(derive({ ...owned, value: "2019", quote: "Year purchased | 2019", options: [{ value: "a", label: "0-10" }] })).toEqual({ ok: false, reason: "year-without-inception" });
    expect(derive({ ...owned, value: "01/03/2018", quote: "Purchased: 01/03/2018", options: null })).toMatchObject({ ok: true, computed: 8 });
    expect(derive({ ...owned, value: "1905", quote: "Built 1905", options: [{ value: "v", label: "1850-1919" }], yearQuestion: true })).toMatchObject({ ok: true, value: "v" });
  });

  it("gives a number of years since a date or a year", () => {
    const owned = { ...base, derivation: "years since" as const, options: null };
    expect(derive({ ...owned, value: "01/03/2018", quote: "Purchased: 01/03/2018" })).toEqual({ ok: true, value: "8", computed: 8, note: "8 years on 2026-12-01, from the date 2018-03-01." });
    expect(derive({ ...owned, value: "2019", quote: "Year purchased | 2019" })).toMatchObject({ ok: true, value: "7", computed: 7 });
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

  // Review of T9f: years since takes only an exact date or an exact four-digit year. Approximate text refuses.
  it.each(["1990s", "c. 1900", "approx 1985", "£1500", "1500 GBP", "about 2019", "2019 or 2020", "Built 2019"])("refuses the approximate or other text %j for years since", (value) => {
    expect(derive({ ...base, derivation: "years since", value, quote: `Text | ${value}`, options: null })).toEqual({ ok: false, reason: "value-unparsed" });
  });

  it("takes an exact date or an exact four-digit year for years since, with white space trimmed", () => {
    const owned = { ...base, derivation: "years since" as const, options: null };
    expect(derive({ ...owned, value: " 01/03/2018 ", quote: "Purchased: 01/03/2018" })).toMatchObject({ ok: true, computed: 8 });
    expect(derive({ ...owned, value: "2018-03-01", quote: "Purchased: 2018-03-01" })).toMatchObject({ ok: true, computed: 8 });
    expect(derive({ ...owned, value: " 2019\n", quote: "Year purchased | 2019" })).toMatchObject({ ok: true, computed: 7 });
  });

  // The year must stand alone in the quote. "£1500", "1990s", and "19905" do not prove the year.
  it.each([
    ["1500", "Sum insured | £1500"],
    ["1990", "Built in the 1990s"],
    ["1990", "Reference 19905"],
    ["1990", "Range 1990-1995"],
  ])("refuses the year %j when the quote %j does not hold it as a year", (value, quote) => {
    expect(derive({ ...base, derivation: "years since", value, quote, options: null })).toEqual({ ok: false, reason: "not-in-quote" });
  });

  // Review of T9f: a question about a year whose options are counts gets no calendar year as a count.
  it("refuses a year question whose options are counts", () => {
    const counts = [
      { value: "a", label: "0-10 years" },
      { value: "b", label: "11-50 years" },
      { value: "c", label: "Over 50 years" },
    ];
    expect(derive({ ...base, derivation: "years since", value: "1990", quote: "Year built | 1990", reference: { date: "2026-06-01", source: "inception" }, options: counts, yearQuestion: true })).toEqual({
      ok: false,
      reason: "options-unparsed",
    });
  });

  // Task 9p (Nic, 2026-11-30): with a year alone, code uses the underwriter convention, the year of the reference date
  // less the year. It no longer refuses a count on a band edge. A full date keeps its exact count.
  it("counts a year alone as the year of the reference date less the year, also on a band edge", () => {
    const bands = [
      { value: "a", label: "0-5" },
      { value: "b", label: "6-10" },
      { value: "c", label: "Over 10" },
    ];
    const owned = { ...base, derivation: "years since" as const, quote: "Year purchased | 2020", value: "2020", reference: { date: "2026-06-01", source: "inception" as const }, options: bands };
    expect(derive(owned)).toMatchObject({ ok: true, value: "b", computed: 6 });
    expect(derive({ ...owned, value: "2018", quote: "Year purchased | 2018" })).toMatchObject({ ok: true, value: "b", computed: 8 });
    // A full date gives the exact count: 1 July 2020 to 1 June 2026 is 5 whole years.
    expect(derive({ ...owned, value: "01/07/2020", quote: "Purchased | 01/07/2020" })).toMatchObject({ ok: true, value: "a", computed: 5 });
  });

  it("says that a count from a year alone uses the underwriter convention", () => {
    const result = derive({ ...base, derivation: "years since", value: "2019", quote: "Year purchased | 2019", options: null });
    expect(result).toEqual({ ok: true, value: "7", computed: 7, note: "7 years on 2026-12-01, from the year 2019: 2026 less 2019, the underwriter convention for a year alone." });
  });

  // Task 9p, sub-task 3: a choice of whole numbers with "N+" above the highest number. Synthetic labels only.
  describe("years since on a choice of 0 to 5 and 5+", () => {
    const years = ["0", "1", "2", "3", "4", "5", "5+"].map((label) => ({ value: `y${label}`, label }));
    const trading = (value: string) =>
      derive({ ...base, derivation: "years since", value, quote: `Year established here (yyyy) ${value}`, reference: { date: "2026-12-19", source: "inception" }, options: years });

    it.each([
      ["2023", "y3", 3],
      ["2021", "y5", 5],
      ["2020", "y5+", 6],
      ["2015", "y5+", 11],
    ])("gives %s the option %s", (value, option, computed) => {
      expect(trading(value)).toMatchObject({ ok: true, value: option, computed });
    });

    it("refuses a year after the inception year", () => {
      expect(trading("2027")).toEqual({ ok: false, reason: "after-reference" });
    });

    it("keeps the exact count of a full date", () => {
      // 20 December 2023 to 19 December 2026 is 2 whole years, not 3.
      expect(derive({ ...base, derivation: "years since", value: "20/12/2023", quote: "Established | 20/12/2023", reference: { date: "2026-12-19", source: "inception" }, options: years })).toMatchObject({
        ok: true,
        value: "y2",
        computed: 2,
      });
    });

    it("gives the number question the same count from a year alone", () => {
      expect(derive({ ...base, derivation: "years since", value: "2023", quote: "Year established here (yyyy) 2023", reference: { date: "2026-12-19", source: "inception" }, options: null })).toMatchObject({
        ok: true,
        value: "3",
        computed: 3,
      });
    });
  });

  // The cases of the reviewer's probe for T9f.
  it.each([
    ["15/06/1972", "2026-06-14", 53],
    ["15/06/1972", "2026-06-15", 54],
    ["29/02/2000", "2001-02-28", 0],
    ["29/02/2000", "2001-03-01", 1],
    ["29/02/2000", "2004-02-29", 4],
    ["01/01/2026", "2026-01-01", 0],
  ])("gives the age from %s on %s as %i", (born, on, age) => {
    expect(derive({ ...base, value: born, quote: `DOB | ${born}`, reference: { date: on, source: "inception" }, options: null })).toMatchObject({ ok: true, computed: age });
  });

  it("refuses a date that does not exist, a two-digit year, and a date written differently in the quote", () => {
    expect(derive({ ...base, value: "30/02/2000", quote: "DOB | 30/02/2000" })).toEqual({ ok: false, reason: "value-unparsed" });
    expect(derive({ ...base, value: "05/06/72", quote: "DOB | 05/06/72" })).toEqual({ ok: false, reason: "value-unparsed" });
    expect(derive({ ...base, value: "05/06/1972", quote: "DOB 5/6/1972" })).toEqual({ ok: false, reason: "not-in-quote" });
  });

  it("counts 0 years from this year, and refuses a year after the reference date", () => {
    const owned = { ...base, derivation: "years since" as const, reference: { date: "2026-06-01", source: "inception" as const }, options: null };
    expect(derive({ ...owned, value: "2026", quote: "Year purchased | 2026" })).toMatchObject({ ok: true, computed: 0 });
    expect(derive({ ...owned, value: "2027", quote: "Year purchased | 2027" })).toEqual({ ok: false, reason: "after-reference" });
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

// Task 9t, sub-task 1 (Nic, 2026-11-30): a business that started at this address in the year that it started traded at
// no previous address. Code proves the 0 from two facts. The model does not infer it. All values are synthetic.
describe("previousAddressYears", () => {
  const start: YearFact = { id: "s", label: "Year business established", value: "2023", quote: "Year business established | 2023" };
  const here: YearFact = { id: "h", label: "Year established at this address", value: "2023", quote: "Year established at this address (yyyy) 2023" };
  const counts = [0, 1, 2, 3, 4, 5].map((n) => ({ value: `c${n}`, label: String(n) })).concat([{ value: "c5+", label: "5+" }]);
  const note = '0 years at a previous address: the fact "Year business established" and the fact "Year established at this address" both give the year 2023.';

  it("gives 0 for a number question when the two years are equal, and the note names both facts", () => {
    expect(previousAddressYears({ facts: [start, here], factIds: [], options: null })).toEqual({ ok: true, value: "0", computed: 0, note });
  });

  it("picks the option that holds 0 for a choice question", () => {
    expect(previousAddressYears({ facts: [here, start], factIds: [start.id], options: counts })).toEqual({ ok: true, value: "c0", computed: 0, note });
  });

  it("gives nothing when the two years differ", () => {
    expect(previousAddressYears({ facts: [start, { ...here, value: "2024", quote: "Year established at this address (yyyy) 2024" }], factIds: [], options: null })).toEqual({ ok: false, reason: "previous-address" });
  });

  it("gives nothing from one year only", () => {
    expect(previousAddressYears({ facts: [start], factIds: [], options: null })).toEqual({ ok: false, reason: "previous-address" });
    expect(previousAddressYears({ facts: [here], factIds: [], options: null })).toEqual({ ok: false, reason: "previous-address" });
    expect(previousAddressYears({ facts: [], factIds: [], options: null })).toEqual({ ok: false, reason: "previous-address" });
  });

  it("gives nothing when the labels do not name the start of the business or this address", () => {
    const bought: YearFact = { id: "b", label: "Year purchased", value: "2023", quote: "Year purchased | 2023" };
    const built: YearFact = { id: "y", label: "Year of construction at this address", value: "2023", quote: "Year of construction at this address | 2023" };
    expect(previousAddressYears({ facts: [bought, here], factIds: [], options: null })).toEqual({ ok: false, reason: "previous-address" });
    expect(previousAddressYears({ facts: [start, built], factIds: [], options: null })).toEqual({ ok: false, reason: "previous-address" });
    // A start at another place is not the start of the business.
    const elsewhere: YearFact = { ...start, label: "Year established at the other site", quote: "Year established at the other site | 2023" };
    expect(previousAddressYears({ facts: [elsewhere, here], factIds: [], options: null })).toEqual({ ok: false, reason: "previous-address" });
  });

  it("gives nothing when a year is not a four-digit year that the quote holds", () => {
    expect(previousAddressYears({ facts: [{ ...start, quote: "Year business established | 2022" }, here], factIds: [], options: null })).toEqual({ ok: false, reason: "previous-address" });
    expect(previousAddressYears({ facts: [{ ...start, value: "March 2023", quote: "Year business established | March 2023" }, here], factIds: [], options: null })).toEqual({ ok: false, reason: "previous-address" });
    expect(previousAddressYears({ facts: [start, { ...here, value: "23", quote: "Year established at this address 23" }], factIds: [], options: null })).toEqual({ ok: false, reason: "previous-address" });
  });

  it("reads a year in a quoteMore piece", () => {
    const split: YearFact = { ...here, quote: "Year established at this address (yyyy) \u2026 2023", quoteParts: ["Year established at this address (yyyy)", "2023"] };
    expect(previousAddressYears({ facts: [start, split], factIds: [], options: null })).toMatchObject({ ok: true, value: "0" });
  });

  it("gives nothing when another fact of the start or of this address gives another year", () => {
    const again: YearFact = { ...start, id: "s2", value: "2021", quote: "Business established | 2021", label: "Business established" };
    expect(previousAddressYears({ facts: [start, here, again], factIds: [], options: null })).toEqual({ ok: false, reason: "previous-address" });
    const same: YearFact = { ...again, value: "2023", quote: "Business established | 2023" };
    expect(previousAddressYears({ facts: [start, here, same], factIds: [], options: null })).toMatchObject({ ok: true, value: "0" });
  });

  it("gives nothing when a fact is about a previous address", () => {
    const before: YearFact = { id: "p", label: "Years at previous premises", value: "4", quote: "Years at previous premises | 4" };
    expect(previousAddressYears({ facts: [start, here, before], factIds: [], options: null })).toEqual({ ok: false, reason: "previous-address" });
  });

  it("gives nothing when the decision settles a fact that is not one of the two", () => {
    const other: YearFact = { id: "o", label: "Trading history", value: "Moved in 2023", quote: "Trading history | Moved in 2023" };
    expect(previousAddressYears({ facts: [start, here, other], factIds: [other.id], options: null })).toEqual({ ok: false, reason: "previous-address" });
  });

  it("refuses an option set that code cannot read", () => {
    expect(previousAddressYears({ facts: [start, here], factIds: [], options: [{ value: "a", label: "Some" }, ...counts] })).toEqual({ ok: false, reason: "options-unparsed" });
  });
});

// Review of Task 9t: the proof rests on the quotes, not on the labels of the model. All values are synthetic.
describe("previousAddressYears: review fixes", () => {
  const start: YearFact = { id: "s", label: "Year business established", value: "2023", quote: "Year business established | 2023" };
  const here: YearFact = { id: "h", label: "Year established at this address", value: "2023", quote: "Year established at this address (yyyy) 2023" };
  const refused = { ok: false, reason: "previous-address" };

  it("P1: refuses when only the label of the model names this address", () => {
    const labelOnly: YearFact = { ...here, quote: "Year business established again | 2023" };
    expect(previousAddressYears({ facts: [start, labelOnly], factIds: [], options: null })).toEqual(refused);
    const startLabelOnly: YearFact = { ...start, quote: "Year purchased | 2023" };
    expect(previousAddressYears({ facts: [startLabelOnly, here], factIds: [], options: null })).toEqual(refused);
  });

  it("P2: refuses two facts on one quote span", () => {
    const inner: YearFact = { ...start, quote: "Business established 2023" };
    const outer: YearFact = { ...here, quote: "Business established 2023 at these premises" };
    expect(previousAddressYears({ facts: [inner, outer], factIds: [], options: null })).toEqual(refused);
    expect(previousAddressYears({ facts: [start, { ...here, quote: start.quote }], factIds: [], options: null })).toEqual(refused);
  });

  it("P3: refuses a quote with a range or two years", () => {
    const range: YearFact = { ...here, quote: "Established at this address 2019 - 2023" };
    expect(previousAddressYears({ facts: [start, range], factIds: [], options: null })).toEqual(refused);
    const two: YearFact = { ...start, quote: "Business established 2023, rebuilt 2024" };
    expect(previousAddressYears({ facts: [two, here], factIds: [], options: null })).toEqual(refused);
  });

  it("reads the quotes when the labels of the model are other words", () => {
    expect(previousAddressYears({ facts: [{ ...start, label: "Start" }, { ...here, label: "Here" }], factIds: [], options: null })).toMatchObject({ ok: true, value: "0" });
  });

  it("O1: does not take incorporated as the start of the business", () => {
    const incorporated: YearFact = { ...start, label: "Year incorporated", quote: "Year incorporated | 2023" };
    expect(previousAddressYears({ facts: [incorporated, here], factIds: [], options: null })).toEqual(refused);
  });
});

describe("isPreviousAddressQuestion: review fixes", () => {
  it.each(["Years trading at premises formerly occupied", "How many years since you moved from your last site?", "Years since the business relocated from its old shop", "Years previously traded at the premises"])(
    "names a previous place: %s",
    (text) => {
      expect(isPreviousAddressQuestion(text)).toBe(true);
    },
  );
});

describe("asksYearCount", () => {
  it("is true for a count of years and false for a year or another number", () => {
    expect(asksYearCount("Number of years trading at a previous address?")).toBe(true);
    expect(asksYearCount("What year did you leave your previous premises?")).toBe(false);
    expect(asksYearCount("Annual rent at previous premises")).toBe(false);
    expect(asksYearCount(null)).toBe(false);
  });
});
