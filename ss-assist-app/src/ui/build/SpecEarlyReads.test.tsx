// @vitest-environment jsdom
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { deferred, json } from "../../../test/fake-fetch";
import { buildJobs, noHandOver } from "../../../test/build-hand-over";
import { SPEC, addQuestion, modelFailure, planReply, questionsReply, sectionReply, specAct, type ActBody } from "../../../test/spec-build";
import { DIVIDE_PART_CHARS } from "../../domain/build/spec-divide";
import { CALLS_IN_FLIGHT } from "../../domain/build/spec-schedule";
import { BuildPanel } from "./BuildPanel";
import { SPEC_BUILD_TEXT } from "./SpecBuild";
import { SPEC_PLAN_TEXT } from "./SpecPlan";
import { SPEC_READ_TEXT } from "./spec-read";

// The calls of a specification with no heading that run at the same time (slice 11 Task 35): the parts of the text, and the first calls that
// list questions beside the plan call. Synthetic values only.

configure({ asyncUtilTimeout: 4000 });
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const RULE = "Where we ask about a dog, ask it one time for each dog.";
const FILLER = "It also says why the fact is needed. ".repeat(30).trim();
const TEXT = `The owner gives a name. ${FILLER}\n\nEach dog needs a breed. ${FILLER}\n\nThe team knows this. ${RULE} ${FILLER}\n`;
const STARTS = [{ quote: "The owner gives a name", title: "Owner", asks: true }, { quote: "Each dog needs a breed", title: "Dogs", asks: true }, { quote: "The team knows this", title: "Team", asks: false }];
const divided = (starts: object[] = STARTS, general: string[] = []) => json(200, { starts, general, model: "synth-model", durationMs: 1000, issues: [] });
const planOf = (pages: string[], notUsed: string[] = []) => () => planReply({ pages: [{ title: "Kennel", sectionIds: pages }], notUsed: notUsed.map((sectionId) => ({ sectionId, reason: "It asks nothing." })), needs: Object.fromEntries(pages.map((id) => [id, []])) });
const listed = (quote: string, text: string) => ({ quote, text, type: "text", options: [], optionsQuote: "", required: "not said", requiredQuote: "", conditionQuote: "", conditionQuestion: "", conditionAnswers: [], placeQuote: "" });
const NAMES: Record<string, string> = { Owner: "OwnerName", Dogs: "Breed" };
const section = ({ section: { title } }: ActBody) => sectionReply({ operations: NAMES[title] === undefined ? [] : [addQuestion("PageKennel", NAMES[title]!)], notBuilt: NAMES[title] === undefined ? "Nothing to ask." : null });

const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const status = () => screen.getByRole("status", { name: SPEC_BUILD_TEXT.statusLabel }).textContent ?? "";
const titlesOf = (api: ReturnType<typeof specAct>, task: "build-checklist" | "build-page") => api.bodies(task).map((body) => body.section.title);
const load = (text: string) => fireEvent.change(screen.getByLabelText("Source specification"), { target: { files: [new File([text], "synth.txt")] } });

async function make(api: ReturnType<typeof specAct>, text = TEXT) {
  const ended = vi.fn();
  render(<BuildPanel handOver={noHandOver()} jobs={buildJobs(api.fetch)} onSessionEnded={ended} />);
  load(text);
  fireEvent.click(await screen.findByRole("button", { name: SPEC_PLAN_TEXT.make }));
  return ended;
}
const confirm = async () => fireEvent.click(await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm }));
const finished = () => waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.done));

describe("the first calls that list questions", () => {
  it("run beside the plan call, for each section that asks or can ask", async () => {
    const plan = deferred<Response>();
    const api = specAct({ divide: () => divided([STARTS[0]!, { quote: "Each dog needs a breed", title: "Dogs" }, STARTS[2]!]), plan: () => plan.promise, section });
    await make(api);
    await waitFor(() => expect(titlesOf(api, "build-checklist")).toEqual(["Owner", "Dogs"]));
    expect(status()).toContain(SPEC_BUILD_TEXT.planning);
    await waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.reading(2, 2)));
    await act(async () => plan.resolve(planOf(["section-1", "section-2", "section-3"])()));
    await confirm();
    await finished();
    // The plan put a section on a page that said that it asks nothing, so it gets its call now. No other call is made again.
    expect(titlesOf(api, "build-checklist")).toEqual(["Owner", "Dogs", "Team"]);
  });

  it("go on after the plan, and the build waits for them without a second call", async () => {
    const list = deferred<Response>();
    const api = specAct({ divide: () => divided(), plan: planOf(["section-1", "section-2"], ["section-3"]), section, list: (body) => (body.section.title === "Dogs" ? list.promise : questionsReply([])) });
    await make(api);
    await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm });
    expect(screen.getByText(SPEC_PLAN_TEXT.readNow(1, 2))).toBeTruthy();
    await confirm();
    await waitFor(() => expect(titlesOf(api, "build-page")).toEqual(["Owner", "Dogs"]));
    await waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.reading(0, 1)));
    expect(api.bodies("build-correct")).toEqual([]);
    await act(async () => list.resolve(questionsReply([listed("Each dog needs a breed", "Postcode of each dog")])));
    await waitFor(() => expect(api.bodies("build-correct")).toHaveLength(1));
    expect(titlesOf(api, "build-checklist")).toEqual(["Owner", "Dogs"]);
  });

  it("show the questions of a section that the plan leaves out", async () => {
    const api = specAct({ divide: () => divided(), plan: planOf(["section-1"], ["section-2", "section-3"]), section, list: (body) => questionsReply(body.section.title === "Dogs" ? [listed("Each dog needs a breed", "Breed of each dog")] : []) });
    await make(api);
    await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm });
    await waitFor(() => expect(screen.getByText(SPEC_PLAN_TEXT.leftOutAsks(1))).toBeTruthy());
    const items = within(screen.getByRole("list", { name: SPEC_PLAN_TEXT.leftOutTitle })).getAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual([SPEC_PLAN_TEXT.leftOutItem("Dogs", ["Breed of each dog"])]);
    await confirm();
    await finished();
    expect(screen.getByText(SPEC_PLAN_TEXT.leftOutAsks(1))).toBeTruthy();
  });

  it("say that a section on no page asks for something also when the call failed", async () => {
    await make(specAct({ divide: () => divided(), plan: planOf(["section-1"], ["section-2", "section-3"]), section, list: () => modelFailure() }));
    expect(await screen.findByText(SPEC_PLAN_TEXT.leftOutItem("Dogs", null))).toBeTruthy();
  });

  it("stop with the plan call, and the next plan makes only the calls that are left", async () => {
    let isHeld = true;
    const api = specAct({ divide: () => divided(), plan: () => (isHeld ? deferred<Response>().promise : planOf(["section-1", "section-2"], ["section-3"])()), section, list: (body) => (isHeld && body.section.title === "Dogs" ? deferred<Response>().promise : questionsReply([])) });
    await make(api);
    await waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.reading(1, 2)));
    fireEvent.click(button(SPEC_BUILD_TEXT.stop));
    expect(api.calls.at(-1)!.init.signal!.aborted).toBe(true);
    isHeld = false;
    fireEvent.click(button(SPEC_PLAN_TEXT.make));
    await confirm();
    await finished();
    expect(titlesOf(api, "build-checklist")).toEqual(["Owner", "Dogs", "Dogs"]);
    expect(api.bodies("build-sections")).toHaveLength(1);
  });

  it("stop when the person loads another file", async () => {
    const api = specAct({ divide: () => divided(), plan: planOf(["section-1", "section-2"], ["section-3"]), section, list: () => deferred<Response>().promise });
    await make(api);
    await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm });
    load(SPEC);
    await screen.findByText(/^4 sections,/);
    const lists = api.calls.filter(({ init }) => String(init.body).includes('"build-checklist"'));
    expect(lists.map(({ init }) => init.signal!.aborted)).toEqual([true, true]);
  });

  it("end the session one time", async () => {
    const ended = await make(specAct({ divide: () => divided(), plan: () => deferred<Response>().promise, list: () => json(401, { error: "session-ended" }) }));
    await waitFor(() => expect(ended).toHaveBeenCalled());
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it("keep the limit of the calls with the plan call and with the sections", async () => {
    const many = Array.from({ length: 12 }, (_, index) => ({ quote: `Subject ${index} asks`, title: `Subject ${index}`, asks: true }));
    const text = many.map(({ quote }) => `${quote} for one fact. ${"It says why. ".repeat(15)}`).join("\n\n");
    let [atWork, most] = [0, 0];
    const counted = (answer: (body: ActBody) => Response) => async (body: ActBody) => {
      most = Math.max(most, (atWork += 1));
      await new Promise((done) => setTimeout(done, 3));
      atWork -= 1;
      return answer(body);
    };
    const api = specAct({ divide: () => divided(many), plan: counted(planOf(many.map((_, index) => `section-${index + 1}`))), section: counted(section), list: counted(() => questionsReply([])) });
    await make(api, text);
    await confirm();
    await finished();
    expect(most).toBe(CALLS_IN_FLIGHT);
    expect(new Set(titlesOf(api, "build-checklist")).size).toBe(12);
    expect(api.bodies("build-checklist")).toHaveLength(12);
  });
});

describe("the general sentences", () => {
  it("go to each call, but not to the section that has them, and the person sees them", async () => {
    const api = specAct({
      divide: () => divided(STARTS, ["ask it one time for each dog", "This is not in the text"]),
      plan: planOf(["section-1", "section-3"], ["section-2"]),
      section,
      list: (body) => questionsReply(body.section.title === "Owner" ? [listed("The owner gives a name", "Postcode and name")] : []),
    });
    await make(api);
    await confirm();
    await finished();
    expect(api.bodies("build-plan")[0]!.general).toEqual([RULE]);
    const general = (task: "build-page" | "build-checklist") => Object.fromEntries(api.bodies(task).map((body) => [body.section.title, body.general]));
    expect(general("build-page")).toEqual({ Owner: [RULE], Team: undefined });
    expect(general("build-checklist")).toEqual({ Owner: [RULE], Dogs: [RULE], Team: undefined });
    expect(api.bodies("build-correct")[0]!.general).toEqual([RULE]);
    const list = screen.getByRole("list", { name: SPEC_PLAN_TEXT.general });
    expect(within(list).getAllByRole("listitem").map((item) => item.textContent)).toEqual([RULE]);
    expect(screen.getByText(SPEC_PLAN_TEXT.generalNotUsed(1))).toBeTruthy();
  });
});

describe("a long text", () => {
  const LONG = Array.from({ length: 30 }, (_, index) => `Subject ${index} asks for one fact. ${"It also says why the fact is needed. ".repeat(20).trim()}`).join("\n\n");
  const startsIn = (text: string) => [...text.matchAll(/Subject (\d+) asks/g)].map((found) => ({ quote: found[0], title: `Title ${found[1]}`, asks: false }));
  const all = ({ sections }: ActBody) => planReply({ pages: [{ title: "Kennel", sectionIds: sections.map(({ id }) => id) }], notUsed: [] });

  it("goes to the model in parts at the same time, and gives one list of sections", async () => {
    const held: { body: ActBody; answer: ReturnType<typeof deferred<Response>> }[] = [];
    const api = specAct({ divide: (body) => (held.push({ body, answer: deferred<Response>() }), held.at(-1)!.answer.promise), plan: all });
    await make(api, LONG);
    const count = Math.ceil(LONG.length / DIVIDE_PART_CHARS);
    await waitFor(() => expect(held).toHaveLength(count));
    expect(held.map(({ body }) => body.part)).toEqual(held.map((_, index) => ({ n: index + 1, of: count })));
    for (const { body, answer } of [...held].reverse()) await act(async () => answer.resolve(divided(startsIn(String(body.text)))));
    await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm });
    expect(api.bodies("build-plan")[0]!.sections.map(({ title }) => title)).toEqual(Array.from({ length: 30 }, (_, index) => `Title ${index}`));
  });

  it("says which part of the text failed, and a new plan makes only that call again", async () => {
    let isDown = true;
    const api = specAct({ divide: (body) => (isDown && (body.part as { n: number }).n === 2 ? modelFailure(3046) : divided(startsIn(String(body.text)))), plan: all });
    await make(api, LONG);
    const note = await screen.findByText(/did not find the subjects in 1 part of the text/);
    expect(note.textContent).toContain("3046");
    const calls = api.bodies("build-sections").length;
    isDown = false;
    fireEvent.click(await screen.findByRole("button", { name: SPEC_PLAN_TEXT.again }));
    await waitFor(() => expect(api.bodies("build-plan")).toHaveLength(2));
    expect(api.bodies("build-sections")).toHaveLength(calls + 1);
    expect(api.bodies("build-plan")[1]!.sections).toHaveLength(30);
    expect(screen.getByText(SPEC_READ_TEXT.byModel(0))).toBeTruthy();
  });
});
