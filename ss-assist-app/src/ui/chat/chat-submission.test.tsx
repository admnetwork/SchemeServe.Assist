// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callOf, done, reply, say, storedChoice, turnChatOn } from "../../../test/chat-page";
import { fakeAccessToken, fakeFetch, json, type FakeFetch } from "../../../test/fake-fetch";
import { question, setWithPages } from "../../../test/question-set-builder";
import type { ChatTurnMessage } from "../../domain/chat/request";
import type { ChatEvent } from "../../domain/chat/stream";
import { CLEAN_TEXT } from "../../jobs/submission/clean-rule";
import { App } from "../App";
import { pressGuard } from "../privacy/FindPersonal";

// The mapping of a submission and the quote form from the chat in the whole app (slice 13 Task 17). All texts are made up.
vi.setConfig({ testTimeout: 20_000 });

const CHAT_URL = "/apps/assist/api/chat";
const ACT_URL = "/apps/assist/api/act";
const REQUEST_ID = "0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e01";
const TEXT = "Roof: thatch\nProposer: Quillet Exampleton";
const MAP_BUTTON = "Map it with the model: the text goes as it is";
const SCHEME = { schemeId: 40055, name: "Synthetic cargo", description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, insurers: [] };
const page = (items: unknown[]) => ({ skip: 0, size: 100, sortBy: null, sortDirection: 0, totalItemCount: items.length, items });
const SET = { ...setWithPages([{ ...question("RoofType"), required: true, text: "What is the roof made of?" }]), schemeId: 40055, questionSetId: 9 };

type Over = { set?: unknown; initialise?: () => Response | Promise<Response> };

function server(replies: ChatEvent[][], act?: (task: string) => Response | Promise<Response>, over: Over = {}) {
  let n = 0;
  return fakeFetch((url, init) => {
    const path = new URL(url, "https://assist.invalid").pathname;
    if (path === "/apps/assist/api/session") return json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 });
    if (path === "/users/self") return json(200, { firstname: "Test", surname: "Person" });
    if (path === "/schemes/") return json(200, page([SCHEME]));
    if (path === "/schemes/40055") return json(200, SCHEME);
    if (path === "/datalookups/" || path === "/clients/") return json(200, page([]));
    if (/^\/questionsets\/(?:9|scheme\/40055\/(?:saved|published))$/.test(path)) return json(200, over.set ?? SET);
    if (path === "/quote/schemes/40055:initialise" && over.initialise) return over.initialise();
    if (path === "/quote/schemes/40055:initialise")
      return json(200, { requestId: REQUEST_ID, schemeId: 40055, questionSetId: 9, answers: [{ questionName: "RoofType", value: "" }], quoteType: "First Premium", quoteStage: "Quote" });
    if (path.endsWith(":validate-all")) {
      const { answers } = JSON.parse(String(init.body)) as { answers: { value: string }[] };
      const isValid = answers.some(({ value }) => value !== "");
      return json(200, { requestId: REQUEST_ID, schemeId: 40055, questionSetId: 9, status: isValid ? "Valid" : "Invalid", pages: {}, questions: { RoofType: { isVisible: true, isValid, ...(isValid ? {} : { validationError: "Required" }) } } });
    }
    if (path === ACT_URL) return act?.((JSON.parse(String(init.body)) as { task: string }).task) ?? json(502, { error: "unavailable", message: "x" });
    if (path === CHAT_URL) {
      const next = replies[n];
      n += 1;
      return next === undefined ? reply(say(`Made-up reply ${n}.`), done()) : reply(...next);
    }
    return json(404, { error: "not_found" });
  });
}

const mapping = (task: string) =>
  task === "extract-facts"
    ? json(200, { facts: [{ id: "fact-1", topic: "roof", label: "Roof", value: "thatch", source: "submission", quote: "Roof: thatch" }], dropped: [], model: "synthetic", durationMs: 5, issues: [] })
    : json(200, { dispositions: [{ factId: "fact-1", state: "mapped", destination: { kind: "question", name: "RoofType" }, value: "thatch" }], dropped: [], pageIds: ["Page1"], model: "synthetic", durationMs: 5, issues: [] });

const panel = () => within(screen.getByRole("region", { name: "Proposal" }));
const button = (name: string | RegExp) => screen.queryByRole("button", { name }) as HTMLButtonElement | null;
const composer = () => screen.getByLabelText("Message to Assist") as HTMLTextAreaElement;
const ask = (id: string, name: string, args: unknown = {}): ChatEvent[] => [done(callOf(id, name, args))];
const callsTo = (api: FakeFetch, part: string) => api.calls.filter(({ url }) => url.includes(part));
const messages = (api: FakeFetch) => (JSON.parse(String(callsTo(api, CHAT_URL).at(-1)?.init.body)) as { messages: ChatTurnMessage[] }).messages;
const resultOf = (api: FakeFetch, id: string) => messages(api).find((message) => message.role === "tool" && message.callId === id)?.content ?? "";
const settle = (ms = 400) => act(async () => new Promise<void>((resolve) => setTimeout(resolve, ms)));

async function send(text: string) {
  fireEvent.change(composer(), { target: { value: text } });
  fireEvent.keyDown(composer(), { key: "Enter" });
  await waitFor(() => expect(button("Stop")).not.toBeNull());
  await waitFor(() => expect(button("Stop")).toBeNull(), { timeout: 8_000 });
}

async function start(api: FakeFetch) {
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  fireEvent.click(button("Open or find")!);
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(button("Find")!);
  fireEvent.click(await screen.findByRole("button", { name: "Open Synthetic cargo, id 40055" }));
  await panel().findByRole("heading", { name: /Open Synthetic cargo/ });
}

async function addByHand() {
  fireEvent.click(button("Add a submission")!);
  fireEvent.click(await panel().findByLabelText("Answer the required questions by hand"));
  fireEvent.change(panel().getByLabelText("Submission file"), { target: { files: [new File([TEXT], "made-up.md", { type: "text/markdown" })] } });
  await panel().findByRole("group", { name: "D1 RoofType" });
  await waitFor(() => expect(screen.getByRole("status", { name: "Validation check" }).textContent).toContain("Invalid"));
}

let off = () => {};
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("ss-assist.chat-data", storedChoice("real"));
  off = turnChatOn();
});
afterEach(() => {
  cleanup();
  off();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

describe("the mapping from the chat", () => {
  it("starts the mapping of the page, gives the counts only, and waits for Check now", async () => {
    const api = server([ask("c1", "map_submission"), [say("It runs."), done()], ask("c2", "map_submission"), [say("One fact."), done()]], mapping);
    await start(api);
    await addByHand();
    const checks = callsTo(api, ":validate-all").length;
    await send("Map this submission with the model");
    await panel().findByRole("group", { name: "Summary" }, { timeout: 5_000 });
    await settle();
    expect(callsTo(api, ACT_URL).length).toBeGreaterThanOrEqual(2);
    expect(callsTo(api, ":validate-all")).toHaveLength(checks);
    expect(panel().getByText("The chat started this, so the check waits for you. Press the button to run it.")).toBeTruthy();
    await send("How did it go?");
    expect(resultOf(api, "c2")).toContain('"mapped":1');
    expect(messages(api).map(({ content }) => content).join("\n")).not.toMatch(/thatch|Exampleton/);
    fireEvent.click(panel().getByRole("button", { name: /^Check now/ }));
    await waitFor(() => expect(callsTo(api, ":validate-all")).toHaveLength(checks + 1));
    // No text of the submission goes to storage, the session log, or a usage event.
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }])).not.toMatch(/thatch|Exampleton|made-up\.md/);
    expect(callsTo(api, "/usage").map(({ init }) => String(init.body)).join("\n")).not.toMatch(/thatch|Exampleton|made-up\.md/);
  });

  it("runs no model task on the submission when the person asked for something else", async () => {
    const api = server([ask("c1", "map_submission")], mapping);
    await start(api);
    await addByHand();
    await send("What is the name of the scheme?");
    await settle();
    expect(callsTo(api, ACT_URL)).toEqual([]);
    expect(resultOf(api, "c1")).toContain(MAP_BUTTON);
  });

  it("opens the clean copy with Hide personal data, and maps nothing", async () => {
    localStorage.setItem("ss-assist.chat-data", storedChoice("hide"));
    const api = server([ask("c1", "map_submission")], mapping);
    await start(api);
    await addByHand();
    await send("Map this submission with the model");
    expect(resultOf(api, "c1")).toContain('"stage":"cleaning"');
    expect(resultOf(api, "c1")).not.toContain("Exampleton");
    expect(panel().getByText(CLEAN_TEXT.lead)).toBeTruthy();
    expect(panel().getByRole("button", { name: "Send the original text and find" })).toBeTruthy();
    expect(panel().queryByRole("button", { name: MAP_BUTTON })).toBeNull();
    await settle();
    expect(callsTo(api, ACT_URL)).toEqual([]);
  });

  it("does not start over the answers of the person, and the button says why", async () => {
    const api = server([ask("c1", "map_submission")], mapping);
    await start(api);
    await addByHand();
    fireEvent.change(within(panel().getByRole("group", { name: "D1 RoofType" })).getByRole("textbox"), { target: { value: "Slate" } });
    await send("Map this submission with the model");
    expect(resultOf(api, "c1")).toContain("The person gave answers by hand. A mapping would remove them.");
    expect(callsTo(api, ACT_URL)).toEqual([]);
    expect((panel().getByRole("button", { name: MAP_BUTTON }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("says at the drop that the text goes to the model as it is, and not for answers by hand", async () => {
    await start(server([]));
    fireEvent.click(button("Add a submission")!);
    const note = "The model gets the text as it is. Assist hides no personal data in it.";
    expect(await panel().findByText(note)).toBeTruthy();
    fireEvent.click(panel().getByLabelText("Answer the required questions by hand"));
    expect(panel().queryByText(note)).toBeNull();
  });
});

describe("the quote form from the chat", () => {
  it("opens the form with no check, and a typed yes writes nothing", async () => {
    const api = server([ask("c1", "propose_quote"), [say("Answer the questions."), done()], ask("c2", "propose_quote"), [say("The proposal is open."), done()], [say("Press Confirm."), done()]]);
    await start(api);
    await send("I want a new quote");
    const decision = within(await panel().findByRole("group", { name: "D1 RoofType" }));
    await settle();
    expect(callsTo(api, ":validate-all")).toEqual([]);
    fireEvent.change(decision.getByRole("textbox"), { target: { value: "Slate" } });
    await settle(1200);
    expect(callsTo(api, ":validate-all")).toEqual([]);
    fireEvent.click(panel().getByRole("button", { name: /^Check now/ }));
    await panel().findByRole("button", { name: /^Confirm/ });
    await send("Is it ready?");
    expect(resultOf(api, "c2")).toContain('"proposal":true');
    // The check waits only until the person presses the button.
    expect(resultOf(api, "c1")).toContain("The chat started this load, so no validation check runs");
    expect(resultOf(api, "c2")).not.toContain("The chat started this load");
    expect(resultOf(api, "c2")).not.toContain("Slate");
    const turns = callsTo(api, CHAT_URL).length;
    await send("yes");
    // One request: the page has a proposal, so the reply of the model needs no correction.
    expect(callsTo(api, CHAT_URL)).toHaveLength(turns + 1);
    expect(api.calls.filter(({ url, init }) => init.method === "POST" && new URL(url, "https://assist.invalid").pathname === "/quote/")).toEqual([]);
  });

  it("opens no form when the person asked for something else", async () => {
    const api = server([ask("c1", "propose_quote")]);
    await start(api);
    await send("What is the name of the scheme?");
    await settle();
    expect(callsTo(api, ":initialise")).toEqual([]);
    expect(resultOf(api, "c1")).toContain("did not ask for a quote");
  });

  it("keeps the submission that is open, and says what is open in it", async () => {
    const api = server([ask("c1", "propose_quote")]);
    await start(api);
    await addByHand();
    await send("Make the quote");
    expect(resultOf(api, "c1")).toContain('"openDecisions":1');
    expect(resultOf(api, "c1")).toContain("A check runs by itself after a change");
    expect(resultOf(api, "c1")).not.toContain("The chat started this load");
    expect(callsTo(api, ":initialise")).toHaveLength(1);
    expect(panel().getByRole("button", { name: "Remove the submission" })).toBeTruthy();
  });
});

// Slice 13 Task 20. The answers of a form are known values, as the answers of an open case are.
describe("an open form with Hide personal data", () => {
  const PEOPLE = { ...setWithPages([{ ...question("DirectorFullName"), required: true, text: "Who is the director?" }]), schemeId: 40055, questionSetId: 9 };
  const defaults = () => json(200, { requestId: REQUEST_ID, schemeId: 40055, questionSetId: 9, answers: [], quoteType: "First Premium", quoteStage: "Quote" });
  const sent = (api: FakeFetch) => callsTo(api, CHAT_URL).map(({ init }) => String(init.body));
  const log = () => screen.getByRole("log", { name: "Messages" }).textContent;
  const director = async () => within(await panel().findByRole("group", { name: "D1 DirectorFullName" })).getByRole("textbox");
  const type = async (value: string) => fireEvent.change(await director(), { target: { value } });
  const PRIVATE = /priya|exampleton/i;
  const drop = () => {
    fireEvent.click(button("Add a submission")!);
    fireEvent.click(panel().getByLabelText("Answer the required questions by hand"));
    fireEvent.change(panel().getByLabelText("Submission file"), { target: { files: [new File([TEXT], "made-up.md", { type: "text/markdown" })] } });
  };
  beforeEach(() => localStorage.setItem("ss-assist.chat-data", storedChoice("hide")));

  it("hides an answer that the person gave by hand, also after the form closes", async () => {
    const api = server([], undefined, { set: PEOPLE, initialise: defaults });
    await start(api);
    drop();
    // The value at the send counts, and not each part of it that the person typed.
    await type("Priya Exa");
    await type("Priya Exampleton");
    await send("Is Priya Exampleton the Exa director?");
    expect(sent(api)[0]).toContain("Is [Contact name 1] the Exa director?");
    await type("Odette Sampleby");
    fireEvent.click(panel().getByRole("button", { name: "Remove the submission" }));
    await send("Compare Priya Exampleton with Odette Sampleby.");
    expect(sent(api)).toHaveLength(2);
    expect(sent(api)[1]).toContain("Compare [Contact name 1] with [Contact name 2].");
    expect(sent(api).join()).not.toMatch(/exampleton|sampleby/i);
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }])).not.toMatch(/exampleton|sampleby/i);
    expect(callsTo(api, "/usage").map(({ init }) => String(init.body)).join()).not.toMatch(/exampleton|sampleby/i);
  });

  it("hides an answer of a quote form, and puts it in no address of a request", async () => {
    const api = server([ask("c1", "propose_quote"), [say("Answer the questions."), done()], ask("c2", "find_scheme", { text: "Exampleton" })], undefined, { set: PEOPLE, initialise: defaults });
    await start(api);
    await send("I want a new quote");
    await type("Priya Exampleton");
    await send("Is there a scheme for Priya Exampleton?");
    expect(sent(api).join()).not.toMatch(PRIVATE);
    expect(sent(api).at(-1)).toContain("[Contact name 1]");
    expect(callsTo(api, "/schemes/?").map(({ url }) => decodeURIComponent(url)).join()).not.toMatch(PRIVATE);
  });

  it("hides each answer of a mapped submission, also the second of two facts that conflict", async () => {
    localStorage.setItem("ss-assist.chat-data", storedChoice("real"));
    const people = ["Priya Exampleton", "Odette Sampleby"];
    const api = server([], (task) =>
      task === "extract-facts"
        ? json(200, { facts: people.map((value, n) => ({ id: `fact-${n + 1}`, topic: "director", label: "Director", value, source: "submission", quote: `Director: ${value}` })), dropped: [], model: "synthetic", durationMs: 5, issues: [] })
        : json(200, { dispositions: people.map((value, n) => ({ factId: `fact-${n + 1}`, state: "mapped", destination: { kind: "question", name: "DirectorFullName" }, value })), dropped: [], pageIds: ["Page1"], model: "synthetic", durationMs: 5, issues: [] }), { set: PEOPLE, initialise: defaults });
    await start(api);
    fireEvent.click(button("Add a submission")!);
    fireEvent.change(await panel().findByLabelText("Submission file"), { target: { files: [new File([people.map((value) => `Director: ${value}`).join("\n")], "made-up.md", { type: "text/markdown" })] } });
    await panel().findByRole("group", { name: "Summary" }, { timeout: 5_000 });
    fireEvent.click(button("Personal data: real data")!);
    fireEvent.click(button("Hide personal data")!);
    await send("Is it Priya Exampleton or Odette Sampleby?");
    expect(sent(api)).toHaveLength(1);
    expect(sent(api)[0]).toMatch(/Is it \[Contact name \d\] or \[Contact name \d\]\?/);
  });

  it("hides the answers of an open form also in a new conversation", async () => {
    const api = server([], undefined, { set: PEOPLE, initialise: defaults });
    await start(api);
    drop();
    await type("Priya Exampleton");
    await send("Is it Priya Exampleton?");
    fireEvent.click(button("New conversation")!);
    await send("Is it Priya Exampleton?");
    expect(sent(api)).toHaveLength(2);
    expect(sent(api).join()).not.toMatch(PRIVATE);
  });

  it("hides an answer of a quote request that the person left out", async () => {
    const api = server([], undefined, { set: PEOPLE, initialise: defaults });
    await start(api);
    fireEvent.click(button("Add a submission")!);
    const request = { SchemeId: 40055, Answers: [{ questionName: "PartnerFullName", value: "Priya Exampleton" }] };
    fireEvent.change(await panel().findByLabelText("Submission file"), { target: { files: [new File([JSON.stringify(request)], "made-up.json", { type: "application/json" })] } });
    fireEvent.click(await panel().findByRole("button", { name: "Leave out" }));
    await send("Is it Priya Exampleton?");
    expect(sent(api)).toHaveLength(1);
    expect(sent(api)[0]).toContain("Is it [Contact name 1]?");
  });

  it("sends nothing while Assist reads the submission", async () => {
    let open = (_: Response) => {};
    const api = server([], undefined, { set: PEOPLE, initialise: () => new Promise<Response>((resolve) => (open = resolve)) });
    await start(api);
    drop();
    await waitFor(() => expect(callsTo(api, ":initialise")).toHaveLength(1));
    await send("Hello");
    expect(log()).toContain("Assist sent nothing to the model. Assist still works on the submission, so it does not know which personal data to hide. Wait until the answers show");
    expect(sent(api)).toEqual([]);
    await act(async () => open(defaults()));
    await director();
    await send("Hello again");
    expect(sent(api)).toHaveLength(1);
  });

  const remove = () => fireEvent.click(panel().getByRole("button", { name: "Remove the submission" }));
  const hide = () => {
    fireEvent.click(button("Personal data: real data")!);
    fireEvent.click(button("Hide personal data")!);
  };
  // Each read of :initialise takes the state of this moment.
  const changing = (first: "good" | "fails" | "does not end") => {
    const now = { read: first };
    return { now, initialise: () => (now.read === "good" ? defaults() : now.read === "fails" ? json(500, { error: "made-up" }) : new Promise<Response>(() => {})) };
  };
  const NO_ANSWERS = "Assist sent nothing to the model. Assist has no answers of the submission, so it does not know which personal data to hide.";
  const failed = () => waitFor(() => expect(panel().queryAllByText(/could not/i).length).toBeGreaterThan(0));

  it("sends nothing after a failed read while the submission is open, and sends after its removal", async () => {
    const { initialise } = changing("fails");
    const api = server([], undefined, { set: PEOPLE, initialise });
    await start(api);
    drop();
    await failed();
    await send("Hello");
    expect(log()).toContain(`${NO_ANSWERS} Remove the submission, or choose "Use real data". Then send the message again.`);
    fireEvent.click(button("New conversation")!);
    await send("Hello");
    expect(sent(api)).toEqual([]);
    remove();
    await send("Hello again");
    expect(sent(api)).toHaveLength(1);
  });

  it("sends after the person adds the same file again and the read is good", async () => {
    const { now, initialise } = changing("fails");
    const api = server([], undefined, { set: PEOPLE, initialise });
    await start(api);
    drop();
    await failed();
    await send("Hello");
    remove();
    now.read = "good";
    drop();
    await type("Priya Exampleton");
    await send("Is it Priya Exampleton?");
    expect(sent(api)).toHaveLength(1);
    expect(sent(api)[0]).toContain("Is it [Contact name 1]?");
  });

  it("sends after the removal of a submission whose mapping stopped at the change to hidden data", async () => {
    localStorage.setItem("ss-assist.chat-data", storedChoice("real"));
    const api = server([], () => new Promise<Response>(() => {}), { set: PEOPLE, initialise: defaults });
    await start(api);
    fireEvent.click(button("Add a submission")!);
    fireEvent.change(await panel().findByLabelText("Submission file"), { target: { files: [new File([TEXT], "made-up.md", { type: "text/markdown" })] } });
    await waitFor(() => expect(callsTo(api, ACT_URL).length).toBeGreaterThan(0));
    hide();
    await send("Hello");
    expect(log()).toContain(NO_ANSWERS);
    expect(sent(api)).toEqual([]);
    remove();
    await send("Hello again");
    expect(sent(api)).toHaveLength(1);
  });

  // The mapping of the first submission fails, and with real data a request holds its text. So a reply can repeat a name that code does
  // not know. The person then changes to hidden data.
  const BY_HAND = "Answer the required questions by hand";
  const noMapping = (task: string) => (task === "find-personal" ? json(200, { items: [{ kind: "Person", quote: "Quillet Exampleton" }], model: "synthetic", durationMs: 5, issues: [] }) : json(502, { error: "unavailable", message: "x" }));
  async function holdUnread(act: (task: string) => Response = noMapping) {
    localStorage.setItem("ss-assist.chat-data", storedChoice("real"));
    const api = server([ask("c1", "read_submission"), [say("It names Quillet Exampleton."), done()]], act, { set: PEOPLE, initialise: defaults });
    await start(api);
    fireEvent.click(button("Add a submission")!);
    fireEvent.change(await panel().findByLabelText("Submission file"), { target: { files: [new File([TEXT], "made-up.md", { type: "text/markdown" })] } });
    await panel().findByRole("button", { name: BY_HAND });
    fireEvent.click(button(/^Can see: /)!);
    fireEvent.click(screen.getByRole("checkbox", { name: /^Submission/ }));
    await send("Read it");
    expect(resultOf(api, "c1")).toContain("Quillet");
    hide();
    return { api, before: sent(api).length };
  }
  const EARLIER = 'Assist has no answers of an earlier submission, so it does not know which personal data to hide. Start a new conversation, or choose "Use real data".';

  it("stays blocked after a good read of another submission, and of the same file added again", async () => {
    const { api, before } = await holdUnread();
    await send("Hello");
    remove();
    await send("Hello again");
    drop();
    await type("Odette Sampleby");
    await send("Is it Odette Sampleby?");
    remove();
    await send("And now?");
    expect(sent(api)).toHaveLength(before);
    expect(log()).toContain(`${NO_ANSWERS} Answer by hand or map a clean copy, if the panel offers it.`);
    expect(log()).toContain(EARLIER);
    fireEvent.click(button("New conversation")!);
    await send("Hello");
    expect(sent(api)).toHaveLength(before + 1);
  });

  it("ends the block at a good read of the same submission while it is open", async () => {
    const { api, before } = await holdUnread();
    fireEvent.click(panel().getByRole("button", { name: BY_HAND }));
    await type("Quillet Exampleton");
    await send("Is it right?");
    remove();
    await send("And now?");
    expect(sent(api)).toHaveLength(before + 2);
    expect(sent(api).slice(before).join()).not.toMatch(/exampleton/i);
  });

  it("says during the clean copy step that the finished copy ends the block, and ends it then", async () => {
    let maps = false;
    const { api, before } = await holdUnread((task) => (maps && task !== "find-personal" ? (task === "extract-facts" ? json(200, { facts: [{ id: "fact-1", topic: "roof", label: "Roof", value: "thatch", source: "submission", quote: "Roof: thatch" }], dropped: [], model: "synthetic", durationMs: 5, issues: [] }) : json(200, { dispositions: [], dropped: [], pageIds: ["Page1"], model: "synthetic", durationMs: 5, issues: [] })) : noMapping(task)));
    fireEvent.click(panel().getByRole("button", { name: CLEAN_TEXT.makeCopy }));
    await panel().findByText(CLEAN_TEXT.lead);
    await send("Hello");
    expect(log()).toContain('Assist has no answers of the submission yet, so it does not know which personal data to hide. Finish the clean copy and wait until the answers show, or choose "Use real data".');
    expect(log()).not.toContain("earlier submission");
    expect(sent(api)).toHaveLength(before);
    maps = true;
    const guard = pressGuard.ms;
    pressGuard.ms = 0;
    fireEvent.click(panel().getByRole("button", { name: "Send the original text and find" }));
    fireEvent.click(await panel().findByRole("checkbox", { name: /^I read the whole copy/ }, { timeout: 10_000 }));
    const use = () => panel().getByRole("button", { name: CLEAN_TEXT.use }) as HTMLButtonElement;
    await waitFor(() => expect(use().disabled).toBe(false));
    fireEvent.click(use());
    pressGuard.ms = guard;
    await panel().findByRole("group", { name: "Summary" }, { timeout: 10_000 });
    await send("Hello again");
    expect(sent(api)).toHaveLength(before + 1);
  });

  it("ends the block at a change to real data, and not for a later change back", async () => {
    const { api, before } = await holdUnread();
    remove();
    fireEvent.click(button("Personal data: hidden")!);
    fireEvent.click(button("Use real data")!);
    await send("Hello with real data");
    expect(sent(api)).toHaveLength(before + 1);
    hide();
    await send("Hello");
    expect(sent(api)).toHaveLength(before + 1);
  });

  // Assist knows the answers of the first submission, and no request held the second one.
  it("sends after the removal of a submission that failed, when a request held only one that Assist did read", async () => {
    localStorage.setItem("ss-assist.chat-data", storedChoice("real"));
    const { now, initialise } = changing("good");
    const api = server([ask("c1", "read_submission")], undefined, { set: PEOPLE, initialise });
    await start(api);
    drop();
    await director();
    fireEvent.click(button(/^Can see: /)!);
    fireEvent.click(screen.getByRole("checkbox", { name: /^Submission/ }));
    await send("Read it");
    const before = sent(api).length;
    hide();
    remove();
    now.read = "fails";
    drop();
    await failed();
    await send("Hello");
    expect(sent(api)).toHaveLength(before);
    remove();
    await send("Hello again");
    expect(sent(api)).toHaveLength(before + 1);
  });
});
