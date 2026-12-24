import { describe, expect, it } from "vitest";
import { col, hide, page, q, rule, setOf, show, yesNo } from "../../../test/property-owners-set";
import { ENVIRONMENTS } from "../environments";
import { validateProposal } from "../validate-proposal";
import type { DraftAnswer, QuoteAnswer } from "./quote-answers";
import { PROPOSED_CLIENT_TEXT, proposedClient } from "./proposed-client";
import type { AdjustmentChange } from "./adjustment-delta";
import {
  adjustmentRequestOf,
  backDate,
  buildAdjustmentProposal,
  buildQuoteProposal,
  buildRenewalProposal,
  draftAnswersSent,
  inPlayDraft,
  quoteRequestOf,
  type AdjustmentInput,
  type NewBusinessInput,
} from "./quote-proposal";

// The new business proposal of slice 5 Task 14. Synthetic data only. No value comes from inputs/.

const SESSION = { environment: "dev", accountId: 7, readOnly: false } as const;
// The two sessions on live: a cookie session can write, and the own login is read-only (session.ts, openSession).
const LIVE_COOKIE = { environment: "live", accountId: 7, readOnly: false } as const;
const LIVE_OWN = { environment: "live", accountId: 7, readOnly: true } as const;
const LIVE_DESTINATION = { environment: "live", base: "https://api.schemeserve.com", accountId: "7" };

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
    expect(validateProposal(proposal, { readOnly: false })).toEqual([]);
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
    const issues = validateProposal(proposal, { readOnly: false });
    expect(issues.some((issue) => issue.blocking && issue.id === "quote:open-decisions")).toBe(true);
  });

  // Task 9n, sub-task 4 (Nic, 2026-11-29): every fact is resolved before Confirm. A fact with an issue, or a fact that
  // no question takes, stays open until the person resolves it.
  it("blocks Confirm while a fact is open, and not with no open fact", () => {
    const issues = validateProposal(buildQuoteProposal(input({ openFacts: 3 }), SESSION), { readOnly: false });
    const open = issues.find((issue) => issue.id === "quote:open-facts");
    expect(open).toMatchObject({ blocking: true, title: "Resolve each open fact before Confirm" });
    expect(open!.reason).toBe("3 facts are open. Each fact with an issue, and each fact that no question takes, needs your resolution.");
    expect(validateProposal(buildQuoteProposal(input({ openFacts: 0 }), SESSION), { readOnly: false }).some((issue) => issue.id === "quote:open-facts")).toBe(false);
    expect(validateProposal(buildQuoteProposal(input(), SESSION), { readOnly: false }).some((issue) => issue.id === "quote:open-facts")).toBe(false);
  });

  // Slice 5 Task 22: an issue of a quote request blocks Confirm until the person leaves it out.
  it("blocks Confirm while an issue of a quote request is open, and not with no open issue", () => {
    const issues = validateProposal(buildQuoteProposal(input({ openRequestIssues: 2 }), SESSION), { readOnly: false });
    expect(issues.find((issue) => issue.id === "quote:request-issues")).toMatchObject({
      blocking: true,
      title: "Leave out each issue of the quote request before Confirm",
      reason: "2 issues of the quote request are open.",
    });
    expect(validateProposal(buildQuoteProposal(input({ openRequestIssues: 0 }), SESSION), { readOnly: false }).some((issue) => issue.id === "quote:request-issues")).toBe(false);
    expect(validateProposal(buildQuoteProposal(input(), SESSION), { readOnly: false }).some((issue) => issue.id === "quote:request-issues")).toBe(false);
  });

  // Slice 13 Task 44.
  it("blocks an answer that can hold a made-up value of a clean copy, and names its question", () => {
    const of = (madeUpAnswers: string[]) => validateProposal(buildQuoteProposal(input({ madeUpAnswers }), SESSION), { readOnly: false }).filter(({ id }) => id === "quote:made-up");
    expect(of(["Area"])).toMatchObject([{ blocking: true, reason: "A made-up value of the clean copy can be in the answer to: Area." }]);
    expect(of([])).toEqual([]);
  });

  it("gives the step on live when the session can write", () => {
    const proposal = buildQuoteProposal(input(), LIVE_COOKIE);
    expect(proposal.change.steps).toMatchObject([{ operation: "quote.create", destination: LIVE_DESTINATION }]);
    expect(proposal.action.issues.map((issue) => issue.id)).not.toContain("quote:live");
  });

  it("gives no step in a read-only session on live", () => {
    const proposal = buildQuoteProposal(input(), LIVE_OWN);
    expect(proposal.change.steps).toEqual([]);
    expect(proposal.action.issues.map((issue) => issue.id)).toContain("quote:live");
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

  const multiRow = (type: "MultiPage" | "TableControl") =>
    setOf([
      page("Page1", [q("T", type, { columns: [col("C", "Radio", { options: yesNo() })] }), q("D", "Text", { required: true })], [hide("D", rule("T_C", "NOT_EQUAL", "String", "Yes"))]),
    ]);

  it("keeps the answer of the person when the one row of a multi-page does not match the Hide trigger", () => {
    const draft = draftOf([
      ["T_C_Row#0", "Yes", "person"],
      ["D", "Synthetic detail", "person"],
    ]);
    expect([...inPlayDraft(multiRow("MultiPage"), {}, draft, "FirstPremium").keys()]).toEqual(["T_C_Row#0", "D"]);
  });

  it("keeps the cells of row 0 of a table, with one row and with two rows", () => {
    const one = draftOf([["T_C_Row#0", "Yes", "person"]]);
    expect([...inPlayDraft(multiRow("TableControl"), {}, one, "FirstPremium").keys()]).toEqual(["T_C_Row#0"]);
    const two = draftOf([
      ["T_C_Row#0", "Yes", "person"],
      ["T_C_Row#1", "Yes", "person"],
    ]);
    expect([...inPlayDraft(multiRow("TableControl"), {}, two, "FirstPremium").keys()]).toEqual(["T_C_Row#0", "T_C_Row#1"]);
  });
});

describe("inPlayDraft, a column that the quote type does not show (VD:123-136)", () => {
  const set = setOf([
    page(
      "Page1",
      [q("Gate", "Radio", { options: yesNo() }), q("T", "MultiPage", { columns: [col("G", "Text", { showOnMtaQuote: false }), col("A", "Address", { showOnMtaQuote: false }), col("K", "Text")] })],
      [show("T", rule("Gate", "EQUAL", "String", "Yes"))],
    ),
  ]);
  const cells: [string, string, DraftAnswer["source"]][] = [
    ["T_G_Row#1", "Synthetic", "request"],
    ["T_A_Postcode_Row#1", "AB1 2CD", "request"],
    ["T_K_Row#1", "Synthetic", "request"],
  ];

  it("keeps its answer while the table is in play", () => {
    const draft = draftOf([["Gate", "Yes", "person"], ...cells]);
    expect([...inPlayDraft(set, {}, draft, "Adjustment").keys()]).toEqual(["Gate", "T_G_Row#1", "T_A_Postcode_Row#1", "T_K_Row#1"]);
  });

  it("removes its answer with the table, because the answer adds a row to the table (CRCS:1257-1310)", () => {
    const draft = draftOf([["Gate", "No", "person"], ...cells]);
    expect([...inPlayDraft(set, {}, draft, "Adjustment").keys()]).toEqual(["Gate"]);
  });
});

// Slice 5 Task 15: step 2 attaches the submission to the new case record.
describe("the attach step", () => {
  const ATTACH = { fileName: "synthetic-submission.md", bytes: 2048, visibleToAgentsAndClients: true };

  it("gives step 2, which depends on step 1, with the file name, the size, and the visibility as after", () => {
    const proposal = buildQuoteProposal(input({ attach: ATTACH }), SESSION);
    expect(validateProposal(proposal, { readOnly: false })).toEqual([]);
    expect(proposal.change.steps).toHaveLength(2);
    const step = proposal.change.steps[1]!;
    expect(step.n).toBe(2);
    expect(step.operation).toBe("case.attach-file");
    expect(step.dependsOn).toEqual([1]);
    expect(step.included).toBe(true);
    expect(step.destination).toEqual({ environment: "dev", base: ENVIRONMENTS.dev.base, accountId: "7" });
    // A new document: no file is on the new case before.
    expect(step.before).toBeNull();
    expect(step.after).toEqual({ fileName: "synthetic-submission.md", bytes: 2048, visibleToAgentsAndClients: true });
  });

  it("does not change step 1", () => {
    const without = buildQuoteProposal(input(), SESSION).change.steps[0];
    const withAttach = buildQuoteProposal(input({ attach: ATTACH }), SESSION).change.steps[0];
    expect(withAttach).toEqual(without);
    expect(quoteRequestOf(input({ attach: ATTACH }))).toEqual(quoteRequestOf(input()));
  });

  it("gives a new id when the visibility changes", () => {
    const id = buildQuoteProposal(input({ attach: ATTACH }), SESSION).id;
    expect(buildQuoteProposal(input({ attach: { ...ATTACH, visibleToAgentsAndClients: false } }), SESSION).id).not.toBe(id);
  });

  it("gives both steps on live when the session can write", () => {
    const steps = buildQuoteProposal(input({ attach: ATTACH }), LIVE_COOKIE).change.steps;
    expect(steps).toMatchObject([
      { operation: "quote.create", destination: LIVE_DESTINATION },
      { operation: "case.attach-file", destination: LIVE_DESTINATION },
    ]);
  });

  it("gives no step in a read-only session on live", () => {
    expect(buildQuoteProposal(input({ attach: ATTACH }), LIVE_OWN).change.steps).toEqual([]);
  });
});

// Slice 5 Task 16: the adjustment proposal. Step 1 makes the adjustment on the open case. Before comes from the record of
// the case, and only the answers that change show.
describe("buildAdjustmentProposal", () => {
  const CHANGES: AdjustmentChange[] = [
    { questionName: "FlatCount", before: "12", after: "14", source: "fact" },
    { questionName: "MP_BuildingSI_Row#0", before: "2400000", after: "2650000", source: "fact" },
  ];

  function adjustment(change: Partial<AdjustmentInput> = {}): AdjustmentInput {
    return {
      caseId: 910001,
      caseRecordId: 920001,
      changes: CHANGES,
      effectiveDate: "2026-12-01",
      checkedAt: "2026-11-27T10:00:00.000Z",
      openDecisions: 0,
      ...change,
    };
  }

  it("gives one quote.adjust step on the case, with no issue", () => {
    const proposal = buildAdjustmentProposal(adjustment(), SESSION);
    expect(validateProposal(proposal, { readOnly: false })).toEqual([]);
    expect(proposal.change.steps).toHaveLength(1);
    const [step] = proposal.change.steps;
    expect(step!.operation).toBe("quote.adjust");
    expect(step!.target).toBe("case 910001");
    expect(step!.destination).toEqual({ environment: "dev", base: ENVIRONMENTS.dev.base, accountId: "7" });
  });

  it("takes before from the record and after from the draft, for the changed answers only", () => {
    const [step] = buildAdjustmentProposal(adjustment(), SESSION).change.steps;
    expect(step!.before).toEqual({
      caseRecordId: 920001,
      answers: { FlatCount: { value: "12" }, "MP_BuildingSI_Row#0": { value: "2400000" } },
    });
    expect(step!.after).toEqual({
      answers: { FlatCount: { value: "14", source: "fact" }, "MP_BuildingSI_Row#0": { value: "2650000", source: "fact" } },
      changeCount: 2,
      inceptionDate: "2026-12-01",
    });
  });

  it("puts no effective date in after when there is none", () => {
    const [step] = buildAdjustmentProposal(adjustment({ effectiveDate: "" }), SESSION).change.steps;
    expect(step!.after).not.toHaveProperty("inceptionDate");
  });

  it("blocks Confirm when no answer changes", () => {
    const issues = validateProposal(buildAdjustmentProposal(adjustment({ changes: [] }), SESSION), { readOnly: false });
    expect(issues.some((issue) => issue.blocking && issue.id === "adjust:no-change")).toBe(true);
  });

  it("blocks Confirm for an effective date that is not a real date", () => {
    const issues = validateProposal(buildAdjustmentProposal(adjustment({ effectiveDate: "2026-02-30" }), SESSION), { readOnly: false });
    expect(issues.some((issue) => issue.blocking && issue.id === "adjust:bad-date")).toBe(true);
  });

  // Core refuses a request date that differs from the answer of the inception date question
  // (QA/BLL/CaseRecordCreationService.cs:512-519).
  it("blocks Confirm when a change of the inception date question differs from the effective date", () => {
    const changes = [...CHANGES, { questionName: "Start_Date", before: "2026-10-01", after: "2026-12-05", source: "fact" as const }];
    const blocked = validateProposal(buildAdjustmentProposal(adjustment({ changes, inceptionQuestions: ["start_date"] }), SESSION), { readOnly: false });
    expect(blocked.some((issue) => issue.blocking && issue.id === "adjust:inception-date")).toBe(true);
    const same = adjustment({ changes, inceptionQuestions: ["Start_Date"], effectiveDate: "2026-12-05" });
    expect(validateProposal(buildAdjustmentProposal(same, SESSION), { readOnly: false })).toEqual([]);
  });

  it("blocks Confirm while a decision is open", () => {
    const issues = validateProposal(buildAdjustmentProposal(adjustment({ openDecisions: 1 }), SESSION), { readOnly: false });
    expect(issues.some((issue) => issue.blocking && issue.id === "quote:open-decisions")).toBe(true);
  });

  it("blocks Confirm while a fact is open (Task 9n)", () => {
    const issues = validateProposal(buildAdjustmentProposal(adjustment({ openFacts: 1 }), SESSION), { readOnly: false });
    expect(issues.find((issue) => issue.id === "quote:open-facts")).toMatchObject({ blocking: true, reason: expect.stringMatching(/^1 fact is open\./) });
  });

  it("gives the step on live when the session can write", () => {
    const proposal = buildAdjustmentProposal(adjustment(), LIVE_COOKIE);
    expect(proposal.change.steps[0]).toMatchObject({ operation: "quote.adjust", destination: LIVE_DESTINATION });
    expect(proposal.action.issues.map((issue) => issue.id)).not.toContain("quote:live");
  });

  it("gives no step in a read-only session on live", () => {
    const proposal = buildAdjustmentProposal(adjustment(), LIVE_OWN);
    expect(proposal.change.steps).toEqual([]);
    expect(proposal.action.issues.map((issue) => issue.id)).toContain("quote:live");
  });

  it("gives a new id when the changes or the effective date change", () => {
    const id = buildAdjustmentProposal(adjustment(), SESSION).id;
    expect(buildAdjustmentProposal(adjustment(), SESSION).id).toBe(id);
    expect(buildAdjustmentProposal(adjustment({ effectiveDate: "2026-12-02" }), SESSION).id).not.toBe(id);
    expect(buildAdjustmentProposal(adjustment({ changes: CHANGES.slice(1) }), SESSION).id).not.toBe(id);
  });

  it("gives the attach as step 2, which depends on step 1", () => {
    const attach = { fileName: "synthetic-change.md", bytes: 900, visibleToAgentsAndClients: true };
    const proposal = buildAdjustmentProposal(adjustment({ attach }), SESSION);
    expect(validateProposal(proposal, { readOnly: false })).toEqual([]);
    const step = proposal.change.steps[1]!;
    expect(step.operation).toBe("case.attach-file");
    expect(step.dependsOn).toEqual([1]);
    expect(step.after).toEqual(attach);
  });
});

describe("buildRenewalProposal: open facts (Task 9n)", () => {
  it("blocks Confirm while a fact is open", () => {
    const base = { caseId: 910001, caseRecordId: 920001, changes: [], checkedAt: "2026-11-27T10:00:00.000Z", openDecisions: 0 };
    const issues = validateProposal(buildRenewalProposal({ ...base, openFacts: 2 }, SESSION), { readOnly: false });
    expect(issues.find((issue) => issue.id === "quote:open-facts")).toMatchObject({ blocking: true, reason: expect.stringMatching(/^2 facts are open\./) });
    expect(validateProposal(buildRenewalProposal(base, SESSION), { readOnly: false }).some((issue) => issue.id === "quote:open-facts")).toBe(false);
  });
});

describe("buildRenewalProposal on live", () => {
  const changes: AdjustmentChange[] = [{ questionName: "FlatCount", before: "12", after: "14", source: "fact" }];
  const renewal = { caseId: 910001, caseRecordId: 920001, changes, checkedAt: "2026-11-27T10:00:00.000Z", openDecisions: 0 };

  it("gives the step when the session can write", () => {
    const proposal = buildRenewalProposal(renewal, LIVE_COOKIE);
    expect(proposal.change.steps).toMatchObject([{ operation: "quote.renew", destination: LIVE_DESTINATION }]);
    expect(proposal.action.issues.map((issue) => issue.id)).not.toContain("quote:live");
  });

  it("gives no step in a read-only session", () => {
    const proposal = buildRenewalProposal(renewal, LIVE_OWN);
    expect(proposal.change.steps).toEqual([]);
    expect(proposal.action.issues.map((issue) => issue.id)).toContain("quote:live");
  });
});

// Quote request plan Task 25: an open issue of a quote request blocks Confirm on an adjustment and on a renewal.
describe("the issues of a quote request on an adjustment or a renewal", () => {
  const base = { caseId: 910001, caseRecordId: 920001, checkedAt: "2026-11-27T10:00:00.000Z", openDecisions: 0 };
  const changes: AdjustmentChange[] = [{ questionName: "FlatCount", before: "12", after: "14", source: "request" }];

  it("blocks Confirm while an issue is open", () => {
    const adjust = validateProposal(buildAdjustmentProposal({ ...base, changes, effectiveDate: "", openRequestIssues: 1 }, SESSION), { readOnly: false });
    expect(adjust.find((issue) => issue.id === "quote:request-issues")).toMatchObject({ blocking: true });
    const renew = validateProposal(buildRenewalProposal({ ...base, changes, openRequestIssues: 2 }, SESSION), { readOnly: false });
    expect(renew.find((issue) => issue.id === "quote:request-issues")).toMatchObject({ blocking: true });
    expect(validateProposal(buildRenewalProposal({ ...base, changes, openRequestIssues: 0 }, SESSION), { readOnly: false })).toEqual([]);
  });

  it("sends the expiry date of an adjustment request and shows it in after", () => {
    const input = { ...base, changes, effectiveDate: "2026-12-01", expiryDate: "2027-09-30" };
    expect(adjustmentRequestOf(input)).toEqual({ caseId: 910001, answers: [{ questionName: "FlatCount", value: "14" }], inceptionDate: "2026-12-01", expiryDate: "2027-09-30" });
    const [step] = buildAdjustmentProposal(input, SESSION).change.steps;
    expect(step!.after).toMatchObject({ inceptionDate: "2026-12-01", expiryDate: "2027-09-30" });
    expect(buildAdjustmentProposal(input, SESSION).id).not.toBe(buildAdjustmentProposal({ ...input, expiryDate: undefined }, SESSION).id);
  });
});

describe("adjustmentRequestOf", () => {
  it("holds the case id and the changes, and the effective date only when given", () => {
    const changes: AdjustmentChange[] = [{ questionName: "FlatCount", before: "12", after: "14", source: "fact" }];
    const base = { caseId: 910001, caseRecordId: 920001, changes, checkedAt: "x", openDecisions: 0 };
    expect(adjustmentRequestOf({ ...base, effectiveDate: "" })).toEqual({ caseId: 910001, answers: [{ questionName: "FlatCount", value: "14" }] });
    expect(adjustmentRequestOf({ ...base, effectiveDate: "2026-12-01" })).toEqual({
      caseId: 910001,
      answers: [{ questionName: "FlatCount", value: "14" }],
      inceptionDate: "2026-12-01",
    });
  });
});

// Slice 5 Task 20: the new client blocks Confirm when Core would name it TEMP or give it a blank name.
describe("the proposed new client", () => {
  const firm = setOf([page("Page1", [q("Firm", "Client.CompanyName")])]);
  const contact = setOf([page("Page1", [q("Contact", "Client.ContactName")])]);

  function blockers(change: Partial<NewBusinessInput>) {
    return validateProposal(buildQuoteProposal(input(change), SESSION), { readOnly: false }).filter((issue) => issue.blocking);
  }

  it("blocks Confirm with client-temp when no answer names the client and no client is picked", () => {
    const newClient = proposedClient(firm, []);
    expect(blockers({ newClient }).map((issue) => issue.id)).toEqual(["client-temp"]);
    expect(blockers({ newClient })[0]!.title).toBe(PROPOSED_CLIENT_TEXT.tempTitle);
  });

  it("blocks Confirm with client-blank-name when the contact name has no answer and no client is picked", () => {
    const newClient = proposedClient(contact, []);
    expect(blockers({ newClient }).map((issue) => issue.id)).toEqual(["client-blank-name"]);
  });

  it("names the company name in the client-blank-name issue when the name came from it", () => {
    const [issue] = blockers({ newClient: proposedClient(firm, [{ questionName: "Firm", value: "   " }]) });
    expect(issue).toMatchObject({ id: "client-blank-name", title: PROPOSED_CLIENT_TEXT.blankCompanyTitle, reason: PROPOSED_CLIENT_TEXT.blankCompanyReason });
    const [contactIssue] = blockers({ newClient: proposedClient(contact, []) });
    expect(contactIssue).toMatchObject({ title: PROPOSED_CLIENT_TEXT.blankTitle, reason: PROPOSED_CLIENT_TEXT.blankReason });
  });

  it("does not block Confirm after a pick", () => {
    expect(blockers({ newClient: proposedClient(firm, []), clientId: 700001 })).toEqual([]);
    expect(blockers({ newClient: proposedClient(contact, []), clientId: 700001 })).toEqual([]);
  });

  it("does not block Confirm when the answers name the client", () => {
    expect(blockers({ newClient: proposedClient(firm, [{ questionName: "Firm", value: "Synthetic Holdings Ltd" }]) })).toEqual([]);
  });

  it("does not send the proposed client in the request", () => {
    const request = quoteRequestOf(input({ newClient: proposedClient(firm, [{ questionName: "Firm", value: "Synthetic Holdings Ltd" }]) }));
    expect(Object.keys(request)).toEqual(["schemeId", "answers"]);
  });
});

// The points of the review of Task 25.
describe("the review points of Task 25: adjustment dates", () => {
  const base = { caseId: 910001, caseRecordId: 920001, checkedAt: "2026-11-27T10:00:00.000Z", openDecisions: 0 };
  const changes: AdjustmentChange[] = [{ questionName: "FlatCount", before: "12", after: "14", source: "request" }];

  it("blocks Confirm for an expiry date on or before the effective date", () => {
    const blocked = validateProposal(buildAdjustmentProposal({ ...base, changes, effectiveDate: "2026-12-01", expiryDate: "2026-11-01" }, SESSION), { readOnly: false });
    expect(blocked.find((issue) => issue.id === "adjust:expiry-date")).toMatchObject({ blocking: true });
    const same = validateProposal(buildAdjustmentProposal({ ...base, changes, effectiveDate: "2026-12-01", expiryDate: "2026-12-01" }, SESSION), { readOnly: false });
    expect(same.some((issue) => issue.id === "adjust:expiry-date")).toBe(true);
    expect(validateProposal(buildAdjustmentProposal({ ...base, changes, effectiveDate: "2026-12-01", expiryDate: "2027-09-30" }, SESSION), { readOnly: false })).toEqual([]);
    expect(validateProposal(buildAdjustmentProposal({ ...base, changes, effectiveDate: "2026-12-01" }, SESSION), { readOnly: false })).toEqual([]);
  });

  it("compares the expiry date with the day of the check when no effective date is set", () => {
    const issues = validateProposal(buildAdjustmentProposal({ ...base, changes, effectiveDate: "", expiryDate: "2026-11-27" }, SESSION), { readOnly: false });
    expect(issues.some((issue) => issue.id === "adjust:expiry-date")).toBe(true);
  });

  it("shows the record's expiry as the before value of an expiry date, and the record's inception", () => {
    const input = { ...base, changes, effectiveDate: "2026-12-01", expiryDate: "2027-12-31", recordInception: "2026-10-01T00:00:00", recordExpiry: "2027-09-30T23:59:59" };
    const [step] = buildAdjustmentProposal(input, SESSION).change.steps;
    expect(step!.before).toMatchObject({ inceptionDate: "2026-10-01", expiryDate: "2027-09-30" });
    const [plain] = buildAdjustmentProposal({ ...input, expiryDate: undefined }, SESSION).change.steps;
    expect(plain!.before).not.toHaveProperty("expiryDate");
  });

  it("compares the inception date answer with the effective date by the date part", () => {
    const dated: AdjustmentChange[] = [{ questionName: "Start_Date", before: "2026-10-01T00:00:00", after: "2026-12-01T00:00:00", source: "request" }];
    const ok = validateProposal(buildAdjustmentProposal({ ...base, changes: dated, effectiveDate: "2026-12-01", inceptionQuestions: ["Start_Date"] }, SESSION), { readOnly: false });
    expect(ok.some((issue) => issue.id === "adjust:inception-date")).toBe(false);
    const clash = validateProposal(buildAdjustmentProposal({ ...base, changes: dated, effectiveDate: "2026-12-02", inceptionQuestions: ["Start_Date"] }, SESSION), { readOnly: false });
    expect(clash.some((issue) => issue.id === "adjust:inception-date")).toBe(true);
  });
});

describe("backDate", () => {
  it("names an effective date on or before the start of the latest record, or before today", () => {
    expect(backDate("2026-10-01", "2026-10-01T00:00:00", "2026-09-01")).toBe("not-after-start");
    expect(backDate("2026-11-01", "2026-10-01T00:00:00", "2026-12-02")).toBe("before-today");
    expect(backDate("2026-12-05", "2026-10-01T00:00:00", "2026-12-02")).toBeNull();
    expect(backDate("2026-12-05", null, "2026-12-02")).toBeNull();
    expect(backDate("", "2026-10-01T00:00:00", "2026-12-02")).toBeNull();
  });
});

// The points of the second review of Task 25.
describe("the review points of Task 25: date compare and the expiry hint", () => {
  const base = { caseId: 910001, caseRecordId: 920001, checkedAt: "2026-11-27T10:00:00.000Z", openDecisions: 0 };
  const changes: AdjustmentChange[] = [{ questionName: "FlatCount", before: "12", after: "14", source: "request" }];

  function clashes(after: string, effectiveDate: string): boolean {
    const dated: AdjustmentChange[] = [{ questionName: "Start_Date", before: "2026-10-01", after, source: "request" }];
    const issues = validateProposal(buildAdjustmentProposal({ ...base, changes: dated, effectiveDate, inceptionQuestions: ["Start_Date"] }, SESSION), { readOnly: false });
    return issues.some((issue) => issue.id === "adjust:inception-date");
  }

  it("removes only a midnight time before the inception compare, because Core compares the full date and time", () => {
    expect(clashes("2026-12-01T10:00:00", "2026-12-01")).toBe(true);
    expect(clashes("2026-12-01T00:00:01", "2026-12-01")).toBe(true);
    expect(clashes("2026-12-01T00:00:00", "2026-12-01")).toBe(false);
    expect(clashes("2026-12-01T00:00:00.000Z", "2026-12-01")).toBe(false);
    expect(clashes("2026-12-01", "2026-12-01")).toBe(false);
  });

  it("offers a change of the effective date only while the expiry-order issue is closed", () => {
    const input = { ...base, changes, effectiveDate: "2026-12-01", expiryDate: "2026-11-01" };
    const reasonOf = (open: boolean) =>
      validateProposal(buildAdjustmentProposal({ ...input, expiryOrderOpen: open }, SESSION), { readOnly: false }).find((issue) => issue.id === "adjust:expiry-date")?.reason ?? "";
    expect(reasonOf(true)).toMatch(/Leave out the ExpiryDate of the quote request\.$/);
    expect(reasonOf(true)).not.toContain("change the effective date");
    expect(reasonOf(false)).toContain("or change the effective date");
  });

  it("compares the expiry with the local today, not the day of the check, when no effective date is set", () => {
    const blocked = (expiryDate: string, today: string) =>
      validateProposal(buildAdjustmentProposal({ ...base, changes, effectiveDate: "", expiryDate, today }, SESSION), { readOnly: false }).some((issue) => issue.id === "adjust:expiry-date");
    // checkedAt is 2026-11-27.
    expect(blocked("2026-12-01", "2026-12-05")).toBe(true);
    expect(blocked("2026-11-25", "2026-11-20")).toBe(false);
  });
});
