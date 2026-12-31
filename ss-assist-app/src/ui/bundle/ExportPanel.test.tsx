// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_BATCH_LIMITS } from "../../domain/bundle/batch";
import { DEFAULT_HISTORIC_CUT, type HistoricItem } from "../../domain/bundle/historic";
import "../../../test/dialog";
import { deferred, fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { openCookieSession } from "../../client/cookie-session";
import { FileAccessProvider } from "../parts/file-access";
import { FILE_VIEWER_TEXT } from "../parts/FileViewer";
import { DebugProvider } from "../debug";
import { SourceReaderProvider } from "../parts/source-reader";
import { SourceRow } from "../parts/SourceRow";
import { TEMPLATE_VIEW_TEXT } from "../../jobs/template-file";
import { EXPORT_PANEL_TEXT, ExportPanel, FIRST_BATCHES, historicOrder, itemLabel, uniqueLabels } from "./ExportPanel";
import { MANY_BATCHES } from "../../jobs/export/words";
import { EXPORT_TEXT, type ExportState } from "../../jobs/export/useExport";
import type { ExportPlan } from "../../jobs/export/useExport";

// Slice 7 Task 5: the panel warns when the plan gives many batch files. Synthetic data only.

afterEach(cleanup);

function plan(batches: number): ExportPlan {
  return {
    version: "saved",
    // The panel shows the plan only for the kinds that it chose, which start as the question set and the ratings.
    kinds: ["question-set", "ratings"],
    choices: [],
    chosen: [],
    insurerChoices: [],
    chosenInsurers: [],
    exclusions: [],
    historic: [],
    historicCut: DEFAULT_HISTORIC_CUT,
    references: { total: 0, held: 0 },
    units: batches,
    batches,
    batchList: Array.from({ length: batches }, (_value, index) => ({
      file: `rules-${index + 1}.json`,
      kinds: ["rules"],
      unitCount: 1,
      bytes: 500,
      dependsOn: [],
      parts: [],
      overLimit: false,
    })),
    limits: DEFAULT_BATCH_LIMITS,
    bytes: batches * 500,
    unmoved: 0,
    recommended: "zip",
    sources: [],
    accountLookups: [],
    picked: [],
    lookupNotes: [],
    ratings: 0,
    ratingNotes: [],
  };
}

function show(batches: number) {
  render(
    <ExportPanel
      name="Synthetic shop"
      version="saved"
      state={{ status: "ready", plan: plan(batches), building: false }}
      off={false}
      onRead={() => {}}
      onChoose={() => {}}
      onDownload={() => {}}
    />,
  );
}

describe("ExportPanel while the plan builds", () => {
  it("keeps the Read complete line, so that the cut boxes under it do not move", () => {
    render(
      <ExportPanel
        name="Synthetic shop"
        version="saved"
        state={{ status: "ready", plan: plan(1), building: true }}
        off={false}
        onRead={() => {}}
        onChoose={() => {}}
        onDownload={() => {}}
      />,
    );
    expect(screen.getByText(/^Read complete/)).toBeTruthy();
  });

  it("keeps a lookup box open, so that a second click is not lost", () => {
    const onChoose = vi.fn();
    const lookup = { kind: "lookup" as const, sourceId: 3236, name: "Flood data", excluded: false, rows: 10, bytes: 400 };
    render(
      <ExportPanel
        name="Synthetic shop"
        version="saved"
        state={{ status: "ready", plan: { ...plan(1), exclusions: [lookup] }, building: true }}
        off={false}
        onRead={() => {}}
        onChoose={onChoose}
        onDownload={() => {}}
      />,
    );
    const box = screen.getByLabelText(/Lookup Flood data/);
    expect((box as HTMLInputElement).disabled).toBe(false);
    fireEvent.click(box);
    expect(onChoose).toHaveBeenCalledWith(expect.objectContaining({ excluded: [{ kind: "lookup", sourceId: 3236 }] }));
  });
});

// Nic, 2026-12-31: a zip of 280 MB takes some seconds to make.
describe("ExportPanel while Assist makes the files", () => {
  const making = (onDownload = () => {}, change = {}) => (
    <ExportPanel
      name="Synthetic shop"
      version="saved"
      state={{ status: "ready", plan: { ...plan(29), ...change }, building: false, making: { batch: 5, total: 29 } }}
      off={false}
      onRead={() => {}}
      onChoose={() => {}}
      onDownload={onDownload}
    />
  );

  it("shows the batch in progress, holds the choices, and takes no second click on Download", () => {
    const onDownload = vi.fn();
    render(making(onDownload));
    expect(screen.getByText("Assist is making the files. Batch 5 of 29.")).toBeTruthy();
    expect((screen.getByRole("checkbox", { name: "Rules" }) as HTMLInputElement).disabled).toBe(true);
    const button = screen.getByRole("button", { name: "Download" }) as HTMLButtonElement;
    // The button stays on, so it keeps the focus.
    expect([button.disabled, button.getAttribute("aria-disabled")]).toEqual([false, "true"]);
    fireEvent.click(button);
    expect(onDownload).not.toHaveBeenCalled();
  });

  it("recommends the zip up to 512 MB, and says why above it", () => {
    const { rerender } = render(making(undefined, { bytes: 280 * 1024 * 1024, recommended: "zip" }));
    expect(screen.getByText(/total size of 280\.0 MB\. Assist recommends the zip, because the size is not more than 512\.0 MB\.$/)).toBeTruthy();
    rerender(making(undefined, { bytes: 600 * 1024 * 1024, recommended: "files" }));
    expect(screen.getByText(/Assist recommends separate files, because the size is more than 512\.0 MB\. Assist cannot load a zip above that size\.$/)).toBeTruthy();
  });
});

describe("ExportPanel batch count", () => {
  it("warns when the plan gives more than the set number of batches", () => {
    show(MANY_BATCHES + 1);
    expect(screen.getByText(`The plan gives ${MANY_BATCHES + 1} batch files. ${EXPORT_PANEL_TEXT.manyBatches}`)).toBeTruthy();
  });

  it("gives no warning at the set number of batches", () => {
    show(MANY_BATCHES);
    expect(screen.queryByText(new RegExp(EXPORT_PANEL_TEXT.manyBatches.replace(/[.]/g, "\\.")))).toBeNull();
  });

  it("states the default limits in the note", () => {
    show(1);
    expect(screen.getByText(/^Assist starts with 500 rules and 20 MB in a batch\./)).toBeTruthy();
  });
});

describe("ExportPanel historic items", () => {
  const ITEMS: HistoricItem[] = [
    { kind: "rule", sourceId: 4003, signal: "other-insurer", name: "", leftOut: true },
    { kind: "rule", sourceId: 4006, signal: "other-insurer", name: "", leftOut: true },
    { kind: "rule", sourceId: 4001, signal: "missing-question", name: "", leftOut: false },
    { kind: "endorsement", sourceId: 2203, signal: "other-insurer-endorsement", name: "OTHER6", insurer: "insurer 6", leftOut: true },
  ];

  function showHistoric(onChoose = vi.fn()) {
    render(
      <ExportPanel
        name="Synthetic shop"
        version="saved"
        state={{ status: "ready", plan: { ...plan(1), historic: ITEMS }, building: false }}
        off={false}
        onRead={() => {}}
        onChoose={onChoose}
        onDownload={() => {}}
      />,
    );
    return onChoose;
  }

  it("shows each group with its count, checked when the cut leaves it out", () => {
    showHistoric();
    expect((screen.getByLabelText("Leave out 2 rules under insurers that are not on the scheme") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("Leave out 1 rule that names a question not in the question set") as HTMLInputElement).checked).toBe(false);
    expect(screen.queryByLabelText(/disabled rule/)).toBeNull();
    screen.getByText(EXPORT_PANEL_TEXT.historicMissingQuestion);
  });

  it("holds a group when the person clears it", () => {
    const onChoose = showHistoric();
    fireEvent.click(screen.getByLabelText("Leave out 2 rules under insurers that are not on the scheme"));
    expect(onChoose).toHaveBeenCalledWith(expect.objectContaining({ historic: { leftOut: ["disabled", "other-insurer-endorsement", "other-insurer-template"], kept: [] } }));
  });

  it("puts one item back", () => {
    const onChoose = showHistoric();
    fireEvent.click(screen.getByLabelText("Endorsement OTHER6, insurer 6"));
    expect(onChoose).toHaveBeenCalledWith(expect.objectContaining({ historic: { leftOut: DEFAULT_HISTORIC_CUT.leftOut, kept: [{ kind: "endorsement", sourceId: 2203 }] } }));
  });
});

describe("itemLabel", () => {
  it("gives a lookup its row count and the size of its rows", () => {
    expect(itemLabel({ kind: "lookup", sourceId: 3236, name: "Flood data", excluded: false, rows: 1250000, bytes: 74_448_896 })).toBe(
      "Lookup Flood data, 1250000 rows, 71.0 MB",
    );
    expect(itemLabel({ kind: "endorsement", sourceId: 2201, name: "END5", excluded: false })).toBe("Endorsement END5");
  });

  it("gives an endorsement its insurer", () => {
    expect(itemLabel({ kind: "endorsement", sourceId: 2201, name: "END5", insurer: "Synth Insurer", excluded: false })).toBe("Endorsement END5, Synth Insurer");
  });
});

// Slice 19 Task 28: import creates a lookup above the request size limit empty, so the size of a lookup
// alone is no reason to export it as a reference only. The person can still clear it.
describe("ExportPanel lookup note", () => {
  it("says that a held lookup of any size moves with its rows, and still offers the reference only", () => {
    expect(EXPORT_PANEL_TEXT.itemsMore).toContain("A held lookup moves with its rows, whatever its size.");
    expect(EXPORT_PANEL_TEXT.itemsMore).toContain("empty, and you upload its rows in SchemeServe");
    expect(EXPORT_PANEL_TEXT.itemsMore).toContain("Clear a lookup to export it as a reference only");
  });
});

describe("uniqueLabels", () => {
  it("adds the id only to labels that two items share", () => {
    const items = [
      { kind: "endorsement" as const, sourceId: 1, name: "END5", insurer: "Synth Insurer", excluded: false },
      { kind: "endorsement" as const, sourceId: 2, name: "END5", insurer: "Synth Insurer", excluded: false },
      { kind: "endorsement" as const, sourceId: 3, name: "END5", insurer: "Other Insurer", excluded: false },
    ];
    expect([...uniqueLabels(items, itemLabel).values()]).toEqual([
      "Endorsement END5, Synth Insurer, id 1",
      "Endorsement END5, Synth Insurer, id 2",
      "Endorsement END5, Other Insurer",
    ]);
  });
});

describe("historicOrder", () => {
  it("puts rules in order of id, not of read", () => {
    const rule = (sourceId: number): HistoricItem => ({ kind: "rule", sourceId, signal: "other-insurer", name: "", leftOut: true });
    expect(historicOrder([rule(183891), rule(212716), rule(17603), rule(183892)]).map((item) => item.sourceId)).toEqual([17603, 183891, 183892, 212716]);
  });
});

describe("ExportPanel cards", () => {
  function showState(state: ExportState) {
    render(<ExportPanel name="Synthetic shop" version="saved" state={state} off={false} onRead={() => {}} onChoose={() => {}} onDownload={() => {}} />);
  }

  it("shows the count, the percent, and the wait during the read, and says when the cut shows", () => {
    showState({ status: "reading", progress: "Assist read 412 of 1063 rules.", count: { done: 412, total: 1063 }, wait: "Synthetic wait text." });
    screen.getByRole("status");
    screen.getByText("Assist read 412 of 1063 rules.");
    screen.getByText("38%");
    screen.getByText("Synthetic wait text.");
    screen.getByText(EXPORT_PANEL_TEXT.pending);
    screen.getByText(EXPORT_PANEL_TEXT.readOff);
    expect(screen.queryByRole("heading", { name: /^Cut/ })).toBeNull();
  });

  it("shows the read, cut, and bundle cards for a plan, with the first batches and a control for the rest", () => {
    showState({
      status: "ready",
      plan: { ...plan(FIRST_BATCHES + 3), sources: [{ id: "export-rules", name: "Rules", environment: "labs", path: "/rules", readAt: "2026-11-28T10:00:00Z", size: { rules: 12 } }] },
      building: false,
    });
    screen.getByRole("heading", { name: "Read" });
    screen.getByRole("heading", { name: "Cut what goes in the bundle" });
    screen.getByRole("heading", { name: "Bundle the files Assist gives" });
    screen.getByText("Read complete: 12 rules, 1 question set.");
    const table = screen.getByRole("table", { name: EXPORT_PANEL_TEXT.batches });
    // The header row and the first batches.
    expect(table.querySelectorAll("tbody tr")).toHaveLength(FIRST_BATCHES);
    fireEvent.click(screen.getByRole("button", { name: "Show the other 3 batch files" }));
    expect(table.querySelectorAll("tbody tr")).toHaveLength(FIRST_BATCHES + 3);
  });

  it("shows a failed read in the read card", () => {
    showState({ status: "failed", reason: "Synthetic failure." });
    // Slice 19, X4: the title comes before the reason.
    expect(screen.getByRole("status").textContent).toBe(`${EXPORT_PANEL_TEXT.failedTitle}Synthetic failure.`);
  });
});

// Template export, slice 7 Task 13. Synthetic data only.
describe("ExportPanel templates", () => {
  const TEMPLATE = { kind: "template" as const, sourceId: 8401, name: "Synth schedule", insurer: "Synth Insurer", excluded: false, bytes: 2048 };

  function showTemplates(onChoose = vi.fn(), fields: Partial<ExportPlan> = {}) {
    // The panel shows a plan only for the kinds that it chose, which start as the question set and the ratings.
    const ready: ExportPlan = { ...plan(1), exclusions: [TEMPLATE], ...fields };
    render(
      <ExportPanel name="Synthetic shop" version="saved" state={{ status: "ready", plan: ready, building: false }} off={false} onRead={() => {}} onChoose={onChoose} onDownload={() => {}} />,
    );
    return onChoose;
  }

  it("offers Templates as a kind to read", () => {
    showTemplates();
    expect(screen.getByRole("checkbox", { name: "Templates" })).toBeTruthy();
  });

  it("shows each template of the cut with its insurer and file size, and clears it like an endorsement", () => {
    const onChoose = showTemplates();
    screen.getByText("1 template, 0 cleared");
    fireEvent.click(screen.getByLabelText("Template Synth schedule, Synth Insurer, file 2.0 KB"));
    expect(onChoose).toHaveBeenCalledWith(expect.objectContaining({ excluded: [{ kind: "template", sourceId: 8401 }] }));
  });

  it("has View beside each template, and not in the label of its box. It reads nothing before the press", () => {
    const fake = fakeFetch(() => json(404, {}));
    const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
    if (!opened.ok) throw new Error("no session");
    const historic: HistoricItem[] = [
      { kind: "template", sourceId: 8403, signal: "other-insurer-template", name: "Old schedule", insurer: "insurer 6", leftOut: true },
      { kind: "rule", sourceId: 9, signal: "disabled", name: "", leftOut: true },
    ];
    render(
      <SourceReaderProvider session={opened.session} fetch={fake.fetch} onSessionEnded={() => {}}>
        <ExportPanel name="Synthetic shop" version="saved" state={{ status: "ready", plan: { ...plan(1), exclusions: [TEMPLATE], historic, historicCut: { ...DEFAULT_HISTORIC_CUT, leftOut: ["other-insurer-template", "disabled"] } }, building: false }} off={false} onRead={() => {}} onChoose={() => {}} onDownload={() => {}} />
      </SourceReaderProvider>,
    );
    expect(screen.getAllByRole("button", { name: /^View /, hidden: true }).map((one) => [one.getAttribute("aria-label"), one.closest("label")])).toEqual([
      ["View Old schedule", null],
      ["View Synth schedule", null],
    ]);
    expect(fake.calls).toEqual([]);
  });

  it("drops its read when the person presses View in a card of Context", async () => {
    const file = deferred<Response>();
    const link = (id: string) => `https://schemeservedevuk.blob.core.windows.net/archive/7/${id}.qsd?sig=made-up`;
    const fake = fakeFetch((url) => {
      const path = new URL(url).pathname;
      if (path === "/documenttemplates/") return json(200, { skip: 0, size: 50, sortBy: null, sortDirection: "ASC", totalItemCount: 1, items: [{ documentTemplateId: 31, name: "Card schedule", insurerId: 0 }] });
      const id = /^\/documenttemplates\/(\d+)$/.exec(path)?.[1];
      if (id) return json(200, { documentTemplateId: Number(id), fileExtension: "qsd", fileUrl: link(id) });
      return url === link("31") ? new Response("<p>a</p>") : file.promise;
    });
    const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
    if (!opened.ok) throw new Error("no session");
    const reader = { session: opened.session, fetch: fake.fetch, onSessionEnded: () => {} };
    // The panel and Context each have their own reader, as on the page.
    render(
      <DebugProvider available storage={{ getItem: () => "true", setItem: () => {} }}>
        <SourceReaderProvider {...reader}>
          <ul>
            <SourceRow source={{ id: "t", name: "Document templates", environment: "dev", path: "/documenttemplates/?Schemes=12", readAt: "2026-12-31T10:00:00Z", size: {} }} />
          </ul>
        </SourceReaderProvider>
        <SourceReaderProvider {...reader}>
          <ExportPanel name="Synthetic shop" version="saved" state={{ status: "ready", plan: { ...plan(1), exclusions: [TEMPLATE] }, building: false }} off={false} onRead={() => {}} onChoose={() => {}} onDownload={() => {}} />
        </SourceReaderProvider>
      </DebugProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Show Document templates" }));
    const card = await screen.findByRole("button", { name: "View Card schedule" });
    fireEvent.click(screen.getByRole("button", { name: "View Synth schedule", hidden: true }));
    await waitFor(() => expect(fake.calls.some(({ url }) => url === link("8401"))).toBe(true));
    fireEvent.click(card);
    await screen.findByRole("dialog", { name: "Card schedule.qsd" });
    await act(async () => {
      file.resolve(new Response("<p>b</p>"));
      await new Promise((done) => setTimeout(done, 20));
    });
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.queryByText(TEMPLATE_VIEW_TEXT.reading)).toBeNull();
  });

  it("counts the templates in the Read complete line", () => {
    showTemplates(vi.fn(), {
      sources: [{ id: "export-template-files", name: "Template files", environment: "labs", path: "/documenttemplates/{id}", readAt: "2026-11-29T10:00:00Z", size: { templates: 3, bytes: 9000 } }],
    });
    expect(screen.getByText("Read complete: 3 templates, 1 question set.")).toBeTruthy();
  });

  it("shows the historic group of templates under insurers that are not on the scheme", () => {
    showTemplates(vi.fn(), {
      historic: [{ kind: "template", sourceId: 8403, signal: "other-insurer-template", name: "Old schedule", insurer: "insurer 6", leftOut: true }],
    });
    expect((screen.getByLabelText("Leave out 1 template under an insurer that is not on the scheme, that no item of the bundle names") as HTMLInputElement).checked).toBe(true);
    screen.getByLabelText("Template Old schedule, insurer 6");
  });
});

describe("itemLabel and templates", () => {
  it("gives a template its insurer and the size of its file", () => {
    expect(itemLabel({ kind: "template", sourceId: 8401, name: "Synth schedule", insurer: "every insurer", excluded: false, bytes: 300 })).toBe(
      "Template Synth schedule, every insurer, file 300 bytes",
    );
  });
});

// Task 10a (Nic, 2026-11-30): SchemeServe gives an Administrator only the AddressLookup setting.
describe("ExportPanel settings warning", () => {
  const readCard = (settingsLimited?: boolean) =>
    render(
      <ExportPanel
        name="Synthetic shop"
        version="saved"
        state={{ status: "idle" }}
        off={false}
        settingsLimited={settingsLimited}
        onRead={() => {}}
        onChoose={() => {}}
        onDownload={() => {}}
      />,
    );

  it("warns in the Read card when the signed-in user is not an AdmSuperUser", () => {
    readCard(true);
    expect(screen.getByText(EXPORT_PANEL_TEXT.settingsLimited)).toBeTruthy();
    expect(EXPORT_PANEL_TEXT.settingsLimited).toContain("AddressLookup");
  });

  it("gives no warning for an AdmSuperUser", () => {
    readCard(false);
    expect(screen.queryByText(EXPORT_PANEL_TEXT.settingsLimited)).toBeNull();
  });
});

// Slice 10 Task 17: a rating file, a pick of lookups of the account, and the notes about lookups. Synthetic data only.
describe("ExportPanel rating lookups", () => {
  it("offers a rating file with the Lookups kind, and gives its text to Read", async () => {
    const onRead = vi.fn();
    render(<ExportPanel name="Synthetic shop" version="saved" state={{ status: "idle" }} off={false} onRead={onRead} onChoose={() => {}} onDownload={() => {}} />);
    expect(screen.queryByLabelText(EXPORT_PANEL_TEXT.ratingFile)).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "Lookups" }));
    const text = '"SetFeeFromLookup:Q_Key|Synth Fees"\r\n"Q_Fee|Fee"';
    fireEvent.change(screen.getByLabelText(EXPORT_PANEL_TEXT.ratingFile), { target: { files: [new File([text], "synth-rating.csv", { type: "text/csv" })] } });
    await screen.findByText("1 rating file read.");
    fireEvent.click(screen.getByRole("button", { name: "Read" }));
    expect(onRead).toHaveBeenCalledWith("saved", ["question-set", "lookups", "ratings"], { ratingFiles: [text], picked: [] });
  });

  // Slice 19 Task 26: the edited text takes the place of the file, so Read checks it as a new file.
  it("shows a rating file, and gives the edited text to Read", async () => {
    const onRead = vi.fn();
    const onUnsent = vi.fn();
    render(
      <FileAccessProvider accessGroup="Administrators">
        <ExportPanel name="Synthetic shop" version="saved" state={{ status: "idle" }} off={false} onRead={onRead} onChoose={() => {}} onDownload={() => {}} onUnsent={onUnsent} />
      </FileAccessProvider>,
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Lookups" }));
    fireEvent.change(screen.getByLabelText(EXPORT_PANEL_TEXT.ratingFile), { target: { files: [new File(["A,B\n1,2"], "synth-rating.csv", { type: "text/csv" })] } });
    await screen.findByText("1 rating file read.");
    const edit = async (from: string, to: string) => {
      fireEvent.click(screen.getByRole("button", { name: "View" }));
      const viewer = within(await screen.findByRole("dialog", { name: "synth-rating.csv" }));
      fireEvent.change(viewer.getByDisplayValue(from), { target: { value: to } });
      fireEvent.click(viewer.getByRole("button", { name: FILE_VIEWER_TEXT.use }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    };
    await edit("2", "3");
    expect(onUnsent).toHaveBeenLastCalledWith(true, 1);
    // A second edit that brings the first text back leaves no edit.
    await edit("3", "2");
    expect(onUnsent.mock.lastCall![1]).toBe(0);
    await edit("2", "3");
    // The used edits are work of the person, so a click that drops them asks.
    expect(onUnsent).toHaveBeenLastCalledWith(true, 1);
    const files = screen.getByLabelText(EXPORT_PANEL_TEXT.ratingFile);
    for (const [drop, verb] of [
      [() => fireEvent.change(files, { target: { files: [new File(["C"], "other.csv", { type: "text/csv" })] } }), "Replace"],
      [() => fireEvent.click(screen.getByRole("checkbox", { name: "Lookups" })), "Remove"],
    ] as const) {
      drop();
      const ask = within(screen.getByRole("alertdialog"));
      expect(ask.getByRole("heading").textContent).toBe(`You have 1 rating file that you edited. ${verb} it?`);
      fireEvent.click(ask.getByRole("button", { name: "Stay here" }));
    }
    expect((screen.getByRole("checkbox", { name: "Lookups" }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Read" }));
    expect(onRead.mock.calls[0]![2].ratingFiles[0].trim().split(/\r?\n/)).toEqual(["A,B", "1,3"]);
  });

  it("lets the person pick lookups of the account, and reads again with the picks", () => {
    const onRead = vi.fn();
    const ready: ExportPlan = {
      ...plan(1),
      kinds: ["question-set", "lookups", "ratings"],
      accountLookups: [
        { id: 3311, name: "Synth Picked" },
        { id: 3312, name: "Synth Other" },
      ],
    };
    render(<ExportPanel name="Synthetic shop" version="saved" state={{ status: "ready", plan: ready, building: false }} off={false} onRead={onRead} onChoose={() => {}} onDownload={() => {}} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Lookups" }));
    // Slice 19, P7: the list is folded at the start.
    fireEvent.click(screen.getByRole("button", { name: /^Pick lookups of the account/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Synth Picked" }));
    fireEvent.click(screen.getByRole("button", { name: EXPORT_PANEL_TEXT.readPicks }));
    expect(onRead).toHaveBeenCalledWith("saved", ["question-set", "lookups", "ratings"], { ratingFiles: [], picked: [3311] });
  });

  it("shows each note about the lookups of the plan", () => {
    const ready: ExportPlan = { ...plan(1), kinds: ["question-set", "lookups", "ratings"], lookupNotes: [EXPORT_TEXT.noLookups] };
    render(<ExportPanel name="Synthetic shop" version="saved" state={{ status: "ready", plan: ready, building: false }} off={false} onRead={() => {}} onChoose={() => {}} onDownload={() => {}} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Lookups" }));
    expect(screen.getByText(EXPORT_TEXT.noLookups)).toBeTruthy();
  });
});

// Review fix 1: a new plan of the same read keeps the ticks of the pick list.
describe("ExportPanel pick list after a change of the cut", () => {
  it("keeps a tick when the plan of the same read builds again", () => {
    const onRead = vi.fn();
    const ready: ExportPlan = { ...plan(1), kinds: ["question-set", "lookups", "ratings"], accountLookups: [{ id: 3311, name: "Synth Picked" }] };
    const panel = (shown: ExportPlan) => (
      <ExportPanel name="Synthetic shop" version="saved" state={{ status: "ready", plan: shown, building: false }} off={false} onRead={onRead} onChoose={() => {}} onDownload={() => {}} />
    );
    const { rerender } = render(panel(ready));
    fireEvent.click(screen.getByRole("checkbox", { name: "Lookups" }));
    // Slice 19, P7: the list is folded at the start.
    fireEvent.click(screen.getByRole("button", { name: /^Pick lookups of the account/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Synth Picked" }));
    rerender(panel({ ...ready, chosen: ["Contents"] }));
    fireEvent.click(screen.getByRole("button", { name: EXPORT_PANEL_TEXT.readPicks }));
    expect(onRead).toHaveBeenCalledWith("saved", ["question-set", "lookups", "ratings"], { ratingFiles: [], picked: [3311] });
  });
});

// Review fix 5: the rating files of the panel.
describe("ExportPanel rating files", () => {
  function idle(onRead = vi.fn()) {
    render(<ExportPanel name="Synthetic shop" version="saved" state={{ status: "idle" }} off={false} onRead={onRead} onChoose={() => {}} onDownload={() => {}} />);
    return onRead;
  }

  // A file whose text the test gives later.
  function slowFile() {
    let give: (text: string) => void = () => {};
    const text = new Promise<string>((resolve) => {
      give = resolve;
    });
    return { file: { name: "synth-old.csv", text: () => text }, give };
  }

  it("keeps the newer choice when the text of an older choice comes later", async () => {
    const onRead = idle();
    fireEvent.click(screen.getByRole("checkbox", { name: "Lookups" }));
    const input = screen.getByLabelText(EXPORT_PANEL_TEXT.ratingFile);
    const old = slowFile();
    fireEvent.change(input, { target: { files: [old.file] } });
    fireEvent.change(input, { target: { files: [new File(["synth new"], "synth-new.csv", { type: "text/csv" })] } });
    await screen.findByText("1 rating file read.");
    old.give("synth old");
    await new Promise((resolve) => setTimeout(resolve, 0));
    fireEvent.click(screen.getByRole("button", { name: "Read" }));
    expect(onRead).toHaveBeenCalledWith("saved", ["question-set", "lookups", "ratings"], { ratingFiles: ["synth new"], picked: [] });
  });

  it("clears the rating files when the person clears Lookups", async () => {
    const onRead = idle();
    fireEvent.click(screen.getByRole("checkbox", { name: "Lookups" }));
    fireEvent.change(screen.getByLabelText(EXPORT_PANEL_TEXT.ratingFile), { target: { files: [new File(["synth file"], "synth.csv", { type: "text/csv" })] } });
    await screen.findByText("1 rating file read.");
    fireEvent.click(screen.getByRole("checkbox", { name: "Lookups" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Lookups" }));
    expect(screen.queryByText("1 rating file read.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Read" }));
    expect(onRead).toHaveBeenCalledWith("saved", ["question-set", "lookups", "ratings"], { ratingFiles: [], picked: [] });
  });
});

// Slice 12 Task 3: the Ratings kind on the Export screen. Plan: docs/specs/doing/slice-12-ratings-plan.md, Task 3.
// Synthetic data only.
describe("ExportPanel ratings", () => {
  const INSURERS = [
    { sourceId: 5, name: "Synth Insurer" },
    { sourceId: 6, name: "Other Insurer" },
  ];

  function showPlan(fields: Partial<ExportPlan>, onChoose = vi.fn()) {
    const ready: ExportPlan = { ...plan(1), ...fields };
    render(<ExportPanel name="Synthetic shop" version="saved" state={{ status: "ready", plan: ready, building: false }} off={false} onRead={() => {}} onChoose={onChoose} onDownload={() => {}} />);
    return onChoose;
  }

  it("offers Ratings as a kind, chosen with the question set by default", () => {
    const onRead = vi.fn();
    render(<ExportPanel name="Synthetic shop" version="saved" state={{ status: "idle" }} off={false} onRead={onRead} onChoose={() => {}} onDownload={() => {}} />);
    expect((screen.getByRole("checkbox", { name: "Ratings" }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Read" }));
    expect(onRead).toHaveBeenCalledWith("saved", ["question-set", "ratings"], { ratingFiles: [], picked: [] });
  });

  it("reads no rating when the person clears Ratings", () => {
    const onRead = vi.fn();
    render(<ExportPanel name="Synthetic shop" version="saved" state={{ status: "idle" }} off={false} onRead={onRead} onChoose={() => {}} onDownload={() => {}} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Ratings" }));
    fireEvent.click(screen.getByRole("button", { name: "Read" }));
    expect(onRead).toHaveBeenCalledWith("saved", ["question-set"], { ratingFiles: [], picked: [] });
  });

  it("shows the count of ratings in the cut", () => {
    showPlan({ ratings: 3 });
    expect(screen.getByText("The cut holds 3 ratings.")).toBeTruthy();
  });

  it("shows the count of one rating", () => {
    showPlan({ ratings: 1 });
    expect(screen.getByText("The cut holds 1 rating.")).toBeTruthy();
  });

  it("shows the note about the account when the ratings list is empty", () => {
    showPlan({ ratings: 0, ratingNotes: [EXPORT_TEXT.noRatingRecords] });
    expect(screen.getByText(EXPORT_TEXT.noRatingRecords)).toBeTruthy();
  });

  it("offers the insurers to cut the ratings, with no Rules or Endorsements", () => {
    const onChoose = showPlan({ insurerChoices: INSURERS });
    screen.getByText(EXPORT_PANEL_TEXT.insurersRatingsNote);
    fireEvent.click(screen.getByRole("checkbox", { name: "Other Insurer" }));
    expect(onChoose).toHaveBeenCalledWith(expect.objectContaining({ insurers: [6] }));
  });

  it("names the ratings in the insurers note only with the Ratings kind", () => {
    showPlan({ kinds: ["question-set", "endorsements"], insurerChoices: INSURERS });
    fireEvent.click(screen.getByRole("checkbox", { name: "Ratings" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Endorsements" }));
    screen.getByText(EXPORT_PANEL_TEXT.insurersNote);
    expect(screen.queryByText(EXPORT_PANEL_TEXT.insurersRatingsNote)).toBeNull();
    expect(EXPORT_PANEL_TEXT.insurersNote).not.toContain("rating");
  });

  it("says what the risk-group choice cuts without the Ratings kind", () => {
    showPlan({ kinds: ["question-set"], choices: [{ sourceId: 12, name: "Contents" }] });
    fireEvent.click(screen.getByRole("checkbox", { name: "Ratings" }));
    expect(screen.getByText(/The choice cuts the question set only\.$/)).toBeTruthy();
  });

  it("gives the count of ratings from the panel text", () => {
    expect(EXPORT_PANEL_TEXT.ratingsInCut(2)).toBe("The cut holds 2 ratings.");
  });

  it("says that the risk-group choice cuts the ratings too", () => {
    showPlan({ choices: [{ sourceId: 12, name: "Contents" }] });
    expect(screen.getByText(EXPORT_PANEL_TEXT.riskGroupsNote, { exact: false })).toBeTruthy();
    expect(screen.getByText(EXPORT_PANEL_TEXT.riskGroupsRatings, { exact: false })).toBeTruthy();
  });
});
