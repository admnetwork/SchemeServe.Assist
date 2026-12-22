import { describe, expect, it } from "vitest";
import { baseSet } from "../../../test/acturis-units";
import { question } from "../../../test/question-set-builder";
import { isReservedName } from "../question-set/reserved-names";
import { FORM_NAME_LIMIT, NameSet, answerWords, assignNames, questionWords, takenNames } from "./names";

const name = (part: string, text: string) => questionWords(part, text).join("");
const answerNames = (part: string, text: string, ...answers: string[]) => answerWords(part, text, answers).map((words) => words.join(""));

describe("form-name-style", () => {
  it("has letters and digits only, with a capital at the start of each word", () => {
    expect(name("Glass", "Sum insured")).toBe("GlassSumInsured");
    expect(name("Computers - Portable", "Territorial limit (U.K.)")).toBe("ComputersPortableTerritorialLimitUK");
  });

  it("joins a word over its apostrophe and removes an accent", () => {
    expect(name("Employer's Liability", "Employer`s naïve café")).toBe("EmployersLiabilityEmployersNaiveCafe");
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
  const request = (key: string, words: string[], ...controlTypes: string[]) => ({ key, words: () => words, controlTypes: controlTypes.length > 0 ? controlTypes : ["Text"] });

  it("ends the second and the third of the same name with a number", () => {
    const names = assignNames([request("a", ["Sum"]), request("b", ["Sum"]), request("c", ["Sum"])], new NameSet());
    expect([...names]).toEqual([["a", "Sum"], ["b", "Sum2"], ["c", "Sum3"]]);
  });

  it("gives a name to the question that asks for it before it numbers a copy", () => {
    const names = assignNames([request("a", ["Title", "1"]), request("b", ["Title", "1"]), request("c", ["Title", "12"])], new NameSet());
    expect(Object.fromEntries(names)).toEqual({ a: "Title1", b: "Title13", c: "Title12" });
  });

  it("keeps a numbered name in the limit, with whole words", () => {
    const words = (limit: number) => questionWords("Glass", `${"a".repeat(25)} ${"b".repeat(30)}`, limit);
    const names = assignNames([{ key: "a", words, controlTypes: [] }, { key: "b", words, controlTypes: [] }], new NameSet());
    expect([...names.values()]).toEqual([`GlassA${"a".repeat(24)}B${"b".repeat(29)}`, `GlassA${"a".repeat(24)}2`]);
  });

  it("keeps a cut part of a very long word in a numbered name", () => {
    const requests = [70, 71].map((length) => ({ key: String(length), words: (limit: number) => questionWords("Glass", "a".repeat(length), limit), controlTypes: [] }));
    expect([...assignNames(requests, new NameSet()).values()]).toEqual([`GlassA${"a".repeat(54)}`, `GlassA${"a".repeat(53)}2`]);
  });

  it("keeps the answer in a numbered name", () => {
    const answers = [`${"a".repeat(40)}x`, `${"a".repeat(40)}y`];
    const requests = answers.map((answer, index) => ({ key: answer, words: (limit: number) => answerWords("Glass", "b".repeat(40), answers, limit)[index], controlTypes: [] }));
    const names = [...assignNames(requests, new NameSet()).values()];
    expect(names[1]).toMatch(/^GlassB+A{1}a{28}2$/i);
    expect(names[1].length).toBeLessThanOrEqual(FORM_NAME_LIMIT);
  });

  it("compares names without case, because SchemeServe matches the answers without case", () => {
    const requests = [request("a", ["Cover", "IT", "Risks"]), request("b", ["Cover", "It", "Risks"])];
    expect([...assignNames(requests, new NameSet()).values()]).toEqual(["CoverITRisks", "CoverItRisks2"]);
  });

  it("compares the reserved names without case", () => {
    expect([isReservedName("ClientId"), isReservedName("ClientID")]).toEqual([true, false]);
    expect(assignNames([request("a", ["Client", "ID"])], new NameSet()).get("a")).toBe("ClientID2");
  });

  it("compares the composite names without case", () => {
    expect(assignNames([request("a", ["Home"], "Address")], new NameSet(["HOME_postcode"])).get("a")).toBe("Home2");
    expect(assignNames([request("a", ["HOME"], "Address"), request("b", ["Home"], "Address")], new NameSet()).get("b")).toBe("Home2");
  });

  it("compares the names of the base set and of the calculation page without case", () => {
    const requests = [request("a", ["SYNTH", "Reference", "Number"]), request("b", ["Ipt"])];
    expect([...assignNames(requests, takenNames(baseSet())).values()]).toEqual(["SYNTHReferenceNumber2", "Ipt2"]);
  });

  it("numbers a name that SchemeServe reserves", () => {
    expect(isReservedName("ClientName")).toBe(true);
    expect(assignNames([request("a", ["Client", "Name"])], new NameSet()).get("a")).toBe("ClientName2");
  });

  it("numbers a name whose composite name is taken, and takes the composite names that it adds", () => {
    const used = new NameSet(["Home_Postcode"]);
    expect(assignNames([request("a", ["Home"], "Address")], used).get("a")).toBe("Home2");
    expect(used.has("Home2_Postcode")).toBe(true);
    expect(assignNames([request("a", ["Home"], "Text")], new NameSet(["Home_Postcode"])).get("a")).toBe("Home");
  });
});

describe("assignNames for columns", () => {
  const request = (key: string, name: string, fields: object = {}) => ({ key, words: () => [name], controlTypes: ["Text"], ...fields });

  it("gives one base name whose numbered names are all free", () => {
    const used = new NameSet(["Item3"]);
    expect([...assignNames([request("a", "Item", { instances: 3 }), request("b", "Cover", { instances: 2 })], used).values()]).toEqual(["Item2", "Cover"]);
    expect(["Item21", "Item22", "Item23", "Cover1", "Cover2"].every((name) => used.has(name))).toBe(true);
  });

  it("keeps space for the largest number", () => {
    const words = (limit: number) => ["x".repeat(limit)];
    expect(assignNames([{ key: "a", words, controlTypes: [], instances: 100 }], new NameSet()).get("a")).toHaveLength(FORM_NAME_LIMIT - 3);
  });

  it("keeps the name inside the MultiPage free too, and refuses one that SchemeServe reserves", () => {
    expect(assignNames([request("a", "Name", { within: "Home" })], new NameSet(["home_name"])).get("a")).toBe("Name2");
    expect(isReservedName("DD_Amount")).toBe(true);
    expect(assignNames([request("a", "Amount", { within: "DD" })], new NameSet()).get("a")).toBe("Amount2");
  });
});

describe("takenNames", () => {
  it("holds the questions, the composite names, the calculation page, the charges, the discounts, and the risk group modifiers of the base set", () => {
    const base = baseSet();
    base.riskGroups[0].modifiers = [{ text: "Load", formName: "SynthLoad", isRate: false, isFee: false, insurerValues: null, cancellationCalculation: "ProRata", type: "Load" }];
    base.questionPages[0].questions.push({ ...question("SynthTable"), charges: [{ rateOrFixedAmount: "Rate", defaultValue: 0, cancellationAction: null, riskGroup: "Main", name: "Charge", formName: "SynthCharge" }], modifiers: [{ discountOrLoad: "Load", rateOrFixedAmount: "Rate", defaultValue: 0, cancellationAction: null, riskGroup: "Main", name: "Discount", formName: "SynthDiscount" }] });
    const taken = takenNames(base);
    for (const item of ["SynthReferenceNumber", "SynthReferenceAddress", "SynthReferenceAddress_Postcode", "BasicPremiumTotal", "SynthLoad", "SynthCharge", "SynthDiscount"]) {
      expect(taken.has(item)).toBe(true);
    }
  });
});
