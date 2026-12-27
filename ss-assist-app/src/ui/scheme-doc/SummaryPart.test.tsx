// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { boundSession } from "../../../test/bound-session";
import { rawRule, validSet } from "../../../test/chat-reads";
import { deferred, fakeFetch, json } from "../../../test/fake-fetch";
import { fakeLookups } from "../../../test/fake-lookups";
import { endorsement, noteFor, notesLookup, ratingEntry, rawRating, refer, template } from "../../../test/scheme-facts";
import { NOTES_COLUMNS } from "../../domain/notes/table";
import type { ModelSentence, SentItem } from "../../domain/scheme-doc/summary";
import { NO_SENTENCE } from "../../domain/scheme-doc/summary-section";
import { SPEC_TEXT, SpecificationPanel } from "./SpecificationPanel";
import { SUMMARY_TEXT } from "./SummaryPart";

// The summary in the panel of the specification (slice 13 Task 33), with a fake SchemeServe and a fake act route. All data is made up.

vi.mock("../../client/retry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../client/retry")>();
  return { ...actual, pacedReads: (...[api, options]: Parameters<typeof actual.pacedReads>) => actual.pacedReads(api, { ...options, pauseMs: 0 }) };
});

type Answer = (items: SentItem[], call: number) => Response | Promise<Response>;
const ACT = "/apps/assist/api/act";
const reply = (sentences: unknown) => json(200, { sentences, model: "glm", durationMs: 1, issues: [] });
const idOf = (items: SentItem[], kind: string, text = "") => items.find((item) => item.kind === kind && item.text.includes(text))!.id;
// One good sentence, one from the note, and three that code refuses.
const usual: Answer = (items) =>
  reply([
    { part: "covers", text: "The product covers synthetic shops.", ids: [idOf(items, "scheme")] },
    { part: "refers", text: "An author wrote a made-up reason for the referral of a retail shop.", ids: [idOf(items, "rule", "Retail"), idOf(items, "note")] },
    { part: "covers", text: "Refused: no item.", ids: [] },
    { part: "covers", text: "Refused: unknown item.", ids: ["F999"] },
    { part: "covers", text: "Refused: it has 77 shops.", ids: [idOf(items, "scheme")] },
  ] satisfies ModelSentence[]);

function server(answer: Answer = usual, rules: unknown[] = [refer(5001), rawRule(5002, [{ type: "Get Answer", values: { QuestionName: "ShopType" }, testValue: "Wholesale" }], [{ type: "Decline", values: {} }])]) {
  const { rows } = notesLookup(noteFor("rule", "5001", "Made-up reason of the author.")).data.lookup;
  const notes = fakeLookups([{ id: 71, displayName: "Assist notes - scheme 40001", organiseDirectory: "Notes", columns: [...NOTES_COLUMNS], rows: rows.map(({ items }) => [...items]) }]);
  const list = (items: unknown[]) => json(200, { totalItemCount: items.length, items });
  let calls = 0;
  return fakeFetch((url, init) => {
    const { pathname } = new URL(url, "http://localhost");
    if (pathname === ACT) return answer((JSON.parse(String(init.body)) as { items: SentItem[] }).items, (calls += 1));
    if (pathname.startsWith("/questionsets/")) return json(200, validSet());
    if (pathname === "/rules/") return json(200, rules);
    if (pathname === "/insurers/") return list([{ insurerId: 5, name: "Synthetic Fire" }, { insurerId: 41, name: "Synthetic Mutual" }]);
    if (pathname === "/endorsements/") return list([endorsement(1)]);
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
    expect(partText()).toMatch(/Assist sends \d+ items in 1 unit\./);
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
    expect(partText()).not.toContain("Refused:");
    expect(partText()).toContain("Assist refused 3 sentences of the model: 1 named no item; 1 named an item that does not exist; 1 had a number, an amount, a percentage, or a date that its items do not have.");
    expect(partText()).toContain("Written by the model from the items named: the scheme");
    // The rule that declines is in no sentence.
    expect(partText()).toContain("1 of 2 rules that refer or decline are in no sentence.");
    expect(part().getByRole("button", { name: "rule 5002" })).toBeTruthy();
  });

  it("goes from a sentence to its rule and to its note", async () => {
    await openWritten(server());
    fireEvent.click(part().getByRole("button", { name: "rule 5001" }));
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Rule 5001" }));
    fireEvent.click(part().getByRole("button", { name: "author's note on rule 5001" }));
    expect(document.activeElement).toBe(screen.getByRole("figure", { name: /^Author's note on rule 5001 by / }));
  });

  it("names a unit with no sentence when the model gives an empty list", async () => {
    await openWritten(server(() => reply([])));
    expect(partText()).toMatch(/The model answered, but no sentence shows for 1 unit of 1: unit 1 \(the scheme to endorsement 1, \d+ items\)\. Read these items yourself\./);
    expect(part().getAllByText(NO_SENTENCE)).toHaveLength(4);
  });

  it("sends a large scheme in units, and names the unit that failed", async () => {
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
    expect(partText()).toMatch(/The model gave no answer for 1 unit of \d+: unit 1 \(/);
    expect(partText()).toMatch(/The call for unit 1 \(.*\) failed\. You are not allowed to use the model in Assist\./);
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
    expect(partText()).toContain("The model gave no answer for 1 unit of 1");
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
    expect(text).not.toContain("Refused:");
  });

  it("takes the mark of the model off an edited sentence, and gives the sentence of the model back", async () => {
    await openWritten(server());
    change("My own words.");
    press(DONE_1);
    expect(part().getByText("My own words.")).toBeTruthy();
    expect(partText()).toContain("Edited by a person, and not checked. The sentence of the model named: the scheme");
    const text = await markdown();
    expect(text).toContain("My own words. (Edited by a person, and not checked. The sentence of the model named: the scheme.)");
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

  it("asks before a read that drops an edit", async () => {
    const api = server();
    await openWritten(api);
    change("My own words.");
    const before = api.calls.length;
    press(SPEC_TEXT.again);
    expect(screen.getByRole("alert").textContent).toContain(SPEC_TEXT.ask(1));
    expect(api.calls).toHaveLength(before);
    press(SPEC_TEXT.askKeep);
    expect(screen.queryByRole("alert")).toBeNull();
    expect((screen.getByLabelText(SUMMARY_TEXT.text) as HTMLTextAreaElement).value).toBe("My own words.");
    press(SPEC_TEXT.again);
    press(SPEC_TEXT.askRead);
    await ready();
    expect(partText()).not.toContain("My own words.");
    expect(part().getByRole("button", { name: SUMMARY_TEXT.start })).toBeTruthy();
    expect(await markdown()).not.toContain("## Summary");
  });

  it("drops a summary with no edit at a new read, and says so before", async () => {
    await openWritten(server());
    expect(partText()).toContain(SUMMARY_TEXT.drops);
    press(SPEC_TEXT.again);
    await ready();
    expect(partText()).not.toContain("The product covers synthetic shops.");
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
