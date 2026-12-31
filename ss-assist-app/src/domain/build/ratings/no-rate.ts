import type { QuestionSet } from "../../question-set/types";
import type { Cell, RatingItem } from "./items";
import { stemsOf } from "./left-over";
import { questionWords, ratedQuestions } from "./questions";
import { rowCells } from "./source-words";

// A question can have an option that no row of the rate table names, such as "Other" (slice 12 Part B Task 24). The specification then gives
// no price for it. So its cases refer by default, as each other cell that refers, and the other rows of the table stay.
//
// A cell with no number for another cause needs the person, such as two rates for the same answers. Code tells the two apart: it looks for
// the option in the table. It never uses the reason of the model.

export type TableText = { text: string; header: readonly string[] };

const CAN_REFER: readonly RatingItem["basis"][] = ["per-1000", "percent", "fixed", "loading"];
const PRICE: Partial<Record<RatingItem["basis"], string>> = { fixed: "price", loading: "loading" };

// A place names an option when it has each word of it, in any order.
const names = (places: readonly string[], option: string) => {
  const words = stemsOf(option);
  return places.some((place) => { const own = stemsOf(place); return words.length > 0 && words.every((word) => own.includes(word)); });
};

// The places of the table that can name an option: each column of its rows, and its header. Two questions can both have the option "Other",
// so "Other type" in the rows of one question does not name the option of the other one. A place that names more options of another question
// is for that question, when this question has a place of its own.
function placesOf(questions: readonly (readonly string[])[], texts: readonly TableText[]): string[][] {
  const rows = texts.map(({ text }) => rowCells(text));
  const width = Math.max(0, ...rows.map((cells) => cells.length));
  const places = [...Array.from({ length: width }, (_, at) => rows.flatMap((cells) => cells[at] ?? [])), texts.flatMap(({ header }) => header.slice(1))];
  const sentences = texts.flatMap(({ text }, index) => (rows[index]!.length === 0 ? [text] : []));
  const counts = questions.map((options) => places.map((place) => options.filter((option) => names(place, option)).length));
  return counts.map((own) => {
    const isOwn = own.map((count, at) => count > 0 && counts.every((other) => other[at]! <= count));
    return [...sentences, ...places.flatMap((place, at) => (isOwn[at] || !isOwn.includes(true) ? place : []))];
  });
}

// "Hull material" gives "hull material", and "HMO type" stays. A question with many words has its own form.
const inSentence = (text: string) => (/^[A-Z][a-z]/.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text);
const optionText = (question: string, answers: readonly string[]) => {
  const list = new Intl.ListFormat("en-GB", { type: "disjunction" }).format(answers);
  return /[?.:]/.test(question) || question.split(/\s+/).length > 4 ? `the answer ${list} to "${question}"` : `${inSentence(question)} ${list}`;
};

// The item with a referral in place of each open cell for an option that the texts do not name. texts has the rows of its table.
export function referUnnamed(item: RatingItem, texts: readonly TableText[], set: QuestionSet): RatingItem {
  if (!CAN_REFER.includes(item.basis) || item.cells.every(({ state }) => state !== "decision")) return item;
  const questions = ratedQuestions(set);
  const { textOf } = questionWords(set);
  const places = placesOf(item.factors.map(({ question }) => questions.get(question)?.answers ?? []), texts);
  return {
    ...item,
    cells: item.cells.map((cell): Cell => {
      if (cell.state !== "decision") return cell;
      const open = cell.when.flatMap((match, index) => (match.kind === "answers" && match.answers.length > 0 && !match.answers.some((answer) => names(places[index]!, answer)) ? [optionText(textOf(item.factors[index]!.question), match.answers)] : []));
      if (open.length === 0) return cell;
      const { label, when, source } = cell;
      return { label, when, ...(source === undefined ? {} : { source }), state: "refer", noRate: `The specification gives no ${PRICE[item.basis] ?? "rate"} for ${new Intl.ListFormat("en-GB").format(open)}.` };
    }),
  };
}
