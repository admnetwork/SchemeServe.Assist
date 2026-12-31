import type { QuestionSetVersion } from "../../client/schemes";
import type { FindKind, FindPurpose } from "../find/kinds";
import type { SchemeChoice } from "../find/scheme-choice";
import type { FoundCase } from "../find/search";
import type { Exit } from "../leave";
import type { OpenSchemeRef } from "../loop";
import type { LoopView } from "../useLoop";

// The controls that leave a view, and what each one closes (slice 19 Task 24).

// A panel that a button of the subject bar shows.
export type PanelName = "compare" | "ingest" | "export" | "synthetic" | "specification" | "tables" | "endorsement-load" | "import" | "build";

// A control that leaves the view. It can drop work in progress, so the page asks first.
export type Leave =
  | { to: "start" | "cases" | "case" | "usage" | "personal" }
  | { to: "proposal"; id: string }
  | { to: "panel"; panel: PanelName }
  | { to: "rules"; scheme: OpenSchemeRef }
  | { to: "open"; choice: SchemeChoice; purpose: FindPurpose }
  // A case of the search.
  | { to: "found"; found: FoundCase; kind: FindKind }
  | { to: "scheme-rules"; schemeId: number; name: string | null }
  | { to: "version"; version: QuestionSetVersion }
  // The Saved or the Published set of the scheme of a proposal. loaded is that proposal, when its button then goes.
  | { to: "read-again"; scheme: OpenSchemeRef; version: QuestionSetVersion; loaded?: string }
  // A change in words, from a page with no chat.
  | { to: "edit"; text: string }
  | { to: "sign-out"; go: () => void };

// Asks before the control drops work in progress. onGo runs before the control acts.
export type AskLeaveTo = (leave: Leave, onGo?: () => void) => void;

type Now = {
  view: LoopView["kind"];
  // The id of the open scheme.
  openSchemeId: number | undefined;
  // "Open or find" during a run opens the scheme search only. The panel in view stays.
  findKeepsPanel: boolean;
};

// What the click closes. undefined: nothing closes, because the panel that it shows is in view now, or because the panel in
// view stays during a run.
export function exitOf(leave: Leave, { view, openSchemeId, findKeepsPanel }: Now): Exit | undefined {
  const ofScheme = (schemeId: number): Exit => (schemeId === openSchemeId ? "version" : "scheme");
  switch (leave.to) {
    case "sign-out":
      return "page";
    case "start":
      return "scheme";
    case "open":
      return ofScheme(leave.choice.schemeId);
    case "scheme-rules":
      return ofScheme(leave.schemeId);
    case "version":
    case "read-again":
      return "version";
    case "panel": {
      if (view === leave.panel) return undefined;
      return leave.panel === "import" || leave.panel === "build" ? "panel" : "view";
    }
    case "cases":
      return view === "find" || findKeepsPanel ? undefined : "view";
    case "found":
      return leave.found.row.schemeId !== openSchemeId ? "scheme" : view === "case" ? undefined : "view";
    case "case":
    case "usage":
    case "personal":
      return view === leave.to ? undefined : "view";
    default:
      return "view";
  }
}
