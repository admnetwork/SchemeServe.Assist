import { describe, expect, it } from "vitest";
import { page, q, rule, setOf, show, yesNo } from "../../../test/property-owners-set";
import { ENVIRONMENTS } from "../environments";
import { validateProposal } from "../validate-proposal";
import type { DraftAnswer, QuoteAnswer } from "./quote-answers";
import { buildQuoteProposal, draftAnswersSent, inPlayDraft, quoteRequestOf, type NewBusinessInput } from "./quote-proposal";

// The new business proposal of slice 5 Task 14. Synthetic data only. No value comes from inputs/.

const SESSION = { environment: "dev", accountId: 7 } as const;

function draftOf(entries: [string, string, DraftAnswer["source"]][]): Map<string, DraftAnswer> {
  return new Map(entries.map(([name, value, source]) => [name, { value, source }]));
}

function input(change: Partial<NewBusinessInput> = {}): NewBusinessInput {
  const body: QuoteAnswer[] = [
    { questionName: "Start_Date", value: "2026-11-27" },
    { questionName: "BrokerName", value: "Synthetic Default Broker" },
    { questionName: "PolicyholderType", value: "Company" },
    { questionName: "RolloverYN", value: "No" },
  ];
  return {
    schemeId: 55,
    initialise: [
      { questionName: "Start_Date", value: "Today" },
      { questionName: "PolicyholderType", value: "- Select -" },
      { questionName: "RolloverYN", value: "" },
      { questionName: "BrokerName", value: "Synthetic Default Broker" },
    ],
    body,
    draft: draftOf([
      ["PolicyholderType", "Company", "fact"],
      ["RolloverYN", "No", "person"],
    ]),
    cover: {},
    checkedAt: "2026-11-27T10:00:00.000Z",
    openDecisions: 0,
    ...change,
  };
}

describe("buildQuoteProposal", () => {
  it("gives one quote.create step on the session's environment, with no issue", () => {
    const proposal = buildQuoteProposal(input(), SESSION);
    expect(validateProposal(proposal)).toEqual([]);
    expect(proposal.environment).toBe("dev");
    expect(proposal.accountId).toBe("7");
    expect(proposal.change.steps).toHaveLength(1);
    const [step] = proposal.change.steps;
    expect(step!.operation).toBe("quote.create");
    expect(step!.destination).toEqual({ environment: "dev", base: ENVIRONMENTS.dev.base, accountId: "7" });
    expect(step!.included).toBe(true);
  });

  it("takes before from the default and after from the draft, for each draft answer only", () => {
    const [step] = buildQuoteProposal(input(), SESSION).change.steps;
    // A placeholder default is marked, and an answer with no default says so.
    expect(step!.before).toEqual({
      answers: {
        PolicyholderType: { value: "- Select -", kind: "placeholder" },
        RolloverYN: { value: null, kind: "none" },
      },
    });
    expect(step!.after).toMatchObject({
      answers: {
        PolicyholderType: { value: "Company", source: "fact" },
        RolloverYN: { value: "No", source: "person" },
      },
      answerCount: 4,
    });
  });

  it("marks a date token default as a token", () => {
    const [step] = buildQuoteProposal(input({ draft: draftOf([["Start_Date", "2026-12-08", "person"]]) }), SESSION).change.steps;
    expect((step!.before as { answers: Record<string, unknown> }).answers.Start_Date).toEqual({ value: "Today", kind: "token" });
  });

  it("blocks Confirm while a decision is open", () => {
    const proposal = buildQuoteProposal(input({ openDecisions: 2 }), SESSION);
    const issues = validateProposal(proposal);
    expect(issues.some((issue) => issue.blocking && issue.id === "quote:open-decisions")).toBe(true);
  });

  it("gives no step on live", () => {
    const proposal = buildQuoteProposal(input(), { environment: "live", accountId: 7 });
    expect(proposal.change.steps).toEqual([]);
  });

  it("gives a new id when the body, the picks, or the cover change, and the same id for the same input", () => {
    const id = buildQuoteProposal(input(), SESSION).id;
    expect(buildQuoteProposal(input(), SESSION).id).toBe(id);
    expect(buildQuoteProposal(input({ clientId: 700001 }), SESSION).id).not.toBe(id);
    expect(buildQuoteProposal(input({ agentId: 600001 }), SESSION).id).not.toBe(id);
    expect(buildQuoteProposal(input({ cover: { inceptionDate: "2026-12-08" } }), SESSION).id).not.toBe(id);
    expect(buildQuoteProposal(input({ body: input().body.slice(1) }), SESSION).id).not.toBe(id);
  });
});

describe("quoteRequestOf", () => {
  it("holds the scheme id and the body, and clientId and agentId only after a pick", () => {
    expect(quoteRequestOf(input())).toEqual({ schemeId: 55, answers: input().body });
    expect(quoteRequestOf(input({ clientId: 700001 }))).toEqual({ schemeId: 55, answers: input().body, clientId: 700001 });
    expect(quoteRequestOf(input({ agentId: 600001 }))).toEqual({ schemeId: 55, answers: input().body, agentId: 600001 });
  });

  it("puts a cover date that no question asks in the request field", () => {
    const request = quoteRequestOf(input({ cover: { inceptionDate: "2026-12-08", expiryDate: "2027-12-07" } }));
    expect(request).toEqual({ schemeId: 55, answers: input().body, inceptionDate: "2026-12-08", expiryDate: "2027-12-07" });
  });
});

describe("draftAnswersSent", () => {
  it("gives the body answers of the draft names only, with no regard to case or row form", () => {
    const body: QuoteAnswer[] = [
      { questionName: "BrokerName", value: "Synthetic Default Broker" },
      { questionName: "PolicyholderType", value: "Company" },
      { questionName: "MP_Type_Row#0", value: "Flat" },
    ];
    const draft = draftOf([
      ["policyholdertype", "Company", "person"],
      ["MP_Type_Row0", "Flat", "fact"],
    ]);
    expect(draftAnswersSent(body, draft)).toEqual([
      { questionName: "PolicyholderType", value: "Company" },
      { questionName: "MP_Type_Row#0", value: "Flat" },
    ]);
  });
});

describe("inPlayDraft", () => {
  // RolloverDetail shows when RolloverYN is Yes. Contact is a composite name.
  const set = setOf([
    page(
      "Page1",
      [
        q("RolloverYN", "Radio", { required: true, options: yesNo() }),
        q("RolloverDetail", "TextArea", { required: true }),
        q("Contact", "Standard.ContactName"),
      ],
      [show("RolloverDetail", rule("RolloverYN", "EQUAL", "String", "Yes"))],
    ),
  ]);

  it("removes an answer whose question left play, and keeps the others", () => {
    const draft = draftOf([
      ["RolloverYN", "No", "person"],
      ["RolloverDetail", "Synthetic detail", "person"],
      ["Contact_Surname", "Synthetic", "fact"],
      ["NotInTheSet", "x", "person"],
    ]);
    const kept = inPlayDraft(set, {}, draft, "FirstPremium");
    expect([...kept.keys()]).toEqual(["RolloverYN", "Contact_Surname", "NotInTheSet"]);
  });

  it("keeps the answer while its question is in play", () => {
    const draft = draftOf([
      ["RolloverYN", "Yes", "person"],
      ["RolloverDetail", "Synthetic detail", "person"],
    ]);
    expect([...inPlayDraft(set, {}, draft, "FirstPremium").keys()]).toEqual(["RolloverYN", "RolloverDetail"]);
  });

  it("reads a draft answer over a default whose name differs only in case", () => {
    const draft = draftOf([
      ["rolloveryn", "Yes", "person"],
      ["RolloverDetail", "Synthetic detail", "person"],
    ]);
    expect([...inPlayDraft(set, { RolloverYN: "No" }, draft, "FirstPremium").keys()]).toEqual(["rolloveryn", "RolloverDetail"]);
  });

  it("reads a default as an answer for the triggers", () => {
    const draft = draftOf([["RolloverDetail", "Synthetic detail", "person"]]);
    expect([...inPlayDraft(set, { RolloverYN: "Yes" }, draft, "FirstPremium").keys()]).toEqual(["RolloverDetail"]);
    expect([...inPlayDraft(set, { RolloverYN: "No" }, draft, "FirstPremium").keys()]).toEqual([]);
  });
});
