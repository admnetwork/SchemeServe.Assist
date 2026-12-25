import { describe, expect, it } from "vitest";
import { answers, callFor, dataOf, fails, noteOf, OPEN, portsWith, rawRule, rulesOf, THATCH, validSet } from "../../../../test/chat-reads";
import { runCall } from "../registry";
import type { ChatReads, ReadResult } from "../tool";
import { CHECK_LEFT_OUT } from "./checks";
import { ENDORSEMENT_LEFT_OUT, LOOKUP_BLOCK, LOOKUP_LEFT_OUT, RATING_LEFT_OUT } from "./library";
import { LEFT_OUT as QUESTION_PARTS } from "./question-set";
import { RULE_LEFT_OUT } from "./rules";
import { READS_AT_ONCE, READS_FOR_SOURCE, SEARCH_SOURCES } from "./search";

// One search across the sources of the open scheme. All names and values are made up.

type Hit = { source: string; id: number | string; places: string[]; morePlaces?: number } & Record<string, unknown>;

function roofSet(lookups: number[] = [71]) {
  const set = validSet() as { questionPages: { pageTitle: string; questions: Record<string, unknown>[] }[] };
  const [first] = set.questionPages[0].questions;
  set.questionPages[0].questions.push({ ...first, formName: "RoofType", text: "<b>What is the roof made of?</b>", options: [{ key: "T", value: "Thatched" }] });
  lookups.forEach((id, index) => (set.questionPages[0].questions[index] = { ...set.questionPages[0].questions[index], fileLookup: String(id) }));
  return set;
}
const ratingOf = (ratingId: number, value: string) => ({
  ratingId, schemeId: 40001, insurerId: 0, riskGroupId: 0, recordType: "FirstPremium", isMainRiskGroup: true,
  tables: [{ runIndex: 0, rows: [{ conditions: [{ name: "Answer", parameter: "RoofType", value, columnIndex: 0 }], actions: [{ name: "SetRate", parameter: "Roof", value: "2.75", columnIndex: 1 }] }] }],
});
const entry = (ratingId: number) => ({ ratingId, insurerId: 0, riskGroupId: null, recordType: "firstPremium" });
const lookup = (id: number, rows: (string | null)[][], rowCount = rows.length) => ({ dataLookupId: id, displayName: `Lookup ${id}`, columns: ["Roof", "Band"], rows, rowCount });

const ALL: Partial<ChatReads> = {
  getQuestionSet: answers(roofSet()),
  loadRules: answers(rulesOf([THATCH, rawRule(5011, [{ type: "Always Run" }], [{ type: "Refer", values: { Reason: "Other" } }])])),
  listEndorsements: answers({ items: [{ endorsementLibId: 1, insurerId: 0, title: "Roof", body: "<p>That<b>ch</b> clause</p>", identifier: "SYN1", type: "Conditions" }, { endorsementLibId: 2, insurerId: 0, title: "Other", body: "None", identifier: "SYN2", type: "Conditions" }], reported: 2 }),
  listLookups: answers([{ dataLookupId: 71, displayName: "Lookup 71" }]),
  getLookupRows: answers(lookup(71, [["Slate", "A"], ["thatch", "B"]])),
  listRatings: answers([entry(901), entry(902)]),
  getRating: async (id) => ({ ok: true, data: ratingOf(id, id === 901 ? "Thatched" : "Slate") }),
  listInsurers: answers([]),
};
const HELD = { name: "getapiresponse", parameter: "x|secret-thatch", value: "secret-thatch", columnIndex: 2 };
function heldRating(id: number) {
  const rating = ratingOf(id, "Slate");
  rating.tables[0].rows[0].actions.push(HELD);
  return rating;
}
const search = (args: unknown, reads: Partial<ChatReads> = {}) => runCall(callFor("search_scheme", args), OPEN, portsWith({ ...ALL, ...reads }));
const hitsOf = (text: string) => dataOf<{ hits: Hit[] }>(text).hits;

describe("search_scheme", () => {
  it("finds the text in each source, with the id and the place of each hit", async () => {
    const outcome = await search({ text: " THATCH " });
    expect(outcome).toMatchObject({ state: "done", line: "Found 5 matches in 6 sources" });
    expect(dataOf(outcome.text)).toMatchObject({ hitsBySource: { questions: 1, rules: 1, endorsements: 1, lookups: 1, ratings: 1, checks: 0 } });
    expect(hitsOf(outcome.text)).toEqual([
      { source: "questions", id: "RoofType", name: "What is the roof made of?", page: "Shop details", places: ["options, value"] },
      { source: "rules", id: 5010, name: "Refers when the answer to “What is the roof made of?” is Thatched", places: ["summary", "condition C1, test value", "condition C1, words"] },
      { source: "endorsements", id: 1, name: "Roof", code: "SYN1", places: ["body"] },
      { source: "lookups", id: 71, name: "Lookup 71", places: ["row 2, column Roof"] },
      { source: "ratings", id: 901, name: "firstPremium, Main, Any insurer", places: ["table 1, row 1, condition Answer"] },
    ]);
  });

  it("counts the rules that match, on and off, for each insurer, also on a later page", async () => {
    const roof = (id: number, over: Record<string, unknown>) => ({ ...THATCH, ruleId: id, ...over });
    const data = rulesOf([roof(5010, { insurerId: 41 }), roof(5011, { insurerId: 41, enabled: false }), roof(5012, {}), rawRule(5013, [{ type: "Always Run" }], [{ type: "Decline" }], { insurerId: 42 })], { insurerNames: new Map([[41, "Synthetic Mutual"], [42, "Example Re"]]) });
    const outcome = await search({ text: "thatch", source: "rules" }, { loadRules: answers({ ...data, checkSources: { ...data.checkSources, insurerIds: [41, 42] } }) });
    const { matchedRules, hits } = dataOf<{ matchedRules: unknown; hits: Hit[] }>(outcome.text);
    expect(matchedRules).toMatchObject({ all: { rules: 3, on: 2, off: 1, rulesWithAction: { Refer: { rules: 3, on: 2, off: 1 } } } });
    expect(noteOf(outcome.text)).toMatch(/A rule for \"Any insurer\" also runs for each named insurer.*An insurer with 0 rules has no rule of its own that matches/);
    expect((matchedRules as { insurers: Record<string, unknown>[] }).insurers.map(({ insurer, rules, on, off }) => [insurer, rules, on, off]).sort()).toEqual([["Any insurer", 1, 1, 0], ["Example Re", 0, undefined, undefined], ["Synthetic Mutual", 2, 1, 1]]);
    expect(hits.map(({ id, off }) => [id, off])).toEqual([[5010, undefined], [5011, true], [5012, undefined]]);
    expect(noteOf(outcome.text)).toMatch(/matchedRules .*Use these counts/);
    expect(dataOf(await search({ text: "asbestos" }).then(({ text }) => text))).not.toHaveProperty("matchedRules");
  });

  it("gives the ids of the matching rules that are off, with a limit and the count of the rest", async () => {
    const roof = (id: number, enabled: boolean) => ({ ...THATCH, ruleId: id, enabled });
    const other = rawRule(5999, [{ type: "Always Run" }], [{ type: "Decline" }], { enabled: false });
    const find = async (raw: unknown[], from = 1) => {
      const { text } = await search({ text: "thatch", source: "rules", from }, { loadRules: answers(rulesOf(raw)) });
      return { note: noteOf(text), counts: dataOf<{ matchedRules: { offRuleIds: Record<string, number[]>; offRuleIdsNotShown?: number } }>(text).matchedRules };
    };
    const few = await find([roof(5010, true), roof(5011, false), roof(5012, true), roof(5013, false), other]);
    expect(few.counts.offRuleIds).toEqual({ Refer: [5011, 5013] });
    // A rule is in the list of each of its actions, so nobody guesses which ones refer.
    const two = rawRule(5014, [{ type: "Get Answer", values: { QuestionName: "RoofType" }, testValue: "Thatched" }], [{ type: "Refer" }, { type: "Decline" }], { enabled: false });
    const none = rawRule(5015, [{ type: "Get Answer", values: { QuestionName: "RoofType" }, testValue: "Thatched" }], [], { enabled: false });
    expect((await find([roof(5011, false), two, none])).counts.offRuleIds).toEqual({ Refer: [5011, 5014], Decline: [5014], "no action": [5015] });
    expect(few.counts).not.toHaveProperty("offRuleIdsNotShown");
    expect(few.note).toMatch(/offRuleIds has, for each action, .* that match and are off.*offRuleIdsNotShown.*A rule with two actions is in each of the two lists.*Name the rules that are off only from these lists/);
    expect((await find([roof(5010, true)])).counts.offRuleIds).toEqual({});
    const many = await find(Array.from({ length: 130 }, (_, n) => roof(6000 + n, n >= 60)), 2);
    expect(many.counts.offRuleIds).toEqual({ Refer: Array.from({ length: 50 }, (_, n) => 6000 + n) });
    expect(many.counts.offRuleIdsNotShown).toBe(10);
  });

  it("says which insurer has a rule that code did not search in full, and keeps two insurers with one name apart", async () => {
    const roof = (id: number, insurerId: number) => ({ ...THATCH, ruleId: id, insurerId });
    const held = rawRule(5013, [{ type: "Made-up type", values: { Secret: "thatch" } }], [{ type: "Refer" }], { insurerId: 43 });
    const data = rulesOf([roof(5010, 41), roof(5011, 42), roof(5012, 42), held], { insurerNames: new Map([[41, "Example Re"], [42, "Example Re"], [43, "Synthetic Mutual"]]) });
    const from = async (insurerIds: number[]) => {
      const { text } = await search({ text: "thatch", source: "rules" }, { loadRules: answers({ ...data, checkSources: { ...data.checkSources, insurerIds } }) });
      return { note: noteOf(text), counts: dataOf<{ matchedRules: { insurers: Record<string, unknown>[]; insurersNotShown?: number } }>(text).matchedRules };
    };
    const { note, counts } = await from([41, 42, 43, 44]);
    expect(counts.insurers.map(({ id, rules, notSearchedInFull }) => [id, rules, notSearchedInFull])).toEqual([[42, 2, undefined], [41, 1, undefined], [43, 0, 1], [44, 0, undefined]]);
    expect(note).toMatch(/notSearchedInFull .*do not say that such an insurer has no rule of its own that matches/);
    const many = (await from(Array.from({ length: 60 }, (_, index) => index + 41))).counts;
    expect(many.insurers).toHaveLength(20);
    expect(many.insurersNotShown).toBe(40);
    expect(many.insurers.slice(0, 3).map(({ id }) => id)).toEqual([42, 41, 43]);
  });

  it("does not speak of the rules for any insurer when none matches", async () => {
    const data = rulesOf([{ ...THATCH, insurerId: 41 }], { insurerNames: new Map([[41, "Synthetic Mutual"]]) });
    const note = noteOf((await search({ text: "thatch", source: "rules" }, { loadRules: answers(data) })).text);
    expect(note).toContain("matchedRules");
    expect(note).not.toContain("also runs for each named insurer");
  });

  it("says which sources it searched, with the counts, and what no search covers", async () => {
    const note = noteOf((await search({ text: "thatch" })).text);
    for (const text of ["questions: searched 6.", "rules: searched 2.", "endorsements: searched 2.", "lookups: searched 1.", "ratings: searched 2.", "checks: searched"]) expect(note).toContain(text);
    expect(note).toContain("The search does not cover the document templates");
    expect(note).toContain("validators");
  });

  it("gives no value of a rating, and does not search an item that can hold a password", async () => {
    const outcome = await search({ text: "secret-thatch" }, { getRating: async (id) => ({ ok: true, data: heldRating(id) }) });
    expect(hitsOf(outcome.text)).toEqual([]);
    expect(noteOf(outcome.text)).toContain("ratings: searched in part, 2 of 2. Code held back the parameters or the value of 2 items, so they are not in the search.");
    expect(noteOf(outcome.text)).toContain("Do not say that the scheme does not have the text.");
    expect((await search({ text: "2.75" })).text).not.toContain("2.75");
  });

  it("searches one source when the call names it", async () => {
    const outcome = await search({ text: "thatch", source: "rules" }, { getQuestionSet: fails("http", 500), listRatings: fails("http", 500) });
    expect(outcome.line).toBe("Found 1 match in 1 source");
    expect(noteOf(outcome.text)).toContain("The search did not look in the other sources.");
  });

  it("with no hit in a source that failed, does not let the model say that nothing exists", async () => {
    const outcome = await search({ text: "asbestos" }, { loadRules: fails("http", 403) });
    expect(outcome).toMatchObject({ state: "done", line: "Found no match in 6 sources, and 2 were not searched in full" });
    const note = noteOf(outcome.text);
    expect(note).toContain("rules: not searched, because the read failed (http, status 403).");
    expect(note).toContain("The search is not complete. Do not say that the scheme does not have the text. Say which sources were not searched in full: rules, checks.");
  });

  it("with no hit in a full search, says what the search compares", async () => {
    const outcome = await search({ text: "asbestos" });
    expect(outcome.line).toBe("Found no match in 6 sources");
    expect(noteOf(outcome.text)).toContain("The search compares the text only.");
    expect(noteOf(outcome.text)).not.toContain("The search is not complete.");
  });

  it("fails when each source failed, and when the session ended in one", async () => {
    const broken = fails("http", 500);
    expect(await search({ text: "a" }, { getQuestionSet: broken, loadRules: broken, listEndorsements: broken, listRatings: broken })).toMatchObject({ state: "failed", failure: { kind: "http", status: 500 } });
    expect(await search({ text: "a" }, { getRating: fails("session-ended", 401) })).toMatchObject({ state: "failed", failure: { kind: "session-ended" } });
    expect((await search({ text: "a", source: "ratings" }, { listRatings: broken })).state).toBe("failed");
  });

  it("says when it did not search all of a source", async () => {
    const many = Array.from({ length: READS_FOR_SOURCE + 3 }, (_, n) => entry(1000 + n));
    const outcome = await search(
      { text: "asbestos" },
      {
        listRatings: answers(many),
        getRating: async (id) => (id === 1001 ? { ok: false, kind: "http", status: 500 } : { ok: true, data: ratingOf(id, "Slate") }),
        listEndorsements: answers({ items: [], reported: 4 }),
        getLookupRows: answers(lookup(71, Array.from({ length: LOOKUP_BLOCK }, () => ["Slate", null]), LOOKUP_BLOCK + 9)),
        loadRules: answers(rulesOf([THATCH, { ruleId: 5013 }], { notRead: ["1 rule not read: made-up."] })),
      },
    );
    const note = noteOf(outcome.text);
    expect(note).toContain(`ratings: searched in part, ${READS_FOR_SOURCE - 1} of ${READS_FOR_SOURCE + 3}. 1 could not be read (http, status 500). 3 were not read, because one search reads ${READS_FOR_SOURCE} at most.`);
    expect(note).toContain("endorsements: searched in part, 0 of 4.");
    expect(note).toContain(`lookups: searched in part, 1 of 1. In 1 lookup, it searched the first ${LOOKUP_BLOCK} rows only.`);
    expect(note).toContain("rules: searched in part, 1 of 2. Assist did not read these parts: 1 rule not read: made-up.");
    expect(outcome.line).toContain("were not searched in full");
  });

  it("reads a few items at one time, and stops after SchemeServe says that there are too many calls", async () => {
    let open = 0;
    let most = 0;
    let asked = 0;
    const getRating = async (id: number): Promise<ReadResult<unknown>> => {
      asked += 1;
      open += 1;
      most = Math.max(most, open);
      await new Promise((resolve) => setTimeout(resolve, 0));
      open -= 1;
      return asked > 6 ? { ok: false, kind: "http", status: 429 } : { ok: true, data: ratingOf(id, "Slate") };
    };
    const outcome = await search({ text: "asbestos", source: "ratings" }, { listRatings: answers(Array.from({ length: 30 }, (_, n) => entry(1000 + n))), getRating });
    expect(most).toBe(READS_AT_ONCE);
    expect(asked).toBeLessThan(6 + 2 * READS_AT_ONCE);
    expect(noteOf(outcome.text)).toContain("were not read, because SchemeServe refused more calls for now.");
  });

  it("gives a few places of an item, with the number of the others, and the hits in pages", async () => {
    const rows = Array.from({ length: 50 }, () => ["Thatch", null]);
    const [hit] = hitsOf((await search({ text: "thatch", source: "lookups" }, { getLookupRows: answers(lookup(71, rows)) })).text);
    expect(hit.places.length + (hit.morePlaces ?? 0)).toBe(50);
    expect(hit.places.length).toBeLessThan(50);
    const many = rulesOf(Array.from({ length: 900 }, (_, n) => ({ ...THATCH, ruleId: n + 1 })));
    const first = await search({ text: "thatch", source: "rules" }, { loadRules: answers(many) });
    const { length } = hitsOf(first.text);
    expect(noteOf(first.text)).toContain(`It has hits 1 to ${length} of 900.`);
    expect(first.line).toBe("Found 900 matches in 1 source");
    expect(length).toBeLessThan(900);
    expect(dataOf<{ hitsBySource: unknown }>(first.text).hitsBySource).toEqual({ rules: 900 });
    expect(hitsOf((await search({ text: "thatch", source: "rules", from: String(length + 1) }, { loadRules: answers(many) })).text)[0].id).toBe(length + 1);
    expect((await search({ text: "thatch", from: 99 })).state).toBe("refused");
  });

  it("finds a column by its full name, and a page by its title", async () => {
    expect(hitsOf((await search({ text: "stockitems_value", source: "questions" })).text)).toMatchObject([{ id: "StockItems", places: ["columns Value, full name"] }]);
    expect(hitsOf((await search({ text: "shop details", source: "questions" })).text)).toMatchObject([{ source: "questions", name: "Shop details", places: ["page title"] }]);
  });

  it("counts a held-back part of a rule as a gap", async () => {
    const raw = [rawRule(1, [{ type: "Always Run" }], [{ type: "API Request", values: { Key: "secret-thatch" } }])];
    const outcome = await search({ text: "secret-thatch", source: "rules" }, { loadRules: answers(rulesOf(raw)) });
    expect(hitsOf(outcome.text)).toEqual([]);
    expect(noteOf(outcome.text)).toContain("rules: searched in part, 1 of 1.");
    expect(noteOf(outcome.text)).toContain("The search is not complete.");
  });

  it.each([
    ["mutual", "insurer"],
    ["contents", "riskGroup"],
    ["midterm", "recordType"],
    ["2026-02", "from"],
    ["2027-03", "to"],
    ["902", "id"],
  ])("finds %s in the scope of a rating", async (text, place) => {
    const scoped = { ratingId: 902, insurerId: 41, riskGroupId: 12, recordType: "midTermAdjustment", effectiveFromDate: "2026-02-01T00:00:00", effectiveToDate: "2027-03-01T00:00:00" };
    const outcome = await search({ text, source: "ratings" }, {
      listRatings: answers([entry(901), { ...entry(902), recordType: "renewal" }, scoped]),
      listInsurers: answers([{ insurerId: 41, name: "Synthetic Mutual" }]),
      listRiskGroups: answers([{ riskGroupId: 12, schemeId: 40001, name: "Contents", defaultInsurer: 0 }]),
    });
    expect(hitsOf(outcome.text)).toMatchObject([{ id: 902, places: [place] }]);
  });

  it("says that it did not search the names of the risk groups when it could not read them", async () => {
    const outcome = await search({ text: "contents", source: "ratings" }, { listRatings: answers([{ ...entry(901), riskGroupId: 12 }]), listRiskGroups: fails("http", 403) });
    expect(noteOf(outcome.text)).toContain("ratings: searched in part, 1 of 1. Assist could not read the names of the risk groups (http, status 403).");
  });

  it("finds a range of a rating, and a number of a question, a page, and a rule", async () => {
    const ranged = ratingOf(901, "Slate");
    Object.assign(ranged.tables[0].rows[0].conditions[0], { rangeMin: 31.25, rangeMax: 78125 });
    for (const [text, place] of [["31.25", "rangeMin"], ["78125", "rangeMax"]]) {
      const outcome = await search({ text, source: "ratings" }, { listRatings: answers([entry(901)]), getRating: answers(ranged) });
      expect(hitsOf(outcome.text)).toMatchObject([{ id: 901, places: [`table 1, row 1, condition Answer, ${place}`] }]);
    }
    const set = roofSet();
    Object.assign(set.questionPages[0].questions[0], { maxWordLength: 4321, columns: [] });
    expect(hitsOf((await search({ text: "4321", source: "questions" }, { getQuestionSet: answers(set) })).text)).toMatchObject([{ places: ["maxWordLength"] }]);
    expect(hitsOf((await search({ text: "777", source: "rules" }, { loadRules: answers(rulesOf([{ ...THATCH, priority: 777 }])) })).text)).toMatchObject([{ id: 5010, places: ["priority"] }]);
  });

  it("finds the name of a lookup that is not in the list of the account", async () => {
    const outcome = await search({ text: "lookup 71", source: "lookups" }, { listLookups: answers([]) });
    expect(hitsOf(outcome.text)).toMatchObject([{ id: 71, name: "Lookup 71", places: ["name"] }]);
  });

  it("never says that a source was searched in full", async () => {
    for (const source of [undefined, ...SEARCH_SOURCES]) {
      const outcome = await search({ text: "asbestos", ...(source ? { source } : {}) });
      expect(hitsOf(outcome.text)).toEqual([]);
      expect(noteOf(outcome.text)).not.toContain("in full");
      expect(noteOf(outcome.text)).toContain("Assist searched each item that it read. The line of each source names the parts that are not in the search.");
    }
  });

  it.each([["ratings", { listRatings: answers([]) }], ["endorsements", { listEndorsements: answers({ items: [], reported: 0 }) }], ["rules", { loadRules: answers(rulesOf([])) }]])("with no item in the %s, does not say that the source is empty", async (source, reads) => {
    const note = noteOf((await search({ text: "thatch", source }, reads)).text);
    expect(note).toContain(`${source}: searched in part, 0 of 0.`);
    expect(note).toContain("another master account");
    expect(note).toContain("The search is not complete.");
  });

  it.each([
    ["the list", { listEndorsements: fails("http", 429) }, "endorsements: not searched, because the read failed (http, status 429)."],
    ["a smaller read", { listEndorsements: answers({ items: [{ endorsementLibId: 1, insurerId: 41, title: "Roof" }], reported: 1 }), listInsurers: fails("http", 429) }, "endorsements: searched in part, 1 of 1."],
  ])("starts no other source after a 429 in %s, and names those that it did not search", async (_label, reads, own) => {
    let asked = 0;
    const listRatings: ChatReads["listRatings"] = async () => {
      asked += 1;
      return { ok: true, data: [] };
    };
    const outcome = await search({ text: "thatch" }, { ...reads, listRatings });
    const note = noteOf(outcome.text);
    expect(outcome.state).toBe("done");
    expect(asked).toBe(0);
    expect(note).toContain(own);
    for (const source of ["lookups", "ratings", "checks"]) expect(note).toContain(`${source}: not searched, because SchemeServe refused more calls for now.`);
    expect(note).toContain("Say which sources were not searched in full: endorsements, lookups, ratings, checks.");
    expect(hitsOf(outcome.text).map(({ source }) => source)).toEqual(expect.arrayContaining(["questions", "rules"]));
  });

  it("names the sources that it did not search when the first one got a 429", async () => {
    const outcome = await search({ text: "thatch" }, { getQuestionSet: fails("http", 429) });
    expect(outcome).toMatchObject({ state: "failed", failure: { kind: "http", status: 429 } });
    expect(outcome.text).toContain("Assist did not search these sources: questions, rules, endorsements, lookups, ratings, checks.");
  });

  it.each([
    ["questions", [...Object.values(QUESTION_PARTS), "the yes/no settings, such as required"]],
    ["rules", [...Object.values(RULE_LEFT_OUT), "the names of the parameters", "if a rule is on or off", "the place in the run order"]],
    ["endorsements", [...Object.values(ENDORSEMENT_LEFT_OUT), "a field that this tool does not know"]],
    ["lookups", Object.values(LOOKUP_LEFT_OUT)],
    ["ratings", [...Object.values(RATING_LEFT_OUT), "the draft ratings", "a field that this tool does not know"]],
    ["checks", [...Object.values(CHECK_LEFT_OUT), "the state of a check"]],
  ])("names each part of the %s that is not in the search", async (source, parts) => {
    const note = noteOf((await search({ text: "thatch", source })).text);
    const line = note.slice(note.indexOf("Not in the search: "));
    for (const part of parts) expect(line).toContain(part);
  });

  it("finds the reason of a check that did not run", async () => {
    const rules = rulesOf([THATCH]);
    const reads = { loadRules: answers({ ...rules, checkSources: { ...rules.checkSources, library: null } }) };
    const text = "endorsement";
    const outcome = await search({ text, source: "checks" }, reads);
    expect(hitsOf(outcome.text).find(({ id }) => id === "missing-reference")?.places).toContain("reason");
  });

  it("finds a warning of a check", async () => {
    const raw = [rawRule(1, [{ type: "Always Run" }], [{ type: "Include Endorsement", values: { EndorsementValue: "SYN99" } }])];
    const hits = hitsOf((await search({ text: "syn99", source: "checks" }, { loadRules: answers(rulesOf(raw)) })).text);
    expect(hits).toContainEqual({ source: "checks", id: "missing-reference", name: "A rule names something that is not on the scheme", places: ["finding 1"] });
  });

  it.each([
    [{}, /\$\.text: expected/],
    [{ text: " " }, /\$\.text: expected/],
    [{ text: 7 }, /\$\.text: expected/],
    [{ text: "a", source: "cases" }, new RegExp(`\\$\\.source: expected one of ${SEARCH_SOURCES.join(", ")}`)],
    [{ text: "a", source: '["rules"]' }, /\$\.source: expected/],
    [{ text: "a", from: 0 }, /\$\.from: expected/],
    [{ text: "a", scheme: 1 }, /expected only text, source, from/],
  ])("refuses %j", async (args, reason) => {
    const outcome = await search(args);
    expect(outcome.state).toBe("refused");
    expect(outcome.text).toMatch(reason);
  });

  it("needs an open scheme", async () => {
    expect(await runCall(callFor("search_scheme", { text: "a" }), { environment: "dev" }, portsWith(ALL))).toMatchObject({ state: "refused", line: "No scheme is open. Open a scheme first." });
  });
});
