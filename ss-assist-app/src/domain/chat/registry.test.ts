import { QUESTION_SET_FIELDS } from "../question-set/parse";
import { FIELD_USE, LEFT_OUT } from "./tools/question-set";
import { describe, expect, it } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { NO_READS, NO_VIEWS, portsWith } from "../../../test/chat-reads";
import { CHAT_TOOLS, runCall, toolDefinitions } from "./registry";
import type { AnyChatTool, ChatReads, ChatState, ChatViews, FoundSchemes, OpenScheme, ReadResult, ToolCall } from "./tool";

const STATE: ChatState = { environment: "dev" };

function call(name: string, args: unknown): ToolCall {
  return { id: "call-1", name, arguments: typeof args === "string" ? args : JSON.stringify(args) };
}

// The reads and the views of a chat, with a record of each use. By default, scheme 12 is the one scheme.
function ports(options: { found?: ReadResult<FoundSchemes>; scheme?: ReadResult<Record<string, unknown>>; set?: ReadResult<unknown>; opens?: boolean | "saved" } = {}) {
  const used: unknown[] = [];
  const reads: ChatReads = {
    ...NO_READS,
    findSchemes: async (text) => {
      used.push(["findSchemes", text]);
      return options.found ?? { ok: true, data: { items: [{ schemeId: 12, name: "Synthetic motor" }], full: false } };
    },
    getScheme: async (id) => {
      used.push(["getScheme", id]);
      return options.scheme ?? { ok: true, data: { schemeId: 12, name: "Synthetic motor", settings: "not for the model" } };
    },
    getQuestionSet: async (id, version) => {
      used.push(["getQuestionSet", id, version]);
      return options.set ?? { ok: true, data: JSON.parse(validRaw) as unknown };
    },
  };
  const views: ChatViews = {
    ...NO_VIEWS,
    openScheme: async (scheme: OpenScheme) => {
      used.push(["openScheme", scheme]);
      return options.opens ?? true;
    },
  };
  return { ports: { reads, views, plainText: (html: string) => html, work: portsWith({}).work, log: portsWith({}).log }, used };
}

// The JSON between the marks of a source text.
function dataOf(text: string): unknown {
  return JSON.parse(text.split("<source-data>\n")[1].split("\n</source-data>")[0]);
}

const EACH_TOOL = CHAT_TOOLS.map((tool) => [tool.name, tool] as const);

describe("the registry", () => {
  it("has the tools that find a scheme, open it, and read it", () => {
    expect(CHAT_TOOLS.map((tool) => [tool.name, tool.class])).toEqual([
      ["find_scheme", "read"],
      ["open_scheme", "read"],
      ["read_open_scheme", "read"],
      ["read_question_set", "read"],
      ["search_scheme", "read"],
      ["read_rules", "read"],
      ["read_endorsements", "read"],
      ["read_lookups", "read"],
      ["read_ratings", "read"],
      ["read_checks", "read"],
      ["read_notes", "read"],
      ["read_case", "read"],
      ["read_case_answers", "read"],
      ["read_submission", "read"],
      ["read_submission_facts", "read"],
      ["show_rules", "view"],
      ["show_rule", "view"],
      ["show_warnings", "view"],
      ["compare_insurers", "view"],
      ["show_insurer_change", "view"],
      ["compare_schemes", "view"],
      ["list_cases", "view"],
      ["find_case", "view"],
      ["open_case", "view"],
      ["open_panel", "view"],
      ["open_specification", "view"],
      ["open_export_tables", "view"],
      ["test_rules", "work"],
      ["compare_versions", "work"],
      ["make_answer_sets", "generate"],
      ["draft_note", "generate"],
      ["propose_scheme_change", "propose"],
      ["report_problem", "generate"],
      ["give_feedback", "view"],
      ["propose_status_change", "propose"],
      ["map_submission", "view"],
      ["propose_quote", "propose"],
      ["read_session_log", "read"],
      ["read_help", "read"],
    ]);
  });

  it.each(EACH_TOOL)("%s has a unique name, texts, and a closed schema", (name, tool) => {
    expect(name).toMatch(/^[a-z]+(?:_[a-z]+)*$/);
    expect(CHAT_TOOLS.filter((other) => other.name === name)).toHaveLength(1);
    expect(tool.description.trim()).not.toBe("");
    expect(tool.help.trim()).not.toBe("");
    expect(tool.schema).toMatchObject({ type: "object", additionalProperties: false });
  });

  it.each(EACH_TOOL)("%s takes no host, URL, or environment", (_name, tool) => {
    const keys = Object.keys(tool.schema.properties as Record<string, unknown>);
    expect(keys.filter((key) => /host|url|uri|env|base|route|path/i.test(key))).toEqual([]);
  });
});

describe("toolDefinitions", () => {
  it("gives the definitions of the named tools in the order of the registry", () => {
    const result = toolDefinitions(["open_scheme", "find_scheme"]);
    expect(result.ok && result.tools.map((tool) => tool.function.name)).toEqual(["find_scheme", "open_scheme"]);
    const [find] = CHAT_TOOLS;
    expect(result.ok && result.tools[0]).toEqual({
      type: "function",
      function: { name: find.name, description: find.description, parameters: find.schema },
    });
  });

  it("gives no definition for an empty list", () => {
    expect(toolDefinitions([])).toEqual({ ok: true, tools: [] });
  });

  it.each([
    ["an unknown name", ["find_scheme", "save_scheme"]],
    ["a name of an object member", ["constructor"]],
    ["a repeated name", ["find_scheme", "find_scheme"]],
    ["a definition", [{ name: "find_scheme" }]],
    ["a text", "find_scheme"],
    ["nothing", undefined],
  ])("refuses %s", (_label, names) => {
    expect(toolDefinitions(names)).toEqual({ ok: false });
  });
});

describe("runCall refuses, with a reason that the model can read, and reads nothing", () => {
  it.each([
    ["an unknown tool", call("save_scheme", { schemeId: 12 }), /no tool with this name.*find_scheme, open_scheme/],
    ["a name of an object member", call("constructor", {}), /no tool with this name/],
    ["arguments that are not JSON", call("find_scheme", "{text:"), /not valid JSON/],
    ["arguments that are not an object", call("find_scheme", [1]), /\$: expected an object/],
    ["an extra argument", call("find_scheme", { text: "motor", url: "https://example.invalid" }), /\$: expected only text/],
    ["an extra __proto__ argument", call("find_scheme", '{"text":"motor","__proto__":{}}'), /\$: expected only text/],
    ["an environment argument", call("open_scheme", { schemeId: 12, environment: "live" }), /\$: expected only schemeId, version/],
    ["a missing argument", call("find_scheme", {}), /\$\.text: expected/],
    ["a wrong type", call("find_scheme", { text: 12 }), /\$\.text: expected/],
    ["a blank text", call("find_scheme", { text: "  " }), /\$\.text: expected/],
    ["a text that is not valid Unicode", call("find_scheme", '{"text":"\\ud800"}'), /\$\.text: expected/],
    ["an id as text with a sign", call("open_scheme", { schemeId: "-12" }), /\$\.schemeId: expected/],
    ["an id as text that is not whole", call("open_scheme", { schemeId: "12.0" }), /\$\.schemeId: expected/],
    ["an id as text with a space", call("open_scheme", { schemeId: " 12" }), /\$\.schemeId: expected/],
    ["an id as text in another form", call("open_scheme", { schemeId: "0xc" }), /\$\.schemeId: expected/],
    ["an empty id", call("open_scheme", { schemeId: "" }), /\$\.schemeId: expected/],
    ["an id as text above the largest id", call("open_scheme", { schemeId: "2147483648" }), /\$\.schemeId: expected/],
    ["a boolean id", call("open_scheme", { schemeId: true }), /\$\.schemeId: expected/],
    ["an id in a list", call("open_scheme", { schemeId: [12] }), /\$\.schemeId: expected/],
    ["a scheme id for the open question set", call("read_question_set", { schemeId: 12 }), /\$: expected no argument/],
    ["an id of zero", call("open_scheme", { schemeId: 0 }), /\$\.schemeId: expected/],
    ["an id that is not whole", call("open_scheme", { schemeId: 1.5 }), /\$\.schemeId: expected/],
    ["an id above the largest id", call("open_scheme", { schemeId: 2_147_483_648 }), /\$\.schemeId: expected/],
    ["an unknown version", call("open_scheme", { schemeId: 12, version: "qbuilding.xml" }), /\$\.version: expected/],
    ["a null version", call("open_scheme", { schemeId: 12, version: null }), /\$\.version: expected/],
  ])("%s", async (_label, refused, reason) => {
    const { ports: given, used } = ports();
    const outcome = await runCall(refused, STATE, given);
    expect(outcome).toMatchObject({ callId: "call-1", state: "refused" });
    expect(outcome.text).toMatch(reason);
    expect(used).toEqual([]);
  });

  it("without the text of the model in the reason", async () => {
    const { ports: given } = ports();
    const outcomes = [
      await runCall(call("made_up_name", {}), STATE, given),
      await runCall(call("find_scheme", { text: "motor", madeUpKey: "made-up value" }), STATE, given),
    ];
    for (const outcome of outcomes) {
      expect(outcome.text).not.toMatch(/made.?up/i);
      expect(outcome.line).not.toMatch(/made.?up/i);
    }
  });
});

describe("a tool that cannot run now", () => {
  it("is refused with its reason, and does not run", async () => {
    const { ports: given } = ports();
    let ran = false;
    const tool: AnyChatTool = {
      name: "made_up_tool",
      class: "view",
      source: "scheme",
      description: "Synthetic",
      help: "Synthetic",
      schema: { type: "object", properties: {}, required: [], additionalProperties: false },
      parse: () => ({ ok: true, args: {} }),
      blocked: (state) => `Turn on the case source on ${state.environment}.`,
      run: async () => {
        ran = true;
        return { state: "done", text: "", line: "" };
      },
    };
    const outcome = await runCall(call("made_up_tool", {}), STATE, given, [tool]);
    expect(outcome).toMatchObject({ callId: "call-1", state: "refused" });
    expect(outcome.text).toContain("Turn on the case source on dev.");
    expect(outcome.line).toContain("Turn on the case source on dev.");
    expect(ran).toBe(false);
  });
});

// Slice 13 Task 15.
describe("a call while the page writes", () => {
  it.each(CHAT_TOOLS.map(({ name }) => name))("%s does not run, and the model gets the reason", async (name) => {
    const { ports: given, used } = ports();
    const outcome = await runCall(call(name, {}), { ...STATE, writing: "Made-up reason: a write runs." }, given);
    expect(outcome).toMatchObject({ state: "refused", line: "Made-up reason: a write runs." });
    expect(outcome.text).toContain("Made-up reason: a write runs.");
    expect(used).toEqual([]);
  });
});

// The arguments of these tools go into the address of a request, so a hidden value never goes there (useChat.ts).
it("marks each tool with an argument in an address", () => {
  expect(CHAT_TOOLS.filter(({ inAddress }) => inAddress).map(({ name }) => name)).toEqual(["find_scheme", "open_scheme", "read_lookups", "compare_schemes", "list_cases", "find_case", "open_case", "compare_versions", "propose_status_change"]);
});

// Slice 13 Task 14.
describe("the source of the open scheme", () => {
  const scheme = { schemeId: 12, name: "Synthetic motor", version: "saved" } as const;
  const off: ChatState = { environment: "dev", scheme, shares: { scheme: 0, case: 1, submission: 2 } };
  const args: Record<string, unknown> = { propose_status_change: { status: "Lapsed" }, find_scheme: { text: "motor" }, open_scheme: { schemeId: 12 }, search_scheme: { text: "roof" }, show_rule: { ruleId: 5010 }, compare_insurers: { left: 41, right: 42 }, show_insurer_change: { mode: "run-off", insurer: 41 }, compare_schemes: { schemeId: 66 }, find_case: { text: "made-up" }, open_case: { caseId: 620001 }, open_panel: { panel: "export" }, make_answer_sets: { outcome: "clean" }, draft_note: { kind: "scheme", text: "Made-up" }, report_problem: { wanted: "Export", happened: "Nothing", expected: "A file" } };

  it.each(CHAT_TOOLS.filter((tool) => tool.source === "scheme").map(({ name }) => name))("stops %s when it is off, with no name, id, or version", async (name) => {
    const { ports: given, used } = ports();
    const outcome = await runCall(call(name, args[name] ?? {}), off, given);
    expect(outcome).toMatchObject({ state: "refused", line: 'The chat asked for the open scheme. "Open scheme" is off.' });
    expect(outcome.text).toContain('Ask the person to turn on "Open scheme" in the "Can see" panel below the message box. You cannot turn it on.');
    expect(outcome.text).not.toMatch(/12|motor|saved/);
    expect(used).toEqual([]);
  });

  it("is a source of each tool that is not about a case, a submission, or Assist itself", () => {
    expect(CHAT_TOOLS.filter((tool) => tool.source !== "scheme").map(({ name, source }) => [name, source])).toEqual([
      ["read_case", "case"],
      ["read_case_answers", "case"],
      ["read_submission", "submission"],
      ["read_submission_facts", "submission"],
      ["test_rules", "case"],
      ["read_session_log", undefined],
      ["read_help", undefined],
    ]);
  });
});

describe("find_scheme", () => {
  it("gives the id and the name of each match, as source text", async () => {
    const items = [{ schemeId: 12, name: "Synthetic motor", description: "Test only" }, { schemeId: 13, name: "Synthetic van" }];
    const { ports: given, used } = ports({ found: { ok: true, data: { items, full: false } } });
    const outcome = await runCall(call("find_scheme", { text: " Synthetic " }), STATE, given);
    expect(used).toEqual([["findSchemes", "Synthetic"]]);
    expect(outcome).toMatchObject({ state: "done", line: "Found 2 schemes" });
    expect(outcome.text).toContain("on dev");
    expect(outcome.text).toContain("Schemes in the list: 2.");
    expect(dataOf(outcome.text)).toEqual({ schemes: [{ schemeId: 12, name: "Synthetic motor" }, { schemeId: 13, name: "Synthetic van" }] });
  });

  it("says that the list is not complete when Core gave a full page", async () => {
    const { ports: given } = ports({ found: { ok: true, data: { items: [{ schemeId: 12, name: "Synthetic motor" }], full: true } } });
    const outcome = await runCall(call("find_scheme", { text: "Synthetic" }), STATE, given);
    expect(outcome.text).toContain("The list is not complete.");
    expect(outcome.line).toBe("Found 1 scheme, and more can match");
  });

  it("says when no scheme matches", async () => {
    const { ports: given } = ports({ found: { ok: true, data: { items: [], full: false } } });
    expect(await runCall(call("find_scheme", { text: "none" }), STATE, given)).toMatchObject({ state: "done", line: "Found no scheme" });
  });

  it("gives a failed read as a failure with its kind", async () => {
    const { ports: given } = ports({ found: { ok: false, kind: "http", status: 500 } });
    const outcome = await runCall(call("find_scheme", { text: "motor" }), STATE, given);
    expect(outcome).toMatchObject({ state: "failed", failure: { kind: "http", status: 500 } });
    expect(outcome.text).toContain("status 500");
  });
});

describe("open_scheme", () => {
  it("reads the scheme, opens the Published version, and gives the id, the name, and the version only", async () => {
    const { ports: given, used } = ports();
    const outcome = await runCall(call("open_scheme", { schemeId: 12 }), STATE, given);
    const scheme = { schemeId: 12, name: "Synthetic motor", version: "published" };
    expect(used).toEqual([["getScheme", 12], ["openScheme", scheme]]);
    expect(outcome).toMatchObject({ state: "done", line: "Opened scheme 12" });
    expect(dataOf(outcome.text)).toEqual(scheme);
  });

  it("gives the Saved version when the scheme has no published set", async () => {
    const { ports: given } = ports({ opens: "saved" });
    const outcome = await runCall(call("open_scheme", { schemeId: 12 }), STATE, given);
    expect(outcome.text).toContain("no published question set");
    expect(dataOf(outcome.text)).toMatchObject({ version: "saved" });
  });

  // GLM 5.3 sent ids as text in E6.
  it("takes a whole number as text", async () => {
    const { ports: given, used } = ports();
    const outcome = await runCall(call("open_scheme", { schemeId: "12" }), STATE, given);
    expect(outcome.state).toBe("done");
    expect(used[0]).toEqual(["getScheme", 12]);
  });

  it("does not run while the page has work that an open can drop, and gives the reason", async () => {
    const { ports: given, used } = ports();
    const outcome = await runCall(call("open_scheme", { schemeId: 12 }), { ...STATE, openBlocked: "Proposal 2 is not confirmed." }, given);
    expect(outcome).toMatchObject({ state: "refused", line: "Proposal 2 is not confirmed." });
    expect(outcome.text).toContain("Proposal 2 is not confirmed.");
    expect(used).toEqual([]);
  });

  it("reads and opens nothing for the scheme and the version that are open, also with a proposal that waits", async () => {
    const { ports: given, used } = ports();
    const scheme = { schemeId: 12, name: "Synthetic motor", version: "saved" } as const;
    const state = { ...STATE, scheme, openBlocked: "Proposal 2 is not confirmed." };
    expect(await runCall(call("open_scheme", { schemeId: 12 }), state, given)).toMatchObject({ state: "done", line: "Opened scheme 12" });
    expect(used).toEqual([]);
    expect(await runCall(call("open_scheme", { schemeId: 12, version: "published" }), state, given)).toMatchObject({ state: "refused" });
  });

  it("opens the Published version when the call asks for it", async () => {
    const { ports: given, used } = ports();
    await runCall(call("open_scheme", { schemeId: 12, version: "published" }), STATE, given);
    expect(used[1]).toEqual(["openScheme", { schemeId: 12, name: "Synthetic motor", version: "published" }]);
  });

  it.each([404, 403])("refuses an id that the environment does not give (status %s), and opens nothing", async (status) => {
    const { ports: given, used } = ports({ scheme: { ok: false, kind: "http", status } });
    const outcome = await runCall(call("open_scheme", { schemeId: 99 }), STATE, given);
    expect(outcome.state).toBe("refused");
    expect(outcome.text).toContain("dev gives no scheme with this id");
    expect(outcome.text).toContain("find_scheme");
    expect(used).toEqual([["getScheme", 99]]);
  });

  it("opens nothing when the record has another id", async () => {
    const { ports: given, used } = ports({ scheme: { ok: true, data: { schemeId: 13, name: "Synthetic van" } } });
    const outcome = await runCall(call("open_scheme", { schemeId: 12 }), STATE, given);
    expect(outcome).toMatchObject({ state: "failed", failure: { kind: "bad-json" } });
    expect(used).toEqual([["getScheme", 12]]);
  });

  it("gives a failed read as a failure, and opens nothing", async () => {
    const { ports: given, used } = ports({ scheme: { ok: false, kind: "session-ended", status: 401 } });
    const outcome = await runCall(call("open_scheme", { schemeId: 12 }), STATE, given);
    expect(outcome).toMatchObject({ state: "failed", failure: { kind: "session-ended", status: 401 } });
    expect(used).toEqual([["getScheme", 12]]);
  });

  it("does not say that the scheme is open when the view did not open it", async () => {
    const { ports: given } = ports({ opens: false });
    const outcome = await runCall(call("open_scheme", { schemeId: 12 }), STATE, given);
    expect(outcome).toMatchObject({ state: "failed", failure: { kind: "not-opened" } });
  });
});

// The first column of the fixture, as JSON.
function columnRaw(): string {
  const { questionPages } = JSON.parse(validRaw) as { questionPages: { questions: { columns: unknown[] }[] }[] };
  return JSON.stringify(questionPages.flatMap((page) => page.questions).flatMap((question) => question.columns)[0]);
}

describe("read_question_set", () => {
  const OPEN: ChatState = { environment: "dev", scheme: { schemeId: 12, name: "Synthetic motor", version: "published" } };
  const read = (options?: Parameters<typeof ports>[0], state = OPEN) => {
    const { ports: given, used } = ports(options);
    return runCall(call("read_question_set", {}), state, given).then((outcome) => ({ outcome, used }));
  };

  it("reads the version of the scheme that is open", async () => {
    const { outcome, used } = await read();
    expect(used).toEqual([["getQuestionSet", 12, "published"]]);
    expect(outcome).toMatchObject({ state: "done", line: "Read 5 questions on 3 pages" });
    expect(dataOf(outcome.text)).toMatchObject({ scheme: { schemeId: 12, name: "Synthetic motor", version: "published" } });
  });

  it("gives each page and each question, with its text, type, options, and columns", async () => {
    const { outcome } = await read();
    const set = JSON.parse(validRaw) as { questionPages: { pageTitle: string; questions: { formName: string; text: string; controlType: string; required: boolean; options?: unknown[]; columns: unknown[] }[] }[] };
    const { pages } = dataOf(outcome.text) as { pages: { title: string; questions: Record<string, unknown>[] }[] };
    expect(pages.map((page) => page.title)).toEqual(set.questionPages.map((page) => page.pageTitle));
    const given = pages.flatMap((page) => page.questions);
    const wanted = set.questionPages.flatMap((page) => page.questions);
    expect(given).toHaveLength(wanted.length);
    given.forEach((question, index) => {
      const { formName, text, controlType, required, options = [], columns } = wanted[index];
      expect(question).toMatchObject({ name: formName, text, type: controlType, required });
      expect((question.options as unknown[] | undefined)?.length ?? 0).toBe(options.length);
      expect((question.columns as unknown[] | undefined)?.length ?? 0).toBe(columns.length);
    });
  });

  it("counts the questions by type, and those that are required", async () => {
    const { outcome } = await read();
    const set = JSON.parse(validRaw) as { questionPages: { questions: { controlType: string; required: boolean }[] }[] };
    const questions = set.questionPages.flatMap((page) => page.questions);
    const { counts } = dataOf(outcome.text) as { counts: { required: number; type: Record<string, number> } };
    expect(counts.required).toBe(questions.filter(({ required }) => required).length);
    expect(counts.type).toEqual(Object.fromEntries([...new Set(questions.map(({ controlType }) => controlType))].map((type) => [type, questions.filter(({ controlType }) => controlType === type).length])));
  });

  it("gives the counts, and names the parts that it leaves out", async () => {
    const { outcome } = await read();
    expect(outcome.text).toContain("Pages: 3. Questions: 5.");
    for (const part of Object.values(LEFT_OUT)) expect(outcome.text.split("<source-data>")[0]).toContain(part);
    expect(outcome.text).toContain("Do not conclude anything about a part that it leaves out.");
    // Core gives no meaning for these at 0, and never sends the 0.
    expect(outcome.text).toContain(
      "If maxWordLength, maxPageLimit, maxQuestionsPerPage, minDateOffset, or maxDateOffset is absent, it is 0 or not set. SchemeServe does not say what that means, so do not say that there is no limit.",
    );
    // No source proves the unit.
    expect(outcome.text).toContain("maxWordLength is a maximum length. SchemeServe does not say if it counts words or characters, so do not give a unit.");
    expect(outcome.text).toContain("With none of the three min fields, the date control sets no limit in the past. With none of the three max fields, it sets no limit in the future.");
  });

  type Fields = Record<string, unknown>;
  type RawPage = Fields & { questions: Fields[] };
  // Read the fixture with a change of its first page, and give that page.
  const pageWith = async (change: (page: RawPage) => void) => {
    const set = JSON.parse(validRaw) as { questionPages: RawPage[] };
    change(set.questionPages[0]);
    const { outcome } = await read({ set: { ok: true, data: set } });
    expect(outcome.state).toBe("done");
    return (dataOf(outcome.text) as { pages: RawPage[] }).pages[0];
  };

  // The parser knows each field of Core. A field that is new there is in no list of the tool, so this test fails.
  it.each(["page", "question", "column", "option"] as const)("shows or names each field of a %s", (kind) => {
    expect(Object.keys(FIELD_USE[kind]).sort()).toEqual([...QUESTION_SET_FIELDS[kind]].sort());
    const uses = new Set<string>(["shown", ...Object.keys(LEFT_OUT)]);
    expect(Object.entries(FIELD_USE[kind]).filter(([, use]) => !uses.has(use))).toEqual([]);
  });

  const LIMITS: Fields = {
    ...{ minDays: 1, maxDays: 2, minMonths: 3, maxMonths: 4, minYears: 5, maxYears: 6, minDateOffset: 7, maxDateOffset: 8 },
    ...{ maxWordLength: 9, uploadTypes: "pdf", readOnly: true, includeTime: true, linkText: "Synthetic link" },
  };

  it("shows the limits of a question and of a column", async () => {
    const page = await pageWith(({ questions: [first] }) => {
      Object.assign(first, LIMITS, { terms: ["1-Year"], maxPageLimit: 10, maxQuestionsPerPage: 11 });
      first.columns = [{ ...JSON.parse(columnRaw()), ...LIMITS, includeHour: true }];
    });
    expect(page.questions[0]).toMatchObject({ ...LIMITS, terms: ["1-Year"], maxPageLimit: 10, maxQuestionsPerPage: 11 });
    expect((page.questions[0].columns as Fields[])[0]).toMatchObject({ ...LIMITS, includeHour: true });
  });

  it("names the quote types of a page and a question that do not show on each one", async () => {
    const page = await pageWith((raw) => {
      Object.assign(raw, { showOnMtaQuote: false, isPostQuote: true });
      Object.assign(raw.questions[0], { showOnFirstPremiumQuote: false, showOnMtaQuote: true, showOnRenewalQuote: false });
      Object.assign(raw.questions[1], { showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true });
    });
    expect(page).toMatchObject({ quoteTypes: ["new business", "renewal"], isPostQuote: true });
    expect(page.questions[0]).toMatchObject({ quoteTypes: ["adjustment"] });
    expect(page.questions[1]).not.toHaveProperty("quoteTypes");
  });

  it("gives the key of an option when it is not the same as the value", async () => {
    const page = await pageWith(({ questions: [first] }) => {
      first.options = [{ key: "T", value: "Tiles" }, { key: "Slate", value: "Slate" }, { key: "Thatch", value: null }];
    });
    expect(page.questions[0].options).toEqual([{ key: "T", value: "Tiles" }, "Slate", "Thatch"]);
  });

  it("does not run with no open scheme", async () => {
    const { outcome, used } = await read(undefined, STATE);
    expect(outcome.state).toBe("refused");
    expect(outcome.text).toContain("No scheme is open.");
    expect(used).toEqual([]);
  });

  it("gives a failed read, and a set that Assist cannot read, as a failure", async () => {
    expect((await read({ set: { ok: false, kind: "http", status: 500 } })).outcome).toMatchObject({ state: "failed", failure: { kind: "http", status: 500 } });
    const unreadable = (await read({ set: { ok: true, data: { questionPages: "Private text" } } })).outcome;
    expect(unreadable).toMatchObject({ state: "failed", failure: { kind: "bad-json" } });
    expect(unreadable.text).not.toContain("Private text");
  });
});
