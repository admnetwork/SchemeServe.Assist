import { describe, expect, it } from "vitest";
import {
  exportLookups,
  lookupRefsOf,
  originText,
  ratingCsvItems,
  ratingEntriesOf, ratingIdsOf,
  ratingItemsOf,
  resolveLookupRefs,
  type LookupRef,
  type RatingItem,
} from "./rating-lookups";

// Slice 10 Task 17: the lookups that a rating names. Synthetic names only. No value comes from inputs/.

const item = (name: string, parameter: string | null, value: string | null = "Q_Target|Rate"): RatingItem => ({ name, parameter, value });
const byName = (name: string): LookupRef => ({ kind: "name", name });

describe("lookupRefsOf", () => {
  it("takes the lookup from part 1 of the Set*FromLookup actions and their Highest and Lowest forms", () => {
    const names = [
      "SetFeeFromLookup",
      "SetResultFromLookup",
      "SetRateFromLookup",
      "SetCoverFromLookup",
      "SetHighestRateFromLookup",
      "SetHighestCoverFromLookup",
      "SetHighestFeeFromLookup",
      "SetLowestRateFromLookup",
      "SetLowestCoverFromLookup",
      "SetLowestFeeFromLookup",
      "IncludeEndorsementsFromLookup",
    ];
    const items = names.map((name, index) => item(name, `Q_Key|Synth Lookup ${index}`));
    expect(lookupRefsOf(items)).toEqual(names.map((_name, index) => byName(`Synth Lookup ${index}`)));
  });

  it("takes the lookup from part 0 of SetNextValueFromLookupAndDelete", () => {
    expect(lookupRefsOf([item("SetNextValueFromLookupAndDelete", "Synth Queue", "Q_Next")])).toEqual([byName("Synth Queue")]);
  });

  it("takes the lookup of each condition that reads one, at its position", () => {
    const items = [
      item("AnswerLookup", "Q_Key|Synth Answer Lookup", "D"),
      item("AnswerPostcodeArea", "Q_Postcode|Synth Areas", "NE"),
      item("BrokerPostcodeArea", "Synth Broker Areas", "NE"),
      item("ClientPostcodeArea", "Synth Client Areas", "NE"),
      item("ClientPostcodeFull", "Synth Full Postcodes", "NE1 1AA"),
      item("TableRowLookup", "Q_Table|0|Synth Table Lookup", "NE1"),
    ];
    expect(lookupRefsOf(items)).toEqual(
      ["Synth Answer Lookup", "Synth Areas", "Synth Broker Areas", "Synth Client Areas", "Synth Full Postcodes", "Synth Table Lookup"].map(byName),
    );
  });

  it("matches the condition and action names with no regard to case", () => {
    expect(lookupRefsOf([item("SetCoverFromLookUp", "Q_Key|Synth Cover"), item("answerlookup", "Q_Key|Synth Answer", "D")])).toEqual([
      byName("Synth Cover"),
      byName("Synth Answer"),
    ]);
  });

  it("strips a [column] suffix, and gives a numeric name as a lookup id", () => {
    expect(lookupRefsOf([item("SetRateFromLookup", "Q_Key|Synth Commission Rates[Rate]"), item("SetFeeFromLookup", "Q_Key|3302[Fee]"), item("AnswerLookup", "Q_Key|3303", "D")])).toEqual([
      byName("Synth Commission Rates"),
      { kind: "id", id: 3302 },
      { kind: "id", id: 3303 },
    ]);
  });

  it("keeps the exact text of a name, outer spaces included, because the engine does not trim it", () => {
    expect(lookupRefsOf([item("SetRateFromLookup", "Q_Key| Synth Spaced ")])).toEqual([byName(" Synth Spaced ")]);
  });

  it("gives each lookup once, in the order of first use", () => {
    const items = [item("SetRateFromLookup", "Q_Key|Synth B"), item("SetFeeFromLookup", "Q_Other|Synth A"), item("SetRateFromLookup", "Q_Key|Synth B")];
    expect(lookupRefsOf(items)).toEqual([byName("Synth B"), byName("Synth A")]);
  });

  it("skips a NOT_USED parameter, a NOT_USED value, a part that is not there, and an empty name", () => {
    const items = [
      item("SetRateFromLookup", "NOT_USED"),
      item("SetRateFromLookup", "Q_Key|Synth Unused Row", "NOT_USED"),
      item("SetRateFromLookup", "Q_Key"),
      item("SetRateFromLookup", null),
      item("SetRateFromLookup", "Q_Key|"),
      item("TableRowLookup", "Q_Table|0", "NE1"),
    ];
    expect(lookupRefsOf(items)).toEqual([]);
  });

  it("gives nothing for the postcode peril services, formulas, and other names", () => {
    const items = [
      item("PostcodePerilsLookup", "Q_Postcode|Synth Service"),
      item("PostcodePerilsInsurerLookup", "Q_Postcode|Synth Service"),
      item("SetRate", "Q_Key|Synth Not A Lookup"),
      item("EvaluateFormula", "Q_Key|Synth Not A Lookup"),
      item("GetAnswer", "Q_Key|Synth Not A Lookup"),
    ];
    expect(lookupRefsOf(items)).toEqual([]);
  });
});

describe("ratingItemsOf", () => {
  // The shape of GET /ratings/{id}: Rating with tables, rows, conditions, and actions (RatingsApi/Models/Rating.cs).
  const rating = {
    ratingId: 901,
    schemeId: 55,
    insurerId: 5,
    riskGroupId: 0,
    recordType: "FirstPremium",
    tables: [
      {
        runIndex: 0,
        rows: [
          {
            conditions: [{ name: "AnswerLookup", parameter: "Q_Key|Synth Answer", value: "D", columnIndex: 0 }],
            actions: [{ name: "SetRateFromLookup", parameter: "Q_Key|Synth Commission Rates", value: "Q_Rate|Rate", columnIndex: 1 }],
          },
        ],
      },
      { runIndex: 1, rows: [{ conditions: [], actions: [{ name: "SetRate", parameter: null, value: "1", columnIndex: 0 }] }] },
    ],
  };

  it("gives every condition and action of every row", () => {
    expect(ratingItemsOf(rating)).toEqual([
      { name: "AnswerLookup", parameter: "Q_Key|Synth Answer", value: "D" },
      { name: "SetRateFromLookup", parameter: "Q_Key|Synth Commission Rates", value: "Q_Rate|Rate" },
      { name: "SetRate", parameter: null, value: "1" },
    ]);
  });

  it("gives undefined for a rating that is not in the expected form", () => {
    expect(ratingItemsOf(null)).toBeUndefined();
    expect(ratingItemsOf({ tables: "x" })).toBeUndefined();
    expect(ratingItemsOf({ tables: [{ rows: [{ conditions: [{ parameter: "a|b" }], actions: [] }] }] })).toBeUndefined();
  });
});

describe("ratingCsvItems", () => {
  it("reads the form of Core's CSV writer: quoted Name:Parameter headers, quoted values, and tables split by # lines", () => {
    const csv = [
      '"AnswerLookup:Q_Key|Synth Answer","SetRateFromLookup:Q_Key|Synth Commission Rates"',
      '"D","Q_Rate|Rate"',
      "",
      "#".repeat(80),
      '"SetNextValueFromLookupAndDelete:Synth Queue"',
      '"Q_Next"',
      "",
    ].join("\r\n");
    expect(lookupRefsOf(ratingCsvItems(csv))).toEqual([byName("Synth Answer"), byName("Synth Commission Rates"), byName("Synth Queue")]);
  });

  it("keeps a comma and a doubled quote within a quoted cell, and drops a part after a second colon", () => {
    const csv = ['"SetFeeFromLookup:Q_Key|Synth Fees, Main:extra",SetRate', '"Q_Fee|Fee ""A""",1'].join("\n");
    expect(ratingCsvItems(csv)).toEqual([
      { name: "SetFeeFromLookup", parameter: "Q_Key|Synth Fees, Main", value: 'Q_Fee|Fee "A"' },
      { name: "SetRate", parameter: null, value: "1" },
    ]);
  });

  it("skips spaces and control characters at the start of an unquoted cell, as the engine does", () => {
    const csv = ['SetRate, SetFeeFromLookup:Q_Key|Synth Fees,\t"AnswerLookup:Q_Key|Synth Answer"', "1,  Q_Fee|Fee, D"].join("\n");
    expect(ratingCsvItems(csv)).toEqual([
      { name: "SetRate", parameter: null, value: "1" },
      { name: "SetFeeFromLookup", parameter: "Q_Key|Synth Fees", value: "Q_Fee|Fee" },
      { name: "AnswerLookup", parameter: "Q_Key|Synth Answer", value: "D" },
    ]);
  });

  it("drops a row whose first cell is empty, as the engine does", () => {
    const csv = ['"SetRate","SetFeeFromLookup:Q_Key|Synth Fees"', '"","Q_Fee|Fee"', ',Q_Fee|Other', '"2","Q_Fee|Kept"'].join("\n");
    expect(ratingCsvItems(csv)).toEqual([
      { name: "SetRate", parameter: null, value: "2" },
      { name: "SetFeeFromLookup", parameter: "Q_Key|Synth Fees", value: "Q_Fee|Kept" },
    ]);
  });

  it("gives no item for a table with a header and no rows", () => {
    expect(ratingCsvItems('"SetRateFromLookup:Q_Key|Synth Header Only"\n')).toEqual([]);
  });
});

describe("ratingIdsOf", () => {
  // The shape of an item of GET /ratings?schemes={id}: RatingScheme (RatingsApi/Models/RatingScheme.cs).
  const ratingScheme = {
    schemeId: 55,
    recordTypes: {
      firstPremium: { main: [{ ratingId: 901, insurerId: 5 }], riskGroups: { "12": [{ ratingId: 902, insurerId: 5 }, { ratingId: 903, insurerId: 6 }] } },
      adjustment: { main: [{ ratingId: 901, insurerId: 5 }], riskGroups: {} },
      renewal: { main: [], riskGroups: {} },
    },
  };

  it("gives each rating id of the scheme once", () => {
    expect(ratingIdsOf([ratingScheme], 55)).toEqual([901, 902, 903]);
  });

  it("gives none for another scheme, and undefined for an item in another form", () => {
    expect(ratingIdsOf([ratingScheme], 56)).toEqual([]);
    expect(ratingIdsOf([{ schemeId: 55, recordTypes: { firstPremium: { main: [{ ratingId: "x" }], riskGroups: {} } } }], 55)).toBeUndefined();
  });
});

describe("ratingEntriesOf", () => {
  it("gives each place of a rating, with its insurer, risk group, record type, and dates", () => {
    const main = { ratingId: 901, insurerId: 5, effectiveFromDate: "2026-01-01T00:00:00" };
    const item = { schemeId: 55, recordTypes: { firstPremium: { main: [main], riskGroups: { "12": [{ ratingId: 902, insurerId: 6, effectiveToDate: "2026-12-31T00:00:00" }] } }, renewal: { main: [main], riskGroups: {} } } };
    expect(ratingEntriesOf([item], 55)).toEqual([
      { ratingId: 901, insurerId: 5, riskGroupId: null, recordType: "firstPremium", effectiveFromDate: "2026-01-01T00:00:00" },
      { ratingId: 902, insurerId: 6, riskGroupId: 12, recordType: "firstPremium", effectiveToDate: "2026-12-31T00:00:00" },
      { ratingId: 901, insurerId: 5, riskGroupId: null, recordType: "renewal", effectiveFromDate: "2026-01-01T00:00:00" },
    ]);
    expect(ratingEntriesOf([item], 56)).toEqual([]);
    expect(ratingEntriesOf([{ schemeId: 55 }], 55)).toBeUndefined();
  });
});

describe("resolveLookupRefs", () => {
  const account = [
    { dataLookupId: 3301, displayName: "Synth Commission Rates" },
    { dataLookupId: 3302, displayName: "Synth Twin" },
    { dataLookupId: 3303, displayName: "Synth Twin" },
    { dataLookupId: 3304, displayName: "Synth Case" },
    { dataLookupId: 3305, displayName: "synth case" },
    { dataLookupId: 3306, displayName: "Synth Lower" },
    { dataLookupId: 3307, displayName: "Synth Trailing  " },
    { dataLookupId: 3308, displayName: "Synth Space" },
    { dataLookupId: 3309, displayName: "Synth Space " },
  ];

  it("matches the exact name, a name with other trailing spaces, or a name with another case, and reads an id as it is", () => {
    const refs: LookupRef[] = [byName("Synth Commission Rates"), byName("Synth Trailing"), byName("SYNTH LOWER "), { kind: "id", id: 3399 }];
    expect(resolveLookupRefs(refs, account)).toEqual({
      found: [
        { id: 3301, name: "Synth Commission Rates" },
        { id: 3307, name: "Synth Trailing" },
        { id: 3306, name: "SYNTH LOWER " },
        { id: 3399, name: "" },
      ],
      missing: [],
      ambiguous: [],
    });
  });

  it("does not ignore leading spaces, because SQL equality does not", () => {
    expect(resolveLookupRefs([byName(" Synth Lower")], account)).toEqual({ found: [], missing: [" Synth Lower"], ambiguous: [] });
  });

  it("gives a name with no match as missing, and a name with more than one match as ambiguous", () => {
    expect(resolveLookupRefs([byName("Synth Absent"), byName("Synth Twin"), byName("SYNTH CASE")], account)).toEqual({
      found: [],
      missing: ["Synth Absent"],
      ambiguous: ["Synth Twin", "SYNTH CASE"],
    });
  });

  it("gives an exact match as ambiguous when a variant in case or trailing spaces also exists, because the engine picks one", () => {
    expect(resolveLookupRefs([byName("synth case"), byName("Synth Space")], account)).toEqual({
      found: [],
      missing: [],
      ambiguous: ["synth case", "Synth Space"],
    });
  });

  it("gives one lookup once when two names find it", () => {
    expect(resolveLookupRefs([byName("Synth Lower"), byName("synth lower"), { kind: "id", id: 3306 }], account).found).toEqual([{ id: 3306, name: "Synth Lower" }]);
  });
});

describe("exportLookups", () => {
  const account = [
    { dataLookupId: 3301, displayName: "Synth Set Lookup" },
    { dataLookupId: 3310, displayName: "Synth Commission Rates" },
    { dataLookupId: 3311, displayName: "Synth Picked" },
  ];

  it("joins the set, the rules, the ratings, the rating files, and the picks, once each, with the origins of each", () => {
    const joined = exportLookups({
      setIds: [3301],
      ruleIds: [3301, 3302],
      ratingRefs: [byName("Synth Set Lookup"), byName("Synth Commission Rates"), byName("Synth Absent")],
      fileRefs: [byName("Synth Commission Rates"), byName("Synth Absent")],
      picked: [3311, 3310],
      account,
      ratings: "read",
    });
    expect(joined.ids).toEqual([3301, 3302, 3310, 3311]);
    expect(originText(joined.origins.get(3301) ?? [])).toBe("set, rule, rating");
    expect(originText(joined.origins.get(3310) ?? [])).toBe("rating, rating file, picked");
    expect(joined.sources).toEqual({
      ratings: "read",
      lookups: new Map([
        [3301, ["rating"]],
        [3310, ["rating", "rating-file", "picked"]],
        [3311, ["picked"]],
      ]),
      unresolved: [{ name: "Synth Absent", why: "missing" }],
    });
  });

  it("gives no lookup for nothing, and keeps the ratings state", () => {
    expect(exportLookups({ setIds: [], ruleIds: [], ratingRefs: [], fileRefs: [], picked: [], account, ratings: "unread" })).toEqual({
      ids: [],
      origins: new Map(),
      sources: { ratings: "unread", lookups: new Map(), unresolved: [] },
    });
  });
});
