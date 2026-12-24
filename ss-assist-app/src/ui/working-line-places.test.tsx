// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_BATCH_LIMITS } from "../domain/bundle/batch";
import { DEFAULT_HISTORIC_CUT } from "../domain/bundle/historic";
import type { Manifest } from "../domain/bundle/types";
import { EXPORT_PANEL_TEXT, ExportPanel } from "./bundle/ExportPanel";
import { ImportPanel } from "./bundle/ImportPanel";
import type { ExportPlan } from "./bundle/useExport";
import { CaseAnswers } from "./case/CaseAnswers";
import { CaseColumn } from "./case/CaseContext";
import { ClientSearch } from "./case/ClientSearch";
import { CONSEQUENCES_UI_TEXT, ConsequencesBlock } from "./case/Consequences";
import { FindCase } from "./case/FindCase";
import { NO_FILTERS } from "./case/useCaseList";
import type { ClientSearchState } from "./case/useClientSearch";
import { COMPARE_TEXT, CompareVersions } from "./CompareVersions";
import { ClientAgentPick } from "./ingest/ClientAgentPick";
import { QuoteResultPart } from "./ingest/QuoteProposal";
import { UnreadPagesNote, VISION_NOTE_TEXT } from "./ingest/UnreadPagesNote";
import type { QuoteWrite } from "./ingest/useQuoteWrite";
import { LoopProgress } from "./Proposal";
import { RuleTest } from "./rules/RuleTest";
import type { RulesData } from "./rules/useRules";

// Nic, 2026-11-29: each place where Assist waits on work in progress shows the working line of the submission ingest.
// Each test renders the in-progress state of one place and checks that its text is in a working line.
// Synthetic data only.

afterEach(cleanup);

// The working line that holds the text, or null.
function lineOf(text: string): Element | null {
  return screen.getByText(text).closest(".working-line");
}

const NONE = () => {};

describe("the working line in each in-progress state", () => {
  it("LoopProgress: in the heading, with the heading name and aria-busy kept", () => {
    const { container } = render(<LoopProgress stage="Load" startedAt={Date.now()} />);
    expect(lineOf("Working on your message")).not.toBeNull();
    expect(screen.getByRole("heading", { name: "Working on your message" })).toBeTruthy();
    expect(container.querySelector("article")?.getAttribute("aria-busy")).toBe("true");
    // The panel had no live region, and it gets none.
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("LoopProgress: counts from startedAt, so the time does not reset when the panel mounts again", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-12-04T10:00:00Z"));
      const startedAt = Date.now();
      vi.setSystemTime(startedAt + 75_000);
      const first = render(<LoopProgress stage="Act" startedAt={startedAt} />);
      expect(first.container.querySelector(".working-line__time")?.textContent).toBe("1 min 15 s");
      first.unmount();
      vi.setSystemTime(startedAt + 80_000);
      const again = render(<LoopProgress stage="Act" startedAt={startedAt} />);
      expect(again.container.querySelector(".working-line__time")?.textContent).toBe("1 min 20 s");
    } finally {
      vi.useRealTimers();
    }
  });

  it("QuoteResultPart: while the quote write runs", () => {
    const write = { purpose: "new-business", progress: { kind: "running" }, detail: undefined } as unknown as QuoteWrite;
    render(<QuoteResultPart write={write} />);
    expect(lineOf("Assist is making the quote.")).not.toBeNull();
  });

  it("UnreadPagesNote: while the vision model reads pages", () => {
    const reads = [
      { page: 2, detail: "The page has no text layer.", status: "reading" as const, failure: null },
      { page: 3, detail: "The page has no text layer.", status: "waiting" as const, failure: null },
    ];
    const pages = reads.map(({ page, detail }) => ({ page, reason: "no-text" as const, detail }));
    render(<UnreadPagesNote pages={pages} reads={reads} />);
    expect(lineOf(VISION_NOTE_TEXT.reading(2))).not.toBeNull();
  });

  it("ClientAgentPick: while the client search reads", () => {
    render(
      <ClientAgentPick
        locked={false}
        viaAgent={null}
        client={null}
        clientSearch={{ kind: "reading", query: "Synth" }}
        onClientSearch={NONE}
        onClientPick={NONE}
        onClientClear={NONE}
        agent={null}
        agentSearch={{ kind: "reading" }}
        onAgentSearch={NONE}
        onAgentPick={NONE}
        onAgentClear={NONE}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Find a client" }));
    fireEvent.click(screen.getByRole("button", { name: "Find an agent" }));
    const lines = screen.getAllByText("Reading.").map((element) => element.closest(".working-line--small"));
    expect(lines).toHaveLength(2);
    for (const line of lines) expect(line).not.toBeNull();
  });

  it("CaseAnswers: while the question text is read", () => {
    render(<CaseAnswers answers={[]} names={null} reading />);
    expect(lineOf("Reading the question text.")).not.toBeNull();
  });

  it("CaseColumn: while the case is read, with the heading kept", () => {
    render(<CaseColumn state={{ kind: "reading", caseId: 4242 }} questions={{ kind: "reading" }} readOnly={false} onFindAnother={NONE} />);
    expect(screen.getByRole("heading", { name: "Opening case 4242" })).toBeTruthy();
    expect(lineOf("Reading case 4242")).not.toBeNull();
  });

  it("ConsequencesBlock: while the rules are read", () => {
    render(<ConsequencesBlock view={{ kind: "reading", target: "Quoted" } as never} onAnswer={NONE} onChangeAnswer={NONE} />);
    expect(lineOf(CONSEQUENCES_UI_TEXT.reading)).not.toBeNull();
    expect(screen.getByRole("status").textContent).toBe(CONSEQUENCES_UI_TEXT.reading);
  });

  it("ClientSearch: while the clients are searched, and while the case records of a client are read", () => {
    const client = { clientId: 7, clientRef: null, name: "Synthetic Ltd", title: null, firstname: null, surname: null, badClient: false };
    const searching: ClientSearchState = { revision: 1, search: { kind: "reading", query: "Synth" }, picked: null };
    render(<ClientSearch state={searching} openSchemeId={undefined} onSearch={NONE} onPick={NONE} onOpenCase={NONE} />);
    expect(lineOf("Searching the clients")).not.toBeNull();
    cleanup();
    const picked: ClientSearchState = { revision: 1, search: { kind: "none" }, picked: { client, records: { kind: "reading" } } };
    render(<ClientSearch state={picked} openSchemeId={undefined} onSearch={NONE} onPick={NONE} onOpenCase={NONE} />);
    expect(lineOf("Reading the case records of the client")).not.toBeNull();
  });

  it("FindCase: while the case records of the scheme are read", () => {
    render(
      <FindCase
        scheme={{ schemeId: 12, name: "Synthetic scheme" }}
        sourcesRead={0}
        filters={NO_FILTERS}
        state={{ kind: "reading", key: "k" }}
        onFilter={NONE}
        onClearFilters={NONE}
        onReadNext={NONE}
        onOpenCase={NONE}
        datesReversed={false}
        clients={{ revision: 0, search: { kind: "none" }, picked: null }}
        onSearchClients={NONE}
        onPickClient={NONE}
        tab="scheme"
        onTab={NONE}
      />,
    );
    expect(lineOf("Reading the case records")).not.toBeNull();
  });

  it("CompareVersions: while the two versions and the list are read, with one live region", () => {
    render(<CompareVersions name="Synthetic scheme" list={{ status: "reading" }} state={{ status: "reading" }} onCompare={NONE} />);
    expect(lineOf(COMPARE_TEXT.reading)).not.toBeNull();
    expect(lineOf(COMPARE_TEXT.listReading)).not.toBeNull();
    const statuses = screen.getAllByRole("status");
    expect(statuses).toHaveLength(1);
    expect(statuses[0].textContent).toContain(COMPARE_TEXT.reading);
  });

  it("RuleTest: while the case is read", () => {
    render(<RuleTest data={{} as RulesData} view={{ kind: "reading", caseId: 4242 }} onRead={NONE} onChoose={NONE} onRun={NONE} onOpenScheme={NONE} />);
    expect(lineOf("Reading case 4242")).not.toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Reading case 4242");
  });

  it("ExportPanel: while the read runs, and while the cut builds", () => {
    render(<ExportPanel name="Synthetic shop" version="saved" state={{ status: "reading" }} off={false} onRead={NONE} onChoose={NONE} onDownload={NONE} />);
    expect(lineOf(EXPORT_PANEL_TEXT.reading)).not.toBeNull();
    expect(screen.getByRole("status").textContent).toBe(EXPORT_PANEL_TEXT.reading);
    cleanup();
    render(<ExportPanel name="Synthetic shop" version="saved" state={{ status: "ready", plan: plan(), building: true }} off={false} onRead={NONE} onChoose={NONE} onDownload={NONE} />);
    expect(lineOf(EXPORT_PANEL_TEXT.building)).not.toBeNull();
  });

  it("ImportPanel: while the files are checked, and while the target is read", () => {
    const mapProps = { mapping: { status: "idle" as const }, review: undefined, onMap: NONE, onChoose: NONE, choices: new Map() };
    render(<ImportPanel environment="dev" readOnly={false} state={{ status: "checking" }} onLoad={NONE} {...mapProps} />);
    expect(lineOf("Assist is checking the files against the manifest.")).not.toBeNull();
    cleanup();
    const checked = { status: "checked", files: new Map(), check: { problems: [], manifest: manifest() }, format: undefined } as never;
    render(<ImportPanel environment="dev" readOnly={false} state={checked} onLoad={NONE} {...mapProps} mapping={{ status: "reading" }} />);
    expect(lineOf("Assist is reading the insurers and the lookups of dev.")).not.toBeNull();
  });
});

function plan(): ExportPlan {
  return {
    version: "saved",
    kinds: ["question-set", "ratings"],
    choices: [],
    chosen: [],
    insurerChoices: [],
    chosenInsurers: [],
    exclusions: [],
    historic: [],
    historicCut: DEFAULT_HISTORIC_CUT,
    references: { total: 0, held: 0 },
    units: 1,
    batches: 1,
    batchList: [{ file: "rules-1.json", kinds: ["rules"], unitCount: 1, bytes: 500, dependsOn: [], overLimit: false }],
    limits: DEFAULT_BATCH_LIMITS,
    bytes: 500,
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

function manifest(): Manifest {
  return {
    format: { name: "schemeserve-assist-bundle", version: 1 },
    bundleId: "b-working-1",
    source: { environment: "dev", schemeId: 101, schemeName: "Synth Shop", questionSetVersion: "published", readAt: "2026-11-27T10:00:00.000Z" },
    scheme: { primaryCategory: { sourceId: 4, name: "" }, insurers: [] },
    cut: { kinds: ["question-set"], riskGroups: [], insurers: [] },
    units: [{ kind: "question-set", sourceId: 101, batch: "question-set-1.json" }],
    batches: [{ file: "question-set-1.json", kinds: ["question-set"], unitCount: 1, bytes: 2048, sha256: "ab", dependsOn: [] }],
    references: [],
    unmoved: [],
  };
}
