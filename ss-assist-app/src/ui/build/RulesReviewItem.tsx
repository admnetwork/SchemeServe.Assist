import { Fragment, memo, useId, useState, type ReactNode } from "react";
import { testsAll } from "../../domain/build/rules/decision-groups";
import type { ReviewSource, ShownSource } from "../../domain/build/rules/review";
import { amountsOf } from "../../domain/build/rules/which-amount";
import { wordsText, type QuestionTexts } from "../../domain/rules/words";
import { markedText } from "../ingest/SubmissionSource";
import { AssistSays } from "../SchemeEditParts";
import { namedFor, cellsOf, coveredText, allRowsText, isJoined, isOnlyRows, narrowerTexts, noDateTexts, placeOf, quotedOf, sameRow, titleOf, untestedOf, type Row } from "./rules-review-list";
import { GROUP_TEXT, QUESTION_TEXT } from "./rules-groups-text";
import { QuestionDraftNote, QuestionForm, type QuestionPlace, type WriteQuestion } from "./RulesQuestionForm";
import { RULES_TEXT } from "./rules-review-text";
import { EndorsementWording } from "./EndorsementWording";
import { PICTURE_TEXT } from "./SpecPictures";
import { SpecWords } from "./SpecWords";
import { WarningQuestionLine } from "./RulesReviewWarning";
import type { RulesReview } from "./useRulesReview";

// One item of the review of the rules (slice 18 Task 8b). It is compact, because a specification can give 45 decisions: the rule in words,
// the question that the person must answer, the quoted words of each text with their place, and the actions. So the person sees a wrong
// limit with no click. The whole text, the reason on the case, and the other details open on a click.

// scheme is the name of the scheme that the import made. It is absent before that, and for an import into a scheme that exists.
export type ImportedRules = { sourceIds: readonly string[]; scheme: string | undefined };
export type Insurer = { id: number; name: string };
// rules has each rule of the specification that needs the answer: its section, its words, and the place of the words.
export type SuggestedText = { id: string; text: string; rules: readonly { section: string; words: string; at: number }[] };

// What each item needs from the review. It must stay the same object while nothing of it changes, because an item draws again for a new one.
// - run does an action, says it in the status, and keeps the focus at the item.
// - groupOf has the group of calls of each text, for "Read this text again".
// - suggestions has all the suggested questions. notAdded has the accepted ones that do not fit the build.
// - canAsk: a question can go in the build now. canRead: a call can start now.
export type ItemContext = Pick<RulesReview, "accept" | "setAction" | "leaveOut" | "setBack" | "setLevel" | "setMeasuredAt" | "setAmount" | "setInsurer" | "setEndorsement" | "setWording" | "setDraft" | "removeWording" | "wordingFaults" | "choosePair" | "divide" | "join" | "setAnswer" | "questionDrafts" | "setQuestionDraft"> & {
  // The rules that went to an import, by the ids of their sources.
  imported?: readonly ImportedRules[];
  // Makes the failed call for the missing questions again. It is absent when no such call failed. row and groupId get the focus.
  askFacts?: (row: Row | undefined, groupId?: string) => void;
  run: (row: Row, words: string, action: () => void) => void;
  // Opens the list of another rule, and gives that rule the focus.
  goToRule: (id: string) => void;
  // Reads the group of calls of the item again.
  readAgain: (row: Row, groupId: string) => void;
  ask: (row: Row, question: SuggestedText) => void;
  // Adds a question that the person wrote, and reads the texts of the rules again. places has where it can go.
  write: WriteQuestion;
  // The text of the question of the build that the person named for a text, by the id of the text.
  named: ReadonlyMap<string, string>;
  places: readonly QuestionPlace[];
  groupOf: ReadonlyMap<string, string>;
  names: QuestionTexts;
  // The titles of the pages, by id.
  pages: ReadonlyMap<string, string>;
  insurers: readonly Insurer[];
  // The title of each endorsement of the specification, by its identifier.
  titles: ReadonlyMap<string, string>;
  suggestions: readonly SuggestedText[];
  notAdded: readonly string[];
  canAsk: boolean;
  canRead: boolean;
};

const LEVELS = Array.from({ length: 10 }, (_, index) => index + 1);

// label is the name of the item for a screen reader. No other item has it.
// isQuoted: the block of the item shows its first text already.
type Props = { row: Row; label: string; isBroken: boolean; isQuoted?: boolean; context: ItemContext };

export const RulesReviewItem = memo(
  function RulesReviewItem({ row, label, isBroken, isQuoted = false, context }: Props) {
    const { state, open, kind, reason, rule, words, sources, hidden, formulas, choice, endorsement, refused, wrong } = row;
    const [isOpen, setOpen] = useState(false);
    const detailsId = useId();
    const shown = isBroken && state !== "left-out" ? "broken" : state;
    const tone = { built: "matched", decision: "choice", "left-out": "", "not-built": "unresolved", broken: "unresolved" }[shown];
    // A text with no result has no rule in words, so the person must read all of it.
    const isText = kind === "unit";
    const untested = untestedOf(row);
    // The level that each text gives, also when the texts do not agree.
    const levels = new Map((rule?.result.kind === "refer" ? rule.sources : []).map((source) => [source.id, source.result.authorityLevel]));
    const points = Number(hidden.length > 0) + Number(formulas.length > 0) + Number(sources.some(({ openLines }) => openLines.length > 0)) + Number(!isText && sources.some(({ pages }) => pages.length > 0)) + (endorsement?.warnings.length ?? 0);
    return (
      <div role="group" aria-label={label} data-rule={row.id} className={`mapping-row${tone === "" ? "" : ` mapping-row--${tone}`}`}>
        <div className="mapping-row__head mapping-row__head--beside">
          <span className="mapping-row__name" data-rule-name="" tabIndex={-1}>
            {titleOf(row)}
          </span>
          <span className={`mapping-pill${tone === "" ? "" : ` mapping-pill--${tone}`}`}>{RULES_TEXT.states[shown]}</span>
        </div>
        {words.length > 1 && (
          <>
            <Note>{RULES_TEXT.eachRule}</Note>
            <Lines texts={words.map((one) => (one === null ? RULES_TEXT.noWords : wordsText(one)))} />
          </>
        )}
        {words.length === 1 && words[0] === null && <Note>{RULES_TEXT.noWords}</Note>}
        {row.rowsOf.length > 0 && <Note>{RULES_TEXT.eachRow(row.rowsOf.map(({ text }) => text))}</Note>}
        {noDateTexts(row).map((text) => (
          <Note key={text}>{text}</Note>
        ))}
        {narrowerTexts(row).map((text) => (
          <Note key={text}>{text}</Note>
        ))}
        {/* The question of a pair is below its two rules. */}
        {open
          .filter((one) => one !== reason && one !== "pair")
          .map((one) => (
            <p key={one} className="rule-question">
              {one === "untested" && row.question === "always" ? RULES_TEXT.always : one === "untested" && row.question === "sum" ? sumText(row) : one === "untested" && isOnlyRows(row) && row.can.accept && !row.can.action ? RULES_TEXT.rowsOrAll : one === "levels" ? RULES_TEXT.levels(rule?.levels ?? []) : one === "record" && row.can.wording ? RULES_TEXT.noWording : one === "untested" && row.can.action ? (row.question === "one-cover" ? RULES_TEXT.oneCover : row.question === "too-wide" ? RULES_TEXT.tooWide[rule?.result.kind === "decline" ? "decline" : "refer"] : RULES_TEXT.noAction) : one === "untested" && !row.can.accept ? RULES_TEXT.untestedOnly : one === "untested" && row.question === "too-wide" ? RULES_TEXT.tooWide[rule?.result.kind === "decline" ? "decline" : "refer"] : RULES_TEXT.why[one]}
            </p>
          ))}
        {row.opposite.map(({ id, kind: why, text, sectionTitle, rules }) => (
          <Fragment key={id}>
            <p className={open.includes("opposite") ? "rule-question" : "compare__note"}>
              {RULES_TEXT.opposite[why](text, RULES_TEXT.source(RULES_TEXT.place(sectionTitle, null), null))}
            </p>
            {open.includes("opposite") &&
              rules.map((other) => {
                const rule = other.words.map((one) => (one === null ? RULES_TEXT.noWords : wordsText(one))).join(" / ");
                return (
                  <Fragment key={other.id}>
                    <Note>{RULES_TEXT.oppositeRule(rule, other.isOpen, other.isWider)}</Note>
                    <div className="export-row">
                      <button type="button" className="small-button" aria-label={`${RULES_TEXT.goToOther}: ${rule}`} onClick={() => context.goToRule(other.id)}>
                        {RULES_TEXT.goToOther}
                      </button>
                    </div>
                  </Fragment>
                );
              })}
          </Fragment>
        ))}
        {open.includes("opposite") && importTexts(row, context.imported).map((text) => <p key={text} className="rule-question">{text}</p>)}
        {open.includes("opposite") && choice.isAccepted && choice.action === undefined && <Note>{RULES_TEXT.oppositeLater}</Note>}
        {row.question !== "sum" && open.includes("untested") && sumText(row) !== null && <p className="rule-question">{sumText(row)}</p>}
        {row.question === "too-wide" && row.can.action && open.includes("untested") && <p className="rule-question">{RULES_TEXT.oneCover}</p>}
        <WarningQuestionLine row={row} label={label} context={context} />
        {row.can.action && open.includes("untested") && !testsAll(row) && <Note>{RULES_TEXT.declineTooMany}</Note>}
        {row.isDefault && <Note>{GROUP_TEXT.isDefault}</Note>}
        {/* The question above can have the same words. */}
        {allRowsText(row) !== null && !(open.includes("untested") && isOnlyRows(row) && allRowsText(row) === RULES_TEXT.rowsOrAll) && <p className="rule-question">{allRowsText(row)}</p>}
        {open.includes("untested") && isOnlyRows(row) && <Note>{RULES_TEXT.rowsNote}</Note>}
        {row.doubtful.map(({ question, number, inText, edge, isOtherSide }) => (
          <p key={`${question} ${number}`} className="rule-question">
            {isOtherSide && edge !== null ? RULES_TEXT.otherSide(context.names.get(question) ?? question, edge) : edge === null ? RULES_TEXT.doubtful(context.names.get(question) ?? question, number, inText) : RULES_TEXT.edge(context.names.get(question) ?? question, edge)}
          </p>
        ))}
        {open.includes("untested") && namedFor([row], context.named).map((text) => <Note key={text}>{RULES_TEXT.stillUntested(text)}</Note>)}
        {[...untested].map(([text, about]) => (
          <div key={text}>
            {/* The question above says the same. */}
            {!open.includes("untested") && !row.isDefault && <Note>{about}</Note>}
            <AssistSays text={text} />
          </div>
        ))}
        {rule?.noRoom?.map((one) => <Note key={one}>{RULES_TEXT.noRoom(one)}</Note>)}
        {isBroken && <Note>{RULES_TEXT.broken}</Note>}
        {reason !== null && <Note>{RULES_TEXT.notBuilt[reason]}</Note>}
        {refused !== undefined && <Lines texts={refused.reasons} />}
        {wrong !== undefined && <Lines texts={[...new Set(wrong.faults.map(({ kind }) => RULES_TEXT.faults[kind]))]} />}
        {endorsement?.needsWording && <Note>{RULES_TEXT.needsWording}</Note>}
        {isText && sources[0]?.lead && <Note>{RULES_TEXT.aboveList(sources[0].lead)}</Note>}
        {isText && sources.map((source) => <Source key={source.id} source={source} of={label} isWhole />)}
        {sources.length > (isQuoted ? 1 : 0) && (
          <ul className="rule-sources" aria-label={RULES_TEXT.sources}>
            {sources.slice(isQuoted ? 1 : 0).map((source) => {
              const quoted = quotedOf(row, source);
              return (
                <li key={source.id}>
                  {quoted !== null && <span className="rule-sources__words">{`“${quoted}”. `}</span>}
                  {placeOf(source, source.isCovered ? source.authorityLevel : (levels.get(source.id) ?? null))}
                  {source.lead !== null && !isText && <Note>{RULES_TEXT.aboveList(source.lead)}</Note>}
                  {isJoined(row, source) && source.chosen !== null && <Note>{RULES_TEXT.joinedAt[source.chosen]}</Note>}
                  {source.isCovered && <Covered row={row} source={source} label={label} context={context} />}
                </li>
              );
            })}
          </ul>
        )}
        {points > 0 && !isOpen && <Note>{RULES_TEXT.toCheck(points)}</Note>}
        {state === "left-out" && !choice.isLeftOut && <Note>{isText ? RULES_TEXT.wasRead : RULES_TEXT.lostPair}</Note>}
        {state !== "left-out" && choice.isAccepted && <Note>{choice.action === undefined ? RULES_TEXT.accepted : (sources.some(({ decides, isOneCover }) => decides && isOneCover) ? RULES_TEXT.choseOneCover : RULES_TEXT.chose)[choice.action]}</Note>}
        <Actions row={row} label={label} context={context}>
          {!isText && (
            <button type="button" className="small-button" aria-expanded={isOpen} aria-controls={isOpen ? detailsId : undefined} aria-label={`${RULES_TEXT.details(isOpen)}: ${label}`} onClick={() => setOpen(!isOpen)}>
              {RULES_TEXT.details(isOpen)}
            </button>
          )}
        </Actions>
        {isOpen && !isText && (
          <div id={detailsId} className="rule-details">
            <Details row={row} label={label} names={context.names} />
          </div>
        )}
      </div>
    );
  },
  (a, b) => a.label === b.label && a.isBroken === b.isBroken && a.isQuoted === b.isQuoted && a.context === b.context && sameRow(a.row, b.row),
);

// A narrower rule that the item includes. The person sees what goes away, and can make a rule of it.
function Covered({ row, source, label, context: { run, divide } }: { row: Row; source: ShownSource; label: string; context: ItemContext }) {
  const { id, words, reason, untested } = source;
  const name = words.map((one) => (one === null ? RULES_TEXT.noWords : wordsText(one))).join(" ");
  return (
    <div className="rule-covered">
      <Note>{coveredText(row, source)}</Note>
      <p className="rule-question">{name}</p>
      {reason !== null && <AssistSays text={RULES_TEXT.reason(reason)} />}
      {untested !== null && <AssistSays text={untested} />}
      <button type="button" className="small-button" aria-label={`${RULES_TEXT.takeOut}: ${name}, ${label}`} onClick={() => run(row, RULES_TEXT.done.takeOut(name), () => divide(row.id, id))}>
        {RULES_TEXT.takeOut}
      </button>
    </div>
  );
}

const Note = ({ children }: { children: ReactNode }) => <p className="compare__note">{children}</p>;

const Lines = ({ texts }: { texts: readonly string[] }) =>
  texts.length === 0 ? null : (
    <ul className="build-limits">
      {texts.map((text, index) => (
        <li key={index}>{text}</li>
      ))}
    </ul>
  );

function Details({ row: { kind, rule, endorsement, hidden, formulas, sources, wrong }, label, names }: { row: Row; label: string; names: QuestionTexts }) {
  const reason = rule?.result.reason;
  const questions = [...new Set((wrong?.given.anyOf ?? []).flat().map(({ question }) => names.get(question)))].filter((text) => text !== undefined);
  return (
    <>
      {reason && <AssistSays text={kind === "warning" ? RULES_TEXT.warningText(reason) : RULES_TEXT.reason(reason)} />}
      {wrong?.given.reason && <AssistSays text={RULES_TEXT.modelSaid(wrong.given.reason)} />}
      {questions.length > 0 && <Note>{RULES_TEXT.questions(questions)}</Note>}
      {endorsement !== undefined && (
        <>
          <Note>{RULES_TEXT.wording}</Note>
          <blockquote className="evidence-item__quote">{endorsement.text}</blockquote>
          <Lines texts={endorsement.warnings} />
        </>
      )}
      {hidden.length > 0 && <Note>{RULES_TEXT.hidden(hidden.map(({ text }) => text))}</Note>}
      {formulas.length > 0 && <Note>{RULES_TEXT.formulas(formulas)}</Note>}
      {sources.some(({ openLines }) => openLines.length > 0) && <Note>{RULES_TEXT.someLines}</Note>}
      {sources.map((source) => (
        <Source key={source.id} source={source} of={label} />
      ))}
    </>
  );
}

// A table of a PDF can be one long text. The item then shows the text beside the words, and SpecWords has all of it.
const AROUND = 200;

// isWhole: the person must read all of the text.
function Source({ source: { unit, quote, reference, pages }, of, isWhole = false }: { source: ReviewSource; of: string; isWhole?: boolean }) {
  const { text, sectionId, sectionTitle } = unit;
  const from = isWhole ? 0 : Math.max(0, (quote?.start ?? 0) - AROUND);
  const to = isWhole ? text.length : Math.min(text.length, (quote?.end ?? 0) + AROUND);
  return (
    <>
      {!isWhole && <Note>{RULES_TEXT.from(RULES_TEXT.place(sectionTitle, reference))}</Note>}
      <UnitText unit={unit} quote={quote} from={from} to={to} of={of} />
      {pages.length > 0 && <Note>{PICTURE_TEXT.section(pages)}</Note>}
      <SpecWords target={{ sectionId, quotes: [quote === null ? text : text.slice(quote.start, quote.end)] }} of={of} />
    </>
  );
}

// A text with more characters can be higher than its box, and it then scrolls. A keyboard user needs a stop there.
const LONG = 500;

// A row of a table shows its cells with their headings, and another text shows as it is.
// of names the item or the section.
export function UnitText({ unit, quote = null, from = 0, to = unit.text.length, of }: { of: string; unit: ReviewSource["unit"]; quote?: ReviewSource["quote"]; from?: number; to?: number }) {
  const cells = cellsOf(unit, quote);
  const text = unit.text.slice(from, to);
  const isLong = text.length > LONG || text.split("\n").length > 10;
  if (cells !== null) {
    return (
      <ul className="rule-cells" aria-label={RULES_TEXT.row}>
        {cells.map(({ heading, text, marks }, index) => (
          <li key={index}>
            {heading !== "" && <strong>{`${heading}: `}</strong>}
            {markedText(text, marks)}
          </li>
        ))}
      </ul>
    );
  }
  return (
    <blockquote className="evidence-item__quote rule-text" {...(isLong ? { role: "region", "aria-label": `${RULES_TEXT.wholeText}: ${of}`, tabIndex: 0 } : {})}>
      {from > 0 && "… "}
      {markedText(text, quote === null ? [] : [{ start: quote.start - from, end: quote.end - from }])}
      {to < unit.text.length && " …"}
    </blockquote>
  );
}

const sumText = ({ sum, rule }: Row): string | null => (sum === null || rule === undefined ? null : RULES_TEXT.sum(sum, rule.result.kind));

// The rule is open again, so an import that has it came before the answer of the person.
function importTexts({ sources }: Row, imported: readonly ImportedRules[] = []): string[] {
  const own = imported.filter(({ sourceIds }) => sources.some(({ id, decides }) => decides && sourceIds.includes(id)));
  const schemes = own.flatMap(({ scheme }) => scheme ?? []);
  if (schemes.length > 0) return [...new Set(schemes)].map(RULES_TEXT.inScheme);
  return own.length > 0 ? [RULES_TEXT.sentToImport] : [];
}

const otherRules = ({ open, opposite }: Row) => (open.includes("opposite") ? [...new Set(opposite.flatMap(({ rules }) => rules.map(({ id }) => id)))] : []);

// The words of the accept, or null when an accept changes nothing that the person sees.
function acceptText(row: Row): string | null {
  const { can, kind, state, open, choice, reason, rule, question } = row;
  // Such a text gets an action in place of an accept. The action does not answer the question about another text.
  if (!can.accept || (can.action && !(open.includes("opposite") && !open.includes("untested")))) return null;
  if (kind === "unit" && reason === null) return RULES_TEXT.acceptRead;
  if (kind !== "rule" && kind !== "warning" && kind !== "endorsement") return RULES_TEXT.acceptNotBuilt;
  if (state === "left-out") return RULES_TEXT.acceptAfterAll;
  if (open.includes("untested") && question === "always") return RULES_TEXT.acceptAlways;
  if (open.includes("untested") && question === "sum") return open.includes("number") ? RULES_TEXT.acceptNumberSum : row.sum?.isClear ? RULES_TEXT.acceptSum : RULES_TEXT.acceptEachAlone;
  if (open.includes("untested") && question === "too-wide" && !open.includes("number")) return RULES_TEXT.acceptWide[rule?.result.kind === "decline" ? "decline" : "refer"];
  if (open.includes("untested") && isOnlyRows(row) && !open.includes("number")) return RULES_TEXT.acceptRows;
  if (open.includes("untested")) return open.includes("number") ? RULES_TEXT.acceptNumberWithout : RULES_TEXT.acceptWithout;
  if (open.includes("number")) return RULES_TEXT.acceptNumber;
  if (open.includes("opposite")) return otherRules(row).length > 0 ? RULES_TEXT.acceptOpposites : RULES_TEXT.acceptOpposite;
  if (open.includes("reasons")) return RULES_TEXT.acceptReasons;
  // An accept does not choose for a pair, a level, an endorsement, or a record.
  return open.includes("changed") || (open.length === 0 && !choice.isAccepted) ? RULES_TEXT.accept : null;
}

// children: the button of the details.
function Actions({ row, label, context, children }: { row: Row; label: string; context: ItemContext; children: ReactNode }) {
  const { run, insurers, titles, canRead, groupOf } = context;
  const { id, can, choice, rule, kind, reason, open } = row;
  const [isAdding, setAdding] = useState(false);
  const addId = useId();
  const amountsId = useId();
  const accept = acceptText(row);
  const others = otherRules(row);
  const group = kind === "fault" || (kind === "unit" && reason === null) ? groupOf.get(row.unitIds[0] ?? "") : undefined;
  const { done } = RULES_TEXT;
  const endorsementText = (identifier: string) => RULES_TEXT.endorsement(identifier, titles.get(identifier) ?? "");
  // The person can leave out the record of the endorsement after the choice. The rule still has it.
  const endorsements = [...new Set([...row.endorsementChoices, ...(choice.endorsement === undefined ? [] : [choice.endorsement])])];
  const button = (text: string, words: string, action: () => void) => (
    <button type="button" className="small-button" aria-label={`${text}: ${label}`} onClick={() => run(row, words, action)}>
      {text}
    </button>
  );
  // Its answer makes such a rule right, so the button comes first.
  const isFirst = (row.question === "too-wide" || row.question === "sum") && open.includes("untested");
  const addText = isFirst && row.question === "sum" && !row.sum?.isClear ? RULES_TEXT.addTotal : RULES_TEXT.addQuestion;
  const addQuestion = can.question && (
    <button type="button" className="small-button" aria-expanded={isAdding} aria-controls={isAdding ? addId : undefined} aria-label={`${addText}: ${label}`} onClick={() => setAdding(!isAdding)}>
      {addText}
    </button>
  );
  const wording = can.wording && <EndorsementWording row={row} label={label} context={context} />;
  // The first answer must not be another endorsement, so the form comes before the list.
  const isNew = can.wording && row.matchesNoEndorsement && choice.endorsement === undefined;
  return (
    <>
      {can.endorsement && endorsements.length === 0 && <Note>{RULES_TEXT.noEndorsements}</Note>}
      {isNew && <Note>{RULES_TEXT.noneMatches}</Note>}
      {isNew && wording}
      <div className="export-row">
        {can.endorsement && endorsements.length > 0 && (
          <label>
            {`${RULES_TEXT.endorsementLabel} `}
            <select
              className="mapping-row__picker"
              aria-label={`${RULES_TEXT.endorsementLabel}: ${label}`}
              value={choice.endorsement ?? ""}
              onChange={({ target }) => run(row, done.endorsement(endorsementText(target.value), label), () => context.setEndorsement(id, target.value))}
            >
              <option value="" disabled>
                {RULES_TEXT.chooseEndorsement}
              </option>
              {endorsements.map((one) => (
                <option key={one} value={one}>
                  {endorsementText(one)}
                </option>
              ))}
            </select>
          </label>
        )}
        {can.level && (
          <label>
            {`${RULES_TEXT.levelLabel} `}
            <select aria-label={`${RULES_TEXT.levelLabel}: ${label}`} value={choice.level ?? ""} onChange={({ target }) => run(row, done.level(Number(target.value), label), () => context.setLevel([id], Number(target.value)))}>
              <LevelOptions />
            </select>
          </label>
        )}
        {can.measuredAt && (
          <label>
            {`${RULES_TEXT.measuredAtLabel} `}
            <select
              aria-label={`${RULES_TEXT.measuredAtLabel}: ${label}`}
              value={choice.measuredAt ?? ""}
              onChange={({ target }) => {
                const at = target.value === "today" ? "today" : "start";
                run(row, done.measuredAt[at](label), () => context.setMeasuredAt([id], at));
              }}
            >
              <option value="" disabled>
                {RULES_TEXT.chooseDate}
              </option>
              {(["start", "today"] as const).map((at) => (
                <option key={at} value={at}>
                  {RULES_TEXT.measuredAt[at]}
                </option>
              ))}
            </select>
          </label>
        )}
        {can.amount &&
          amountsOf(row).map(({ key, among, chosen, isAlone, value, periods, isBoth }, index, all) => {
            const name = `${RULES_TEXT.amountLabel}${all.length < 2 ? "" : isAlone ? ` ${value}` : ` ${index + 1}`}`;
            const why = [...periods.map(({ from, text: words }) => RULES_TEXT.amountPeriod[from](words)), ...(isBoth ? [RULES_TEXT.amountBoth] : [])];
            const whyId = `${amountsId}-${index}`;
            return (
              <Fragment key={key}>
                <label>
                  {`${name} `}
                  <select
                    aria-label={`${name}: ${label}`}
                    aria-describedby={why.length > 0 ? whyId : undefined}
                    value={chosen ?? ""}
                    onChange={({ target }) => run(row, done.amount(among.find((one) => one.name === target.value)?.text ?? "", label), () => context.setAmount([id], key, target.value))}
                  >
                    <option value="" disabled>
                      {RULES_TEXT.chooseAmount}
                    </option>
                    {among.map((one) => (
                      <option key={one.name} value={one.name}>
                        {one.text}
                      </option>
                    ))}
                  </select>
                </label>
                {why.length > 0 && (
                  <div id={whyId}>
                    {why.map((words) => (
                      <Note key={words}>{words}</Note>
                    ))}
                  </div>
                )}
              </Fragment>
            );
          })}
        {can.insurer && insurers.length > 0 && (
          <label>
            {`${RULES_TEXT.insurerLabel} `}
            <select
              aria-label={`${RULES_TEXT.insurerLabel}: ${label}`}
              value={rule?.insurerId ?? 0}
              onChange={({ target }) => run(row, done.insurer(insurers.find((one) => one.id === Number(target.value))?.name ?? RULES_TEXT.anyInsurer, label), () => context.setInsurer(id, Number(target.value)))}
            >
              <option value={0}>{RULES_TEXT.anyInsurer}</option>
              {insurers.map((one) => (
                <option key={one.id} value={one.id}>
                  {one.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {isFirst && addText === RULES_TEXT.addQuestion && addQuestion}
        {accept !== null && button(accept, done.accept(label), () => context.accept([id]))}
        {isFirst && addText === RULES_TEXT.addTotal && addQuestion}
        {can.action &&
          (["refer", "decline"] as const)
            .filter((one) => one !== choice.action || open.includes("changed"))
            .map((one) => <Fragment key={one}>{button((open.includes("number") ? RULES_TEXT.numberActions : RULES_TEXT.actions)[one], done.action[one](label), () => context.setAction([id], one))}</Fragment>)}
        {!isFirst && addQuestion}
        {can.leaveOut && button(others.length > 0 ? RULES_TEXT.leaveOutThis : RULES_TEXT.leaveOut, done.leaveOut(label), () => context.leaveOut([id]))}
        {can.setBack && button(RULES_TEXT.setBack, done.setBack(label), () => context.setBack(id))}
        {can.divide && row.sources.filter(({ isCovered }) => !isCovered).length > 1 && button(RULES_TEXT.divide, done.divide(label), () => context.divide(id))}
        {can.join && button(RULES_TEXT.join, done.join(label), () => context.join(id))}
        {children}
      </div>
      {!isNew && wording}
      {group !== undefined && (
        <div className="export-row">
          <button type="button" className="small-button" disabled={!canRead} aria-label={`${RULES_TEXT.readAgain}: ${label}`} onClick={() => context.readAgain(row, group)}>
            {RULES_TEXT.readAgain}
          </button>
          <span className="mapping-row__source">{RULES_TEXT.readAgainNote}</span>
        </div>
      )}
      {can.question && !isAdding && <QuestionDraftNote draft={context.questionDrafts.get(id)} />}
      {can.question && isAdding && (
        <div id={addId}>
          <AddQuestion row={row} label={label} context={context} />
          <QuestionForm rows={[row]} name={label} places={context.places} canAsk={context.canAsk} draft={context.questionDrafts.get(id)} onDraft={(next) => context.setQuestionDraft(id, next)} onWrite={context.write} />
        </div>
      )}
    </>
  );
}

// The empty option shows only before a choice.
export const LevelOptions = () => (
  <>
    <option value="" disabled>
      {RULES_TEXT.noLevel}
    </option>
    {LEVELS.map((level) => (
      <option key={level} value={level}>
        {level}
      </option>
    ))}
  </>
);

// The rules that one question is for, so that the person sees them before the choice.
export function QuestionPlaces({ rules, title }: { rules: SuggestedText["rules"]; title: (count: number) => string }) {
  const id = useId();
  if (rules.length === 0) return null;
  return (
    <div>
      <p id={id} className="compare__note">{title(rules.length)}</p>
      <ul className="build-limits" aria-labelledby={id}>
        {rules.map(({ section, words, at }) => (
          <li key={at}>{RULES_TEXT.questionPlace(section, words)}</li>
        ))}
      </ul>
    </div>
  );
}

// The suggested questions of the build whose words are in the texts of the item, or all of them when there is none.
function AddQuestion({ row, label, context: { ask, suggestions, notAdded, canAsk } }: { row: Row; label: string; context: ItemContext }) {
  const id = useId();
  const own = suggestions.filter((one) => row.suggestionIds.includes(one.id));
  const list = own.length > 0 ? own : suggestions;
  const [chosen, setChosen] = useState<string>();
  const question = list.find((one) => one.id === chosen) ?? list[0];
  if (question === undefined) return <Note>{RULES_TEXT.noQuestions}</Note>;
  const isLost = notAdded.includes(question.id);
  return (
    <>
      {own.length === 0 && <Note>{RULES_TEXT.otherQuestions}</Note>}
      <div className="export-row">
        <label htmlFor={id}>{RULES_TEXT.questionLabel}</label>
        <select id={id} className="mapping-row__picker" aria-label={`${RULES_TEXT.questionLabel}: ${label}`} value={question.id} onChange={({ target }) => setChosen(target.value)}>
          {list.map((one) => (
            <option key={one.id} value={one.id}>
              {one.text}
            </option>
          ))}
        </select>
        <button type="button" className="small-button" disabled={isLost || !canAsk} aria-label={`${RULES_TEXT.askAgain}: ${label}`} onClick={() => ask(row, question)}>
          {RULES_TEXT.askAgain}
        </button>
      </div>
      <QuestionPlaces rules={question.rules} title={RULES_TEXT.questionFor} />
      {isLost && <Note>{RULES_TEXT.notAdded}</Note>}
      <Note>{QUESTION_TEXT.suggested}</Note>
    </>
  );
}
