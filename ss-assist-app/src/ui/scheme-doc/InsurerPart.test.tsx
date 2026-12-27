// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { boundSession } from "../../../test/bound-session";
import { rawRule } from "../../../test/chat-reads";
import { fakeFetch, json } from "../../../test/fake-fetch";
import { fakeLookups } from "../../../test/fake-lookups";
import { notesLookup } from "../../../test/scheme-facts";
import { AUTHOR, FABRIKANT, INTERNAL_IDS, MUTUAL, OTHERS, QUILLON, threeDocuments, threeEndorsements, threeNotes, threeReads, threeRules, threeSet } from "../../../test/three-insurers";
import { NOTES_COLUMNS } from "../../domain/notes/table";
import * as check from "../../domain/scheme-doc/other-insurer-check";
import type { SentItem } from "../../domain/scheme-doc/summary";
import { INSURER_TEXT } from "./InsurerPart";
import { SPEC_TEXT, SpecificationPanel } from "./SpecificationPanel";
import { SUMMARY_TEXT } from "./SummaryPart";

// The version for one insurer in the panel (slice 13 Task 34), with a fake SchemeServe and a fake act route. All data is made up.

vi.mock("../../client/retry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../client/retry")>();
  return { ...actual, pacedReads: (...[api, options]: Parameters<typeof actual.pacedReads>) => actual.pacedReads(api, { ...options, pauseMs: 0 }) };
});
vi.mock("../../domain/scheme-doc/other-insurer-check", { spy: true });

const ACT = "/apps/assist/api/act";
type Over = { rules?: unknown[]; insurers?: unknown[] };
function server({ rules = threeRules(), insurers = [FABRIKANT, MUTUAL, QUILLON] }: Over = {}) {
  const { rows } = notesLookup(...threeNotes()).data.lookup;
  const notes = fakeLookups([{ id: 71, displayName: "Assist notes - scheme 40001", organiseDirectory: "Notes", columns: [...NOTES_COLUMNS], rows: rows.map(({ items }) => [...items]) }]);
  const { ratingRecords, ratings } = threeReads();
  const list = (items: unknown[]) => json(200, { totalItemCount: items.length, items });
  return fakeFetch((url, init) => {
    const { pathname } = new URL(url, "http://localhost");
    if (pathname === ACT) {
      const { items } = JSON.parse(String(init.body)) as { items: SentItem[] };
      return json(200, { summary: { sentences: [{ part: "covers", text: "The product covers synthetic shops.", ids: [items.find(({ kind }) => kind === "scheme")!.id] }], groups: [] }, model: "glm", durationMs: 1, issues: [] });
    }
    if (pathname.startsWith("/questionsets/")) return json(200, threeSet());
    if (pathname === "/rules/") return json(200, rules);
    if (pathname === "/insurers/") return list(insurers);
    if (pathname === "/endorsements/") return list(threeEndorsements());
    if (pathname === "/documenttemplates/") return list(threeDocuments());
    if (pathname === "/ratings/") return list([{ schemeId: 40001, recordTypes: { FirstPremium: { main: ratings.ok ? ratings.data : [], riskGroups: {} } } }]);
    const rating = ratingRecords.get(Number(/^\/ratings\/(\d+)$/.exec(pathname)?.[1]));
    if (rating?.ok) return json(200, rating.data);
    if (pathname.startsWith("/riskgroups/")) return json(200, []);
    if (pathname.startsWith("/datalookups/")) return notes.handler(url, init);
    return json(404, {});
  });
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
    expect(screen.getByText(INSURER_TEXT.waitsValues)).toBeTruthy();
    choose(INSURER_TEXT.values.yes);
    expect(isOff()).toBe(false);
    expect((await download(SPEC_TEXT.markdown)).text).toContain("This document holds rating values");
    choose(INSURER_TEXT.values.no);
    const { text } = await download(SPEC_TEXT.markdown);
    expect(text).toContain("This document holds no rating values");
    expect(text).not.toContain("0.0375");
  });

  it("have no note at the start, and none that the person cannot pick", async () => {
    await openFor();
    choose(INSURER_TEXT.values.no);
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

describe("the files", () => {
  it.each([SPEC_TEXT.markdown, SPEC_TEXT.docx])("have no data of another insurer and no internal id: %s", async (button) => {
    await openFor();
    choose(INSURER_TEXT.values.yes);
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
    vi.mocked(check.notShown).mockReturnValueOnce(["insurer “Quillon”"]);
    press(SPEC_TEXT.docx);
    expect((await screen.findByRole("alert")).textContent).toContain("insurer “Quillon”");
    expect(files).toEqual([]);
  });
});

describe("a match with another insurer", () => {
  const LEAVE = /^Leave the text out/;
  const KEEP = /^Keep the text/;

  it("shows with its place, and stops the download until the person decides", async () => {
    await openFor({ rules: withReason("Ask Quillon first") });
    choose(INSURER_TEXT.values.no);
    const list = screen.getByRole("region", { name: INSURER_TEXT.matches });
    expect(list.textContent).toContain("Reason: Ask Quillon first");
    expect(list.textContent).toContain("Rules, Rule 2");
    expect(list.textContent).toContain(`insurer “${QUILLON.name}”`);
    expect([LEAVE, KEEP].map((name) => (screen.getByRole("radio", { name }) as HTMLInputElement).checked)).toEqual([false, false]);
    expect(isOff()).toBe(true);
    choose(LEAVE);
    expect(isOff()).toBe(false);
    for (const button of [SPEC_TEXT.markdown, SPEC_TEXT.docx]) {
      const { text } = await download(button);
      expect(text).not.toContain("Quillon");
      expect(text).toContain(check.LEFT_OUT_TEXT);
    }
    choose(KEEP);
    expect((await download(SPEC_TEXT.docx)).text).toContain("Ask Quillon first");
  });

  it("asks again for a new text of the person in the summary", async () => {
    await openFor();
    choose(INSURER_TEXT.values.no);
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
    const list = screen.getByRole("region", { name: INSURER_TEXT.amounts });
    expect(list.textContent).toContain("The excess is 5% of the claim");
    expect(isOff()).toBe(false);
    fireEvent.click(within(list).getByRole("checkbox"));
    expect((await download(SPEC_TEXT.markdown)).text).not.toContain("5%");
    choose(INSURER_TEXT.values.yes);
    expect(screen.queryByRole("region", { name: INSURER_TEXT.amounts })).toBeNull();
  });
});

describe("the summary", () => {
  it("of the internal document never goes into the version of an insurer, and the model gets the facts of this insurer only", async () => {
    const { api } = await open();
    await write();
    expect(acts(api)[0]).toContain("Alpaca");
    choose(INSURER_TEXT.readers.insurer);
    pick(MUTUAL.insurerId);
    choose(INSURER_TEXT.values.no);
    expect(screen.queryByText("The product covers synthetic shops.")).toBeNull();
    expect((await download(SPEC_TEXT.markdown)).text).not.toContain("## Summary");
    await write();
    const body = acts(api)[1]!;
    expect([...OTHERS, ...INTERNAL_IDS, AUTHOR, "Made-up note"].filter((text) => body.includes(text))).toEqual([]);
    // It does not come back with the internal reader.
    choose(INSURER_TEXT.readers.internal);
    expect(screen.queryByText("The product covers synthetic shops.")).toBeNull();
  });

  it("goes only after a question when it has an edit", async () => {
    await openFor();
    choose(INSURER_TEXT.values.no);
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
