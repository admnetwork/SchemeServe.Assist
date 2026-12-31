// @vitest-environment jsdom
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { deferred, json } from "../../../test/fake-fetch";
import { buildJobs } from "../../../test/build-hand-over";
import { addQuestion, modelFailure, planReply, questionsReply, sectionReply, specAct, type ActBody } from "../../../test/spec-build";
import { buildIds } from "../../domain/build/built-bundle";
import { BuildPanel } from "./BuildPanel";
import { CORRECTION_TEXT } from "./SpecCorrection";
import { SPEC_BUILD_TEXT } from "./SpecBuild";
import { SPEC_PLAN_TEXT } from "./SpecPlan";

// The calls that read the questions in the text of a specification (slice 11 Task 35, Part B), with a fake of the act route. Synthetic
// values only.

configure({ asyncUtilTimeout: 4000 });
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

const [OWNER, DOGS, RULES] = ["1. Owner", "2. Dogs", "3. Referral"];
const TEXT = `${OWNER}\nWe ask the name of the owner.\n${DOGS}\nWe must have the breed of each dog.\n${RULES}\nRefer a kennel over 20 dogs.\n`;
const PLAN = { pages: [{ title: "Client Details", sectionIds: ["section-1", "section-2"] }], notUsed: [{ sectionId: "section-3", reason: "A rule." }], needs: { "section-1": [], "section-2": [] } };
const REPLIES: Record<string, object> = {
  [OWNER!]: { operations: [addQuestion("Page1", "OwnerName", { text: "Name of the owner" })], notBuilt: null },
  [DOGS!]: { operations: [addQuestion("Page1", "Vet", { text: "Is there a vet?" })], notBuilt: null },
};
const listed = (quote: string, text: string) => ({ quote, text, type: "text", options: [], optionsQuote: "", required: "not said", requiredQuote: "", conditionQuote: "", conditionQuestion: "", conditionAnswers: [], placeQuote: "" });
const LISTS: Record<string, object[]> = {
  [OWNER!]: [listed("We ask the name of the owner", "Name of the owner")],
  [DOGS!]: [listed("We must have the breed of each dog", "Breed of the dog"), listed("We ask the colour", "Colour of the dog")],
};
const list = (body: ActBody) => questionsReply(LISTS[body.section.title]);
const section = (body: ActBody) => sectionReply(REPLIES[body.section.title]);

const status = () => screen.getByRole("status", { name: SPEC_BUILD_TEXT.statusLabel }).textContent ?? "";
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const finished = () => waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.done));
const textsOf = (name: string) => within(screen.getByRole("list", { name })).getAllByRole("listitem").map((item) => item.textContent);

async function toPlan(api: ReturnType<typeof specAct>) {
  const ended = vi.fn();
  render(<BuildPanel handOver={{ environment: "dev", ids: buildIds(), off: false, schemeOf: () => undefined, onImport: () => undefined, download: () => undefined }} jobs={buildJobs(api.fetch)} onSessionEnded={ended} />);
  fireEvent.change(screen.getByLabelText("Source specification"), { target: { files: [new File([TEXT], "synth.txt")] } });
  fireEvent.click(await screen.findByRole("button", { name: SPEC_PLAN_TEXT.make }));
  await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm });
  return ended;
}

it("reads the text of each section on a page, and shows a missing question with its words and each refused question", async () => {
  const api = specAct({ plan: () => planReply(PLAN), section, list });
  await toPlan(api);
  expect(screen.getByText(SPEC_PLAN_TEXT.readCalls(2))).toBeTruthy();
  press(SPEC_PLAN_TEXT.confirm);
  await finished();
  expect(api.bodies("build-checklist").map((body) => body.section.title)).toEqual([OWNER, DOGS]);
  expect(Object.keys(api.bodies("build-checklist")[0]!).sort()).toEqual(["known", "section", "task"]);
  expect(textsOf(CORRECTION_TEXT.open).join()).toContain('Its words in the specification: "We must have the breed of each dog".');
  expect(textsOf(CORRECTION_TEXT.refusedList)).toEqual([`"Colour of the dog": its words are not in the text. Section "${DOGS}".`]);
  expect(screen.getByText(CORRECTION_TEXT.refused(1, 0))).toBeTruthy();
  // The question about the vet is not in the list of the model, so it is a doubt and not a fault.
  expect(textsOf(CORRECTION_TEXT.unsure).join()).toContain("Is there a vet?");
});

it("runs the calls beside the sections, says how far they are, and starts the correction after the last one", async () => {
  const held = new Map<string, ReturnType<typeof deferred<Response>>>();
  const wait = (name: string) => {
    held.set(name, deferred<Response>());
    return held.get(name)!.promise;
  };
  const api = specAct({ plan: () => planReply(PLAN), section: (body) => wait(`build ${body.section.title}`), list: (body) => wait(`read ${body.section.title}`) });
  await toPlan(api);
  press(SPEC_PLAN_TEXT.confirm);
  await waitFor(() => expect([...held.keys()]).toEqual([`build ${OWNER}`, `build ${DOGS}`, `read ${OWNER}`, `read ${DOGS}`]));
  await waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.reading(0, 2)));
  for (const title of [OWNER!, DOGS!]) await act(async () => held.get(`build ${title}`)!.resolve(sectionReply(REPLIES[title])));
  await waitFor(() => expect(held.size).toBe(4));
  await act(async () => held.get(`read ${OWNER}`)!.resolve(questionsReply([])));
  await waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.reading(1, 2)));
  expect(api.bodies("build-correct")).toEqual([]);
  await act(async () => held.get(`read ${DOGS}`)!.resolve(questionsReply(LISTS[DOGS!])));
  await finished();
  expect(api.bodies("build-correct").length).toBeGreaterThan(0);
});

it("keeps the build when a call fails, says it, and reads the text again on request", async () => {
  let isDown = true;
  const api = specAct({ plan: () => planReply(PLAN), section, list: (body) => (isDown && body.section.title === DOGS ? modelFailure() : list(body)) });
  await toPlan(api);
  press(SPEC_PLAN_TEXT.confirm);
  await finished();
  expect(textsOf(CORRECTION_TEXT.unchecked)).toContain(`Assist did not check the text of "${DOGS}". The model call failed.`);
  isDown = false;
  press(CORRECTION_TEXT.readAgain);
  await waitFor(() => expect(screen.queryByRole("button", { name: CORRECTION_TEXT.readAgain })).toBeNull());
  await finished();
  expect(api.bodies("build-checklist")).toHaveLength(3);
  expect(api.bodies("build-page")).toHaveLength(2);
  expect(textsOf(CORRECTION_TEXT.open).join()).toContain("Breed of the dog");
});

it("makes one more try of a call that gave no sign", async () => {
  let tries = 0;
  const api = specAct({ plan: () => planReply(PLAN), section, list: (body) => (body.section.title === DOGS && (tries += 1) === 1 ? json(502, { error: "failed", message: "No sign.", silent: true }) : list(body)) });
  await toPlan(api);
  press(SPEC_PLAN_TEXT.confirm);
  await finished();
  expect(tries).toBe(2);
  expect(screen.queryByRole("button", { name: CORRECTION_TEXT.readAgain })).toBeNull();
});

it("goes on after a stop with the calls that are left only", async () => {
  let isHeld = true;
  const api = specAct({ plan: () => planReply(PLAN), section, list: (body) => (isHeld && body.section.title === DOGS ? deferred<Response>().promise : list(body)) });
  await toPlan(api);
  press(SPEC_PLAN_TEXT.confirm);
  await waitFor(() => expect(status()).toContain("1 section of 2 complete"));
  await waitFor(() => expect(status()).not.toContain("Assist builds the sections"));
  press(SPEC_BUILD_TEXT.stopBuild);
  await waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.stoppedByPerson));
  isHeld = false;
  press(SPEC_BUILD_TEXT.goOn);
  await finished();
  expect(api.bodies("build-page")).toHaveLength(2);
  expect(api.bodies("build-checklist").map((body) => body.section.title)).toEqual([OWNER, DOGS, DOGS]);
});

it("uses what the model read before a stop of the second reading", async () => {
  let mode: "fail" | "hold" = "fail";
  const api = specAct({ plan: () => planReply(PLAN), section, list: (body) => (mode === "fail" ? modelFailure() : body.section.title === OWNER ? deferred<Response>().promise : list(body)) });
  await toPlan(api);
  press(SPEC_PLAN_TEXT.confirm);
  await finished();
  mode = "hold";
  press(CORRECTION_TEXT.readAgain);
  await waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.reading(1, 2)));
  press(SPEC_BUILD_TEXT.stopBuild);
  await waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.stoppedByPerson));
  mode = "fail";
  // The text of the first section fails again. The questions of the second section are there since before the stop.
  press(CORRECTION_TEXT.readAgain);
  await finished();
  expect(textsOf(CORRECTION_TEXT.open).join()).toContain("Breed of the dog");
});

it("says that Assist refused each question, and not that there is none", async () => {
  const api = specAct({ plan: () => planReply(PLAN), section, list: () => questionsReply([listed("We ask the colour", "Colour of the dog")]) });
  await toPlan(api);
  press(SPEC_PLAN_TEXT.confirm);
  await finished();
  expect(textsOf(CORRECTION_TEXT.unchecked).join()).toContain(`Assist refused each question that the model read in the text of "${DOGS}".`);
  expect(textsOf(CORRECTION_TEXT.unchecked).join()).not.toContain("found no question");
});

it("ends the run at the end of the session", async () => {
  const api = specAct({ plan: () => planReply(PLAN), section, list: () => json(401, { error: "session-ended" }) });
  const ended = await toPlan(api);
  press(SPEC_PLAN_TEXT.confirm);
  await waitFor(() => expect(ended).toHaveBeenCalledTimes(1));
  expect(api.bodies("build-correct")).toEqual([]);
});

it("runs beside sections that build one after the other", async () => {
  const { needs: _needs, ...plan } = PLAN;
  let [atWork, most] = [0, 0];
  const counted = async (body: ActBody) => {
    atWork += 1;
    most = Math.max(most, atWork);
    await new Promise((done) => setTimeout(done, 5));
    atWork -= 1;
    return section(body);
  };
  const api = specAct({ plan: () => planReply(plan), section: counted, list });
  await toPlan(api);
  press(SPEC_PLAN_TEXT.confirm);
  await finished();
  expect(most).toBe(1);
  expect(api.bodies("build-checklist")).toHaveLength(2);
});

it("makes no more of these calls after three that fail in a row, and still builds each section", async () => {
  const titles = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `${n}. Part ${n}`);
  const api = specAct({
    plan: () => planReply({ pages: [{ title: "All", sectionIds: titles.map((_, index) => `section-${index + 1}`) }], notUsed: [], needs: Object.fromEntries(titles.map((_, index) => [`section-${index + 1}`, []])) }),
    section: (body) => sectionReply({ operations: [], notBuilt: `No question in ${body.section.title}.` }),
    list: () => modelFailure(),
  });
  render(<BuildPanel handOver={{ environment: "dev", ids: buildIds(), off: false, schemeOf: () => undefined, onImport: () => undefined, download: () => undefined }} jobs={buildJobs(api.fetch)} onSessionEnded={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Source specification"), { target: { files: [new File([titles.map((title) => `${title}\nAsk it.\n`).join("")], "synth.txt")] } });
  fireEvent.click(await screen.findByRole("button", { name: SPEC_PLAN_TEXT.make }));
  fireEvent.click(await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm }));
  await finished();
  expect(api.bodies("build-page")).toHaveLength(8);
  expect(api.bodies("build-checklist").length).toBeLessThan(8);
  expect(textsOf(CORRECTION_TEXT.unchecked)).toHaveLength(8);
  // The run went on to its end, so no text says that it stopped.
  expect(textsOf(CORRECTION_TEXT.unchecked).join()).not.toContain("the run stopped");
});
