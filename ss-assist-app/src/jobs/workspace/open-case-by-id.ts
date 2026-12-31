import type { ApiClient } from "../../client/api";
import type { Method } from "../../domain/proposal";
import { DEFAULT_VERSION } from "../../domain/scheme-version";
import { openCaseReply, type OpenCase } from "../case/useOpenCase";
import type { FindKind } from "../find/kinds";
import type { FoundCase } from "../find/search";
import { FIND_WORDS } from "../find/words";
import type { Loop } from "../useLoop";
import type { OpenSchemeState } from "./page";
import type { CaseWork } from "./useCaseWork";

// ask: the focus goes to the heading of the panel after the next render. askIfFree: the same, unless the person put the focus in
// another place.
export type HeadingFocus = { ask: () => void; askIfFree: () => void };

type OpenById = { method?: Method; quiet?: boolean; client?: ApiClient; byChat?: boolean; agreed?: number; focus?: boolean };

type Options = {
  loop: Loop;
  scheme: OpenSchemeState;
  readOnly: boolean;
  cases: CaseWork["cases"];
  openCaseAsking: CaseWork["openCaseAsking"];
  heading: HeadingFocus;
};

export function caseOpener({ loop, scheme, readOnly, cases, openCaseAsking, heading }: Options) {
  // The find panel: a picked row or the Case id tab. A case on another scheme, or with no scheme open, opens its scheme too,
  // with the Published question set. Then the case view takes the proposal column again.
  // A request in words passes the method of its model, for the badge of the reply. With quiet, the open says nothing
  // when it ends, and the caller says what it did. byChat: the chat opens no case over work, so the page does not ask.
  // client is the client of the usage job of the request. It gives the open
  // case, the reason of a failed open, or undefined.
  async function openCaseById(caseId: number, options: OpenById = {}): Promise<OpenCase | { failed: string } | { stayed: true } | undefined> {
    // With focus, the button that opened the case goes away. So the focus goes to the heading, and again when the heading of the
    // open case replaces it. It does not move when the person put it in another place.
    const focusCase = () => {
      if (options.focus) heading.askIfFree();
    };
    if (options.focus) heading.ask();
    loop.showCase();
    const open = options.byChat ? cases.open : openCaseAsking;
    const result = await open(caseId, { openSchemeId: scheme.subject?.schemeId, otherScheme: "open" }, options.client, options.agreed);
    // The person stays. The case that was open shows again. With none, the find panel does.
    if (result.kind === "declined") {
      const isBack = cases.stateNow().kind === "open";
      if (isBack) loop.showCase();
      if (isBack || loop.showFind()) heading.ask();
      return { stayed: true };
    }
    if (result.kind === "failed") {
      focusCase();
      if (!options.quiet) loop.say("assist", result.text, undefined, options.method);
      return { failed: result.text };
    }
    if (result.kind !== "open") return undefined;
    const { otherScheme } = result;
    if (otherScheme) await scheme.open({ schemeId: otherScheme.schemeId, name: otherScheme.name ?? "", version: DEFAULT_VERSION }, options.client);
    // A later open of another case replaced this one while its scheme opened. That open says what it read.
    if (!cases.isOpen(result.openCase.openId)) return undefined;
    if (options.quiet) return result.openCase;
    focusCase();
    loop.showCase(openCaseReply(result.openCase, readOnly), options.method);
    return result.openCase;
  }
  // A case opens at its latest record, because a change of status works on that one. So the page says when the person looked for an
  // earlier record. The question before this open covered the scheme of the case.
  async function openFound({ row }: FoundCase, kind: FindKind) {
    const opened = await openCaseById(row.caseId, { agreed: row.schemeId });
    if (kind !== "record" || opened === undefined || !("record" in opened)) return;
    const latest = opened.record.caseRecordId;
    if (latest !== row.caseRecordId) loop.say("assist", FIND_WORDS.earlierRecord(row.caseRecordId, latest));
  }
  return { openCaseById, openFound };
}

export type CaseOpener = ReturnType<typeof caseOpener>;
