import { DEFAULT_VERSION } from "../../domain/scheme-version";
import type { FindTab } from "../case/find-view";
import type { FindPurpose } from "../find/kinds";
import type { SchemeChoice } from "../find/scheme-choice";
import { leaveQuestion, type InProgress } from "../leave";
import type { OpenSchemeRef } from "../loop";
import type { Loop } from "../useLoop";
import { exitOf, type AskLeaveTo, type Leave, type PanelName } from "./leave-to";
import type { CaseOpener } from "./open-case-by-id";
import type { OpenSchemeState } from "./page";
import type { LeaveDoor } from "./useLeaveDoor";

// What each control that leaves a view does, after the question (slice 19 Task 24). A tool of the chat does not come here,
// because the chat never closes a panel with work in it.

type Options = {
  door: LeaveDoor;
  loop: Loop;
  scheme: OpenSchemeState;
  // What the person did not finish, at the moment of the call.
  workNow: () => InProgress;
  off: Readonly<{ findKeepsPanel: boolean; buildHeld: boolean; startOff: boolean; showCaseOff: boolean; usageOff: boolean; rulesOff: boolean }>;
  closeFind: () => void;
  setFindTab: (tab: FindTab) => void;
  closeCase: () => void;
  openFound: CaseOpener["openFound"];
  // Shows a proposal, and moves the focus to its heading.
  select: (id: string) => void;
  showPanel: Readonly<Record<PanelName, (() => void) | undefined>>;
  openRules: (scheme: OpenSchemeRef) => Promise<unknown>;
  // The person used Load again of this proposal.
  onLoadedAgain: (id: string) => void;
  sendEdit: (text: string) => Promise<unknown>;
};

export function leaveActions({ door, loop, scheme, workNow, off, closeFind, setFindTab, closeCase, openFound, select, showPanel, openRules, onLoadedAgain, sendEdit }: Options): AskLeaveTo {
  // Each control that leaves a view uses this. It asks one time when the click drops work, and else it goes at once.
  function askLeaveTo(leave: Leave, onGo?: () => void) {
    const exit = exitOf(leave, { view: loop.view.kind, openSchemeId: scheme.subject?.schemeId, findKeepsPanel: off.findKeepsPanel });
    if (off.buildHeld && exit !== "page" && exit !== "panel" && exit !== undefined) return;
    door.leaving.ask(exit && leaveQuestion(exit, workNow()), () => {
      onGo?.();
      door.go.current(leave);
    });
  }
  function leaveTo(leave: Leave) {
    // The click shows another part of the page, so the search over the page closes.
    if (leave.to !== "sign-out") closeFind();
    switch (leave.to) {
      case "start":
        if (off.startOff || !loop.showStart()) return;
        closeCase();
        scheme.clear();
        return;
      case "cases":
        setFindTab("scheme");
        if (!off.findKeepsPanel) loop.showFind();
        return;
      case "found":
        void openFound(leave.found, leave.kind);
        return;
      case "case":
        if (!off.showCaseOff) loop.showCase();
        return;
      case "usage":
        if (!off.usageOff) loop.showUsage();
        return;
      case "personal":
        if (!off.usageOff) loop.showPersonal();
        return;
      case "proposal":
        select(leave.id);
        return;
      case "panel":
        showPanel[leave.panel]?.();
        return;
      case "rules":
        if (!off.rulesOff) void openRules(leave.scheme);
        return;
      case "open":
        void openChoice(leave.choice, leave.purpose);
        return;
      case "scheme-rules":
        void openSchemeRules(leave.schemeId, leave.name);
        return;
      case "version":
        void scheme.changeVersion(leave.version);
        return;
      case "read-again": {
        const { loaded } = leave;
        if (loaded !== undefined) onLoadedAgain(loaded);
        void scheme.open({ ...leave.scheme, version: leave.version }, undefined, { exact: true });
        return;
      }
      case "edit":
        void sendEdit(leave.text);
        return;
      case "sign-out":
        leave.go();
    }
  }
  async function openChoice(choice: SchemeChoice, purpose: FindPurpose) {
    const opened = await scheme.open(choice);
    if (purpose === "rules" && opened) await openRules(opened);
    if (purpose === "submission" && opened) loop.showIngest();
  }
  // The control of a refused case: open the case's scheme by the open path of the subject bar, then read its rules.
  async function openSchemeRules(schemeId: number, name: string | null) {
    const opened = await scheme.open({ schemeId, name: name ?? "", version: scheme.subject?.version ?? DEFAULT_VERSION });
    if (opened) await openRules(opened);
  }
  door.work.current = workNow;
  door.go.current = leaveTo;
  door.ask.current = askLeaveTo;
  return askLeaveTo;
}
