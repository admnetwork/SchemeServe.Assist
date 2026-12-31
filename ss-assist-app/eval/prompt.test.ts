import { describe, expect, it } from "vitest";
import { contextInsurance, contextLookups, curatedContext, type PreviousProposal } from "../src/domain/change/context";
import type { InsurerList, SchemeInsurer } from "../src/domain/change/insurers";
import { shortlistLookups, type DataLookup } from "../src/domain/change/lookups";
import { CHANGES_SCHEMA } from "../src/domain/change/one-change-schema";
import { OPS, QUOTE_TYPE_FLAGS } from "../src/domain/change/one-change";
import { parseQuestionSet } from "../src/domain/question-set/parse";
import type { QuestionSet } from "../src/domain/question-set/types";
import accountInsurersJson from "./e1/account-insurers.json";
import insurersJson from "./e1/insurers.json";
import lookupsJson from "./e1/lookups.json";
import setJson from "./e1/question-set.json";
import { oneChangeMessages } from "../src/worker/prompts/one-change";
import { e1Messages, e1PromptHash, e5FixedPart, e5Messages, e5PromptHash, fixedPart } from "./prompt";
import e5ContextJson from "./e5/context.json";
import type { RulesRequestContext } from "../src/domain/rules/request-context";
import { rulesRequestFixedPart, rulesRequestMessages } from "../src/worker/prompts/rules-request";
import { caseRequestFixedPart, caseRequestMessages } from "../src/worker/prompts/case-request";
import { caseStatusDecision } from "../src/worker/prompts/case-status";
import e6CasesJson from "./e6/cases.json";
import type { E6Case } from "./e6/score";
import { e3PromptHash, e6FixedPart, e6Messages, e6PromptHash, e6StatusDecision } from "./prompt";

function e1Set(): QuestionSet {
  const parsed = parseQuestionSet(setJson);
  if (!parsed.ok) throw new Error("The E1 question set does not parse.");
  return parsed.set;
}

const set = e1Set();
const lookups = lookupsJson as DataLookup[];
const insurers: InsurerList = { status: "loaded", list: insurersJson as SchemeInsurer[] };
const accountInsurers: InsurerList = { status: "loaded", list: accountInsurersJson as SchemeInsurer[] };

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// The curated pages of the E1 set, as the act route sends them. They do not depend on the request.
const pagesText = JSON.stringify(curatedContext(set, lookups, "").pages);
// The risk groups and the insurer names of the E1 set. They do not depend on the request either.
const insuranceText = JSON.stringify(contextInsurance(set, insurers, accountInsurers));

describe("e1Messages sends the production prompt", () => {
  it.each(["Make the business name optional.", "Point the trade code question at the Trade Codes 2024 lookup."])(
    "gives the messages of the act route for %s",
    (request) => {
      const context = curatedContext(set, lookups, request, insurers, accountInsurers);
      expect(e1Messages(set, lookups, request, insurers, accountInsurers)).toEqual(oneChangeMessages(context, request));
    },
  );

  // Slice 15 Task 5: a request with list items and other words sends the other words, with the item changes, as the
  // browser does.
  it("sends the other words and the item changes of a mixed request, as the browser does", () => {
    const request = 'ContactPhone - Phone => Telephone. Also change the text of ContactEmail to "Email address for documents".';
    const rest = 'Also change the text of ContactEmail to "Email address for documents".';
    const context = curatedContext(set, lookups, rest, insurers, accountInsurers);
    const listChanges = [{ op: "change-system-id" as const, formName: "ContactPhone", newName: "ContactTelephone" }];
    expect(e1Messages(set, lookups, request, insurers, accountInsurers)).toEqual(oneChangeMessages(context, rest, undefined, listChanges));
  });

  // Slice 2a Task 2 adds the columns of each multi-row question. The E1 set has one TableControl.
  it("sends the help text, the info text, the quote-type flags, the lookup, and the columns of each question", () => {
    const user = e1Messages(set, lookups, "Any request.", insurers, accountInsurers)[1]?.content ?? "";
    for (const key of ["helpText", "infoText", "showOnFirstPremiumQuote", "showOnMtaQuote", "showOnRenewalQuote", "fileLookup", "columns"]) {
      expect(user, key).toContain(`"${key}"`);
    }
    for (const key of ["group", "cancellationCalculation", "width", "sum", "schemeId", "defaultInsurer", "insurerId", "modifiers"]) expect(user, key).not.toContain(`"${key}"`);
  });

  // Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 15. The model needs the names to set an insurer.
  it("sends each risk group name with the name of its insurer, and the names of the E1 insurers", () => {
    const user = e1Messages(set, lookups, "Any request.", insurers, accountInsurers)[1]?.content ?? "";
    expect(user).toContain(JSON.stringify(contextInsurance(set, insurers).riskGroups));
    for (const insurer of insurers.status === "loaded" ? insurers.list : []) expect(user).toContain(JSON.stringify(insurer.name));
  });

  // Plan Task 25. The model needs the account insurer names to give an add.
  it("sends the names of the E1 account insurers, and no id", () => {
    const user = e1Messages(set, lookups, "Any request.", insurers, accountInsurers)[1]?.content ?? "";
    expect(user).toContain(JSON.stringify(contextInsurance(set, insurers, accountInsurers).accountInsurers.names));
    expect(user).not.toContain("insurerId");
  });
});

describe("e1Messages", () => {
  it("puts the fixed part first as the system message, then the context and the request", () => {
    const messages = e1Messages(set, lookups, "Make the business name optional.", insurers, accountInsurers);
    expect(messages).toHaveLength(2);
    expect(messages[0]).toEqual({ role: "system", content: fixedPart() });
    expect(messages[1]?.role).toBe("user");
    const user = messages[1]?.content ?? "";
    expect(user.indexOf(pagesText)).toBeGreaterThanOrEqual(0);
    expect(user.endsWith("Make the business name optional.")).toBe(true);
    expect(user.indexOf(pagesText)).toBeLessThan(user.indexOf("Make the business name optional."));
  });

  it("sends the shortlist of the request after the set and before the request, with each id as text and each name", () => {
    const request = "Point the trade code question at the Trade Codes 2024 lookup.";
    const user = e1Messages(set, lookups, request, insurers, accountInsurers)[1]?.content ?? "";
    const shortlist = shortlistLookups(lookups, request).lookups;
    expect(shortlist.length).toBeGreaterThan(1);
    expect(contextLookups(shortlist)).toEqual(shortlist.map((lookup) => ({ id: String(lookup.dataLookupId), name: lookup.displayName })));
    const sent = JSON.stringify(contextLookups(shortlist));
    expect(user.indexOf(sent)).toBeGreaterThan(user.indexOf(pagesText));
    expect(user.indexOf(sent)).toBeLessThan(user.indexOf(request));
    // A lookup that is not on the shortlist does not go to the model.
    const other = lookups.find((lookup) => !shortlist.includes(lookup));
    expect(other).toBeDefined();
    expect(user).not.toContain(other?.displayName ?? "");
  });

  it("sends an empty list when no lookup shares a word with the request", () => {
    const request = "Change the text of YearBuilt.";
    expect(shortlistLookups(lookups, request).sent).toBe(0);
    expect(e1Messages(set, lookups, request, insurers, accountInsurers)[1]?.content).toContain("\n[]\n");
  });

  // Slice 2a Task 9: a follow-up case sends the record of the previous proposal, as the act route does.
  it("sends the record of the previous proposal of a follow-up case with the messages of the act route", () => {
    const request = "You missed the ones on page PagePremises.";
    const previous: PreviousProposal = { request: "Change all Yes/No questions to Text.", changed: ["FireAlarm"], coverage: [] };
    expect(e1Messages(set, lookups, request, insurers, accountInsurers, previous)).toEqual(
      oneChangeMessages(curatedContext(set, lookups, request, insurers, accountInsurers), request, previous),
    );
  });

  it("keeps the same prefix for each request, so cached input applies", () => {
    const one = e1Messages(set, lookups, "Request one.", insurers, accountInsurers);
    const two = e1Messages(set, lookups, "Request two.", insurers, accountInsurers);
    expect(one[0]).toEqual(two[0]);
    const prefix = (content: string | undefined) => (content ?? "").slice(0, (content ?? "").lastIndexOf("Request"));
    expect(prefix(one[1]?.content)).toBe(prefix(two[1]?.content));
  });

  it("states the task, the schema, and the rules in the fixed part", () => {
    const fixed = fixedPart();
    expect(fixed).toContain(JSON.stringify(CHANGES_SCHEMA));
    expect(fixed).toMatch(/more than one change only when the request asks for more than one/i);
    expect(fixed).toMatch(/duplicate/);
    expect(fixed).toMatch(/PascalCase/);
    expect(fixed).toMatch(/white ?space/i);
  });

  it("describes each op, the info text, the quote-type flags, and the lookups in the rules", () => {
    const rules = fixedPart().slice(fixedPart().indexOf("Rules:"));
    for (const op of OPS) expect(rules, op).toContain(`"${op}"`);
    for (const word of ["infoText", "helpText", "fileLookup", "FileLookup", "DataLookupCascade", "TextValidationFromLookup", ...QUOTE_TYPE_FLAGS]) {
      expect(rules, word).toContain(word);
    }
    expect(rules).toMatch(/never invent a lookup id/i);
  });

  it("describes add-page: the page fields, the place, the reserved page ids, and the post-quote pages", () => {
    const rules = fixedPart().slice(fixedPart().indexOf("Rules:"));
    for (const word of ['"add-page"', "questionPageId", "pageTitle", "stubTitle", "PageCalculation", "PageUnderwriting", "postQuote"]) {
      expect(rules, word).toContain(word);
    }
  });
});

describe("e1PromptHash", () => {
  it("is the SHA-256 of the fixed part and the context, as hex", async () => {
    const hash = await e1PromptHash(set, lookups, insurers, accountInsurers);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(await sha256(`${fixedPart()}\n${pagesText}\n${insuranceText}\n${JSON.stringify(contextLookups(lookups))}`));
    expect(await e1PromptHash(set, lookups, insurers, accountInsurers)).toBe(hash);
  });

  it("is the fixed hash of the prompt that the act route sends, so that a change to the prompt is never silent", async () => {
    // E1 sends the messages of the scheme-edit act task. A change to the fixed part, the schema, the curated context,
    // the E1 set, or the E1 lookups changes this hash, and E1 must then run again. The accepted run of 2026-11-26
    // (docs/specs/done/slice-2-scheme-edit-plan.md, Task 3) had hash 8260fdd4…6376, with 5 fields for each question.
    // Task 7 ran E1 with hash 287e4c85…79b6, the curated context with 11 fields for each question.
    // Task 22 added the op add-page, its rules, and the post-quote mark of each page: E1 scored 52/52 with hash
    // 2e93b263…9bdc. Task 23 wrapped the changes in a list and added the rules for changes in order: E1 ran with hash
    // 41395002…36ea. This hash adds rule 8, a new question is not required unless the request says that it must be
    // answered (Nic's decision of 2026-11-26): hash 6d332460…8f1f, E1 55/55. Task 15 adds the op
    // risk-group.set-insurer, its rules, the risk group names with their insurer names, and the E1 insurers: hash
    // 236cac2e…ea1d, E1 59/59. Task 25 adds the ops scheme.add-insurer and risk-group.clear-insurer, rules 23 to 26,
    // and the E1 account insurer names: hash 6cc499ea…cc52. Task T3b adds the op not-scheme-edit with its closed list of
    // reasons, and rule 28: hash 10c094bf…8170, E1 71/71. Slice 2a Task 2 adds the columns of each multi-row question
    // to the curated context (the key only on a multi-row question), and a line in the task that says where the
    // columns are: hash 23e6f77e…d9db, E1 71/71. Slice 2a Task 3 adds the op update-column, rules 29 to 31, and column
    // form names in rule 27: hash 4a81c8ba…8f64, E1 did not run. The Task 3 review adds the column types that each parent
    // permits (schema and rule 30), one change for each column and field, and the Yes/No shape and the request scope in
    // rule 31: hash 134edcf2…f386, E1 71/71. Slice 2a Task 4 removes the composite column types and the column types
    // that need a setting from rule 30 and the schema: hash ae93e914…bcfc, E1 71/71. Slice 2a Task 5 adds the MultiPage
    // question OtherPremises with Radio Yes/No columns to the E1 set, and a sentence to rule 30: a request for a column
    // type that the parent does not permit gets that change, so that Assist shows a blocking issue: hash d44b722a…2256,
    // E1 76/76 on 2026-12-04. Slice 2a Task 9 adds rule 32, which says how to use the record of the previous proposal
    // for a follow-up request. The rule for a JSON reply only is now rule 33: hash b1395324…37c4, E1 77/77. The
    // Task 9 review puts first in rule 32 that a request that does not refer to the record ignores it, limits the rest
    // to a follow-up, and lets a match with covered false take a change when its name is in changed: hash
    // 8d0cab8a…31c3, E1 78/78 on 2026-12-04. Slice 15 Task 5 adds the op change-system-id with two schema variants, a
    // sentence in rule 28, rule 33 for a system id change, and rule 34 for the system id changes of a list. The rule for
    // a JSON reply only is now rule 35: hash 1d86db37…6b2d, E1 did not run. The Task 5 review moves the sentence on the
    // names of a later change into rule 33, says in rule 33 that rule 5 does not apply to a swap, and says in rule 34
    // that rule 28 wins when the other words are not a scheme edit.
    expect(await e1PromptHash(set, lookups, insurers, accountInsurers)).toBe("d4f1adfaaf1ff074777bd3eb55689775aae90b0def11f908e63784a6a0f903ec");
  });

  it("changes when the insurer list changes", async () => {
    const fewer: InsurerList = { status: "loaded", list: insurers.status === "loaded" ? insurers.list.slice(1) : [] };
    expect(await e1PromptHash(set, lookups, fewer, accountInsurers)).not.toBe(await e1PromptHash(set, lookups, insurers, accountInsurers));
  });

  it("changes when the account insurer list changes", async () => {
    const fewer: InsurerList = { status: "loaded", list: accountInsurers.status === "loaded" ? accountInsurers.list.slice(1) : [] };
    expect(await e1PromptHash(set, lookups, insurers, fewer)).not.toBe(await e1PromptHash(set, lookups, insurers, accountInsurers));
  });

  it("changes when the loaded lookups change, because the shortlists then change", async () => {
    expect(await e1PromptHash(set, lookups.slice(1), insurers, accountInsurers)).not.toBe(await e1PromptHash(set, lookups, insurers, accountInsurers));
  });
});

describe("e5Messages sends the production prompt", () => {
  const context = e5ContextJson.worker as RulesRequestContext;

  it("gives the messages of the rules-request act task for the worker part of the fixture", () => {
    const request = "Compare Aldgate with Brackwell";
    expect(e5Messages(context, request)).toEqual(rulesRequestMessages(context, request));
    expect(e5FixedPart()).toBe(rulesRequestFixedPart());
  });

  it("sends no browser field of the fixture: no rule id and no other scheme id", () => {
    const user = e5Messages(context, "Any request.")[1]?.content ?? "";
    for (const key of ["ruleIds", "otherSchemeIds"]) expect(user, key).not.toContain(key);
    for (const id of [...e5ContextJson.browser.ruleIds, ...e5ContextJson.browser.otherSchemeIds]) expect(user).not.toContain(String(id));
  });
});

describe("e5PromptHash", () => {
  it("is the SHA-256 of the fixed part and the worker context, as hex", async () => {
    const context = e5ContextJson.worker as RulesRequestContext;
    const hash = await e5PromptHash(context);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(await sha256(`${e5FixedPart()}\n${JSON.stringify(context)}`));
  });

  it("is the fixed hash of the prompt that the rules-request act task sends, so that a change to the prompt is never silent", async () => {
    // A change to the fixed part, the view request schema, or the E5 fixture context changes this hash. E5 must then
    // run again. The prompt changed after the E5 run of 2026-11-26 (hash 96352f46). E5 ran with this hash on 2026-11-26.
    expect(await e5PromptHash(e5ContextJson.worker as RulesRequestContext)).toBe("4901ccfc0aa0e073864e6d4c89669f67325adae047edfc1fd2a938dc110d87d1");
  });

  it("changes when the context changes", async () => {
    const context = e5ContextJson.worker as RulesRequestContext;
    expect(await e5PromptHash({ ...context, statuses: context.statuses.slice(1) })).not.toBe(await e5PromptHash(context));
  });
});

// E6: the case-request prompt for GLM 5.3, and the case-status decision for Clef.
describe("e6Messages sends the production prompt", () => {
  const e6Cases = e6CasesJson as E6Case[];

  it("gives the messages of the case-request act task for the model part of the case context", () => {
    for (const c of e6Cases) {
      const { today, schemeId, caseId } = c.context;
      expect(e6Messages(c), c.id).toEqual(caseRequestMessages({ today, schemeId, caseId }, c.request));
    }
    expect(e6FixedPart()).toBe(caseRequestFixedPart());
  });

  it("sends no browser field of the case context: no environment and no canWrite", () => {
    for (const c of e6Cases) {
      const user = e6Messages(c)[1]?.content ?? "";
      for (const key of ["environment", "canWrite"]) expect(user, c.id).not.toContain(key);
    }
  });

  it("gives Clef the decision of the case-status act task for the request", () => {
    const c = e6Cases.find((item) => item.expected.kind === "propose-status")!;
    expect(e6StatusDecision(c)).toEqual(caseStatusDecision(c.request));
  });
});

describe("e6PromptHash", () => {
  it("is the SHA-256 of the fixed part and the fixed part of the Clef decision, as hex", async () => {
    const { instructions, answers } = caseStatusDecision("");
    const hash = await e6PromptHash();
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(await sha256(`${e6FixedPart()}\n${JSON.stringify({ instructions, answers })}`));
  });

  it("is the fixed hash of the prompts that the case-request and case-status act tasks send, so that a change is never silent", async () => {
    // A change to the fixed part, the CaseRequest schema, or the Clef instructions and answers changes this hash.
    // E6 must then run again.
    expect(await e6PromptHash()).toBe("9ae2720eb549f673d595e62ef7ee252feaa3d873e3cec7373ad7fdcdb324fdc0");
  });
});

describe("e3PromptHash", () => {
  it("is the fixed hash of the prompts of E3, so that a change is never silent", async () => {
    // The E3 runs of 2026-11-27 sent hash 48dcc5d2…0d30. Nic's decisions of 2026-11-27 change the map-submission
    // prompt: a question with a parent takes only a cell destination, and a request for a cover is not a Yes to its
    // gate. E3 has not run with this hash yet. A later change to the E3 prompts changes this hash, and E3 must then run
    // again.
    const hash = await e3PromptHash();
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toBe("48dcc5d2419a8c974ef4334b5884943d8aa00d70ace0517fc928647089ec0d30");
    // Review R2, O1, and O2 change rule 11 and rule 15, and the cell field changes rule 8 and the TASK text.
    expect(hash).not.toBe("4b6a500f289e570ca467c41c9575e8a05d9ce5e87a3c52aa4fefc7109d1a7018");
    // T9e (Nic, 2026-11-27): the split rule of the map-submission prompt, and the quote of a misfit in the Clef
    // instructions.
    expect(hash).not.toBe("424798eaceafe1a971b80143c5d47e73c1f13c30e0d15819a54c8bd95c95357b");
    // The review of T9e changes rule 17: the value of each part is its part, with only the folds that code checks.
    expect(hash).not.toBe("08349daac4000e94b982762dd4ecddb572c3224551b5844fbf2bc1a2a2464e4d");
    expect(hash).not.toBe("c3a3d9b04ca961f9f266b8a2edf0013c3cc63b0af0a1e2d852ab3a5934c3f274");
    // T9f (Nic, 2026-11-27): the rule for a derived value, and the calculation name of a clarification in the schema.
    // The rebase onto the T9e review fixes joins rule 17 with the T9f rule, so the T9f-only hash below no longer holds.
    expect(hash).not.toBe("c99807fcfee9c952d857571c5f3d3237cee1be37a17f00a496d7fa20123a1908");
    // Task 9g changes rule 17: the part marker is Part «<the part>», because a raw double quote ended the JSON string
    // of the conversion in E3 run 4. The hash below is the hash before task 9g.
    expect(hash).not.toBe("1e8f8b95f7597a119ee27cc41410b857500a53eeff3545b70a51bc455f0ff3eb");
    // Task 9h: the hash also takes the form of the response_format schema of a unit call, which lists the fact ids of
    // the unit in an enum. E3 run 5 used fact ids as free text. The hash below is the hash before task 9h.
    expect(hash).not.toBe("eaee5ababfd2ddca0bfdc8f4215f0cc65725d8fa2960c503b143f10ab08a5015");
    expect(hash).not.toBe("1b968def67d3a9c687dab1cdd7c9f0afaac2073432be25827f06f9bc1c2e3580");
    // Task 9j: rule 3 of the extract-facts prompt and the optional quoteMore field of the extraction schema. A fact can
    // quote a value in pieces when its label stands between the lines of the value. The hash above is the hash before
    // task 9j.
    expect(hash).not.toBe("eec5589605d8859bae9a5d87b58d7ce8e95d57ca8062b9affa7e113833e8b344");
    // Task 9k: map rules 19 to 21, and the "t/a" rule of Clef. The hash above is the hash before task 9k.
    // Task 9m: the extract-facts rule for a short value that also occurs at other places. The hash above is the hash
    // before task 9m.
    expect(hash).not.toBe("662a77cc51ace8b538ed33ce0ebccb45ba658ffa06757ae9b97c24c7e6e2e6bb");
    // Task 9m, sub-task 3: rule 11 of map-submission, a sum insured for a cover is a Yes to its gate. The hash above is
    // the hash before sub-task 3.
    expect(hash).not.toBe("811991f5c72bb7a0966e77c144bb89b34e590b34e7508861aab09eeb053b1f03");
    expect(hash).not.toBe("94191c1f37403c848f8bdfeeb1d13b454943ef9669dcfc11018e0ebf2afb8d70");
    // Review O4 of Task 9m removes one sentence of rule 11. The hash above is the hash before the review.
    // E3 on the branch of Task 9m regressed: rule 10 of extract-facts split label and value on one line, and rule 11
    // took rent received for a sum insured. The hash above is the hash of that E3 run.
    expect(hash).not.toBe("1e17dd5d24509708d16004ac39b8e2a8b9ced996977c04ae75ab6366261e7270");
    // Task 9n: map rule 22, a fact that settles a condition question, and the address replacement in rule 19. The hash
    // below is the hash of E3 run 11, before task 9n.
    expect(hash).not.toBe("7a80bec7d35c8cb79d79a8811bb97f621b0370b1157b119825a3251713805748");
    // Task 9n, sub-task 3: the join rule in rule 20. The hash below is the hash of the first build of task 9n. E3 did
    // not run with it.
    expect(hash).not.toBe("5b70742e5590020bcddf0c460561bfdeef9abd396906c965bafea26f0c44a1d5");
    // Review R5 and O1 of Task 9n change rule 22. The hash below is
    // the hash before the review. E3 did not run with it.
    expect(hash).not.toBe("3c793ebbf99b03ba7ef275f543d7ad6755871abab37d5aa734c86be2c83ee9ba");
    // Task 9n: sub-task 6 moved from the layout to rule 11 of extract-facts. The hash below is the hash before. E3 did
    // not run with it.
    expect(hash).not.toBe("d5559ac03b7eb10de175fe310b21ae1ca89898a4ff8781ea37db1e7d870c8ccc");
    // Task 9p, sub-task 2: rule 11 of extract-facts takes any value in the middle of a wrapped label, not only tick
    // marks. The hash below is the hash before task 9p. E3 has not run with the new hash.
    expect(hash).not.toBe("8ada4fc825848e94a1517b4ba47530e9720c3d5857c437de99bde5ba7029504e");
    // Review of Task 9p: rule 11 names its exception to rule 3. The hash below is the first build of task 9p. E3 did not
    // run with it.
    expect(hash).not.toBe("0d929292c1912086d8759ed77330a39966462bce7be829f7e1bb6a48a19f0ba6");
    expect(hash).not.toBe("867736cbc30ef6a5d77ff83f6efeb021df94e7719f21c8c4fa63fdf188cdd5be");
    // Task 9q: map rule 23, two facts with the same answer on one question, and the reply rule becomes rule 24. The hash
    // below is the hash before task 9r.
    expect(hash).not.toBe("dea56ca4deb0918dcb54283f7402c59c80573207e191435a87f218b4bc387c54");
    // Task 9r: rule 21 for an "of which" part in a second fact, the previous address in rules 18 and 22, the activity
    // fact on the risk type in rules 14 and 22, and the example of rule 11. The hash below is the hash before the review
    // of task 9r. E3 did not run with it.
    expect(hash).not.toBe("57bc484d9e61b3121f28351b698c7e7230321eb9518de1c69b29e259f0194099");
    // Review R4 of task 9r: the 0 years at a previous address leaves rules 18 and 22. The hash below is the hash
    // before task 9t. E3 did not run with it.
    expect(hash).not.toBe("d8be1ca9e27df458b676c5a2edddf47c28218ebaf85f065b866cf33b51422a42");
    // Task 9t, sub-task 2a: rule 12 of extract-facts, the value of a tick box is the word that the marked box stands
    // for. The reply rule becomes rule 13. The hash below is the hash before the review of task 9t. E3 did not run
    // with it.
    expect(hash).not.toBe("7d9687097f1c9353dca181352da5a0b3b8bdfe28c0c3cc4742302f61b06d8bb1");
    // Review O3 of task 9t: rule 12 also changes rules 10 and 11 for a tick box.
    expect(hash).not.toBe("ce41760e0022bd2d5b49354254831d1dff38b115b90ecd268241caf51591749e");
    // 2026-12-31: map rules 4, 11, and 22 for a part of a date, a mortgage, a gate that the sum insured does not answer, and a
    // roof material. E3 has not run with this hash. Live runs of the pub, the thatched house, and the made-up presentation did.
    expect(hash).toBe("f22700ee917eb7709f0eeb32329e524429c319f26be48a0b75c85f47591275f4");
  });
});
