import { describe, expect, it } from "vitest";
import { question, validSet } from "../../../test/question-set-builder";
import { CALCULATION_PAGE_ID, CALCULATION_PAGE_NAMES } from "../question-set/calculation-page";
import type { Question, QuestionOption, QuestionPage, QuestionSet, Rule } from "../question-set/types";
import { applyChange } from "./apply";
import { compareReadBack } from "./read-back";

// The read-back compare. Spec: docs/specs/done/slice-2-scheme-edit.md, "domain/change".
// Each allowance accepts two values: the value that Assist sent, and the form that Core makes of it on save or on
// read. Each allowance has two tests below. The Core sources are in read-back.ts.

// The returned set as raw JSON, as the save response gives it. JSON drops a key with the value undefined.
function asJson(set: QuestionSet): unknown {
  return JSON.parse(JSON.stringify(set));
}

function pageIn(set: QuestionSet, id: string): QuestionPage {
  const page = set.questionPages.find((item) => item.questionPageId === id);
  if (!page) throw new Error(`No page ${id} in the test set.`);
  return page;
}

function questionIn(set: QuestionSet, formName: string): Question {
  for (const page of set.questionPages) {
    const found = page.questions.find((item) => item.formName === formName);
    if (found) return found;
  }
  throw new Error(`No question ${formName} in the test set.`);
}

function rule(testQuestionName: string | null): Rule {
  return {
    testQuestionName,
    warningText: null,
    testValue: "Yes",
    testParameter: null,
    testParameterColumnIndex: 1,
    testType: "EQUAL",
    testValueType: "String",
    actionType: "DisplayTrigger",
  };
}

// The calculation page that Core adds, with Core's question names in Core's order.
function coreCalculationPage(): QuestionPage {
  const template = pageIn(validSet(), CALCULATION_PAGE_ID);
  return { ...template, questions: CALCULATION_PAGE_NAMES.map((name) => ({ ...template.questions[0], formName: name })) };
}

function contactName(...keys: string[]): QuestionOption[] {
  return keys.map((key) => ({ key, value: key }));
}

const YES_NO = [
  { key: "Yes", value: "Yes" },
  { key: "No", value: "No" },
];

// sent changes the valid set into the set that Assist sends. core changes a copy of it into Core's form.
type Allowance = { name: string; sent: (set: QuestionSet) => void; core: (set: QuestionSet) => void };

const ALLOWANCES: Allowance[] = [
  {
    name: "empty text of a question that is not a Spacer reads back as one space",
    sent: (set) => {
      questionIn(set, "ShopName").text = "";
    },
    core: (set) => {
      questionIn(set, "ShopName").text = " ";
    },
  },
  {
    name: "null text of a question that is not a Spacer reads back as one space",
    sent: (set) => {
      questionIn(set, "ShopName").text = null;
    },
    core: (set) => {
      questionIn(set, "ShopName").text = " ";
    },
  },
  {
    name: "empty text of a Spacer reads back as null",
    sent: (set) => {
      Object.assign(questionIn(set, "ShopName"), { controlType: "Spacer", text: "" });
    },
    core: (set) => {
      questionIn(set, "ShopName").text = null;
    },
  },
  {
    name: "text reads back HTML-decoded",
    sent: (set) => {
      questionIn(set, "ShopName").text = "Fish &amp; chips &#39;n&#x27; &lt;more&gt;";
    },
    core: (set) => {
      questionIn(set, "ShopName").text = "Fish & chips 'n' <more>";
    },
  },
  {
    name: "info text reads back HTML-decoded",
    sent: (set) => {
      questionIn(set, "ShopName").infoText = "&quot;Trading&quot; name";
    },
    core: (set) => {
      questionIn(set, "ShopName").infoText = '"Trading" name';
    },
  },
  {
    name: "empty info text reads back as absent",
    sent: (set) => {
      questionIn(set, "ShopName").infoText = "";
    },
    core: (set) => {
      delete questionIn(set, "ShopName").infoText;
    },
  },
  {
    name: "null info text reads back as absent",
    sent: (set) => {
      questionIn(set, "ShopName").infoText = null;
    },
    core: (set) => {
      delete questionIn(set, "ShopName").infoText;
    },
  },
  {
    name: "empty help text reads back as absent",
    sent: (set) => {
      questionIn(set, "ShopName").helpText = "";
    },
    core: (set) => {
      delete questionIn(set, "ShopName").helpText;
    },
  },
  {
    name: "YesNo reads back as Radio with the options Yes and No",
    sent: (set) => {
      Object.assign(questionIn(set, "ShopName"), { controlType: "YesNo", options: [] });
    },
    core: (set) => {
      Object.assign(questionIn(set, "ShopName"), { controlType: "Radio", options: YES_NO });
    },
  },
  {
    name: "YesNoDropDown reads back as DropDown with the options Yes and No",
    sent: (set) => {
      Object.assign(questionIn(set, "ShopName"), { controlType: "YesNoDropDown", options: [{ key: "Maybe", value: "Maybe" }] });
    },
    core: (set) => {
      Object.assign(questionIn(set, "ShopName"), { controlType: "DropDown", options: YES_NO });
    },
  },
  {
    name: "a control type in another case reads back in Core's case",
    sent: (set) => {
      questionIn(set, "ShopType").controlType = "dropdown";
    },
    core: (set) => {
      questionIn(set, "ShopType").controlType = "DropDown";
    },
  },
  {
    name: "absent upload types read back as an empty string",
    sent: (set) => {
      delete questionIn(set, "ShopName").uploadTypes;
    },
    core: (set) => {
      questionIn(set, "ShopName").uploadTypes = "";
    },
  },
  {
    name: "null upload types read back as an empty string",
    sent: (set) => {
      questionIn(set, "ShopName").uploadTypes = null;
    },
    core: (set) => {
      questionIn(set, "ShopName").uploadTypes = "";
    },
  },
  {
    name: "a lookup id on a type that is not a lookup type reads back as absent",
    sent: (set) => {
      questionIn(set, "ShopName").fileLookup = "12";
    },
    core: (set) => {
      delete questionIn(set, "ShopName").fileLookup;
    },
  },
  {
    name: "a lookup id with the DATALOOKUP_ID_ prefix reads back without the prefix",
    sent: (set) => {
      Object.assign(questionIn(set, "ShopName"), { controlType: "FileLookup", fileLookup: "DATALOOKUP_ID_12" });
      delete questionIn(set, "ShopName").options;
    },
    core: (set) => {
      Object.assign(questionIn(set, "ShopName"), { fileLookup: "12", options: [] });
    },
  },
  {
    // Core's read form: the constructor gives the empty list (Question.cs:71, :162-163), and the read does not fill
    // it for a question with a lookup id (SER:681-692).
    name: "the options of a lookup question read back as an empty list",
    sent: (set) => {
      Object.assign(questionIn(set, "ShopName"), { controlType: "DataLookupCascade", fileLookup: "12", options: [{ key: "A", value: "Apple" }] });
    },
    core: (set) => {
      questionIn(set, "ShopName").options = [];
    },
  },
  {
    name: "absent options of a question with no lookup read back as an empty list",
    sent: (set) => {
      delete questionIn(set, "ShopName").options;
    },
    core: (set) => {
      questionIn(set, "ShopName").options = [];
    },
  },
  {
    name: "a new contact name question reads back with the default titles first",
    sent: (set) => {
      Object.assign(questionIn(set, "ShopName"), { controlType: "Client.ContactName", options: contactName("Captain") });
    },
    core: (set) => {
      questionIn(set, "ShopName").options = contactName("Mr", "Ms", "Captain");
    },
  },
  {
    name: "a contact name question that holds one default title reads back with all the default titles first",
    sent: (set) => {
      Object.assign(questionIn(set, "ShopName"), { controlType: "Standard.ContactName", options: contactName("Mr", "Captain") });
    },
    core: (set) => {
      questionIn(set, "ShopName").options = contactName("Mr", "Ms", "Captain");
    },
  },
  {
    name: "the group All reads back as Standard",
    sent: (set) => {
      questionIn(set, "ShopName").group = "All";
    },
    core: (set) => {
      questionIn(set, "ShopName").group = "Standard";
    },
  },
  {
    name: "the group All of a Total question reads back as Calculation",
    sent: (set) => {
      questionIn(set, "BasicPremiumTotal").group = "All";
    },
    core: (set) => {
      questionIn(set, "BasicPremiumTotal").group = "Calculation";
    },
  },
  {
    name: "a Calculation question with no risk group reads back with the risk group Main",
    sent: (set) => {
      delete questionIn(set, "BasicPremiumTotal").riskGroup;
    },
    core: (set) => {
      questionIn(set, "BasicPremiumTotal").riskGroup = "Main";
    },
  },
  {
    name: "an empty risk group of a question that is not in Calculation reads back as absent",
    sent: (set) => {
      questionIn(set, "ShopType").riskGroup = "";
    },
    core: (set) => {
      delete questionIn(set, "ShopType").riskGroup;
    },
  },
  {
    name: "fields that hold their empty value read back as absent",
    sent: (set) => {
      Object.assign(questionIn(set, "ShopName"), {
        readOnly: false,
        maxDays: 0,
        defaultTime: "00:00:00",
        tag: "",
        linkText: null,
        defaultValue: "",
      });
    },
    core: (set) => {
      const shopName = questionIn(set, "ShopName");
      delete shopName.readOnly;
      delete shopName.maxDays;
      delete shopName.defaultTime;
      delete shopName.tag;
      delete shopName.linkText;
      delete shopName.defaultValue;
    },
  },
  {
    name: "a risk group id and a question id read back as absent",
    sent: (set) => {
      questionIn(set, "ShopName").riskGroupId = 11;
    },
    core: (set) => {
      delete questionIn(set, "ShopName").riskGroupId;
      delete questionIn(set, "BasicPremiumTotal").questionId;
    },
  },
  {
    name: "maxQuestionsPerPage of a question that is not multi-row reads back as absent",
    sent: (set) => {
      questionIn(set, "ShopName").maxQuestionsPerPage = 5;
    },
    core: (set) => {
      delete questionIn(set, "ShopName").maxQuestionsPerPage;
    },
  },
  {
    name: "a question with a blank form name is not in the read",
    sent: (set) => {
      pageIn(set, "Page1").questions.push(question(""));
    },
    core: (set) => {
      pageIn(set, "Page1").questions.pop();
    },
  },
  {
    name: "isCalculationPage and isUnwritingPage read back from the page id",
    sent: (set) => {
      pageIn(set, "PageCalculation").isCalculationPage = false;
      pageIn(set, "PageUnderwriting").isUnwritingPage = false;
    },
    core: (set) => {
      pageIn(set, "PageCalculation").isCalculationPage = true;
      pageIn(set, "PageUnderwriting").isUnwritingPage = true;
    },
  },
  {
    name: "a page type reads back as absent",
    sent: (set) => {
      pageIn(set, "Page1").pageType = "Standard";
    },
    core: (set) => {
      delete pageIn(set, "Page1").pageType;
    },
  },
  {
    name: "the calculation page is added when the set has none",
    sent: (set) => {
      set.questionPages = set.questionPages.filter((page) => page.questionPageId !== "PageCalculation");
    },
    core: (set) => {
      set.questionPages.splice(1, 0, coreCalculationPage());
    },
  },
  {
    name: "a post-quote page reads back after the other pages",
    sent: (set) => {
      const [page1, calculation, underwriting] = set.questionPages;
      set.questionPages = [page1, underwriting, calculation];
    },
    core: (set) => {
      const [page1, underwriting, calculation] = set.questionPages;
      set.questionPages = [page1, calculation, underwriting];
    },
  },
  {
    name: "a question trigger whose target is missing is not in the read",
    sent: (set) => {
      pageIn(set, "Page1").questionTriggers.push({ rules: [rule("ShopType")], action: "Show", targetQuestion: "Gone" });
    },
    core: (set) => {
      pageIn(set, "Page1").questionTriggers.pop();
    },
  },
  {
    name: "a question trigger whose target is on another page is not in the read",
    sent: (set) => {
      pageIn(set, "Page1").questionTriggers.push({ rules: [rule("ShopType")], action: "Show", targetQuestion: "BasicPremiumTotal" });
    },
    core: (set) => {
      pageIn(set, "Page1").questionTriggers.pop();
    },
  },
  {
    name: "a question trigger with no rules is not in the read",
    sent: (set) => {
      pageIn(set, "Page1").questionTriggers.push({ rules: [], action: "Show", targetQuestion: "ShopName" });
    },
    core: (set) => {
      pageIn(set, "Page1").questionTriggers.pop();
    },
  },
  {
    name: "question triggers read back in the order of their target questions",
    sent: (set) => {
      pageIn(set, "Page1").questionTriggers.unshift({ rules: [rule("ShopType")], action: "Hide", targetQuestion: "CoverTerm" });
    },
    core: (set) => {
      const triggers = pageIn(set, "Page1").questionTriggers;
      triggers.push(triggers.shift() as (typeof triggers)[number]);
    },
  },
  {
    name: "a validator whose rule names a missing question is not in the read",
    sent: (set) => {
      pageIn(set, "Page1").validators.push({ rules: [{ ...rule("Gone"), actionType: "Validation" }] });
    },
    core: (set) => {
      pageIn(set, "Page1").validators.pop();
    },
  },
  {
    name: "a validator whose rule names a question on another page is not in the read",
    sent: (set) => {
      pageIn(set, "Page1").validators.push({ rules: [{ ...rule("BasicPremiumTotal"), actionType: "Validation" }] });
    },
    core: (set) => {
      pageIn(set, "Page1").validators.pop();
    },
  },
  {
    name: "a page trigger whose page is missing is not in the read",
    sent: (set) => {
      set.pageTriggers.push({ rules: [rule("ShopType")], action: "Show", pageName: "PageGone" });
    },
    core: (set) => {
      set.pageTriggers.pop();
    },
  },
  {
    name: "page triggers read back in page order",
    sent: (set) => {
      set.pageTriggers.push({ rules: [rule("ShopType")], action: "Show", pageName: "Page1" });
    },
    core: (set) => {
      set.pageTriggers.unshift(set.pageTriggers.pop() as (typeof set.pageTriggers)[number]);
    },
  },
  {
    name: "a Spacer column with no form name reads back with a generated TEMPID name",
    sent: (set) => {
      Object.assign(questionIn(set, "StockItems").columns[0], { formName: null, controlType: "Spacer" });
    },
    core: (set) => {
      questionIn(set, "StockItems").columns[0].formName = "Spacer0-TEMPID9f3a6b2c";
    },
  },
  {
    name: "a column with no form name reads back with its text as the form name",
    sent: (set) => {
      questionIn(set, "StockItems").columns[1].formName = null;
    },
    core: (set) => {
      const column = questionIn(set, "StockItems").columns[1];
      column.formName = column.text ?? null;
    },
  },
  {
    name: "the text and info text of a column read back HTML-decoded",
    sent: (set) => {
      Object.assign(questionIn(set, "StockItems").columns[0], { text: "Make &amp; model", infoText: "&lt;i&gt;" });
    },
    core: (set) => {
      Object.assign(questionIn(set, "StockItems").columns[0], { text: "Make & model", infoText: "<i>" });
    },
  },
  {
    name: "a YesNo column reads back as Radio with the options Yes and No",
    sent: (set) => {
      Object.assign(questionIn(set, "StockItems").columns[0], { controlType: "YesNo", options: [] });
    },
    core: (set) => {
      Object.assign(questionIn(set, "StockItems").columns[0], { controlType: "Radio", options: YES_NO });
    },
  },
  {
    name: "absent upload types of a column read back as an empty string",
    sent: (set) => {
      delete questionIn(set, "StockItems").columns[0].uploadTypes;
    },
    core: (set) => {
      questionIn(set, "StockItems").columns[0].uploadTypes = "";
    },
  },
  {
    name: "a column lookup reads back as the type FileLookup with no options",
    sent: (set) => {
      Object.assign(questionIn(set, "StockItems").columns[0], { controlType: "DataLookupCascade", fileLookup: "12", options: [{ key: "A", value: "A" }] });
    },
    core: (set) => {
      Object.assign(questionIn(set, "StockItems").columns[0], { controlType: "FileLookup", options: [] });
    },
  },
  {
    name: "a column lookup id with the prefix reads back without it",
    sent: (set) => {
      Object.assign(questionIn(set, "StockItems").columns[0], { controlType: "FileLookup", fileLookup: "DATALOOKUP_ID_12", options: [] });
    },
    core: (set) => {
      questionIn(set, "StockItems").columns[0].fileLookup = "12";
    },
  },
  {
    name: "the position of a risk group reads back as its place in the list",
    sent: (set) => {
      set.riskGroups[1].position = 7;
    },
    core: (set) => {
      set.riskGroups[1].position = 1;
    },
  },
  {
    name: "a null report name of a risk group reads back as its name",
    sent: (set) => {
      set.riskGroups[0].reportName = null;
    },
    core: (set) => {
      set.riskGroups[0].reportName = set.riskGroups[0].name;
    },
  },
  {
    name: "a modifier that is neither a rate nor a fee reads back as a rate",
    sent: (set) => {
      Object.assign(set.riskGroups[0].modifiers[0], { isRate: false, isFee: false });
    },
    core: (set) => {
      set.riskGroups[0].modifiers[0].isRate = true;
    },
  },
];

describe("compareReadBack", () => {
  it("matches a returned set that equals the sent set", () => {
    expect(compareReadBack(validSet(), asJson(validSet()))).toEqual({ matches: true, rows: [], allowed: 0 });
  });

  describe.each(ALLOWANCES)("allowance: $name", ({ sent: makeSent, core }) => {
    it("passes Core's changed form", () => {
      const sent = validSet();
      makeSent(sent);
      const returned = structuredClone(sent);
      core(returned);

      const result = compareReadBack(sent, asJson(returned));

      expect(result.rows).toEqual([]);
      expect(result.matches).toBe(true);
      expect(result.allowed).toBeGreaterThan(0);
    });

    it("passes the exact value that Assist sent", () => {
      const sent = validSet();
      makeSent(sent);

      expect(compareReadBack(sent, asJson(sent))).toEqual({ matches: true, rows: [], allowed: 0 });
    });
  });

  it("counts each allowed difference", () => {
    const sent = validSet();
    Object.assign(questionIn(sent, "ShopName"), { controlType: "YesNo", options: [], text: "" });
    const returned = structuredClone(sent);
    Object.assign(questionIn(returned, "ShopName"), { controlType: "Radio", options: YES_NO, text: " " });

    // The control type, the text, and one added option for Yes and one for No.
    expect(compareReadBack(sent, asJson(returned))).toEqual({ matches: true, rows: [], allowed: 4 });
  });

  it("gives a mismatch row with the path, the intended value, and the read-back value", () => {
    const sent = validSet();
    const returned = structuredClone(sent);
    questionIn(returned, "ShopName").text = "Business name";

    expect(compareReadBack(sent, asJson(returned))).toEqual({
      matches: false,
      rows: [{ field: "Page1 / ShopName / text", intended: "Shop name", readBack: "Business name", matches: false }],
      allowed: 0,
    });
  });

  it("gives only the rows that no allowance explains, and counts the others", () => {
    const sent = validSet();
    questionIn(sent, "ShopName").text = "";
    const returned = structuredClone(sent);
    Object.assign(questionIn(returned, "ShopName"), { text: " ", required: false });

    expect(compareReadBack(sent, asJson(returned))).toEqual({
      matches: false,
      rows: [{ field: "Page1 / ShopName / required", intended: true, readBack: false, matches: false }],
      allowed: 1,
    });
  });

  it("gives a mismatch row for a question that only the read-back has", () => {
    const sent = validSet();
    const returned = structuredClone(sent);
    const extra = question("Extra");
    pageIn(returned, "Page1").questions.push(extra);

    expect(compareReadBack(sent, asJson(returned)).rows).toEqual([
      { field: "Page1 / Extra", intended: undefined, readBack: JSON.parse(JSON.stringify(extra)), matches: false },
    ]);
  });

  describe("near misses", () => {
    it("does not accept Radio with no options for a YesNo question", () => {
      const sent = validSet();
      Object.assign(questionIn(sent, "ShopName"), { controlType: "YesNo", options: [] });
      const returned = structuredClone(sent);
      questionIn(returned, "ShopName").controlType = "Radio";

      expect(compareReadBack(sent, asJson(returned)).rows.map((row) => row.field)).toEqual(["Page1 / ShopName / controlType"]);
    });

    it("does not accept DropDown with no options for a YesNoDropDown column", () => {
      const sent = validSet();
      Object.assign(questionIn(sent, "StockItems").columns[0], { controlType: "YesNoDropDown", options: [] });
      const returned = structuredClone(sent);
      questionIn(returned, "StockItems").columns[0].controlType = "DropDown";

      expect(compareReadBack(sent, asJson(returned)).rows.map((row) => row.field)).toEqual(["Page1 / StockItems / columns[Description] / controlType"]);
    });

    it("does not accept a swap of two options of a contact name question", () => {
      const sent = validSet();
      Object.assign(questionIn(sent, "ShopName"), { controlType: "Client.ContactName", options: contactName("Mr", "Mrs", "Dr", "Prof") });
      const returned = structuredClone(sent);
      questionIn(returned, "ShopName").options = contactName("Mr", "Mrs", "Prof", "Dr");

      expect(compareReadBack(sent, asJson(returned)).matches).toBe(false);
    });

    it("does not accept a new order of the default titles of a contact name question", () => {
      const sent = validSet();
      Object.assign(questionIn(sent, "ShopName"), { controlType: "Client.ContactName", options: contactName("Mr", "Ms", "Captain") });
      const returned = structuredClone(sent);
      questionIn(returned, "ShopName").options = contactName("Ms", "Mr", "Captain");

      expect(compareReadBack(sent, asJson(returned)).matches).toBe(false);
    });

    // A default title has the title as key and value (SER:614-617). An option in front that is not shaped as a title
    // is not one that Core adds.
    it("does not accept an unknown option in front of the options of a contact name question", () => {
      const sent = validSet();
      Object.assign(questionIn(sent, "ShopName"), { controlType: "Client.ContactName", options: contactName("Mr", "Captain") });
      const returned = structuredClone(sent);
      questionIn(returned, "ShopName").options = [{ key: "Other", value: "Something else" }, ...contactName("Mr", "Captain")];

      expect(compareReadBack(sent, asJson(returned)).matches).toBe(false);
    });

    it("does not accept an added calculation page with a question that Core does not add", () => {
      const sent = validSet();
      sent.questionPages = sent.questionPages.filter((page) => page.questionPageId !== CALCULATION_PAGE_ID);
      const returned = structuredClone(sent);
      const calculation = coreCalculationPage();
      calculation.questions.push({ ...calculation.questions[0], formName: "Extra" });
      returned.questionPages.splice(1, 0, calculation);

      expect(compareReadBack(sent, asJson(returned)).rows.map((row) => row.field)).toEqual(["PageCalculation"]);
    });

    it("does not decode help text, because Core does not decode it", () => {
      const sent = validSet();
      questionIn(sent, "ShopName").helpText = "Fish &amp; chips";
      const returned = structuredClone(sent);
      questionIn(returned, "ShopName").helpText = "Fish & chips";

      expect(compareReadBack(sent, asJson(returned)).rows).toEqual([
        { field: "Page1 / ShopName / helpText", intended: "Fish &amp; chips", readBack: "Fish & chips", matches: false },
      ]);
    });

    it("does not accept one space in place of text that Assist sent", () => {
      const sent = validSet();
      const returned = structuredClone(sent);
      questionIn(returned, "ShopName").text = " ";

      expect(compareReadBack(sent, asJson(returned)).matches).toBe(false);
    });

    it("does not accept one space for the empty text of a Spacer", () => {
      const sent = validSet();
      Object.assign(questionIn(sent, "ShopName"), { controlType: "Spacer", text: "" });
      const returned = structuredClone(sent);
      questionIn(returned, "ShopName").text = " ";

      expect(compareReadBack(sent, asJson(returned)).matches).toBe(false);
    });

    it("does not accept Radio for a question that Assist sent as DropDown", () => {
      const sent = validSet();
      const returned = structuredClone(sent);
      questionIn(returned, "ShopType").controlType = "Radio";

      expect(compareReadBack(sent, asJson(returned)).matches).toBe(false);
    });

    it("does not accept options other than Yes and No for a YesNo question", () => {
      const sent = validSet();
      Object.assign(questionIn(sent, "ShopName"), { controlType: "YesNo", options: [] });
      const returned = structuredClone(sent);
      Object.assign(questionIn(returned, "ShopName"), { controlType: "Radio", options: [{ key: "Yes", value: "Yes" }] });

      // Radio passes for a YesNo question only with exactly Yes and No, so the control type is also a row.
      expect(compareReadBack(sent, asJson(returned)).rows.map((row) => row.field)).toEqual([
        "Page1 / ShopName / controlType",
        "Page1 / ShopName / options[Yes]",
      ]);
    });

    it("does not accept the group Calculation for a Text question that Assist sent in All", () => {
      const sent = validSet();
      questionIn(sent, "ShopName").group = "All";
      const returned = structuredClone(sent);
      questionIn(returned, "ShopName").group = "Calculation";

      expect(compareReadBack(sent, asJson(returned)).matches).toBe(false);
    });

    it("does not accept options that read back on a lookup question, or a lookup question with no options list", () => {
      const sent = validSet();
      Object.assign(questionIn(sent, "ShopName"), { controlType: "FileLookup", fileLookup: "12", options: [{ key: "A", value: "Apple" }] });
      const withOther = structuredClone(sent);
      questionIn(withOther, "ShopName").options = [{ key: "B", value: "Banana" }];
      const withNone = structuredClone(sent);
      delete questionIn(withNone, "ShopName").options;

      expect(compareReadBack(sent, asJson(withOther)).matches).toBe(false);
      expect(compareReadBack(sent, asJson(withNone)).matches).toBe(false);
    });

    it("does not accept a lookup id that is not the sent id without its prefix", () => {
      const sent = validSet();
      Object.assign(questionIn(sent, "ShopName"), { controlType: "FileLookup", fileLookup: "12" });
      delete questionIn(sent, "ShopName").options;
      const returned = structuredClone(sent);
      questionIn(returned, "ShopName").fileLookup = "13";

      expect(compareReadBack(sent, asJson(returned)).matches).toBe(false);
    });

    it("does not accept a removed validator whose questions are all on its page", () => {
      const sent = validSet();
      const returned = structuredClone(sent);
      pageIn(returned, "Page1").validators = [];

      expect(compareReadBack(sent, asJson(returned)).rows.map((row) => row.field)).toEqual(["Page1 / validators"]);
    });

    it("does not accept a removed question that has a form name", () => {
      const sent = validSet();
      const returned = structuredClone(sent);
      pageIn(returned, "Page1").questions.shift();

      expect(compareReadBack(sent, asJson(returned)).rows.map((row) => row.field)).toEqual(["Page1 / ShopName"]);
    });

    it("does not accept a TEMPID name for a column that Assist sent with a form name", () => {
      const sent = validSet();
      const returned = structuredClone(sent);
      questionIn(returned, "StockItems").columns[0].formName = "Text0-TEMPID9f3a6b2c";

      expect(compareReadBack(sent, asJson(returned)).rows.map((row) => row.field)).toEqual([
        "Page1 / StockItems / columns[Description]",
        "Page1 / StockItems / columns[Text0-TEMPID9f3a6b2c]",
      ]);
    });

    it("pairs two risk groups with the same name by their order, so the allowances still apply to each", () => {
      const sent = validSet();
      sent.riskGroups[1]!.name = "Main";
      sent.riskGroups[1]!.reportName = null;
      sent.riskGroups[1]!.position = 7;
      const returned = structuredClone(sent);
      returned.riskGroups[1]!.reportName = "Main";
      returned.riskGroups[1]!.position = 1;
      expect(compareReadBack(sent, asJson(returned))).toMatchObject({ matches: true, allowed: 2 });
      returned.riskGroups[1]!.defaultInsurer = 9;
      expect(compareReadBack(sent, asJson(returned)).rows.map((row) => row.field)).toEqual(["riskGroups[Main] / defaultInsurer"]);
    });

    it("does not accept a risk group position that is not its place in the list", () => {
      const sent = validSet();
      const returned = structuredClone(sent);
      returned.riskGroups[1].position = 4;

      expect(compareReadBack(sent, asJson(returned)).rows.map((row) => row.field)).toEqual(["riskGroups[Contents] / position"]);
    });
  });

  describe("a response that Assist cannot read", () => {
    const UNREADABLE = {
      field: "The response from SchemeServe",
      intended: "The saved question set",
      readBack: "A response that Assist cannot read as a question set",
      matches: false,
    };

    it("gives one mismatch row in plain words for a response that does not parse", () => {
      expect(compareReadBack(validSet(), { questionPages: "none" })).toEqual({ matches: false, rows: [UNREADABLE], allowed: 0 });
    });

    it("gives the same row for no response", () => {
      expect(compareReadBack(validSet(), null)).toEqual({ matches: false, rows: [UNREADABLE], allowed: 0 });
    });

    it("never throws, also for a value that throws on read", () => {
      const throwing = new Proxy(
        {},
        {
          get() {
            throw new Error("read failed");
          },
          has() {
            throw new Error("read failed");
          },
          getOwnPropertyDescriptor() {
            throw new Error("read failed");
          },
        },
      );

      expect(compareReadBack(validSet(), throwing)).toEqual({ matches: false, rows: [UNREADABLE], allowed: 0 });
    });
  });
});

// A set loaded after a publish has the template id. The save response reads the saved file and leaves it out.
// The Core sources are in read-back.ts, savedIdPasses.
describe("compareReadBack after a save, for the template id", () => {
  it("passes a returned set with no id when the sent set had one", () => {
    const sent: QuestionSet = { ...validSet(), questionSetId: 2001 };
    const returned = structuredClone(sent);
    delete returned.questionSetId;

    expect(compareReadBack(sent, asJson(returned))).toEqual({ matches: true, rows: [], allowed: 1 });
  });

  it("passes the same id", () => {
    const sent = { ...validSet(), questionSetId: 2001 };

    expect(compareReadBack(sent, asJson(sent))).toEqual({ matches: true, rows: [], allowed: 0 });
  });

  it("gives a mismatch row for an id that changes to another number", () => {
    const sent = { ...validSet(), questionSetId: 2001 };
    const returned = { ...structuredClone(sent), questionSetId: 2002 };

    expect(compareReadBack(sent, asJson(returned)).rows.map((row) => row.field)).toEqual(["questionSetId"]);
  });

  it("gives a mismatch row for an id that only the returned set has", () => {
    const sent = validSet();
    delete sent.questionSetId;
    const returned = { ...structuredClone(sent), questionSetId: 2001 };

    expect(compareReadBack(sent, asJson(returned)).rows.map((row) => row.field)).toEqual(["questionSetId"]);
  });
});

// The published read-back compares the published set with the set that the save of step 1 returned.
// Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 10. The Core sources are in read-back.ts.
describe("compareReadBack after a publish", () => {
  // The publish response gave the id 3002 for the new template row.
  const PUBLISHED_3002 = { kind: "publish", publishedId: 3002 } as const;

  it("gives a mismatch row for a template id that is not the id of the publish response", () => {
    const saved = { ...validSet(), questionSetId: 2001 };
    const published = { ...structuredClone(saved), questionSetId: 3003 };

    expect(compareReadBack(saved, asJson(published), PUBLISHED_3002).rows.map((row) => row.field)).toEqual(["questionSetId"]);
  });

  it("gives a mismatch row for a new template id when the publish response gave no id", () => {
    const saved = { ...validSet(), questionSetId: 2001 };
    const published = { ...structuredClone(saved), questionSetId: 3002 };

    expect(compareReadBack(saved, asJson(published), { kind: "publish", publishedId: undefined }).rows.map((row) => row.field)).toEqual([
      "questionSetId",
    ]);
  });

  it("passes a published set that has the id of the new template row", () => {
    const saved = validSet();
    delete saved.questionSetId;
    const published = { ...structuredClone(saved), questionSetId: 3002 };

    expect(compareReadBack(saved, asJson(published), PUBLISHED_3002)).toEqual({ matches: true, rows: [], allowed: 1 });
  });

  it("passes a new template id in place of the id that the saved set had", () => {
    const saved = { ...validSet(), questionSetId: 2001 };
    const published = { ...structuredClone(saved), questionSetId: 3002 };

    expect(compareReadBack(saved, asJson(published), PUBLISHED_3002)).toEqual({ matches: true, rows: [], allowed: 1 });
  });

  it("passes the same id", () => {
    const saved = { ...validSet(), questionSetId: 2001 };

    expect(compareReadBack(saved, asJson(saved), PUBLISHED_3002)).toEqual({ matches: true, rows: [], allowed: 0 });
  });

  it.each<[string, unknown]>([
    ["no id", undefined],
    ["the id 0", 0],
  ])("gives a mismatch row for a published set with %s", (_name, id) => {
    const saved = { ...validSet(), questionSetId: 2001 };
    const published = { ...(asJson(saved) as Record<string, unknown>), questionSetId: id };

    expect(compareReadBack(saved, JSON.parse(JSON.stringify(published)), PUBLISHED_3002).rows.map((row) => row.field)).toEqual(["questionSetId"]);
  });

  it("does not accept a new template id after a save", () => {
    const saved = { ...validSet(), questionSetId: 2001 };
    const returned = { ...structuredClone(saved), questionSetId: 3002 };

    expect(compareReadBack(saved, asJson(returned)).rows.map((row) => row.field)).toEqual(["questionSetId"]);
  });

  it("still gives a mismatch row for any other difference", () => {
    const saved = validSet();
    const published = { ...structuredClone(saved), questionSetId: 3002 };
    questionIn(published, "ShopName").text = "Business name";

    expect(compareReadBack(saved, asJson(published), PUBLISHED_3002)).toEqual({
      matches: false,
      rows: [{ field: "Page1 / ShopName / text", intended: "Shop name", readBack: "Business name", matches: false }],
      allowed: 1,
    });
  });
});

// Plan: docs/specs/doing/slice-2a-feedback-from-user-plan.md, Task 4. The read-back of an update-column change.
describe("compareReadBack: update-column", () => {
  function applied(change: Parameters<typeof applyChange>[1]): QuestionSet {
    const result = applyChange(validSet(), change);
    if (!result.ok) throw new Error("The change does not apply.");
    return result.set;
  }

  it("passes a column type change to YesNo that Core stores as Radio with the options Yes and No", () => {
    const sent = applied({ op: "update-column", formName: "StockItems", column: "Description", field: "controlType", value: "YesNo" });
    const returned = structuredClone(sent);
    Object.assign(questionIn(returned, "StockItems").columns[0], { controlType: "Radio", options: YES_NO });

    const result = compareReadBack(sent, asJson(returned));

    expect(result.rows).toEqual([]);
    expect(result.matches).toBe(true);
    expect(result.allowed).toBe(2);
  });

  it("fails on a difference, and names the column and the field", () => {
    const sent = applied({ op: "update-column", formName: "StockItems", column: "Value", field: "controlType", value: "Text" });
    const returned = structuredClone(sent);
    questionIn(returned, "StockItems").columns[1].controlType = "Number";

    const result = compareReadBack(sent, asJson(returned));

    expect(result.matches).toBe(false);
    expect(result.rows).toEqual([{ field: "Page1 / StockItems / columns[Value] / controlType", intended: "Text", readBack: "Number", matches: false }]);
  });

  // Task 4 review: the FileLookup allowance needs the prefix in the Type that Core writes.
  it.each<[string | null]>([[null], ["FileLookup"]])("fails when a lookup id with no digit first and no prefix reads back as the type %s", (type) => {
    const sent = validSet();
    Object.assign(questionIn(sent, "StockItems").columns[0], { controlType: "DataLookupCascade", fileLookup: "abc", options: [] });
    const returned = structuredClone(sent);
    questionIn(returned, "StockItems").columns[0].controlType = type;

    expect(compareReadBack(sent, asJson(returned)).rows.map((row) => row.field)).toEqual(["Page1 / StockItems / columns[Description] / controlType"]);
  });

  it("fails the type FileLookup when the read gives another lookup id", () => {
    const sent = validSet();
    Object.assign(questionIn(sent, "StockItems").columns[0], { controlType: "DataLookupCascade", fileLookup: "12", options: [] });
    const returned = structuredClone(sent);
    Object.assign(questionIn(returned, "StockItems").columns[0], { controlType: "FileLookup", fileLookup: "99" });

    expect(compareReadBack(sent, asJson(returned)).rows.map((row) => row.field)).toEqual([
      "Page1 / StockItems / columns[Description] / controlType",
      "Page1 / StockItems / columns[Description] / fileLookup",
    ]);
  });

  it("fails after a text change when the column form name changed", () => {
    const sent = applied({ op: "update-column", formName: "StockItems", column: "Value", field: "text", value: "Item value" });
    const returned = structuredClone(sent);
    questionIn(returned, "StockItems").columns[1].formName = "Item value";

    const result = compareReadBack(sent, asJson(returned));

    expect(result.matches).toBe(false);
    expect(result.rows.map((row) => row.field)).toEqual(["Page1 / StockItems / columns[Value]", "Page1 / StockItems / columns[Item value]"]);
  });
});
