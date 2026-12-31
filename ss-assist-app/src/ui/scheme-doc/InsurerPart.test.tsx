// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { viewFile, viewWords } from "../../../test/file-viewer";
import { leaveWork } from "../../../test/leave-work";
import { boundSession } from "../../../test/bound-session";
import { rawRule } from "../../../test/chat-reads";
import { fakeFetch, json } from "../../../test/fake-fetch";
import { fakeLookups } from "../../../test/fake-lookups";
import { notesLookup, rawRating } from "../../../test/scheme-facts";
import { endorsement, template } from "../../../test/scheme-facts";
import { AUTHOR, FABRIKANT, INTERNAL_IDS, MUTUAL, OTHERS, QUILLON, threeDocuments, threeEndorsements, threeNotes, threeReads, threeRules, threeSet } from "../../../test/three-insurers";
import { NOTES_COLUMNS } from "../../domain/notes/table";
import * as check from "../../domain/scheme-doc/other-insurer-check";
import type { SentItem } from "../../domain/scheme-doc/summary";
import { INSURER_TEXT } from "./InsurerPart";
import { SPEC_TEXT, SpecificationPanel } from "./SpecificationPanel";
import { pageWork } from "../synthetic/page-work";
import { SUMMARY_TEXT } from "./SummaryPart";

// The version for one insurer in the panel (slice 13 Task 34), with a fake SchemeServe and a fake act route. All data is made up.

vi.mock("../../client/retry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../client/retry")>();
  return { ...actual, pacedReads: (...[api, options]: Parameters<typeof actual.pacedReads>) => actual.pacedReads(api, { ...options, pauseMs: 0 }) };
});
vi.mock("../../domain/scheme-doc/other-insurer-check", { spy: true });

const ACT = "/apps/assist/api/act";
type Over = { rules?: unknown[]; insurers?: unknown[]; endorsements?: unknown[]; documents?: unknown[]; set?: unknown; isRatingOff?: boolean; rating?: unknown; act?: Promise<void>; sentences?: string[] };
function server({ rules = threeRules(), insurers = [FABRIKANT, MUTUAL, QUILLON], endorsements = threeEndorsements(), documents = threeDocuments(), set = threeSet(), isRatingOff = false, rating: ownRating, act, sentences = ["The product covers synthetic shops."] }: Over = {}) {
  const { rows } = notesLookup(...threeNotes()).data.lookup;
  const notes = fakeLookups([{ id: 71, displayName: "Assist notes - scheme 40001", organiseDirectory: "Notes", columns: [...NOTES_COLUMNS], rows: rows.map(({ items }) => [...items]) }]);
  const { ratingRecords, ratings } = threeReads();
  const list = (items: unknown[]) => json(200, { totalItemCount: items.length, items });
  const api = fakeFetch((url, init) => {
    const { pathname } = new URL(url, "http://localhost");
    if (pathname === ACT) {
      const { items } = JSON.parse(String(init.body)) as { items: SentItem[] };
      return json(200, { summary: { sentences: sentences.map((text) => ({ part: "covers", text, ids: [items.find(({ kind }) => kind === "scheme")!.id] })), groups: [] }, model: "glm", durationMs: 1, issues: [] });
    }
    if (pathname.startsWith("/questionsets/")) return json(200, set);
    if (pathname === "/rules/") return json(200, rules);
    if (pathname === "/insurers/") return list(insurers);
    if (pathname === "/endorsements/") return list(endorsements);
    if (pathname === "/documenttemplates/") return list(documents);
    if (pathname === "/ratings/") return list([{ schemeId: 40001, recordTypes: { FirstPremium: { main: ratings.ok ? ratings.data : [], riskGroups: {} } } }]);
    const rating = ratingRecords.get(Number(/^\/ratings\/(\d+)$/.exec(pathname)?.[1]));
    if (ownRating && pathname === "/ratings/9001") return json(200, ownRating);
    if (rating?.ok && !isRatingOff) return json(200, rating.data);
    if (pathname.startsWith("/riskgroups/")) return json(200, []);
    if (pathname.startsWith("/datalookups/")) return notes.handler(url, init);
    return json(404, {});
  });
  const slow = (async (url, init) => {
    if (String(url).endsWith(ACT)) await act;
    return api.fetch(url, init);
  }) as typeof api.fetch;
  return { ...api, fetch: act ? slow : api.fetch };
}
const withReason = (Reason: string) => [...threeRules(), rawRule(5120, [{ type: "Always Run" }], [{ type: "Refer", values: { Reason } }])];

const files: { name: string; blob: Blob }[] = [];
let last: Blob | undefined;
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  files.length = 0;
  URL.createObjectURL = vi.fn((blob: Blob) => ((last = blob), "blob:assist/1"));
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    if (last) files.push({ name: this.download, blob: last });
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const choose = (name: string | RegExp) => fireEvent.click(screen.getByRole("radio", { name }));
const pick = (insurerId: number) => fireEvent.change(screen.getByLabelText(INSURER_TEXT.insurer), { target: { value: String(insurerId) } });
const isOff = () => (screen.getByRole("button", { name: SPEC_TEXT.markdown }) as HTMLButtonElement).disabled && (screen.getByRole("button", { name: SPEC_TEXT.docx }) as HTMLButtonElement).disabled;
// The person looked for the names that Assist does not look for.
const tick = () => {
  const box = screen.queryByRole("checkbox", { name: INSURER_TEXT.looked }) as HTMLInputElement | null;
  if (box && !box.checked) fireEvent.click(box);
};
const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());
async function download(name: string): Promise<{ name: string; text: string }> {
  const before = files.length;
  press(name);
  await waitFor(() => expect(files).toHaveLength(before + 1));
  const file = files.at(-1)!;
  const bytes = await bytesOf(file.blob);
  return { name: file.name, text: name === SPEC_TEXT.docx ? check.docxTexts(bytes).join("\n") : new TextDecoder().decode(bytes) };
}
async function open(over: Over = {}) {
  const api = server(over);
  const view = render(<SpecificationPanel session={boundSession()} fetch={api.fetch} onSessionEnded={vi.fn()} scheme={{ schemeId: 40001, name: "Synthetic shops", version: "saved" }} />);
  press(SPEC_TEXT.read);
  await screen.findByRole("button", { name: SPEC_TEXT.markdown }, { timeout: 5_000 });
  return { api, ...view };
}
async function openFor(over: Over = {}) {
  const view = await open(over);
  choose(INSURER_TEXT.readers.insurer);
  pick(MUTUAL.insurerId);
  return view;
}
async function write() {
  press(SUMMARY_TEXT.start);
  await screen.findByRole("heading", { name: SUMMARY_TEXT.missing }, { timeout: 5_000 });
}
const acts = ({ calls }: ReturnType<typeof server>) => calls.filter(({ url }) => url.endsWith(ACT)).map(({ init }) => String(init.body));

describe("the choices", () => {
  it("start with the internal reader, and show no document for an insurer before the person picks one", async () => {
    await open();
    expect((screen.getByRole("radio", { name: INSURER_TEXT.readers.internal }) as HTMLInputElement).checked).toBe(true);
    choose(INSURER_TEXT.readers.insurer);
    expect((screen.getByLabelText(INSURER_TEXT.insurer) as HTMLSelectElement).value).toBe("");
    expect(screen.queryByRole("button", { name: SPEC_TEXT.markdown })).toBeNull();
    expect(screen.queryByRole("region", { name: "Rules" })).toBeNull();
    expect(screen.queryByRole("region", { name: SUMMARY_TEXT.title })).toBeNull();
    pick(MUTUAL.insurerId);
    expect(screen.getByRole("button", { name: "Rules (4)" })).toBeTruthy();
  });

  it("wait for the answer to the rating values, with no answer at the start", async () => {
    await openFor();
    const answers = [INSURER_TEXT.values.yes, INSURER_TEXT.values.no].map((name) => screen.getByRole("radio", { name }) as HTMLInputElement);
    expect(answers.map(({ checked }) => checked)).toEqual([false, false]);
    expect(isOff()).toBe(true);
    expect(screen.getByText(INSURER_TEXT.waitsValues, { exact: false })).toBeTruthy();
    choose(INSURER_TEXT.values.yes);
    tick();
    expect(isOff()).toBe(false);
    expect((await download(SPEC_TEXT.markdown)).text).toContain("This document holds rating values");
    choose(INSURER_TEXT.values.no);
    tick();
    const { text } = await download(SPEC_TEXT.markdown);
    expect(text).toContain("This document holds no rating values");
    expect(text).not.toContain("0.0375");
  });

  it("have no note at the start, and none that the person cannot pick", async () => {
    await openFor();
    choose(INSURER_TEXT.values.no);
    tick();
    const boxes = within(screen.getByRole("group", { name: INSURER_TEXT.notes })).getAllByRole("checkbox") as HTMLInputElement[];
    expect(boxes.map(({ checked, disabled }) => [checked, disabled])).toEqual([...Array(4).fill([false, false]), ...Array(3).fill([false, true])]);
    expect(screen.getByText(INSURER_TEXT.author)).toBeTruthy();
    fireEvent.click(boxes[3]!);
    const { text } = await download(SPEC_TEXT.markdown);
    expect(text).toContain("Made-up note on the rule");
    expect(text).not.toContain("Made-up note on the page");
    expect(text).not.toContain(AUTHOR);
  });

  it("show what stays out, with its insurer and the reason", async () => {
    await openFor();
    const list = screen.getByRole("region", { name: INSURER_TEXT.left });
    expect(list.textContent).toContain(`Rule 5103: Refers when the answer to “Shop type” is Alpaca. It belongs to ${FABRIKANT.name}.`);
    fireEvent.click(within(list).getByRole("button", { name: /^Show all/ }));
    expect(list.textContent).toContain("Endorsement 8105: UNK3: Cerulean wording.");
  });

  it("say that Assist knows no insurer of the scheme", async () => {
    await open({ insurers: [], rules: [] });
    choose(INSURER_TEXT.readers.insurer);
    // The endorsements and the documents name insurers whose names Assist could not read.
    expect(screen.getByText(INSURER_TEXT.none)).toBeTruthy();
    expect(screen.queryByRole("button", { name: SPEC_TEXT.docx })).toBeNull();
  });
});

describe("a change of the insurer", () => {
  const insurer = () => (screen.getByLabelText(INSURER_TEXT.insurer) as HTMLSelectElement).value;

  it("asks before it drops the answers and the decisions, also with no summary", async () => {
    await openFor();
    choose(INSURER_TEXT.values.yes);
    pick(FABRIKANT.insurerId);
    expect(screen.getByRole("alert").textContent).toContain(INSURER_TEXT.askDecisions);
    expect(insurer()).toBe(String(MUTUAL.insurerId));
    press(INSURER_TEXT.askInsurerKeep);
    expect((screen.getByRole("radio", { name: INSURER_TEXT.values.yes }) as HTMLInputElement).checked).toBe(true);
    pick(FABRIKANT.insurerId);
    press(INSURER_TEXT.askInsurer);
    expect(insurer()).toBe(String(FABRIKANT.insurerId));
    expect((screen.getByRole("radio", { name: INSURER_TEXT.values.yes }) as HTMLInputElement).checked).toBe(false);
  });

  it.each([false, true])("is not the build version: the decisions come back after it, and only a summary asks (summary: %s)", async (hasSummary) => {
    await openFor({ rules: withReason("Ask Quillon first") });
    choose(INSURER_TEXT.values.no);
    choose("Keep rule 5120");
    tick();
    if (hasSummary) await write();
    choose(INSURER_TEXT.readers.build);
    if (hasSummary) {
      expect(screen.getByRole("alert").textContent).toContain(INSURER_TEXT.askDone);
      expect(screen.getByRole("alert").textContent).not.toContain(INSURER_TEXT.askDecisions);
      press(INSURER_TEXT.askChange);
    }
    expect(screen.queryByRole("alert")).toBeNull();
    expect((screen.getByRole("radio", { name: INSURER_TEXT.readers.build }) as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByLabelText(INSURER_TEXT.insurer)).toBeNull();
    choose(INSURER_TEXT.readers.insurer);
    expect(insurer()).toBe(String(MUTUAL.insurerId));
    for (const name of [INSURER_TEXT.values.no, "Keep rule 5120"]) expect((screen.getByRole("radio", { name }) as HTMLInputElement).checked).toBe(true);
    expect(isOff()).toBe(false);
  });

  it("asks nothing when the person made no decision", async () => {
    await openFor();
    pick(FABRIKANT.insurerId);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(insurer()).toBe(String(FABRIKANT.insurerId));
  });
});

describe("the files", () => {
  it.each([SPEC_TEXT.markdown, SPEC_TEXT.docx])("have no data of another insurer and no internal id: %s", async (button) => {
    await openFor();
    choose(INSURER_TEXT.values.yes);
    tick();
    await write();
    const { name, text } = await download(button);
    expect(name).toMatch(/^product-specification-for-synthetic-mutual-limited-\d{4}-\d\d-\d\d\.(?:md|docx)$/);
    expect(text).toContain("The product covers synthetic shops.");
    expect(OTHERS.filter((other) => text.includes(other))).toEqual([]);
    expect([...INTERNAL_IDS, AUTHOR].filter((id) => new RegExp(`(?<![A-Za-z0-9])${id}(?![A-Za-z0-9])`).test(text))).toEqual([]);
  });

  it("do not come when the file has a name that no list showed", async () => {
    await openFor();
    choose(INSURER_TEXT.values.no);
    tick();
    vi.mocked(check.notShown).mockReturnValueOnce(["insurer “Quillon”"]);
    press(SPEC_TEXT.docx);
    expect((await screen.findByRole("alert")).textContent).toContain("insurer “Quillon”");
    expect(files).toEqual([]);
  });

  // Slice 19 Task 25.
  it("does not show in the viewer when the text has a name that no list showed, and waits as the download does", async () => {
    await openFor();
    const view = () => screen.getByRole("button", { name: "View Markdown" }) as HTMLButtonElement;
    expect([isOff(), view().disabled]).toEqual([true, true]);
    choose(INSURER_TEXT.values.no);
    tick();
    vi.mocked(check.notShown).mockReturnValueOnce(["insurer “Quillon”"]);
    fireEvent.click(view());
    expect((await screen.findByRole("alert")).textContent).toContain("insurer “Quillon”");
    expect(screen.queryByRole("dialog")).toBeNull();
    const shown = await viewFile("View Markdown");
    expect(files).toEqual([]);
    expect(shown).toEqual(await download(SPEC_TEXT.markdown));
    // Slice 19 Task 26: the Word file has the same check, and shows its facts only.
    vi.mocked(check.notShown).mockReturnValueOnce(["insurer “Quillon”"]);
    fireEvent.click(screen.getByRole("button", { name: SPEC_TEXT.view.docx }));
    expect((await screen.findByRole("alert")).textContent).toContain("insurer “Quillon”");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect((await viewWords(SPEC_TEXT.view.docx)).name).toMatch(/\.docx$/);
  });
});

describe("a match with another insurer", () => {
  const LEAVE = /^Leave/;
  const KEEP = /^Keep/;

  it("shows with its place, and stops the download until the person decides", async () => {
    await openFor({ rules: withReason("Ask Quillon first") });
    choose(INSURER_TEXT.values.no);
    tick();
    const list = screen.getByRole("region", { name: INSURER_TEXT.matches });
    expect(list.textContent).toContain("Ask Quillon first");
    // The place has the id that the person knows from SchemeServe.
    expect(list.textContent).toContain("Rule 5120");
    expect(list.textContent).toContain(QUILLON.name);
    expect([LEAVE, KEEP].map((name) => (screen.getByRole("radio", { name }) as HTMLInputElement).checked)).toEqual([false, false]);
    expect(isOff()).toBe(true);
    choose(LEAVE);
    expect(isOff()).toBe(false);
    for (const button of [SPEC_TEXT.markdown, SPEC_TEXT.docx]) {
      const { text } = await download(button);
      expect(text).not.toContain("Quillon");
      expect(text).toContain("Rules (4)");
    }
    choose(KEEP);
    expect((await download(SPEC_TEXT.docx)).text).toContain("Ask Quillon first");
  });

  it("asks again for a new text of the person in the summary", async () => {
    await openFor();
    choose(INSURER_TEXT.values.no);
    tick();
    await write();
    expect(isOff()).toBe(false);
    press(`${SUMMARY_TEXT.edit}: sentence 1`);
    const type = (value: string) => fireEvent.change(screen.getByLabelText(SUMMARY_TEXT.text), { target: { value } });
    type("It covers shops of Fabrikant.");
    expect(isOff()).toBe(true);
    choose(KEEP);
    expect(isOff()).toBe(false);
    type("It covers old shops of Fabrikant.");
    expect(isOff()).toBe(true);
    expect((screen.getByRole("radio", { name: KEEP }) as HTMLInputElement).checked).toBe(false);
    choose(LEAVE);
    expect((await download(SPEC_TEXT.markdown)).text).not.toContain("Fabrikant");
  });

  it("asks the person to look for a name that Assist does not know", async () => {
    await openFor({ insurers: [{ ...FABRIKANT, name: "" }, MUTUAL, QUILLON] });
    choose(INSURER_TEXT.values.no);
    expect(screen.getByText(/does not know the name of insurer 7005/)).toBeTruthy();
    expect(isOff()).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: INSURER_TEXT.looked }));
    expect(isOff()).toBe(false);
  });

  it("shows the amounts in the texts when the person wants no rating values, and can leave one out", async () => {
    await openFor();
    choose(INSURER_TEXT.values.no);
    tick();
    const list = screen.getByRole("region", { name: INSURER_TEXT.amounts });
    expect(list.textContent).toContain("The excess is 5% of the claim");
    expect(isOff()).toBe(false);
    fireEvent.click(within(list).getByRole("checkbox"));
    expect((await download(SPEC_TEXT.markdown)).text).not.toContain("5%");
    choose(INSURER_TEXT.values.yes);
    tick();
    expect(screen.queryByRole("region", { name: INSURER_TEXT.amounts })).toBeNull();
  });
});

describe("the summary", () => {
  it("of the internal document never goes into the version of an insurer, and the model gets the facts of this insurer only", async () => {
    const { api } = await open();
    await write();
    expect(acts(api)[0]).toContain("Alpaca");
    choose(INSURER_TEXT.readers.insurer);
    press(INSURER_TEXT.askChange);
    pick(MUTUAL.insurerId);
    choose(INSURER_TEXT.values.no);
    tick();
    expect(screen.queryByText("The product covers synthetic shops.")).toBeNull();
    expect((await download(SPEC_TEXT.markdown)).text).not.toContain("## Summary");
    await write();
    const body = acts(api)[1]!;
    expect([...OTHERS, ...INTERNAL_IDS, AUTHOR, "Made-up note"].filter((text) => body.includes(text))).toEqual([]);
    // It does not come back with the internal reader.
    choose(INSURER_TEXT.readers.internal);
    press(INSURER_TEXT.askChange);
    expect(screen.queryByText("The product covers synthetic shops.")).toBeNull();
  });

  it("goes only after a question when it has an edit", async () => {
    await openFor();
    choose(INSURER_TEXT.values.no);
    tick();
    await write();
    press(`${SUMMARY_TEXT.edit}: sentence 1`);
    fireEvent.change(screen.getByLabelText(SUMMARY_TEXT.text), { target: { value: "My text." } });
    pick(FABRIKANT.insurerId);
    expect(screen.getByRole("alert").textContent).toContain(INSURER_TEXT.ask(1));
    expect((screen.getByLabelText(INSURER_TEXT.insurer) as HTMLSelectElement).value).toBe(String(MUTUAL.insurerId));
    press(SPEC_TEXT.askKeep);
    expect((screen.getByLabelText(SUMMARY_TEXT.text) as HTMLTextAreaElement).value).toBe("My text.");
    choose(INSURER_TEXT.readers.internal);
    press(INSURER_TEXT.askChange);
    expect(screen.queryByLabelText(SUMMARY_TEXT.text)).toBeNull();
    expect((screen.getByRole("radio", { name: INSURER_TEXT.readers.internal }) as HTMLInputElement).checked).toBe(true);
  });
});

// The cases of the review (2026-12-27). Each one looks at the page or at the finished file.
describe("the cases of the review", () => {
  const LEAVE = /^Leave/;
  const KEEP = /^Keep/;
  const region = (name: string) => screen.getByRole("region", { name });
  const by = (id: number, Reason: string, conditions: Parameters<typeof rawRule>[1] = [{ type: "Always Run" }]) => rawRule(id, conditions, [{ type: "Refer", values: { Reason } }]);
  const tests = (question: string, testValue: string) => [{ type: "Get Answer", values: { QuestionName: question }, testValue }];
  const keepAll = () => screen.queryAllByRole("radio", { name: KEEP }).forEach((one) => fireEvent.click(one));
  const ready = () => (choose(INSURER_TEXT.values.no), keepAll(), tick());
  const bothTexts = async () => [(await download(SPEC_TEXT.markdown)).text, (await download(SPEC_TEXT.docx)).text];

  // sign is a part of the text of the match, or a word that the page asks the person to look for.
  it.each([
    ["Synthetic Mutual Limited", "Synthetic General Insurance Ltd", "Ask Synthetic General", "Ask Synthetic General"],
    ["Norvane Insurance", "Norvane General Insurance Ltd", "Ask Norvane General", "Ask Norvane General"],
    ["Synthetic Mutual Limited", "Fabrikant Fire & Marine plc", "Email claims@fabrikantcommercial.example", "claims@fabrikantcommercial.example"],
    ["Synthetic Mutual Limited", "Royal & Moon Alliance Insurance plc", "Ask Royal Moon first", "Ask Royal Moon first"],
    ["Synthetic Mutual Limited", "Royal & Moon Alliance Insurance plc", "Ask Royal &amp; Moon Alliance", "Moon Alliance"],
    ["Synthetic Mutual Limited", "Royal & Moon Alliance Insurance plc", "Ask Royal first", "“Royal”"],
    ["Synthetic Mutual Limited", "Q Z Insurance Ltd T/A Norvane", "Ask Norvane first", "Ask Norvane first"],
    ["Synthetic Mutual Limited", "Q Z Insurance Ltd trading as Norvane", "Ask Norvane first", "Ask Norvane first"],
    ["Synthetic Mutual Limited", "AQ UK Ltd", "Ask AQ first", "“AQ”"],
    ["Synthetic Mutual Limited", "ZQ Amberline", "Ask Amberline first", "Ask Amberline first"],
  ])("for %s, a name of %s shows, or the person must look for it: %s", async (own, name, reason, sign) => {
    await openFor({ insurers: [{ ...MUTUAL, name: own }, { ...FABRIKANT, name }], rules: [by(5101, reason)] });
    choose(INSURER_TEXT.values.no);
    expect(`${region(INSURER_TEXT.matches).textContent}${region(INSURER_TEXT.words).textContent}`).toContain(sign);
    expect(isOff()).toBe(true);
  });

  const askedSet = () =>
    threeSet(({ questionPages: [page] }) => {
      const like = page!.questions.find(({ formName }) => formName === "ShopType")!;
      page!.questions.push({ ...like, formName: "PreferredInsurer", text: "Preferred insurer", options: [{ key: "1", value: "Panel A" }, { key: "2", value: "Panel B" }] });
      const [trigger] = page!.questionTriggers;
      page!.questionTriggers.push({ ...trigger!, rules: [{ ...trigger!.rules[0]!, testQuestionName: "PreferredInsurer", testValue: "Panel B" }] });
    });
  const asked: Over = { set: askedSet(), rules: [by(5101, "Capacity ends", tests("PreferredInsurer", "Panel B")), by(5102, "Bad losses", tests("PreferredInsurer", "Panel A")), by(5103, "Terms", tests("ShopType", "Quillon")), by(5104, "Stays", tests("ShopType", "Retail"))] };

  it("asks for a decision on the rules, the triggers, and the options of a question about an insurer", async () => {
    await openFor(asked);
    choose(INSURER_TEXT.values.no);
    tick();
    const list = region(INSURER_TEXT.matches);
    for (const text of ["“Preferred insurer”", "Panel A", "Panel B", "Capacity ends", "Bad losses", "Refers when the answer to “Preferred insurer” is Panel B"]) expect(list.textContent).toContain(text);
    for (const name of ["Leave out rule 5101", "Keep rule 5101", "Keep question PreferredInsurer"]) expect((within(list).getByRole("radio", { name }) as HTMLInputElement).checked).toBe(false);
    expect(isOff()).toBe(true);
    // The value is the name of another insurer, so that rule has no choice.
    expect(region(INSURER_TEXT.left).textContent).toContain("Rule 5103");
    fireEvent.click(within(list).getByRole("button", { name: "Keep all 4" }));
    for (const text of await bothTexts()) {
      for (const own of ["Capacity ends", "Bad losses", "Stays", "Panel A"]) expect(text).toContain(own);
      expect(text).not.toMatch(/Terms|Quillon/);
    }
    fireEvent.click(within(list).getByRole("button", { name: "Leave out all 4" }));
    tick();
    expect(screen.getByRole("button", { name: "Rules (1)" })).toBeTruthy();
    for (const text of await bothTexts()) expect(text).not.toMatch(/Capacity ends|Bad losses|Preferred insurer|Panel/);
  });

  it.each(["PreferredInsurer", "Panel"])("gives no rate and no name when a rating tests a question that the person leaves out: %s", async (formName) => {
    const set = threeSet(({ questionPages: [page] }) => void page!.questions.push({ ...page!.questions[1]!, formName, text: "Preferred insurer", options: [{ key: "1", value: "Group A" }, { key: "2", value: "Group B" }] }));
    await openFor({ set, rating: rawRating(9001, [{ name: "Answer", parameter: formName, value: "Group B" }], [{ name: "SetRate", parameter: "BasicPremiumTotal", value: "0.0375" }], { insurerId: 7041 }) });
    choose(INSURER_TEXT.values.yes);
    choose(LEAVE);
    tick();
    const { textContent } = region(INSURER_TEXT.left);
    expect(textContent).toContain(`Rating 9001, table 1, row 1: Answer ${formName} Group B. It names an item that the document does not have.`);
    for (const text of await bothTexts()) {
      expect(text).toContain("This document does not have the values of this rating.");
      expect(text).not.toMatch(/Group B|PreferredInsurer|Panel/);
    }
  });

  it("asks for a decision on a question about an insurer with no options, and lists the word in a reason", async () => {
    const set = threeSet(({ questionPages: [page] }) => void Object.assign(page!.questions[0]!, { text: "Preferred insurer", helpText: "Panel A writes shops" }));
    await openFor({ set, rules: [by(5101, "Panel B has no capacity for this")] });
    choose(INSURER_TEXT.values.no);
    const list = region(INSURER_TEXT.matches);
    expect(within(list).getByRole("group", { name: "question “Preferred insurer” about an insurer" }).textContent).toContain("Panel A writes shops");
    expect(within(region(INSURER_TEXT.words)).getByRole("group", { name: "“panel”: 2 places" }).textContent).toContain("Panel B has no capacity for this");
    keepAll();
    expect(isOff()).toBe(true);
    tick();
    expect(isOff()).toBe(false);
  });

  it("says in the summary on the page that no rule of this document declines, and gives the reason of a hidden part in words that are true", async () => {
    await openFor({ rules: [], endorsements: [], rating: rawRating(9001, [{ name: "HasTag", value: "Old" }, { name: "Formula", parameter: "[Record.RecordType] = 1", value: "true" }], [{ name: "SetRate", parameter: "BasicPremiumTotal", value: "0.0375" }], { insurerId: 7041 }) });
    choose(INSURER_TEXT.values.yes);
    const { textContent } = region(INSURER_TEXT.left);
    expect(textContent).toContain("HasTag Old. It uses something that this document cannot explain.");
    expect(textContent).toContain("[Record.RecordType] = 1 true. It uses a field of the case record.");
    await write();
    const summary = region(SUMMARY_TEXT.title).textContent;
    for (const line of ["No rule in this document only declines.", "No rule in this document refers or declines.", "Assist found no endorsement with the word in this document."]) expect(summary).toContain(line);
    expect(summary).not.toContain("that Assist read, and that");
  });

  it("shows equal places one time with a count", async () => {
    await openFor({ insurers: [MUTUAL, { ...FABRIKANT, name: "Fire Insurance" }], rules: Array.from({ length: 9 }, (_, index) => by(5101 + index, "Has no fire alarm")) });
    const word = within(region(INSURER_TEXT.words)).getByRole("group", { name: "“Fire”: 9 places" });
    fireEvent.click(within(word).getByRole("button", { name: INSURER_TEXT.normalUse(9) }));
    expect(within(word).getAllByRole("listitem").map(({ textContent }) => textContent)).toEqual(["Reason: Has no fire alarm (9 times)"]);
  });

  it("can make a file after a fault before the start of the writer", async () => {
    await openFor();
    ready();
    vi.spyOn(pageWork, "pause").mockRejectedValueOnce(new Error("broken"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    press(SPEC_TEXT.markdown);
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect((await download(SPEC_TEXT.markdown)).text).toContain("Product specification for");
  });

  it("shows the names of a word first, keeps its normal uses closed, and says which places are new after the tick", async () => {
    await openFor({ insurers: [MUTUAL, { ...FABRIKANT, name: "Fire Shop Insurance" }], rules: [by(5101, "Ask Shop first"), by(5102, "The shop is old")] });
    choose(INSURER_TEXT.values.no);
    const list = region(INSURER_TEXT.words);
    expect(list.textContent).toContain("Not in the document: “Fire”.");
    const word = () => within(list).getByRole("group", { name: /^“Shop”/ });
    const lines = () => within(word()).getAllByRole("listitem").map(({ textContent }) => textContent);
    expect(lines()).toEqual(["Reason: Ask Shop first"]);
    fireEvent.click(within(word()).getByRole("button", { name: /places in normal use$/ }));
    expect(lines().length).toBeGreaterThan(5);
    expect(word().textContent).toContain("Your shop");
    expect(isOff()).toBe(true);
    tick();
    expect(isOff()).toBe(false);
    await write();
    expect(isOff()).toBe(false);
    press(`${SUMMARY_TEXT.edit}: sentence 1`);
    const type = (value: string) => fireEvent.change(screen.getByLabelText(SUMMARY_TEXT.text), { target: { value } });
    type("It covers fire.");
    expect(isOff()).toBe(false);
    type("It covers old Shop.");
    expect(isOff()).toBe(true);
    expect(list.textContent).toContain(INSURER_TEXT.changed(1));
    expect(lines()[0]).toBe(`${INSURER_TEXT.isNew} It covers old Shop.`);
    // A place that goes away clears nothing.
    tick();
    type("It covers.");
    expect(isOff()).toBe(false);
    expect(list.textContent).not.toContain(INSURER_TEXT.changed(1));
  });

  it("asks for a look at the first word of a sentence in a reason and in an edited sentence, and not in a sentence of the model", async () => {
    await openFor({ insurers: [MUTUAL, QUILLON, { ...FABRIKANT, name: "Fire Shop Insurance" }], rules: [by(5101, "Shop declines this")], sentences: ["Shops have cover."] });
    choose(INSURER_TEXT.values.no);
    const lines = () => within(within(region(INSURER_TEXT.words)).getByRole("group", { name: /^“Shop”/ })).getAllByRole("listitem").map(({ textContent }) => textContent);
    expect(lines()).toEqual(["Reason: Shop declines this"]);
    tick();
    await write();
    expect(isOff()).toBe(false);
    press(`${SUMMARY_TEXT.edit}: sentence 1`);
    fireEvent.change(screen.getByLabelText(SUMMARY_TEXT.text), { target: { value: "Shop has no capacity." } });
    expect(isOff()).toBe(true);
    expect(lines()).toEqual([`${INSURER_TEXT.isNew} Shop has no capacity.`, "Reason: Shop declines this"]);
  });

  it("needs no tick for a word with normal uses only, and says what the closed list can hold", async () => {
    await openFor({ insurers: [MUTUAL, QUILLON, { ...FABRIKANT, name: "Fire Shop Insurance" }], rules: [by(5101, "The shop is old")] });
    choose(INSURER_TEXT.values.no);
    expect(within(region(INSURER_TEXT.words)).getByRole("group", { name: /^“Shop”/ }).textContent).toContain(INSURER_TEXT.noTick);
    expect(screen.queryByRole("checkbox", { name: INSURER_TEXT.looked })).toBeNull();
    expect(isOff()).toBe(false);
  });

  it("needs no tick when no word has a place", async () => {
    await openFor();
    choose(INSURER_TEXT.values.no);
    expect(region(INSURER_TEXT.words).textContent).toContain("Not in the document: “Fire”, “Marine”.");
    expect(screen.queryByRole("checkbox", { name: INSURER_TEXT.looked })).toBeNull();
    expect(isOff()).toBe(false);
  });

  it("leaves out the whole rule, and the numbers and the counts follow", async () => {
    await openFor({ rules: [by(5101, "Ask Quillon first"), by(5102, "Second reason")] });
    choose(INSURER_TEXT.values.no);
    choose(LEAVE);
    tick();
    expect(screen.getByRole("button", { name: "Rules (1)" })).toBeTruthy();
    for (const text of await bothTexts()) {
      expect(text).toContain("Rule 1");
      expect(text).not.toMatch(/Rule 2|Quillon|Left out by the sender/);
      expect(text).toContain("leaves out 1 rule of the scheme");
    }
    // The person can still see the choice and change it.
    choose(KEEP);
    expect(screen.getByRole("button", { name: "Rules (2)" })).toBeTruthy();
  });

  it("sends the facts to the model only after each decision, and with no text that the person left out", async () => {
    const { api } = await openFor({ rules: [by(5101, "Quillon lost its capacity"), by(5102, "Second reason")] });
    choose(INSURER_TEXT.values.no);
    fireEvent.click(screen.getByRole("button", { name: SUMMARY_TEXT.start }));
    expect(acts(api)).toEqual([]);
    choose(LEAVE);
    await write();
    expect(acts(api)).toHaveLength(1);
    expect(acts(api)[0]).not.toContain("Quillon");
    // A change of the decision gives other facts.
    press(`${SUMMARY_TEXT.edit}: sentence 1`);
    fireEvent.change(screen.getByLabelText(SUMMARY_TEXT.text), { target: { value: "My text." } });
    choose(KEEP);
    expect(screen.getByRole("alert").textContent).toContain(INSURER_TEXT.ask(1));
    press(INSURER_TEXT.askChange);
    expect(screen.queryByLabelText(SUMMARY_TEXT.text)).toBeNull();
  });

  it("shows each place of a name in a long text", async () => {
    const body = `<p>Ask Quillon for a form. ${"Made-up filler text. ".repeat(30)}The Quillon rate is bad. ${"More filler text. ".repeat(30)}</p>`;
    await openFor({ endorsements: [endorsement(8101, 0, { identifier: "GEN1", title: "General", body })] });
    const { textContent } = region(INSURER_TEXT.matches);
    expect(textContent).toContain("Ask Quillon for a form");
    expect(textContent).toContain("The Quillon rate is bad");
  });

  it("does not use a decision on an amount after the answer Yes", async () => {
    await openFor();
    choose(INSURER_TEXT.values.no);
    fireEvent.click(within(region(INSURER_TEXT.amounts)).getByRole("checkbox"));
    choose(INSURER_TEXT.values.yes);
    keepAll();
    tick();
    expect((await download(SPEC_TEXT.markdown)).text).toContain("The excess is 5% of the claim");
  });

  const manyRules = (count: number) => Array.from({ length: count }, (_, index) => by(50000 + index, `Made-up reason ${index}`));
  const code = (identifier: string) => [...threeEndorsements(), endorsement(8300, 7005, { identifier, title: "Obsidian terms" })];
  it.each<[string, Over]>([
    ["the code 101 and 101 rules", { rules: manyRules(101), endorsements: code("101") }],
    ["a document with the name Facts", { documents: [...threeDocuments(), { ...template(8400), name: "Facts", insurerId: 7005 }] }],
    ["a document with the name Document templates", { documents: [...threeDocuments(), { ...template(8400), name: "Document templates", insurerId: 7005 }] }],
    ["the insurer Record Insurance", { insurers: [MUTUAL, { ...FABRIKANT, name: "Record Insurance" }] }],
    ["the insurer Sender Ltd", { insurers: [MUTUAL, { ...FABRIKANT, name: "Sender Ltd" }] }],
  ])("the words of Assist do not stop the file: %s", async (_name, over) => {
    await openFor(over);
    ready();
    for (const text of await bothTexts()) expect(text).toContain("Product specification for");
  });

  it.each<[string, Over, number]>([
    ["Shop Insurance", { insurers: [MUTUAL, { ...FABRIKANT, name: "Shop Insurance" }] }, 0],
    ["Fire Insurance Ltd", { insurers: [MUTUAL, { ...FABRIKANT, name: "Fire Insurance Ltd" }] }, 0],
    ["the code SHOP", { endorsements: code("SHOP") }, 0],
    ["the codes 101 to 120", { rules: manyRules(120), endorsements: Array.from({ length: 20 }, (_, index) => endorsement(8200 + index, 7005, { identifier: String(101 + index), title: `Obsidian terms ${index}` })) }, 0],
  ])("a normal word or a short number gives few false matches: %s", async (_name, over, count) => {
    await openFor(over);
    expect(within(region(INSURER_TEXT.matches)).queryAllByRole("radio", { name: KEEP })).toHaveLength(count);
    // The page has the word, with its places or in the line of the words with no place.
    expect(region(INSURER_TEXT.words).textContent).toMatch(/“(?:Shop|Fire|SHOP|101)”/);
  });

  it("puts the matches of one name together, and one decision needs all the texts in view", async () => {
    await openFor({ rules: Array.from({ length: 25 }, (_, index) => by(5201 + index, `Ask Quillon ${index}`)) });
    const list = region(INSURER_TEXT.matches);
    expect(within(list).queryByRole("button", { name: /^Leave out all/ })).toBeNull();
    fireEvent.click(within(list).getByRole("button", { name: /^Show all/ }));
    fireEvent.click(within(list).getByRole("button", { name: "Leave out all 25" }));
    expect(screen.getByRole("button", { name: "Rules (0)" })).toBeTruthy();
  });

  it("says that Assist does not know an insurer from the past", async () => {
    await openFor();
    expect(region(INSURER_TEXT.matches).textContent).toMatch(/insurer from the past/);
  });

  it("says that a part of this insurer was not read, with no name of another insurer", async () => {
    await openFor({ isRatingOff: true });
    ready();
    for (const text of await bothTexts()) {
      expect(text).toContain("1 part was not read in full: Ratings.");
      expect(text).toContain("Ratings (not read in full)");
      expect(text).not.toMatch(/Fabrikant|Quillon|9001/);
    }
  });

  it("does not tell by its form that something is hidden", async () => {
    await openFor();
    choose(INSURER_TEXT.values.yes);
    keepAll();
    tick();
    const { text } = await download(SPEC_TEXT.markdown);
    expect(text).not.toMatch(/sender can tell|an item that this document|Environment|Type in SchemeServe|SetRate|FirstPremium/);
    expect(text.match(/Claims free discount/g)).toHaveLength(1);
  });

  it("leaves out a rule that is off, and says so on the page only", async () => {
    await openFor({ rules: [by(5101, "First reason"), { ...(by(5102, "Old reason") as object), enabled: false }] });
    ready();
    expect(region(INSURER_TEXT.left).textContent).toMatch(/Rule 5102: .*off/);
    expect((await download(SPEC_TEXT.markdown)).text).not.toContain("Old reason");
  });

  it("clears the line about the file after a change of the insurer, and makes no file for the insurer before", async () => {
    await openFor();
    ready();
    const { name } = await download(SPEC_TEXT.markdown);
    expect(screen.getByText(SPEC_TEXT.done(name))).toBeTruthy();
    pick(FABRIKANT.insurerId);
    press(INSURER_TEXT.askInsurer);
    expect(screen.queryByText(SPEC_TEXT.done(name))).toBeNull();
    pick(MUTUAL.insurerId);
    ready();
    press(SPEC_TEXT.markdown);
    press(SPEC_TEXT.docx);
    pick(FABRIKANT.insurerId);
    press(INSURER_TEXT.askInsurer);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(files).toHaveLength(1);
  });

  it("makes one file for two fast clicks", async () => {
    await openFor();
    ready();
    press(SPEC_TEXT.markdown);
    press(SPEC_TEXT.docx);
    await waitFor(() => expect(files).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(files).toHaveLength(1);
  });

  it("does not show an answer that comes after a change of the insurer", async () => {
    let release = () => undefined as void;
    await openFor({ act: new Promise<void>((resolve) => (release = resolve)) });
    ready();
    press(SUMMARY_TEXT.start);
    pick(QUILLON.insurerId);
    expect(screen.getByRole("alert").textContent).toContain(INSURER_TEXT.askRun);
    press(INSURER_TEXT.askChange);
    release();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(screen.queryByText("The product covers synthetic shops.")).toBeNull();
    ready();
    expect((await download(SPEC_TEXT.markdown)).text).not.toContain("## Summary");
  });

  it("asks again after a change of the insurer and back", async () => {
    await openFor({ rules: [by(5101, "Ask Quillon first")] });
    ready();
    expect(isOff()).toBe(false);
    pick(FABRIKANT.insurerId);
    press(INSURER_TEXT.askInsurer);
    pick(MUTUAL.insurerId);
    choose(INSURER_TEXT.values.no);
    tick();
    expect(isOff()).toBe(true);
    expect((screen.getByRole("radio", { name: KEEP }) as HTMLInputElement).checked).toBe(false);
  });
});

// The cases of the look in the browser (2026-12-27).
describe("the use of the page", () => {
  const region = (name: string) => screen.getByRole("region", { name });
  const radio = (name: string) => screen.getByRole("radio", { name }) as HTMLInputElement;
  const by = (id: number, Reason: string) => rawRule(id, [{ type: "Always Run" }], [{ type: "Refer", values: { Reason } }]);
  const edit = (value = "My text.") => {
    press(`${SUMMARY_TEXT.edit}: sentence 1`);
    fireEvent.change(screen.getByLabelText(SUMMARY_TEXT.text), { target: { value } });
  };
  const order = (...nodes: HTMLElement[]) => nodes.every((node, index) => index === 0 || (nodes[index - 1]!.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);

  it("asks for a decision on each sentence with a warning, and the files have no warning", async () => {
    await openFor({ sentences: ["The product is for Wholesale shops."] });
    choose(INSURER_TEXT.values.no);
    tick();
    await write();
    expect(isOff()).toBe(true);
    const summary = region(SUMMARY_TEXT.title);
    expect(within(summary).getByRole("heading", { level: 2 }).textContent).toContain(INSURER_TEXT.open(1));
    expect([radio(INSURER_TEXT.keepSentence).checked, radio(INSURER_TEXT.leaveSentence).checked]).toEqual([false, false]);
    press(INSURER_TEXT.waitsWarnings(1));
    expect(within(summary).getAllByRole("radio")).toContain(document.activeElement);
    choose(INSURER_TEXT.keepSentence);
    expect(isOff()).toBe(false);
    const { text } = await download(SPEC_TEXT.markdown);
    expect(text).toContain("The product is for Wholesale shops.");
    expect(text).not.toMatch(/Warning|Check this sentence|Assist refused/);
    choose(INSURER_TEXT.leaveSentence);
    for (const button of [SPEC_TEXT.markdown, SPEC_TEXT.docx]) expect((await download(button)).text).not.toContain("Wholesale shops");
    // A new text asks again.
    edit("It is for a Wholesale shop.");
    expect(isOff()).toBe(true);
  });

  it("does not ask for a decision on a warning in the internal version", async () => {
    await open({ sentences: ["The product is for Wholesale shops."] });
    await write();
    expect(screen.queryByRole("radio", { name: INSURER_TEXT.keepSentence })).toBeNull();
    expect((await download(SPEC_TEXT.markdown)).text).toContain("Warning on the sentence above");
  });

  it.each<[string, () => HTMLElement, () => void]>([
    ["the insurer", () => screen.getByLabelText(INSURER_TEXT.insurer), () => pick(FABRIKANT.insurerId)],
    ["the rating values", () => radio(INSURER_TEXT.values.yes), () => choose(INSURER_TEXT.values.yes)],
    ["a note", () => within(screen.getByRole("group", { name: INSURER_TEXT.notes })).getAllByRole("checkbox")[0]!, () => fireEvent.click(within(screen.getByRole("group", { name: INSURER_TEXT.notes })).getAllByRole("checkbox")[0]!)],
    ["a decision", () => radio("Leave out rule 5101"), () => choose("Leave out rule 5101")],
    ["an amount", () => within(region(INSURER_TEXT.amounts)).getAllByRole("checkbox")[0]!, () => fireEvent.click(within(region(INSURER_TEXT.amounts)).getAllByRole("checkbox")[0]!)],
    ["the reader", () => radio(INSURER_TEXT.readers.internal), () => choose(INSURER_TEXT.readers.internal)],
  ])("asks beside the control, takes the focus, and gives it back: %s", async (_name, control, change) => {
    await openFor({ rules: [by(5101, "Ask Quillon first")] });
    choose(INSURER_TEXT.values.no);
    choose("Keep rule 5101");
    tick();
    await write();
    edit();
    change();
    const question = screen.getByRole("alert");
    expect(document.activeElement).toBe(question);
    // The question stands directly after its control: in the same list item, group, or paragraph.
    expect((control().closest("li, fieldset, .spec__control") as HTMLElement).contains(question)).toBe(true);
    press(SPEC_TEXT.askKeep);
    expect(document.activeElement).toBe(control());
    expect(screen.queryByRole("alert")).toBeNull();
    change();
    press(INSURER_TEXT.askChange);
    expect(document.activeElement).toBe(control());
    expect(screen.queryByLabelText(SUMMARY_TEXT.text)).toBeNull();
  });

  it("asks before a new read that drops the decisions for one insurer", async () => {
    await openFor({ rules: [by(5101, "Ask Quillon first")] });
    choose(INSURER_TEXT.values.no);
    press(SPEC_TEXT.again);
    expect(screen.getByRole("alertdialog").textContent).toContain("You have decisions for one insurer. Read the scheme again?");
    press("Stay here");
    expect((screen.getByRole("radio", { name: INSURER_TEXT.values.no }) as HTMLInputElement).checked).toBe(true);
    // A download has the document, and not the decisions.
    choose("Keep rule 5101");
    tick();
    press(SPEC_TEXT.markdown);
    await waitFor(() => expect(files).toHaveLength(1));
    press(SPEC_TEXT.again);
    expect(screen.getByRole("alertdialog").textContent).toContain("You have decisions for one insurer. Read the scheme again?");
    press("Stay here");
  });

  it("gives the focus back after the question of a new read", async () => {
    await open();
    await write();
    edit();
    screen.getByRole("button", { name: SPEC_TEXT.again }).focus();
    press(SPEC_TEXT.again);
    press("Stay here");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: SPEC_TEXT.again }));
    press(SPEC_TEXT.again);
    leaveWork();
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
    await screen.findByRole("button", { name: SPEC_TEXT.markdown }, { timeout: 5_000 });
  });

  it("keeps the focus after a download, and moves it to the first new line after “Show all”", async () => {
    await openFor({ rules: Array.from({ length: 25 }, (_, index) => by(5201 + index, `Ask Quillon ${index}`)) });
    choose(INSURER_TEXT.values.no);
    const list = region(INSURER_TEXT.matches);
    fireEvent.click(within(list).getByRole("button", { name: /^Show all/ }));
    expect(document.activeElement!.textContent).toContain("Rule 5221");
    fireEvent.click(within(list).getByRole("button", { name: "Keep all 25" }));
    tick();
    const button = screen.getByRole("button", { name: SPEC_TEXT.markdown });
    button.focus();
    press(SPEC_TEXT.markdown);
    expect((button as HTMLButtonElement).disabled).toBe(false);
    await waitFor(() => expect(files).toHaveLength(1));
    expect(document.activeElement).toBe(button);
  });

  it("says beside the answer Yes which ratings have no values, and why", async () => {
    await openFor({ rating: rawRating(9001, [{ name: "Answer", parameter: "GoneQuestion", value: "Yes" }], [{ name: "SetRate", parameter: "BasicPremiumTotal", value: "0.0375" }], { insurerId: 7041 }) });
    const answers = () => screen.getByRole("group", { name: new RegExp(`^${INSURER_TEXT.hasValues.replace("?", "\\?")}`) }).textContent;
    expect(answers()).not.toContain("no values in the document");
    choose(INSURER_TEXT.values.yes);
    expect(answers()).toContain("1 of 1 rating has no values in the document.");
    expect(answers()).toContain("Rating 9001, table 1, row 1: Answer GoneQuestion Yes. It names an item that the document does not have.");
    expect(answers()).not.toMatch(/9002|9003|Fabrikant|Quillon/);
    choose(INSURER_TEXT.values.no);
    expect(answers()).not.toContain("no values in the document");
  });

  it("has the words after the summary and directly above the downloads, and each reason goes to its first open item", async () => {
    await openFor({ insurers: [MUTUAL, QUILLON, { ...FABRIKANT, name: "Fire Shop Insurance" }], rules: [by(5101, "Ask Shop and Quillon first"), by(5102, "Ask Quillon again")] });
    expect(order(region(INSURER_TEXT.matches), region(INSURER_TEXT.amounts), region(SUMMARY_TEXT.title), region(INSURER_TEXT.words), screen.getByRole("button", { name: SPEC_TEXT.markdown }), region("Rules"))).toBe(true);
    const title = (name: string) => within(region(name)).getByRole("heading", { level: 2 }).textContent;
    expect(title(INSURER_TEXT.matches)).toContain(INSURER_TEXT.open(2));
    expect(title(INSURER_TEXT.words)).toContain(INSURER_TEXT.open(1));
    press(INSURER_TEXT.waitsValues);
    expect(document.activeElement).toBe(radio(INSURER_TEXT.values.yes));
    choose(INSURER_TEXT.values.no);
    choose("Keep rule 5101");
    expect(title(INSURER_TEXT.matches)).toContain(INSURER_TEXT.open(1));
    press(INSURER_TEXT.waitsMatches(1));
    expect(document.activeElement).toBe(radio("Leave out rule 5102"));
    expect((document.activeElement!.closest("li") as HTMLElement).textContent).toContain(INSURER_TEXT.isOpen);
    choose("Keep rule 5102");
    expect(title(INSURER_TEXT.matches)).not.toContain("open");
    press(INSURER_TEXT.waitsLooked);
    expect(document.activeElement).toBe(within(region(INSURER_TEXT.words)).getByRole("group", { name: /^“Shop”/ }));
    tick();
    expect(title(INSURER_TEXT.words)).not.toContain("open");
    expect(isOff()).toBe(false);
  });

  it("goes to “Show all” when the open items are not in view", async () => {
    await openFor({ rules: Array.from({ length: 21 }, (_, index) => by(5201 + index, `Ask Quillon ${index}`)) });
    choose(INSURER_TEXT.values.no);
    screen.getAllByRole("radio", { name: /^Keep/ }).forEach((one) => fireEvent.click(one));
    press(INSURER_TEXT.waitsMatches(1));
    expect(document.activeElement).toBe(within(region(INSURER_TEXT.matches)).getByRole("button", { name: /^Show all/ }));
  });

  it("shows an item that the person kept and then left out in the amounts, with that place", async () => {
    await openFor({ rules: [by(5101, "Ask Quillon for £250")] });
    choose(INSURER_TEXT.values.no);
    choose("Keep rule 5101");
    const amount = () => within(region(INSURER_TEXT.amounts)).getByRole("checkbox", { name: "Leave out rule 5101" });
    fireEvent.click(amount());
    const list = region(INSURER_TEXT.matches);
    expect(list.textContent).toContain("Ask Quillon for £250");
    expect(list.textContent).toContain(INSURER_TEXT.leftIn(INSURER_TEXT.amounts));
    expect(isOff()).toBe(false);
    fireEvent.click(amount());
    expect(radio("Keep rule 5101").checked).toBe(true);
    // The reverse way.
    choose("Leave out rule 5101");
    expect(region(INSURER_TEXT.amounts).textContent).toContain(INSURER_TEXT.leftIn(INSURER_TEXT.matches));
  });

  const summaryOf = () => region(SUMMARY_TEXT.title);
  it("asks also before the loss of a summary with no edits, and says after the change that the document has no summary", async () => {
    await openFor({ rules: [by(5101, "Ask Quillon first")] });
    choose(INSURER_TEXT.values.no);
    choose("Keep rule 5101");
    tick();
    await write();
    choose("Leave out rule 5101");
    expect(screen.getByRole("alert").textContent).toContain(INSURER_TEXT.askDone);
    press(SPEC_TEXT.askKeep);
    expect(within(summaryOf()).getByText("The product covers synthetic shops.")).toBeTruthy();
    expect(screen.queryByText(INSURER_TEXT.dropped)).toBeNull();
    choose("Leave out rule 5101");
    press(INSURER_TEXT.askChange);
    const line = screen.getByText(INSURER_TEXT.dropped);
    // It stands in the block that stays in view.
    expect(line.closest(".spec__send")).toBeTruthy();
    // The line goes with a new summary.
    await write();
    expect(screen.queryByText(INSURER_TEXT.dropped)).toBeNull();
    choose("Keep rule 5101");
    press(INSURER_TEXT.askChange);
    tick();
    // The line also goes with a download.
    await download(SPEC_TEXT.markdown);
    expect(screen.queryByText(INSURER_TEXT.dropped)).toBeNull();
  });

  it("does not ask about a run that gave no answer", async () => {
    await openFor();
    choose(INSURER_TEXT.values.no);
    choose(INSURER_TEXT.values.yes);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(INSURER_TEXT.dropped)).toBeNull();
  });

  it("keeps the question until the person answers, also when the run ends", async () => {
    let release = () => undefined as void;
    await openFor({ act: new Promise<void>((resolve) => (release = resolve)) });
    choose(INSURER_TEXT.values.no);
    tick();
    press(SUMMARY_TEXT.start);
    choose(INSURER_TEXT.values.yes);
    const question = screen.getByRole("alert");
    expect(question.textContent).toContain(INSURER_TEXT.askRun);
    release();
    await screen.findByRole("heading", { name: SUMMARY_TEXT.missing }, { timeout: 5_000 });
    expect(screen.getByRole("alert")).toBe(question);
    expect(question.textContent).toContain(INSURER_TEXT.askDone);
    expect(question.textContent).not.toContain(INSURER_TEXT.askRun);
    expect(document.activeElement).toBe(question);
    expect(radio(INSURER_TEXT.values.yes).checked).toBe(false);
    press(SPEC_TEXT.askKeep);
    expect(within(summaryOf()).getByText("The product covers synthetic shops.")).toBeTruthy();
  });

  it("does not lose another decision that the person makes while the question is open", async () => {
    await openFor({ rules: [by(5101, "Ask Quillon first"), by(5102, "Ask Quillon again")], sentences: ["The product is for shops."] });
    choose(INSURER_TEXT.values.no);
    fireEvent.click(screen.getByRole("button", { name: "Keep all 2" }));
    tick();
    await write();
    choose("Leave out rule 5101");
    tick();
    press(INSURER_TEXT.askChange);
    expect(radio("Leave out rule 5101").checked).toBe(true);
    expect(radio("Keep rule 5102").checked).toBe(true);
  });

  it("shows a sentence that the person left out as left out, and takes the warning colour away after a decision", async () => {
    await openFor({ sentences: ["The product is for Wholesale shops."] });
    choose(INSURER_TEXT.values.no);
    tick();
    await write();
    const warning = () => within(summaryOf()).getByText(SUMMARY_TEXT.warning).closest("p")!;
    expect(warning().className).toContain("spec__warning");
    choose(INSURER_TEXT.keepSentence);
    expect(warning().className).not.toContain("spec__warning");
    expect(summaryOf().textContent).not.toContain(INSURER_TEXT.leftSentence);
    choose(INSURER_TEXT.leaveSentence);
    const left = within(summaryOf()).getByText(INSURER_TEXT.leftSentence).closest("p")!;
    expect(left.querySelector("del")!.textContent).toBe("The product is for Wholesale shops.");
    expect(warning().className).not.toContain("spec__warning");
  });
});
