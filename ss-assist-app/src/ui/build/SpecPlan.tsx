import { useId, useMemo } from "react";
import { notBuilt, type NotBuiltPart, type PartKind } from "../../domain/build/rules/not-built";
import { pageKey, type SpecPlan } from "../../domain/build/spec-plan";
import { specNameIndex } from "../../domain/build/spec-build";
import type { AskedAgainst, LeftOutAsks, NoAsk, PlacedSection } from "../../domain/build/spec-early-reads";
import { CALLS_IN_FLIGHT, planNeeds } from "../../domain/build/spec-schedule";
import type { UnclearItems } from "../../domain/build/spec-item-needs";
import type { SpecSection } from "../../domain/build/spec-sections";
import type { QuestionSet } from "../../domain/question-set/types";
import { isMarkdownName, markdownDocument } from "../../domain/office/file-document";
import { FILE_VIEWER_TEXT, ViewButton } from "../parts/FileViewer";
import { AssistSays } from "../SchemeEditParts";
import { plural } from "../text";
import { Disclosure } from "./choice-parts";
import { RATING_READ_TEXT } from "./rating-read-text";
import { RULES_TEXT } from "./rules-review-text";
import { SpecWords } from "./SpecWords";
import { SPEC_READ_TEXT } from "../../jobs/build/spec-read";
import { PictureList } from "./SpecPictures";
import { schemePlan } from "../../domain/build/scheme-plan";
import { SectionText } from "./SpecText";
import { Card, type CardFold } from "../bundle/Card";
import type { SpecDivision, SpecSource } from "../../jobs/build/useSpecBuild";

export { SectionText };

// The first steps of a specification build (slice 11 Task 22): the sections of the specification, and the page plan of the
// model. The person confirms the plan before the first section call. The Confirm starts model calls only.

export const SPEC_PLAN_TEXT = {
  readTitle: "What the specification holds",
  sections: (count: number, characters: number) => `${plural(count, "section", "sections")}, ${characters.toLocaleString("en-GB")} characters. Each section is one unit of the build.`,
  unread: "Assist could not read these pages of the PDF, so the build does not have their text:",
  makeNote: "The model gets the titles of the sections and the page titles of the base question set. It does not get the text of a section. The plan can take 2 minutes or more.",
  // For a specification with no heading, before the model found its sections (Task 35).
  makeNoteDivide: "The model first gets the whole text of the specification, to find where each subject starts. A long text goes in parts, with one call for each part. Assist then cuts the text into sections. After that, other calls get the text of each section that can ask for something, and they list its questions. The last call gets the titles of the sections, these questions, and the page titles of the base question set, and it makes the plan. This can take 5 minutes or more.",
  make: "Make the page plan",
  again: "Make the plan again",
  problems: "Assist cannot use the plan, and it built nothing.",
  title: "Page plan",
  lead: "The model planned these pages from the section titles. Check that each section is on the correct page. The build puts the questions in this order.",
  newPage: "New page",
  oldPage: "A page of the base question set",
  notUsed: "Sections with no question",
  notUsedLead: "The pages have questions only, and Assist found no question in these sections. It still reads them for the rules, and for the rating when they have an amount. When one of these sections has questions that you need, make the plan again.",
  // After the Confirm, the panel has no button for a new plan. A new load of the file starts again.
  notUsedLeadBuild: "The pages have questions only, and Assist found no question in these sections. It still reads them for the rules, and for the rating when they have an amount. When one of these sections has questions that you need, load the specification again and make a new plan.",
  notUsedLabel: (count: number) => `the sections with no question (${count})`,
  noBuild: "Sections that probably need no build",
  noBuildLabel: (count: number) => `the sections that probably need no build (${count})`,
  rulesParts: "Parts with rules, warnings, and endorsements",
  rulesPartsLabel: (parts: readonly NotBuiltPart[]) => `the parts with rules, warnings, and endorsements (${parts.map((part) => SPEC_PLAN_TEXT.part(part)).join(", ")})`,
  rulesPartsLead: `The pages do not have these parts, and a new plan does not change that. After the build, Assist reads them in "${RULES_TEXT.title}", and the import creates the ones that are ready to build. Assist makes a First Premium rating from the rates in "${RATING_READ_TEXT.title}". The Statement of Fact and the Policy Schedule are in "Documents", after the build.`,
  toConfirm: "Go to the Confirm of the plan",
  read: (sections: number, characters: number) => `${plural(sections, "section", "sections")}, ${characters.toLocaleString("en-GB")} characters.`,
  notRead: (pages: number) => `${plural(pages, "page", "pages")} not read.`,
  toRules: "Go to the rules",
  kinds: { referral: "Referral rules", decline: "Decline rules", warning: "Warnings", endorsement: "Endorsements" } satisfies Record<PartKind, string>,
  part: ({ kinds, rows, items }: NotBuiltPart) => {
    const count = [...(rows === 0 ? [] : [plural(rows, "row", "rows")]), ...(items === 0 ? [] : [plural(items, "list item", "list items")])].join(" and ");
    return `${kinds.map((kind) => SPEC_PLAN_TEXT.kinds[kind]).join(" and ")}${count === "" ? "" : `: ${count}`}`;
  },
  allUsed: "Each section is on a page.",
  confirm: "Confirm the plan and build",
  after: (titles: readonly string[]) => ` (Assist builds this section after ${titles.map((title) => `"${title}"`).join(" and ")})`,
  calls: (count: number, atOnce: number) => `Assist makes ${plural(count, "model call", "model calls")}, one for each section, ${atOnce === 1 ? "one at a time" : `at most ${atOnce} at the same time`}. Most calls take 40 seconds to 2 minutes, and one can take more than 5 minutes.`,
  readCalls: (count: number) => `Assist also makes ${plural(count, "call", "calls")} that ${count === 1 ? "reads" : "read"} the questions in the text of ${plural(count, "section", "sections")}, because no table lists them. Assist compares the build with these questions.`,
  general: "Sentences about more than one subject",
  generalLead: "The model found these sentences. They can say how to ask the questions of another section. So Assist gives them to the calls that plan the pages, and that read, build, or correct a section. The calls that suggest questions do not get them. Check that none is missing.",
  changes: "Sentences that change an earlier statement",
  changesLead: "The model found these sentences. Assist gives them to the calls that read, build, or correct an earlier section, and to the calls that suggest questions. The later sentence wins. Check that each one is there.",
  changesNotUsed: (count: number) => `Assist did not use ${plural(count, "more sentence", "more sentences")} about a change, because ${count === 1 ? "it is" : "they are"} not one clear sentence in the text.`,
  generalNotUsed: (count: number) => `Assist did not use ${plural(count, "more sentence", "more sentences")} of the model, because ${count === 1 ? "it is" : "they are"} not one clear sentence in the text.`,
  placedTitle: "Sections that Assist put on a page",
  placed: (count: number) => `The model left out ${plural(count, "section", "sections")} that ${count === 1 ? "has" : "have"} questions. Assist put ${count === 1 ? "it" : "each one"} on the page of the section beside it. Check the page.`,
  placedItem: (title: string, page: string, reason: string) => `"${title}" is on "${page}". The model left it out with this reason: ${reason}`,
  againstTitle: "Parts with questions that the first reading did not find",
  against: (title: string, questions: readonly string[]) => `"${title}": The first reading said that this part asks nothing, but Assist found these questions: ${questions.map((question) => `"${question}"`).join(", ")}.`,
  againstLead: "Check that each one is a question to the client or the broker, and not a rule for a document or for the build.",
  noAskTitle: "Questions that Assist left out, because their words ask for nothing",
  noAskLead: "Assist left out these questions, because their words ask for nothing. The build has nothing from these parts, so check each sentence.",
  noAskLabel: (count: number) => `the ${count === 1 ? "question" : `${count} questions`} that Assist left out, because the words ask for nothing`,
  noAsk: (title: string, sentence: string, questions: readonly string[]) => `"${title}": ${questions.map((question) => `"${question}"`).join(", ")}, from "${sentence}"`,
  unclearItemsTitle: "Tables that Assist cannot find for certain",
  unclearItemsLead: "The specification says in general how it asks for these items. A section about them must run after the section that makes their table, but Assist cannot say which section that is. Check the questions of these items in the build.",
  unclearItem: (noun: string, titles: readonly string[]) => `"${noun}": ${titles.length === 0 ? "no section clearly makes the table." : `one of these sections can make the table: ${titles.map((title) => `"${title}"`).join(", ")}.`}`,
  canHoldRate: "It can have a rate or a charge.",
  forDocuments: "Assist uses it for the documents.",
  leftOutTitle: "Sections on no page that ask for something",
  leftOutAsks: (count: number) => `The plan leaves out ${plural(count, "section", "sections")} that ${count === 1 ? "asks" : "ask"} the client or the broker for something. The build does not have these questions.`,
  leftOutItem: (title: string, questions: readonly string[] | null) => `"${title}"${questions === null ? " asks for something. Read its text to see what." : ` asks: ${questions.map((question) => `"${question}"`).join(", ")}.`}`,
  // The text of a section on no page with no question goes to the model only in this call, so the person reads it before the Confirm.
  lastCall: "After the build, more calls get the text of the whole specification in parts, also the sections on no page, and the questions of the build. The model then suggests questions that the rules need. You can use the build while these calls run.",
  confirmNote: "A typed reply never confirms. This button starts model calls only. It writes nothing to SchemeServe.",
} as const;

// division is absent for a specification with headings, and before the call that finds the sections.
export function SpecReadView({ source: { file, read }, division, fold }: { source: SpecSource; division?: SpecDivision; fold?: CardFold }) {
  const { text, startOnly, unread, pictures = [] } = read;
  const sections = division?.sections ?? read.sections;
  const note = division === undefined ? SPEC_READ_TEXT.startOnly : division.by === "model" ? SPEC_READ_TEXT.byModel(division.notPlaced, division.failedParts, division.why) : SPEC_READ_TEXT.byCode(division.why ?? SPEC_READ_TEXT.noPlace);
  return (
    <Card title={SPEC_PLAN_TEXT.readTitle} fold={fold}>
      <p className="compare__note">{SPEC_PLAN_TEXT.sections(sections.length, text.length)}</p>
      {isMarkdownName(file) && (
        <div className="export-row">
          <ViewButton label={`${FILE_VIEWER_TEXT.view} ${file}`} file={() => markdownDocument(file, text, "build-specification")} />
        </div>
      )}
      {startOnly && <p className="banner banner--unknown-outcome">{note}</p>}
      {unread.length > 0 && (
        <div className="error" role="alert">
          <p>{SPEC_PLAN_TEXT.unread}</p>
          <ul className="build-limits">
            {unread.map(({ page, detail }) => (
              <li key={page}>{`Page ${page}: ${detail}`}</li>
            ))}
          </ul>
        </div>
      )}
      <PictureList pictures={pictures} />
      {division !== undefined && division.general.length > 0 && (
        <>
          <h3 className="export-card__label">{SPEC_PLAN_TEXT.general}</h3>
          <p className="compare__note">{SPEC_PLAN_TEXT.generalLead}</p>
          <ul className="build-limits" aria-label={SPEC_PLAN_TEXT.general}>
            {division.general.map(({ start, text: sentence }) => (
              <li key={start}>{sentence}</li>
            ))}
          </ul>
        </>
      )}
      {division !== undefined && division.changes.length > 0 && (
        <>
          <h3 className="export-card__label">{SPEC_PLAN_TEXT.changes}</h3>
          <p className="compare__note">{SPEC_PLAN_TEXT.changesLead}</p>
          <ul className="build-limits" aria-label={SPEC_PLAN_TEXT.changes}>
            {division.changes.map(({ start, text: sentence }) => (
              <li key={start}>{sentence}</li>
            ))}
          </ul>
        </>
      )}
      {division !== undefined && division.changesNotUsed > 0 && <p className="compare__note">{SPEC_PLAN_TEXT.changesNotUsed(division.changesNotUsed)}</p>}
      {division !== undefined && division.generalNotUsed > 0 && <p className="compare__note">{SPEC_PLAN_TEXT.generalNotUsed(division.generalNotUsed)}</p>}
      <Disclosure label="the sections">
        {() => (
          <ul className="build-list" aria-label="Sections of the specification">
            {sections.map((section) => (
              <li key={section.id} className="build-item">
                <span className="build-item__name">{section.title}</span>
                <SectionText section={section} />
              </li>
            ))}
          </ul>
        )}
      </Disclosure>
    </Card>
  );
}

// readsLeft counts the calls that read a text after the Confirm.
type PlanStepProps = { plan: SpecPlan; sections: readonly SpecSection[]; base: QuestionSet; asks: readonly LeftOutAsks[]; against?: readonly AskedAgainst[]; noAsk?: readonly NoAsk[]; readsLeft: number; placed?: readonly PlacedSection[]; unclearItems?: readonly UnclearItems[]; off: boolean; onConfirm: () => void };

export function PlanStep({ plan, sections, base, asks, against, noAsk, readsLeft, placed, unclearItems, off, onConfirm }: PlanStepProps) {
  const id = useId();
  const byId = new Map(sections.map((section) => [section.id, section]));
  // The build adds the sections to the page with the same title (sectionPlace in spec-build.ts).
  const known = new Set(specNameIndex(base).pages.map(({ title }) => pageKey(title)));
  const calls = plan.pages.reduce((sum, page) => sum + page.sectionIds.length, 0);
  const needs = planNeeds(plan);
  const after = (sectionId: string) => {
    const titles = (needs?.get(sectionId) ?? []).map((need) => byId.get(need)?.title ?? need);
    return titles.length === 0 ? "" : SPEC_PLAN_TEXT.after(titles);
  };
  return (
    <section className="export-card" aria-labelledby={id}>
      <h2 id={id} className="export-card__title">
        {SPEC_PLAN_TEXT.title}
      </h2>
      <p className="compare__note">{SPEC_PLAN_TEXT.lead}</p>
      <ul className="plan-pages" aria-label="Pages of the plan">
        {plan.pages.map((page) => (
          <li key={page.title} className="plan-page" aria-label={page.title}>
            <div className="plan-page__name">
              <span className="build-item__name">{page.title}</span>
              <span className="mapping-row__source">{known.has(pageKey(page.title)) ? SPEC_PLAN_TEXT.oldPage : SPEC_PLAN_TEXT.newPage}</span>
            </div>
            <div className="build-open">
              <ul className="build-limits" aria-label={`Sections of ${page.title}`}>
                {page.sectionIds.map((sectionId) => (
                  <li key={sectionId}>{`${byId.get(sectionId)?.title ?? ""}${after(sectionId)}`}</li>
                ))}
              </ul>
            </div>
          </li>
        ))}
      </ul>
      <NotUsed plan={plan} sections={sections} asks={asks} against={against} noAsk={noAsk} placed={placed} unclearItems={unclearItems} />
      <div className="confirm-box">
        <div className="confirm-box__row">
          <div className="confirm-box__step">
            <p className="confirm-box__step-text">{SPEC_PLAN_TEXT.calls(calls, needs === null ? 1 : CALLS_IN_FLIGHT)}</p>
            {readsLeft > 0 && <p className="confirm-box__step-text">{SPEC_PLAN_TEXT.readCalls(readsLeft)}</p>}
            <p className="confirm-box__step-text">{SPEC_PLAN_TEXT.lastCall}</p>
          </div>
          <button type="button" className="primary-button" data-confirm-plan="" disabled={off} onClick={onConfirm}>
            {SPEC_PLAN_TEXT.confirm}
          </button>
        </div>
        <p className="confirm-box__note">{SPEC_PLAN_TEXT.confirmNote}</p>
      </div>
    </section>
  );
}

// The parts that the review of the rules reads (RulesReview.tsx), and then the sections that no page reads. Each list is one line with its count
// until the person opens it, so the Confirm stays near the plan (BU13 of slice 19). What asks for something stays open. built has the sections
// that built something, and it is absent before the build. onRules goes to the review of the rules. The questions that code left out are open
// for a section that built nothing, because a lost question then has no other sign.
export function NotUsed({ plan, sections, asks, against = [], noAsk = [], placed = [], unclearItems = [], built, onRules }: { plan: SpecPlan; sections: readonly SpecSection[]; asks: readonly LeftOutAsks[]; against?: readonly AskedAgainst[]; noAsk?: readonly NoAsk[]; placed?: readonly PlacedSection[]; unclearItems?: readonly UnclearItems[]; built?: ReadonlySet<string>; onRules?: () => void }) {
  const { parts, noBuild } = useMemo(() => notBuilt(sections), [sections]);
  const byId = new Map(sections.map((section) => [section.id, section]));
  // Before the build, a part on a page can still build something.
  const hasBuilt = (sectionId: string) => (built === undefined ? !plan.notUsed.some((one) => one.sectionId === sectionId) : built.has(sectionId));
  const inParts = new Set(parts.flatMap(({ sectionIds }) => sectionIds));
  // What else a section can be for. It stays in the list, because a section with an amount can still ask for something.
  const usesOf = useMemo(() => {
    const { parts } = schemePlan(sections);
    const idsOf = (kind: string) => new Set(parts.find((one) => one.kind === kind)?.sectionIds ?? []);
    const [rating, documents] = [idsOf("rating"), idsOf("documents")];
    return (id: string) => [...(rating.has(id) ? [SPEC_PLAN_TEXT.canHoldRate] : []), ...(documents.has(id) ? [SPEC_PLAN_TEXT.forDocuments] : [])].join(" ");
  }, [sections]);
  const others = plan.notUsed.filter(({ sectionId }) => !inParts.has(sectionId));
  const [apart, open] = [others.filter(({ sectionId }) => noBuild.includes(sectionId)), others.filter(({ sectionId }) => !noBuild.includes(sectionId))];
  const listOf = (label: string, items: SpecPlan["notUsed"]) => (
    <ul className="build-list" aria-label={label}>
      {items.map(({ sectionId, reason }) => {
        const section = byId.get(sectionId);
        return (
          section && (
            <li key={sectionId} className="build-item" aria-label={section.title}>
              <span className="build-item__name">{section.title}</span>
              <SectionText section={section} />
              <div className="build-open">
                <AssistSays text={reason} />
                {usesOf(sectionId) !== "" && <p className="compare__note">{usesOf(sectionId)}</p>}
              </div>
            </li>
          )
        );
      })}
    </ul>
  );
  const [noAskOpen, noAskClosed] = [noAsk.filter(({ sectionId }) => !hasBuilt(sectionId)), noAsk.filter(({ sectionId }) => hasBuilt(sectionId))];
  const noAskList = (parts: readonly NoAsk[]) => (
    <ul className="build-limits" aria-label={SPEC_PLAN_TEXT.noAskTitle}>
      {parts.flatMap(({ sectionId, questions }) =>
        [...new Set(questions.map(({ sentence }) => sentence))].map((sentence) => (
          <li key={`${sectionId}/${sentence}`}>
            {SPEC_PLAN_TEXT.noAsk(byId.get(sectionId)?.title ?? sectionId, sentence, questions.filter((one) => one.sentence === sentence).map(({ text }) => text))}
            <SpecWords target={{ sectionId, quotes: [sentence] }} of={questions.filter((one) => one.sentence === sentence).map(({ text }) => text).join(", ")} />
          </li>
        )),
      )}
    </ul>
  );
  return (
    <>
      {placed.length > 0 && (
        <div className="banner banner--unknown-outcome">
          <p className="build-limits__lead">{SPEC_PLAN_TEXT.placed(placed.length)}</p>
          <ul className="build-limits" aria-label={SPEC_PLAN_TEXT.placedTitle}>
            {placed.map(({ sectionId, page, reason }) => (
              <li key={sectionId}>{SPEC_PLAN_TEXT.placedItem(byId.get(sectionId)?.title ?? sectionId, page, reason)}</li>
            ))}
          </ul>
        </div>
      )}
      {against.length > 0 && (
        <div className="banner banner--unknown-outcome">
          <p className="build-limits__lead">{SPEC_PLAN_TEXT.againstLead}</p>
          <ul className="build-limits" aria-label={SPEC_PLAN_TEXT.againstTitle}>
            {against.map(({ sectionId, questions }) => (
              <li key={sectionId}>{SPEC_PLAN_TEXT.against(byId.get(sectionId)?.title ?? sectionId, questions)}</li>
            ))}
          </ul>
        </div>
      )}
      {unclearItems.length > 0 && (
        <div className="banner banner--unknown-outcome">
          <p className="build-limits__lead">{SPEC_PLAN_TEXT.unclearItemsLead}</p>
          <ul className="build-limits" aria-label={SPEC_PLAN_TEXT.unclearItemsTitle}>
            {unclearItems.map(({ noun, sectionIds }) => (
              <li key={noun}>{SPEC_PLAN_TEXT.unclearItem(noun, sectionIds.map((sectionId) => byId.get(sectionId)?.title ?? sectionId))}</li>
            ))}
          </ul>
        </div>
      )}
      {asks.length > 0 && (
        <div className="banner banner--unknown-outcome">
          <p className="build-limits__lead">{SPEC_PLAN_TEXT.leftOutAsks(asks.length)}</p>
          <ul className="build-limits" aria-label={SPEC_PLAN_TEXT.leftOutTitle}>
            {asks.map(({ sectionId, questions }) => (
              <li key={sectionId}>{SPEC_PLAN_TEXT.leftOutItem(byId.get(sectionId)?.title ?? sectionId, questions)}</li>
            ))}
          </ul>
        </div>
      )}
      {parts.length > 0 && (
        <>
          {onRules && (
            <div className="export-row">
              <button type="button" className="small-button" onClick={onRules}>
                {SPEC_PLAN_TEXT.toRules}
              </button>
            </div>
          )}
          <Disclosure label={SPEC_PLAN_TEXT.rulesPartsLabel(parts)}>
            {() => (
              <>
                <p className="compare__note">{SPEC_PLAN_TEXT.rulesPartsLead}</p>
                <ul className="build-list" aria-label={SPEC_PLAN_TEXT.rulesParts}>
                  {parts.map((part) => (
                    <PartRow key={part.kinds.join()} part={part} byId={byId} />
                  ))}
                </ul>
              </>
            )}
          </Disclosure>
        </>
      )}
      {plan.notUsed.length === 0 && <p className="compare__note">{SPEC_PLAN_TEXT.allUsed}</p>}
      {open.length > 0 && (
        <Disclosure label={SPEC_PLAN_TEXT.notUsedLabel(open.length)}>
          {() => (
            <>
              <p className="compare__note">{built === undefined ? SPEC_PLAN_TEXT.notUsedLead : SPEC_PLAN_TEXT.notUsedLeadBuild}</p>
              {listOf(SPEC_PLAN_TEXT.notUsed, open)}
            </>
          )}
        </Disclosure>
      )}
      {noAskOpen.length > 0 && (
        <div className="banner banner--unknown-outcome">
          <p className="build-limits__lead">{SPEC_PLAN_TEXT.noAskLead}</p>
          {noAskList(noAskOpen)}
        </div>
      )}
      {noAskClosed.length > 0 && <Disclosure label={SPEC_PLAN_TEXT.noAskLabel(noAskClosed.reduce((sum, { questions }) => sum + questions.length, 0))}>{() => noAskList(noAskClosed)}</Disclosure>}
      {apart.length > 0 && <Disclosure label={SPEC_PLAN_TEXT.noBuildLabel(apart.length)}>{() => listOf(SPEC_PLAN_TEXT.noBuild, apart)}</Disclosure>}
    </>
  );
}

// It does not show the reason of the plan, which is only that the section asks no question.
function PartRow({ part, byId }: { part: NotBuiltPart; byId: ReadonlyMap<string, SpecSection> }) {
  const name = SPEC_PLAN_TEXT.part(part);
  return (
    <li className="build-item" aria-label={name}>
      <span className="build-item__name">{name}</span>
      <div className="build-open">
        {part.sectionIds.map((sectionId) => {
          const section = byId.get(sectionId);
          return (
            section && (
              <div key={sectionId} className="build-item">
                <span className="mapping-row__source">{section.title}</span>
                <SectionText section={section} />
              </div>
            )
          );
        })}
      </div>
    </li>
  );
}
