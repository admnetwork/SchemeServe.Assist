import { describe, expect, it } from "vitest";
import type { RuleAction } from "../rules/types";
import { actionKind, actionParameters, isEmailAction, sendsEvenIfReferred } from "./actions";

// Synthetic actions. No value comes from inputs/.
function action(type: string | null, parameters: Record<string, string | null> = {}): RuleAction {
  return {
    actionId: 1,
    actionTypeId: 1,
    actionTypeName: type,
    parameters: Object.entries(parameters).map(([name, value], index) => ({ parameterValueId: index + 1, name, value })),
  };
}

describe("actionKind", () => {
  it.each([
    ["Set Answer", "answer"],
    ["Refer", "refer"],
    ["Decline", "decline"],
    ["Include Endorsement", "endorsement-add"],
    ["Remove Endorsement", "endorsement-remove"],
    ["Set Cover", "cover"],
    ["Set Fee", "fee"],
    ["Set Rate", "rate"],
    ["Set Excess", "excess"],
    ["Set Risk Group Commission", "commission"],
    ["Set Risk Group Insurer Commission", "commission"],
    ["Generate Document", "document"],
    ["Generate document and send to client and agent", "document"],
    ["Send Email", "email"],
    ["Send Email (Even if Referred)", "email"],
    ["Send Email Template", "email"],
    ["Send Email Template (Even if Referred)", "email"],
    ["Send Welcome Email (username and password)", "email"],
    ["Add Policy Tag", "other"],
    ["Set Answer from Lookup Next and Delete", "other"],
    [null, "other"],
  ] as const)("reads %s as %s", (type, kind) => {
    expect(actionKind(action(type))).toBe(kind);
  });
});

describe("email actions", () => {
  it("finds an email action and the (Even if Referred) types", () => {
    expect(isEmailAction(action("Send Email"))).toBe(true);
    expect(isEmailAction(action("Generate document and send to client"))).toBe(false);
    expect(sendsEvenIfReferred(action("Send Email"))).toBe(false);
    expect(sendsEvenIfReferred(action("Send Email (Even if Referred)"))).toBe(true);
    expect(sendsEvenIfReferred(action("Send Email Template (Even if Referred)"))).toBe(true);
  });
});

describe("actionParameters", () => {
  it("keeps the parameters with a value, from the record, and leaves out empty ones", () => {
    expect(actionParameters(action("Refer", { Reason: "Synthetic reason", AuthLevel: "2", Fee: "", QuestionName: null }))).toEqual([
      { name: "Reason", value: "Synthetic reason" },
      { name: "AuthLevel", value: "2" },
    ]);
  });

  it("keeps an empty SendEmail of a document, because the engine then sends no email", () => {
    expect(actionParameters(action("Generate document and send to agent", { DocumentName: "A", SendEmail: "", Visible: "" }))).toEqual([
      { name: "DocumentName", value: "A" },
      { name: "SendEmail", value: "" },
    ]);
    expect(actionParameters(action("Generate Document", { DocumentName: "A", SendEmail: null }))).toEqual([{ name: "DocumentName", value: "A" }]);
    expect(actionParameters(action("Refer", { SendEmail: "" }))).toEqual([]);
  });
});
