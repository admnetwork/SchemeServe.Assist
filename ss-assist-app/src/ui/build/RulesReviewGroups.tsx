import { useId, useState } from "react";
import { actsOn, type DecisionGroup, type GroupAnswer, type GroupChoice, type GroupMember } from "../../domain/build/rules/decision-groups";
import { asksAction } from "../../domain/build/rules/untested-question";
import { wordsText } from "../../domain/rules/words";
import { AssistSays } from "../SchemeEditParts";
import { namedFor, coveredText, allRowsText, isJoined, narrowerTexts, noDateTexts, placeOf, quotedOf, titleOf, untestedOf, type Row } from "./rules-review-list";
import { answerOf, changedBy, isLostDecline, openedAgain, showsRules, type GroupsSeen } from "./rules-review-groups";
import { GROUP_TEXT } from "./rules-groups-text";
import { RULES_TEXT } from "./rules-review-text";
import { QuestionDraftNote, QuestionForm } from "./RulesQuestionForm";
import { LevelOptions, QuestionPlaces, type SuggestedText } from "./RulesReviewItem";
import { EntryItem, type ListProps } from "./RulesReviewList";
import type { RulesReview } from "./useRulesReview";

// The groups of the decisions (slice 18 Task 8c): one question, each rule with its quoted words, and one choice for all of them. After the
// choice, the group stays with the answer and "Change".

// - entries: the rules whose actions this group has. isOneByOne: the person opened them.
// - listed: the ids of the rules that have their actions in the lists below.
type GroupProps = Omit<ListProps, "entry"> & {
  group: DecisionGroup;
  entries: readonly ListProps["entry"][];
  rows: ReadonlyMap<string, Row>;
  pairs: RulesReview["pairs"];
  remembered: GroupsSeen;
  listed: ReadonlySet<string>;
  isOneByOne: boolean;
  onOneByOne: () => void;
  onChoose: (choice: GroupChoice, words: string) => void;
};

export function DecisionGroupView({ group, entries, rows, pairs, remembered, listed, isOneByOne, onOneByOne, onChoose, ...list }: GroupProps) {
  const { id, kind, members, isOpen, choices, suggestionId } = group;
  const titleId = useId();
  const [isChanging, setChanging] = useState(false);
  const [level, setLevel] = useState("");
  const [isWriting, setWriting] = useState(false);
  const formId = useId();
  const { suggestions, notAdded, canAsk } = list.context;
  const words = GROUP_TEXT.kinds[kind];
  const question = suggestions.find((one) => one.id === suggestionId);
  // The lines of the group show the texts of its rules, so the list has only the others.
  const units = members.flatMap((member) => rows.get(member.id)?.sources.map(({ unit }) => unit) ?? []);
  const others = (question?.rules ?? []).filter(({ at }) => !units.some(({ start, end }) => start <= at && at < end));
  const answer = GROUP_TEXT.answer(answerOf(group, rows, pairs));
  const again = openedAgain(group, remembered);
  const canChoose = isOpen || isChanging;
  const { said = [], saidCount = 0 } = group;
  const isLost = suggestionId !== null && notAdded.includes(suggestionId);
  const all = members.length;
  const counts = choices.map((choice) => ({ choice, own: changedBy(group, choice) }));
  const most = Math.max(...counts.map(({ own }) => own.length));
  const inOwn = new Set(entries.flatMap(({ items }) => items.map((row) => row.id)));
  const choose = (choice: GroupChoice, text: string) => {
    setChanging(false);
    setLevel("");
    onChoose(choice, GROUP_TEXT.done(text, words.name));
  };
  // A rule with no question must not go out as the first answer, so the person can add a question first.
  const lacking = kind === "missing-fact" && canChoose ? members.flatMap((member) => (member.isOpen ? (rows.get(member.id) ?? []) : [])) : [];
  const textOf = (choice: GroupAnswer, count: number) => (choice === "set-question" ? "" : choice === "set-level" ? GROUP_TEXT.setLevel(count, all) : GROUP_TEXT.choices[choice](kind, count, all));
  // The rules whose actions are at another place, or all of them while the group is not open one by one.
  const short = isOneByOne ? members.filter(({ itemIds }) => !itemIds.some((itemId) => inOwn.has(itemId))) : canChoose || showsRules(kind) ? members : members.filter((member) => isLostDecline(member, rows));
  const open = members.filter((member) => member.isOpen);
  const isBuildable = (member: GroupMember) => rows.get(member.id)?.can.action === true;
  const noCondition = asksAction(kind) ? open.filter((member) => !isBuildable(member)).length : 0;
  const notAll = asksAction(kind) ? open.filter((member) => isBuildable(member) && !member.testsAll).length : 0;
  const weaker = kind === "one-cover" ? members.filter(({ id: itemId, isOpen: isAsked, isOut }) => !isAsked && !isOut && rows.get(itemId)?.rule?.result.kind === "refer").length : 0;
  const lostDeclines = members.filter((member) => isLostDecline(member, rows)).length;
  const declines = kind === "missing-fact" ? members.filter(({ id: itemId }) => rows.get(itemId)?.rule?.result.kind === "decline").length : 0;
  return (
    <div role="group" aria-labelledby={titleId} data-group={id} className={`rule-group${isOpen ? " rule-group--open" : ""}`}>
      <h3 id={titleId} tabIndex={-1} data-group-title="" className="rule-group__title">
        {words.title(all, question?.text ?? "")}
      </h3>
      {words.note !== "" && canChoose && <p className="compare__note">{said.length > 0 ? GROUP_TEXT.saidNote : words.note}</p>}
      {said.length > 0 && canChoose && (
        <>
          <p className="compare__note">{`${GROUP_TEXT.said}:`}</p>
          <ul aria-label={GROUP_TEXT.said} className="build-limits">
            {said.map(({ sectionTitle, text }) => (
              <li key={text}>{GROUP_TEXT.saidOf(text, sectionTitle)}</li>
            ))}
          </ul>
          {saidCount > said.length && <p className="compare__note">{GROUP_TEXT.saidMore(said.length, saidCount)}</p>}
        </>
      )}
      {lostDeclines > 0 && <p className="rule-question">{GROUP_TEXT.lostDeclines(lostDeclines)}</p>}
      {declines > lostDeclines && canChoose && <p className="rule-question">{GROUP_TEXT.declines(declines)}</p>}
      {noCondition > 0 && <p className="compare__note">{GROUP_TEXT.noCondition(noCondition)}</p>}
      {notAll > 0 && <p className="compare__note">{open.some((member) => member.testsAll) ? GROUP_TEXT.notAll(notAll) : GROUP_TEXT.noneTestsAll}</p>}
      {kind === "missing-fact" && canChoose && canAsk && (list.context.askFacts !== undefined ? <FactsFailed name={words.name} onAsk={() => list.context.askFacts?.(rows.get(members[0]?.id ?? ""), id)} /> : suggestions.length === 0 && <p className="compare__note">{GROUP_TEXT.noSuggestion}</p>)}
      {again !== null && <p className="rule-question">{GROUP_TEXT.openAgain(again.added.size, again.back)}</p>}
      {answer !== "" && <p className="rule-question">{answer}</p>}
      {weaker > 0 && <p className="rule-question">{GROUP_TEXT.weaker(weaker)}</p>}
      {kind === "default" && members.some((member) => rows.get(member.id)?.isDefault) && <p className="compare__note">{GROUP_TEXT.isDefault}</p>}
      {isLost && canChoose && <p className="compare__note">{RULES_TEXT.notAdded}</p>}
      <div className="export-row">
        {lacking.length > 0 && (
          <button type="button" className="small-button" disabled={!canAsk} aria-expanded={isWriting} aria-controls={isWriting ? formId : undefined} aria-label={`${GROUP_TEXT.writeQuestion}: ${words.name}`} onClick={() => setWriting(!isWriting)}>
            {GROUP_TEXT.writeQuestion}
          </button>
        )}
        {canChoose &&
          counts.map(({ choice, own }) => {
            if (own.length === 0) return null;
            if (choice === "set-question") {
              return group.questions?.map(({ name, text: asked }) => {
                const count = actsOn(group, { question: name }).length;
                const text = GROUP_TEXT.setQuestion(asked, count, all);
                return count === 0 ? null : (
                  <button key={name} type="button" className="small-button" aria-label={`${text}: ${words.name}`} onClick={() => choose({ question: name }, text)}>
                    {text}
                  </button>
                );
              });
            }
            // Two rules can come from one text.
            const text = textOf(choice, choice === "add-question" ? new Set(own.flatMap((member) => rows.get(member.id)?.unitIds ?? [])).size : own.length);
            if (choice !== "set-level") {
              return (
                <button key={choice} type="button" className="small-button" disabled={choice === "add-question" && (isLost || !canAsk)} aria-label={`${text}: ${words.name}`} onClick={() => choose(choice, text)}>
                  {text}
                </button>
              );
            }
            return (
              <form
                key={choice}
                className="export-row"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (level !== "") choose({ level: Number(level) }, `${RULES_TEXT.levelLabel} ${level}`);
                }}
              >
                <label>
                  {`${RULES_TEXT.levelLabel} `}
                  <select aria-label={`${RULES_TEXT.levelLabel}: ${words.name}`} value={level} onChange={({ target }) => setLevel(target.value)}>
                    <LevelOptions />
                  </select>
                </label>
                <button type="submit" className="small-button" disabled={level === ""}>
                  {text}
                </button>
              </form>
            );
          })}
        {!isOpen && (
          <button type="button" className="small-button" aria-expanded={isChanging} aria-label={`${GROUP_TEXT.change}: ${words.name}`} onClick={() => setChanging(!isChanging)}>
            {GROUP_TEXT.change}
          </button>
        )}
        <button type="button" className="small-button" aria-expanded={isOneByOne} aria-label={`${isOneByOne ? GROUP_TEXT.allTogether : GROUP_TEXT.oneByOne}: ${words.name}`} onClick={onOneByOne}>
          {isOneByOne ? GROUP_TEXT.allTogether : GROUP_TEXT.oneByOne}
        </button>
      </div>
      {lacking.length > 0 && !isWriting && <QuestionDraftNote draft={list.context.questionDrafts.get(id)} />}
      {lacking.length > 0 && isWriting && (
        <div id={formId}>
          <QuestionForm rows={lacking} labels={list.labels} name={words.name} places={list.context.places} canAsk={canAsk} draft={list.context.questionDrafts.get(id)} onDraft={(next) => list.context.setQuestionDraft(id, next)} onWrite={list.context.write} />
        </div>
      )}
      {canChoose && most === 0 && <p className="compare__note">{kind === "level" ? GROUP_TEXT.ownLevels : GROUP_TEXT.noChoice}</p>}
      {canChoose && most > 0 && most < all && <p className="compare__note">{GROUP_TEXT.changes(most, all, kind === "limits" ? "pairs" : "rules")}</p>}
      {canChoose && <QuestionPlaces rules={others} title={RULES_TEXT.questionAlsoFor} />}
      {isOneByOne && entries.length > 0 && (
        <ul className="mapping-list" aria-label={GROUP_TEXT.listOf(words.name)}>
          {entries.map((entry) => (
            <EntryItem key={entry.key} entry={entry} {...list} />
          ))}
        </ul>
      )}
      {short.length > 0 && (
        <ul className="rule-lines" aria-label={words.name}>
          {byText(short, rows).map((own) => (
            <Line
              key={own[0]?.id}
              members={own}
              rows={rows}
              named={kind === "missing-fact" ? namedFor(own.flatMap(({ isOpen: isMemberOpen, itemIds }) => (isMemberOpen ? itemIds.flatMap((itemId) => rows.get(itemId) ?? []) : [])), list.context.named) : []}
              isNew={own.some((member) => again?.added.has(member.id))}
              elsewhere={isOneByOne ? GROUP_TEXT.elsewhere[own.some(({ itemIds }) => itemIds.some((itemId) => listed.has(itemId))) ? "list" : "group"] : null}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

const textAction = ({ rule, sources }: Row) => {
  const kind = rule?.result.kind;
  return kind === "decline" || kind === "endorsement-trigger" ? GROUP_TEXT.textAction[kind] : kind === "refer" ? GROUP_TEXT.textAction[sources.some(({ decides, lacksAction }) => decides && !lacksAction) ? "refer" : "none"] : "";
};

// The members of one text go together, with their text one time. A pair of limits stays alone.
function byText(members: readonly GroupMember[], rows: ReadonlyMap<string, Row>): GroupMember[][] {
  const lines = new Map<string, GroupMember[]>();
  for (const member of members) {
    const id = (member.itemIds.length === 1 ? rows.get(member.id)?.textId : null) ?? `member ${member.id}`;
    lines.set(id, [...(lines.get(id) ?? []), member]);
  }
  return [...lines.values()];
}

// One short line for each text: the words of its rules, the quoted words of each text with the place, and what no question tests.
function Line({ members, rows, named, isNew, elsewhere }: { members: readonly GroupMember[]; rows: ReadonlyMap<string, Row>; named: readonly string[]; isNew: boolean; elsewhere: string | null }) {
  const about = new Map(members.flatMap(({ itemIds }) => itemIds.flatMap((itemId) => [...untestedOf(rows.get(itemId)!)])));
  const texts = [...new Set(members.flatMap(({ untested }) => untested.map(({ text }) => text)))];
  return (
    <li data-member="" className="rule-lines__item">
      {members.flatMap(({ itemIds, isOpen }) => itemIds.map((itemId) => ({ itemId, isOpen }))).map(({ itemId, isOpen }, index, all) => {
        const row = rows.get(itemId);
        if (row === undefined) return null;
        // The next rule is of the same text, so the words come after the last one.
        const hasNext = members.length > 1 && index < all.length - 1;
        return (
          <div key={itemId}>
            {row.words.length > 1 ? (
              <>
                <p className="compare__note">{RULES_TEXT.eachRule}</p>
                <ul className="build-limits">
                  {row.words.map((one, at) => (
                    <li key={at} className="rule-lines__name">
                      {one === null ? RULES_TEXT.noWords : wordsText(one)}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <span className="rule-lines__name">{titleOf(row)}</span>
            )}
            {row.rule?.result.rules.length === 0 && ` ${textAction(row)}`}
            {!isOpen && ` ${RULES_TEXT.states[row.state]}.`}
            {row.rowsOf.length > 0 && <p className="compare__note">{RULES_TEXT.eachRow(row.rowsOf.map(({ text }) => text))}</p>}
            {noDateTexts(row).map((text) => (
              <p key={text} className="compare__note">
                {text}
              </p>
            ))}
            {narrowerTexts(row).map((text) => (
              <p key={text} className="rule-question">
                {text}
              </p>
            ))}
            {allRowsText(row) !== null && <p className="rule-question">{allRowsText(row)}</p>}
            {row.sources
              .filter(({ isCovered }, at) => !isCovered && !(hasNext && at === 0))
              .map((source) => {
                const quoted = quotedOf(row, source);
                return (
                  <div key={source.id} className="rule-sources">
                    {quoted !== null && <span className="rule-sources__words">{`“${quoted}”. `}</span>}
                    {placeOf(source, null)}
                    {source.lead !== null && <p className="compare__note">{RULES_TEXT.aboveList(source.lead)}</p>}
                    {isJoined(row, source) && source.chosen !== null && <p className="compare__note">{RULES_TEXT.joinedAt[source.chosen]}</p>}
                  </div>
                );
              })}
            {row.sources.filter(({ isCovered }) => isCovered).map((source) => (
              <div key={source.id} className="rule-covered">
                <p className="compare__note">{coveredText(row, source)}</p>
                <p className="rule-question">{source.words.map((one) => (one === null ? RULES_TEXT.noWords : wordsText(one))).join(" ")}</p>
                <div className="rule-sources">
                  <span className="rule-sources__words">{`“${quotedOf(row, source) ?? titleOf(row)}”. `}</span>
                  {placeOf(source, source.authorityLevel)}
                </div>
              </div>
            ))}
          </div>
        );
      })}
      {named.map((text) => (
        <p key={text} className="compare__note">
          {RULES_TEXT.stillUntested(text)}
        </p>
      ))}
      {texts.map((text) => (
        <div key={text}>
          {about.has(text) && about.get(text) !== RULES_TEXT.notTested && <p className="compare__note">{about.get(text)}</p>}
          <AssistSays text={text} />
        </div>
      ))}
      {isNew && <p className="rule-question">{GROUP_TEXT.isNew}</p>}
      {elsewhere !== null && <p className="compare__note">{elsewhere}</p>}
    </li>
  );
}

// With a failed call, "no suggested question" is not true.
function FactsFailed({ name, onAsk }: { name: string; onAsk: () => void }) {
  return (
    <>
      <p className="compare__note">{GROUP_TEXT.factsFailed}</p>
      <div className="export-row">
        <button type="button" className="small-button" aria-label={`${GROUP_TEXT.askFactsAgain}: ${name}`} onClick={onAsk}>
          {GROUP_TEXT.askFactsAgain}
        </button>
      </div>
    </>
  );
}

// One suggested question for several rules that need a fact. The model does not link such rules, for example the ones about a country.
type SelectProps = { rows: readonly Row[]; labels: ReadonlyMap<string, string>; suggestions: readonly SuggestedText[]; notAdded: readonly string[]; canAsk: boolean; askFacts?: (row: Row | undefined) => void; onAsk: (rows: readonly Row[], question: SuggestedText, onAnswer: () => void) => void };

export function SelectForQuestion({ rows, labels, suggestions, notAdded, canAsk, askFacts, onAsk }: SelectProps) {
  const titleId = useId();
  const formId = useId();
  const [isOpen, setOpen] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [chosen, setChosen] = useState("");
  const own = rows.filter(({ id }) => selected.has(id));
  // With one suggestion there is nothing to choose.
  const question = suggestions.find(({ id }) => id === chosen) ?? (suggestions.length === 1 ? suggestions[0] : undefined);
  const isLost = question !== undefined && notAdded.includes(question.id);
  const { select } = GROUP_TEXT;
  const hasNone = suggestions.length === 0;
  // The suggestions can still come while the build is not ready.
  if (rows.length < (hasNone ? 1 : 2) || (hasNone && !canAsk)) return null;
  if (hasNone) {
    // A rule with a condition can be built without the other part. The others are not in a group on the page.
    const isPart = rows.every(({ can }) => can.accept);
    return (
      <div role="group" aria-labelledby={titleId} className="rule-group">
        <h3 id={titleId} className="rule-group__title">
          {isPart ? select.partTitle(rows.length) : select.title(rows.length)}
        </h3>
        {askFacts !== undefined ? <FactsFailed name={GROUP_TEXT.kinds["missing-fact"].name} onAsk={() => askFacts(rows[0])} /> : <p className="compare__note">{isPart ? select.part : select.noSuggestion(rows.length)}</p>}
      </div>
    );
  }
  return (
    <div role="group" aria-labelledby={titleId} className="rule-group">
      <h3 id={titleId} className="rule-group__title">
        {select.forSome(rows.length)}
      </h3>
      <p className="compare__note">{select.note}</p>
      <div className="export-row">
        <button type="button" className="small-button" aria-expanded={isOpen} aria-controls={isOpen ? formId : undefined} onClick={() => setOpen(!isOpen)}>
          {select.open(isOpen)}
        </button>
      </div>
      {isOpen && (
        <form
          id={formId}
          className="rule-group__form"
          onSubmit={(event) => {
            event.preventDefault();
            if (question === undefined || own.length === 0 || isLost || !canAsk) return;
            onAsk(own, question, () => {
              setSelected(new Set());
              setOpen(false);
            });
          }}
        >
          <fieldset className="rule-group__choices">
            <legend>{select.legend}</legend>
            {rows.map((row) => (
              <label key={row.id} className="rule-group__choice">
                <input
                  type="checkbox"
                  checked={selected.has(row.id)}
                  onChange={({ target: { checked } }) => setSelected((old) => new Set(checked ? [...old, row.id] : [...old].filter((id) => id !== row.id)))}
                />
                <span>{labels.get(row.id)}</span>
              </label>
            ))}
          </fieldset>
          <label>
            {`${select.question} `}
            <select className="mapping-row__picker" value={question?.id ?? ""} onChange={({ target }) => setChosen(target.value)}>
              <option value="" disabled>
                {select.choose}
              </option>
              {suggestions.map(({ id, text }) => (
                <option key={id} value={id}>
                  {text}
                </option>
              ))}
            </select>
          </label>
          {question !== undefined && <QuestionPlaces rules={question.rules} title={RULES_TEXT.questionFor} />}
          {isLost && <p className="compare__note">{RULES_TEXT.notAdded}</p>}
          <div className="export-row">
            <button type="submit" className="small-button" disabled={question === undefined || own.length === 0 || isLost || !canAsk}>
              {GROUP_TEXT.choices["add-question"]("missing-question", new Set(own.flatMap(({ unitIds }) => unitIds)).size, rows.length)}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
