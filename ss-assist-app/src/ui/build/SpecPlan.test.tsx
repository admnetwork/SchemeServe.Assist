// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SpecPlan } from "../../domain/build/spec-plan";
import { specSections } from "../../domain/build/spec-sections";
import { RULES_TEXT } from "./rules-review-text";
import { NotUsed, SPEC_PLAN_TEXT } from "./SpecPlan";

// The sections on no page, and the parts that Assist does not build yet (slice 18 Task 2). Synthetic values only.

afterEach(cleanup);

const SECTIONS = specSections(
  [
    "1. Purpose\nThe scheme is for kennels.\n",
    "2. Dogs\nAsk the name.\n",
    "3. Overview\nThe scheme is new.\n",
    "4. Referral rules\n| Ref | Trigger |\n| --- | --- |\n| R1 | Refer a cat |\n| R2 | Refer a wolf |\n",
    "5. Declines\n- A lion\n",
    "6. Warnings\nWarn about old dogs.\n",
    "7. Endorsements\n| Ref | Title |\n| --- | --- |\n| E1 | Fence |\n",
  ].join(""),
);
const planWith = (...onPage: string[]): SpecPlan => ({
  pages: [{ title: "Dogs", sectionIds: onPage }],
  notUsed: SECTIONS.filter(({ id }) => !onPage.includes(id)).map(({ id }) => ({ sectionId: id, reason: `No question in ${id}.` })),
});
const itemsOf = (name: string) => [...screen.getByRole("list", { name }).children].map((item) => item.getAttribute("aria-label"));

describe.each([
  ["the plan", undefined],
  ["the build after the plan", new Set<string>()],
])("the sections on no page, in %s", (_name, built) => {
  const show = (plan = planWith("section-2")) => render(<NotUsed plan={plan} sections={SECTIONS} asks={[]} built={built} />);
  const openList = () => fireEvent.click(screen.getByRole("button", { name: /^Open the sections with no question/ }));
  const openParts = () => fireEvent.click(screen.getByRole("button", { name: /^Open the parts with rules/ }));

  it("come after the parts that the rules part reads, with their counts", () => {
    show();
    openParts();
    expect(itemsOf(SPEC_PLAN_TEXT.rulesParts)).toEqual(["Referral rules: 2 rows", "Decline rules: 1 list item", "Warnings", "Endorsements: 1 row"]);
    // Each closed line has its count.
    expect(screen.getAllByRole("button", { name: /the parts with rules|the sections/ }).map(({ textContent }) => textContent)).toEqual([expect.stringMatching(/Referral rules: 2 rows, Decline rules: 1 list item, Warnings, Endorsements: 1 row/), "Open the sections with no question (1)", "Open the sections that probably need no build (1)"]);
  });

  it("say where Assist reads the parts, and what it does not build", () => {
    show();
    openParts();
    const lead = screen.getByText(SPEC_PLAN_TEXT.rulesPartsLead).textContent;
    expect(lead).toContain(`"${RULES_TEXT.title}"`);
    expect(lead).toMatch(/First Premium rating from the rates in "Rating".*"Documents"/);
    expect(document.body.textContent).not.toMatch(/not built yet/i);
  });

  it("have a button to the rules only when the build has them", () => {
    const onRules = vi.fn();
    render(<NotUsed plan={planWith("section-2")} sections={SECTIONS} asks={[]} built={built} onRules={onRules} />);
    fireEvent.click(screen.getByRole("button", { name: SPEC_PLAN_TEXT.toRules }));
    expect(onRules).toHaveBeenCalledTimes(1);
    cleanup();
    show();
    expect(screen.queryByRole("button", { name: SPEC_PLAN_TEXT.toRules })).toBeNull();
  });

  it("give the section and the words of each part", () => {
    show();
    openParts();
    const part = within(screen.getByRole("listitem", { name: /^Referral rules/ }));
    expect(part.getByText("4. Referral rules")).toBeTruthy();
    fireEvent.click(part.getByRole("button", { name: "Open the text of 4. Referral rules" }));
    expect(part.getByText(/Refer a wolf/)).toBeTruthy();
  });

  it("do not say in a part that its section asks no question, because the rules part reads it", () => {
    show();
    openParts();
    expect(within(screen.getByRole("listitem", { name: /^Referral rules/ })).queryByText("No question in section-4.")).toBeNull();
  });

  it("do not tell the person to make the plan again for a part that a new plan cannot build", () => {
    show();
    expect(SPEC_PLAN_TEXT.rulesPartsLead).not.toContain("make the plan again");
    openList();
    expect(itemsOf(SPEC_PLAN_TEXT.notUsed)).toEqual(["3. Overview"]);
    expect(screen.getByText("No question in section-3.")).toBeTruthy();
    // After the Confirm, the panel has no button for a new plan.
    expect(screen.getByText(built ? SPEC_PLAN_TEXT.notUsedLeadBuild : SPEC_PLAN_TEXT.notUsedLead).textContent).toContain(built ? "load the specification again" : "make the plan again");
  });

  it("have the sections that probably need no build apart and closed", () => {
    show();
    openList();
    expect(screen.queryByText("1. Purpose")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open the sections that probably need no build (1)" }));
    expect(itemsOf(SPEC_PLAN_TEXT.noBuild)).toEqual(["1. Purpose"]);
  });

  it("keep a part on the list when the plan put its section on a page, because Assist does not build the rules there", () => {
    show(planWith(...SECTIONS.map(({ id }) => id)));
    openParts();
    expect(itemsOf(SPEC_PLAN_TEXT.rulesParts)).toHaveLength(4);
    expect(screen.getByText(SPEC_PLAN_TEXT.allUsed)).toBeTruthy();
  });

  it("do not mention a new plan when no other section is left", () => {
    show(planWith("section-2", "section-3"));
    expect(screen.queryByText(/plan again|new plan\./)).toBeNull();
    expect(screen.queryByRole("list", { name: SPEC_PLAN_TEXT.notUsed })).toBeNull();
  });
});
