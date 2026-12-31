import { describe, expect, it } from "vitest";
import { validSet } from "../../../test/question-set-builder";
import { curatedContext } from "../../domain/change/context";
import type { OneChange } from "../../domain/change/one-change";
import type { EmailTemplateRecord, EndorsementRecord, OutsideReads, PlaceRead } from "../../domain/change/system-id-references";
import type { Proposal, Step } from "../../domain/proposal";
import { validateProposal } from "../../domain/validate-proposal";
import { buildSchemeEditProposal, type EditBase } from "./scheme-edit-proposal";

// The endorsements and the email templates of a system id change, slice 15 Task 9. Plan:
// docs/specs/doing/slice-15-system-id-change-plan.md, Task 9. A token that Assist can change in place does not block. The
// proposal shows each token change with a short part of the record around it. All names are synthetic.

const SCHEME_ID = 55;
const RENAME: OneChange = { op: "change-system-id", formName: "ShopName", newName: "TradingName" };

function base(): EditBase {
  return { schemeId: SCHEME_ID, name: "Synthetic cargo", set: validSet(), sources: [], notRead: [], riskGroupsRead: true, raw: undefined, unknownFields: [], lookups: [], schemeHidden: false };
}

const READ = <T,>(records: readonly T[]): PlaceRead<T> => ({ status: "read", records });

function build(endorsements: EndorsementRecord[], emailTemplates: EmailTemplateRecord[] = [], environment: "dev" | "live" = "dev") {
  const editBase = base();
  const request = "ShopName - Shop => Trading";
  const outside: OutsideReads = { rules: READ([]), ratings: READ([]), endorsements: READ(endorsements), emailTemplates: READ(emailTemplates), documentTemplates: READ([]) };
  return buildSchemeEditProposal({
    id: "scheme-edit-1",
    identity: { environment, accountId: 7, readOnly: false },
    request,
    base: editBase,
    context: curatedContext(editBase.set, editBase.lookups ?? [], request),
    reply: { change: RENAME, model: "@cf/zai-org/glm-5.3", durationMs: 1, issues: [] },
    outside,
  });
}

function step(proposal: Proposal, n: number): Step {
  const found = proposal.change.steps.find((item) => item.n === n);
  if (!found) throw new Error(`No step ${n}.`);
  return found;
}

const LONG = `<p style="margin:0">${"Synthetic wording. ".repeat(4)}<b>[ShopName]</b> ${"More synthetic text. ".repeat(4)}</p>`;

describe("buildSchemeEditProposal: the endorsement and email template tokens of a system id change", () => {
  it("does not block a token that Assist can change, and adds the endorsement step and the email template step", () => {
    const { proposal } = build([{ endorsementLibId: 41, title: "Clause", body: "<p>[ShopName]</p>" }], [{ emailTemplateId: 61, subject: "Quote [shopname]", body: "<p>x</p>", bodyJson: "" }]);
    expect(proposal.action.issues.filter((issue) => issue.blocking)).toEqual([]);
    expect(validateProposal(proposal, { readOnly: false })).toEqual([]);
    expect(proposal.change.steps.map((item) => [item.n, item.operation, item.dependsOn ?? []])).toEqual([
      [1, "question-set.save", []],
      [2, "question-set.publish", [1]],
      [3, "endorsements.update", [1, 2]],
      [4, "email-templates.update", [1, 2, 3]],
    ]);
    expect(step(proposal, 3)).toMatchObject({
      target: `scheme ${SCHEME_ID}, endorsements 41`,
      before: { "Endorsement 41 / body / token 1": "<p>[ShopName]</p>" },
      after: { "Endorsement 41 / body / token 1": "<p>[TradingName]</p>" },
    });
    expect(step(proposal, 4)).toMatchObject({
      target: `scheme ${SCHEME_ID}, email templates 61`,
      before: { "Email template 61 / subject / token 1": "Quote [shopname]" },
      after: { "Email template 61 / subject / token 1": "Quote [TradingName]" },
    });
  });

  it("shows each token change with a short part of the record around the token, before and after", () => {
    const { proposal } = build([{ endorsementLibId: 41, title: "Clause", body: LONG }]);
    const at = LONG.indexOf("[ShopName]");
    const left = LONG.slice(at - 30, at);
    const right = LONG.slice(at + "[ShopName]".length, at + "[ShopName]".length + 30);
    expect(proposal.action.issues).toContainEqual({
      id: "scheme-edit:system-id-outside:endorsements",
      title: "Endorsements: 1 token to change",
      reason:
        "Step 3 changes each token below. Then Assist reads each endorsement back. " +
        "Assist changes the token text only. The text around each token stays the same. " +
        "Each line shows a short part of the record around the token, before and after the change.\n" +
        `Endorsement 41, body, token 1: ...${left}[ShopName]${right}... to ...${left}[TradingName]${right}...`,
      blocking: false,
    });
  });

  it("gives the write plan with the same steps as the proposal, and the full text before and after", () => {
    const { proposal, writePlan } = build([{ endorsementLibId: 41, title: "Clause", body: LONG }]);
    expect(writePlan?.steps.map((item) => [item.n, item.operation])).toEqual(proposal.change.steps.map((item) => [item.n, item.operation]));
    expect(writePlan?.steps[2].records).toEqual([
      {
        kind: "endorsement",
        endorsementLibId: 41,
        fields: [{ field: "body", before: LONG, after: LONG.replace("[ShopName]", "[TradingName]"), tokens: [{ at: LONG.indexOf("[ShopName]"), before: "[ShopName]", after: "[TradingName]" }] }],
      },
    ]);
  });

  it("blocks a token that Assist cannot change in place, and names the record and the field", () => {
    const { proposal } = build([{ endorsementLibId: 41, title: "Clause", body: "<p>[Shop<i>Name</i>]</p>" }]);
    expect(proposal.action.issues).toContainEqual({
      id: "scheme-edit:system-id-outside:endorsements-problems",
      title: "Endorsements: Assist cannot change 1 token",
      reason: "Assist cannot change the tokens below in place. Change the record by hand, then send the request again.\nEndorsement 41, body: [ShopName]",
      blocking: true,
    });
    expect(validateProposal(proposal, { readOnly: false }).map((issue) => issue.id)).toContain("scheme-edit:system-id-outside:endorsements-problems");
    expect(proposal.change.steps.map((item) => item.operation)).toEqual(["question-set.save", "question-set.publish"]);
  });

  it("blocks a token in the body JSON of an email template", () => {
    const { proposal } = build([], [{ emailTemplateId: 61, subject: "Quote", body: "<p>[ShopName]</p>", bodyJson: '{"html":"[ShopName]"}' }]);
    const issue = proposal.action.issues.find((item) => item.id === "scheme-edit:system-id-outside:email-templates-problems");
    expect(issue).toMatchObject({ title: "Email templates: Assist cannot change 1 token", blocking: true });
    expect(issue?.reason).toContain("Email template 61, body JSON: [ShopName]");
  });

  it("blocks a default email template of SchemeServe, and says that SchemeServe makes a new template and does not change this one", () => {
    const { proposal } = build([], [{ emailTemplateId: 61, subject: "Quote [ShopName]", body: "<p>x</p>", bodyJson: "", systemTemplate: true }]);
    expect(proposal.action.issues).toContainEqual({
      id: "scheme-edit:system-id-outside:email-templates-problems",
      title: "Email templates: Assist cannot change 1 token",
      reason:
        "Assist cannot change the tokens below in place. Change the record by hand, then send the request again.\n" +
        "Email template 61, subject: [ShopName]. This is a default template of SchemeServe. " +
        "For a change, SchemeServe makes a new template of the account and does not change this template.",
      blocking: true,
    });
    expect(proposal.change.steps.map((item) => item.operation)).toEqual(["question-set.save", "question-set.publish"]);
  });

  it("still blocks the save when Assist could not read the endorsements, with no task number", () => {
    const editBase = base();
    const request = "ShopName - Shop => Trading";
    const { proposal } = buildSchemeEditProposal({
      id: "scheme-edit-1",
      identity: { environment: "dev", accountId: 7, readOnly: false },
      request,
      base: editBase,
      context: curatedContext(editBase.set, [], request),
      reply: { change: RENAME, model: "@cf/zai-org/glm-5.3", durationMs: 1, issues: [] },
      outside: { rules: READ([]), ratings: READ([]), endorsements: { status: "not-read", reason: "Synthetic reason." }, emailTemplates: READ([]), documentTemplates: READ([]) },
    });
    expect(proposal.action.issues).toContainEqual({
      id: "scheme-edit:system-id-not-read:endorsements",
      title: "Endorsements: Assist could not check the references to the old system id",
      reason: "Synthetic reason. Assist cannot save this change until it can check this place.",
      blocking: true,
    });
  });
});
