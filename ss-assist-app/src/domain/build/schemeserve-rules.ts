// The general SchemeServe rules of a specification build (slice 11 Task 29). The source is the three files of Jess, v23,
// in docs/schemeserve-rules/. docs/schemeserve-rules.md tells how a rule gets here, how to take a new version, and where
// the files differ from Core or from themselves. Change that page and this list together. schemeserve-rules.test.ts
// compares the ids, and it checks that each source heading exists.
//
// - The texts are in our own words. The files are never sent to a model, because their example product is the product of
//   E4, so they hold its answers. eval/e4/prompt-names.test.ts guards the prompts.
// - Core wins over the files. core holds the file and line in ../SchemeServe.Core at 8274e3ec7 of a rule about the API.
// - The numbered rules of a prompt win over the list. So when a rule limits a numbered rule, the numbered rule names the
//   exception.
// - A rule in a prompt is one that the model can follow with the ops of the build (BUILD_OPS in spec-build.ts).

export const RULE_FILES = {
  core: "01-SchemeServe-Core-Grounding-v23.md",
  build: "02-SchemeServe-Build-Configuration-Standards-v23.md",
  examples: "03-SchemeServe-Examples-Evidence-Pack-v23.md",
} as const;

export type RuleCall = "plan" | "section";

export type SchemeServeRule = {
  id: string;
  text: string;
  // section is a heading of the file, without its number signs.
  source: { file: keyof typeof RULE_FILES; section: string };
  core?: string;
  // The calls whose result the rule is about.
  calls: readonly RuleCall[];
  // - list: promptRules gives the text to the prompt of each call.
  // - numbered: the numbered rules of the prompt say it already, so the list does not repeat it.
  prompt?: "list" | "numbered";
  // The text for the correction call, when the text for a section names a part that the reply of that call does not have.
  correction?: string;
  // What code does.
  // - check: a fail check of the set, by its id (run-checks.ts).
  // - refuse: the parse, the schema, or the apply of the build refuses the change, or code sets the value.
  // - note: a note for the person, which never blocks (spec-rule-notes.ts). A rule about style is never more than a note.
  code?: { kind: "check"; id: string } | { kind: "refuse"; where: string } | { kind: "note" };
};

export const SCHEMESERVE_RULES = [
  // The pages.
  {
    id: "page-order",
    text: "Use this order of pages, unless the specification says that its order is the order of the form: the client details, then the questions about the policy and the main risks, then the optional covers, then the claims history, then other information.",
    source: { file: "build", section: "Typical Question-Page Flow" },
    calls: ["plan"],
    prompt: "list",
  },
  {
    id: "separate-pages",
    text: "Give these groups a page each when the specification has a section for them: the insured items that repeat, such as vehicles or boats, the optional covers, and the claims history. Do not put them on a page of general questions.",
    source: { file: "build", section: "Typical Question-Page Flow" },
    calls: ["plan"],
    prompt: "list",
  },
  {
    id: "no-cover-details-title",
    text: 'Do not give a page the title "Cover Details". SchemeServe has its own page with that title.',
    source: { file: "build", section: "New Question Sets" },
    core: "SchemeServe.QuestionSetsApi/Models/QuestionSets/QuestionPage.cs:46-50",
    calls: ["plan"],
    prompt: "list",
    code: { kind: "note" },
  },
  {
    id: "no-question-sections",
    text: "The question set is only one part of a product. A section about rating, referral rules, endorsements, documents, reports, or user permissions usually asks no question of the person.",
    source: { file: "build", section: "Product Architecture and Build Order" },
    calls: ["plan"],
    prompt: "list",
  },
  // The form names.
  {
    id: "specification-system-id",
    text: "When the specification gives a system ID for a question, use it as the form name if the numbered rules permit it. For a column, leave out the name of the table.",
    source: { file: "build", section: "System-ID Reference Forms" },
    calls: ["section"],
    prompt: "list",
  },
  {
    id: "business-concept-name",
    text: "Otherwise, name the business concept in a few words that are clear when a person reads them alone, such as TrailerValue. Do not use the whole question as the name. Do not put the name of the product, the scheme, or the insurer in it.",
    source: { file: "build", section: "Canonical Naming Standard" },
    calls: ["section"],
    prompt: "list",
  },
  {
    id: "no-type-prefix",
    text: "Do not start a form name with a short word for its type, such as txt, num, or dt.",
    source: { file: "build", section: "Naming Rules" },
    calls: ["section"],
    prompt: "list",
  },
  {
    id: "yes-no-suffix",
    text: "End the form name that you choose for a yes or no question or column with YN, such as TrackerFittedYN.",
    source: { file: "build", section: "Naming Rules" },
    calls: ["section"],
    prompt: "list",
    code: { kind: "note" },
  },
  {
    id: "form-name-style",
    text: "A form name has no space and no underscore. It is PascalCase.",
    source: { file: "build", section: "Naming Rules" },
    calls: ["section"],
    prompt: "numbered",
    code: { kind: "note" },
  },
  {
    id: "reserved-name",
    text: "A new question cannot have a name that SchemeServe keeps for its own use.",
    source: { file: "build", section: "Reserved System IDs" },
    core: "SchemeServe.QuestionSetsApi/BLL/QuestionSetsService.cs:23-292, :377-381",
    calls: ["section"],
    prompt: "numbered",
    code: { kind: "check", id: "reserved-form-name" },
  },
  {
    id: "unique-name",
    text: "Each form name occurs one time in the set.",
    source: { file: "build", section: "Save Validation Checklist" },
    core: "SchemeServe.QuestionSetsApi/BLL/QuestionSetsService.cs:383-395",
    calls: ["section"],
    prompt: "numbered",
    code: { kind: "check", id: "unique-form-name" },
  },
  // The control types.
  {
    id: "client-types",
    text: 'For a detail of the client, use the control type that starts with "Client." and fits it: Client.CompanyName for a company or an organisation, Client.ContactName for a person, and Client.Address, Client.Email, Client.Phone, Client.MobilePhone, Client.DOB, or Client.BusinessDescription. SchemeServe has one place for each detail, so use each of these types for one question only. The user message does not give the control types of the set so far. When a form name there shows that an earlier question asks for the same detail, use a type with no link to the client for the new question, such as Text, Address, or DatePicker.',
    source: { file: "build", section: "Client-Linked Question Types" },
    core: "SchemeServe.QuoteApi/BLL/CaseRecordCreationService.cs:1150-1216",
    calls: ["section"],
    prompt: "list",
    code: { kind: "note" },
  },
  // Client.CompanyName takes a name in one field, and Core uses it as the name of the client. Client.ContactName has a
  // title, a first name, and a surname, so it cannot take the name of a company, and it wins over Client.CompanyName.
  {
    id: "client-person-or-company",
    text: 'When the client can be a person or a company and the specification asks for one name, use Client.CompanyName, because it takes both kinds of name in one field, and name this doubt in "notBuilt".',
    source: { file: "build", section: "Client-Linked Question Types" },
    core: "SchemeServe.QuoteApi/BLL/CaseRecordCreationService.cs:1174-1181, :1205-1231",
    calls: ["section"],
    prompt: "list",
    correction: 'When the client can be a person or a company and the specification asks for one name, use Client.CompanyName, because it takes both kinds of name in one field.',
    code: { kind: "note" },
  },
  {
    id: "start-date-type",
    text: "Use InceptionDate for the start date of the policy, for one question only. When a form name of the set so far shows that an earlier question asks for that date, use DatePicker for the new question. Use ExpiryDate for the date on which something expires, such as the current insurance. A table cannot have an ExpiryDate column, so use DatePicker there. Use DatePicker for a date that has no type of its own.",
    source: { file: "build", section: "Approved Question-Type Catalogue" },
    core: "SchemeServe.QuoteApi/BLL/CaseRecordCreationService.cs:518-530",
    calls: ["section"],
    prompt: "list",
    code: { kind: "note" },
  },
  {
    id: "amount-types",
    text: "Use Money for an amount of money and Percentage for a percentage. Do not use Number for them.",
    source: { file: "build", section: "Question-Set JSON Generation Corrections" },
    calls: ["section"],
    prompt: "list",
  },
  {
    id: "several-answers",
    text: "A DropDown or a Radio takes one answer. When the person can select more than one answer from a list, add one CheckBox question or column for each answer. A TableControl cannot have a CheckBox, so use a YesNoDropDown column for each answer there.",
    source: { file: "build", section: "Control Selection Decision" },
    core: "SchemeServe.QuestionSetsApi/Models/SchemeServeObjects/QuestionControlTypes.cs:465-515",
    calls: ["section"],
    prompt: "list",
  },
  {
    id: "repeated-items",
    text: "Use a MultiPage for insured items that repeat, such as vehicles or boats. Use a TableControl for records of the policy that repeat, such as past claims. Do not make a MultiPage for the claims of the policy.",
    source: { file: "build", section: "Claims" },
    calls: ["section"],
    prompt: "list",
  },
  {
    id: "no-table-in-table",
    text: "A MultiPage cannot hold a table.",
    source: { file: "build", section: "Non-Nesting Rule" },
    core: "SchemeServe.QuestionSetsApi/Models/SchemeServeObjects/QuestionControlTypes.cs:486-515",
    calls: ["section"],
    prompt: "numbered",
    code: { kind: "refuse", where: "newColumnTypes in one-change.ts" },
  },
  {
    id: "one-key-question",
    text: "Each MultiPage has exactly one key question, which identifies the item.",
    source: { file: "build", section: "Matrix Key-Question Standard" },
    calls: ["section"],
    prompt: "numbered",
    code: { kind: "refuse", where: "resolveTable in spec-table.ts" },
  },
  // What a question asks.
  {
    id: "neutral-text",
    text: "The text of a question asks for the fact only, because a broker reads it. When the specification adds a note about the result of an answer, such as a referral, a decline, a change of price, or an endorsement, leave that note out of the text. Keep the words of a declaration that the person must confirm.",
    source: { file: "build", section: "Allowed and Prohibited Content" },
    calls: ["section"],
    prompt: "list",
  },
  {
    id: "no-broker-identity",
    text: "A case can come through a broker or be direct. Do not add a question about the broker that the specification does not ask for. When it asks for one, such as the name of the broker, add it.",
    source: { file: "core", section: "Broker Information" },
    calls: ["section"],
    prompt: "list",
  },
  {
    id: "cover-details-follow",
    text: "When this section asks for a detail of an optional cover, such as its limit, its sum insured, or its basis, add a question for that detail, and not only the question that selects the cover. Do not add a detail that the set so far has.",
    source: { file: "build", section: "Typical Question-Page Flow" },
    calls: ["section"],
    prompt: "list",
  },
  // Nic, 2026-12-24. The files give the difference between a question of the policy and a question of each item.
  {
    id: "cover-per-item",
    text: 'When the specification says that a cover applies to each item of a MultiPage, or when that MultiPage has the sum insured or the value of that cover, add the question there as a column with "add-columns". Each other cover is one question on the page to build.',
    source: { file: "build", section: "SinglePage vs MultiPage" },
    calls: ["section"],
    prompt: "list",
  },
  {
    id: "required-by-default",
    text: 'Set "required" to true for each question and column that the specification requires, and to false for each one that it makes optional. This also applies to a column of a MultiPage. When the specification does not say it, set it to true for a question that it asks in every case. For a question that you give a condition in "conditions", set it to true when a person must answer it when it shows, because SchemeServe asks for no answer of a hidden question. When you cannot give its condition, set it to false and name the condition in "notBuilt". Set it to false for a CheckBox that is one of more answers to a question. Set it to false for each column of a TableControl, because SchemeServe refuses the quote when the table has no rows. Only a condition on another column of its table permits true for such a column.',
    source: { file: "build", section: "Requiredness and Conditional Follow-Ups" },
    core: "SchemeServe.QuoteApi/DAL/ValidationData.cs:110-113, :152-155, :673-737, BLL/InternalValidationServiceDataProcessor.cs:50-95, :395-421",
    calls: ["section"],
    prompt: "list",
    correction: 'Set "required" to false for each column of a TableControl, because SchemeServe refuses the quote when the table has no rows. Code sets it for each other question from the specification.',
  },
  {
    id: "conditional-question",
    text: "A question that depends on another answer shows only for that answer.",
    source: { file: "build", section: "Trigger Design" },
    core: "SchemeServe.QuestionSetsApi/BLL/QuestionSetSerializerService.cs:1270-1290, SchemeServe.QuoteApi/BLL/InternalValidationServiceDataProcessor.cs:183-280",
    calls: ["section"],
    prompt: "numbered",
    code: { kind: "refuse", where: "resolve in spec-conditions.ts, which keeps the question and gives the reason" },
  },
  {
    id: "reset-if-hidden",
    text: "A conditional question has Reset if hidden on. Core then sets it to its default value when it hides, and keeps the old answer when it has no default value.",
    source: { file: "build", section: "Default When the Specification Is Silent" },
    core: "SchemeServe.QuestionSetsApi/Models/QuestionSets/Question.cs:175, TableColumn.cs:29",
    calls: ["section"],
    code: { kind: "refuse", where: "withConditions in spec-conditions.ts" },
  },
  {
    id: "all-quote-types",
    text: "Each question shows for new business, adjustment, and renewal, unless the specification limits it.",
    source: { file: "build", section: "Journey Defaults" },
    calls: ["section"],
    prompt: "numbered",
  },
  {
    id: "no-prompt-option",
    text: 'Do not give a prompt such as "- Select -" as an option, also when the specification lists it. SchemeServe accepts each option as an answer.',
    source: { file: "core", section: "Version 19 Authoritative Page-Level Validator Structure (2026-08-11)" },
    core: "SchemeServe.QuoteApi/DAL/ValidationData.cs:353-380",
    calls: ["section"],
    prompt: "list",
    code: { kind: "note" },
  },
  {
    id: "no-calculated-value",
    text: 'Do not add a question for the premium, the tax, or the commission that SchemeServe calculates for this quote, also when the specification lists it. Name each one that you leave out in "notBuilt". When the person enters the value, such as the premium of last year, a target premium, or an agreed commission, add the question.',
    source: { file: "core", section: "Core Terminology" },
    calls: ["section"],
    prompt: "list",
    correction: 'Do not add a question for the premium, the tax, or the commission that SchemeServe calculates for this quote, also when the specification lists it. Give a reason for its fault. When the person enters the value, such as the premium of last year, a target premium, or an agreed commission, add the question.',
  },
  {
    id: "no-total-type",
    text: "Do not use the control type Total. It shows a value that SchemeServe calculates.",
    source: { file: "core", section: "AI Guardrail" },
    calls: ["section"],
    prompt: "list",
    code: { kind: "note" },
  },
] as const satisfies readonly SchemeServeRule[];

export type RuleId = (typeof SCHEMESERVE_RULES)[number]["id"];

// The rules of one call as text for the fixed part of its prompt. It is the same for each specification, so that cached
// input applies. The correction call builds a part of a section, so it gets the rules of a section.
export function promptRules(call: RuleCall | "correction"): string {
  const rules: readonly SchemeServeRule[] = SCHEMESERVE_RULES;
  const own = rules.filter((rule) => rule.prompt === "list" && rule.calls.includes(call === "correction" ? "section" : call));
  const texts = own.map(({ text, correction }) => (call === "correction" ? (correction ?? text) : text));
  return ["How a SchemeServe person builds a question set. When the specification asks for something else, the specification wins, unless the rule says that it does not. The numbered rules win over these rules, except where a numbered rule names an exception:", ...texts.map((text) => `- ${text}`)].join("\n");
}
