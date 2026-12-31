import { describe, expect, it } from "vitest";
import type { ActionKind, ResultLine } from "../../domain/rule-test/actions";
import type { RuleAction } from "../../domain/rules/types";
import { wordsText } from "../../domain/rules/words";
import { plainName, resultWords } from "./result-words";

// Slice 19, row RT6. Synthetic values only.
const NAMES = new Map([["SynthBand", "Risk band"]]);

function words(type: string, kind: ActionKind, parameters: Record<string, string>): string {
  const list = Object.entries(parameters).map(([name, value]) => ({ name, value }));
  const line: ResultLine = { ruleId: 1, actionId: 2, actionType: type, kind, parameters: list };
  const action: RuleAction = { actionId: 2, actionTypeId: 1, actionTypeName: type, parameters: list.map((item, index) => ({ parameterValueId: index, ...item })) };
  return wordsText(resultWords(line, action, NAMES));
}

describe("the words of the combined result", () => {
  it("uses the words of the rules view", () => {
    expect(words("Set Answer", "answer", { QuestionName: "SynthBand", AnswerValue: "Enhanced" })).toBe("Sets “Risk band” to Enhanced");
    expect(words("Include Endorsement", "endorsement-add", { EndorsementValue: "084A" })).toBe("Adds endorsement 084A");
  });

  it("gives the reason of a referral", () => {
    expect(words("Refer", "refer", { Reason: "Synthetic reason", AuthLevel: "2" })).toBe("Refers the case to an underwriter, at authority level 2: “Synthetic reason”");
  });

  it("gives plain names for the values of a type with no words from code", () => {
    expect(words("Set Rate", "rate", { QuestionName: "SynthBand", Rate: "0.185" })).toBe("Set Rate: question “Risk band”, rate 0.185");
    expect(plainName("EmailTemplateSystemName")).toBe("email template system name");
  });
});
