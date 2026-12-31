// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { boundSession } from "../../../test/bound-session";
import { validSet } from "../../../test/chat-reads";
import { deferred, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { fakeLookups, type FakeLookups } from "../../../test/fake-lookups";
import { endorsement, noteFor, notesLookup, ratingEntry, rawRating, refer, template } from "../../../test/scheme-facts";
import { NOTES_COLUMNS } from "../../domain/notes/table";
import * as docx from "../../domain/office/docx";
import { INTERNAL_TEXT } from "../../domain/scheme-doc/document";
import { INSURER_TEXT } from "./InsurerPart";
import { ENTRIES_AT_ONCE, LINES_AT_ONCE, nextPart, SPEC_TEXT, SpecificationPanel, type SpecificationPanelProps } from "./SpecificationPanel";
import { NOTE_SAVED_GAP, SPEC_ERROR } from "./useSpecification";

// The panel "Product specification" (slice 13 Task 32), with a fake SchemeServe. All data is made up.
// Each queue of the panel, with its pace.
const queues = vi.hoisted(() => ({ paces: [] as unknown[] }));
vi.mock("../../client/retry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../client/retry")>();
  return {
    ...actual,
    pacedReads: (...[api, options]: Parameters<typeof actual.pacedReads>) => {
      queues.paces.push(options?.pace);
      return actual.pacedReads(api, { ...options, pauseMs: 0 });
    },
  };
});
vi.mock("../../domain/office/docx", { spy: true });

const SCHEME = { schemeId: 40001, name: "Synthetic shops", version: "saved" } as const;
const list = (items: unknown[]) => () => json(200, { totalItemCount: items.length, items });
const rules = (length: number) => Array.from({ length }, (_, index) => refer(5001 + index));

const notesCore = (master = true): FakeLookups => {
  const { rows } = notesLookup(noteFor("rule", "5001", "Made-up reason of the author.")).data.lookup;
  return fakeLookups([{ id: 71, displayName: "Assist notes - scheme 40001", organiseDirectory: "Notes", columns: [...NOTES_COLUMNS], rows: rows.map(({ items }) => [...items]) }], { master });
};

function core(extra: Record<string, FetchHandler> = {}, notes = notesCore()) {
  const table: Record<string, FetchHandler> = {
    "/questionsets/scheme/40001/saved": () => json(200, validSet()),
    "/questionsets/scheme/40001/published": () => json(200, validSet()),
    "/rules/": () => json(200, rules(2)),
    "/insurers/": list([{ insurerId: 5, name: "Synthetic Fire" }, { insurerId: 41, name: "Synthetic Mutual" }]),
    "/endorsements/": list([endorsement(1)]),
    "/documenttemplates/": list([template(7)]),
    "/ratings/": list([{ schemeId: 40001, recordTypes: { FirstPremium: { main: [ratingEntry(901)], riskGroups: {} } } }]),
    "/ratings/901": () => json(200, rawRating(901, [], [])),
    "/riskgroups/scheme/40001": () => json(200, []),
    ...extra,
  };
  return fakeFetch((url, init) => {
    const { pathname } = new URL(url);
    return (table[pathname] ?? (pathname.startsWith("/datalookups/") ? notes.handler : () => json(404, {})))(url, init);
  });
}

type Api = ReturnType<typeof core>;
function show(api: Api, over: Partial<SpecificationPanelProps> = {}) {
  const props: SpecificationPanelProps = { session: boundSession(), fetch: api.fetch, onSessionEnded: vi.fn(), scheme: SCHEME, ...over };
  const view = render(<SpecificationPanel key="1" {...props} />);
  return { props, ...view, again: (next: Partial<SpecificationPanelProps>, key = "1") => view.rerender(<SpecificationPanel key={key} {...props} {...next} />) };
}

let files: { name: string; blob: Blob }[] = [];
let last: Blob | undefined;
beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  files = [];
  queues.paces = [];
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
const ready = () => screen.findByRole("button", { name: SPEC_TEXT.markdown }, { timeout: 5_000 });
const textOf = async (blob: Blob) => new TextDecoder().decode(new Uint8Array(await blob.arrayBuffer()));
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 60))));

describe("the panel of the specification", () => {
  it.each(["dev", "live"] as const)("reads the scheme on %s with GET only, and keeps nothing", async (environment) => {
    const api = core();
    show(api, { session: boundSession("cookie", environment) });
    expect(api.calls).toEqual([]);
    press(SPEC_TEXT.read);
    await ready();
    expect(screen.getByRole("region", { name: "The scheme" }).textContent).toContain(`Environment${environment}`);
    expect(api.calls.length).toBeGreaterThan(8);
    expect(api.calls.filter(({ init }) => (init.method ?? "GET") !== "GET")).toEqual([]);
    expect(window.localStorage.length + window.sessionStorage.length).toBe(0);
  });

  it("warns above the downloads that the internal document is not for an insurer or a broker", async () => {
    show(core());
    press(SPEC_TEXT.read);
    await ready();
    const warning = screen.getAllByText(INTERNAL_TEXT).find((one) => one.classList.contains("export-panel__flag--warning"))!;
    expect(warning.compareDocumentPosition(screen.getByRole("button", { name: SPEC_TEXT.markdown })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: INSURER_TEXT.readers.insurer }));
    expect(document.querySelector(".export-panel__flag--warning")).toBeNull();
  });

  it("shows a note in a frame beside its rule, with the author and the date", async () => {
    show(core());
    press(SPEC_TEXT.read);
    await ready();
    press("Rules (2), 1 note");
    const note = screen.getByRole("figure", { name: "Author's note on rule 5001 by synthetic.author, 24 December 2026, 10:15 UTC" });
    expect(note.textContent).toContain("Made-up reason of the author.");
    const heads = screen.getAllByRole("heading", { level: 3 }).filter(({ textContent }) => textContent?.startsWith("Rule "));
    expect(heads.map(({ textContent }) => textContent)).toEqual(["Rule 5001", "Rule 5002"]);
    expect(heads[0].compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(note.compareDocumentPosition(heads[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("says that Assist could not read the notes when the person has no access to them", async () => {
    show(core({}, notesCore(false)));
    press(SPEC_TEXT.read);
    await ready();
    const gaps = screen.getByRole("region", { name: "Gaps" }).textContent ?? "";
    expect(gaps).toMatch(/Author's notes: Assist could not read the notes\. SchemeServe did not permit the read\. The scheme can have notes/);
    expect(gaps).not.toMatch(/http|status/);
    // The line stands above the download buttons, and its link goes to the gaps.
    const line = screen.getByText("1 part was not read in full: Author's notes.");
    expect(line.compareDocumentPosition(screen.getByRole("button", { name: SPEC_TEXT.markdown })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    press("Gaps (1 part)");
    press(SPEC_TEXT.toGaps);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Gaps (1 part)", expanded: true }));
    expect(screen.getByRole("region", { name: "The scheme" }).textContent).toContain("Author's notesNot read in full.");
  });

  it("shows the form of SchemeServe apart from the words of a condition", async () => {
    const { container } = show(core());
    press(SPEC_TEXT.read);
    await ready();
    press("Rules (2), 1 note");
    const raw = [...container.querySelectorAll("small")].map(({ textContent }) => textContent);
    expect(raw).toHaveLength(4);
    expect(raw[0]).toMatch(/^ \(type Get Answer; /);
  });

  it("goes from the list of the notes to a note that does not show yet", async () => {
    const { rows } = notesLookup(noteFor("rule", String(5001 + ENTRIES_AT_ONCE + 3))).data.lookup;
    const notes = fakeLookups([{ id: 71, displayName: "Assist notes - scheme 40001", organiseDirectory: "Notes", columns: [...NOTES_COLUMNS], rows: rows.map(({ items }) => [...items]) }]);
    show(core({ "/rules/": () => json(200, rules(3 * ENTRIES_AT_ONCE)) }, notes));
    press(SPEC_TEXT.read);
    await ready();
    const list = screen.getByRole("region", { name: "Authors' notes" });
    expect(list.textContent).toContain("Rule 5054, by synthetic.author, 24 December 2026, 10:15 UTC, in “Rules”");
    expect(screen.queryByRole("figure")).toBeNull();
    press("Rule 5054");
    const note = screen.getByRole("figure", { name: /^Author's note on rule 5054 by / });
    expect(document.activeElement).toBe(note);
    // The rest of the section stays hidden.
    expect(screen.getByRole("button", { name: SPEC_TEXT.more(ENTRIES_AT_ONCE, 3 * ENTRIES_AT_ONCE) })).toBeTruthy();
    // The person closes the section, and the same line opens it again.
    press(`Rules (${3 * ENTRIES_AT_ONCE}), 1 note`);
    expect(screen.queryByRole("figure")).toBeNull();
    press("Rule 5054");
    expect(document.activeElement).toBe(screen.getByRole("figure"));
  });

  it("shows no old place after a new read", async () => {
    show(core());
    press(SPEC_TEXT.read);
    await ready();
    press("Rule 5001");
    expect(screen.getByRole("figure")).toBeTruthy();
    press(SPEC_TEXT.again);
    await ready();
    expect(screen.queryByRole("figure")).toBeNull();
  });

  it("shows a part of a long section at a time", async () => {
    show(core({ "/rules/": () => json(200, rules(ENTRIES_AT_ONCE + 7)) }));
    press(SPEC_TEXT.read);
    await ready();
    const shown = () => screen.queryAllByRole("heading", { level: 3 }).filter(({ textContent }) => textContent?.startsWith("Rule ")).length;
    expect(shown()).toBe(0);
    press(`Rules (${ENTRIES_AT_ONCE + 7}), 1 note`);
    expect(shown()).toBe(ENTRIES_AT_ONCE);
    press(SPEC_TEXT.more(7, ENTRIES_AT_ONCE + 7));
    expect(shown()).toBe(ENTRIES_AT_ONCE + 7);
  });
});

it("shows about 1,000 lines at a time, and never less than one entry", () => {
  const table = (rows: number) => ({ items: rows, blocks: [{ kind: "table" as const, head: ["Id"], rows: Array.from({ length: rows }, () => ["1"]) }] });
  expect(nextPart(Array.from({ length: 40 }, () => table(100)), 0)).toBe(LINES_AT_ONCE / 100);
  expect(nextPart([table(5_000), table(1)], 0)).toBe(1);
  expect(nextPart([table(5_000), table(1)], 1)).toBe(2);
});

describe("the files", () => {
  it("say that the page is no document to print", async () => {
    show(core());
    press(SPEC_TEXT.read);
    await ready();
    expect(screen.getByText("To print, or to make a PDF, download the DOCX. This page shows only a part.")).toBeTruthy();
  });

  it("keep the document from the chat until the first download, and again after a new read", async () => {
    const onUnsent = vi.fn();
    show(core(), { onUnsent });
    press(SPEC_TEXT.read);
    await ready();
    expect(onUnsent).toHaveBeenLastCalledWith(true);
    press(SPEC_TEXT.markdown);
    await screen.findByText(/^Assist made the file/);
    expect(onUnsent).toHaveBeenLastCalledWith(false);
    press(SPEC_TEXT.again);
    await ready();
    expect(onUnsent).toHaveBeenLastCalledWith(true);
  });

  it("end also when other work starts while Assist makes one", async () => {
    const { again } = show(core());
    press(SPEC_TEXT.read);
    await ready();
    press(SPEC_TEXT.docx);
    again({ off: "work" });
    await screen.findByText(/^Assist made the file .*\.docx/);
    expect((screen.getByRole("button", { name: SPEC_TEXT.markdown }) as HTMLButtonElement).disabled).toBe(false);
    expect(files).toHaveLength(1);
  });

  it("give the document as Markdown and as a Word file", async () => {
    show(core());
    press(SPEC_TEXT.read);
    fireEvent.click(await ready());
    await screen.findByText(/^Assist made the file .*\.md\. Look in your downloads\.$/);
    press(SPEC_TEXT.docx);
    await screen.findByText(/^Assist made the file .*\.docx\. Look in your downloads\.$/);
    expect(files.map(({ name }) => name.replace(/\d{4}-\d\d-\d\d/, "DATE"))).toEqual(["product-specification-internal-dev-40001-saved-DATE.md", "product-specification-internal-dev-40001-saved-DATE.docx"]);
    expect(await textOf(files[0].blob)).toContain("> Made-up reason of the author.");
    expect((await textOf(files[1].blob)).slice(0, 2)).toBe("PK");
  });

  it("show the error of the Word writer in the panel, and Markdown still works", async () => {
    show(core());
    press(SPEC_TEXT.read);
    await ready();
    vi.mocked(docx.writeDocx).mockImplementationOnce(() => {
      throw new Error("Made-up limit of Word.");
    });
    press(SPEC_TEXT.docx);
    expect((await screen.findByRole("alert")).textContent).toBe(SPEC_ERROR.docx("Made-up limit of Word."));
    expect(files).toEqual([]);
    press(SPEC_TEXT.markdown);
    await screen.findByText(/^Assist made the file .*\.md\. Look in your downloads\.$/);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(files).toHaveLength(1);
  });
});

describe("a read that does not end", () => {
  // The first read of the rules waits. The next one answers at once.
  function slow() {
    const held = deferred<Response>();
    let count = 0;
    const api = core({ "/rules/": () => ((count += 1) === 1 ? held.promise : json(200, rules(3))) });
    return { api, end: () => act(async () => held.resolve(json(200, rules(9)))), started: () => waitFor(() => expect(count).toBe(1)) };
  }

  it("shows the cancel at once, and a late answer shows nothing", async () => {
    const { api, end, started } = slow();
    const onUnsent = vi.fn();
    show(api, { onUnsent });
    press(SPEC_TEXT.read);
    await started();
    expect(onUnsent).toHaveBeenLastCalledWith(true);
    press(SPEC_TEXT.cancel);
    expect(screen.getByText(SPEC_TEXT.cancelled)).toBeTruthy();
    expect(screen.queryByRole("button", { name: SPEC_TEXT.cancel })).toBeNull();
    expect(onUnsent).toHaveBeenLastCalledWith(false);
    const sent = api.calls.length;
    await end();
    await settle();
    expect(screen.getByText(SPEC_TEXT.cancelled)).toBeTruthy();
    expect(screen.queryByRole("button", { name: SPEC_TEXT.markdown })).toBeNull();
    expect(api.calls).toHaveLength(sent);
  });

  it("does not hold the next read, and does not change its document", async () => {
    const { api, end, started } = slow();
    show(api);
    press(SPEC_TEXT.read);
    await started();
    press(SPEC_TEXT.cancel);
    press(SPEC_TEXT.read);
    await ready();
    await end();
    await settle();
    expect(screen.getByRole("button", { name: "Rules (3), 1 note" })).toBeTruthy();
  });

  it("does not land in the panel of another scheme", async () => {
    const { api, end, started } = slow();
    const { again } = show(api);
    press(SPEC_TEXT.read);
    await started();
    again({ scheme: { schemeId: 40002, name: "Example vans", version: "saved" } }, "2");
    await end();
    await settle();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Example vans");
    expect(screen.getByRole("button", { name: SPEC_TEXT.read })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "The scheme" })).toBeNull();
  });

  it("stops when other work of the page starts", async () => {
    const { api, end, started } = slow();
    const { again } = show(api);
    press(SPEC_TEXT.read);
    await started();
    again({ off: "work" });
    expect(screen.getByRole("alert").textContent).toBe(SPEC_ERROR.otherWork);
    expect((screen.getByRole("button", { name: SPEC_TEXT.read }) as HTMLButtonElement).disabled).toBe(true);
    await end();
    await settle();
    expect(screen.queryByRole("button", { name: SPEC_TEXT.markdown })).toBeNull();
  });

  it.each(["export", "note"] as const)("goes on when the reason is %s, and no new read can start", async (off) => {
    const { api, end, started } = slow();
    const { again } = show(api);
    press(SPEC_TEXT.read);
    await started();
    again({ off });
    expect(screen.getByText(SPEC_TEXT.off[off])).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    await end();
    await ready();
    expect(screen.getByRole("button", { name: "Rules (9), 1 note" })).toBeTruthy();
    expect((screen.getByRole("button", { name: SPEC_TEXT.again }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("gives a gap when a person saved a note during the read, and not after the next read", async () => {
    const { api, end, started } = slow();
    const { again } = show(api);
    press(SPEC_TEXT.read);
    await started();
    again({ off: "note" });
    again({ off: undefined });
    await end();
    await ready();
    const gaps = () => screen.getByRole("region", { name: "Gaps" }).textContent;
    expect(gaps()).toContain(NOTE_SAVED_GAP);
    expect(screen.getByRole("region", { name: "The scheme" }).textContent).toContain("Author's notesNot read in full.");
    press(SPEC_TEXT.again);
    await ready();
    expect(gaps()).not.toContain(NOTE_SAVED_GAP);
  });

  it("keeps one queue, and takes a new one with the same pace only when a GET is still open", async () => {
    const { api, end, started } = slow();
    show(api);
    press(SPEC_TEXT.read);
    await started();
    press(SPEC_TEXT.cancel);
    press(SPEC_TEXT.read);
    await ready();
    expect(queues.paces).toHaveLength(2);
    expect(queues.paces[0]).toBeTruthy();
    expect(queues.paces[1]).toBe(queues.paces[0]);
    press(SPEC_TEXT.again);
    await ready();
    expect(queues.paces).toHaveLength(2);
    await end();
  });

  it("tells the page when the session ends", async () => {
    const onSessionEnded = vi.fn();
    show(core({ "/rules/": () => json(401, {}) }), { onSessionEnded });
    press(SPEC_TEXT.read);
    expect((await screen.findByRole("alert")).textContent).toBe(SPEC_ERROR.sessionEnded);
    expect(onSessionEnded).toHaveBeenCalledTimes(1);
  });
});
