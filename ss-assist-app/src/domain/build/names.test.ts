import { describe, expect, it } from "vitest";
import { baseSet } from "../../../test/acturis-units";
import { question } from "../../../test/question-set-builder";
import { isReservedName } from "../question-set/reserved-names";
import { FORM_NAME_LIMIT, answerWords, assignNames, questionWords, takenNames } from "./names";

const name = (part: string, text: string) => questionWords(part, text).join("");
const answerNames = (part: string, text: string, ...answers: string[]) => answerWords(part, text, answers).map((words) => words.join(""));

describe("form-name-style", () => {
  it("has letters and digits only, with a capital at the start of each word", () => {
    expect(name("Glass", "Sum insured")).toBe("GlassSumInsured");
    expect(name("Computers - Portable", "Territorial limit (U.K.)")).toBe("ComputersPortableTerritorialLimitUK");
  });

  it("joins a word over its apostrophe and removes an accent", () => {
    expect(name("Employer's Liability", "Employer`s café")).toBe("EmployersLiabilityEmployersCafe");
  });

  it("gives a valid name when a text has no letter, or when the name starts with a digit", () => {
    expect(name("Glass", "???")).toBe("GlassQuestion");
    expect(name("---", "Cover")).toBe("PartCover");
    expect(answerNames("Glass", "Cover", "***")).toEqual(["GlassCoverAnswer"]);
    expect(name("24 Hour", "Cover")).toBe("Part24HourCover");
  });
});

describe("form-name-length", () => {
  it("keeps whole words up to 60 characters", () => {
    const long = name("Glass", "The business does comply where applicable with the requirements of the order");
    expect(long).toBe("GlassTheBusinessDoesComplyWhereApplicableWithTheRequirements");
    expect(long).toHaveLength(FORM_NAME_LIMIT);
    expect(name("Glass", "The business does comply where applicable with the requirementsx of the order")).toBe("GlassTheBusinessDoesComplyWhereApplicableWithThe");
  });

  it("cuts a single word that is longer than the limit", () => {
    expect(name("Glass", "x".repeat(100))).toBe(`GlassX${"x".repeat(54)}`);
  });

  it("keeps a part of the question when the name of the part is long", () => {
    const long = name("Floating cover for every one of the third party premises of the insured", "Sum insured");
    expect(long).toMatch(/^FloatingCover.*SumInsured$/);
    expect(long.length).toBeLessThanOrEqual(FORM_NAME_LIMIT);
  });

  it("keeps each answer when the question is long, and starts the names of one question with the same words", () => {
    const text = "Select any of the following that apply to any proposer or director or partner of the business";
    expect(answerNames("Cyber", text, "None", "Offices outside the UK", "Previous lawsuit for infringement of privacy")).toEqual([
      "CyberSelectAnyOfTheFollowingNone",
      "CyberSelectAnyOfTheFollowingOfficesOutsideTheUK",
      "CyberSelectAnyOfTheFollowingPreviousLawsuitForInfringement",
    ]);
  });

  it("gives an answer the space that a short question leaves", () => {
    expect(answerNames("Cyber", "Cover", "Previous lawsuit for infringement of privacy")).toEqual(["CyberCoverPreviousLawsuitForInfringementOfPrivacy"]);
  });
});

describe("assignNames", () => {
  const request = (key: string, words: string[], ...controlTypes: string[]) => ({ key, words, controlTypes: controlTypes.length > 0 ? controlTypes : ["Text"] });

  it("ends the second and the third of the same name with a number", () => {
    const names = assignNames([request("a", ["Sum"]), request("b", ["Sum"]), request("c", ["Sum"])], new Set());
    expect([...names]).toEqual([["a", "Sum"], ["b", "Sum2"], ["c", "Sum3"]]);
  });

  it("gives a name to the question that asks for it before it numbers a copy", () => {
    const names = assignNames([request("a", ["Title", "1"]), request("b", ["Title", "1"]), request("c", ["Title", "12"])], new Set());
    expect(Object.fromEntries(names)).toEqual({ a: "Title1", b: "Title13", c: "Title12" });
  });

  it("keeps a numbered name in the limit, with whole words", () => {
    const words = ["A".repeat(30), "B".repeat(30)];
    const names = assignNames([request("a", words), request("b", words)], new Set());
    expect(names.get("b")).toBe(`${"A".repeat(30)}2`);
  });

  it("numbers a name that SchemeServe reserves", () => {
    expect(isReservedName("ClientName")).toBe(true);
    expect(assignNames([request("a", ["Client", "Name"])], new Set()).get("a")).toBe("ClientName2");
  });

  it("numbers a name whose composite name is taken, and takes the composite names that it adds", () => {
    const used = new Set(["Home_Postcode"]);
    expect(assignNames([request("a", ["Home"], "Address")], used).get("a")).toBe("Home2");
    expect(used.has("Home2_Postcode")).toBe(true);
    expect(assignNames([request("a", ["Home"], "Text")], new Set(["Home_Postcode"])).get("a")).toBe("Home");
  });
});

describe("takenNames", () => {
  it("holds the questions, the composite names, the calculation page, and the risk group modifiers of the base set", () => {
    const base = baseSet();
    base.riskGroups[0].modifiers = [{ text: "Load", formName: "SynthLoad", isRate: false, isFee: false, insurerValues: null, cancellationCalculation: "ProRata", type: "Load" }];
    base.questionPages[0].questions.push({ ...question("SynthTable"), charges: [{ rateOrFixedAmount: "Rate", defaultValue: 0, cancellationAction: null, riskGroup: "Main", name: "Charge", formName: "SynthCharge" }] });
    const taken = takenNames(base);
    for (const item of ["SynthReferenceNumber", "SynthReferenceAddress", "SynthReferenceAddress_Postcode", "BasicPremiumTotal", "SynthLoad", "SynthCharge"]) {
      expect(taken.has(item)).toBe(true);
    }
  });
});
