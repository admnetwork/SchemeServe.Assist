import { ACT_ACCEPT, wholeActReply } from "../../src/domain/act-stream";
import type { FetchLike } from "../../src/client/auth";
import { generateAnswers } from "../../src/domain/synthetic/answers";
import { documentDocx, documentFileName, documentMarkdown, isWhole, type Presentation } from "../../src/domain/synthetic/document";
import type { GeneratorData } from "../../src/domain/synthetic/make-sets";
import type { WritingStyle } from "../../src/domain/synthetic/presentation";
import { submissionPlan, type SubmissionPlan } from "../../src/domain/synthetic/submission-items";
import type { QuestionSet } from "../../src/domain/question-set/types";
import { writePresentation } from "../../src/ui/synthetic/presentation-run";
import { col, page, propertyOwnersSet, q, setOf, yesNo } from "../../test/property-owners-set";
import { makeScenario } from "../../test/synthetic";

// The runner of the presentation evaluation (slice 13 Task 38). It uses the plan, the calls, the proof, and the files of the
// product. The question sets and the answers are made up.

const options = (...values: string[]) => values.map((value) => ({ key: value, value }));

// A shop, with questions that have almost the same words, numbers in their words, and a table.
function shopSet(): QuestionSet {
  return setOf([
    page(
      "Proposer",
      [
        q("CoverStart", "InceptionDate", { required: true, text: "Cover start date" }),
        q("ProposerName", "Standard.ContactName", { required: true, text: "Name of the proposer" }),
        q("RiskAddress", "Address", { required: true, text: "Address of the premises" }),
        q("ProposerEmail", "Email", { required: true, text: "Email address" }),
        q("TradeStart", "Date", { required: true, text: "Date that the business started" }),
        q("Employees", "Number", { required: true, text: "Number of employees" }),
        q("Turnover", "Money", { required: true, text: "Annual turnover" }),
        q("WageRoll", "Money", { required: true, text: "Annual wage roll" }),
      ],
      [],
      { pageTitle: "The proposer" },
    ),
    page(
      "Premises",
      [
        q("RoofType", "DropDown", { required: true, text: "<p>Is the roof <b>slate, tile, or flat</b>?</p>", options: options("Slate", "Tile", "Flat", "Flat felt") }),
        q("WallType", "DropDown", { required: true, text: "Construction of the walls", options: options("Brick", "Stone", "Timber frame") }),
        q("Floors", "Number", { required: true, text: "Number of floors" }),
        q("Occupied", "Radio", { required: true, text: "Is the building occupied for more than 5 days each week?", options: yesNo() }),
        q("Flood", "Radio", { required: true, text: "Has the premises flooded in the last 10 years?", options: yesNo() }),
        q("Alarm", "Radio", { required: true, text: "Does the premises have an intruder alarm?", options: yesNo() }),
        q("Sprinklers", "Radio", { required: true, text: "Does the premises have sprinklers?", options: yesNo() }),
      ],
      [],
      { pageTitle: "The premises" },
    ),
    page(
      "Cover",
      [
        q("BuildingsSum", "Money", { required: true, text: "Buildings sum insured" }),
        q("ContentsSum", "Money", { required: true, text: "Contents sum insured" }),
        q("StockSum", "Money", { required: true, text: "Stock sum insured" }),
        q("Excess", "Money", { required: true, text: "Voluntary excess" }),
        q("Discount", "Percentage", { required: true, text: "No claims discount" }),
        q("Terrorism", "Radio", { required: true, text: "Terrorism cover required?", options: yesNo() }),
      ],
      [],
      { pageTitle: "Cover" },
    ),
    page(
      "Claims",
      [
        q("Claims", "TableControl", {
          text: "Previous claims",
          columns: [
            col("ClaimDate", "Date", { required: true, text: "Date of the claim" }),
            col("Cause", "DropDown", { required: true, text: "Cause", options: options("Fire", "Storm", "Theft", "Escape of water") }),
            col("Paid", "Money", { required: true, text: "Amount paid" }),
            col("Settled", "Radio", { required: true, text: "Settled?", options: yesNo() }),
          ],
        }),
      ],
      [],
      { pageTitle: "Previous claims" },
    ),
  ]);
}

const SETS: Readonly<Record<string, () => QuestionSet>> = { shop: shopSet, property: propertyOwnersSet };
export const SET_NAMES = Object.keys(SETS);

const dataOf = (set: QuestionSet): GeneratorData => ({ set, lookups: new Map(), notRead: [], rules: { rules: [], problems: [], insurerNames: new Map(), questionTexts: new Map(), choiceQuestions: new Set(), checkSources: {} } }) as unknown as GeneratorData;

export function planOf(name: string, seed: string): SubmissionPlan {
  const set = SETS[name]!();
  const answers = generateAnswers(set, makeScenario({ seed }));
  return submissionPlan(dataOf(set), { answers }, { quoteType: "FirstPremium" });
}

type Call = { section: string; second: boolean; status: number; seconds: number };

export async function runDocument(name: string, style: WritingStyle, run: number, send: FetchLike) {
  const plan = planOf(name, `eval-${run}`);
  const calls: Call[] = [];
  const timed: FetchLike = async (url, init) => {
    const started = Date.now();
    const response = await send(url, init);
    const { section, again } = JSON.parse(String(init.body)) as { section: string; again: unknown };
    calls.push({ section, second: again !== null, status: response.status, seconds: Math.round((Date.now() - started) / 100) / 10 });
    return response;
  };
  const sections = await writePresentation({ send: timed, signal: new AbortController().signal, current: () => true, plan, style, onProgress: () => undefined });
  const document: Presentation = { schemeId: 40001, setNumber: run, style, created: new Date(), sections, typed: plan.typed, withheld: plan.withheld.length };
  const labels = new Map(plan.sections.flatMap(({ items }) => items.map(({ id, label, values }) => [id, { label, values }] as const)));
  return {
    result: {
      set: name,
      style,
      run,
      passed: isWhole(document),
      answers: labels.size,
      calls,
      sections: sections.map(({ title, items, state, failure, failed, extras }) => ({
        title,
        answers: items.length,
        state,
        failure,
        failed: failed.map((one) => ({ ...one, ...labels.get(one.id) })),
        extras,
      })),
    },
    files: (["md", "docx"] as const).map((extension) => ({
      name: `${name}-${style}-${documentFileName(document, extension)}`,
      bytes: extension === "md" ? new TextEncoder().encode(documentMarkdown(document)) : documentDocx(document),
    })),
  };
}

export const sendTo = (base: string): FetchLike => async (_url, init) => wholeActReply(await fetch(`${base}/submission`, { ...init, headers: { "content-type": "application/json", accept: ACT_ACCEPT, origin: base } }));
