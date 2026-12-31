import type { QuestionSet } from "../../question-set/types";
import type { OpenWords, QuestionName } from "./items";
import { questionWords, ratedQuestions } from "./questions";
import type { GivenCover, GivenItem } from "./reply";
import { stemsOf } from "./price-words";

// A build can ask one fact two times: a required question of the specification, and a question that Assist suggested and that the broker can
// leave empty (slice 12 Part B Task 24). The model can take the second one for the price. A broker who answers the first one and not the second
// one then pays nothing for the cover, with no word. So the rating uses the required question, when the two texts differ only in the words below.
// "Do you have an alarm?" and "Is an alarm required?" also differ only in them, and they ask two things. So each swap has a question that blocks.

// These words ask for the choice, and they do not say what the choice is about. "not" is not here, because it turns the answer around.
const ASKS = new Set(stemsOf("a an the this that these those is are be was will do does did has have of for to at in on by it its any you your want wanted need needed require required take taken include included choose chosen select selected please"));

type Asked = { name: QuestionName; required: boolean; table?: string; key: string };

function askedIn(set: QuestionSet): Asked[] {
  const known = ratedQuestions(set);
  const of = (name: string, text: string | null | undefined, required: boolean): Asked[] => {
    const question = known.get(name);
    const words = [...new Set(stemsOf(text ?? "").filter((word) => !ASKS.has(word)))].sort();
    if (question === undefined || words.length === 0 || question.answers.length === 0) return [];
    return [{ name, required, ...(question.table === undefined ? {} : { table: question.table }), key: JSON.stringify([question.table ?? null, words, [...question.answers].sort()]) }];
  };
  return set.questionPages.flatMap(({ questions }) => questions).flatMap(({ formName, text, required, columns }) => [
    ...of(formName ?? "", text, required),
    ...columns.flatMap((column) => of(`${formName ?? ""}_${column.formName ?? ""}`, column.text, column.required)),
  ]);
}

// The required question to use in place of each optional one that asks the same. With two required ones, nobody knows which one to use.
export function requiredInPlace(set: QuestionSet): ReadonlyMap<QuestionName, QuestionName> {
  const asked = askedIn(set);
  return new Map(
    asked.flatMap(({ name, required, key }) => {
      const [one, ...others] = required ? [] : asked.filter((other) => other.required && other.key === key);
      return one === undefined || others.length > 0 ? [] : [[name, one.name] as const];
    }),
  );
}

// used: the questions of the rating. given: the questions that the model chose.
export function swapAsks(given: readonly (QuestionName | null)[], used: readonly QuestionName[], inPlace: InPlace, set: QuestionSet): OpenWords[] {
  const { textOf } = questionWords(set);
  return [...new Set(given)].flatMap((name) => {
    const other = name === null || used.includes(name) ? undefined : inPlace.get(name);
    return name === null || other === undefined || !used.includes(other) ? [] : [{ reason: `The rating uses the required question "${textOf(other)}" in place of the optional question "${textOf(name)}". Say if the two questions ask the same thing.`, does: "Use the required question" }];
  });
}

type InPlace = ReadonlyMap<QuestionName, QuestionName>;
export function coverInPlace(cover: GivenCover, inPlace: InPlace): GivenCover {
  const question = cover.chosenBy === null ? undefined : inPlace.get(cover.chosenBy.question);
  return question === undefined || cover.chosenBy === null ? cover : { ...cover, chosenBy: { ...cover.chosenBy, question } };
}
export function itemInPlace(item: GivenItem, inPlace: InPlace): GivenItem {
  const changes = (question: QuestionName | null) => question !== null && inPlace.has(question);
  // An item that uses the two questions has a reason for it.
  const names = item.factors.map(({ question }) => (question === null ? null : (inPlace.get(question) ?? question)));
  if (!item.factors.some(({ question }) => changes(question)) || new Set(names).size < names.length) return item;
  return { ...item, factors: item.factors.map((factor, index) => ({ ...factor, question: names[index] ?? null })) };
}
