// @vitest-environment jsdom
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanup, configure, fireEvent, render, screen as page } from "@testing-library/react";
import { createElement, useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createRating, getRating, listRatings } from "../../src/client/ratings";
import { fakeCore } from "../../test/fake-core";
import { fakeFetch, json } from "../../test/fake-fetch";
import { decline, listSpec } from "../../test/rules-review";
import { FULL, open as openRules, suggestionFor, without } from "../../test/rules-review-view";
import { PATH_SPEC, pathModel, RATED_SPEC, UNPRICED_SPEC } from "../../test/rules-path";
import { App } from "../../src/ui/App";
import { repeatQuestion } from "../../src/ui/build/repeat-question";
import { ASKED_TWICE_TEXT, SpecAskedTwice } from "../../src/ui/build/SpecAskedTwice";
import { decisionQuestionsText } from "../../src/domain/build/rules/decision-questions";
import type { TwiceGroup } from "../../src/domain/build/spec-asked-twice";
import { GROUP_TEXT, QUESTION_TEXT } from "../../src/ui/build/rules-groups-text";
import { agreeText, RATING_TEXT, VALUE_HEAD } from "../../src/ui/build/rating-editor-words";
import { DECISION_QUESTIONS_TEXT, DecisionQuestions } from "../../src/ui/build/DecisionQuestions";
import { RULES_TEXT } from "../../src/ui/build/rules-review-text";
import { given } from "../../test/rule-match";
import { test as tests } from "../../test/rule-result";
import { addQuestion, sectionReply, startsReply, type ActBody } from "../../test/spec-build";
import { isClosedPart, readOpened } from "./closed-lists";
import { CREDENTIALS, specCore } from "./core";
import { readPage, type PageDecision } from "./page-state";
import { KNOWN_GROUPS, newMemory, nextMapping, nextMove, nextSuggestion, questionFrom, repeatOf, TEST_WORDING, unknownButtons, USE_BUILD } from "./policy";
import { basesOfPrices, optionalQuestionsRead, ruleLines } from "./records";
import { overviewText, reportText, runSteps, type RunnerDeps } from "./runner";
import { choicesOf, exampleLines, OPEN_SETTING, STEPS, stepsOf, type Screen, type Step } from "./steps";

// The steps of the start-to-end run on the real app in jsdom, with a fake model and the fake SchemeServe of the run. It finds a change of the
// words or the form of the page before a person starts the real run. Synthetic values only.

vi.mock("../../src/client/retry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/client/retry")>();
  return { ...actual, READ_PAUSE_MS: 0, pacedReads: (api: Parameters<typeof actual.pacedReads>[0]) => actual.pacedReads(api, { pauseMs: 0 }) };
});

beforeEach(() => configure({ asyncUtilTimeout: 10_000, reactStrictMode: true }));
afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});

const FILE = "/synthetic/Kennel scheme.md";

// The fake model with one suggested question. The text about the roof needs its answer.
const TALK = "Did you talk with the client about the roof?";
const suggestingModel: typeof pathModel = (url, init) =>
  (JSON.parse(String(init.body)) as ActBody).task === "build-suggest"
    ? sectionReply({ suggestions: [{ quotes: ["Refer a thatch roof, after a talk with the client"], question: TALK, controlType: "YesNo", options: [], table: null, page: "PageKennel", reason: "The rule needs the talk." }], notes: [] })
    : pathModel(url, init);

// The check of the rules against the whole specification: no text disagrees with a rule.
function disagree(init: RequestInit): Response | undefined {
  const { task, rules = [] } = JSON.parse(String(init.body)) as { task: string; rules?: { id: string }[] };
  return task === "build-opposites" ? json(200, { reply: { rules: rules.map(({ id }) => ({ id, against: [] })) } }) : undefined;
}

function appScreen(core: ReturnType<typeof specCore>, model = pathModel, text = PATH_SPEC): Screen {
  const api = fakeFetch(async (url, init) => {
    if (url.endsWith("/api/session")) return json(200, { mode: "local" });
    if (url.endsWith("/api/usage")) return new Response(null, { status: 204 });
    if (url.endsWith("/api/act")) return disagree(init) ?? model(url, init);
    if (!url.startsWith("http")) return json(404, {});
    const answer = await core.answer({ method: init.method ?? "GET", url, body: (init.body ?? undefined) as string | Blob | undefined, headers: Object.fromEntries(new Headers(init.headers)) });
    if (answer === undefined) throw new TypeError("The router stopped the request.");
    return answer;
  });
  const at = <T extends Element>(selector: string, index: number) => document.querySelectorAll<T & HTMLElement>(selector)[index]!;
  return {
    open: async () => {
      render(createElement<{ fetch: typeof api.fetch }>(App, { fetch: api.fetch }));
      await page.findByRole("heading", { name: "Sign in" });
    },
    read: async () => readPage(),
    press: async ({ index }) => void fireEvent.click(at("button", index)),
    choose: async (index, value) => void fireEvent.change(at("select", index), { target: { value } }),
    toggle: async (index) => void fireEvent.click(at("input", index)),
    fillAt: async (index, value) => void fireEvent.change(at("input", index), { target: { value } }),
    writeAt: async (index, value) => void fireEvent.change(at("textarea", index), { target: { value } }),
    fill: async (label, value) => void fireEvent.change(page.getAllByLabelText(label)[0]!, { target: { value } }),
    has: async (label) => page.queryAllByLabelText(label).length > 0,
    attach: async (label) => void fireEvent.change(await page.findByLabelText(label), { target: { files: [new File([text], "Kennel scheme.md")] } }),
  };
}

const notesOf = ({ steps }: { steps: { notes: Record<string, unknown> }[] }) => Object.assign({}, ...steps.map((one) => one.notes)) as Record<string, unknown>;

function deps(core: ReturnType<typeof specCore>, screen: Screen, more: Partial<RunnerDeps> = {}) {
  const saved = new Map<string, string>();
  const pictures: string[] = [];
  const own: RunnerDeps = {
    screen,
    file: FILE,
    core,
    credentials: CREDENTIALS,
    signs: () => 0,
    policy: "careful",
    check: () => {
      if (core.refused.length > 0) throw new Error(`The run refused a request: ${core.refused.join(", ")}`);
    },
    now: Date.now,
    pause: () => new Promise((resolve) => setTimeout(resolve, 20)),
    quietMs: 5000,
    calls: [],
    consoleErrors: [],
    failedRequests: [],
    picture: async (name) => void pictures.push(name),
    save: (name, text) => void saved.set(name, text),
    log: () => {},
    ...more,
  };
  return { own, saved, pictures };
}

it.each([
  ["/rules/", "Failed", 0],
  ["/schemes/", "Not run", 0],
])("fails when SchemeServe refuses a write to %s, and keeps the notes and the files", async (path, state, rules) => {
  const core = specCore();
  const refusing: typeof core = { ...core, answer: async (request) => (request.method === "POST" && new URL(request.url).pathname === path ? json(400, { title: "Refused", status: 400 }) : core.answer(request)) };
  const { own, saved } = deps(refusing, appScreen(refusing));
  const report = await runSteps(STEPS, own);
  expect(report).toMatchObject({ ok: false, failedStep: "confirm the import" });
  expect(report.steps.at(-1)!.error).toMatch(new RegExp(`^The import did not write everything\\. .*${state}`));
  expect(saved.get("overview.txt")).toContain('The run stopped at the step "confirm the import"');
  expect(notesOf(report)).toHaveProperty("results");
  expect(core.posts.filter((post) => post.path === "/rules/")).toHaveLength(rules);
}, 60_000);

it("goes from the sign-in to the records of the import, and saves each step", async () => {
  const core = specCore();
  const { own, saved, pictures } = deps(core, appScreen(core));
  const report = await runSteps(STEPS, own);
  expect(report.steps.find(({ ok }) => !ok)).toBeUndefined();
  expect(report).toMatchObject({ ok: true, failedStep: null, refusedRequests: [] });
  const notes = notesOf(report);
  // The two referrals with no level are one choice. The policy builds the thatch roof without the talk, and leaves out the warning with no place.
  // No endorsement of the list has the words of the tiled roof, so it gets a test wording.
  expect((notes.choices as { choice: string }[]).map(({ choice }) => choice.replace(/: \D.*/, ""))).toEqual(["Authority level: 1", "Build it without that part", "Accept the number", "Leave out", "Type a test wording"]);
  expect(notes["warnings with a question on a page"]).toBe(1);
  // The Kennel page also has the question of the warning. The other pages come with each new set.
  expect(notes.records).toMatchObject({
    schemes: 1,
    questionsByPage: { Kennel: 6 },
    rules: 11,
    rulesByAction: { Refer: 4, "Include Endorsement": 2, "Remove Endorsement": 2, "Generate Document": 3 },
    rulesThatMakeADocument: 3,
    endorsements: 2,
    templates: 2,
    wordingNeeded: { "Statement of Fact": 1, "Policy Schedule": 2, endorsements: 1 },
    ratings: 0,
  });
  // The defaults of the documents are in use, and each preview has a picture.
  expect(notes["pressed the defaults of the documents"]).toBe(false);
  expect(pictures).toHaveLength(STEPS.length + 2);
  expect(pictures).toEqual(expect.arrayContaining(["10-read-the-documents-preview-of-Statement-of-Fact.png", "10-read-the-documents-preview-of-Policy-Schedule.png"]));
  expect(saved.get("document-Policy-Schedule.html")).toContain("Wording needed");
  // The person still sees the decisions of the documents after the hand over, and the notes about the import.
  const open = report.stillOpen.map(({ step, place, text }) => `${step} | ${place} | ${text}`).join("\n");
  expect(open).toMatch(/hand over \| Documents \| Number of dogs\. Decision needed/);
  expect(open).toMatch(/hand over \| What to know before the import \| .*no category, no insurer/);
  expect(reportText(report)).toContain("What the person still sees as open or missing:");
  expect(pictures[0]).toBe("01-sign-in.png");
  expect(saved.get("08-make-the-choices.txt")).toContain("No decision is open");
  // The specification has no rate, so there is no reading and no rating.
  expect(notes.rating).toBe("The specification has no rate.");
  expect(notes["how Assist made the sections"]).toBe("Assist used the text as it is.");
  // What a person compares with the specification.
  const overview = saved.get("overview.txt")!;
  expect(overview).toMatch(/WHAT WAS BUILT[^]+Page "Kennel": 6\n  How many dogs are there\? \(Dogs\), Number[^]+Rules .+: 11\n[^]+More than 20 dogs[^]+Endorsements: 2\n[^]*  0001 Fence condition/);
  expect(overview).toMatch(/WHAT WAS LEFT OUT[^]+Sections with no question: 7\. Policy Schedule: .*It asks no question\.[^]+Rules that lose a part: .+Thatch[^]+You left out 1 item of the rules.+: Warning: “Warn the broker to ask again about the vet”[^]+WHAT IS OPEN\n  .+[^]+THE CHOICES OF THE RUN/);
  expect(overview).toContain("Nothing compares it with an answer key.");
  // The set is published for a rating.
  expect(notes["published question sets"]).toBe(1);
  // The closed lists are in the text, and the page after it has them closed again.
  expect(saved.get("08-make-the-choices.txt")).toContain("Warn the broker to ask again about the vet");
  expect(readPage().buttons.filter(({ name, isToggle, isOpen }) => isToggle && isOpen && name.startsWith("Close the list"))).toEqual([]);
  const rules = saved.get("rules.txt")!.trimEnd().split("\n");
  expect(rules).toHaveLength(11);
  expect(rules.filter((line) => line.includes("More than 20 dogs"))).toEqual([expect.stringMatching(/^\d+ \| All \| Quotation \| "How many dogs are there\?" \(Dogs\) is over 20 \| Refer \| level 1 \| More than 20 dogs$/)]);
  expect(JSON.parse(saved.get("run.json")!)).toEqual(report);
  expect(JSON.parse(saved.get("posts.json")!)).toHaveLength(core.posts.length);
}, 60_000);

// Assist refers a case with no sum insured, because its price would be 0.
const NO_SUM = 'Buildings rate: No answer to "Sum insured of the buildings", Assist adds a rule that refers it';

it("reads the rates, refers a cover with no price, and imports the rating", async () => {
  const core = specCore();
  const { own, saved } = deps(core, appScreen(core, pathModel, UNPRICED_SPEC));
  const report = await runSteps(STEPS, own);
  expect(report.steps.find(({ ok }) => !ok)).toBeUndefined();
  const notes = notesOf(report);
  expect(notes["covers with no price"]).toEqual([expect.stringMatching(/^Vet liability: A case with this cover or charge refers to an underwriter with the authority level 1/)]);
  // A rule of the specification refers the flat roof.
  expect(notes["cells that refer"]).toEqual([expect.stringMatching(/^Buildings rate: Flat: a rule of the specification/), NO_SUM]);
  expect(notes["decisions of the rating that stay open"]).toEqual([]);
  expect(notes.rating).toMatch(/^The rating /);
  expect(notes.mappings).toEqual([{ item: expect.stringContaining("Insurer of the new rating"), choice: "Pick another insurer" }, { item: expect.stringContaining("Insurer of the new rating"), choice: expect.stringMatching(/^\d+$/) }]);
  expect(notes.records).toMatchObject({ ratings: 1 });
  expect(saved.get("rules.txt")).toContain("Vet liability has no price in the rating");
  expect(saved.get("overview.txt")).toMatch(/Rating, First Premium: \d+\n[^]*Thatch => SetRate \S+ 0\.24/);
  expect(saved.get("overview.txt")).toMatch(/THE QUESTION THAT EACH PRICE USES\n  Buildings: 0\.085%, 0\.24% of “Sum insured of the buildings/);
  // The person uploads the other two ratings.
  expect(report.stillOpen.some(({ text }) => /upload 2 rating files/.test(text))).toBe(true);
}, 90_000);

it("keeps the switch of a cell that refers, so the import has its rule", async () => {
  const core = specCore();
  const { own, saved } = deps(core, appScreen(core, pathModel, RATED_SPEC.replace("- Refer a property with a flat roof\n", "")));
  const report = await runSteps(STEPS, own);
  expect(report.steps.find(({ ok }) => !ok)).toBeUndefined();
  expect(notesOf(report)["cells that refer"]).toEqual(["Buildings rate: Flat, Assist adds a rule that refers it", NO_SUM]);
  expect(saved.get("rules.txt")).toContain("Buildings rate, Flat: the rating refers this case");
  expect(notesOf(report).records).toMatchObject({ ratings: 1 });
}, 90_000);

it("types a test wording, uses the start of the policy for a period, and names each decline that goes out at the top", async () => {
  const core = specCore();
  const [visit, noise, long, far] = ["Refer when the last visit of the vet is over 2 years ago", "Add the Night noise clause when no vet visits", "Add the Condition about the safety of all visitors when the site has no fence", "Decline a site on an island"] as const;
  const text = PATH_SPEC.replace("- Refer more than 15 cats\n", `- Refer more than 15 cats\n- ${visit}\n- ${noise}\n- ${long}\n- ${far}\n`);
  const adds = (quote: string, endorsement: string, name: string) => given(quote, { kind: "endorsement-trigger", anyOf: [[tests(name, "is", "No")]], reason: null, authorityLevel: null, endorsement });
  const results = [
    given(visit, { anyOf: [[{ question: "LastVisit", measure: "years-since", test: "more-than", answers: ["2"], measuredAt: "not-said" }]], reason: "Old visit", authorityLevel: 5 }),
    adds(noise, "Night noise clause", "VetYN"),
    adds(long, "Condition about the safety of all visitors", "FenceYN"),
    given(far, { kind: "decline", anyOf: [], reason: "Island", authorityLevel: null, untested: "No question gives the island.", untestedKinds: ["missing-fact"] }),
  ];
  const model: typeof pathModel = async (url, init) => {
    const body = JSON.parse(String(init.body)) as ActBody & { units: { id: string; text: string }[] };
    const response = await pathModel(url, init);
    if (body.task !== "build-page" && body.task !== "build-rules") return response;
    const reply = (await response.json()) as { reply: { operations?: unknown[]; units?: { unitId: string; results: unknown[] }[] } };
    reply.reply.operations?.push(addQuestion("PageKennel", "LastVisit", { text: "Last visit of the vet", controlType: "DatePicker" }));
    for (const unit of reply.reply.units ?? []) unit.results.push(...results.filter(({ quote }) => body.units.some(({ id, text: own }) => id === unit.unitId && own.includes(quote))));
    return json(200, reply);
  };
  const { own, saved } = deps(core, appScreen(core, model, text));
  const report = await runSteps(STEPS, own);
  expect(report.steps.find(({ ok }) => !ok)).toBeUndefined();
  const choices = (notesOf(report).choices as { choice: string }[]).map(({ choice }) => choice);
  expect(choices).toEqual(expect.arrayContaining(["Date of the age or the period: start", "Type a test wording: Night noise clause", expect.stringMatching(/^Type a test wording: TEST-/)]));
  expect(notesOf(report)["endorsements with a test wording"]).toEqual(expect.arrayContaining(["Night noise clause", expect.stringMatching(/^TEST-\d$/)]));
  // The run writes one question for the decline. The next reading gives the same result, so the decline goes out.
  expect(choices.filter((choice) => choice.startsWith("Write a question"))).toEqual(["Write a question: Is this true for the case: a site on an island?"]);
  // The three endorsements and their rules go to SchemeServe with the test wording. The third one is the tiled roof, which names none.
  expect(core.posts.filter(({ path, body }) => path === "/endorsements/" && JSON.stringify(body).includes(TEST_WORDING))).toHaveLength(3);
  expect(saved.get("rules.txt")).toMatch(/Include Endorsement EndorsementValue Night noise clause/);
  const overview = saved.get("overview.txt")!;
  expect(overview.slice(0, overview.indexOf("WHAT WAS BUILT"))).toMatch(/DECLINES OF THE SPECIFICATION THAT THE BUILD DOES NOT HAVE\n  Left out: “Decline a site on an island” \(2\. Referral rules\)\n\nENDORSEMENTS WITH A TEST WORDING\n  .*Night noise clause: "TEST WORDING[^]+TEST-\d: "TEST WORDING/);
  // Before the hand over, the run cannot know it.
  expect(overviewText({ ...report, steps: report.steps.slice(0, 7) }, [], [])).toContain("not known, because the run did not complete the hand over");
}, 90_000);

it("writes a question for the declines that need a fact, builds a rule for each row, and keeps the narrow rule of a pair", async () => {
  const core = specCore();
  const [island, coast, sail, neither, wide, narrow] = ["Decline a site on an island", "Refer a site near the sea", "Decline a kennel with a red sail", "Decline a property with neither buildings nor contents", "Add 0001 when the site has no fence", "Add 0001 when the site has no fence and no vet visits"] as const;
  const text = PATH_SPEC.replace("the material of the roof.\n", "the material of the roof. For each property, ask for the cover of the buildings.\n")
    .replace("- Refer more than 15 cats\n", `- Refer more than 15 cats\n- ${island}\n- ${coast}\n- ${sail}\n- ${neither}\n`)
    .replace(`- ${wide}\n`, `- ${wide}\n- ${narrow}\n`);
  const readings: string[][] = [];
  const model: typeof pathModel = async (url, init) => {
    const body = JSON.parse(String(init.body)) as ActBody & { units: { id: string; text: string }[] };
    const response = await pathModel(url, init);
    if (body.task !== "build-rules") return response;
    readings.push(body.units.map((unit) => unit.text));
    // The set of the call has the question of the run, so the text about the island has its condition.
    const hasQuestion = String(init.body).includes("Is this true for the case: a site on an island?");
    const lacking = (quote: string, kind: "refer" | "decline", fact: string) => given(quote, { kind, anyOf: [], reason: quote, authorityLevel: null, untested: fact, untestedKinds: ["missing-fact"] });
    const SEA = "No question gives the distance to the sea.";
    const results = [
      hasQuestion ? given(island, { kind: "decline", anyOf: [[tests("TrueCaseSiteIslandYN", "is", "Yes")]], reason: "Island", authorityLevel: null }) : lacking(island, "decline", SEA),
      lacking(coast, "refer", SEA),
      lacking(sail, "decline", "No question gives the colour of the sail."),
      given(neither, { kind: "decline", anyOf: [[tests("MP_BuildingsCover", "is", "No")]], reason: "No cover", authorityLevel: null }),
    ];
    const reply = (await response.json()) as { reply: { units: { unitId: string; results: unknown[] }[] } };
    for (const unit of reply.reply.units) {
      const own = body.units.find(({ id }) => id === unit.unitId)!.text;
      unit.results.push(...results.filter(({ quote }) => own.includes(quote)));
      if (own.includes(narrow)) unit.results = [given(narrow, { kind: "endorsement-trigger", anyOf: [[tests("FenceYN", "is", "No"), tests("VetYN", "is", "No")]], reason: null, authorityLevel: null, endorsement: "0001" })];
    }
    return json(200, reply);
  };
  const { own, saved } = deps(core, appScreen(core, model, text));
  const report = await runSteps(STEPS, own);
  expect(report.steps.find(({ ok }) => !ok)).toBeUndefined();
  const choices = report.steps.flatMap(({ notes }) => (notes.choices ?? []) as { choice: string; entries?: string[] }[]);
  // The referral lacks the same fact, so it gets the question too. The third text lacks another one, so it gets its own question.
  expect(choices.filter(({ choice }) => choice.startsWith("Write"))).toMatchObject([
    { choice: "Write a question: Is this true for the case: a site on an island?", entries: [island, coast] },
    { choice: "Write a question: Is this true for the case: a kennel with a red sail?", entries: [sail] },
  ]);
  // Assist also reads the text with no number again by itself.
  expect(readings.slice(1).filter((texts) => !texts.includes("- Refer more than 15 cats"))).toEqual([[`- ${island}`, `- ${coast}`], [`- ${sail}`]]);
  expect(choices.some(({ choice }) => choice.startsWith("Build it for each row: Declines when"))).toBe(true);
  const kept = choices.find(({ entries }) => entries?.some((one) => one.startsWith("Kept: ")))!;
  expect(kept.choice).toMatch(/^Keep: Adds endorsement 0001 when .*fence.* and .*vet/);
  expect(kept.entries).toEqual(expect.arrayContaining([expect.stringContaining(`Kept: “${narrow}”`), expect.stringContaining(`Not kept: “${wide}”`)]));
  expect(saved.get("rules.txt")).toMatch(/a site on an island\?" \(TrueCaseSiteIslandYN\) is Yes \| Decline/);
  const top = saved.get("overview.txt")!.split("ENDORSEMENTS WITH A TEST WORDING")[0]!;
  expect(top).toContain(`Left out: “${sail}”`);
  expect(top).not.toContain(island);
  expect(top).not.toContain(neither);
}, 90_000);

it("asks for the fact of a text, and not for the decision", () => {
  expect(questionFrom("- Decline any site on an island.")).toBe("Is this true for the case: site on an island?");
  expect(questionFrom("We do not accept sites on an island")).toBe("Is this true for the case: sites on an island?");
  expect(questionFrom("Refer to the underwriter if a lake is near")).toBe("Is this true for the case: a lake is near?");
  expect(questionFrom("Sites on an island")).toBe("Is this true for the case: Sites on an island?");
  // Without its verb, the text says the opposite.
  expect(questionFrom("Decline unless a vet visits")).toBe("Is this true for the case: Decline unless a vet visits?");
});

it("has the words of the page for a new question, a rule for each row, and a wide rule", () => {
  expect(GROUP_TEXT.writeQuestion).toBe("Add one question for these rules");
  expect(QUESTION_TEXT.form("rules")).toBe("New question: rules");
  expect(RULES_TEXT.acceptRows).toBe("Build it for each row");
  expect(RULES_TEXT.pair.wider).toContain("one of them applies to more cases");
});

it("types a test wording when no endorsement of the list matches the text, and takes the list in each other case", () => {
  const NONE = "No endorsement in the list matches the words of this text. Type the wording of a new one, or choose one from the list.";
  const show = (note: string, isOpen: boolean) => {
    document.body.innerHTML = `<div data-rule="r1"><span data-rule-name>Adds an endorsement when A is No</span><span class="mapping-pill">Needs a decision</span>
      <p class="rule-question">Which endorsement does this text mean?</p><p class="compare__note">${note}</p>
      <button aria-expanded="${isOpen}">Type or paste the wording of a new endorsement: A</button>
      <form class="rule-group__form" ${isOpen ? "" : "hidden"}><input name="identifier"><input name="title"><textarea name="text"></textarea><button type="submit">Use this wording: A</button></form>
      <select aria-label="Endorsement: A"><option value="" disabled selected>Choose an endorsement</option><option value="0001">0001</option></select><button>Leave out: A</button></div>`;
    return readPage().decisions;
  };
  expect(nextMove(show(NONE, false))).toMatchObject({ words: "Type or paste the wording of a new endorsement: A", opens: true });
  expect(nextMove(show(NONE, true))).toMatchObject({ words: "Type a test wording: TEST-1", press: { name: "Use this wording: A" }, wording: { identifier: "TEST-1" } });
  expect(nextMove(show(NONE, false), "first")?.words).toBe("Endorsement: 0001");
  // The pages with no such note.
  expect(nextMove(show("", false))?.words).toBe("Endorsement: 0001");
  document.body.innerHTML = "";
});

it("keeps a rule that another text does not agree with, and names the two texts in a part of their own", () => {
  const words = "We take boats of any age";
  const show = (accept: string, more = "") => {
    document.body.innerHTML = `<div data-rule="r"><span data-rule-name>Declines when the age is over 20</span><span class="mapping-pill">Needs a decision</span>
      <p class="rule-question">Is this rule right? Another text of the specification does not agree with it. If the other text is right, leave the rule out.</p>
      <p class="rule-question">Another text of the specification gives another outcome for the same case: “${words}”. From the section "Boats".</p>${more}
      <ul class="rule-sources"><li><span class="rule-sources__words">“No boat over 20 years”. </span>From the section "Rules".</li></ul>
      <button>${accept}: A</button><button>Leave out: A</button></div>`;
    return readPage().decisions;
  };
  const other = '<p class="compare__note">The other text also gives a rule: “Refers when the age is over 10”. That rule stays, also when you leave out this one.</p>';
  for (const policy of ["careful", "first"] as const) {
    expect(nextMove(show("The rule is right"), policy)).toMatchObject({ words: "The rule is right: A", disagrees: true });
    expect(nextMove(show("The rules are right", other), policy)).toMatchObject({ words: "The rules are right: A", disagrees: true });
  }
  const { entries = [] } = nextMove(show("The rules are right", other))!;
  expect(entries).toEqual([expect.stringMatching(/^Rule: Declines when the age is over 20 <- .*“No boat over 20 years”/), `Another text of the specification gives another outcome for the same case: “${words}”. From the section "Boats".`, "The other text also gives a rule: “Refers when the age is over 10”. That rule stays, also when you leave out this one."]);
  document.body.innerHTML = '<div class="export-row"><span class="compare__note">Assist now compares each decline and each referral with the whole specification. You can work on this page.</span></div>';
  expect(readPage().oppositeCheck).toMatch(/^Assist now compares/);
  document.body.innerHTML = "";
  expect(readPage().oppositeCheck).toBeNull();
  const notes = { "check of the rules against the whole specification": "Assist compared each decline and each referral with the whole specification.", choices: [{ kind: "item", decision: "D", choice: "The rules are right: A", disagrees: true, entries }] };
  const report = { file: "F", ok: true, failedStep: null, builtInPage: [], leftOut: [], stillOpen: [], model: { failed: 1 }, steps: [{ step: "make the choices", ok: true, notes, consoleErrors: ["E"], failedRequests: [] }] } as unknown as Parameters<typeof overviewText>[0];
  expect(overviewText(report, [], [])).toContain("Console errors and failed requests: 1. Failed model calls: 1.");
  expect(overviewText(report, [], [])).toMatch(/RULES THAT ANOTHER TEXT OF THE SPECIFICATION DOES NOT AGREE WITH\n  Assist compared each decline .+\n  The rules are right\n    Rule: .+“No boat over 20 years”.*\n    Another text .+“We take boats of any age”.+\n    The other text also gives a rule/);
});

it("reads the open points of a closed page of the build, and closes the page again", async () => {
  document.body.innerHTML = `<button data-page="p" aria-expanded="false">Boats 2 questions</button><div hidden><ul class="build-limits" aria-label="Not built in full"><li>The mooring is not in the build.</li></ul></div>
    <ul><li class="not-covered__row"><div><strong>4. Moorings</strong><p>The build does not have 1 condition of this section.</p><button>Show the section</button></div><span>Not covered</span></li></ul><button class="small-button export-card__toggle">Remove all changes</button>`;
  const remove = vi.fn();
  document.querySelector(".export-card__toggle")!.addEventListener("click", remove);
  const page = document.querySelector<HTMLElement>("[data-page]")!;
  page.addEventListener("click", () => {
    const isOpen = page.getAttribute("aria-expanded") === "true";
    page.setAttribute("aria-expanded", String(!isOpen));
    (page.nextElementSibling as HTMLElement).hidden = isOpen;
  });
  const row = { place: "What the build did not cover", text: "4. Moorings: The build does not have 1 condition of this section." };
  expect(readPage().openPoints).toEqual([row]);
  expect((await readOpened(appScreen(specCore()), isClosedPart)).openPoints).toEqual([{ place: "Not built in full", text: "The mooring is not in the build." }, row]);
  expect(page.getAttribute("aria-expanded")).toBe("false");
  // This button has the class of a card, but it opens nothing.
  expect(remove).not.toHaveBeenCalled();
  document.body.innerHTML = "";
});

it("opens the form of a section with no question, and opens the pages and the cards for the text", () => {
  const row = (form: string) => (document.body.innerHTML = `<button data-page="p" aria-expanded="false">Boats 2 questions Built</button><button class="export-card__toggle" aria-expanded="false" aria-label="Show What to check">Show</button><ul><li><span data-section="s1" data-problem="">Notes</span><button aria-expanded="false" aria-label="Do not build: Notes">Do not build</button>${form}</li></ul><button aria-expanded="false">Open the text of Notes</button>`);
  row("");
  expect(readPage().leftSections).toEqual([{ title: "Notes", fieldAt: null, button: expect.objectContaining({ name: "Do not build: Notes" }) }]);
  expect(readPage().buttons.filter(({ isPart }) => isPart).map(({ name }) => name)).toEqual(["Boats 2 questions Built", "Show What to check"]);
  row('<div><form><input aria-label="Reason not to build Notes"><button type="submit">Do not build</button></form></div>');
  expect(readPage().leftSections).toEqual([{ title: "Notes", fieldAt: 0, button: expect.objectContaining({ name: "Do not build" }) }]);
  document.body.innerHTML = "";
});

it("names the question that each price uses", () => {
  const set = { questionPages: [{ questions: [
    { formName: "Limit", text: "What limit does the firm want?", controlType: "Money" }, { formName: "Vans", text: "How many vans?", controlType: "Number" }, { formName: "Sales", text: "Sales", controlType: "Money" },
    { formName: "StaffCalc", text: "Staff premium", riskGroup: "Staff", controlType: "Money" }, { formName: "VanCalc", text: "Van premium", riskGroup: "Vans", controlType: "Money" }, { formName: "SalesCalc", text: "Sales premium", riskGroup: "Liability", controlType: "Money" },
    { formName: "Sites", text: "The sites", controlType: "MultiPage", columns: [{ formName: "Profit", text: "Gross profit", controlType: "Money" }] },
  ] }] };
  const row = (...actions: [string, string, string][]) => ({ conditions: [], actions: actions.map(([name, parameter, value]) => ({ name, parameter, value })) });
  const rating = { recordType: "First Premium", tables: [{ rows: [
    row(["SetCover", "StaffCalc", "0"], ["SetRate", "StaffCalc", "0"]), row(["SetCover", "StaffCalc", "[Limit_Cover]"]), row(["SetRate", "StaffCalc", "0.09"]), row(["SetRate", "StaffCalc", "0.7"]),
    row(["SetCover", "VanCalc", "[Vans_Cover]"], ["SetRate", "VanCalc", "4500"]), row(["SetCover", "SalesCalc", "[Sales_Cover]"]), row(["SetFee", "SalesCalc", "([Sales_Cover]*7)/10000"]),
    row(["SetCover", "Sites_BusinessInterruptionSICalc", "[Sites_Profit_Cover]"]), row(["SetRate", "Sites_BusinessInterruptionSICalc", "0.28"]), row(["SetFee", "Sites_Alarm", "[Sites_BusinessInterruptionSICalc_Result]*5/100"]),
  ] }] };
  expect(basesOfPrices([{ path: "/questionsets/scheme/1/", body: set }, { path: "/ratings/", body: rating }])).toEqual([
    "Staff: 0.09%, 0.7% of “What limit does the firm want?” (Limit)",
    "Vans: £45 for each of “How many vans?” (Vans)",
    "Liability: a formula with “Sales” (Sales)",
    'Business interruption: 0.28% of “Gross profit, in "The sites"” (Sites_Profit)',
  ]);
});

it("builds an endorsement for every case without the part that no question tests, but not one that a person adds by hand", () => {
  const show = (name: string, quote: string) => {
    document.body.innerHTML = `<div data-rule="r"><span data-rule-name>${name}</span><span class="mapping-pill">Needs a decision</span><p class="rule-question">Do you build the rule without the part that no question tests?</p><ul class="rule-sources"><li><span class="rule-sources__words">“${quote}”. </span>From the section "Rules".</li></ul><button>Build it without that part: A</button><button>Leave out: A</button></div>`;
    return nextMove(readPage().decisions, "careful", newMemory());
  };
  const all = "Adds endorsement E1 to every case";
  expect(show(all, "Every policy, unless we have agreed the sales")).toMatchObject({ words: "Build it without that part: A", losesPart: true });
  expect(show(all, "Every policy, put on by hand")?.words).toBe("Leave out: A");
  expect(show("Adds endorsement E1 when A is Yes", "A, unless we agree")?.words).toBe("Leave out: A");
  for (const name of ["Refers the case, with no condition", "Declines the case, with no condition", "Always refers the case"]) expect(show(name, "Every case, unless we agree")?.words).toBe("Leave out: A");
  expect(show("Refers when A is Yes", "A, unless we agree")?.words).toBe("Build it without that part: A");
  document.body.innerHTML = "";
});

it("builds an endorsement for every case, and never a decline for each answer alone", () => {
  const item = (text: string, names: string[], isOpen = true): PageDecision => ({ kind: "item", key: "k", text, list: null, question: null, buttons: names.map((name, index) => ({ name: `${name}: A`, index, isOff: false, isToggle: name === "Add a question", isOpen })) });
  expect(nextMove([item("Adds endorsement E1 to every case", ["Leave out", "Build it for every case"])])?.words).toBe("Build it for every case: A");
  const sum = ["Add a question", "Build it for each answer alone", "Leave out"];
  const [declines, refers] = ["Declines when the fee is over 40", "Refers when the fee is over 40"];
  for (const text of [declines, refers]) expect(nextMove([item(text, sum, false)])).toMatchObject({ words: "Add a question: A", opens: true });
  expect(nextMove([item(declines, sum)])?.words).toBe("Leave out: A");
  expect(nextMove([item(refers, sum)])?.words).toBe("Build it for each answer alone: A");
});

// The page asks what one limit for two answers means (feat/slice-18-age-and-wording). Main does not have this question yet.
const WHICH = "The text gives one limit for these answers. Does it mean each one alone, or their total? This rule tests each one alone.";
const sumRule = (name: string, quote: string, buttons: string, more = "") => `<div data-rule="${name}"><span data-rule-name>${name}</span><span class="mapping-pill">Needs a decision</span>${more}
  <p class="rule-question">${WHICH}</p><ul class="rule-sources"><li><span class="rule-sources__words">“${quote}”. </span>From the section "Rules".</li></ul>${buttons}<button>Leave out: A</button></div>`;
const EACH = "<button>Each one alone: A</button>";
const total = (isOpen: boolean) => `<button aria-expanded="${isOpen}">Their total: add a question: A</button>`;
const FORM = '<form class="rule-group__form" aria-label="New question: A"><input class="input"><select><option selected>YesNo</option></select><select><option value="" disabled selected>Choose a place</option><option value="page:P1">Page</option></select><button type="submit" disabled>Add the question: A</button></form>';

it("adds a question when one limit is for a total, and else takes each answer alone", () => {
  const next = (html: string, memory = newMemory()) => {
    document.body.innerHTML = html;
    return nextMove(readPage().decisions, "careful", memory);
  };
  const [refers, declines] = ["Refers when A is over 40", "Declines when A is over 40"];
  const [plain, sum] = ["Tools and stock over 40", "Tools and stock, in total over 40"];
  for (const name of [refers, declines]) {
    expect(next(sumRule(name, plain, EACH + total(false)))).toMatchObject({ words: "Each one alone: A", losesPart: true });
    expect(next(sumRule(name, sum, EACH + total(false)))).toMatchObject({ words: "Their total: add a question: A", opens: true });
    // A referral gets the question too.
    expect(next(sumRule(name, sum, EACH + total(true) + FORM))).toMatchObject({ words: `Write a question: Is this true for the case: ${sum}?`, write: { place: "page:P1" } });
  }
  // These words are no sum of two answers.
  for (const quote of ["Sum insured of tools and stock over 40", "Tools together with stock over 40"]) expect(next(sumRule(refers, quote, EACH + total(false)))?.words).toBe("Each one alone: A");
  // The question did not help.
  const after = { ...newMemory(), written: [{ from: sum, question: "Q" }] };
  expect(next(sumRule(refers, sum, EACH + total(true) + FORM), after)).toMatchObject({ words: "Each one alone: A", losesPart: true });
  expect(next(sumRule(declines, sum, EACH + total(true) + FORM), after)?.words).toBe("Leave out: A");
  // The number and the limit have one button.
  expect(next(sumRule(declines, plain, `<button>Accept the number, for each answer alone: A</button>${total(false)}`))).toMatchObject({ words: "Accept the number, for each answer alone: A", losesPart: true });
  document.body.innerHTML = "";
});

it("answers the limit and the other open question of a rule, and lists the rule under the ones that lose a part", async () => {
  const [first, second, third] = ["Refers when A is over 40", "Refers when B is over 50", "Refers when C is over 60"];
  const level = '<p class="rule-question">Which authority level?</p><select aria-label="Authority level: A"><option value="" disabled selected>Choose</option><option value="1">1</option></select>';
  const done = new Set<string>();
  const draw = () => {
    const isOpen = (one: string) => !done.has(one);
    // The first rule still needs its level after the answer about the limit.
    const one = isOpen("Each one alone") ? sumRule(first, "Tools and stock over 40", EACH + total(false), level) : isOpen("level") ? `<div data-rule="${first}"><span data-rule-name>${first}</span><span class="mapping-pill">Needs a decision</span>${level}<button>Leave out: A</button></div>` : "";
    const beside = '<p class="rule-question">Do you build the rule without the part that no question tests?</p>';
    const two = isOpen("Build it without that part") ? sumRule(second, "Vans and trailers over 50, unless agreed", "<button>Build it without that part: A</button>", beside) : "";
    const three = isOpen("Refer it") ? sumRule(third, "Boats and rafts over 60", "<button>Refer it: A</button>", '<p class="rule-question">Do you refer or decline?</p>') : "";
    document.body.innerHTML = one + two + three;
  };
  draw();
  const screen = {
    read: async () => readPage(),
    press: async ({ name }: { name: string }) => { done.add(name.split(":")[0]!); draw(); },
    choose: async () => { done.add("level"); draw(); },
  } as unknown as Screen;
  const { own, saved } = deps(specCore(), screen);
  const report = await runSteps(STEPS.filter(({ name }) => name === "make the choices"), own);
  expect(report.steps[0]).toMatchObject({ ok: true });
  expect((notesOf(report).choices as { choice: string }[]).map(({ choice }) => choice)).toEqual(["Each one alone: A", "Authority level: 1", "Build it without that part: A", "Refer it: A"]);
  expect(report.leftOut.filter(({ place }) => place === "Rules that lose a part").map(({ text }) => text)).toEqual([
    `${first} <- “Tools and stock over 40” (Each one alone)`,
    `${second} <- “Vans and trailers over 50, unless agreed” (Build it without that part)`,
    `${third} <- “Boats and rafts over 60” (Refer it)`,
  ]);
  expect(saved.get("overview.txt")).toContain(`Rules that lose a part: ${first} <- “Tools and stock over 40” (Each one alone)`);
  document.body.innerHTML = "";
});

// The answers of the policy on the real review of the rules, until it has no more.
function answerAll(policy: "careful" | "first" = "careful") {
  const [memory, words, entries] = [newMemory(), [] as string[], [] as string[]];
  for (let times = 0; times < 20; times += 1) {
    const move = nextMove(readPage().decisions, policy, memory);
    if (move === undefined) break;
    if (move.opens !== true) words.push(move.words);
    entries.push(...(move.entries ?? []));
    if (move.choose !== undefined) fireEvent.change(document.querySelectorAll("select")[move.choose.at]!, { target: { value: move.choose.value } });
    if (move.press !== undefined) fireEvent.click(document.querySelectorAll("button")[move.press.index]!);
  }
  return { words, entries, open: readPage().decisions.length };
}
// The review of rules on an amount, with one question for each text here. asked: the question that the model gave each rule.
const [LAST, NEXT] = ["Fees for the last completed year", "Estimated fees for the coming year"];
const openAmounts = async (texts: string[], asked: number[]) => {
  cleanup();
  const [first, ...others] = FULL.questionPages;
  const fee = first!.questions.find(({ formName }) => formName === "Fee")!;
  const set = { ...FULL, questionPages: [{ ...first!, questions: [...first!.questions.filter((one) => one !== fee), ...texts.map((text, index) => ({ ...fee, formName: `Fees${index}`, text }))] }, ...others] };
  const lines = asked.map((_, index) => `Refer fees over £${index + 5}00`);
  await openRules(listSpec(...lines), Object.fromEntries(lines.map((line, index) => [`- ${line}`, [given(line, { reason: "High fees", authorityLevel: index + 2, anyOf: [[tests(`Fees${asked[index]}`, "more-than", `${index + 5}00`)]] })]])), { set });
};

it("takes the question about the coming period for an amount, and else keeps the question of each rule", async () => {
  for (const policy of ["careful", "first"] as const) {
    await openAmounts([LAST, NEXT], [0, 0]);
    const group = answerAll(policy);
    expect(group).toMatchObject({ words: [expect.stringContaining(`Use “${NEXT}” for all`)], open: 0 });
    // A person can check the choice, because it has each question and each rule.
    expect(group.entries).toEqual([`Possible: “${LAST}”`, `Chosen: “${NEXT}”`, expect.stringMatching(/^Rule: Refers .+ <- “Refer fees over £500”$/), expect.stringMatching(/^Rule: .+£900”$|^Rule: .+£600”$/)]);
  }
  await openAmounts([LAST, NEXT], [0]);
  expect(answerAll()).toMatchObject({ words: [`Question for the amount: ${NEXT}`], entries: [`Possible: “${LAST}”`, `Chosen: “${NEXT}”`, expect.stringContaining("Rule: Refers ")], open: 0 });
  // No question, or two of them, is about the coming period.
  for (const texts of [["Fees for the last completed year", "Total fees"], ["Estimated fees", "Expected fees for the coming year"]]) {
    await openAmounts(texts, [1, 1]);
    const same = answerAll();
    expect(same).toMatchObject({ words: [expect.stringContaining(`Use “${texts[1]}” for all`)], open: 0 });
    expect(same.entries).toContain("Not one question alone is an estimate or for the coming period, so the rule keeps its question.");
    await openAmounts(texts, [1, 0]);
    expect(answerAll()).toMatchObject({ words: [`Question for the amount: ${texts[1]}`, `Question for the amount: ${texts[0]}`], open: 0 });
  }
});

it("does not take the first question for an amount when the page does not say which one the rule has", () => {
  document.body.innerHTML = `<div data-rule="r"><span data-rule-name>Refers when it is over 5</span><span class="mapping-pill">Needs a decision</span><label>Question for the amount <select aria-label="Question for the amount: A"><option value="" selected disabled>Choose</option><option value="Q1">Fees last year</option><option value="Q2">Fees</option></select></label><button>Leave out: A</button></div>`;
  expect(nextMove(readPage().decisions)).toBeUndefined();
  document.body.innerHTML = "";
});

it("builds a referral and leaves out a decline when the model left out words of the row, and names each one", async () => {
  const table = (...rows: string[]) => `## 3. Limits\n\n| What | Level |\n| --- | --- |\n${rows.join("\n")}\n`;
  const reply = (kind: "refer" | "decline", quote: string, limit: string) => [given(quote, { kind, reason: "Far", ...(kind === "refer" ? { authorityLevel: 4 } : {}), anyOf: [[tests("Fee", "more-than", limit)]] })];
  await openRules(table('| Fee over 5 in "Far away" and not listed | Refer |', '| Fee over 9 in "Far away" and not listed | Decline |'), { "| Fee over 5": reply("refer", "| Fee over 5 in | Refer |", "5"), "| Fee over 9": reply("decline", "| Fee over 9 in | Decline |", "9") });
  expect(document.body.textContent).toContain("The model left out these words of the row: “and not listed”");
  const { words, entries, open } = answerAll();
  expect(words.map((one) => one.split(":")[0]).sort()).toEqual(["Build it without that part", "Leave out"]);
  expect(words.find((one) => one.startsWith("Leave out"))).toContain("Declines");
  expect(open).toBe(0);
  expect(entries).toHaveLength(2);
  for (const entry of entries) expect(entry).toMatch(/^(Refers|Declines) .+ <- “.+” \(The model left out these words of the row: “and not listed”\./);
});

it("opens a group that builds all its rules when the model left out words of one of them", () => {
  const line = (name: string, says: string) => `<li data-member><div><span class="rule-lines__name">${name}</span><p class="assist-says__text">${says}</p></div></li>`;
  const LOST = "The model left out these words of the row: “and not listed”. They can change the rule.";
  const group = (isOpen: boolean, says: string, items = "") => `<div data-group="remark" class="rule-group--open"><h3 data-group-title>Do you build 2 rules with a remark?</h3><button>Build all: r</button><button>Leave all out: r</button><button aria-expanded="${isOpen}">${isOpen ? "Close the single rules" : "Decide each rule"}: r</button>${items}<ul>${isOpen ? "" : line("Declines when A is Yes", says) + line("Declines when B is Yes", "Only a note.")}</ul></div>`;
  const item = (name: string, says: string) => `<div data-rule="${name}"><span data-rule-name>${name}</span><span class="mapping-pill">Needs a decision</span><p class="assist-says__text">${says}</p><button>Build it without that part: ${name}</button><button aria-expanded="false">Add a question: ${name}</button><button>Leave out: ${name}</button></div>`;
  const next = (html: string) => ((document.body.innerHTML = html), nextMove(readPage().decisions)?.words);
  expect(next(group(false, "Only a note."))).toBe("Build all: r");
  expect(next(group(false, LOST))).toBe("Decide each rule: r");
  expect(next(group(true, LOST, item("Declines when A is Yes", LOST)))).toBe("Leave out: Declines when A is Yes");
  // The other rule gets the answer that the group gives.
  expect(next(group(true, LOST, item("Declines when B is Yes", "Only a note.")))).toBe("Build it without that part: Declines when B is Yes");
  document.body.innerHTML = "";
});

it("puts a rule with words that the model left out under the rules that lose a part, and not a question with the word without", () => {
  expect(choicesOf([{ kind: "group", decision: "D", choice: "Use “Fees without tax” for all: rules" }, { kind: "item", decision: "D", choice: "Refer each case with these answers: A", losesPart: true, entries: ["E"] }])).toEqual([{ place: "Rules that lose a part", text: "E (Refer each case with these answers)" }]);
});

it("knows the new answers of the rating about slices, a number of things, and the rows of a table", () => {
  for (const name of ["Add the slices", "Use this number", "Count each row", "Leave the premium as it is", "Refer each case"]) expect(nextMove([{ kind: "item", key: "k", text: "T", question: null, list: null, buttons: [{ name, index: 0, isOff: false, isToggle: false, isOpen: false }] }])?.words).toBe(name);
  // The price of a cover can be for each thing.
  document.body.innerHTML = `<div class="rating-editor"><section class="rating-decisions"><ul><li><span><strong>Vets</strong>: Type it.</span><button>Go to Vets</button></li></ul></section><section><table><thead><tr><th>Premium in pounds for each one</th></tr></thead></table><button>Leave out Vets</button></section></div>`;
  expect(readPage().ratings[0]?.losesPriceOf).toBe("Vets");
  document.body.innerHTML = "";
});

// The suggested question has nearly the words of a question that the build has.
const ROOF = ["What is the material of the roof?", "What is the material of the roof now?"] as const;
const repeatingModel: typeof pathModel = (url, init) =>
  (JSON.parse(String(init.body)) as ActBody).task === "build-suggest"
    ? sectionReply({ suggestions: [{ quotes: ["Refer a thatch roof, after a talk with the client"], question: ROOF[1], controlType: "YesNo", options: [], table: null, page: "PageKennel", reason: "The rule needs the roof." }], notes: [] })
    : pathModel(url, init);
it.each([
  ["before the reading of the rules", STEPS, "accept the suggested questions"],
  ["at its rule", STEPS.filter(({ name }) => name !== "accept the suggested questions"), "make the choices"],
] as const)("uses the question of the build when a suggested question can repeat it %s", async (_name, steps, at) => {
  const core = specCore();
  const { own, saved } = deps(core, appScreen(core, repeatingModel));
  const report = await runSteps(steps, own);
  expect(report.steps.find(({ ok }) => !ok)).toBeUndefined();
  const choices = report.steps.flatMap(({ step: name, notes }) => ((notes.choices as { choice: string; entries?: string[] }[]) ?? []).map((one) => ({ name, ...one })));
  const [repeat, ...others] = choices.filter(({ choice }) => choice === USE_BUILD);
  // After the answer before the reading, the rule still lacks its fact, so Assist reads its text again with the question of the build.
  expect(others.map(({ name }) => name)).toEqual(at === "make the choices" ? [] : ["make the choices"]);
  if (at === "make the choices") expect(repeat!.entries).toEqual(expect.arrayContaining([expect.stringMatching(/^For: /), expect.stringMatching(/^Read again, and /)]));
  expect(repeat).toMatchObject({ name: at, decision: `The build asks "${ROOF[0]}". Does its answer give this fact?`, entries: expect.arrayContaining([`Not added: "${ROOF[1]}"`, `The build asks: "${ROOF[0]}"`, expect.stringMatching(/^Section: ".+"$/)]) });
  // The run adds no question, and it writes none for the same rule.
  expect(notesOf(report)["questions that the run wrote"]).toEqual([]);
  expect(notesOf(report).records).toMatchObject({ questionsByPage: { Kennel: 6 } });
  const overview = saved.get("overview.txt")!;
  expect(overview.slice(overview.indexOf("THE CHOICES OF THE RUN"))).toContain(`${USE_BUILD} <- The build asks "${ROOF[0]}". Does its answer give this fact?\n    Not added: "${ROOF[1]}"\n    The build asks: "${ROOF[0]}"\n    Section: "`);
  expect(overview).toContain("OPTIONAL QUESTIONS THAT A RULE OR A PRICE READS");
}, 90_000);

it.each([[1, "Keep both"], [2, "Keep both for all"]] as const)("keeps both of the questions that two sections built, for %i of them", async (count, choice) => {
  const group = (at: number): TwiceGroup => {
    const text = `Is there a pond ${at}?`;
    const side = (sectionId: string, page: string) => ({ sectionId, page, canKeep: true, waits: [] });
    const copy = (sectionId: string, name: string) => ({ sectionId, name, text, words: `words of ${name}`, shows: null });
    return { id: `g${at}`, state: "open", kept: null, differs: false, sides: [side("s1", "Yard"), side("s2", "Garden")], questions: [{ text, later: null, copies: [copy("s1", `A${at}`), copy("s2", `B${at}`)] }] } as unknown as TwiceGroup;
  };
  const Card = () => {
    const [groups, setGroups] = useState(Array.from({ length: count }, (_, at) => group(at)));
    return createElement(SpecAskedTwice, { groups, sections: [], off: false, isRead: { rules: false, rates: false }, onKeep: (id) => setGroups((old) => old.map((one) => (one.id === id ? { ...one, state: "both" } : one))) });
  };
  render(createElement(Card));
  const screen = { read: async () => readPage(), press: async ({ index }: { index: number }) => void fireEvent.click(document.querySelectorAll("button")[index]!) } as unknown as Screen;
  const report = await runSteps(STEPS.filter(({ name }) => name === "keep the questions that can be the same"), deps(specCore(), screen).own);
  expect(report).toMatchObject({ ok: true });
  expect(report.steps[0]!.notes.choices).toEqual(Array.from({ length: count }, (_, at) => ({ kind: "pair", choice, decision: expect.stringMatching(new RegExp(`^"Is there a pond ${at}\\?"\\. These two questions have the same words`)), entries: [expect.stringContaining(`words of A${at}`), expect.stringContaining(`words of B${at}`)] })));
  expect(readPage().pairs.map(({ isOpen }) => isOpen)).toEqual(Array.from({ length: count }, () => false));
});

// The step of the choices on the real review of the rules.
const makeTheChoices = async () => {
  const at = (selector: string, index: number) => document.querySelectorAll<HTMLElement>(selector)[index]!;
  const screen = {
    read: async () => readPage(),
    press: async ({ index }: { index: number }) => void fireEvent.click(at("button", index)),
    choose: async (index: number, value: string) => void fireEvent.change(at("select", index), { target: { value } }),
    toggle: async (index: number) => void fireEvent.click(at("input", index)),
    fillAt: async (index: number, value: string) => void fireEvent.change(at("input", index), { target: { value } }),
  } as unknown as Screen;
  const { own, saved } = deps(specCore(), screen);
  const report = await runSteps(STEPS.filter(({ name }) => name === "make the choices"), own);
  return { report, choices: notesOf(report).choices as { choice: string; entries?: string[] }[], overview: saved.get("overview.txt")! };
};

const FENCE = FULL.questionPages.flatMap(({ questions }) => questions).find(({ formName }) => formName === "FenceYN")!.text!;
const NOW = `${FENCE.replace(/\?$/, "")} now?`;
const lacks = (untested: string) => decline("Decline no vet", "FenceYN", { anyOf: [], untested });
it.each([
  ["built", decline("Decline no vet", "FenceYN"), /^Read again, and built: Declines when /, []],
  ["open", lacks("The fence says nothing about a vet."), /^Read again, and it stays open: .+ The reason: The fence says nothing about a vet\.$/, ["Leave out"]],
] as const)("reads a rule again with the question of the build, and says that it is then %s", async (_name, second, says, after) => {
  await openRules(listSpec("Decline no vet"), {}, { answer: (_body, call) => ({ "- Decline": [call === 1 ? lacks("No question asks about the vet.") : second] }), set: without("VetYN"), suggestions: [suggestionFor(listSpec("Decline no vet"), ["Decline no vet"], { text: NOW })] });
  const { report, choices } = await makeTheChoices();
  expect(report.steps[0]!.error).toBeUndefined();
  expect(choices.map(({ choice }) => choice)).toContain(USE_BUILD);
  const at = choices.findIndex(({ choice }) => choice === USE_BUILD);
  expect(choices[at]!.entries).toEqual([`Not added: "${NOW}"`, `The build asks: "${FENCE}"`, expect.stringMatching(/^Section: /), expect.stringMatching(/^For: /), expect.stringMatching(says)]);
  // The rule that stays open gets the answer of a rule with no question. The run writes no question for it.
  expect(choices.slice(at + 1).map(({ choice }) => choice.split(/ all|:/)[0])).toEqual(after);
  expect(notesOf(report)["questions that the run wrote"]).toEqual([]);
}, 60_000);

it("refers the declines for a client who wants a cover, gives the first level, and names each rule", async () => {
  const set = { ...FULL, questionPages: FULL.questionPages.map((one) => ({ ...one, questions: one.questions.map((question) => (question.formName === "VetYN" ? { ...question, text: "Vet fees cover required?" } : question)) })) };
  const stops = (text: string, name: string) => decline(text, name, { anyOf: [[tests("VetYN", "is", "Yes"), tests(name, "is", "No")]] });
  const texts = ["Vet fees are excluded with no fence", "No vet fees with no alarm"];
  const names = ["FenceYN", "AlarmYN"];
  for (const count of [2, 1]) {
    cleanup();
    const own = texts.slice(0, count);
    await openRules(listSpec(...own), Object.fromEntries(own.map((text, index) => [`- ${text}`, [stops(text, names[index]!)]])), { set });
    const { report, choices, overview } = await makeTheChoices();
    expect(report.steps[0]!.error).toBeUndefined();
    expect(choices[0]).toMatchObject({ choice: expect.stringMatching(count === 2 ? /^Refer all, and decline none of them/ : /^Refer it: /), entries: own.map((text) => expect.stringMatching(new RegExp(`^Declines when .+ <- “${text}”$`))) });
    expect(choices.slice(1).map(({ choice }) => choice)).toEqual([expect.stringMatching(/^Authority level.*: 1$/)]);
    // The rule is weaker than the text, so a person must see it.
    for (const text of own) expect(overview).toMatch(new RegExp(`Rules that lose a part: Declines when .+ <- “${text}” \\(Refer`));
  }
}, 60_000);

it("names the questions that stay optional, and changes no switch", () => {
  const line = { uses: ["price" as const], empty: [] };
  render(createElement(DecisionQuestions, { onChoose: () => {}, lines: [{ id: "a", text: "Sum A", state: "required", ...line }, { id: "b", text: "Sum B", state: "optional", why: "specification", ...line }, { id: "c", text: "Sum C", state: "table", ...line }] as unknown as Parameters<typeof DecisionQuestions>[0]["lines"] }));
  expect(readPage().stayOptional).toEqual([expect.stringMatching(/^Sum B: Optional, because the specification says so, but /), expect.stringMatching(/^Sum C: Optional, but /)]);
  expect(DECISION_QUESTIONS_TEXT.isRequired("A")).toBe("Required: A");
});

it("stops at a dialog that it does not know, and names its buttons", async () => {
  document.body.innerHTML = '<div inert><section class="rating-editor"></section></div><div role="alertdialog"><h2>Do you want to go?</h2><button>Stay</button><button>Go</button></div>';
  const screen = { read: async () => readPage(), press: async () => {} } as unknown as Screen;
  for (const name of ["keep the questions that can be the same", "accept the suggested questions", "make the choices", "make the rating", "hand over"]) {
    const report = await runSteps(STEPS.filter((one) => one.name === name), deps(specCore(), screen).own);
    expect(report.steps[0]!.error).toBe('The page asks a question that the script does not know: "Do you want to go?" The buttons are: "Stay", "Go".');
  }
  document.body.innerHTML = "";
});

it("stops at the hand over when the page asks again about two questions", async () => {
  document.body.innerHTML = '<section><h2>Questions that can be the same</h2><ul><li>"Is there a pond?". These two questions have the same words.<button>Keep both</button></li></ul></section>';
  const report = await runSteps(STEPS.filter(({ name }) => name === "hand over"), deps(specCore(), { read: async () => readPage() } as unknown as Screen).own);
  expect(report.steps[0]!.error).toMatch(/^The page asks again about questions that can be the same: "Is there a pond\?"/);
  document.body.innerHTML = "";
});

it("knows the words of the dialog and of the card about questions that can be the same", () => {
  const { title, lines, stay, leave } = repeatQuestion("A?", "B?")!;
  const button = { index: 0, name: stay, isOff: false, isToggle: false, isOpen: false };
  expect(repeatOf({ title, lines: [...lines], buttons: [button, { ...button, name: leave }] })).toEqual({ asks: "A?", adds: "B?", button });
  expect([ASKED_TWICE_TEXT.title, ASKED_TWICE_TEXT.keepBoth, ASKED_TWICE_TEXT.keepAll, ASKED_TWICE_TEXT.both, ASKED_TWICE_TEXT.kept("P", 2)]).toEqual(["Questions that can be the same", "Keep both", "Keep both for all", "You kept both.", "You kept the ones P."]);
});

it("shows a question only when a rule needs it, and makes it required when the page has no such choice", async () => {
  const field = (text: string, note: string, names: string[]) => `<fieldset><legend>${text}</legend><p>${note}</p>${names.map((name) => `<label><input type="radio" name="${text}"> ${name}</label>`).join("")}</fieldset>`;
  const [when, why] = ['Ask it only when it matters: "Level?" is Expert', 'With no answer, this decline does not start: "No guard".'];
  document.body.innerHTML = `<section><h4>Questions that a decline, a referral, or a price uses</h4><ul></ul><h5>Questions that not each client must answer</h5><p>Choose for each question.</p>${field("Guard? (Yards)", why, [when, "Required", "Optional"])}${field("Height?", "With no answer, the case still gets a price, but without that part.", ["Required", "Optional"])}${field("Roof? (Yards)", why, ["Optional"])}</section><button>Import as a new scheme</button><h2>Bundle of A</h2>`;
  const { own, saved } = deps(specCore(), { ...appScreen(specCore()), toggle: async (index) => void document.querySelectorAll("input")[index]!.click() });
  const report = await runSteps(STEPS.filter(({ name }) => name === "hand over"), { ...own, quietMs: 20 });
  expect(report.steps[0]!.notes.choices).toEqual([
    { kind: "setting", decision: "Guard? (Yards)", choice: when, entries: [why] },
    { kind: "setting", decision: "Height?", choice: "Required", entries: ["With no answer, the case still gets a price, but without that part."] },
    { kind: "setting", decision: "Roof? (Yards)", choice: "Optional", entries: [why] },
  ]);
  const overview = saved.get("overview.txt")!;
  expect(overview).toContain(`WITH THE RULES THAT READ THEM\n  Guard? (Yards): ${when}\n    ${why}\n  Height?: Required\n`);
  document.body.innerHTML = "";
}, 60_000);

it("knows the reason of an open choice that the hand over answers", () => {
  expect(decisionQuestionsText.open('"Guard?"', [])).toMatch(OPEN_SETTING);
});

it("names each optional question that a rule or a price reads", () => {
  const ask = (formName: string, more: object = {}) => ({ formName, text: `${formName}?`, controlType: "Number", ...more });
  const set = { questionPages: [{ questions: [ask("Dogs"), ask("Cats", { required: true }), ask("Birds"), ask("Net", { controlType: "Total" }), ask("Fish"), ask("Homes", { required: true, columns: [ask("Sum"), ask("Kind")] })] }] };
  const rule = { priority: 3, conditions: ["Dogs", "Cats", "Net"].map((value) => ({ parameters: [{ name: "QuestionName", value }] })) };
  const inTable = { priority: 2, conditions: [{ parameters: [{ name: "QuestionName", value: "Homes" }, { name: "ColumnName", value: "Kind" }] }] };
  const rating = { recordType: "FirstPremium", tables: [{ rows: [{ conditions: [{ name: "Answer", parameter: "Dogs", value: "1-5" }, { name: "Answer", parameter: "Birds", value: "NOT_USED" }], actions: [{ name: "SetCover", parameter: "X", value: "[Homes_Sum_Cover]" }] }] }] };
  expect(optionalQuestionsRead([{ path: "/questionsets/scheme/1/", body: set }, { path: "/rules/", body: rule }, { path: "/rules/", body: inTable }, { path: "/ratings/", body: rating }])).toEqual([
    "Dogs? (Dogs): rule 3, the rating FirstPremium",
    'Sum?, in "Homes?" (Homes_Sum): the rating FirstPremium',
    'Kind?, in "Homes?" (Homes_Kind): rule 2',
  ]);
  // A question that shows when a rule needs it is not in the list.
  expect(optionalQuestionsRead([{ path: "/questionsets/scheme/1/", body: set }, { path: "/rules/", body: rule }, { path: "/rules/", body: inTable }], ["Kind? (Homes?)"])).toEqual(["Dogs? (Dogs): rule 3"]);
});

it("asks the suggested question of a rule that declines before its group goes out", () => {
  const button = (name: string, index: number, isToggle = false, isOpen = false) => ({ name, index, isOff: false, isToggle, isOpen });
  const group = (isOpen: boolean, hasDecline = true): PageDecision => ({ kind: "group", key: "underwriter-decision", text: "Do you leave out 2 rules?", list: null, question: null, hasDecline, buttons: [button("Leave all out: rules", 0), button(isOpen ? "Close the single rules: rules" : "Decide each rule: rules", 1, true, isOpen)] });
  const item = (text: string, isOpen: boolean): PageDecision => ({ kind: "item", key: text, group: "underwriter-decision", text, list: null, question: isOpen ? "Is it an island?" : null, buttons: [button(`Build it without that part: ${text}`, 2), button(`Add a question: ${text}`, 3, true, isOpen), ...(isOpen ? [button(`Add it and read the text again: ${text}`, 4)] : []), button(`Leave out: ${text}`, 5)] });
  const [refers, declines] = ["Refers when the site is wet", "Declines when the site is far"];
  const memory = newMemory();
  expect(nextMove([group(false)], "careful", memory)).toMatchObject({ words: "Decide each rule: rules", opens: true });
  // The other rules of the group wait.
  expect(nextMove([group(true), item(refers, false), item(declines, false)], "careful", memory)).toMatchObject({ words: `Add a question: ${declines}`, opens: true });
  expect(nextMove([group(true), item(refers, false), item(declines, true)], "careful", memory)).toMatchObject({ words: `Add it and read the text again: ${declines}`, adds: true });
  // The build has the question, and the rule still needs the underwriter.
  expect(nextMove([group(true), item(refers, false), item(declines, true)], "careful", { ...memory, asked: new Set([`item ${declines}`]) })?.words).toBe("Leave all out: rules");
  expect(nextMove([group(false, false)], "careful", memory)?.words).toBe("Leave all out: rules");
  expect(nextMove([group(false)], "first", memory)?.words).toBe("Leave all out: rules");
});

it("leaves out the table that gives the price of a cover when a decision has no other answer, because the cover then refers", async () => {
  const core = specCore();
  // The reply asks a person for one rate of the only cover.
  const model: typeof pathModel = async (url, init) => {
    const response = await pathModel(url, init);
    if ((JSON.parse(String(init.body)) as ActBody).task !== "build-ratings") return response;
    const given = (await response.json()) as { reply: { items: { cells: { label: string }[] }[] } };
    for (const { cells } of given.reply.items) for (const cell of cells) if (cell.label === "Thatch") Object.assign(cell, { result: "not-decided", value: null, reason: "The table does not name this answer." });
    return json(200, given);
  };
  const { own, saved } = deps(core, appScreen(core, model, RATED_SPEC));
  const report = await runSteps(STEPS, own);
  expect(report.steps.find(({ ok }) => !ok)).toBeUndefined();
  const making = report.steps.find((one) => one.step === "make the rating")!.notes;
  expect((making.choices as { choice: string }[]).filter(({ choice }) => choice.startsWith("Leave out Buildings"))).toEqual([expect.objectContaining({ choice: "Leave out Buildings rate", decision: expect.stringMatching(/^Buildings rate, Thatch: /), covers: ["Buildings"] })]);
  expect(making["covers with no price"]).toEqual([expect.stringMatching(/^Buildings: A case with this cover or charge refers to an underwriter/)]);
  const overview = saved.get("overview.txt")!;
  const out = overview.slice(overview.indexOf("WHAT WAS LEFT OUT"), overview.indexOf("WHAT IS OPEN"));
  expect(out).toMatch(/Not in the rating: Buildings rate: You left it out\./);
  // The item has its text in the specification.
  expect(out).toMatch(/Rating: Buildings rate, Thatch: .+ <- “[^\n]*Thatch \| £2\.40.*” \(Leave out Buildings rate\)/);
}, 90_000);

it("gives the full result of a run that stops at a choice of the rating that it does not know", async () => {
  const core = specCore();
  const model: typeof pathModel = async (url, init) => {
    const response = await pathModel(url, init);
    if ((JSON.parse(String(init.body)) as ActBody).task !== "build-ratings") return response;
    const given = (await response.json()) as { reply: { items: { cells: { label: string }[] }[] } };
    for (const { cells } of given.reply.items) for (const cell of cells) if (cell.label === "Thatch") Object.assign(cell, { result: "not-decided", value: null, reason: "The table does not name this answer." });
    return json(200, given);
  };
  const real = appScreen(core, model, RATED_SPEC);
  const read = async () => {
    const state = await real.read();
    return { ...state, ratings: state.ratings.map((one) => ({ ...one, buttons: one.buttons.map((button) => ({ ...button, name: "Divide the rate" })) })) };
  };
  const { own, saved } = deps(core, { ...real, read });
  const report = await runSteps(STEPS, own);
  expect(report).toMatchObject({ ok: false, failedStep: "make the rating" });
  expect(report.steps.at(-1)!.error).toContain('The script does not know these buttons: "Divide the rate"');
  const overview = saved.get("overview.txt")!;
  const part = (title: string) => overview.split(`${title}\n`)[1]!.split(/\n\n[A-Z]{4}/)[0]!;
  expect(part("DECLINES OF THE SPECIFICATION THAT THE BUILD DOES NOT HAVE")).not.toContain("not known");
  expect(part("WHAT WAS BUILT")).toMatch(/On the page: Questions of Kennel: 6\n  How many dogs are there\?, Dogs, Number/);
  expect(part("WHAT WAS BUILT")).toMatch(/On the page: Rates: Buildings rate: \d+\n[^]*Tile/);
  expect(part("WHAT WAS BUILT")).toMatch(/On the page: Rules and endorsements: \d+\n[^]*Refers when/);
  expect(part("WHAT WAS LEFT OUT")).toContain("You left out");
  expect(part("THE PRICES OF THE EXAMPLE CASES")).toContain("One property");
  expect(part("OPTIONAL QUESTIONS THAT A RULE OR A PRICE READS")).toContain("not known, because the import wrote nothing");
  expect(core.posts).toEqual([]);
}, 90_000);

it.each([
  ["Go to Canoe", "Leave out Boats", "", false],
  ["Go to Canoe", "Leave out Boats", "Boats cover: A case with this cover or charge gets a price that is too low, and no rule refers it.", false],
  ["Go to Canoe", "Leave out Boats", "Boats cover: A case with this cover or charge refers to an underwriter with the authority level 1.", true],
  ["Refer each case with this cover", "Refer each case with this cover", "", false],
  ["Refer each renewal with this cover", "Refer each renewal with this cover", "", false],
  ["Refer each renewal with this cover", "Refer each renewal with this cover", "cell", true],
] as const)("stops at the rating when the cover has no referral after the price goes: %s, %s, %s", async (button, choice, line, isOk) => {
  const [cover, says] = line.split(": ");
  const draw = (rows: string, more = "") => {
    document.body.innerHTML = `<section><h2>Rating</h2><p>Assist read 3 texts about rates.</p><button>Read the rates</button><div class="rating-editor"><section class="rating-decisions"><ul>${rows}</ul></section>${more}</div></section>`;
  };
  draw(`<li><span><strong>Boats, Canoe</strong>: no value</span><button>${button}</button></li>`, `<section aria-label="Boats"><button>Leave out Boats</button><table><thead><tr><th>${VALUE_HEAD.fixed}</th></tr></thead></table></section>`);
  const referrals = line === "" ? "" : line === "cell" ? `<section><h3>Referrals of the rating</h3><fieldset><legend class="export-card__label">Boats</legend><label><input type="checkbox" checked aria-label="Canoe">Canoe</label></fieldset></section>` : `<section><h3>Referrals of the rating</h3><div><span class="export-card__label">${cover}</span><p class="compare__note">${says}</p></div></section>`;
  const screen = { read: async () => readPage(), press: async ({ name }: { name: string }) => void (name === choice && draw("", referrals)) } as unknown as Screen;
  const report = await runSteps(STEPS.filter(({ name }) => name === "make the rating"), deps(specCore(), screen).own);
  document.body.innerHTML = "";
  expect(report.ok).toBe(isOk);
  if (!isOk) expect(report.steps[0]!.error).toMatch(new RegExp(`^The rating needs a person: "Boats, Canoe: no value" The answer "${choice}" removes a price, and the page shows no referral for the cover\\. .+--no-ratings`));
});

it("agrees to the words that a price leaves over, and refers an option that the table does not name", async () => {
  const core = specCore();
  // The table has no row for a thatch roof, and the fee has a condition that no rating uses.
  const text = RATED_SPEC.replace("| Thatch | £2.40 |\n", "").replace("a fee of £35", "a fee of £35, unless we agree another one");
  const model: typeof pathModel = async (url, init) => {
    const body = JSON.parse(String(init.body)) as ActBody & { units: { id: string; text: string }[] };
    if (body.task !== "build-ratings") return pathModel(url, init);
    // The fake reply looks for a row of each option.
    const response = await pathModel(url, { ...init, body: JSON.stringify({ ...body, units: [...body.units, { id: "none", text: "| Thatch" }] }) });
    const given = (await response.json()) as { reply: { items: { cells: { unitId: string; label: string }[] }[] } };
    for (const { cells } of given.reply.items) for (const cell of cells) if (cell.label === "Thatch") Object.assign(cell, { unitId: cells[0]!.unitId, result: "not-decided", value: null, reason: "No row." });
    return json(200, given);
  };
  const { own, saved } = deps(core, appScreen(core, model, text));
  const report = await runSteps(STEPS, own);
  expect(report.steps.find(({ ok }) => !ok)).toBeUndefined();
  const notes = notesOf(report);
  const making = report.steps.find((one) => one.step === "make the rating")!.notes;
  expect((making.choices as { decision: string; choice: string }[]).filter(({ choice }) => choice === "Use the prices without these words")).toEqual([
    { kind: "item", decision: expect.stringMatching(/^These words are not in the rating: /), choice: "Use the prices without these words", entries: [expect.stringMatching(/^Policy fee: "A new policy has a fee of £35, unless we agree another one"/)] },
  ]);
  const option = /^Buildings rate: The specification gives no rate for .*Thatch.*\. A case with it refers\.$/;
  expect(making["options that the table does not name"]).toEqual([expect.stringMatching(option)]);
  const overview = saved.get("overview.txt")!;
  expect(overview).toMatch(/OPTIONS THAT NO RATE TABLE NAMES\n  Buildings rate: The specification gives no rate for .*Thatch.* A case with it refers\.\n/);
  expect(overview).toMatch(/THE CHOICES OF THE RUN[^]+Use the prices without these words <- .+\n    Policy fee: .+unless we agree another one/);
  expect(notes.records).toMatchObject({ ratings: 1 });
}, 90_000);

// Two bands of the sum insured. The first text does not say what the rate of a band is on. The second one gives slices, and it does not say if
// their limits are for each property.
const bandedText = (rows: readonly string[]) => RATED_SPEC.replace("| Roof | Rate |", "| Sum insured | Rate |").replace("| Tile | £0.85 |\n| Thatch | £2.40 |\n| Flat | Refer |", rows.join("\n"));
const bandedModel = (rows: readonly string[]): typeof pathModel => async (url, init) => {
  const body = JSON.parse(String(init.body)) as ActBody & { units: { id: string; text: string }[] };
  if (body.task !== "build-ratings") return pathModel(url, init);
  // The fake reply looks for the rows of the roofs.
  const roofs = ["| Tile", "| Thatch", "| Flat"].map((text, at) => ({ id: body.units.find((unit) => unit.text.startsWith(rows[at]!.slice(0, 8)))!.id, text }));
  const given = (await (await pathModel(url, { ...init, body: JSON.stringify({ ...body, units: [...body.units, ...roofs] }) })).json()) as { reply: { items: { label: string; factors: unknown[]; cells: Record<string, unknown>[] }[] } };
  const item = given.reply.items.find(({ label }) => label === "Buildings rate")!;
  item.factors = [{ question: "MP_BuildingsSI", fact: "The sum insured" }];
  const bands = [["Low", "2.00", null, "200000"], ["Middle", "1.00", "200001", "900000"], ["High", null, "900000.01", null]] as const;
  bands.forEach(([label, value, from, to], at) => Object.assign(item.cells[at]!, { label, value, when: [{ answers: null, from, to }] }));
  return json(200, given);
};

it.each([
  ["what the rate of a band is on", "careful", ["| Up to £200,000 | £2.00 |", "| £200,001 to £900,000 | £1.00 |", "| Over £900,000 | Refer |"], /only for the part in the band\?/, "For a sum of £300,000, the full sum gives £300.00, and the parts give £500.00."],
  ["what the rate of a band is on", "first", ["| Up to £200,000 | £2.00 |", "| £200,001 to £900,000 | £1.00 |", "| Over £900,000 | Refer |"], /only for the part in the band\?/, "For a sum of £300,000, the full sum gives £300.00, and the parts give £500.00."],
  ["what the limits of slices are for", "careful", ["| First £200,000 | £2.00 |", "| Next £700,000 | £1.00 |", "| Above £900,000 | Refer |"], /or for the total of all properties\?/, "Two properties of £200,000 each give £800.00 for each property, and £600.00 for the total."],
] as const)("refers each case with the cover when the text does not say %s, with the policy %s", async (_name, policy, rows, question, prices) => {
  const core = specCore();
  const { own, saved } = deps(core, appScreen(core, bandedModel(rows), bandedText(rows)), { policy });
  const report = await runSteps(stepsOf({ hasRatings: true, policy }), own);
  expect(report.steps.find(({ ok }) => !ok)).toBeUndefined();
  const making = report.steps.find((one) => one.step === "make the rating")!.notes;
  const asked = (making.choices as { decision: string; choice: string }[]).filter(({ decision }) => question.test(decision));
  expect(asked).toEqual([expect.objectContaining({ decision: expect.stringContaining(prices), choice: RATING_TEXT.referCover(undefined) })]);
  const overview = saved.get("overview.txt")!;
  const left = overview.slice(overview.indexOf("WHAT WAS LEFT OUT"), overview.indexOf("WHAT IS OPEN"));
  expect(left).toContain(prices);
  expect(overview).toMatch(/THE PRICES OF THE EXAMPLE CASES\n  A normal case refers\. .+\n  Buildings: A case with this cover or charge refers to an underwriter/);
  expect(making["covers with no price"]).toEqual([expect.stringMatching(/^Buildings: .*refers/)]);
  // No band has a rate in the rating that goes to SchemeServe.
  expect(notesOf(report).records).toMatchObject({ ratings: 1 });
  expect(JSON.stringify(core.posts.filter(({ path }) => /rating/i.test(path)))).not.toMatch(/200000|900000/);
}, 90_000);

it("does not say that a normal case has no referral when the page has no price for it", () => {
  const one = (price: string, ...notes: string[]) => [{ name: "One property, Fire only", price, notes }];
  expect(exampleLines(one("£926.00"), ["Theft: A case with this cover or charge refers to an underwriter with the authority level 1."])[0]).toMatch(/^A normal case does not refer because of its price\./);
  expect(exampleLines(one("£926.00", "Refers."), [])[0]).toMatch(/^A normal case refers\./);
  expect(exampleLines(one("No price. The premium is 0.00."), [])[0]).toMatch(/^It is not known if a normal case refers/);
  expect(exampleLines([], ["The base price: Each case of this scheme refers to an underwriter with the authority level 1."])[0]).toBe("A normal case refers. The page has no example case.");
  expect(exampleLines([], [])[0]).toBe("It is not known if a normal case refers. The page has no example case.");
});

it("lists the price of each example case, and says that a normal case has a price", async () => {
  const core = specCore();
  const { own, saved } = deps(core, appScreen(core, pathModel, RATED_SPEC));
  expect((await runSteps(STEPS, own)).ok).toBe(true);
  expect(saved.get("overview.txt")!).toMatch(/THE PRICES OF THE EXAMPLE CASES\n  A normal case does not refer because of its price\. .+\n  One property, Buildings only: £\d+\.\d\d\. Premium £/);
  // The names come from the records that the import wrote.
  const optional = saved.get("overview.txt")!.split("OPTIONAL QUESTIONS THAT A RULE OR A PRICE READS\n")[1]!.split("\n\n")[0]!;
  expect(optional).toMatch(/\(MP_BuildingsCover\): rule \d+, the rating First Premium$/m);
  // The page asks who must answer these questions of a decline, a referral, or a price, so an empty answer cannot hide a rule.
  for (const name of ["Dogs", "MP_Roof"]) expect(optional).not.toContain(`(${name})`);
  // Assist makes the sum of a cover with a price required, and the run leaves its switch as it is.
  expect(optional).not.toContain("Sum insured of the buildings");
}, 90_000);

it("imports with no ratings when the run asks for it", async () => {
  const core = specCore();
  const report = await runSteps(stepsOf({ hasRatings: false }), deps(core, appScreen(core, pathModel, RATED_SPEC)).own);
  expect(report.steps.find(({ ok }) => !ok)).toBeUndefined();
  expect(report.leftOut.some(({ place }) => place === "The rating")).toBe(true);
  expect(notesOf(report).records).toMatchObject({ ratings: 0 });
}, 90_000);

it("goes from a text with no headings, no tables, and no documents to the records of the import", async () => {
  const filler = "We wrote this part for the people who read it later. ".repeat(50).trim();
  const text = `Ask the number of dogs, the number of cats, if a vet visits, if the site has a fence, and the material of the roof.\n\n${filler}\n\nThese cases need an underwriter.\n\n- Refer more than 20 dogs\n- Refer when no vet visits\n`;
  const tasks: string[] = [];
  const model: typeof pathModel = (url, init) => {
    const { task } = JSON.parse(String(init.body)) as ActBody;
    tasks.push(task);
    return task === "build-sections" ? startsReply([{ quote: "Ask the number of dogs", title: "Questions" }, { quote: "These cases need an underwriter", title: "Who decides" }]) : pathModel(url, init);
  };
  const core = specCore();
  const { own, saved } = deps(core, appScreen(core, model, text));
  const report = await runSteps(STEPS, own);
  expect(report.steps.find(({ ok }) => !ok)).toBeUndefined();
  const notes = notesOf(report);
  expect(tasks.indexOf("build-sections")).toBeLessThan(tasks.indexOf("build-plan"));
  expect(tasks.filter((one) => one === "build-sections")).toHaveLength(1);
  expect(notes).toMatchObject({ "how Assist made the sections": "The text has no headings, so the model found the sections.", rating: "The specification has no rate." });
  expect(notes.sections).toMatch(/^2 sections, /);
  expect(notes.records).toMatchObject({ schemes: 1, endorsements: 0, ratings: 0, questionsByPage: { Kennel: 5 } });
  expect(saved.get("rules.txt")).toMatch(/More than 20 dogs/);
}, 90_000);

it.each([
  ["before the reading of the rules", STEPS, [TALK], false],
  ["at its rule, when it was not accepted before", STEPS.filter(({ name }) => name !== "accept the suggested questions"), undefined, true],
] as const)("adds a suggested question %s", async (_name, steps, accepted, isLater) => {
  const core = specCore();
  const report = await runSteps(steps, deps(core, appScreen(core, suggestingModel)).own);
  expect(report.steps.find(({ ok }) => !ok)).toBeUndefined();
  const notes = notesOf(report);
  expect(notes["accepted questions"]).toEqual(accepted);
  expect((notes.choices as { choice: string }[]).some(({ choice }) => /^Add (it|the question) and read /.test(choice))).toBe(isLater);
  expect(notes.records).toMatchObject({ questionsByPage: { Kennel: 7 } });
}, 60_000);

it("stops at the limit of the run", async () => {
  let time = 0;
  const wait = step("wait", async ({ check }) => {
    for (;;) {
      time += 60_000;
      check();
    }
  });
  const report = await runSteps([wait, wait], deps(specCore(), quiet, { now: () => time }).own);
  expect(report.steps).toMatchObject([{ ok: false, error: "The run reached its limit of 60 minutes." }]);
  expect(reportText(report)).toContain("FAILED  wait");
  time = 0;
  expect((await runSteps([wait], deps(specCore(), quiet, { now: () => time, limitMs: 90 * 60_000 }).own)).steps[0]!.error).toBe("The run reached its limit of 90 minutes.");
});

it.each([
  ["before the step", 61, 0],
  ["before the first look of the step", 59, 2],
] as const)("says that a step was not started when the time ends %s", async (_name, first, second) => {
  let time = 0;
  const actions: string[] = [];
  const steps = [step("long", async () => void (time += first * 60_000)), step("late", async ({ check }) => {
    time += second * 60_000;
    check();
    actions.push("late");
  }), step("never", async () => void actions.push("never"))];
  const { own, saved } = deps(specCore(), quiet, { now: () => time });
  const report = await runSteps(steps, own);
  expect(actions).toEqual([]);
  // The step before it did its work.
  expect(report).toMatchObject({ ok: false, failedStep: "late", steps: [{ step: "long", ok: true }, { step: "late", ok: false, isNotStarted: true, error: "not started, limit reached" }] });
  for (const text of [reportText(report), overviewText(report, [], [])]) {
    expect(text).toContain('The run stopped before the step "late": not started, limit reached.');
    expect(text).not.toContain("FAILED");
  }
  expect(reportText(report)).toContain("  not started, limit reached  late");
  expect(JSON.parse(saved.get("run.json")!)).toEqual(report);
});

const step = (name: string, run: Step["run"]): Step => ({ name, run });
const quiet = { read: async () => ({ ...readPage(), text: `Working 0:0${Date.now() % 10}` }) } as Screen;

it("saves the page of the step that fails, names it, and stops", async () => {
  const core = specCore();
  const { own, saved, pictures } = deps(core, quiet);
  const steps = [step("good", async () => {}), step("bad one", async () => { throw new Error("No button."); }), step("never", async () => {})];
  const report = await runSteps(steps, own);
  expect(report).toMatchObject({ ok: false, failedStep: "bad one", steps: [{ ok: true }, { ok: false, error: "No button." }] });
  expect(pictures).toEqual(["01-good.png", "02-bad-one.png"]);
  expect(saved.has("02-bad-one.txt")).toBe(true);
  expect(reportText(report)).toContain('The run stopped at the step "bad one": No button.');
});

it("keeps the reason of the failure when the picture fails too", async () => {
  const { own } = deps(specCore(), quiet, { picture: async () => { throw new Error("The page closed."); } });
  expect((await runSteps([step("bad", async () => { throw new Error("No button."); })], own)).steps[0]).toMatchObject({ error: "No button.", notes: { "not saved": "The page closed." } });
});

it("waits while the model gives a sign, and fails when nothing changes but the clock", async () => {
  let time = 0;
  const reads = (signs: () => number) => deps(specCore(), { ...quiet, read: async () => ({ ...(await quiet.read()), buttons: [{ index: 0, name: "Make the page plan", isOff: false, isToggle: false, isOpen: false }] }), press: async () => {} } as Screen, { signs, now: () => time, pause: async () => void (time += 1000), quietMs: 60_000 }).own;
  // The page offers no plan and no second try, so the wait for the plan goes on.
  const plan = [step("wait", async (context) => STEPS[2]!.run({ ...context, screen: { ...context.screen, read: async () => ({ ...(await context.screen.read()), buttons: time < 1 ? [{ index: 0, name: "Make the page plan", isOff: false, isToggle: false, isOpen: false }] : [{ index: 0, name: "Stop", isOff: false, isToggle: false, isOpen: false }] }), press: async () => void (time = 1) } }))];
  const silent = await runSteps(plan, reads(() => 0));
  expect(silent.steps[0]!.error).toMatch(/Nothing changed for 60 seconds/);
  expect(time).toBeLessThan(70_000);
  time = 0;
  await runSteps(plan, reads(() => Math.min(Math.floor(time / 30_000), 10)));
  expect(time).toBeGreaterThan(300_000);
});

it("refuses each request that the fake SchemeServe does not know, and each other place", async () => {
  const { answer, refused, posts } = specCore();
  const dev = "https://api.dev.schemeserve.com";
  expect((await answer({ method: "GET", url: `${dev}/insurers/` }))?.status).toBe(200);
  expect((await answer({ method: "GET", url: `${dev}/schemes/9` }))?.status).toBe(404);
  expect(refused).toEqual([]);
  for (const [method, url] of [["GET", `${dev}/cases/1`], ["POST", `${dev}/logs/sink`], ["PUT", `${dev}/schemes/1`], ["DELETE", `${dev}/schemes/1`], ["GET", "https://api.schemeserve.com/schemes/"], ["GET", "https://api.labs.schemeserve.com/schemes/"], ["GET", "https://example.com/"]] as const) {
    expect(await answer({ method, url, body: method === "POST" ? "{}" : undefined })).toBeUndefined();
    expect(refused.at(-1)).toBe(`${method} ${url}`);
  }
  expect(posts.filter(({ path }) => path !== "/logs/sink")).toEqual([]);
});

it("reads the choice from the buttons and the lists of a decision, also for a new kind", () => {
  const one = (kind: "group" | "pair" | "item", names: string[], list: PageDecision["list"] = null, off: string[] = []) =>
    nextMove([{ kind, key: kind === "group" ? "missing-question" : "k", text: "t", question: null, list, buttons: [...names, "Open details"].map((name, index) => ({ name, index, isOff: off.includes(name), isToggle: name === "Open details", isOpen: false })) }]);
  const words = (...given: Parameters<typeof one>) => one(...given)?.words;
  expect(words("group", ["Build all without the exception", "Leave all out"])).toBe("Build all without the exception");
  expect(words("group", ["Leave all out"])).toBe("Leave all out");
  expect(words("group", ["Refer 2 of the 5", "Decline 1 of the 5", "Leave all out"])).toBe("Refer 2 of the 5");
  expect(one("group", ["Set the level of all"], { at: 3, name: "Authority level: referrals", values: ["1", "2"] }, ["Set the level of all"])).toMatchObject({ choose: { at: 3, value: "1" }, press: { index: 0 } });
  expect(words("pair", ["Keep: A", "Keep: B", "Keep the two rules"])).toBe("Keep: A");
  expect(words("item", ["Leave out: A", "Accept the number: A"])).toBe("Accept the number: A");
  expect(words("item", ["Read this text again: A", "Add a question: A", "Leave out: A"])).toBe("Leave out: A");
  expect(one("item", ["Leave out: A"], { at: 2, name: "Endorsement: A", values: ["0002", "0001"] })).toMatchObject({ choose: { at: 2, value: "0002" } });
  expect(words("item", ["Leave out: A"], { at: 2, name: "Endorsement: A", values: [] })).toBe("Leave out: A");
  expect(words("item", ["Use 12%", "Go to IPT"])).toBe("Use 12%");
  expect(words("item", ["Go to Flats"])).toBeUndefined();
  expect(one("item", ["Leave out: A"], { at: 1, name: "Date of the age or the period: A", values: ["today", "start"] })).toMatchObject({ choose: { value: "start" } });
});

it("acts as a careful person, and takes the first answer only when the run asks for it", () => {
  const decision = (kind: "group" | "item", names: string[], more: Partial<PageDecision> = {}, open: string[] = []): PageDecision => ({
    kind,
    key: kind === "group" ? "missing-question" : "k",
    text: "Declines when the roof is flat",
    list: null,
    question: null,
    buttons: names.map((name, index) => ({ name, index, isOff: false, isToggle: /^(Decide|Add a question|Close)/.test(name), isOpen: open.includes(name) })),
    ...more,
  });
  const add = decision("group", ["Add the question and read 3 texts again", "Leave all out"]);
  expect(nextMove([add])).toMatchObject({ words: "Add the question and read 3 texts again", adds: true });
  expect(nextMove([add], "first")?.words).toBe("Leave all out");
  // The rules that test a part are decided one by one, below the open group.
  const part = decision("group", ["Build all as they are: rules", "Decide each rule: rules"]);
  expect(nextMove([part])).toMatchObject({ words: "Decide each rule: rules", opens: true });
  expect(nextMove([part], "first")?.words).toBe("Build all as they are: rules");
  const opened = decision("group", ["Build all as they are: rules", "Close the single rules: rules"], {}, ["Close the single rules: rules"]);
  const names = ["Build it without that part: A", "Add a question: A", "Leave out: A"];
  const next = (more: Partial<PageDecision>, isOpen = true, extra: string[] = []) => nextMove([opened, decision("item", [...names, ...extra], more, isOpen ? ["Add a question: A"] : [])])?.words;
  expect(next({}, false)).toBe("Add a question: A");
  expect(next({ question: "Is it flat?" }, true, ["Add it and read the text again: A"])).toBe("Add it and read the text again: A");
  // A question that comes from another text does not help the rule.
  expect(next({}, true, ["Add it and read the text again: A"])).toBe("Leave out: A");
  // A rule for each case with a cover (feat/slice-18-no-action): the question comes first.
  // The question comes first. With no question, the rules that need a fact go out.
  expect(nextMove([decision("group", ["Leave all out: rules that need a fact", "Decide each rule: rules that need a fact"])])?.words).toBe("Leave all out: rules that need a fact");
  const wide = (text: string, action: string, open: string[]) => nextMove([decision("item", ["Add a question: A", `${action} each case with these answers: A`, "Leave out: A"], { text }, open)])?.words;
  expect(wide("Refers when cover is Yes", "Refer", [])).toBe("Add a question: A");
  expect(wide("Refers when cover is Yes", "Refer", ["Add a question: A"])).toBe("Refer each case with these answers: A");
  expect(wide("Declines when cover is Yes", "Decline", ["Add a question: A"])).toBe("Leave out: A");
  const pair = (text: string) => ({ ...decision("item", ["Keep: 3 or over", "Keep: 2 or over", "Keep the two rules: 3 or over, and 2 or over"], { text }), kind: "pair" as const });
  const limits = pair("These rules do the same, but their limits are different. Which one do you keep?");
  expect(nextMove([limits])?.words).toMatch(/^Keep the two rules/);
  expect(nextMove([limits], "first")?.words).toBe("Keep: 3 or over");
  expect(nextMove([pair("These rules can be the same rule. Which one do you keep?")])?.words).toBe("Keep: 3 or over");
  // A case that one rule declines gets no price, so the run keeps that rule, in each order.
  const opposite = (...names: string[]) => ({ ...decision("item", [...names.map(RULES_TEXT.keep), RULES_TEXT.keepBothOf(names)], { text: RULES_TEXT.pair.conflict }), kind: "pair" as const });
  const [refers, declines] = ["Refers when the kennel has a pool", "Declines when the kennel has a pool"];
  expect(nextMove([opposite(refers, declines)])?.words).toBe(`Keep: ${declines}`);
  expect(nextMove([opposite(declines, refers)])?.words).toBe(`Keep: ${declines}`);
  expect(nextMove([opposite(refers, declines)], "first")?.words).toBe(`Keep: ${refers}`);
  expect(nextMove([opposite(declines, "Declines when the kennel has a lake")])?.words).toBe(`Keep: ${declines}`);
  // The page still offers a question that is in the build.
  const asking = decision("item", [...names, "Add it and read the text again: A"], { question: "Is it flat?" }, ["Add a question: A"]);
  expect(nextMove([asking], "careful", { ...newMemory(), accepted: ["Is it flat?"] })?.words).toBe("Leave out: A");
  expect(nextMove([asking], "careful", { ...newMemory(), asked: new Set(["item k"]) })?.words).toBe("Leave out: A");
  expect(next({ text: "Refers when the roof is flat" })).toBe("Build it without that part: A");
  const button = { index: 1, name: "Accept: A", isOff: false, isToggle: false, isOpen: false };
  expect(nextSuggestion(["A", "A", "B"].map((text) => ({ text, asks: null, sections: [], button })), ["A", "A"])?.text).toBe("B");
  // The build asks for the same fact, so the run writes no question for the rule. The rule then gets its other answer.
  const form = { textAt: 0, typeAt: 0, placeAt: 0, places: ["page:P"], send: button, problem: "" };
  const rule = { name: "Declines when A is Yes", quote: "Decline A", does: "declines" as const, fact: "A", isDecided: false };
  const lacking: PageDecision = { kind: "item", key: "k", text: rule.name, question: "Is A true?", list: null, form, rules: [rule], buttons: [{ ...button, name: "Leave out: A" }] };
  const memory = { ...newMemory(), asked: new Set(["item k"]) };
  expect(nextMove([lacking], "careful", memory)?.words).toMatch(/^Write a question: /);
  expect(nextMove([lacking], "careful", { ...memory, readAgain: [rule.quote] })?.words).toBe("Leave out: A");
});

it("writes a rule with a column of a table, an empty value, and a type with no words", () => {
  const set = { questionPages: [{ questions: [{ formName: "Homes", text: "Homes", columns: [{ formName: "Kind", text: "Kind of home" }] }] }] };
  const rule = { priority: 2, caseRecordType: "All", caseRecordStatus: "Quotation", conditions: [{ conditionTypeId: 54, operator: "Not_Equal_To", testValue: "", parameters: [{ name: "QuestionName", value: "Homes" }, { name: "ColumnName", value: "Kind" }] }, { conditionTypeId: 999, operator: "Is_Odd", testValue: "1", parameters: [] }], actions: [{ actionTypeId: 3, parameters: [{ name: "EndorsementValue", value: "0001" }] }] };
  expect(ruleLines([{ path: "/questionsets/scheme/1/", body: set }, { path: "/rules/", body: rule }])).toEqual(['2 | All | Quotation | "Kind of home" (Kind) in "Homes" (Homes) is not (empty) AND type 999 of the case Is_Odd 1 | Include Endorsement EndorsementValue 0001 | level none | no message']);
});

it("makes the rating by default, and leaves it out when the run asks for it", () => {
  const names = (...given: Parameters<typeof stepsOf>) => stepsOf(...given).map(({ name }) => name);
  expect(stepsOf()).toEqual(STEPS);
  expect(names({ policy: "first" })).not.toContain("accept the suggested questions");
  expect(names({ hasRatings: false })).toEqual(names().map((name) => (name === "make the rating" ? "leave out the rating" : name)));
});

it("answers each kind of decision of the rating", () => {
  const show = (rows: string, more = "") => {
    document.body.innerHTML = `<div class="rating-editor"><section class="rating-decisions"><ul>${rows}</ul></section>${more}<button>Leave out Plant</button><button>Leave out Plant hire</button></div>`;
    return nextMove(readPage().ratings);
  };
  expect(show("<li><span><strong>IPT</strong>: no rate</span><button>Use 12%</button><button>Go to IPT</button></li>")?.words).toBe("Use 12%");
  expect(show("<li><span><strong>Tools</strong>: no price</span><button>Import without the price of this cover</button></li>")?.words).toBe("Import without the price of this cover");
  // One question about more than one text. Its "Go to" buttons are no decisions.
  expect(show('<li><span><strong>These words</strong>: read the list.</span><ul><li><span>Fee: "a fee, unless"</span> <button>Go to Fee</button></li><li><span>Boats: the notes of the table</span> <button>Go to Boats</button><ul><li><span>Canoe: only on a lake.</span></li><li><span>Raft: only by day.</span></li></ul></li></ul><button>Use the prices without these words</button></li>')).toMatchObject({ words: "Use the prices without these words", decision: { entries: ['Fee: "a fee, unless"', "Boats: the notes of the table: Canoe: only on a lake.", "Boats: the notes of the table: Raft: only by day."] } });
  expect(readPage().ratings).toHaveLength(1);
  // Only a person knows the value, so the item goes out.
  expect(show("<li><span><strong>Plant hire, Cranes</strong>: no value</span><button>Go to Cranes</button></li>")?.words).toBe("Leave out Plant hire");
  expect(show("<li><span><strong>Another case</strong>: not equal</span><button>Go to Cranes</button></li>")).toBeUndefined();
  expect(show("<li><span>You chose: Use the rate.</span><button>Ask again</button></li>")).toBeUndefined();
  // A table that gives the price of a cover can go out too, and the run then looks for the referral of the cover.
  const stuck = "<li><span><strong>Boats, Canoe</strong>: no value</span><button>Go to Canoe</button></li>";
  const table = (head: string) => `<section aria-label="Boats"><button>Leave out Boats</button><table><thead><tr><th>Name</th><th>${head}</th></tr></thead></table></section>`;
  for (const basis of ["per-1000", "percent", "fixed"] as const) {
    expect(show(stuck, table(VALUE_HEAD[basis]))?.words).toBe("Leave out Boats");
    expect(readPage().ratings).toMatchObject([{ losesPriceOf: "Boats" }]);
  }
  expect(show(stuck, table(VALUE_HEAD.loading))?.words).toBe("Leave out Boats");
  expect(readPage().ratings[0]?.losesPriceOf).toBeUndefined();
  const level = (value: string) => show("", `<section><h3>Referrals of the rating</h3><label>Authority level of these referrals<select><option value="">Choose a level</option><option value="1" ${value}>1</option></select></label><h4 class="export-card__label">Covers with no price</h4><div><span class="export-card__label">Tools</span><p class="compare__note">Give the authority level first.</p></div></section>`);
  expect(level("")).toMatchObject({ words: "Authority level of these referrals: 1", choose: { at: 0, value: "1" } });
  expect(readPage().noPrice).toEqual(["Tools: Give the authority level first."]);
  expect(level("selected")).toBeUndefined();
  document.body.innerHTML = "";
});

it("puts the uplift on the current rates, and names the buttons that it does not know when the rating blocks", async () => {
  const uplift = "<li><span><strong>Renewal uplift</strong>: The rating uses the current rates.</span><button>Put the uplift on the current rates</button></li>";
  const draw = (rows: string, blocks: string) => {
    document.body.innerHTML = `<section><h2>Rating</h2><p>Assist read 3 texts about rates.</p><button>Read the rates</button><div class="rating-editor"><section class="rating-decisions"><ul>${rows}</ul></section></div>
      <ul aria-label="Reasons that block the import">${blocks}</ul><label><input type="checkbox"${blocks === "" ? " checked" : ""}>Import with no ratings</label></section>`;
  };
  draw(uplift, "");
  expect(nextMove(readPage().ratings)?.words).toBe("Put the uplift on the current rates");
  // The policy presses no button that starts with "Divide", and "Put ... back" takes back a choice of the person.
  const back = "<li><span>Fire has no rate.</span><button>Divide the rate</button><button>Go to Fire</button></li><li><span>You left out Flood.</span><button>Put Flood back</button></li>";
  const block = "<li>Decide about Fire.</li>";
  draw(back, block);
  const screen = { read: async () => readPage(), press: async () => {}, toggle: async () => draw(back, document.querySelector("input")!.checked ? block : "") } as unknown as Screen;
  const report = await runSteps(STEPS.filter(({ name }) => name === "make the rating"), deps(specCore(), screen).own);
  expect(report.steps[0]!.error).toContain('The script does not know these buttons: "Divide the rate" for "Fire has no rate.". The run stops here');
  // The same when nothing blocks the import, because the answer can change the price.
  draw(back, "");
  const open = await runSteps(STEPS.filter(({ name }) => name === "make the rating"), deps(specCore(), { ...screen, toggle: async () => {} }).own);
  expect(open.steps[0]!.error).toContain('The script does not know these buttons: "Divide the rate"');
  document.body.innerHTML = "";
});

// The page says that the price is or can be wrong with these answers.
const WRONG_PRICE = ["Use a percentage of the premium", "Use percentages of the premium"];

it("agrees to the texts that change no price, and names each one with its reason", () => {
  const idle = (text: string, reason: string) => `<li><span><strong>Theft</strong>: "${text}". ${reason}</span> <button aria-label="This changes the price: ${text}">This changes the price</button></li>`;
  document.body.innerHTML = `<div class="rating-editor"><section class="rating-decisions"><ul><li><span><strong>Texts that change no price</strong>: ${RATING_TEXT.idleLead(2)}</span><ul>${idle("The limit is £8,000", "It is a limit of the cover.")}${idle("Paid each year", "The rating is for a year.")}</ul><button>They change no price</button></li></ul></section></div>`;
  for (const policy of ["careful", "first"] as const) expect(nextMove(readPage().ratings, policy)?.words).toBe("They change no price");
  expect(readPage().ratings[0]!.entries).toEqual(['Theft: "The limit is £8,000". It is a limit of the cover.', 'Theft: "Paid each year". The rating is for a year.']);
  // The words of the page for a new answer are the only ones that the error names.
  document.querySelector(".rating-decisions > ul > li > button")!.textContent = "They are not for a price";
  expect(nextMove(readPage().ratings)).toBeUndefined();
  expect(unknownButtons(readPage().ratings, "careful", newMemory())).toMatch(/^The script does not know these buttons: "They are not for a price" for "[^"]+"\.$/);
  document.body.innerHTML = "";
});

it("agrees to the amounts of the prices, names each one, and changes none", () => {
  const rows = ['<li><span>Hay: 0.50% of "Hay in the open". A rule has a limit on this amount.</span><label>Amount<select><option>Hay in the open</option><option>Hay at the yard</option></select></label></li>', '<li><span>Tack: 0.50% of "Old" plus 0.80% of "New". These add up.</span><button>Use only "Old"</button><button>Use only "New"</button></li>'];
  document.body.innerHTML = `<div class="rating-editor"><section class="rating-decisions"><ul><li><span><strong>The amount of each price</strong>: Is each price worked out on the correct amount?</span><ul>${rows.join("")}</ul><button>These amounts are correct</button></li></ul></section></div>`;
  for (const policy of ["careful", "first"] as const) expect(nextMove(readPage().ratings, policy)?.words).toBe("These amounts are correct");
  expect(readPage().ratings[0]!.entries).toEqual(['Hay: 0.50% of "Hay in the open". A rule has a limit on this amount.', 'Tack: 0.50% of "Old" plus 0.80% of "New". These add up.']);
  document.body.innerHTML = "";
});

it("lists the choice above the last band, and keeps the default", () => {
  const select = (label: string, options: string) => `<label class="rating-switch__option"><span>${label}: The specification gives no rate above 12.</span> <select>${options}</select></label>`;
  document.body.innerHTML = `<div class="rating-editor"><section><fieldset class="rating-switch"><legend>${RATING_TEXT.noRate}</legend>${select("Claims", '<option value="none">No discount above 12</option><option value="refer" selected>Refer above 12 (default)</option>')}${select("Height", '<option value="none" selected>No loading above 12 (default)</option><option value="refer">Refer above 12</option>')}</fieldset></section></div>`;
  expect(readPage().noRateOptions).toEqual([expect.stringMatching(/Claims: .+ Refer above 12 \(default\)\.$/), expect.stringMatching(/Height: .+ No loading above 12 \(default\)\.$/)]);
  document.body.innerHTML = "";
});

it("takes out a percentage that is for the rate and that Assist cannot add to it", () => {
  for (const answer of WRONG_PRICE) {
    const row = `<li><span><strong>Alarm</strong>: The price can be wrong.</span><button>${answer}</button></li>`;
    const show = (more: string) => ((document.body.innerHTML = `<div class="rating-editor"><section class="rating-decisions"><ul>${row}</ul></section>${more}</div>`), readPage().ratings);
    expect(nextMove(show("<button>Leave out Alarm</button>"))?.words).toBe("Leave out Alarm");
    expect(nextMove(show(""))).toBeUndefined();
    expect(unknownButtons(show(""), "careful", newMemory())).toContain(`"${answer}"`);
  }
  document.body.innerHTML = "";
});

// Each answer button of the page, from the source of the page. A new button makes one of these tests fail, and not a run of 30 minutes.
const PACKAGE = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const sourceOf = (path: string) => readFileSync(join(PACKAGE, "src", path), "utf8");
const canAnswer = (name: string, kind: PageDecision["kind"], text = "Refers when A is Yes", isRating?: true) =>
  (["careful", "first"] as const).some((policy) => {
    const decision: PageDecision = { kind, key: kind === "group" ? "missing-question" : "k", text, question: null, list: null, ...(isRating ? { isRating } : {}), buttons: [isRating ? name : `${name}: A`, "Go to A"].map((one, index) => ({ name: one, index, isOff: false, isToggle: false, isOpen: false })) };
    return nextMove([decision], policy)?.press?.name === (isRating ? name : `${name}: A`);
  });

it("knows each answer of the decisions of the rating", () => {
  const folder = "domain/build/ratings";
  const texts = readdirSync(join(PACKAGE, "src", folder)).filter((name) => /^[^.]+\.ts$/.test(name)).map((name) => sourceOf(`${folder}/${name}`));
  // "does" is the text of the button. A value that is no text here is in the list below.
  const values = texts.flatMap((text) => [...text.matchAll(/\bdoes: ((?:`[^`]*`|"[^"]*"|[^,}`"\n])+)/g)].map(([, value]) => value!.trim()));
  const literals = (value: string) => [...value.matchAll(/`([A-Z][^`]*)`|"([A-Z][^"]*)"/g)].map(([, one, two]) => (one ?? two)!.replace(/\$\{[^}]*\}/g, "X"));
  // The other ones are a comment, a type, or the constant below.
  const others = values.filter((value) => literals(value).length === 0 && !/^(string\b|the |what )/.test(value));
  expect([...new Set(others)]).toEqual(["DOES"]);
  const named = texts.flatMap((text) => [...text.matchAll(/const (?:DOES|does) = "([^"]+)"|\bdecision\(cover, `[^`]*`, "([^"]+)"\)/g)].map(([, one, two]) => (one ?? two)!));
  const bases = [undefined, "loading", "per-1000", "percent", "fixed", "minimum", "fee", "commission", "tax"] as const;
  const answers = [...new Set([...values.flatMap(literals), ...named, ...bases.map((basis) => agreeText({}, basis)), RATING_TEXT.useIpt])];
  expect(answers).toEqual(expect.arrayContaining(["Put the uplift on the current rates", "Give no loading", "Use the price without these words", "Use one choice for both", "Use the premium X its loadings", "Import without these referrals"]));
  expect(answers).toEqual(expect.arrayContaining(WRONG_PRICE));
  expect(answers.filter((name) => !WRONG_PRICE.includes(name) && !canAnswer(name.replace("premium X its", "premium with its"), "item", name === "Use X" ? "Fire: No question asks this: the limit." : "Fire: no rate", true))).toEqual([]);
  // The answers of the price fixes that come next. The text of the specification, or its required question, supports each one.
  expect(["Use the required question", "Add it to the rate", "Add them", "Add the percentages to the premium", "Take the percentages off the premium", "Use the next band", "Use this amount", "Use this rate", "Use the price without it"].filter((name) => !canAnswer(name, "item", "Fire: no rate", true))).toEqual([]);
  // The item of the first two goes out, and no run agrees to it.
  for (const name of WRONG_PRICE.concat("Double the rate")) expect(canAnswer(name, "item", "Fire: no rate", true)).toBe(false);
});

// The text in each button of a view, as its source has it. A button that opens a part of the page is no answer, so it is not here.
const buttonTexts = (path: string) => {
  const text = sourceOf(path);
  const tags = text.split("<button").slice(1).map((one) => one.slice(0, one.indexOf("</button>")));
  const shown = tags.filter((one) => !one.includes("aria-expanded")).map((one) => one.trimEnd().split("\n").at(-1)!.trim());
  const called = [...text.matchAll(/(?<![\w.])button\(((?:\([^()]*(?:\([^()]*\)[^()]*)*\)|[^,()])+),/g)].map(([, one]) => one!);
  return [...shown, ...called].sort();
};
// The name of each list, because a list is an answer too.
const listNames = (path: string) => [...sourceOf(path).matchAll(/<select\b[^>]*?aria-label=\{`([^`]*)`\}/g)].map(([, name]) => name!).sort();

it("knows each button of the decisions, so a new one needs a look at the policy", () => {
  // The answers have a test of their own above and below. The other ones take back an answer, or start a reading.
  expect(buttonTexts("ui/build/RatingDecisions.tsx")).toEqual(["Ask again", "Go to {label}", "Go to {label}", "Go to {label}", "Go to {one.label}", "Keep {own}", "Use {now}", "{RATING_TEXT.hasPrice}", "{RATING_TEXT.referCover(itemOf(sums?.[0] ?? item)?.appliesTo)}", "{RATING_TEXT.removeChange}", "{RATING_TEXT.sumOfTotal}", "{RATING_TEXT.useIpt}", "{RATING_TEXT.usePart}", "{agreeText({ does }, itemOf(item)?.basis)}", "{does}", "{does}"]);
  // The policy knows the two questions about bands by this button.
  expect(([undefined, "adjustment", "renewal"] as const).map((type) => RATING_TEXT.referCover(type))).toEqual(["Refer each case with this cover", "Refer each adjustment with this cover", "Refer each renewal with this cover"]);
  expect([RATING_TEXT.noRate, RATING_TEXT.prices]).toEqual(["Options and numbers that the table does not give", "Example prices"]);
  // {text} is a choice of GROUP_TEXT.choices, the question for an amount, or the level of all the rules.
  expect(buttonTexts("ui/build/RulesReviewGroups.tsx")).toEqual(["{GROUP_TEXT.askFactsAgain}", '{GROUP_TEXT.choices["add-question"]("missing-question", new Set(own.flatMap(({ unitIds }) => unitIds)).size, rows.length)}', "{text}", "{text}", "{text}"]);
  expect(Object.keys(GROUP_TEXT).filter((name) => name.startsWith("set"))).toEqual(["setQuestion", "setLevel"]);
  expect(buttonTexts("ui/build/RulesReviewItem.tsx")).toEqual(['(open.includes("number") ? RULES_TEXT.numberActions : RULES_TEXT.actions)[one]', "RULES_TEXT.divide", "RULES_TEXT.join", "RULES_TEXT.setBack", "accept", "others.length > 0 ? RULES_TEXT.leaveOutThis : RULES_TEXT.leaveOut", "{RULES_TEXT.askAgain}", "{RULES_TEXT.goToOther}", "{RULES_TEXT.readAgain}", "{RULES_TEXT.takeOut}", "{text}"]);
  // The policy knows the question for an amount by its name. Each other list gets its first value, or the start of the policy.
  expect(listNames("ui/build/RulesReviewItem.tsx")).toEqual(["${RULES_TEXT.endorsementLabel}: ${label}", "${RULES_TEXT.insurerLabel}: ${label}", "${RULES_TEXT.levelLabel}: ${label}", "${RULES_TEXT.measuredAtLabel}: ${label}", "${RULES_TEXT.questionLabel}: ${label}", "${name}: ${label}"]);
  expect(listNames("ui/build/RulesReviewGroups.tsx")).toEqual(["${RULES_TEXT.levelLabel}: ${words.name}"]);
  expect(RULES_TEXT.amountLabel).toBe("Question for the amount");
  expect(buttonTexts("ui/build/RulesReviewList.tsx")).toEqual(['{RULES_TEXT.keep(names[index] ?? "")}', "{RULES_TEXT.keepBoth}", "{RULES_TEXT.more(Math.min(left, PAGE_ROWS))}"]);
  expect(buttonTexts("ui/build/EndorsementWording.tsx")).toEqual(["{RULES_TEXT.removeWording}", "{RULES_TEXT.saveWording}"]);
});

it("knows each answer of the decisions of the rules", () => {
  const source = sourceOf("ui/build/RulesReviewItem.tsx");
  const accepts = source.slice(source.indexOf("function acceptText"), source.indexOf("// children: the button of the details."));
  const keys = [...new Set([...accepts.matchAll(/RULES_TEXT\.(\w+)/g)].map(([, key]) => key!))];
  expect(keys).toContain("acceptRows");
  const wordsOf = (value: unknown): string[] => (typeof value === "string" ? [value] : Object.values(value as Record<string, string>));
  const answers = [...keys.flatMap((key) => wordsOf(RULES_TEXT[key as keyof typeof RULES_TEXT])), ...wordsOf(RULES_TEXT.actions), ...wordsOf(RULES_TEXT.numberActions), RULES_TEXT.leaveOut];
  expect(answers.filter((name) => !canAnswer(name, "item"))).toEqual([]);
  expect([RULES_TEXT.keep("A"), RULES_TEXT.keepBoth].filter((name) => !canAnswer(name, "pair"))).toEqual([]);
  const kinds = Object.keys(GROUP_TEXT.kinds) as (keyof typeof GROUP_TEXT.kinds)[];
  const groups = kinds.flatMap((kind) => Object.values(GROUP_TEXT.choices).flatMap((words) => [words(kind, 3, 3), words(kind, 2, 3)]));
  const canAdd = (name: string) => nextMove([{ kind: "group", key: "missing-question", text: "A", question: null, list: null, buttons: [{ name, index: 0, isOff: false, isToggle: false, isOpen: false }] }])?.adds === true;
  expect(kinds.filter((kind) => !KNOWN_GROUPS.includes(kind))).toEqual([]);
  expect(nextMove([{ kind: "group", key: "new-kind", text: "A", question: null, list: null, buttons: [{ name: "Build all", index: 0, isOff: false, isToggle: false, isOpen: false }] }])).toBeUndefined();
  expect([...new Set(groups)].filter((name) => !canAnswer(name, "group") && !canAdd(name))).toEqual([]);
  // This button starts a call again, so it is no answer.
  expect(canAnswer(GROUP_TEXT.askFactsAgain, "group")).toBe(false);
});

it("prints how many calls came from the saved replies, and marks them in run.json", async () => {
  const call = { id: "1", model: "@cf/zai-org/glm-5.3", startedAt: 0, endedAt: 1, usage: { promptTokens: 10, completionTokens: 5 } };
  const { own, saved } = deps(specCore(), { read: async () => readPage() } as unknown as Screen);
  const report = await runSteps([{ name: "read", run: async () => {} }], { ...own, calls: [{ ...call, isSaved: true }, { ...call, id: "2" }] });
  expect(reportText(report)).toContain("2 model calls, 1 of them from the saved replies and 1 from the model, 10 tokens in, 5 tokens out");
  expect(JSON.parse(saved.get("run.json")!).calls.map(({ isSaved }: { isSaved?: true }) => isSaved)).toEqual([true, undefined]);
});

it("takes a target that Assist found before the list of the environment", () => {
  const radio = (name: string, index: number, isOn = false) => ({ name, index, isOn });
  const list = { at: 4, name: "Insurer", values: ["1007", "1050"] };
  expect(nextMapping([{ name: "A", radios: [radio("Create from the source record", 1), radio("Pick another insurer", 2), radio("Use Synth Re (dev 1050)", 3)], list: null }])).toMatchObject({ toggle: 3 });
  expect(nextMapping([{ name: "A", radios: [radio("Create from the source record", 1, true), radio("Pick another insurer", 2)], list: null }])).toMatchObject({ toggle: 2 });
  expect(nextMapping([{ name: "A", radios: [radio("Pick another insurer", 2, true)], list }])).toMatchObject({ choose: { at: 4, value: "1007" } });
  expect(nextMapping([{ name: "Category", radios: [], list: null }])).toBeUndefined();
});

it("keeps a rating in the fake SchemeServe, and gives it to the reads of the import", async () => {
  const { api } = fakeCore();
  const body = { schemeId: 9, insurerId: 1007, riskGroupId: 5, recordType: "FirstPremium", tables: [] };
  await createRating(api, body);
  expect(await createRating(api, { ...body, riskGroupId: 0 })).toMatchObject({ ok: true });
  // The third one takes the place of the first one.
  await createRating(api, body);
  const list = await listRatings(api, 9);
  expect(list).toMatchObject({ ok: true, data: [{ insurerId: 1007, riskGroupId: null }, { insurerId: 1007, riskGroupId: 5, recordType: "FirstPremium" }] });
  expect(await listRatings(api, 8)).toMatchObject({ ok: true, data: [] });
  expect(await getRating(api, list.ok ? list.data[1]!.ratingId : 0)).toMatchObject({ ok: true, data: { ...body, isMainRiskGroup: false } });
});
