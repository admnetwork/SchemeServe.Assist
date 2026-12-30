import { describe, expect, it } from "vitest";
import initialiseRaw from "../../../test/fixtures/quote/initialise.json?raw";
import { col, page, q, setOf } from "../../../test/property-owners-set";
import { column, question, setWithPages } from "../../../test/question-set-builder";
import {
  choiceOptionsOf,
  decodeEntities,
  localDate,
  parseInitialise,
  plainAnswers,
  quoteAnswers,
  sourcedAnswers,
  ratingFigureNames,
  type DraftAnswer,
  type QuoteAnswer,
  type QuoteDraft,
} from "./quote-answers";

// The fixture copies the shape of the :initialise reply on dev of 2026-11-27, request 2. Its names and values are
// synthetic.
const TODAY = "2026-11-27";

function defaults(): QuoteAnswer[] {
  const parsed = parseInitialise(JSON.parse(initialiseRaw));
  if (parsed === null) throw new Error("The fixture does not parse.");
  return parsed.answers;
}

function draft(entries: [string, string][]): QuoteDraft {
  return new Map(entries.map(([name, value]): [string, DraftAnswer] => [name, { value, source: "person" }]));
}

function byName(answers: QuoteAnswer[]): Map<string, string> {
  return new Map(answers.map((answer) => [answer.questionName, answer.value]));
}

describe("parseInitialise", () => {
  it("reads the request id, the ids, and the answer list", () => {
    const parsed = parseInitialise(JSON.parse(initialiseRaw));
    expect(parsed).toMatchObject({
      requestId: "0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e01",
      schemeId: 900001,
      questionSetId: 900002,
      quoteType: "First Premium",
      quoteStage: "Quote",
    });
    expect(parsed?.answers).toHaveLength(14);
    expect(parsed?.answers[0]).toEqual({ questionName: "PolicyRef_Prefix", value: "TST/AB" });
  });

  it.each<[string, (reply: Record<string, unknown>) => unknown]>([
    ["a reply that is not an object", () => []],
    ["a request id that is not a GUID", (reply) => ({ ...reply, requestId: "../schemes/1" })],
    ["a scheme id that is not an id", (reply) => ({ ...reply, schemeId: 0 })],
    ["a question set id that is not an id", (reply) => ({ ...reply, questionSetId: "900002" })],
    ["an answer list that is not a list", (reply) => ({ ...reply, answers: {} })],
    ["an answer with no name", (reply) => ({ ...reply, answers: [{ value: "x" }] })],
    ["an answer with a value that is not text", (reply) => ({ ...reply, answers: [{ questionName: "A", value: 1 }] })],
  ])("gives null for %s", (_name, change) => {
    expect(parseInitialise(change(JSON.parse(initialiseRaw) as Record<string, unknown>))).toBeNull();
  });
});

describe("quoteAnswers", () => {
  it("starts from the defaults when the draft is empty", () => {
    const answers = byName(quoteAnswers(defaults(), draft([]), { today: TODAY }));
    expect(answers.get("PolicyRef_Prefix")).toBe("TST/AB");
    expect(answers.get("AnyClaims")).toBe("No");
    expect(answers.get("WageBill")).toBe("0");
  });

  it("renames each _Row<n> default to _Row#<n> and sends no _Row<n> name", () => {
    const answers = quoteAnswers(defaults(), draft([]), { today: TODAY });
    const names = answers.map((answer) => answer.questionName);
    expect(names).toContain("TP_Alarm_Row#0");
    expect(names).toContain("TP_RoofType_Row#0");
    expect(names).toContain("TP_Excess_Row#0");
    expect(names.filter((name) => /_Row\d+$/.test(name))).toEqual([]);
    expect(byName(answers).get("TP_RoofType_Row#0")).toBe("Slate");
  });

  it("renames a _Row<n> name of the draft too", () => {
    const answers = quoteAnswers(defaults(), draft([["TP_Occupancy_Row0", "Flats"]]), { today: TODAY });
    const names = answers.map((answer) => answer.questionName);
    expect(names).toContain("TP_Occupancy_Row#0");
    expect(names).not.toContain("TP_Occupancy_Row0");
  });

  it("removes a risk group total cell, a sub-total cell, and each rating figure that the caller names", () => {
    const withSubTotal = [...defaults(), { questionName: "RISKGROUP_ID_500002_SubTotal", value: "0" }];
    const answers = quoteAnswers(withSubTotal, draft([]), {
      today: TODAY,
      ratingFigures: new Set(["grosstotal", "buildingsload"]),
    });
    const names = answers.map((answer) => answer.questionName);
    expect(names).not.toContain("TP_RISKGROUP_ID_500001_Total_Row#0");
    expect(names).not.toContain("RISKGROUP_ID_500002_SubTotal");
    expect(names).not.toContain("GrossTotal");
    expect(names).not.toContain("BuildingsLoad");
  });

  it("keeps a default that the caller does not name as a rating figure", () => {
    const names = quoteAnswers(defaults(), draft([]), { today: TODAY }).map((answer) => answer.questionName);
    expect(names).toContain("GrossTotal");
    expect(names).toContain("WageBill");
  });

  it("turns the date token Today into the date of today as yyyy-MM-dd", () => {
    expect(byName(quoteAnswers(defaults(), draft([]), { today: TODAY })).get("CoverStartDate")).toBe(TODAY);
  });

  it.each(["Today", "today", "TODAY", "[Now]", "[now]", " Today "])("turns the date token %j into the date", (token) => {
    const answers = quoteAnswers([{ questionName: "D", value: token }], draft([]), { today: TODAY });
    expect(answers).toEqual([{ questionName: "D", value: TODAY }]);
  });

  it("refuses a date for today that is not yyyy-MM-dd", () => {
    expect(() => quoteAnswers(defaults(), draft([]), { today: "27/11/2026" })).toThrow();
  });

  it.each(["- Select -", "- select -", "-select-", "-Select-", " - SELECT - "])("leaves out the placeholder %j", (placeholder) => {
    const answers = quoteAnswers([{ questionName: "P", value: placeholder }, { questionName: "Q", value: "x" }], draft([]), {
      today: TODAY,
    });
    expect(answers).toEqual([{ questionName: "Q", value: "x" }]);
  });

  it("leaves out each placeholder default of the fixture, in a table cell too", () => {
    const names = quoteAnswers(defaults(), draft([]), { today: TODAY }).map((answer) => answer.questionName);
    expect(names).not.toContain("UnitType");
    expect(names).not.toContain("CoverLimit");
    expect(names).not.toContain("TP_Grade_Row#0");
  });

  it("keeps a value that only holds the word select", () => {
    const answers = quoteAnswers([{ questionName: "P", value: "Select" }], draft([]), { today: TODAY });
    expect(answers).toEqual([{ questionName: "P", value: "Select" }]);
  });

  it("lays the draft over the defaults, and adds a name that no default has", () => {
    const answers = byName(
      quoteAnswers(defaults(), draft([["AnyClaims", "Yes"], ["TP_Alarm_Row#0", "Yes"], ["InsuredName", "Example Ltd"]]), { today: TODAY }),
    );
    expect(answers.get("AnyClaims")).toBe("Yes");
    expect(answers.get("TP_Alarm_Row#0")).toBe("Yes");
    expect(answers.get("InsuredName")).toBe("Example Ltd");
  });

  it("gives a draft answer in place of a placeholder or a token default", () => {
    const answers = byName(quoteAnswers(defaults(), draft([["UnitType", "Flat"], ["CoverStartDate", "2026-12-01"]]), { today: TODAY }));
    expect(answers.get("UnitType")).toBe("Flat");
    expect(answers.get("CoverStartDate")).toBe("2026-12-01");
  });

  // Core matches an answer name with no regard to case. QuoteApi/Models/Answers.cs:60-68.
  it("sends each name once, with no regard to case, and the draft wins", () => {
    const answers = quoteAnswers(
      [...defaults(), { questionName: "anyclaims", value: "No" }],
      draft([["ANYCLAIMS", "Yes"], ["tp_alarm_row0", "Yes"]]),
      { today: TODAY },
    );
    const lower = answers.map((answer) => answer.questionName.toLowerCase());
    expect(new Set(lower).size).toBe(lower.length);
    expect(answers.filter((answer) => answer.questionName.toLowerCase() === "anyclaims")).toEqual([{ questionName: "ANYCLAIMS", value: "Yes" }]);
    expect(answers.filter((answer) => answer.questionName.toLowerCase() === "tp_alarm_row#0")).toEqual([
      { questionName: "tp_alarm_row#0", value: "Yes" },
    ]);
  });

  it("does not change the defaults or the draft", () => {
    const given = defaults();
    const copy = structuredClone(given);
    const input = draft([["AnyClaims", "Yes"]]);
    quoteAnswers(given, input, { today: TODAY });
    expect(given).toEqual(copy);
    expect([...input]).toEqual([["AnyClaims", { value: "Yes", source: "person" }]]);
  });
});

describe("ratingFigureNames", () => {
  it("names each Total, load, and discount question and column, in lower case", () => {
    const set = setWithPages([
      question("GrossTotal", "Total"),
      question("BuildingsLoad", "TotalLoad"),
      question("NoClaimsDiscount", "TotalDiscount"),
      { ...question("WageBill", "Money"), riskGroup: "Liability" },
      question("TP", "MultiPage", [column("Premium", "Total"), column("Excess", "Money")]),
    ]);
    expect([...ratingFigureNames(set)].sort()).toEqual(["buildingsload", "grosstotal", "noclaimsdiscount", "tp_premium"]);
  });
});

describe("ratingFigureNames with table loads", () => {
  // Core keeps a TableLoad default in :initialise (QuoteApi/BLL/ValidationData.cs:99-102), so it is not a rating figure.
  it("leaves out TableLoad and TableDiscount, and quoteAnswers keeps their defaults", () => {
    const set = setWithPages([
      question("SiteLoad", "TableLoad"),
      question("SiteDiscount", "TableDiscount"),
      question("TP", "MultiPage", [column("RowLoad", "TableLoad"), column("RowDiscount", "TableDiscount")]),
      question("GrossTotal", "Total"),
    ]);
    const ratingFigures = ratingFigureNames(set);
    expect([...ratingFigures]).toEqual(["grosstotal"]);
    const given = [
      { questionName: "SiteLoad", value: "5" },
      { questionName: "SiteDiscount", value: "2" },
      { questionName: "TP_RowLoad_Row0", value: "1" },
      { questionName: "TP_RowDiscount_Row0", value: "1" },
      { questionName: "GrossTotal", value: "0" },
    ];
    expect(quoteAnswers(given, draft([]), { today: TODAY, ratingFigures }).map((answer) => answer.questionName)).toEqual([
      "SiteLoad",
      "SiteDiscount",
      "TP_RowLoad_Row#0",
      "TP_RowDiscount_Row#0",
    ]);
  });
});

describe("localDate", () => {
  it("gives the local date as yyyy-MM-dd", () => {
    expect(localDate(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });
});

// Task 9q, sub-task 1a (2026-11-30): the 2313 set on labs stores the default of two DropDown questions with an HTML
// entity, such as "&#163;2,500", while the options are "£2,500". Core's check then refuses Core's own default. A default
// that is not an option, and whose decoded text is exactly one option, goes out as that option. Synthetic values only.
describe("quoteAnswers: a default with an HTML entity", () => {
  const MONEY = ["£2,500", "£5,000", "£7,500"].map((value) => ({ key: value, value }));

  function moneySet() {
    return setOf([
      page("Page1", [
        q("SignsLimit", "DropDown", { options: MONEY }),
        q("OpenLimit", "Radio", { options: MONEY }),
        q("Kind", "FileLookup", { fileLookup: "77" }),
        q("Notes", "Text"),
        q("TP", "MultiPage", { columns: [col("Limit", "DropDown", { options: MONEY })] }),
      ]),
    ]);
  }

  function sent(defaults: QuoteAnswer[], lookups?: ReadonlyMap<string, readonly string[]>): Map<string, string> {
    return byName(quoteAnswers(defaults, draft([]), { today: TODAY, choiceOptions: choiceOptionsOf(moneySet(), lookups) }));
  }

  it("sends the option for a numeric entity", () => {
    expect(sent([{ questionName: "SignsLimit", value: "&#163;2,500" }]).get("SignsLimit")).toBe("£2,500");
  });

  it("sends the option for a named entity, and on a Radio", () => {
    expect(sent([{ questionName: "OpenLimit", value: "&pound;5,000" }]).get("OpenLimit")).toBe("£5,000");
  });

  it("sends the option for a hex entity, and in a table cell", () => {
    expect(sent([{ questionName: "TP_Limit_Row0", value: "&#xA3;7,500" }]).get("TP_Limit_Row#0")).toBe("£7,500");
  });

  it("sends the option of a lookup that was read", () => {
    const lookups = new Map([["77", ["Shop & Flat", "Office"]]]);
    expect(sent([{ questionName: "Kind", value: "Shop &amp; Flat" }], lookups).get("Kind")).toBe("Shop & Flat");
  });

  it("sends an encoded default that matches no option unchanged", () => {
    expect(sent([{ questionName: "SignsLimit", value: "&#163;9,999" }]).get("SignsLimit")).toBe("&#163;9,999");
  });

  it("sends a default that is an option unchanged, also when its decoded text is another option", () => {
    const lookups = new Map([["77", ["Shop &amp; Flat", "Shop & Flat"]]]);
    expect(sent([{ questionName: "Kind", value: "Shop &amp; Flat" }], lookups).get("Kind")).toBe("Shop &amp; Flat");
  });

  it("sends a plain valid default unchanged", () => {
    expect(sent([{ questionName: "SignsLimit", value: "£2,500" }]).get("SignsLimit")).toBe("£2,500");
  });

  it("does not change a default of a question that is not a choice", () => {
    expect(sent([{ questionName: "Notes", value: "&#163;2,500" }]).get("Notes")).toBe("&#163;2,500");
  });

  it("does not change a default when no options are given, as before", () => {
    const answers = byName(quoteAnswers([{ questionName: "SignsLimit", value: "&#163;2,500" }], draft([]), { today: TODAY }));
    expect(answers.get("SignsLimit")).toBe("&#163;2,500");
  });

  it("does not change a default whose decoded text fits an option only after a trim", () => {
    expect(sent([{ questionName: "SignsLimit", value: "&#163;2,500 " }]).get("SignsLimit")).toBe("&#163;2,500 ");
  });

  it("lets the draft win over a fitted default", () => {
    const answers = byName(
      quoteAnswers([{ questionName: "SignsLimit", value: "&#163;2,500" }], draft([["SignsLimit", "£5,000"]]), { today: TODAY, choiceOptions: choiceOptionsOf(moneySet()) }),
    );
    expect(answers.get("SignsLimit")).toBe("£5,000");
  });
});

describe("decodeEntities", () => {
  it("decodes numeric, hex, and named entities, and keeps an unknown entity", () => {
    expect(decodeEntities("&#163;1 &#xA3;2 &pound;3 &amp; &lt;&gt; &quot;&#39; &euro;4 &unknown;")).toBe("£1 £2 £3 & <> \"' €4 &unknown;");
  });

  it("keeps a code point that is out of range", () => {
    expect(decodeEntities("&#99999999;")).toBe("&#99999999;");
    const kept = "&#0; &#1114112; &#xD800; &#xDFFF;";
    expect(decodeEntities(kept)).toBe(kept);
    expect(decodeEntities("&#1; &#x10FFFF; &#xE000;")).toBe("\u0001 \u{10FFFF} \uE000");
  });
});

// Task 35: the copy of the review lists each answer of the body with its source. One function builds both, so the
// list and the body that the quote request sends cannot differ.
describe("sourcedAnswers", () => {
  const defaults = [
    { questionName: "BrokerName", value: "Synthetic Broker" },
    { questionName: "StartDate", value: "Today" },
    { questionName: "Claims_Row1", value: "0" },
    { questionName: "PolicyholderType", value: "- Select -" },
  ];
  const draft = new Map<string, DraftAnswer>([
    ["Claims_Row#1", { value: "1200", source: "case" }],
    ["Insured_Name", { value: "Synthetic Holdings Ltd", source: "fact" }],
    ["YearBuilt", { value: "1990", source: "person" }],
  ]);
  const options = { today: "2026-11-27" };

  it("gives each answer of the body with its source: a default, or the source of the draft answer", () => {
    expect(sourcedAnswers(defaults, draft, options)).toEqual([
      { questionName: "BrokerName", value: "Synthetic Broker", source: "default" },
      { questionName: "StartDate", value: "2026-11-27", source: "default" },
      { questionName: "Claims_Row#1", value: "1200", source: "case" },
      { questionName: "Insured_Name", value: "Synthetic Holdings Ltd", source: "fact" },
      { questionName: "YearBuilt", value: "1990", source: "person" },
    ]);
  });

  it("gives the body of quoteAnswers without the sources", () => {
    const expected = [
      { questionName: "BrokerName", value: "Synthetic Broker" },
      { questionName: "StartDate", value: "2026-11-27" },
      { questionName: "Claims_Row#1", value: "1200" },
      { questionName: "Insured_Name", value: "Synthetic Holdings Ltd" },
      { questionName: "YearBuilt", value: "1990" },
    ];
    expect(quoteAnswers(defaults, draft, options)).toEqual(expected);
    expect(plainAnswers(sourcedAnswers(defaults, draft, options))).toEqual(expected);
    expect(Object.keys(plainAnswers(sourcedAnswers(defaults, draft, options))[0]!)).toEqual(["questionName", "value"]);
  });
});
