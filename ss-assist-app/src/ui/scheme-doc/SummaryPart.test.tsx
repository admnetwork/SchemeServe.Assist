// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { leaveWork } from "../../../test/leave-work";
import { boundSession } from "../../../test/bound-session";
import { rawRule, validSet } from "../../../test/chat-reads";
import { deferred, fakeFetch, json } from "../../../test/fake-fetch";
import { fakeLookups } from "../../../test/fake-lookups";
import { endorsement, noteFor, notesLookup, ratingEntry, rawRating, refer, template } from "../../../test/scheme-facts";
import { NOTES_COLUMNS } from "../../domain/notes/table";
import type { ModelGroup, ModelSentence, SentItem } from "../../domain/scheme-doc/summary";
import { EXCLUSIONS_LEAD, GROUPS_LEAD, NO_EXCLUSIONS, NO_SENTENCE, NOT_SENT } from "../../domain/scheme-doc/summary-section";
import { SPEC_TEXT, SpecificationPanel } from "./SpecificationPanel";
import { SUMMARY_TEXT } from "./SummaryPart";

// The summary in the panel of the specification (slice 13 Task 33), with a fake SchemeServe and a fake act route. All data is made up.

vi.mock("../../client/retry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../client/retry")>();
  return { ...actual, pacedReads: (...[api, options]: Parameters<typeof actual.pacedReads>) => actual.pacedReads(api, { ...options, pauseMs: 0 }) };
});

type Answer = (items: SentItem[], call: number) => Response | Promise<Response>;
const ACT = "/apps/assist/api/act";
const reply = (sentences: ModelSentence[], groups: ModelGroup[] = []) => json(200, { summary: { sentences, groups }, model: "glm", durationMs: 1, issues: [] });
const idOf = (items: SentItem[], kind: string, text = "") => items.find((item) => item.kind === kind && item.text.includes(text))!.id;
// One good sentence, one from the note, and four that code refuses. The rule that declines is in no group.
const usual: Answer = (items) =>
  reply([
    { part: "covers", text: "The product covers synthetic shops.", ids: [idOf(items, "scheme")] },
    { part: "audience", text: "An author wrote a made-up reason.", ids: [idOf(items, "note")] },
    { part: "covers", text: "Faulty: it declines wholesale shops.", ids: [idOf(items, "decision-rule", "Wholesale")] },
    { part: "covers", text: "Faulty: no item.", ids: [] },
    { part: "covers", text: "Faulty: unknown item.", ids: ["F999"] },
    { part: "covers", text: "Faulty: it has 77 shops.", ids: [idOf(items, "scheme")] },
  ], [{ subject: "Trade or occupation", ids: [idOf(items, "decision-rule", "Retail")] }]);

function server(answer: Answer = usual, rules: unknown[] = [refer(5001), rawRule(5002, [{ type: "Get Answer", values: { QuestionName: "ShopType" }, testValue: "Wholesale" }], [{ type: "Decline", values: {} }])], endorsements: unknown[] = [endorsement(1)]) {
  const { rows } = notesLookup(noteFor("endorsement", "1", "Made-up reason of the author.")).data.lookup;
  const notes = fakeLookups([{ id: 71, displayName: "Assist notes - scheme 40001", organiseDirectory: "Notes", columns: [...NOTES_COLUMNS], rows: rows.map(({ items }) => [...items]) }]);
  const list = (items: unknown[]) => json(200, { totalItemCount: items.length, items });
  let calls = 0;
  return fakeFetch((url, init) => {
    const { pathname } = new URL(url, "http://localhost");
    if (pathname === ACT) return answer((JSON.parse(String(init.body)) as { items: SentItem[] }).items, (calls += 1));
    if (pathname.startsWith("/questionsets/")) return json(200, validSet());
    if (pathname === "/rules/") return json(200, rules);
    if (pathname === "/insurers/") return list([{ insurerId: 5, name: "Synthetic Fire" }, { insurerId: 41, name: "Synthetic Mutual" }]);
    if (pathname === "/endorsements/") return list(endorsements);
    if (pathname === "/documenttemplates/") return list([template(7)]);
    if (pathname === "/ratings/") return list([{ schemeId: 40001, recordTypes: { FirstPremium: { main: [ratingEntry(901)], riskGroups: {} } } }]);
    if (pathname === "/ratings/901") return json(200, rawRating(901, [], []));
    if (pathname.startsWith("/riskgroups/")) return json(200, []);
    if (pathname.startsWith("/datalookups/")) return notes.handler(url, init);
    return json(404, {});
  });
}
type Api = ReturnType<typeof server>;
const acts = (api: Api) => api.calls.filter(({ url }) => url.endsWith(ACT));

const files: Blob[] = [];
let last: Blob | undefined;
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  files.length = 0;
  URL.createObjectURL = vi.fn((blob: Blob) => ((last = blob), "blob:assist/1"));
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => void (last && files.push(last)));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const part = () => within(screen.getByRole("region", { name: SUMMARY_TEXT.title }));
const question = () => screen.getByRole("alertdialog");
const partText = () => screen.getByRole("region", { name: SUMMARY_TEXT.title }).textContent!;
const ready = () => screen.findByRole("button", { name: SPEC_TEXT.markdown }, { timeout: 5_000 });
const written = () => part().findByRole("heading", { name: SUMMARY_TEXT.missing }, { timeout: 5_000 });
async function markdown(): Promise<string> {
  const before = files.length;
  press(SPEC_TEXT.markdown);
  await waitFor(() => expect(files).toHaveLength(before + 1));
  return new TextDecoder().decode(new Uint8Array(await files.at(-1)!.arrayBuffer()));
}

async function open(api: Api, onUnsent = vi.fn(), onSessionEnded = vi.fn()) {
  const view = render(<SpecificationPanel session={boundSession()} fetch={api.fetch} onSessionEnded={onSessionEnded} scheme={{ schemeId: 40001, name: "Synthetic shops", version: "saved" }} onUnsent={onUnsent} />);
  press(SPEC_TEXT.read);
  await ready();
  return { ...view, onUnsent, onSessionEnded };
}
async function openWritten(api: Api) {
  const view = await open(api);
  press(SUMMARY_TEXT.start);
  await written();
  return view;
}
const EDIT_1 = `${SUMMARY_TEXT.edit}: sentence 1`;
const DONE_1 = `${SUMMARY_TEXT.done}: sentence 1`;
function change(text: string) {
  press(EDIT_1);
  fireEvent.change(screen.getByLabelText(SUMMARY_TEXT.text), { target: { value: text } });
}

describe("before the call", () => {
  it("says what goes to the model, and sends nothing before the press", async () => {
    const api = server();
    await open(api);
    expect(partText()).toContain(SUMMARY_TEXT.sends);
    expect(partText()).toContain(SUMMARY_TEXT.author);
    expect(partText()).toContain(NOT_SENT);
    expect(partText()).toMatch(/Assist sends \d+ items in 1 part of the scheme, with one call for each part\./);
    await new Promise((done) => setTimeout(done, 30));
    expect(acts(api)).toEqual([]);
    expect(await markdown()).not.toContain("## Summary");
    press(SUMMARY_TEXT.start);
    await written();
    expect(acts(api)).toHaveLength(1);
    const body = JSON.parse(String(acts(api)[0]!.init.body)) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(["items", "task"]);
    expect(JSON.stringify(body)).toContain("Made-up reason of the author.");
    expect(JSON.stringify(body)).not.toMatch(/synthetic\.author|40001/);
    expect(localStorage.length + sessionStorage.length).toBe(0);
  });
});

describe("the result", () => {
  it("shows a sentence only with an item, and gives the count of the refused ones with the reasons", async () => {
    await openWritten(server());
    expect(part().getByText("The product covers synthetic shops.")).toBeTruthy();
    expect(partText()).not.toContain("Faulty:");
    expect(partText()).toContain("Assist refused 4 sentences of the model: 1 named no item; 1 named an item that does not exist; 1 spoke of a decision or a rule that refers or declines, which only code writes; 1 had a number, an amount, a percentage, or a date that its items do not have.");
    expect(partText()).toContain("Written by the model from the items named: the scheme");
    expect(partText()).toContain(NOT_SENT);
    expect(partText()).toContain("Assist did not check the meaning, such as over or under, yes or no, or a condition that is missing.");
  });

  it("shows each rule that refers or declines in a closed group, with the words of code", async () => {
    await openWritten(server());
    expect(partText()).toContain("2 rules that Assist read, and that run, refer or decline. Each one is in exactly one group.");
    const group = part().getByRole("button", { name: "Refers: Trade or occupation (1 rule)" });
    expect(group.getAttribute("aria-expanded")).toBe("false");
    expect(part().queryByRole("button", { name: "rule 5001" })).toBeNull();
    fireEvent.click(group);
    expect(part().getByRole("button", { name: "rule 5001" }).closest("li")!.textContent).toMatch(/^rule 5001: Refers when .*Retail.*\. Insurer: .*\. Record type: All\. Status of the case: Quotation\.$/);
    fireEvent.click(part().getByRole("button", { name: "Declines: Other rules (1 rule)" }));
    expect(part().getByRole("button", { name: "rule 5002" })).toBeTruthy();
  });

  it("puts no rule of a closed group in the page, and 50 at first in an open one", async () => {
    await openWritten(server(() => reply([]), Array.from({ length: 300 }, (_, index) => refer(5001 + index))));
    const rows = () => part().queryAllByRole("button", { name: /^rule \d+$/ }).length;
    expect(rows()).toBe(0);
    fireEvent.click(part().getByRole("button", { name: "Refers: Other rules (300 rules)" }));
    expect(rows()).toBe(50);
    fireEvent.click(part().getByRole("button", { name: SUMMARY_TEXT.all(300) }));
    expect(rows()).toBe(300);
  });

  it("shows a warning with a link beside a sentence that has a value of a rule, also after an edit", async () => {
    await openWritten(server((items) => reply([{ part: "audience", text: "The product is for wholesalers.", ids: [idOf(items, "scheme")] }])));
    const warning = () => part().queryByText(SUMMARY_TEXT.warning)?.closest("p")?.textContent;
    expect(warning()).toBe("Warning: rule 5002 declines on Wholesale. Check this sentence.");
    fireEvent.click(part().getByText(SUMMARY_TEXT.warning).closest("p")!.querySelector("button")!);
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Rule 5002" }));
    change("The product is for shops.");
    expect(warning()).toBeUndefined();
    fireEvent.change(screen.getByLabelText(SUMMARY_TEXT.text), { target: { value: "It is for retail." } });
    expect(warning()).toBe("Warning: rule 5001 refers on Retail. Check this sentence.");
    expect(await markdown()).toContain("Rule 5001 refers on Retail. Check this sentence.");
  });

  it("lists the endorsements with an exclusion, and says how Assist found them", async () => {
    await openWritten(server());
    expect(partText()).toContain(NO_EXCLUSIONS);
    expect(partText()).toContain(GROUPS_LEAD);
    cleanup();
    await openWritten(server(usual, undefined, [endorsement(1), endorsement(2, 0, { title: "Flood exclusion" })]));
    expect(partText()).toContain(EXCLUSIONS_LEAD);
    expect(part().getByRole("button", { name: "endorsement 2" }).closest("li")!.textContent).toMatch(/^endorsement 2: SYN2: Flood exclusion\. Insurer: .*\.$/);
    // The other one stands in the list below.
    expect(partText()).toMatch(/Flood exclusion\. Insurer: [^.]*\.No sentence names these endorsements\..*endorsement 1: /);
  });

  it("lists the endorsements that no sentence names by title, and gives the count of the questions, after the run", async () => {
    await openWritten(server());
    expect(partText()).toContain("No sentence names these endorsements. An endorsement can limit the cover. Read them.endorsement 1: SYN1:");
    expect(partText()).toMatch(/No sentence names \d+ of \d+ questions?, .*and 1 of 1 endorsement\./);
  });

  it("goes from a sentence to its note, and from a group to its rule", async () => {
    await openWritten(server());
    fireEvent.click(part().getByRole("button", { name: "Refers: Trade or occupation (1 rule)" }));
    fireEvent.click(part().getByRole("button", { name: "rule 5001" }));
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Rule 5001" }));
    fireEvent.click(part().getByRole("button", { name: "author's note on endorsement 1" }));
    expect(document.activeElement).toBe(screen.getByRole("figure", { name: /^Author's note on endorsement 1 by / }));
  });

  it("names a part with no sentence when the model gives none, and sends it again with its groups kept", async () => {
    const api = server((items, call) => (call === 1 ? reply([], [{ subject: "Claims", ids: [idOf(items, "decision-rule", "Retail")] }]) : usual(items, call)));
    await openWritten(api);
    expect(partText()).toMatch(/The model answered, but no sentence shows for 1 part of the scheme, of 1: part 1 \(the scheme to endorsement 1, \d+ items\)\. Read these items yourself\./);
    expect(part().getAllByText(NO_SENTENCE)).toHaveLength(2);
    press(SUMMARY_TEXT.silent);
    await part().findByText("The product covers synthetic shops.");
    expect(acts(api)).toHaveLength(2);
    expect(part().queryByRole("button", { name: SUMMARY_TEXT.silent })).toBeNull();
    expect(part().getByRole("button", { name: "Refers: Claims (1 rule)" })).toBeTruthy();
  });

  it("sends a large scheme in parts, names the part that failed, and still shows its rules", async () => {
    const rules = Array.from({ length: 600 }, (_, index) => refer(5001 + index));
    let failing = true;
    const api = server((items) => (failing && items.some(({ kind }) => kind === "scheme") ? json(403, { error: "forbidden" }) : reply([])), rules);
    await open(api);
    press(SUMMARY_TEXT.start);
    await written();
    const sent = acts(api).flatMap(({ init }) => (JSON.parse(String(init.body)) as { items: SentItem[] }).items.map(({ id }) => id));
    expect(acts(api).length).toBeGreaterThan(1);
    expect(new Set(sent).size).toBe(sent.length);
    expect(sent.length).toBeGreaterThan(600);
    expect(partText()).toMatch(/The model gave no answer for 1 part of the scheme, of \d+: part 1 \(/);
    expect(partText()).toMatch(/The call for part 1 \(.*\) failed\. You are not allowed to use the model in Assist\./);
    // The model grouped no rule, and each one shows.
    expect(part().getByRole("button", { name: "Refers: Other rules (600 rules)" })).toBeTruthy();
    expect(partText()).toMatch(/\d+ in a part of the scheme with no answer, so the model did not group them; \d+ that the model left out\./);
    const before = acts(api).length;
    failing = false;
    press(SUMMARY_TEXT.again);
    await waitFor(() => expect(partText()).not.toContain("The model gave no answer"));
    expect(acts(api)).toHaveLength(before + 1);
  });

  it("stops at once, and a late answer shows nothing", async () => {
    const held = deferred<Response>();
    const api = server(() => held.promise);
    await open(api);
    press(SUMMARY_TEXT.start);
    await waitFor(() => expect(acts(api)).toHaveLength(1));
    press(SUMMARY_TEXT.stop);
    expect(partText()).toContain(SUMMARY_TEXT.stopped);
    held.resolve(reply([{ part: "covers", text: "Late.", ids: ["F1"] }]));
    await new Promise((done) => setTimeout(done, 30));
    expect(partText()).not.toContain("Late.");
    expect(partText()).toContain("The model gave no answer for 1 part of the scheme, of 1");
  });

  it("shows the answers that came while the others wait, and turns the downloads off with a reason", async () => {
    const held = deferred<Response>();
    const isFirst = (items: SentItem[]) => items.some(({ kind }) => kind === "scheme");
    const api = server((items) => (isFirst(items) ? reply([{ part: "covers", text: "First answer.", ids: [idOf(items, "scheme")] }]) : held.promise), Array.from({ length: 600 }, (_, index) => refer(5001 + index)));
    await open(api);
    press(SUMMARY_TEXT.start);
    await part().findByText("First answer.");
    for (const name of [SPEC_TEXT.markdown, SPEC_TEXT.docx]) {
      const button = screen.getByRole<HTMLButtonElement>("button", { name });
      expect(button.disabled).toBe(true);
      expect(document.getElementById(button.getAttribute("aria-describedby")!)!.textContent).toBe(SUMMARY_TEXT.noFile);
    }
    expect(part().queryByRole("button", { name: /Other rules/ })).toBeNull();
    press(SUMMARY_TEXT.stop);
    expect(part().getByText("First answer.")).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: SPEC_TEXT.markdown }).disabled).toBe(false);
    held.resolve(reply([]));
  });

  it("says that Assist did not read all the rules", async () => {
    await openWritten(server((items) => reply([{ part: "covers", text: "Shops.", ids: [idOf(items, "scheme")] }]), [{ ruleId: "wrong" }]));
    expect(partText()).toContain("Assist did not read all the rules.");
  });

  it("ends the job as confirmed after a stop with an answer, and as not confirmed with none", async () => {
    const outcomes = (api: Api) => api.calls.filter(({ url }) => url.endsWith("/api/usage")).map(({ init }) => (JSON.parse(String(init.body)) as { outcome: string }).outcome);
    const held = deferred<Response>();
    const some = server((items) => (items.some(({ kind }) => kind === "scheme") ? reply([{ part: "covers", text: "First answer.", ids: [idOf(items, "scheme")] }]) : held.promise), Array.from({ length: 600 }, (_, index) => refer(5001 + index)));
    await open(some);
    press(SUMMARY_TEXT.start);
    await part().findByText("First answer.");
    press(SUMMARY_TEXT.stop);
    await waitFor(() => expect(outcomes(some)).toEqual(["confirmed"]));
    cleanup();
    const none = server(() => held.promise);
    await open(none);
    press(SUMMARY_TEXT.start);
    await waitFor(() => expect(acts(none)).toHaveLength(1));
    press(SUMMARY_TEXT.stop);
    await waitFor(() => expect(outcomes(none)).toEqual(["not-confirmed"]));
    held.resolve(reply([]));
  });

  it("tells the page when the session ends", async () => {
    const { onSessionEnded } = await openWritten(server(() => json(401, {})));
    expect(onSessionEnded).toHaveBeenCalledTimes(1);
  });
});

describe("the edits and the files", () => {
  it("puts the summary near the top of the Markdown, with its mark", async () => {
    await openWritten(server());
    const text = await markdown();
    expect(text.indexOf("## Summary")).toBeGreaterThan(text.indexOf("## The scheme"));
    expect(text.indexOf("## Summary")).toBeLessThan(text.indexOf("## Authors' notes"));
    expect(text).toContain("The product covers synthetic shops. (Written by the model from the items named: the scheme.)");
    expect(text).not.toContain("Faulty:");
  });

  it("takes the mark of the model off an edited sentence, and gives the sentence of the model back", async () => {
    await openWritten(server());
    change("My own words.");
    press(DONE_1);
    expect(part().getByText("My own words.")).toBeTruthy();
    expect(partText()).toContain("Edited by a person. Assist compared it with the rules, and did not check the rest. The sentence of the model named: the scheme");
    const text = await markdown();
    expect(text).toContain("My own words. (Edited by a person. Assist compared it with the rules, and did not check the rest. The sentence of the model named: the scheme.)");
    expect(text).not.toContain("The product covers synthetic shops.");
    press(`${SUMMARY_TEXT.undo}: sentence 1`);
    expect(part().getByText("The product covers synthetic shops.")).toBeTruthy();
    expect(partText()).not.toContain("Edited by a person");
  });

  it("has an edit in the file before the person presses Done", async () => {
    await openWritten(server());
    change("Not done yet.");
    expect(await markdown()).toContain("Not done yet.");
  });

  it("asks before a read that stops a run", async () => {
    const held = deferred<Response>();
    const api = server(() => held.promise);
    await open(api);
    press(SUMMARY_TEXT.start);
    await waitFor(() => expect(acts(api)).toHaveLength(1));
    const before = api.calls.length;
    press(SPEC_TEXT.again);
    expect(question().textContent).toContain("The summary runs now. A new read stops it");
    expect(api.calls).toHaveLength(before);
    press("Stay here");
    // The run ends with no answer, so nothing is left to ask about.
    press(SUMMARY_TEXT.stop);
    press(SPEC_TEXT.again);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    held.resolve(reply([]));
    await ready();
  });

  it("asks before a read that drops an edit", async () => {
    const api = server();
    await openWritten(api);
    change("My own words.");
    const before = api.calls.length;
    press(SPEC_TEXT.again);
    expect(question().textContent).toContain("A new read drops the summary and your 1 edit.");
    expect(api.calls).toHaveLength(before);
    press("Stay here");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect((screen.getByLabelText(SUMMARY_TEXT.text) as HTMLTextAreaElement).value).toBe("My own words.");
    press(SPEC_TEXT.again);
    leaveWork();
    await ready();
    expect(partText()).not.toContain("My own words.");
    expect(part().getByRole("button", { name: SUMMARY_TEXT.start })).toBeTruthy();
    expect(await markdown()).not.toContain("## Summary");
  });

  // Slice 19: a finished summary cost time and money, so a read asks also when it has no edit.
  it("asks before a read that drops a finished summary with no edit, and Escape keeps it", async () => {
    const api = server();
    await openWritten(api);
    expect(partText()).toContain(SUMMARY_TEXT.drops);
    const before = api.calls.length;
    const again = screen.getByRole("button", { name: SPEC_TEXT.again });
    again.focus();
    press(SPEC_TEXT.again);
    expect(within(question()).getByRole("heading").textContent).toBe("You have a summary. Read the scheme again?");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Stay here" }));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(document.activeElement).toBe(again);
    expect(api.calls).toHaveLength(before);
    expect(partText()).toContain("The product covers synthetic shops.");
    press(SPEC_TEXT.again);
    leaveWork();
    await ready();
    expect(partText()).not.toContain("The product covers synthetic shops.");
  });

  it("asks nothing after a download of the document, and asks again after a new edit", async () => {
    const api = server();
    await openWritten(api);
    await markdown();
    change("My own words.");
    press(SPEC_TEXT.again);
    expect(question().textContent).toContain("your 1 edit");
    press("Stay here");
    await markdown();
    press(SPEC_TEXT.again);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await ready();
    expect(partText()).not.toContain("My own words.");
  });

  it("starts no read when other work started before the answer Yes", async () => {
    const api = server();
    const props = { session: boundSession(), fetch: api.fetch, onSessionEnded: vi.fn(), scheme: { schemeId: 40001, name: "Synthetic shops", version: "saved" as const } };
    const view = render(<SpecificationPanel {...props} />);
    press(SPEC_TEXT.read);
    await ready();
    press(SUMMARY_TEXT.start);
    await written();
    press(SPEC_TEXT.again);
    const before = api.calls.length;
    view.rerender(<SpecificationPanel {...props} off="export" />);
    leaveWork();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(api.calls).toHaveLength(before);
    expect(partText()).toContain("The product covers synthetic shops.");
  });

  it("counts as work that the person did not download, also after an edit", async () => {
    const { onUnsent } = await open(server());
    await markdown();
    await waitFor(() => expect(onUnsent).toHaveBeenLastCalledWith(false));
    press(SUMMARY_TEXT.start);
    expect(onUnsent).toHaveBeenLastCalledWith(true);
    await written();
    expect(onUnsent).toHaveBeenLastCalledWith(true);
    await markdown();
    await waitFor(() => expect(onUnsent).toHaveBeenLastCalledWith(false));
    change("My own words.");
    expect(onUnsent).toHaveBeenLastCalledWith(true);
  });
});
