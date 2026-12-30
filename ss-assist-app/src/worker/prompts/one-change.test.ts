import { describe, expect, it } from "vitest";
import { validSet } from "../../../test/question-set-builder";
import { curatedContext } from "../../domain/change/context";
import { CHANGES_SCHEMA } from "../../domain/change/one-change-schema";
import { NOT_SCHEME_EDIT_REASONS, OPS, QUOTE_TYPE_FLAGS } from "../../domain/change/one-change";
import { ONE_CHANGE_OUTPUT_NAME, oneChangeFixedPart, oneChangeMessages } from "./one-change";

// The prompt of the scheme-edit task. E1 sends the same messages (eval/prompt.ts), and eval/prompt.test.ts checks the
// prompt hash of the E1 run (docs/model-results.md, "Choices").

const LOOKUPS = [
  { dataLookupId: 41, displayName: "Vehicle Makes" },
  { dataLookupId: 42, displayName: "Occupations" },
];

describe("oneChangeFixedPart", () => {
  it("names the output one_change, as the E1 runs did", () => {
    expect(ONE_CHANGE_OUTPUT_NAME).toBe("one_change");
  });

  it("states the task, the schema, each op, and the rules", () => {
    const fixed = oneChangeFixedPart();
    expect(fixed).toContain(JSON.stringify(CHANGES_SCHEMA));
    const rules = fixed.slice(fixed.indexOf("Rules:"));
    for (const op of OPS) expect(rules, op).toContain(`"${op}"`);
    for (const flag of QUOTE_TYPE_FLAGS) expect(rules, flag).toContain(flag);
  });
});

// Slice 2a Task 2: the set lists the columns of each multi-row question. The model must not give a column form name
// where an op asks for the form name of a question.
describe("the columns of a multi-row question", () => {
  it("says where the columns are, and that a column is not a question", () => {
    const task = oneChangeFixedPart().slice(0, oneChangeFixedPart().indexOf("The JSON schema of the reply:"));
    for (const word of ['"columns"', "TableControl", "MultiPage"]) expect(task, word).toContain(word);
    expect(task).toMatch(/a column is not a question/i);
  });

  it("sends the columns in the question set of the user message", () => {
    const [, user] = oneChangeMessages(curatedContext(validSet(), LOOKUPS, "Any request."), "Any request.");
    expect(user!.content).toContain('"columns":[{"formName":"Description"');
  });
});

// Slice 2a Task 3: the op update-column changes one field of one column.
describe("the rules for update-column", () => {
  const rules = () => oneChangeFixedPart().slice(oneChangeFixedPart().indexOf("Rules:"));

  it("tells the model to change a column with update-column, named by the question and the column form names", () => {
    expect(rules()).toMatch(/"update-column" changes one field of one column/);
    expect(rules()).toMatch(/"formName" is the formName of the TableControl or MultiPage question/);
    expect(rules()).toMatch(/"column" is the formName of the column/);
  });

  it("names the fields of a column change and what it cannot do", () => {
    for (const field of ["text", "helpText", "infoText", "required", "controlType"]) expect(rules(), field).toContain(field);
    expect(rules()).toMatch(/never change a column to a lookup type/i);
    expect(rules()).toMatch(/every match in the scope of the request, the columns included/i);
  });

  // Review R2 of Task 3.
  it("asks for a separate change for each column and each field, and names the types that each parent permits", () => {
    expect(rules()).toContain("Each update-column changes one field of one column. Give a separate change for each column and for each field.");
    expect(rules()).not.toContain("any listed type");
    expect(rules()).toMatch(/A column of a TableControl can change its control type only to one of: DatePicker, .*YesNoDropDown, DropDown\./);
    expect(rules()).toMatch(/A column of a MultiPage can change its control type only to one of: .*CheckBox, Radio/);
    // Slice 2a Task 4: no type that needs more than a type change.
    const rule30 = rules().split("\n").find((line) => line.startsWith("30. ")) ?? "";
    for (const type of ["DvlaLookup", "EmployersReferenceNumber", "Address", "ePostcode_Address_Lookup", "ApiCallback", "PostcodePerilsData"]) {
      expect(rule30).not.toMatch(new RegExp(`\\b${type}\\b`));
    }
  });

  // Slice 2a Task 5, review R1: a request for a type that the parent does not permit still gets its change, so that
  // Assist shows the blocking issue, as rules 23 and 26 do for an insurer.
  it("asks for the update-column with a type that the parent does not permit, so that Assist shows a blocking issue", () => {
    const rule30 = rules().split("\n").find((line) => line.startsWith("30. ")) ?? "";
    expect(rule30).toContain(
      'If the request asks for a column type that its parent does not permit, give "update-column" with that type. Assist then shows a blocking issue.',
    );
  });

  it("says what a Yes/No question or column is, and limits the matches to the scope of the request", () => {
    expect(rules()).toContain("A Yes/No question or column is a YesNo or YesNoDropDown, or a Radio or DropDown with exactly the options Yes and No.");
    expect(rules()).toMatch(/change every match in the scope of the request/);
  });

  it("keeps the line that a column is not a question", () => {
    expect(oneChangeFixedPart()).toMatch(/a column is not a question/i);
  });
});

// Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 23.
describe("the rules for changes in order", () => {
  const rules = () => oneChangeFixedPart().slice(oneChangeFixedPart().indexOf("Rules:"));

  it("asks for one change as the normal case, and for more than one only when the request asks for more than one", () => {
    expect(rules()).toMatch(/the list usually holds one change/i);
    expect(rules()).toMatch(/more than one change only when the request asks for more than one/i);
    expect(oneChangeFixedPart()).not.toMatch(/exactly one change/i);
  });

  it("asks for the changes in the order that they must apply, and lets a later change name what an earlier change adds", () => {
    expect(rules()).toMatch(/in the order that they must apply/i);
    expect(rules()).toMatch(/a later change can name a page or a question that an earlier change in the list adds/i);
  });

  it("keeps one op for each change", () => {
    expect(rules()).toMatch(/each change has one op/i);
  });
});

// Nic's decision of 2026-11-26, after the E1 run of Task 23.
describe("the rule for required on a new question", () => {
  it("makes a new question not required unless the request says that it must be answered", () => {
    const rules = oneChangeFixedPart().slice(oneChangeFixedPart().indexOf("Rules:"));
    expect(rules).toMatch(/a new question is not required/i);
    expect(rules).toMatch(/unless the request says that the question must be answered/i);
  });

  it("numbers the rules from 1 with no gap", () => {
    const numbers = [...oneChangeFixedPart().matchAll(/^(\d+)\. /gm)].map((match) => Number(match[1]));
    expect(numbers).toEqual(numbers.map((_n, index) => index + 1));
  });
});

// Synthetic insurers of the scheme. The valid fixture has the risk groups Main (no insurer) and Contents (insurer 5).
const INSURERS = {
  status: "loaded",
  list: [
    { insurerId: 5, name: "Harbour Mutual" },
    { insurerId: 7, name: "Northgate Insurance" },
  ],
} as const;

// Synthetic insurers of the account. They hold the insurers of the scheme and more. Plan Task 25.
const ACCOUNT = {
  status: "loaded",
  list: [
    { insurerId: 5, name: "Harbour Mutual" },
    { insurerId: 7, name: "Northgate Insurance" },
    { insurerId: 12, name: "Fernhill Casualty" },
  ],
} as const;

describe("oneChangeMessages", () => {
  it("puts the fixed part first as the system message, then the set, the risk groups, the insurers, the shortlist, and the request", () => {
    const request = "Add a vehicle make question after ShopName.";
    const context = curatedContext(validSet(), LOOKUPS, request, INSURERS, ACCOUNT);
    const messages = oneChangeMessages(context, request);
    expect(messages).toHaveLength(2);
    expect(messages[0]).toEqual({ role: "system", content: oneChangeFixedPart() });
    expect(messages[1]).toEqual({
      role: "user",
      content:
        `The question set:\n${JSON.stringify(context.pages)}\n\n` +
        `The risk groups, each with the name of its insurer (null when it has none or Assist cannot name it):\n` +
        `${JSON.stringify([{ name: "Main", insurer: null }, { name: "Contents", insurer: "Harbour Mutual" }])}\n\n` +
        `The insurers of the scheme:\n${JSON.stringify(["Harbour Mutual", "Northgate Insurance"])}\n\n` +
        `The insurers of the account, which Assist can add to the scheme:\n${JSON.stringify(["Harbour Mutual", "Northgate Insurance", "Fernhill Casualty"])}\n\n` +
        `The data lookups whose names share a word with the request:\n${JSON.stringify([{ id: "41", name: "Vehicle Makes" }])}\n\n` +
        `The request:\n${request}`,
    });
  });

  it("says that the insurers are not read, and sends no insurer id, when the list is not loaded", () => {
    const context = curatedContext(validSet(), [], "Set the insurer.", { status: "failed" });
    const user = oneChangeMessages(context, "Set the insurer.")[1]?.content ?? "";
    expect(user).toContain("The insurers of the scheme:\nThe insurer list is not loaded yet. Give the insurer name as the request gives it.\n\n");
    for (const key of ["insurerId", "defaultInsurer"]) expect(user).not.toContain(key);
  });

  it("says that the account insurers are not read, and sends no id, when the account list is not loaded", () => {
    const context = curatedContext(validSet(), [], "Add an insurer.", INSURERS, { status: "incomplete" });
    const user = oneChangeMessages(context, "Add an insurer.")[1]?.content ?? "";
    expect(user).toContain(
      "The insurers of the account, which Assist can add to the scheme:\nThe account insurer list is not loaded yet. Give the insurer name as the request gives it.\n\n",
    );
    expect(user).not.toContain("insurerId");
  });

  it("does not send the lookup counts to the model", () => {
    const context = curatedContext(validSet(), LOOKUPS, "Add a vehicle make question.");
    const user = oneChangeMessages(context, "Add a vehicle make question.")[1]?.content ?? "";
    expect(user).not.toContain('"sent"');
    expect(user).not.toContain('"total"');
  });

  it("keeps the same prefix for each request on one set, so cached input applies", () => {
    const context = curatedContext(validSet(), [], "x", INSURERS);
    const one = oneChangeMessages(context, "Request one.");
    const two = oneChangeMessages(context, "Request two.");
    expect(one[0]).toEqual(two[0]);
    const prefix = (content: string | undefined) => (content ?? "").slice(0, (content ?? "").lastIndexOf("Request"));
    expect(prefix(one[1]?.content)).toBe(prefix(two[1]?.content));
  });
});

// Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 15.
describe("the rules for the risk group insurer", () => {
  const rules = () => oneChangeFixedPart().slice(oneChangeFixedPart().indexOf("Rules:"));

  it("asks for the exact risk group name and the insurer name of the request, and never an insurer id", () => {
    expect(rules()).toContain('"risk-group.set-insurer"');
    expect(rules()).toMatch(/"riskGroup" is the exact name of a risk group in the list/);
    expect(rules()).toMatch(/"insurerName" is the name of the insurer as the request gives it/);
    expect(rules()).toMatch(/never give an insurer id/i);
  });

  it("makes a request to clear an insurer the op risk-group.clear-insurer, which Assist blocks", () => {
    expect(rules()).toMatch(/Assist cannot clear the insurer of a risk group/);
    expect(rules()).toMatch(/clear or remove the insurer of a risk group, give "risk-group\.clear-insurer" for that risk group/);
  });

  it("lets the model use only the listed risk group names", () => {
    expect(rules()).toMatch(/risk group names/);
  });
});

// Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 25.
describe("the rules for the add of an insurer to the scheme", () => {
  const rules = () => oneChangeFixedPart().slice(oneChangeFixedPart().indexOf("Rules:"));

  it("asks for scheme.add-insurer with the insurer name of the request, when the request asks to add an insurer to the scheme", () => {
    expect(rules()).toMatch(/"scheme\.add-insurer" adds one insurer of the account to the scheme/);
    expect(rules()).toMatch(/Assist cannot create an insurer/);
  });

  it("asks for an add and then a set as two changes in order, with the same insurer name", () => {
    expect(rules()).toMatch(/give two changes in this order: "scheme\.add-insurer", then "risk-group\.set-insurer" with the same insurer name/);
  });

  it("asks for an empty insurer name when the request names no insurer, for the set and for the add", () => {
    expect(rules()).toMatch(/names no insurer, give "risk-group\.set-insurer" or "scheme\.add-insurer" with "insurerName": ""/);
  });

  it("names the account insurers in the task", () => {
    expect(oneChangeFixedPart()).toMatch(/the insurers of the account/);
  });
});

// Task T3b: a typed request that is not a scheme edit, such as "Add a submission", gives the op "not-scheme-edit".
describe("the rule for a request that is not a scheme edit", () => {
  const rules = () => oneChangeFixedPart().slice(oneChangeFixedPart().indexOf("Rules:"));

  it("names the op and each reason of the closed list", () => {
    expect(rules()).toContain('"not-scheme-edit"');
    for (const reason of NOT_SCHEME_EDIT_REASONS) expect(rules(), reason).toContain(`"${reason}"`);
  });

  it("says that a broker submission request is not a scheme edit, and that the item is the only change", () => {
    expect(rules()).toMatch(/broker submission/i);
    expect(rules()).toMatch(/only change in the list/i);
  });
});

// Slice 2a Task 9: the record of the previous proposal on the same scheme. A follow-up request, such as "you missed the
// ones on page MP", refers to the previous request. The model proposes only the changes that are still missing.
describe("the previous proposal", () => {
  const rule = () => {
    const fixed = oneChangeFixedPart();
    return fixed.split("\n").find((line) => line.startsWith("32. ")) ?? "";
  };
  const PREVIOUS = {
    request: "Change all Yes/No to Text",
    changed: ["HasAlarm"],
    coverage: [
      { level: "question" as const, question: "HasAlarm", column: null, pageId: "Page1", covered: true },
      { level: "column" as const, question: "StockItems", column: "Description", pageId: "Page1", covered: false },
    ],
  };

  it("has a rule that says how to use the previous proposal for a follow-up request", () => {
    expect(rule()).toContain("previous proposal");
    expect(rule()).toContain('"you missed the ones on page');
    expect(rule()).toMatch(/refers to the previous request/);
    expect(rule()).toMatch(/only the missing changes/);
    expect(rule()).toMatch(/"covered": false/);
    expect(rule()).toMatch(/never repeat a change/);
  });

  // Review R3 of Task 9: the record must not bias a request that does not refer to it. The rule says that first, and
  // limits the follow-up part to a follow-up.
  it("says first that a request that does not refer to the previous proposal ignores the record", () => {
    const first = "If the request does not refer to the previous proposal, ignore the record and answer the request alone.";
    expect(rule()).toContain(first);
    expect(rule().indexOf(first)).toBeLessThan(rule().indexOf("you missed the ones on page"));
    expect(rule()).toMatch(/For such a follow-up, propose only the missing changes/);
  });

  // Review O3 of Task 9: a name in "changed" can still have a match that the previous plan did not cover, such as a
  // help text change to a Yes/No question that kept its type.
  it("lets a match with covered false take a change even when its name is in changed", () => {
    expect(rule()).toMatch(/A match with "covered": false can take a change even when its name is in "changed"\./);
  });

  it("keeps the rule for a JSON reply only as the last rule", () => {
    const lines = oneChangeFixedPart().split("\n").filter((line) => /^\d+\. /.test(line));
    expect(lines.at(-1)).toBe("35. Reply with the JSON object only. Do not add text before or after it.");
  });

  it("puts the previous proposal after the shortlist and before the request, and keeps the prefix of the set", () => {
    const request = "You missed the ones on page Page1.";
    const context = curatedContext(validSet(), LOOKUPS, request, INSURERS, ACCOUNT);
    const without = oneChangeMessages(context, request);
    const withPrevious = oneChangeMessages(context, request, PREVIOUS);
    expect(withPrevious[0]).toEqual(without[0]);
    const before = (without[1]?.content ?? "").slice(0, (without[1]?.content ?? "").lastIndexOf("The request:\n"));
    expect(withPrevious[1]?.content).toBe(
      `${before}The previous proposal on this scheme, as names only (rule 32):\n${JSON.stringify(PREVIOUS)}\n\nThe request:\n${request}`,
    );
  });
});

// Slice 15 Task 5: a request to change a system id gives change-system-id. Spec:
// docs/specs/doing/slice-15-system-id-change.md, "Operation". All names are synthetic.
describe("the rule for a system id change", () => {
  const rules = () => oneChangeFixedPart().slice(oneChangeFixedPart().indexOf("Rules:"));
  const rule = (n: number) => rules().split("\n").find((line) => line.startsWith(`${n}. `)) ?? "";

  it("tells the model to give change-system-id, never duplicate and never not-scheme-edit", () => {
    expect(rule(33)).toMatch(/^33\. "change-system-id" changes the system id of one question or one column\./);
    expect(rule(33)).toMatch(/never give "duplicate" or "not-scheme-edit"/i);
  });

  it("says that the new name of a column is the new formName of the column only", () => {
    expect(rule(33)).toMatch(/"column" is the formName of the column/);
    expect(rule(33)).toMatch(/"newName" is the new formName of the column only, with no question part/);
  });

  it("keeps a system id request out of the rule for a request that is not a scheme edit", () => {
    expect(rule(28)).toMatch(/A request to change a system id is a change to the question set\. Give "change-system-id" \(rule 33\)\./);
  });

  it("tells the model not to give the changes of the list again", () => {
    expect(rule(34)).toMatch(/system id changes that code reads from a list in the request/);
    expect(rule(34)).toMatch(/Do not give a listed change again/);
  });

  // The Task 5 review: rule 28 and rule 34 must not conflict when the other words are not a scheme edit.
  it("says that rule 28 wins when the other words are not a scheme edit", () => {
    expect(rule(34)).toMatch(/If the other words are not a change to the question set, the risk groups, or the insurers, give only one "not-scheme-edit" change \(rule 28\)\. Code keeps the listed changes\./);
  });

  it("names the questions and columns of a later change in rule 33, for each request with a system id change", () => {
    expect(rule(33)).toMatch(/In each other change of the same request, name each question and column by the formName that the question set gives it now, which is the old name\./);
    expect(rule(34)).not.toMatch(/Name each question and column/);
  });

  it("says that rule 5 does not apply to the new names of a swap, and that the checks decide", () => {
    expect(rule(33)).toMatch(/Rule 5 does not apply to "newName" when the request changes two or more system ids, for example a swap of two names\. The checks on the set after all the changes decide\./);
  });
});

describe("the system id changes of the list in the user message", () => {
  const LIST = [
    { op: "change-system-id" as const, formName: "ShopName", newName: "StoreName" },
    { op: "change-system-id" as const, formName: "StockItems", column: "Value", newName: "Amount" },
  ];

  it("puts the changes of the list after the shortlist and before the request, and keeps the prefix of the set", () => {
    const request = "Make the shop type optional.";
    const context = curatedContext(validSet(), LOOKUPS, request, INSURERS, ACCOUNT);
    const without = oneChangeMessages(context, request);
    const withList = oneChangeMessages(context, request, undefined, LIST);
    expect(withList[0]).toEqual(without[0]);
    const before = (without[1]?.content ?? "").slice(0, (without[1]?.content ?? "").lastIndexOf("The request:\n"));
    expect(withList[1]?.content).toBe(`${before}The system id changes that code reads from the list in the request (rule 34):\n${JSON.stringify(LIST)}\n\nThe request:\n${request}`);
  });

  it("gives the same user message as before for an empty list", () => {
    const request = "Make the shop type optional.";
    const context = curatedContext(validSet(), LOOKUPS, request, INSURERS, ACCOUNT);
    expect(oneChangeMessages(context, request, undefined, [])).toEqual(oneChangeMessages(context, request));
  });
});

describe("the question that the person answered (slice 13 Task 16)", () => {
  it("has its rules beside it, so a request with no question keeps the same messages", () => {
    const context = curatedContext(validSet(), LOOKUPS, "1");
    const without = oneChangeMessages(context, "1");
    const withQuestion = oneChangeMessages(context, "1", undefined, undefined, "Which page?");
    expect(withQuestion[0]).toEqual(without[0]);
    expect(JSON.stringify(without)).not.toContain("question of Assist");
    expect(withQuestion[1]?.content).toMatch(/Take from it only what the person chose[\s\S]*"Which page\?"\n\nThe request:\n1$/);
  });
});
