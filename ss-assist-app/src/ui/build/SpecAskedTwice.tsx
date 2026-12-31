import { useId } from "react";
import type { TwiceChoice, TwiceGroup } from "../../domain/build/spec-asked-twice";
import { plainWords } from "../../domain/build/spec-texts";
import type { SpecSection } from "../../domain/build/spec-sections";
import type { LeaveQuestion } from "../../jobs/leave";
import { useLeave } from "../../jobs/useLeave";
import { LeaveBox } from "../parts/LeaveBox";

// The questions that two sections built (slice 11). The person says if they are one, and can change that. spec-asked-twice.ts has the rule.

const said = (texts: readonly string[]) => texts.map((text) => `"${text}"`).join(", ");
const COUNTS = ["", "", "two", "three", "four", "five"];

export const ASKED_TWICE_TEXT = {
  title: "Questions that can be the same",
  kept: (place: string, count: number) => `You kept the ${count === 1 ? "one" : "ones"} ${place}.`,
  both: "You kept both.",
  // questions: in the group, with the follow-up questions. copies: how many sections built them.
  open: (questions: number, copies: number) => (questions === 1 ? `These ${COUNTS[copies] ?? copies} questions have the same words. Do they ask for the same thing?` : `${COUNTS[copies] === "two" ? "Two" : copies} sections have these questions with the same words. Do they ask for the same things?`),
  // One of the questions has other words.
  openLike: (questions: number, copies: number) => `${questions === 1 ? `These ${COUNTS[copies] ?? copies} questions` : `The questions of ${COUNTS[copies] ?? copies} sections`} have nearly the same words. Do they ask for the same thing?`,
  words: (section: string, words: string | null) => `Section "${section}": ${words === null ? "Assist found no words for this question here." : `"${words}"`}`,
  later: (sections: readonly string[], words: string) => `Only this later sentence asks for it: "${words}" ${sections.length === 2 ? "Both" : "All the"} sections have no other words for it: ${said(sections)}.`,
  waits: (place: string, texts: readonly string[], isKept: boolean) => `${said(texts)} ${texts.length === 1 ? "comes" : "come"} before the question ${place} and ${texts.length === 1 ? "needs" : "need"} its answer. ${isKept ? "The broker then goes back to an earlier page." : "If you keep that question, the broker goes back to an earlier page."}`,
  keep: (place: string) => `Keep the one ${place}`,
  keepBoth: "Keep both",
  keepAll: "Keep both for all",
  keepAllNote: "This answers only the open lines. You can change each line after it.",
  onPage: (page: string) => `on page "${page}"`,
  ofSection: (title: string) => `of the section "${title}"`,
  shows: (place: string, text: string, shows: string | null) => `The one ${place}: "${text}" ${shows === null ? "always shows" : `shows when ${shows}`}.`,
  // A change after the reading of the rules or the rates.
  ask: ({ rules, rates }: { rules: boolean; rates: boolean }): LeaveQuestion | undefined => {
    const what = [...(rules ? ["the rules"] : []), ...(rates ? ["the rates"] : [])].join(" and ");
    if (what === "") return undefined;
    return {
      title: "Change the question that stays?",
      lines: [`Assist read ${what} with the other question. A part that names a question that goes cannot be built until Assist reads it again. The lists of ${what} show these parts.`, "Your decisions stay on this page. They apply again when you go back to the question of before."],
      stay: "Stay here",
      leave: "Yes, change the question",
    };
  },
} as const;

type Props = { groups: readonly TwiceGroup[]; sections: readonly SpecSection[]; off: boolean; isRead: { rules: boolean; rates: boolean }; onKeep: (group: string, choice: TwiceChoice) => void };

export function SpecAskedTwice({ groups, sections, off, isRead, onKeep }: Props) {
  const title = useId();
  const leaving = useLeave();
  if (groups.length === 0) return null;
  const T = ASKED_TWICE_TEXT;
  const openGroups = groups.filter(({ state }) => state === "open");
  // Both questions are there before the answer too, so this takes nothing out.
  const keepAll = () => {
    for (const { id } of openGroups) onKeep(id, { keep: "both" });
    document.getElementById(title)?.focus();
  };
  return (
    <section className="export-card" aria-labelledby={title}>
      <h2 id={title} className="export-card__title" tabIndex={-1} {...(openGroups.length > 0 ? { "data-to-decide": "" } : {})}>
        {T.title}
      </h2>
      {openGroups.length > 1 && (
        <div className="export-row">
          <button type="button" className="small-button" disabled={off} onClick={keepAll}>
            {T.keepAll}
          </button>
          <span className="mapping-row__source">{T.keepAllNote}</span>
        </div>
      )}
      <ul className="build-limits">
        {groups.map(({ id, state, kept, differs, sides, questions }) => {
          const pages = sides.map(({ page }) => page);
          const placeOf = (sectionId: string) => {
            const page = sides.find((side) => side.sectionId === sectionId)?.page ?? "";
            return page !== "" && pages.filter((one) => one === page).length === 1 ? T.onPage(page) : T.ofSection(sections.find((one) => one.id === sectionId)?.title ?? "");
          };
          const count = questions.length;
          const titleOf = (sectionId: string) => sections.find((one) => one.id === sectionId)?.title ?? "";
          const words = questions.flatMap(({ later, copies }) => (later === null ? copies.map((one) => T.words(titleOf(one.sectionId), one.words)) : [T.later(copies.map((one) => titleOf(one.sectionId)), later)]));
          const texts = questions.map(({ copies }) => [...new Map(copies.map(({ text }) => [plainWords(text), text])).values()]);
          const open = texts.some((own) => own.length > 1) ? T.openLike : T.open;
          const line = state === "both" ? T.both : kept === null ? open(count, sides.length) : T.kept(placeOf(kept), count);
          const choose = (keep: string) => leaving.ask(kept === null && keep === "both" ? undefined : T.ask(isRead), () => onKeep(id, { keep }));
          return (
            <li key={id}>
              {said(texts.flat())}. {line}
              {/* A question and its follow-up question can come from one sentence. */}
              {state === "open" && [...new Set(words)].map((one) => <p key={one} className="compare__note">{one}</p>)}
              {sides.filter(({ sectionId, waits }) => waits.length > 0 && (kept === null ? state === "open" : kept === sectionId)).map(({ sectionId, waits }) => <p key={sectionId} className="compare__note">{T.waits(placeOf(sectionId), waits, kept !== null)}</p>)}
              {differs && questions.flatMap(({ copies }) => copies.map(({ sectionId, name, text, shows }) => <p key={name} className="compare__note">{T.shows(placeOf(sectionId), text, shows)}</p>))}
              <div className="export-row">
                {sides.filter(({ sectionId, canKeep }) => canKeep && sectionId !== kept).map(({ sectionId }) => (
                  <button key={sectionId} type="button" className="small-button" disabled={off} onClick={() => choose(sectionId)}>
                    {T.keep(placeOf(sectionId))}
                  </button>
                ))}
                {state !== "both" && (
                  <button type="button" className="small-button" disabled={off} onClick={() => choose("both")}>
                    {T.keepBoth}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <LeaveBox leaving={leaving} onNoOpener={() => document.getElementById(title)?.focus()} />
    </section>
  );
}
