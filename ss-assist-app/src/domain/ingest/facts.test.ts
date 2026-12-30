import { describe, expect, it } from "vitest";
import { foldQuote, foldWhiteSpace, isDestination, mergeSameFacts, parseMapping, QUOTE_WINDOW_LINES, quoteFinder, quoteMatcher, quotePieces, submissionFinder, type Fact } from "./facts";

// Synthetic values only. No value comes from inputs/.

// The time limit of the quoteFinder speed tests. Each of these tests takes about 150 ms on a machine with no other load.
// CI runs all test files in parallel, and that load can double the time. A search that is not near linear takes
// seconds at these text sizes. Review O2 measured about 0.4 s for the old search at the smallest size, and four times
// as long at twice the size. So 1,000 ms keeps a wide margin and still finds that type of regression.
const SPEED_LIMIT_MS = 1000;
// The time-out of a speed test. It is for three runs on a machine with load. Each run builds a new long text finder,
// and that build is not in the timed part.
const SPEED_TEST_TIMEOUT_MS = 30_000;

// The shortest time of three runs of timed, in milliseconds. Each run gets a new value from setup, so each run includes
// the first read of the fold. The shortest run removes most of the delay from a pause of the test process.
function fastestMs<T>(setup: () => T, timed: (value: T) => void): number {
  let fastest = Infinity;
  for (let run = 0; run < 3; run++) {
    const value = setup();
    const started = performance.now();
    timed(value);
    fastest = Math.min(fastest, performance.now() - started);
  }
  return fastest;
}

function fact(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { id: "f1", topic: "client", label: "Proposer", value: "Mr Alan Example", source: "submission", quote: "Proposer: Mr Alan Example", ...overrides };
}

function mapped(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { factId: "f1", state: "mapped", destination: { kind: "question", name: "Client_Name" }, value: "Mr Alan Example", ...overrides };
}

function mapping(facts: unknown[], dispositions: unknown[]): Record<string, unknown> {
  return { facts, dispositions };
}

describe("parseMapping", () => {
  it("reads a mapping with each state and each destination kind", () => {
    const result = parseMapping(
      mapping(
        [fact(), fact({ id: "f2" }), fact({ id: "f3" }), fact({ id: "f4" }), fact({ id: "f5" }), fact({ id: "f6" }), fact({ id: "f7" }), fact({ id: "f8" }), fact({ id: "f9" })],
        [
          mapped({ value: { Title: "Mr", Firstname: "Alan", Surname: "Example" }, conversion: null }),
          mapped({ factId: "f2", destination: { kind: "part", name: "Client_Name", part: "Surname" }, value: "Example", conversion: "The surname only." }),
          mapped({ factId: "f3", destination: { kind: "cell", table: "MP", column: "PropertyType", row: 0 }, value: "Residential - Flats" }),
          mapped({ factId: "f4", destination: { kind: "client", type: "ContactName" } }),
          mapped({ factId: "f5", destination: { kind: "cover", field: "inceptionDate" }, value: "2026-12-01" }),
          { factId: "f6", state: "not mapped", reason: "No question asks it." },
          { factId: "f7", state: "needs clarification", question: "Which option fits?" },
          { factId: "f8", state: "not relevant", reason: "A greeting." },
          { factId: "f9", state: "replaced", reason: "A later figure.", replacedBy: "f2" },
        ],
      ),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.mapping.facts).toHaveLength(9);
    expect(result.mapping.dispositions[0]).toEqual({
      factId: "f1",
      state: "mapped",
      destination: { kind: "question", name: "Client_Name" },
      value: { Title: "Mr", Firstname: "Alan", Surname: "Example" },
    });
    expect(result.mapping.dispositions[1]).toMatchObject({ conversion: "The surname only." });
    expect(result.mapping.dispositions[2]).toMatchObject({ destination: { kind: "cell", table: "MP", column: "PropertyType", row: 0 } });
    expect(result.mapping.dispositions[8]).toEqual({ factId: "f9", state: "replaced", reason: "A later figure.", replacedBy: "f2" });
  });

  it("reads a clarification with a destination, and one with a null destination", () => {
    const result = parseMapping(
      mapping(
        [fact(), fact({ id: "f2" })],
        [
          { factId: "f1", state: "needs clarification", question: "Which option fits?", destination: { kind: "cell", table: "MP", column: "ConstructionRoof", row: 0 } },
          { factId: "f2", state: "needs clarification", question: "Which question?", destination: null },
        ],
      ),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.mapping.dispositions).toEqual([
      { factId: "f1", state: "needs clarification", question: "Which option fits?", destination: { kind: "cell", table: "MP", column: "ConstructionRoof", row: 0 } },
      { factId: "f2", state: "needs clarification", question: "Which question?" },
    ]);
  });

  it("refuses a clarification with a destination that is not valid", () => {
    const value = mapping([fact()], [{ factId: "f1", state: "needs clarification", question: "q", destination: { kind: "page", name: "Page1" } }]);
    expect(parseMapping(value).ok).toBe(false);
  });

  it.each([
    ["an extra field on the mapping", { ...mapping([fact()], [mapped()]), notes: "x" }],
    ["an extra field on a fact", mapping([fact({ confidence: 0.9 })], [mapped()])],
    ["an extra field on a disposition", mapping([fact()], [mapped({ reason: "x" })])],
    ["an extra field on a destination", mapping([fact()], [mapped({ destination: { kind: "question", name: "A", row: 1 } })])],
    ["a field of another state", mapping([fact()], [{ factId: "f1", state: "not mapped", reason: "r", question: "q" }])],
  ])("refuses %s", (_name, value) => {
    const result = parseMapping(value);
    expect(result.ok).toBe(false);
  });

  it.each([
    ["the facts list", { dispositions: [] }],
    ["a fact quote", mapping([{ ...fact(), quote: undefined }], [])],
    ["a fact id", mapping([{ ...fact(), id: undefined }], [])],
    ["a mapped value", mapping([fact()], [{ ...mapped(), value: undefined }])],
    ["a mapped destination", mapping([fact()], [{ ...mapped(), destination: undefined }])],
    ["a reason", mapping([fact()], [{ factId: "f1", state: "not relevant" }])],
    ["a clarification question", mapping([fact()], [{ factId: "f1", state: "needs clarification" }])],
    ["the id that replaces a fact", mapping([fact()], [{ factId: "f1", state: "replaced", reason: "r" }])],
    ["a cell row", mapping([fact()], [mapped({ destination: { kind: "cell", table: "MP", column: "A" } })])],
  ])("refuses a missing field: %s", (_name, value) => {
    expect(parseMapping(value).ok).toBe(false);
  });

  it.each([
    ["an unknown state", mapping([fact()], [{ factId: "f1", state: "superseded", reason: "r" }])],
    ["an unknown destination kind", mapping([fact()], [mapped({ destination: { kind: "page", name: "Page1" } })])],
    ["an unknown client type", mapping([fact()], [mapped({ destination: { kind: "client", type: "Nickname" } })])],
    ["an unknown cover field", mapping([fact()], [mapped({ destination: { kind: "cover", field: "renewalDate" } })])],
    ["an unknown source", mapping([fact({ source: "email" })], [])],
    ["a negative row", mapping([fact()], [mapped({ destination: { kind: "cell", table: "MP", column: "A", row: -1 } })])],
    ["a row that is not a whole number", mapping([fact()], [mapped({ destination: { kind: "cell", table: "MP", column: "A", row: 0.5 } })])],
    ["a value that is a number", mapping([fact()], [mapped({ value: 12 })])],
    ["a part value that is not text", mapping([fact()], [mapped({ value: { Title: 1 } })])],
    ["an empty part list", mapping([fact()], [mapped({ value: {} })])],
    ["a fact id that is not an identifier", mapping([fact({ id: "f 1" })], [])],
    ["an empty quote", mapping([fact({ quote: "  " })], [])],
    ["two facts with one id", mapping([fact(), fact()], [])],
  ])("refuses %s", (_name, value) => {
    expect(parseMapping(value).ok).toBe(false);
  });

  it.each([
    ["undefined", undefined],
    ["null", null],
    ["a string", "{}"],
    ["an array", []],
    ["a facts list that is an object", { facts: {}, dispositions: [] }],
    ["a fact that is null", mapping([null], [])],
    ["a disposition that is a string", mapping([fact()], ["mapped"])],
    ["a destination that is null", mapping([fact()], [mapped({ destination: null })])],
  ])("gives an error and does not throw for %s", (_name, value) => {
    const result = parseMapping(value);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.length).toBeGreaterThan(0);
  });

  it("names the place of each error", () => {
    const result = parseMapping(mapping([fact(), fact({ id: "f2", label: 3 })], [{ factId: "f1", state: "guess" }]));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toEqual(expect.arrayContaining([expect.stringContaining("facts[1]"), expect.stringContaining("dispositions[0]")]));
  });
});

it("names no fact id in an error", () => {
  const result = parseMapping(mapping([fact({ id: "fact-alpha" }), fact({ id: "fact-alpha" })], []));
  expect(result.ok).toBe(false);
  if (!result.ok) for (const error of result.errors) expect(error).not.toContain("fact-alpha");
});

describe("foldWhiteSpace", () => {
  it("folds each run of white space to one space and trims the ends", () => {
    expect(foldWhiteSpace("  The client\n is an \t individual. ")).toBe("The client is an individual.");
  });
});

// The real E3 run of 2026-11-27 lost 65 of 66 quotes of one submission. The submission is a markdown definition list:
// each term is on its own line, and its definition is on the next line after ": ". The model wrote "Term: value", or
// "Term? value" when the term ends with a question mark. Synthetic values only.
describe("foldQuote", () => {
  it("folds a definition marker to a colon after the term, as a reader sees the pair", () => {
    expect(foldQuote("Broker firm\n: Synthetic Brokers Ltd")).toBe("Broker firm: Synthetic Brokers Ltd");
    expect(foldQuote("Broker firm  \r\n  :\tSynthetic   Brokers Ltd")).toBe("Broker firm: Synthetic Brokers Ltd");
    expect(foldQuote("Broker firm: Synthetic Brokers Ltd")).toBe("Broker firm: Synthetic Brokers Ltd");
  });

  it("drops the definition marker after a term that ends with a question mark", () => {
    expect(foldQuote("Holding broker?\n: Yes")).toBe("Holding broker? Yes");
    expect(foldQuote("Holding broker? Yes")).toBe("Holding broker? Yes");
  });

  it("folds white space as foldWhiteSpace does when the text has no definition marker", () => {
    for (const text of ["  The client\n is an \t individual. ", "Start: 10:30", "a\n:b", "Rent: 500", "| Roof | Thatch |", "\n: Yes"]) {
      expect(foldQuote(text), text).toBe(foldWhiteSpace(text));
    }
  });

  it("keeps a colon that has no line break before it, and keeps a word change", () => {
    // The new fold alone rejects "Rent : 500". quoteMatcher accepts it under the old fold (review R1).
    expect(foldQuote("Rent : 500")).not.toBe(foldQuote("Rent\n: 500"));
    expect(foldQuote("Holding broker?: Yes")).not.toBe(foldQuote("Holding broker?\n: Yes"));
    expect(foldQuote("Broker firm\n: Synthetic Brokers Ltd")).not.toBe(foldQuote("Broker firm: Synthetic Broker Ltd"));
  });
});

// Review R1: a quote is in the submission when it matches under the old fold (white space only) or the new fold
// (with the definition marker). The old fold accepted "Term : definition" and "Term? : definition".
describe("quoteMatcher", () => {
  const LIST = "Sum insured\n: 500000\n\nFlood?\n: No\n";

  it("accepts a quote under the old fold or the new fold", () => {
    const found = quoteMatcher(LIST);
    for (const quote of ["Sum insured : 500000", "Flood? : No", "Sum insured: 500000", "Flood? No", "Sum insured\n: 500000", "500000"]) {
      expect(found(quote), quote).toBe(true);
    }
  });

  it("refuses a quote that matches under neither fold", () => {
    const found = quoteMatcher(LIST);
    for (const quote of ["Sum insured 500000", "Sum insured: 600000", "Rent : 500"]) {
      expect(found(quote), quote).toBe(false);
    }
    expect(quoteMatcher("abc")("   ")).toBe(false);
  });

  // E3 run 6 (2026-11-28): the model quoted a pair as "Term?: definition" when the term ends with a question mark.
  // Nic chose to accept this form too. Synthetic values only.
  it("accepts a definition-list pair as \"Term?: definition\" when the term ends with a question mark", () => {
    const found = quoteMatcher("Intro\n\nListed?\n: No\n\nSum insured\n: 500000\n");
    for (const quote of ["Listed?: No", "Listed? No", "Listed? : No", "Listed?\n: No", "Sum insured: 500000", "Intro Listed?: No"]) {
      expect(found(quote), quote).toBe(true);
    }
  });

  it("refuses \"Term?: definition\" when the text has a different value, or no definition marker at that place", () => {
    expect(quoteMatcher("Listed?\n: No")("Listed?: Yes")).toBe(false);
    // No line break before the colon, or no colon at all: the colon is not a definition marker.
    expect(quoteMatcher("Listed? No")("Listed?: No")).toBe(false);
    expect(quoteMatcher("Listed? : No")("Listed?: No")).toBe(false);
    // A colon with no white space after it is not a definition marker.
    expect(quoteMatcher("Listed?\n:No")("Listed?: No")).toBe(false);
    // A marker at the start of the text does not change.
    expect(quoteMatcher("\n: No")("?: No")).toBe(false);
  });
});

// Task 9j (Nic, 2026-11-28): in a PDF transcript in layout mode, a label can stand between the lines of its value. A
// fact then quotes the value in pieces. Code keeps the fact only when each piece is in the text, in order, and all
// pieces are near each other. A synthetic address only.
// Task 9n, sub-task 6: the transcript puts the boxes of a wrapped label on the upper line of the pair (Task 9m). A quote
// with the label before the marks and the marks as the first piece, and the rest of the label as the next piece, passes.
// A quote with the marks after the last line of the label does not. Synthetic text only.
describe("quoteMatcher: tick marks in the middle of a wrapped label", () => {
  const TRANSCRIPT = ["Page 2", "Have you had any losses in the        [ ] [x]", "last 5 years?", "Any convictions?                      [ ] [x]"].join("\n");

  it("accepts the label up to the marks as quote and the rest of the label as a quoteMore piece", () => {
    expect(quoteMatcher(TRANSCRIPT)(["Have you had any losses in the [ ] [x]", "last 5 years?"])).toBe(true);
  });

  // Task 9x: the wrapped-label fold accepts the whole label, then the marks, as one quote. Task 9ac: it also accepts
  // the start of the label, then the rest of the label with the marks, as two pieces. Other splits stay refused.
  it("accepts the marks after the whole label as one quote, or after the rest of the label as a second piece", () => {
    expect(quoteMatcher(TRANSCRIPT)("Have you had any losses in the last 5 years? [ ] [x]")).toBe(true);
    expect(quoteMatcher(TRANSCRIPT)(["Have you had any losses in the", "last 5 years? [ ] [x]"])).toBe(true);
    expect(quoteMatcher(TRANSCRIPT)(["Have you had any losses", "in the last 5 years? [ ] [x]"])).toBe(false);
  });
});

// Task 9p, sub-task 2: the same layout holds any value, such as an amount, on the first line of a wrapped label. The
// quote of extract-facts rule 11 passes. Task 9x accepts the label-then-value form as one quote, and Task 9ah accepts it in
// pieces. Synthetic text only.
describe("quoteMatcher: a value in the middle of a wrapped label", () => {
  const TRANSCRIPT = ["Page 3", "Annual takings (coming       75,500", "year) (£):", "Staff on site:                3"].join("\n");

  it("accepts the label up to the value as quote and the rest of the label as a quoteMore piece", () => {
    expect(quoteMatcher(TRANSCRIPT)(["Annual takings (coming       75,500", "year) (£):"])).toBe(true);
    expect(quoteMatcher(TRANSCRIPT)(["Annual takings (coming 75,500", "year) (£):"])).toBe(true);
  });

  // Task 9x accepts the whole label, then the value, as one quote (the wrapped-label fold). Task 9ah accepts the same
  // fold in pieces. Other orders stay refused.
  it("accepts the value after the last line of the label in pieces, and refuses other orders", () => {
    expect(quoteMatcher(TRANSCRIPT)(["Annual takings (coming", "year) (£):", "75,500"])).toBe(true);
    expect(quoteMatcher(TRANSCRIPT)(["Annual takings (coming year) (£):", "75,500"])).toBe(true);
    expect(quoteMatcher(TRANSCRIPT)(["year) (£):", "Annual takings (coming", "75,500"])).toBe(false);
  });
});

// Task 9x, sub-task 1: the wrapped-label fold. The submission has a line "<A> <gap> <V>" and the next text line "<B>"
// (or B over two lines). The quote "<A> <B> <V>" proves V. Nothing of either line may be left out or moved. Synthetic text.
describe("quoteFinder: the wrapped-label fold", () => {
  const PAGE = [
    "Page 2",
    "Year business established       2019",
    "(yyyy):",
    "Turnover (next twelve           180,000",
    "months) (£):",
    "All staff (inc. casual,         No",
    "trainees, apprentices) paid",
    "below the tax threshold:",
    "Loss of Licence",
    "Sum insured                     75,000",
    "(£)",
    "Footer line",
  ].join("\n");
  const find = quoteFinder(PAGE);
  const match = quoteMatcher(PAGE);

  it("accepts the whole label, then the value", () => {
    expect(match("Year business established (yyyy): 2019")).toBe(true);
    expect(match("Turnover (next twelve months) (£): 180,000")).toBe(true);
  });

  it("accepts the rest of the label over two lines", () => {
    expect(match("All staff (inc. casual, trainees, apprentices) paid below the tax threshold: No")).toBe(true);
    // Known limit: the rest can stop at any of its lines, so the last lines of a label can be left out, up to 7 of 8
    // lines (Task 9aj). The value still stands on the first line of the label.
    expect(match("All staff (inc. casual, trainees, apprentices) paid: No")).toBe(true);
  });

  it("accepts a colon that the model adds between the label and the value", () => {
    expect(match("Sum insured (£) 75,000")).toBe(true);
    expect(match("Sum insured (£): 75,000")).toBe(true);
  });

  it("accepts the fold as one piece of a quote in pieces", () => {
    expect(match(["Loss of Licence", "Sum insured (£): 75,000"])).toBe(true);
    expect(match(["Loss of Licence", "Sum insured (£) 75,000"])).toBe(true);
    // The next piece starts after the rest of the label, not after the value.
    expect(match(["Year business established (yyyy): 2019", "Turnover (next twelve"])).toBe(true);
    expect(match(["Year business established (yyyy): 2019", "(yyyy):"])).toBe(false);
  });

  it("gives the span from the start of the label to the end of the value", () => {
    const start = PAGE.indexOf("Year business established");
    const end = PAGE.indexOf("2019") + "2019".length;
    expect(find("Year business established (yyyy): 2019")).toEqual([{ start, end, line: 2 }]);
    const pieces = find(["Loss of Licence", "Sum insured (£): 75,000"]);
    expect(pieces?.[1]).toEqual({ start: PAGE.indexOf("Sum insured"), end: PAGE.indexOf("75,000") + "75,000".length, line: 10 });
  });

  it("refuses a word of the first or the next line that is left out", () => {
    expect(match("Year business (yyyy): 2019")).toBe(false);
    expect(match("Year business established: 2019")).toBe(false);
    expect(match("Turnover (next twelve) (£): 180,000")).toBe(false);
    expect(match("All staff (inc. trainees, apprentices) paid below the tax threshold: No")).toBe(false);
    expect(match("Year business established (yyyy) 2019")).toBe(false);
  });

  it("refuses another value or another order", () => {
    expect(match("Year business established (yyyy): 2018")).toBe(false);
    expect(match("(yyyy): Year business established 2019")).toBe(false);
    expect(match("Year business established 2019 (yyyy): 2019")).toBe(false);
    // Text before or after the fold in the same piece.
    expect(match("Page 2 Year business established (yyyy): 2019")).toBe(false);
    expect(match("Year business established (yyyy): 2019 Turnover")).toBe(false);
  });

  it("refuses a value that is not on the first line of the label", () => {
    const text = ["Year business established", "(yyyy):", "Other year                      2019"].join("\n");
    expect(quoteMatcher(text)("Year business established (yyyy): 2019")).toBe(false);
  });

  it("refuses a first line with two values", () => {
    const text = ["Turnover (next twelve     150,000     180,000", "months) (£):"].join("\n");
    expect(quoteMatcher(text)("Turnover (next twelve months) (£): 180,000")).toBe(false);
    expect(quoteMatcher(text)("Turnover (next twelve 150,000 months) (£): 180,000")).toBe(false);
  });

  it("refuses a value after a single space, with no column gap", () => {
    const text = ["Year business established 2019", "(yyyy):"].join("\n");
    expect(quoteMatcher(text)("Year business established (yyyy): 2019")).toBe(false);
  });

  it("refuses the rest of the label when it is not the next text line", () => {
    const text = ["Year business established       2019", "Trade: Cafe", "(yyyy):"].join("\n");
    expect(quoteMatcher(text)("Year business established (yyyy): 2019")).toBe(false);
    // A next line with a column gap holds another column, so it is not the rest of the label.
    const columns = ["Year business established       2019", "(yyyy):     Trade   Cafe"].join("\n");
    expect(quoteMatcher(columns)("Year business established (yyyy): 2019")).toBe(false);
    // Task 9aj: the rest of the label can be up to 8 lines, so three lines match now.
    const long = ["All staff (inc.         No", "casual,", "trainees)", "paid:"].join("\n");
    expect(quoteMatcher(long)("All staff (inc. casual, trainees) paid: No")).toBe(true);
  });

  it("skips one blank line between the first line and the rest of the label", () => {
    const text = ["Year business established       2019", "   ", "(yyyy):"].join("\n");
    expect(quoteMatcher(text)("Year business established (yyyy): 2019")).toBe(true);
  });
});

// Task 9aj: a long question that wraps over more than two lines, with its answer on the first line after a column gap.
// The rest of the label B is up to 8 lines with text, each with one part. A line with a column gap, a run of more than
// one blank line, or a page marker ends B. Synthetic text only.
describe("quoteFinder: a long wrapped question", () => {
  const LINES = [
    "      Have you, any other person                    No",
    "      whose property is to be",
    "      insured or any other person",
    "      normally residing at the",
    "      insured address ever had a claim declined?",
  ];
  const PAGE = ["Page 3", "Declarations", ...LINES, "      Any other declaration                         Yes", "Footer line"].join("\n");
  const find = quoteFinder(PAGE);
  const match = quoteMatcher(PAGE);
  const A = "Have you, any other person";
  const B = "whose property is to be insured or any other person normally residing at the insured address ever had a claim declined?";
  const V = "No";
  const QUESTION = `${A} ${B}`;

  it("accepts the whole question, then the answer, as one quote", () => {
    expect(match(`${QUESTION} ${V}`)).toBe(true);
    expect(match(`${QUESTION}: ${V}`)).toBe(true);
  });

  it("accepts the whole question and the answer in the piece forms of Task 9ah", () => {
    expect(match([A, B, V])).toBe(true);
    expect(match([A, `${B}:`, V])).toBe(true);
    expect(match([A, `${B} ${V}`])).toBe(true);
    expect(match([QUESTION, V])).toBe(true);
    expect(match(["Declarations", A, B, V])).toBe(true);
  });

  it("gives the span from the start of the question to the end of the answer", () => {
    const start = PAGE.indexOf(A);
    const valueStart = PAGE.indexOf(`${V}\n`);
    const end = valueStart + V.length;
    const restStart = PAGE.indexOf("whose property");
    const restEnd = PAGE.indexOf("declined?") + "declined?".length;
    expect(find(`${QUESTION} ${V}`)).toEqual([{ start, end, line: 3 }]);
    expect(find([A, B, V])).toEqual([{ start, end, line: 3 }, { start: restStart, end: restEnd, line: 4 }, { start: valueStart, end, line: 3 }]);
  });

  it("accepts one blank line inside the rest of the label", () => {
    const text = [LINES[0], LINES[1], LINES[2], "", LINES[3], LINES[4]].join("\n");
    expect(quoteMatcher(text)(`${QUESTION} ${V}`)).toBe(true);
  });

  it("accepts a rest of 8 lines and refuses a rest of 9 lines", () => {
    const rest = Array.from({ length: 9 }, (_line, index) => `      part ${index + 1} of the question`);
    const text = ["      Long question                    No", ...rest, "Footer line"].join("\n");
    const words = rest.map((line) => line.trim());
    expect(quoteMatcher(text)(`Long question ${words.slice(0, 8).join(" ")} No`)).toBe(true);
    expect(quoteMatcher(text)(`Long question ${words.join(" ")} No`)).toBe(false);
    expect(quoteMatcher(text)(["Long question", words.join(" "), "No"])).toBe(false);
    // In pieces, the window of QUOTE_WINDOW_LINES still holds: a rest of 7 lines fits, a rest of 8 lines does not.
    expect(quoteMatcher(text)(["Long question", words.slice(0, 7).join(" "), "No"])).toBe(true);
    expect(quoteMatcher(text)(["Long question", words.slice(0, 8).join(" "), "No"])).toBe(false);
  });

  it("refuses a rest of the label with a line that has a column gap", () => {
    const text = [LINES[0], LINES[1], "      insured or any        other person", LINES[3], LINES[4]].join("\n");
    expect(quoteMatcher(text)(`${QUESTION} ${V}`)).toBe(false);
    expect(quoteMatcher(text)([A, B, V])).toBe(false);
  });

  it("refuses a rest of the label with a page marker inside it", () => {
    const marked = [LINES[0], LINES[1], LINES[2], "", "Page 4", LINES[3], LINES[4]].join("\n");
    expect(quoteMatcher(marked)(`${QUESTION} ${V}`)).toBe(false);
    expect(quoteMatcher(marked)(`${A} whose property is to be insured or any other person Page 4 normally residing at the insured address ever had a claim declined? ${V}`)).toBe(false);
    const direct = [LINES[0], LINES[1], "Page 4", LINES[2], LINES[3], LINES[4]].join("\n");
    expect(quoteMatcher(direct)(`${QUESTION} ${V}`)).toBe(false);
    // The header of a page that the vision model read (page-vision.ts, visionHeader) is a page marker too.
    const header = "Page 4 (read by the vision model from an image of the page)";
    const vision = [LINES[0], LINES[1], LINES[2], "", header, LINES[3], LINES[4]].join("\n");
    expect(quoteMatcher(vision)(`${QUESTION} ${V}`)).toBe(false);
    expect(quoteMatcher(vision)(`${A} whose property is to be insured or any other person ${header} normally residing at the insured address ever had a claim declined? ${V}`)).toBe(false);
  });

  it("refuses a rest of the label after a run of more than one blank line", () => {
    const text = [LINES[0], LINES[1], LINES[2], "", "", LINES[3], LINES[4]].join("\n");
    expect(quoteMatcher(text)(`${QUESTION} ${V}`)).toBe(false);
  });

  it("refuses an answer that is not on the first line of the question", () => {
    // An answer after the last line of the question is in the order of the text, so that quote matches as before.
    const middle = ["      Have you, any other person", LINES[1], "      insured or any other person                   No", LINES[3], LINES[4]].join("\n");
    expect(quoteMatcher(middle)(`${QUESTION} ${V}`)).toBe(false);
    expect(quoteMatcher(middle)([A, B, V])).toBe(false);
    const second = ["      Have you, any other person", "      whose property is to be                       No", LINES[2], LINES[3], LINES[4]].join("\n");
    expect(quoteMatcher(second)(`${QUESTION} ${V}`)).toBe(false);
  });

  it("refuses a part of the question that ends inside a line, or a word left out", () => {
    expect(match(`${A} whose property is ${V}`)).toBe(false);
    expect(match(`${A} whose property is to be insured or any person normally residing at the insured address ever had a claim declined? ${V}`)).toBe(false);
    expect(match(`${QUESTION} Yes`)).toBe(false);
  });
});

// Task 9ac, sub-task 5: tick boxes on the first line of a wrapped label, with a column gap between the boxes. The run of
// marks counts as one value V, written with single spaces in the quote. Synthetic text only.
describe("quoteFinder: tick marks as the value of a wrapped label", () => {
  const PAGE = ["Page 4", "The building is in an area with a   [ ]   [x]", "history of subsidence", "Footer line"].join("\n");
  const find = quoteFinder(PAGE);
  const match = quoteMatcher(PAGE);

  it("accepts the whole label, then the marks, as one quote", () => {
    expect(match("The building is in an area with a history of subsidence [ ] [x]")).toBe(true);
    expect(match("The building is in an area with a history of subsidence: [ ] [x]")).toBe(true);
  });

  it("accepts the label start, then the rest of the label with the marks, as two pieces", () => {
    expect(match(["The building is in an area with a", "history of subsidence [ ] [x]"])).toBe(true);
  });

  it("gives the span from the start of the label to the last mark", () => {
    const start = PAGE.indexOf("The building");
    const end = PAGE.indexOf("[x]") + "[x]".length;
    expect(find("The building is in an area with a history of subsidence [ ] [x]")).toEqual([{ start, end, line: 2 }]);
    const pieces = find(["The building is in an area with a", "history of subsidence [ ] [x]"]);
    expect(pieces?.[0]).toEqual({ start, end, line: 2 });
    expect(pieces?.[1]).toEqual({ start: PAGE.indexOf("history"), end: PAGE.indexOf("subsidence") + "subsidence".length, line: 3 });
  });

  it("refuses the marks in another order, a mark left out, or a word of the label left out", () => {
    expect(match("The building is in an area with a history of subsidence [x] [ ]")).toBe(false);
    expect(match("The building is in an area with a history of subsidence [x]")).toBe(false);
    expect(match(["The building is in an area", "history of subsidence [ ] [x]"])).toBe(false);
    expect(match(["The building is in an area with a history of", "subsidence [ ] [x]"])).toBe(false);
  });

  it("refuses three parts that are not all marks", () => {
    const text = ["Turnover (next twelve     150,000     [x]", "months) (£):"].join("\n");
    expect(quoteMatcher(text)("Turnover (next twelve months) (£): 150,000 [x]")).toBe(false);
    const words = ["The building is in an area with a   Yes   [x]", "history of subsidence"].join("\n");
    expect(quoteMatcher(words)("The building is in an area with a history of subsidence Yes [x]")).toBe(false);
  });

  it("refuses marks with a word between them", () => {
    const text = ["The building is in an area with a   [ ]   No   [x]", "history of subsidence"].join("\n");
    expect(quoteMatcher(text)("The building is in an area with a history of subsidence [ ] No [x]")).toBe(false);
    expect(quoteMatcher(text)("The building is in an area with a history of subsidence [ ] [x]")).toBe(false);
  });
});

// Task 9ah: a wrapped label quoted as three pieces: the start of the label A, the rest of the label B, and the value V
// from the first line of the label. The pieces A, B, V, or A and "B V", or "A B" and V, prove the place of the fold of
// Task 9x. Pieces before and after the place keep the rules of Tasks 9j and 9k. Synthetic text only.
describe("quoteFinder: a wrapped label quoted in pieces", () => {
  const PAGE = [
    "Page 5",
    "Trade details",
    "      Wages (next twelve                           150,000",
    "      months, gross) (£):",
    "      Turnover (next twelve                        200,000",
    "      months) (£):",
    "Main trade: Retail",
    "Sum insured                     75,000",
    "(£)",
    "Footer line",
  ].join("\n");
  const find = quoteFinder(PAGE);
  const match = quoteMatcher(PAGE);
  const A = "Turnover (next twelve";
  const B = "months) (£):";
  const V = "200,000";

  it("accepts the start of the label, the rest of the label, and the value as three pieces", () => {
    expect(match([A, B, V])).toBe(true);
    expect(match(["Sum insured", "(£)", "75,000"])).toBe(true);
    expect(match(["Sum insured", "(£):", "75,000"])).toBe(true);
  });

  it("accepts the rest of the label with the value, or the whole label then the value, as two pieces", () => {
    expect(match([A, `${B} ${V}`])).toBe(true);
    expect(match([`${A} ${B}`, V])).toBe(true);
    expect(match(["Sum insured (£):", "75,000"])).toBe(true);
  });

  it("gives the first piece the span from the start of the label to the end of the value", () => {
    const start = PAGE.indexOf(A);
    const valueStart = PAGE.indexOf(V);
    const end = valueStart + V.length;
    const restStart = PAGE.indexOf(B, start);
    const rest = { start: restStart, end: restStart + B.length, line: 6 };
    const value = { start: valueStart, end, line: 5 };
    expect(find([A, B, V])).toEqual([{ start, end, line: 5 }, rest, value]);
    expect(find([`${A} ${B}`, V])).toEqual([{ start, end, line: 5 }, value]);
    expect(find([A, `${B} ${V}`])).toEqual([{ start, end, line: 5 }, rest]);
  });

  it("refuses the pieces of a wrapped label in another order", () => {
    expect(match([V, A, B])).toBe(false);
    expect(match([B, A, V])).toBe(false);
    expect(match([B, V, A])).toBe(false);
    expect(match([V, `${A} ${B}`])).toBe(false);
    expect(match([`${B} ${V}`, A])).toBe(false);
  });

  it("refuses pieces from two places of the fold", () => {
    // The value of the wages line, after the label of the turnover line.
    expect(match([A, B, "150,000"])).toBe(false);
    expect(match([`${A} ${B}`, "150,000"])).toBe(false);
    expect(match([A, `${B} 150,000`])).toBe(false);
  });

  it("refuses a value that is not the value of the first line of the label", () => {
    expect(match([A, B, "180,000"])).toBe(false);
    const twoValues = ["Turnover (next twelve     150,000     200,000", "months) (£):"].join("\n");
    expect(quoteMatcher(twoValues)([A, B, V])).toBe(false);
  });

  it("refuses a word of the label that is left out", () => {
    expect(match(["Turnover (next", B, V])).toBe(false);
    expect(match([A, "(£):", V])).toBe(false);
  });

  it("keeps the order rules and the window for pieces before and after the place", () => {
    expect(match(["Trade details", A, B, V, "Main trade: Retail"])).toBe(true);
    expect(find(["Trade details", A, B, V, "Main trade: Retail"])?.map((span) => span.line)).toEqual([2, 5, 6, 5, 7]);
    expect(match(["Main trade: Retail", A, B, V])).toBe(false);
    expect(match([A, B, V, "Trade details"])).toBe(false);
    const filler = Array.from({ length: QUOTE_WINDOW_LINES }, (_line, index) => `Filler ${index}`);
    const far = ["Trade details", ...filler, "Turnover (next twelve      200,000", "months) (£):"].join("\n");
    expect(quoteMatcher(far)([A, B, V])).toBe(true);
    expect(quoteMatcher(far)(["Trade details", A, B, V])).toBe(false);
  });

  // Review: a run that is one place of the fold comes before each piece alone, so the marks go to the proven place.
  it("marks the place of the fold before a later place of the value alone", () => {
    const text = ["Trade details", "Turnover (next twelve      200,000", "months) (£):", "Notes", "Prior year 200,000"].join("\n");
    expect(quoteFinder(text)(["Trade details", A, B, V])?.map((span) => span.line)).toEqual([1, 2, 3, 2]);
  });
});

describe("quoteMatcher: a quote in pieces", () => {
  const LAYOUT = [
    "Trade              Synthetic Tea Room",
    "                   12",
    "                   Mill Lane",
    "                   Upper Ashby",
    "Premises address",
    "                   Northtown",
    "                   Westshire",
    "                   NT1 2AB",
    "Year built         1990",
  ].join("\n");

  it("accepts pieces that are in the text, in order, and near each other", () => {
    const found = quoteMatcher(LAYOUT);
    expect(found(["12\n                   Mill Lane\n                   Upper Ashby", "Northtown\n Westshire\n NT1 2AB"])).toBe(true);
    expect(found(["12 Mill Lane Upper Ashby", "Northtown Westshire NT1 2AB"])).toBe(true);
    expect(found(["12 Mill Lane", "Upper Ashby", "Northtown", "NT1 2AB"])).toBe(true);
  });

  it("treats one piece as one quote, as before", () => {
    const found = quoteMatcher(LAYOUT);
    expect(found(["Upper Ashby Premises address Northtown"])).toBe(true);
    expect(found(["Mill Lane"])).toBe(found("Mill Lane"));
    expect(found(["12 Mill Lane Upper Ashby Northtown"])).toBe(false);
  });

  it("refuses pieces out of order", () => {
    expect(quoteMatcher(LAYOUT)(["Northtown Westshire NT1 2AB", "12 Mill Lane Upper Ashby"])).toBe(false);
  });

  it("refuses a piece that is not in the text, or an empty piece, or no piece", () => {
    const found = quoteMatcher(LAYOUT);
    expect(found(["12 Mill Lane Upper Ashby", "Southtown Westshire NT1 2AB"])).toBe(false);
    expect(found(["12 Mill Lane Upper Ashby", "  "])).toBe(false);
    expect(found([])).toBe(false);
  });

  it(`refuses pieces that need more than ${QUOTE_WINDOW_LINES} lines, from the start of the first to the end of the last`, () => {
    const lines = (gap: number) => ["12 Mill Lane", ...Array.from({ length: gap }, (_, index) => `Filler ${index + 1}`), "NT1 2AB"].join("\n");
    // The first piece on line 1 and the last piece on the last line of the window.
    expect(quoteMatcher(lines(QUOTE_WINDOW_LINES - 2))(["12 Mill Lane", "NT1 2AB"])).toBe(true);
    expect(quoteMatcher(lines(QUOTE_WINDOW_LINES - 1))(["12 Mill Lane", "NT1 2AB"])).toBe(false);
  });

  it("uses a later place of the first piece when an earlier place is too far from the next piece", () => {
    const text = ["12 Mill Lane", ...Array.from({ length: 20 }, (_, index) => `Filler ${index + 1}`), "12 Mill Lane", "Label", "NT1 2AB"].join("\n");
    expect(quoteMatcher(text)(["12 Mill Lane", "NT1 2AB"])).toBe(true);
  });

  // Review O1: the reason for pieces is a label between the lines of a value. A next piece that starts on the line where
  // the piece before it ends must not skip text of that line, unless a column gap separates the skipped text (Task 9k).
  it("refuses pieces that skip text of one line with no column gap", () => {
    expect(quoteMatcher("Any convictions? No. Any claims? Yes")(["Any convictions?", "Yes"])).toBe(false);
    expect(quoteMatcher("12\nMill Lane Upper Northtown\nNT1 2AB")(["12 Mill Lane", "Northtown NT1 2AB"])).toBe(false);
    expect(quoteMatcher("12\nMill Lane\nNorthtown\nNT1 2AB")(["12 Mill Lane", "Northtown NT1 2AB"])).toBe(true);
  });

  // Task 9k (Nic, 2026-11-29): in a layout transcript a tick box stands on the line of its label, with only spaces
  // between them. A next piece can start on the same line when only white space is between the pieces.
  it("accepts a next piece on the same line when only white space is between the pieces", () => {
    const TICKS = [
      "Security           CCTV                [x]",
      "                   Fire Alarm          [ ]",
      "Convictions        None                [x]",
      "  had any convictions for a criminal offence",
    ].join("\n");
    const found = quoteMatcher(TICKS);
    expect(found(["CCTV", "[x]", "Fire Alarm"])).toBe(true);
    expect(found(["None", "[x]", "had any convictions"])).toBe(true);
    expect(found(["12 Mill Lane", "Northtown"])).toBe(false);
    expect(quoteMatcher("12\nMill Lane Northtown\nNT1 2AB")(["12 Mill Lane", "Northtown NT1 2AB"])).toBe(true);
    expect(quoteMatcher("Ab\tCd")(["Ab", "Cd"])).toBe(true);
  });

  // Task 9k (Nic, 2026-11-29): a claim is a table row whose cells wrap over lines. A next piece can skip text of the
  // same line when a column gap separates the skipped text from both pieces: 2 or more spaces, or a tab.
  it("accepts a same-line skip across column gaps in a table row that wraps", () => {
    const CLAIMS = [
      "Date             Type        Details                   Paid",
      "14th Feb 2023    Storm       Storm Damage to           1,250",
      "                             the rear roof",
    ].join("\n");
    const found = quoteMatcher(CLAIMS);
    expect(found(["14th Feb 2023", "Storm Damage to", "the rear roof"])).toBe(true);
    expect(found(["14th Feb 2023", "1,250"])).toBe(true);
    expect(found(["Date", "Paid", "14th Feb 2023"])).toBe(true);
    expect(quoteMatcher("Date\t12 Mar\tPaid")(["Date", "Paid"])).toBe(true);
    // Review O1: a gap of 2 or more white-space characters of any mix, with no-break spaces, is a column gap.
    expect(quoteMatcher("Date \t12 Mar\u00a0\u00a0Paid")(["Date", "Paid"])).toBe(true);
    expect(quoteMatcher("Date\u00a0 12 Mar \u00a0Paid")(["Date", "Paid"])).toBe(true);
    expect(quoteMatcher("Date\u00a012 Mar\u00a0Paid")(["Date", "Paid"])).toBe(false);
    // The spans are in the original text.
    const spans = quoteFinder(CLAIMS)(["14th Feb 2023", "1,250"]);
    expect(spans?.map((span) => CLAIMS.slice(span.start, span.end))).toEqual(["14th Feb 2023", "1,250"]);
    expect(spans?.map((span) => span.line)).toEqual([2, 2]);
  });

  it("refuses a same-line skip when a single space separates the skipped text from either piece", () => {
    expect(quoteMatcher("Claims? one claim  Yes")(["Claims?", "Yes"])).toBe(false);
    expect(quoteMatcher("Claims?  one claim Yes")(["Claims?", "Yes"])).toBe(false);
    // The gap check uses the original text. The folded text has a single space at each gap.
    expect(quoteMatcher("Claims?  one claim  Yes")(["Claims?", "Yes"])).toBe(true);
    // A next piece on a later line needs no gap.
    expect(quoteMatcher("Claims? x\none claim Yes")(["Claims?", "Yes"])).toBe(true);
  });

  // The search is complete: an early place of a middle piece can block the last piece, and a later place can fit.
  it("finds a fit that needs a later place of a middle piece on the same line", () => {
    const text = "Cover  Total x  Total  Paid";
    expect(quoteMatcher(text)(["Cover", "Total", "Paid"])).toBe(true);
    expect(quoteFinder(text)(["Cover", "Total", "Paid"])?.map((span) => span.start)).toEqual([0, 16, 23]);
  });

  // Review O2: the search of each next piece must not scan the rest of the text again for each place of the first piece.
  // The limit is generous. Before the fix this text took about 0.4 s, and twice the text took about four times as long.
  it("finds no fit in a long text with many places of the first piece, in a short time", () => {
    // Ten lines of "b" put "ZZZ" outside the window of each "a".
    const text = `${"a\n".repeat(200000)}${"b\n".repeat(10)}ZZZ`;
    const time = fastestMs(
      () => quoteFinder(text),
      (find) => expect(find(["a", "ZZZ"])).toBeNull(),
    );
    expect(time).toBeLessThan(SPEED_LIMIT_MS);
  }, SPEED_TEST_TIMEOUT_MS);

  // Task 9x: the wrapped-label fold adds places, but keeps the search near linear.
  it("finds no fit in a long text with many places of a wrapped-label fold, in a short time", () => {
    const text = `${"Label      1\n(x):\n".repeat(50000)}${"b\n".repeat(10)}ZZZ`;
    const time = fastestMs(
      () => quoteFinder(text),
      (find) => expect(find(["Label (x): 1", "ZZZ"])).toBeNull(),
    );
    expect(time).toBeLessThan(SPEED_LIMIT_MS);
  }, SPEED_TEST_TIMEOUT_MS);

  // Task 9ah: runs of pieces that are places of the fold add units to the search, but keep it near linear. The test
  // above times the first need of the fold, so the setup of each run reads the fold before the timed call.
  it("finds no fit in a long text with many places of the fold in pieces, in a short time", () => {
    const text = `${"Label      1\n(x):\n".repeat(50000)}${"b\n".repeat(10)}ZZZ`;
    const time = fastestMs(
      () => {
        const find = quoteFinder(text);
        expect(find(["No such", "text"])).toBeNull();
        return find;
      },
      // Two runs: "Label" and "(x): 1", then "Label (x):" and "1". The last piece is outside each window.
      (find) => expect(find(["Label", "(x): 1", "Label (x):", "1", "ZZZ"])).toBeNull(),
    );
    expect(time).toBeLessThan(SPEED_LIMIT_MS);
  }, SPEED_TEST_TIMEOUT_MS);

  // Task 9aj: a rest of the label of up to 8 lines adds forms for each place. The first call reads the fold, so this time
  // includes that read.
  it("finds no fit in a long text with many long wrapped labels, in a short time", () => {
    const rest = Array.from({ length: 8 }, (_line, index) => `      part ${index + 1} of a long question\n`).join("");
    const text = `${`      Long question                    No\n${rest}`.repeat(5000)}${"b\n".repeat(10)}ZZZ`;
    const words = Array.from({ length: 8 }, (_line, index) => `part ${index + 1} of a long question`).join(" ");
    const time = fastestMs(
      () => quoteFinder(text),
      (find) => {
        expect(find(`Long question ${words} Yes`)).toBeNull();
        expect(find([`Long question ${words} No`, "ZZZ"])).toBeNull();
        expect(find(["Long question", "part 1 of a long question", "No", "ZZZ"])).toBeNull();
      },
    );
    expect(time).toBeLessThan(SPEED_LIMIT_MS);
  }, SPEED_TEST_TIMEOUT_MS);

  it("still finds the first fit in the window near the end of a long text", () => {
    const text = `${"a\n".repeat(50000)}b\nZZZ`;
    // The last piece ends on line 50002. The first place of "a" in the window is on line 49995.
    expect(quoteFinder(text)(["a", "b ZZZ"])?.map((span) => span.line)).toEqual([49995, 50001]);
    expect(quoteFinder(text)(["a", "b", "ZZZ"])?.map((span) => span.line)).toEqual([49995, 50001, 50002]);
  });

  // Review O3: one finder for each submission text. The review and the marks reuse it.
  it("reuses one finder for the same submission text", () => {
    const text = "12\nMill Lane\nNorthtown";
    expect(submissionFinder(text)).toBe(submissionFinder(`${text}`));
    expect(submissionFinder(`${text}\nNT1 2AB`)).not.toBe(submissionFinder(text));
  });

  it("gives the pieces of a fact, or its quote as one piece", () => {
    expect(quotePieces({ quote: "a … b", quoteParts: ["a", "b"] })).toEqual(["a", "b"]);
    expect(quotePieces({ quote: "Mill Lane" })).toEqual(["Mill Lane"]);
  });
});

describe("parseMapping: a fact with quote pieces", () => {
  it("reads the quote pieces of a fact", () => {
    const result = parseMapping(mapping([fact({ quote: "12 Mill Lane … NT1 2AB", quoteParts: ["12 Mill Lane", "NT1 2AB"] })], [mapped()]));
    expect(result.ok && result.mapping.facts[0]).toEqual({ ...fact({ quote: "12 Mill Lane … NT1 2AB" }), quoteParts: ["12 Mill Lane", "NT1 2AB"] });
  });

  it("refuses quote pieces that are not a list of text", () => {
    for (const quoteParts of ["12 Mill Lane", [], [" "], [3]]) expect(parseMapping(mapping([fact({ quoteParts })], [mapped()])).ok, JSON.stringify(quoteParts)).toBe(false);
  });

  // Review R1: code checks the pieces, but the quote goes to the review, to Clef, and to a calculation. So the quote
  // must be the pieces joined, and a fact with pieces has two or more.
  it("refuses one piece, or a quote that is not the pieces joined", () => {
    expect(parseMapping(mapping([fact({ quote: "Smith", quoteParts: ["Smith"] })], [mapped()])).ok).toBe(false);
    expect(parseMapping(mapping([fact({ quote: "Date of birth 01/01/1950", quoteParts: ["Smith", "Jones"] })], [mapped()])).ok).toBe(false);
    expect(parseMapping(mapping([fact({ quote: "Smith … Jones", quoteParts: ["Smith", "Jones"] })], [mapped()])).ok).toBe(true);
  });
});

describe("isDestination", () => {
  it("accepts each destination kind and refuses an extra field", () => {
    expect(isDestination({ kind: "question", name: "A" })).toBe(true);
    expect(isDestination({ kind: "cell", table: "MP", column: "A", row: 2, part: "Postcode" })).toBe(true);
    expect(isDestination({ kind: "question", name: "A", extra: 1 })).toBe(false);
    expect(isDestination("A")).toBe(false);
  });
});

// A composite value as the strict schema gives it: a list of parts, each with every field (MAPPING_SCHEMA).
describe("parseMapping, a composite value as a list of parts", () => {
  const address = (value: unknown) => mapping([fact()], [mapped({ destination: { kind: "client", type: "Address" }, value })]);

  it("reads a full address as the value of each part", () => {
    const parts = [
      { part: "AddressLine1", value: "1 Synthetic Row" },
      { part: "AddressLine2", value: "Testham" },
      { part: "TownCity", value: "Exampleton" },
      { part: "County", value: "Mockshire" },
      { part: "Postcode", value: "ZZ1 1ZZ" },
    ];
    const result = parseMapping(address(parts));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.mapping.dispositions[0]).toMatchObject({
      value: { AddressLine1: "1 Synthetic Row", AddressLine2: "Testham", TownCity: "Exampleton", County: "Mockshire", Postcode: "ZZ1 1ZZ" },
    });
  });

  it("reads a partial address with only the parts that the fact holds", () => {
    const result = parseMapping(address([{ part: "AddressLine1", value: "1 Synthetic Row" }, { part: "Postcode", value: "ZZ1 1ZZ" }]));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.mapping.dispositions[0]).toMatchObject({ value: { AddressLine1: "1 Synthetic Row", Postcode: "ZZ1 1ZZ" } });
  });

  it.each([
    ["a repeated part", [{ part: "Postcode", value: "ZZ1 1ZZ" }, { part: "Postcode", value: "ZZ9 9ZZ" }]],
    ["a repeated part in other case", [{ part: "Postcode", value: "ZZ1 1ZZ" }, { part: "POSTCODE", value: "ZZ1 1ZZ" }]],
    ["an empty list", []],
    ["a part with a null value", [{ part: "AddressLine1", value: null }]],
    ["a part with no value", [{ part: "AddressLine1" }]],
    ["a part with an extra field", [{ part: "AddressLine1", value: "1 Synthetic Row", note: "x" }]],
    ["a blank part name", [{ part: " ", value: "1 Synthetic Row" }]],
  ])("refuses %s", (_name, value) => {
    expect(parseMapping(address(value)).ok).toBe(false);
  });

  it("still refuses a part of null in the object form", () => {
    expect(parseMapping(address({ AddressLine1: "1 Synthetic Row", AddressLine2: null })).ok).toBe(false);
  });

  // T9 review: the object form gets the same check for a repeated part as the list form, with no regard to case.
  it("refuses a repeated part in other case in the object form", () => {
    expect(parseMapping(address({ Postcode: "ZZ1 1ZZ", POSTCODE: "ZZ9 9ZZ" })).ok).toBe(false);
  });
});

// T9f (Nic, 2026-11-27): a clarification can name a calculation that code makes, from a closed set.
describe("parseMapping: the calculation of a clarification", () => {
  it.each(["age at inception", "years since"])("reads the conversion %s on a clarification", (conversion) => {
    const destination = { kind: "question", name: "AgeBand" };
    const result = parseMapping(mapping([fact()], [{ factId: "f1", state: "needs clarification", question: "Which band?", destination, conversion }]));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.mapping.dispositions[0]).toEqual({ factId: "f1", state: "needs clarification", question: "Which band?", destination, conversion });
  });

  it("reads a conversion of null as absent", () => {
    const result = parseMapping(mapping([fact()], [{ factId: "f1", state: "needs clarification", question: "q", conversion: null }]));
    expect(result.ok && result.mapping.dispositions[0]).toEqual({ factId: "f1", state: "needs clarification", question: "q" });
  });

  it("refuses a conversion that is not in the closed set", () => {
    expect(parseMapping(mapping([fact()], [{ factId: "f1", state: "needs clarification", question: "q", conversion: "age now" }])).ok).toBe(false);
  });
});

describe("quoteFinder: a bundle of files (Task 18f)", () => {
  // The transcript of a bundle has a header line "File <n>: <name>" before each file. A quote never spans two files,
  // and never takes the text of a header, which code wrote.
  const bundle = [
    "File 1: broker-email.eml",
    "From: broker@example.test",
    "",
    "Limit of indemnity: 2,000,000",
    "",
    "File 2: proposal.pdf",
    "Page 1",
    "Inception date   1 January 2027",
  ].join("\n");

  it("finds a quote in one file, with the global line and the file name", () => {
    const spans = quoteFinder(bundle)("Inception date 1 January 2027")!;
    expect(spans).toHaveLength(1);
    expect(spans[0]!.line).toBe(8);
    expect(spans[0]!.file).toBe("proposal.pdf");
    expect(bundle.slice(spans[0]!.start, spans[0]!.end)).toBe("Inception date   1 January 2027");
    expect(submissionFinder(bundle)("Limit of indemnity: 2,000,000")![0]).toMatchObject({ line: 4, file: "broker-email.eml" });
  });

  it("refuses a quote that crosses a file header", () => {
    expect(quoteMatcher(bundle)("Limit of indemnity: 2,000,000 File 2: proposal.pdf Page 1")).toBe(false);
    expect(quoteMatcher(bundle)("2,000,000 Page 1")).toBe(false);
  });

  it("refuses quote pieces in two files, though they fit the window", () => {
    expect(quoteMatcher(bundle)(["Limit of indemnity: 2,000,000", "Inception date"])).toBe(false);
    expect(quoteMatcher(bundle)(["Page 1", "Inception date"])).toBe(true);
  });

  it("refuses a quote of the header text", () => {
    expect(quoteMatcher(bundle)("File 2: proposal.pdf")).toBe(false);
  });

  it("gives no file name for a text that is not a bundle", () => {
    expect(quoteFinder("Page 1\nInception date 1 January 2027")("Inception date")![0]!.file).toBeUndefined();
  });
});

// Task 9ad: the model can give one fact twice in one extract reply. Code merges two facts with the same quote at the same
// place and the same value. Synthetic values only.
describe("mergeSameFacts", () => {
  const TEXT = "Disclosure\nhad an insurance cancelled        [ ]   [x]\nhad special terms imposed         [ ]   [x]\nPage 2\nTrade   Tea room\nPage 3\nTrade   Tea room\n";
  const make = (id: string, label: string, value: string, quote: string): Fact => ({ id, topic: "submission", label, value, source: "submission", quote });

  it("keeps one fact of two with the same quote at the same place and the same value, with the first label", () => {
    const facts = [
      make("fact-1", "Insurance cancelled", "No", "had an insurance cancelled        [ ]   [x]"),
      make("fact-2", "Special terms imposed", "No", "had special terms imposed [ ] [x]"),
      make("fact-3", "Cancelled insurance", "No", "had an insurance cancelled [ ] [x]"),
      make("fact-4", "Special terms imposed", "No", "had special terms imposed         [ ]   [x]"),
    ];
    expect(mergeSameFacts(facts, TEXT).map((fact) => `${fact.id} ${fact.label}`)).toEqual(["fact-1 Insurance cancelled", "fact-2 Special terms imposed"]);
  });

  it("keeps two facts with the same quote at the same place and different values", () => {
    const facts = [make("fact-1", "Insurance cancelled", "No", "had an insurance cancelled"), make("fact-2", "Insurance cancelled", "Yes", "had an insurance cancelled")];
    expect(mergeSameFacts(facts, TEXT)).toHaveLength(2);
  });

  it("keeps two facts whose quote fits at more than one place", () => {
    const facts = [make("fact-1", "Trade", "Tea room", "Trade   Tea room"), make("fact-2", "Trade", "Tea room", "Trade   Tea room")];
    expect(mergeSameFacts(facts, TEXT)).toHaveLength(2);
  });

  it("keeps two facts at different places", () => {
    const facts = [make("fact-1", "Trade", "Tea room", "Page 2\nTrade   Tea room"), make("fact-2", "Trade", "Tea room", "Page 3\nTrade   Tea room")];
    expect(mergeSameFacts(facts, TEXT)).toHaveLength(2);
  });

  it("keeps a fact whose quote is not in the text", () => {
    const facts = [make("fact-1", "Roof", "Slate", "Roof: slate"), make("fact-2", "Roof", "Slate", "Roof: slate")];
    expect(mergeSameFacts(facts, TEXT)).toHaveLength(2);
  });
});
