import { useMemo } from "react";
import { documentTemplatesPath, endorsementLibraryPath } from "../../client/library";
import { rulesPath } from "../../client/rules";
import { lookupIdsOfSet } from "../../domain/bundle/scheme";
import type { EnvironmentName } from "../../domain/environments";
import type { QuestionSet } from "../../domain/question-set/types";
import { useDebug } from "../debug";
import { EnvTag } from "../EnvTag";
import { DEBUG_ONLY_KINDS, viewerOf, type ViewableSource } from "./source-reader";
import { SourceHead, useSourcePress } from "./SourceRow";

// Slice 7 Task 20 (Nic, 2026-12-02): the open-scheme row has a card for the insurers, the rules, the endorsements, the
// lookups that the set names, and the document templates. The Load stage did not read them, so they are not sources of
// the proposal. A card has no read time and no count. It reads nothing until the person presses Show, so the open of a
// scheme sends the same requests as before. Show uses the viewer of Task 19 for the kind, and Hide drops the data.

export const SCHEME_CARD_TEXT = {
  showReads: "Show reads it from SchemeServe.",
  lookups: "Show lists the lookups that the question set names, with no read. Then Show reads the rows of one lookup.",
  noLookup: "The question set names no lookup.",
  setUnread: "Assist cannot list the lookups, because the question set does not parse.",
} as const;

type Card = { source: ViewableSource; note: string; show: boolean };

// The line of the Lookups card. With no parsed set, Assist cannot list the lookups.
function lookupNote(set: QuestionSet | undefined, count: number): string {
  if (set === undefined) return SCHEME_CARD_TEXT.setUnread;
  return count === 0 ? SCHEME_CARD_TEXT.noLookup : SCHEME_CARD_TEXT.lookups;
}

// The cards of one open scheme, in order. The lookups come from the parsed set, with no request. The set holds no
// lookup names, so each lookup has the name "" and its row shows the id.
function cardsOf(schemeId: number, environment: EnvironmentName, set: QuestionSet | undefined): Card[] {
  const card = (name: string, path: string): Card => ({ source: { name, environment, path }, note: SCHEME_CARD_TEXT.showReads, show: true });
  const lookups = set === undefined ? [] : lookupIdsOfSet(set).map((id) => ({ id, name: "" }));
  return [
    card("Insurers", `/insurers?schemes=${schemeId}`),
    card("Rules", rulesPath(schemeId)),
    card("Endorsements", endorsementLibraryPath(schemeId)),
    // "/datalookups/{id}" is the path of many lookup reads by id, as export gives it. With its records, viewerOf gives
    // the "lookups" viewer, which lists the records with no request and opens the row viewer of each lookup.
    { source: { name: "Lookups", environment, path: "/datalookups/{id}", records: lookups }, note: lookupNote(set, lookups.length), show: lookups.length > 0 },
    card("Document templates", documentTemplatesPath(schemeId)),
  ];
}

export function SchemeConfigCards({ schemeId, environment, set }: { schemeId: number; environment: EnvironmentName; set: QuestionSet | undefined }) {
  const { debug } = useDebug();
  const cards = useMemo(() => cardsOf(schemeId, environment, set), [schemeId, environment, set]);
  // A kind of DEBUG_ONLY_KINDS, such as the document templates, has its card only in debug.
  const shown = cards.filter(({ source }) => {
    const kind = viewerOf(source);
    return kind !== undefined && (debug || !DEBUG_ONLY_KINDS.has(kind.kind));
  });
  return (
    <ul className="source-list" aria-label="Scheme configuration">
      {shown.map((card) => (
        <ConfigCard key={card.source.name} {...card} />
      ))}
    </ul>
  );
}

function ConfigCard({ source, note, show }: ReturnType<typeof cardsOf>[number]) {
  const { debug } = useDebug();
  const { press, viewer } = useSourcePress(source);
  return (
    <li className="source-row" aria-label={source.name}>
      <SourceHead source={source} press={show ? press : undefined}>
        <div className="source-row__meta">
          <EnvTag environment={source.environment} />
          {debug && <code className="source-row__path">{source.path}</code>}
          <span className="source-row__note">{note}</span>
        </div>
      </SourceHead>
      {show && viewer}
    </li>
  );
}
