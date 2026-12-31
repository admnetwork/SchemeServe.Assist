import { describe, expect, it } from "vitest";
import { propertyOwnersSet, RESIDENTIAL_LOOKUP, TRADE_LOOKUP } from "../../../test/property-owners-set";
import { contextText, mappingContext } from "../../domain/ingest/mapping-context";
import { UNIT_SCHEMA } from "../../domain/ingest/mapping-schema";
import type { Fact } from "../../domain/ingest/facts";
import { setBehaviour } from "../../domain/ingest/set-behaviour";
import { estimateTokens, UNIT_RESERVED_TOKENS } from "../../domain/ingest/units";
import { MAP_SUBMISSION_OUTPUT_NAME, mapSubmissionFixedPart, mapSubmissionMessages } from "./map-submission";

// All names and values are synthetic.

const context = mappingContext(setBehaviour(propertyOwnersSet(), "FirstPremium"), new Map([[RESIDENTIAL_LOOKUP, ["Residential - House"]]]));
const SUBMISSION = "Synthetic submission. Start date: 1 June 2026.";
const FACTS: Fact[] = [{ id: "fact-1", topic: "submission", label: "Start date", value: "1 June 2026", source: "submission", quote: "Start date: 1 June 2026" }];
// The facts as the unit prompt gives them: the id, the label, the value, and the quote.
const FACT_LIST = JSON.stringify([{ id: "fact-1", label: "Start date", value: "1 June 2026", quote: "Start date: 1 June 2026" }]);

describe("the map-submission prompt", () => {
  it("has an output name that the response_format method accepts", () => {
    expect(MAP_SUBMISSION_OUTPUT_NAME).toMatch(/^[a-z_]+$/);
  });

  // Review O5 (model-analysis rule 4): the facts and the submission are the same for each unit of a job, so they come
  // before the context of the unit.
  it("sends the fixed part first as the system message, then the facts with their ids, the whole submission, and the context", () => {
    const messages = mapSubmissionMessages(context, FACTS, SUBMISSION);
    expect(messages).toHaveLength(2);
    expect(messages[0]).toEqual({ role: "system", content: mapSubmissionFixedPart() });
    expect(messages[1]!.role).toBe("user");
    const user = messages[1]!.content;
    const facts = user.indexOf(FACT_LIST);
    expect(facts).toBeGreaterThan(-1);
    const submission = user.indexOf(SUBMISSION);
    expect(submission).toBeGreaterThan(facts);
    expect(user.indexOf(contextText(context))).toBeGreaterThan(submission);
    expect(user.endsWith(contextText(context))).toBe(true);
    // Two units of one job share the text up to the context.
    const other = mapSubmissionMessages({ ...context, pages: context.pages.slice(1) }, FACTS, SUBMISSION)[1]!.content;
    expect(other.slice(0, user.indexOf(contextText(context)))).toBe(user.slice(0, user.indexOf(contextText(context))));
  });

  it("puts the schema in the fixed part, and no context or submission", () => {
    const fixed = mapSubmissionFixedPart();
    expect(fixed).toContain(JSON.stringify(UNIT_SCHEMA));
    expect(fixed).not.toContain(SUBMISSION);
    expect(fixed).not.toContain("Residential - House");
    expect(JSON.stringify(context)).not.toBe(contextText(context));
  });

  it("states the rules that code checks: the given fact ids, the facts of the pages only, options, forms, conversions, misfits, and gates", () => {
    const fixed = mapSubmissionFixedPart();
    for (const words of ["fact ids of the list", "only for the facts that a question of the context takes", "yyyy-MM-dd", "conversion", "needs clarification", "gate", "Never invent an id"]) {
      expect(fixed).toContain(words);
    }
  });

  // Nic's decisions of 2026-12-31, from the scoring key of two real cases.
  it("says that a material is not a flat roof, that a mortgage is a third party interest, and that a part of a date needs a question", () => {
    const fixed = mapSubmissionFixedPart();
    for (const words of ["never map a material or its percentage to a question about a flat roof", "A mortgage, or the name of a lender, is an explicit Yes", "do not make a date", "A gate can ask about a condition that the sum insured does not state"]) expect(fixed).toContain(words);
    expect(fixed).not.toContain("whether any part of the roof is flat");
  });

  // Nic's decision of 2026-11-27, after the real E3 run: the model gave a question destination for 205 columns of the
  // multi-row question MP, and code dropped each one.
  it("says that a question with a parent is a column of a multi-row question, and takes only a cell destination with a row for each item", () => {
    const fixed = mapSubmissionFixedPart();
    for (const words of [
      "A question with a parent is a column of a multi-row question",
      "only a cell destination",
      "never a question destination",
      "the table is the parent",
      "row counts from 0",
      "one row for each property or item",
      "Its cell field gives the kind, the table, and the column of its cell destination",
    ]) {
      expect(fixed).toContain(words);
    }
  });

  // Nic's decision of 2026-11-27: gates stay gates. The real E3 run answered Yes to two gates from a request for the cover.
  it("says that a request for a cover is not a Yes to its gate question and needs clarification, that a clear statement answers a gate, and that a gate with no answer hides nothing", () => {
    const fixed = mapSubmissionFixedPart();
    for (const words of [
      "A request for a cover without a sum insured or a limit is not a Yes to its gate question",
      "a list of covers to quote",
      "a row of a cover table with no amount",
      'For such a request, give "needs clarification" with the gate question as the destination',
      // Review O1: a clear statement is an explicit answer, and rules 5 and 6 still apply.
      "A clear statement in the submission is an explicit answer to a gate",
      "no claims in 5 years",
      // Review R2: one fact gives a clarification for at most one gate.
      "A fact gives a clarification for at most one gate",
      "code asks the person for any other gate",
      // Review O2.
      "A gate with no answer does not hide its section",
    ]) {
      expect(fixed).toContain(words);
    }
  });

  // Task 9m, sub-task 3 (Nic, 2026-11-29, "Sum insured means Yes"): a sum insured or a limit for a cover is an explicit
  // Yes to the gate of that cover. A missing sum never gives No.
  it("tells the model that a sum insured or a limit for a cover is an explicit Yes to its gate, with the fixed conversion", () => {
    const fixed = mapSubmissionFixedPart();
    for (const words of [
      "A sum insured or a limit that the submission gives for a cover is an explicit Yes to the gate question of that cover",
      'Map Yes to the gate question, with the conversion "A sum insured for the cover means that the cover is required."',
      "A missing sum insured or limit never gives No",
    ]) {
      expect(fixed).toContain(words);
    }
    // E3 on the branch of Task 9m: the model took rent received for a sum insured of loss of rent.
    for (const words of [
      "Only an amount that the submission names as a sum insured or a limit of indemnity of that cover counts",
      "An amount of income, rent received or receivable, turnover, a premium, or an estimate of a value is not a sum insured",
      "leaves the gate for clarification",
      "is not a Yes to a loss of rent gate",
    ]) {
      expect(fixed).toContain(words);
    }
    // Review O4: the sentence contradicted rule 21.
    expect(fixed).not.toContain("This is the only case where one fact gives a value to a second question without a part");
  });

  // Nic, 2026-11-27, T9e: a labs submission gave the claim-free years of buildings and of contents in one cell, and the
  // mapping put the whole value on the buildings question.
  it("tells the model to split a fact that answers two or more questions, one disposition for each part, with a conversion that names the part", () => {
    const fixed = mapSubmissionFixedPart();
    for (const words of [
      "One fact can give values for two or more questions",
      "by its position or by its label",
      "3 & 9+",
      '"X / Y" for two named covers',
      'give one "mapped" disposition for each question, all with the same fact id',
      "Each value is the part of the fact for that question",
      // Task 9g: guillemets, because a raw double quote ends the JSON string of the conversion.
      "Part «<the part>» of the fact",
      "copied exactly from the fact value",
      "Code checks that each part is in the fact value",
      "give the part as the fact writes it",
      // Review of T9e: code compares each value with its part after the folds that it can prove.
      "with only these changes",
      "a trailing %",
      "a currency sign and the thousands commas",
      "Code compares each value with its part",
    ]) {
      expect(fixed).toContain(words);
    }
  });

  // Task 9g (E3 run 4): Part "<the part>" made the model write a raw double quote in a JSON string, and the reply stopped
  // at "Part ". The part marker of the prompt holds no double quote.
  it("asks for a part marker that needs no escape in JSON", () => {
    const fixed = mapSubmissionFixedPart();
    expect(fixed).not.toMatch(/Part ["“”]/u);
    expect(fixed).not.toContain('<the part>"');
  });

  // T9f (Nic, 2026-11-27): a labs submission gave a date of birth for an age question with options. The model never
  // computes the number. It names the calculation, and code makes it.
  it("tells the model to mark a fact that answers a question only after a calculation, and to name the calculation from the closed set", () => {
    const fixed = mapSubmissionFixedPart();
    for (const words of [
      "answers a question only after a calculation",
      "Do not calculate",
      'give "needs clarification" with the destination of the question',
      '"age at inception" for an age from a date of birth',
      '"years since" for a number of years from a date or a year',
      "Code makes the calculation from the fact value as the fact writes it",
    ]) {
      expect(fixed).toContain(words);
    }
  });

  // Task 9k (Nic, 2026-11-29): a comparison with the final answers of an underwriter on a real submission. The risk
  // address takes the premises address, a proposer "t/a" a trade name is a sole trader, and an "of which" amount is a
  // sub-limit that comes out of the amount of the whole.
  it("tells the model to take the premises address before the client address for a question of the risk address", () => {
    const fixed = mapSubmissionFixedPart();
    for (const words of [
      "takes a fact of the premises or risk address before a fact of the client address or the correspondence address",
      "Use the client address only when the submission gives no premises address",
    ]) {
      expect(fixed).toContain(words);
    }
  });

  it('tells the model that a name "t/a" a trade name shows a sole trader, and to take an option of the question', () => {
    const fixed = mapSubmissionFixedPart();
    for (const words of [
      'followed by "t/a", "t/as", or "trading as" and a trade name shows a sole trader',
      "takes the option for a sole trader, written exactly as the option is written",
      "When no option is for a sole trader, rule 10 applies",
    ]) {
      expect(fixed).toContain(words);
    }
  });

  // Task 9n, sub-task 3 (Nic, 2026-11-29): a question of the proposer name and the trading name in full takes both
  // facts, joined with " t/as ". Code proves the join.
  it("tells the model to join the proposer name and the trading name with t/as for a question that asks for both", () => {
    const fixed = mapSubmissionFixedPart();
    for (const words of [
      "A question that asks for the proposer's name and trading name in full takes both facts",
      'each with the value "<proposer name> t/as <trading name>"',
      "each name exactly as its fact gives it",
      'the conversion "The proposer name and the trading name joined with t/as."',
      "Only when the context has no separate question for the trading name",
    ]) {
      expect(fixed).toContain(words);
    }
  });

  it('tells the model that an "of which" part comes out of the amount of the whole when the context has a question for the part', () => {
    const fixed = mapSubmissionFixedPart();
    for (const words of [
      'gives an amount and then "of which" a part of it',
      "the context has a separate question for the part",
      "the question of the whole takes the amount less the part, and the question of the part takes the part",
      "Give a conversion that says so",
      "an exception to rule 18",
    ]) {
      expect(fixed).toContain(words);
    }
  });

  // Task 9r, sub-task 1 (Nic, 2026-11-30): rule 21 also applies to two facts, when the fact of the part starts with
  // "of which" right after the fact of the amount.
  it('tells the model that rule 21 also applies to an "of which" part in a second fact', () => {
    const fixed = mapSubmissionFixedPart();
    for (const words of [
      'This rule applies when one fact holds both the amount and its "of which" part, and also when two facts hold them',
      'a fact whose quote starts with "of which" right after the fact of the amount',
      "Code checks the subtraction with the amounts of the facts",
      "Code refuses the whole amount on the question of the whole",
    ]) {
      expect(fixed).toContain(words);
    }
    expect(fixed).not.toContain("When they are separate facts, map each fact as the submission gives it");
    expect(fixed).not.toContain('This rule applies only when one fact holds both');
  });

  // Task 9r, sub-task 2: no "years since" for a question about a previous address.
  // Review R4 (2026-11-30): the question of a previous address stays open. The rule of 0 years is removed until Nic
  // decides.
  it("tells the model to answer a question about a previous address only from an explicit statement", () => {
    const fixed = mapSubmissionFixedPart();
    for (const words of [
      "A question about a previous or former address, premises, or location takes an answer only from an explicit statement of the submission.",
      'Do not give "years since" for it from a date or a year of this address or of the business',
    ]) {
      expect(fixed).toContain(words);
    }
    expect(fixed).not.toContain("or as a condition answer of rule 22");
    expect(fixed).not.toContain("a question of the years at a previous address takes 0");
  });

  // Task 9r, sub-task 3: an activity fact also maps to the risk type when an option names the activity, and a
  // difference goes to the person as a conflict.
  it("tells the model to map an activity fact to the risk type too, and to leave a difference to the person", () => {
    const fixed = mapSubmissionFixedPart();
    for (const words of [
      "A fact about an activity or entertainment also maps to the question of the risk type, beside the fact of the trade, when an option of that question is the same risk type with the activity, such as \"With Activities\"",
      "When the two facts give different options, map both. Code shows the conflict to the person, and rule 14 does not apply",
      "Rule 22 gives one exception: a trade fact and an activity fact on the question of the risk type",
    ]) {
      expect(fixed).toContain(words);
    }
  });

  // Task 9r, sub-task 4: a sum insured gives the gate Yes and the amount to its own question.
  it("tells the model by an example to map the amount of a sum insured beside its gate Yes", () => {
    const fixed = mapSubmissionFixedPart();
    for (const words of [
      'For example, "Loss of licence sum insured | 100,000" gives Yes to the question whether loss of licence cover is required, and 100000 to the question of the loss of licence sum insured',
      "Do not leave the amount out",
    ]) {
      expect(fixed).toContain(words);
    }
  });

  // Task 9n, sub-task 1 (Nic, 2026-11-29): a fact that states the thing that a condition question asks about answers
  // it, with a conversion that names the step. Nic moved "Occupancy: business hours" to the positive examples: an
  // overnight occupation, such as a hotel or staff who live in, would be stated as 24 hours.
  it("tells the model that a fact that settles a condition question answers it, with the step in the conversion, and gives negative examples", () => {
    const fixed = mapSubmissionFixedPart();
    for (const words of [
      "states the thing that a Yes or No question or a choice question asks about, so that one answer follows with no assumption",
      "Give a conversion that names the step",
      "100% brick, so the walls are built of brick",
      '"Location: High Street" answers No to a question whether the premises are in a mill complex',
      '"Activity: disco, 1 per week" answers a question of the risk type with the option for activities',
      '"Occupancy: business hours" answers No to a question whether the premises are occupied overnight',
      "a submission states an overnight occupation, such as a hotel or staff who live in, as 24 hours",
      "The rule does not apply when the fact only makes an answer likely",
      '"Heating: radiators" does not answer a question whether the premises have an open fire',
      '"Year built: 2015" makes a good state of repair likely, but does not answer a question of the state of repair',
      "A missing fact never gives an answer",
      // Review R5 and O1 of Task 9n.
      "This rule does not apply to a gate question. Rule 11 applies to a gate question.",
      "A condition answer can stand beside a direct answer of the same fact",
      "The conversion of a condition answer does not use the part marker",
    ]) {
      expect(fixed).toContain(words);
    }
  });

  // Task 9n, sub-task 2: a client address and a premises address with the same text. The earlier fact is replaced by
  // the later one, because the replacement check of code accepts only a later fact.
  it("tells the model to mark a client address replaced by a premises address with the same text, only when the client address comes first", () => {
    const fixed = mapSubmissionFixedPart();
    for (const words of [
      "a client address and a premises address with the same text",
      "the client address comes before the premises address in the list of facts",
      'mark the client address as "replaced" by the premises address',
      "When the two addresses differ, or the premises address comes first, map each fact as rules 1 and 19 say",
    ]) {
      expect(fixed).toContain(words);
    }
  });

  // Task 9q, sub-task 2 (2026-11-30): a fact that gives the same answer as the fact that answered a question got no
  // disposition, so it showed under "No question in this scheme takes these facts". Code accepts two facts on one
  // question only when the answers are equal.
  it("tells the model to map each fact that gives the same answer to one question", () => {
    const fixed = mapSubmissionFixedPart();
    for (const words of [
      "23. Two or more facts can give the same answer to one question",
      "map each of them to that question, with the same value",
      "Do not leave a fact with no disposition because another fact already answers its question",
      "Code accepts two facts on one question only when their values are equal",
      "When the values differ, rule 14 applies",
    ]) {
      expect(fixed).toContain(words);
    }
  });

  it("keeps the reply rule as the last rule", () => {
    const fixed = mapSubmissionFixedPart();
    expect(fixed.trimEnd().endsWith("24. Reply with the JSON object only. Do not add text before or after it.")).toBe(true);
  });

  // Nic, 2026-11-27: a list of more than 255 options goes to the model with no options. The model gives the value as
  // the submission writes it, and code matches it against the full list.
  it("tells the model to give the value of a long list as the submission writes it, and sends no option of the list", () => {
    const fixed = mapSubmissionFixedPart();
    expect(fixed).toContain("long list");
    expect(fixed).toContain("as the submission writes it");
    const long = Array.from({ length: 256 }, (_value, index) => `Synthetic trade ${index + 1}`);
    const withLong = mappingContext(setBehaviour(propertyOwnersSet(), "FirstPremium"), new Map([[TRADE_LOOKUP, long]]));
    const [, user] = mapSubmissionMessages(withLong, FACTS, SUBMISSION);
    expect(user!.content).toContain('"kind":"long-list"');
    expect(user!.content).not.toContain("Synthetic trade 1");
  });

  // sliceForModel reserves UNIT_RESERVED_TOKENS for the text of a unit that is not the context or the submission. The
  // fixed part and the labels of the user message must fit in it, so that a unit that sliceForModel gives always
  // passes the window check of the act route.
  it("fits the fixed part and the labels in the reserve of a unit", () => {
    const [system, user] = mapSubmissionMessages(context, FACTS, SUBMISSION);
    const labels = user!.content.replace(contextText(context), "").replace(FACT_LIST, "").replace(SUBMISSION, "");
    expect(estimateTokens(system!.content) + estimateTokens(labels)).toBeLessThanOrEqual(UNIT_RESERVED_TOKENS);
  });
});
