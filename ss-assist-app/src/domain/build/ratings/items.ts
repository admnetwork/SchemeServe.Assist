import type { UnpricedCover } from "./unpriced";

// The rating items of a specification, slice 12 Part B Task 15. Spec: docs/specs/doing/slice-12-ratings.md, "The
// division of work". A rating item is one table or one sentence that gives a rate. It holds the numbers as the
// specification writes them. It names no SchemeServe action, no id, and no converted rate: code makes those.

// The question name is the name that a rating uses: "Question", or "Question_Column" for a column of a table question.
export type QuestionName = string;

// A cover with a price. selectedBy: the answer that means that the client wants the cover. With none, each property has it.
// partOf: the cover of the specification, when code made a part of it for each amount (cover-parts.ts).
// sumInsured: with none, the cover has a fixed price for the policy, and selectedBy is a question of the policy.
// asks: what the person must answer about the cover (same-question.ts).
// limits: after a new amount, the amount before it. stay: the limits of the rate stay on that question (edits.ts).
export type Cover = { name: string; sumInsured?: QuestionName; limits?: { was: QuestionName; stay: boolean }; selectedBy?: { question: QuestionName; answer: string }; partOf?: string; asks?: OpenWords[] };

// - per-1000: a rate for each 1,000 of the sum insured. percent: a percentage of the sum insured.
// - fixed: one amount for the policy, for a cover with no sum insured.
// - loading: a percentage on the premium. A cell with `discount` takes it off.
// - minimum, fee, commission, tax: one number for the policy.
export type Basis = "per-1000" | "percent" | "fixed" | "loading" | "minimum" | "fee" | "commission" | "tax";

// loaded: the premium with its other loadings. base: the premium of the rate only.
export type ShareOn = "loaded" | "base";

export type Factor = { question: QuestionName; kind: "answers" | "range" };

// What an answer must be. A range includes its two ends. A range with no `from` or no `to` is open at that end.
export type Match = { kind: "any" } | { kind: "answers"; answers: string[] } | { kind: "range"; from?: string; to?: string };

export type CellState =
  // value is the number as the specification writes it. alsoRefers: the cell has a number, and it refers too.
  | { state: "built"; value: string; discount?: true; alsoRefers?: true }
  // Refer belongs to the rules of slice 18, so the rating has no row for it.
  | { state: "refer" }
  | { state: "decision"; reason: string }
  | { state: "not-built"; reason: string };

// - used: "slices": each rate is for its own part of the sum, and the premium adds the parts. "full": the rate of the band is on the full sum.
//   null: the text does not say it. The rating then uses the full sum, and the import waits for the answer of the person.
// - ends, sizes: the ends of the slices, and the numbers of the text that give them ("the next £30,000").
// sum: the sum is a question of each property. of: the limits are for each property. null: the text does not say it (slice-sums.ts). isTotal: a text of the
// section speaks of a total. section: the
// id of the section of the rates.
export type BandRates = { used: "full" | "slices" | null; ends?: number[]; sizes?: number[]; byPerson?: true; sum?: { of: "each" | null; section: string; isTotal?: true } };

// when has one match for each factor of the item, in the same order.
// source: the row or the sentence of the specification that gives the cell. The editor shows it beside the value.
// edited: a person changed the cell, so it does not need to agree with the source.
// noRate: no row of the table gives the option (no-rate.ts) or the number (higher-numbers.ts) of the cell. The cell then refers, or it is
// "not-built" for a number that needs no loading. It is the reason in plain words.
// above: the end of the last band, for a cell of the numbers above it. The person can choose no loading or a referral for it.
// toCome: the cell refers because the specification gives no number for the item yet (to-come.ts).
// plus: the number is the number of another cell of the item with this percentage on it, because the text adds it to the rate (rate-points.ts).
export type Cell = { label: string; when: Match[]; source?: string; edited?: true; noRate?: string; above?: string; toCome?: true; plus?: { cell: number; value: string; isLess?: true } } & CellState;

// said: a text and its numbers and words that the rating does not use. Such a question can change no price (no-price-texts.ts).
// isAmount: a doubt about the amount of the price. The one question about the amounts has it (rate-base.ts).
export type OpenWords = { reason: string; does: string; isAmount?: true; said?: { text: string; words: string[] } };
// A text whose words are not all in the rating (left-texts.ts). notes: the notes of the rows of a table, in place of a sentence.
// words: the words that the rating does not use. cells: the rows of the item with the price of the text. isLimit: a limit or a tax is one of the
// words. note: what the rating does. isOther: the note also has the text about the other cases (normal-rate.ts).
// table: a table that no item uses, with its rows that have an amount. hasPriceWord: a row, the header, or the title has a word of a price. text then has the words of Assist, and not of the specification.
// isPlain: a sentence that no price uses, and that has no number and no word of a price.
export type LeftText = { section: string; text: string; words: string[]; cells: number[]; isLimit?: true; note?: string; isOther?: true; isPlain?: true; table?: { unitIds: string[]; hasPriceWord?: true }; notes?: { row: string; note: string; cells: number[] }[] };

// table: the row of a table whose price column has no amount in any row. All the rows of one table have the same key.
// isLabel: a price label or a price column with no amount.
export type ChargeText = { section: string; text: string; isLabel?: true; table?: string };

// label: the case that has the number. texts: what the specification says about the other cases.
export type OtherCases = { label?: string; texts: string[] };

export type RatingItem = {
  // A short id of lower case words with "-" between them. Code makes the names of the loadings from it.
  id: string;
  label: string;
  basis: Basis;
  target: { kind: "cover"; cover: string } | { kind: "policy" };
  // Undefined: a new policy, and also the other types when they have no item of their own (quote-types.ts).
  appliesTo?: "adjustment" | "renewal";
  // For a loading only: the covers that it changes. Undefined: the covers of the settings (settings.ts, question 7).
  covers?: string[];
  // For a loading only: it is the price of a cover, as a percentage of the premium of the covers in the list. on: the words of the
  // specification for the order. Undefined: the settings give it (shareOn).
  share?: { cover: string; on?: ShareOn };
  // For a loading only: the specification says that it changes the theft-exposed covers.
  theftExposedOnly?: true;
  // For a loading only: the text gives a factor, such as "multiply by 1.25" (factor-words.ts). It multiplies the premium also when the loadings add.
  isFactor?: true;
  // For a loading only: the text of its section says that its loadings add (added-loadings.ts). quote: that text.
  adds?: { section: string; quote: string };
  // For a loading only: other words of the specification for its covers. Nobody said yet which covers they are.
  coverWords?: string;
  // For a fixed price only: the cells depend on a fact that no question asks, so the rating uses the cell with the label of used (choice.ts).
  // null: each case with the cover refers. source: the sentence of the specification that gives the default. asks: it has words that the rating does not use.
  choice?: { fact: string; used: string | null; source?: string; asks?: true; byPerson?: true };
  // For a fixed price only: the amount is for each one of the things that this number question counts (each-thing.ts). eachAsk: the words of
  // the specification, when the question can count other things.
  each?: QuestionName;
  eachAsk?: string;
  // For a rate with bands on its own sum only (slices.ts).
  bands?: BandRates;
  // The gaps between two bands in whole pounds that code closed (band-gaps.ts). after: the end of the band before. to: the start of the next band
  // in the text. from: its start in the rating.
  closedGaps?: { after: string; to: string; from: string }[];
  // The words of the specification for the number of rows of a table that a factor uses (row-count.ts).
  counted?: string;
  // The words of the specification that the item does not use (price-text.ts). The import waits until the person agrees.
  openWords?: OpenWords[];
  // What the person must answer for an item that code made from another text (cover-parts.ts).
  asks?: OpenWords[];
  // The rate is a copy of the rate of this other item (cover-parts.ts). So a change of the person to that one changes this one too (edits.ts).
  copyOf?: { item: string; cover: string };
  // The other texts with words that the item does not use. They are in one question for the scheme.
  leftTexts?: LeftText[];
  // The title, the line above, and the header of the price, when they have words that the rating does not use. The editor shows them beside it.
  around?: string[];
  // The text about the other cases of an item with one normal number (normal-rate.ts).
  otherCases?: OtherCases;
  factors: Factor[];
  cells: Cell[];
  // context: the title, the line above, and the header of the text. A unit such as "per GBP 1,000" can be there. header: the header of
  // each table, with "|" between its columns.
  source: { section: string; text: string; context?: string; header?: string[] };
  // The numbers that a person gave in the editor (edits.ts). The source text does not need to have them.
  given?: string[];
};

// What the specification asks and the rating does not have, such as a cover with no rate, or a loading with a fault. source is its text.
// item: the id of an item that the person left out.
// changes: the covers with a price that it changes. Their price is then wrong, so the person must agree (absent-charges.ts).
// values: its numbers.
// shownBy: the answers that show that a case has it, or the amount that is then above 0 (absent-charges.ts). unseen: its rows that refer on another question. isMinimum: a smallest premium, so no answer shows its cases.
// isOtherType: only an adjustment or a renewal uses it, so the price of a new policy does not miss it.
export type NotBuilt = { label: string; reason: string; source?: string; item?: string; isOtherType?: true; changes?: string[]; values?: string[]; shownBy?: Pick<UnpricedCover, "chosenBy" | "amount" | "minimum" | "period"> & { unseen?: string[] }; isMinimum?: true };
// Each price names what notBuilt has, apart from the parts of another type.
// noPrice: the covers of the specification that the rating has no price for.
// noItemTexts: the sentences of the sections with prices, and the tables with amounts, that no item uses (sentences.ts, unused-tables.ts).
// chargeTexts: the sentences that name a charge and give no number for it (no-base-price.ts).
// notSent: the titles of the sections with an amount that the model did not get.
export type RatingSpec = { covers: Cover[]; items: RatingItem[]; notBuilt?: NotBuilt[]; noPrice?: UnpricedCover[]; noItemTexts?: LeftText[]; chargeTexts?: ChargeText[]; notSent?: string[] };
