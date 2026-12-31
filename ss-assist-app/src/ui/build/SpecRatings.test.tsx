// @vitest-environment jsdom
import { cleanup, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { specSet } from "../../../test/rating-items";
import { goodReply, SHED_SPEC, unitIdIn } from "../../../test/rating-read";
import { RATINGS_HAND_OVER_TEXT } from "../../domain/build/ratings/hand-over-ratings";
import { NO_RATING } from "../../domain/build/ratings/left-texts";
import { checkResult } from "../../domain/build/rules/result";
import { specReferrals, type SpecReferrals } from "../../domain/build/rules/no-price-rules";
import { withParts } from "../../domain/build/built-parts";
import { specSections, type SpecSection } from "../../domain/build/spec-sections";
import { RATING_READ_TEXT } from "./rating-read-text";
import { SpecRatings, useSpecRatings } from "./SpecRatings";

// The read of the rates in the build (slice 12 Tasks 19 to 21). Synthetic values only.

beforeEach(() => configure({ reactStrictMode: true }));
afterEach(() => {
  cleanup();
  configure({ reactStrictMode: false });
});

const set = specSet();
const good: FetchHandler = (_url, init) => {
  const { units } = JSON.parse(String(init.body)) as { units: { id: string; text: string }[] };
  return json(200, { reply: goodReply(unitIdIn(units)), model: "synth-model", durationMs: 1000, issues: [] });
};
let reasons: string[] = [];
let notes: string[] = [];

function Page({ sections, api, onCall, onSessionEnded, isReady = true, rules, gone }: { rules?: SpecReferrals; gone?: ReadonlyMap<string, string>; sections: SpecSection[]; api: ReturnType<typeof fakeFetch>; onCall: (failed: boolean) => void; onSessionEnded: () => void; isReady?: boolean }) {
  const ratings = useSpecRatings({ sections, set, callSet: set, calls: { send: api.fetch, onCall, onSessionEnded }, rules });
  ({ reasons, notes } = withParts({ set, lookups: [] }, { ratings: ratings.part }).added);
  return (
    <>
      <input type="checkbox" aria-label="none" checked={ratings.withoutRatings} onChange={({ target }) => ratings.chooseWithoutRatings(target.checked)} />
      <SpecRatings ratings={ratings} isReady={isReady} gone={gone} />
    </>
  );
}
function open(handler: FetchHandler = good, text = SHED_SPEC, more: { isReady?: boolean; rules?: SpecReferrals; gone?: ReadonlyMap<string, string> } = {}) {
  const api = fakeFetch(handler);
  const onCall = vi.fn();
  const onSessionEnded = vi.fn();
  const sections = specSections(text);
  const page = (own: SpecSection[]) => <Page sections={own} api={api} onCall={onCall} onSessionEnded={onSessionEnded} {...more} />;
  const { rerender } = render(page(sections));
  return { api, onCall, onSessionEnded, restart: () => rerender(page([...sections])) };
}
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

it("makes no call before the start, and then shows the editor and reports each call to the job of the build", async () => {
  const { api, onCall } = open();
  expect(api.calls).toEqual([]);
  expect(reasons).toEqual([RATINGS_HAND_OVER_TEXT.notRead]);
  press(RATING_READ_TEXT.start);
  expect(await screen.findByRole("grid", { name: "Buildings rate" })).toBeTruthy();
  await waitFor(() => expect(screen.getByRole("status", { name: RATING_READ_TEXT.title }).textContent).toBe(RATING_READ_TEXT.done(10)));
  expect(onCall).toHaveBeenCalledWith(false);
  // Nobody read the rules, so the cells that refer have no level yet.
  // The title "3. Changes to the price" has a word that the rating does not use.
  expect(reasons).toHaveLength(3);
  expect(reasons).toContainEqual(expect.stringContaining("Is each price worked out on the correct amount?"));
  expect(reasons).toEqual(expect.arrayContaining([expect.stringContaining('"3. Changes to the price"'), RATINGS_HAND_OVER_TEXT.levelCells(["Buildings rate: Other", "Listed building: Grade II"])]));
  expect(document.activeElement?.textContent).toBe(RATING_READ_TEXT.title);
});

it("waits for the end of the build", () => {
  open(good, SHED_SPEC, { isReady: false });
  expect(screen.getByRole<HTMLButtonElement>("button", { name: RATING_READ_TEXT.start }).disabled).toBe(true);
  expect(screen.getByText(RATING_READ_TEXT.notReady)).toBeTruthy();
});

it("stops, blocks the hand over, and goes on", async () => {
  let isSlow = true;
  open((url, init) => (isSlow ? new Promise<Response>(() => {}) : good(url, init)));
  press(RATING_READ_TEXT.start);
  press(RATING_READ_TEXT.stop);
  expect(screen.getByText(RATING_READ_TEXT.stopped.person)).toBeTruthy();
  expect(reasons.join(" ")).toContain(RATING_READ_TEXT.goOn);
  isSlow = false;
  press(RATING_READ_TEXT.goOn);
  expect(await screen.findByRole("grid", { name: "Buildings rate" })).toBeTruthy();
});

it("says why a call failed, and runs it again", async () => {
  let isBad = true;
  const { onCall } = open((url, init) => (isBad ? json(413, { error: "too-large" }) : good(url, init)));
  press(RATING_READ_TEXT.start);
  expect(await screen.findByText(RATING_READ_TEXT.tooLarge(10))).toBeTruthy();
  expect(onCall).toHaveBeenCalledWith(true);
  expect(reasons).toHaveLength(1);
  isBad = false;
  press(RATING_READ_TEXT.again);
  expect(await screen.findByRole("grid", { name: "Buildings rate" })).toBeTruthy();
});

it("tells the page when the session ended", async () => {
  const { onSessionEnded } = open(() => json(401, { error: "unauthorized" }));
  press(RATING_READ_TEXT.start);
  await waitFor(() => expect(onSessionEnded).toHaveBeenCalled());
});

it("starts again for another build", async () => {
  const { restart } = open();
  press(RATING_READ_TEXT.start);
  await screen.findByRole("grid", { name: "Buildings rate" });
  restart();
  expect(screen.queryByRole("grid", { name: "Buildings rate" })).toBeNull();
  expect(screen.getByRole("button", { name: RATING_READ_TEXT.start })).toBeTruthy();
});

it("asks before it reads the rates of a question that went again, when a change or a typed text can go", async () => {
  const { api } = open(good, SHED_SPEC, { gone: new Map([["MP_Listed", "MP_OtherListed"]]) });
  press(RATING_READ_TEXT.start);
  const grid = await screen.findByRole("grid", { name: "Buildings rate" });
  const button = await screen.findByRole("button", { name: RATING_READ_TEXT.readGone });
  const before = api.calls.length;
  fireEvent.doubleClick(grid.querySelector<HTMLElement>('tr[data-row] [data-column="value"]')!);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "abc" } });
  fireEvent.blur(screen.getByRole("textbox"));
  fireEvent.click(button);
  expect(screen.getByRole("alertdialog").textContent).toMatch(/Read these rates again\?.*a text that you typed/);
  press("Stay here");
  expect(api.calls).toHaveLength(before);
  expect(screen.getByRole<HTMLInputElement>("textbox").value).toBe("abc");
  fireEvent.click(button);
  press("Yes, read them again");
  await waitFor(() => expect(api.calls.length).toBeGreaterThan(before));
  // With no change, the next press asks nothing.
  const next = await screen.findByRole("button", { name: RATING_READ_TEXT.readGone });
  const second = api.calls.length;
  fireEvent.click(next);
  expect(screen.queryByRole("alertdialog")).toBeNull();
  await waitFor(() => expect(api.calls.length).toBeGreaterThan(second));
});

it("needs no read for a specification with no rate, and none with the choice of no ratings", () => {
  open(good, "# Shed Scheme\n\n## 1. About\n\nThis scheme insures sheds.\n");
  expect(screen.getByText(RATING_READ_TEXT.nothing)).toBeTruthy();
  expect(reasons).toEqual([]);
  expect(notes).toContain(RATINGS_HAND_OVER_TEXT.noRate);
  cleanup();
  open();
  fireEvent.click(screen.getByRole("checkbox", { name: "none" }));
  expect(reasons).toEqual([]);
  expect(screen.getByText(RATING_READ_TEXT.withoutRatings)).toBeTruthy();
});

it("shows the texts with a price when it built no rating, and needs one answer before the import", async () => {
  const none: FetchHandler = (_url, init) => {
    const { units } = JSON.parse(String(init.body)) as { units: { id: string }[] };
    return json(200, { reply: { covers: [], items: [], noRate: units.map(({ id }) => ({ unitId: id, reason: "summary" })) }, model: "synth-model", durationMs: 1000, issues: [] });
  };
  open(none, "# Kite School\n\n## 1. Lessons\n\n| Lesson | Premium |\n| --- | --- |\n| Beach | £40 |\n\n## 2. Season\n\nThe premium for June is £12.\n\n## 3. Areas\n\n| Area | Percentage |\n| --- | --- |\n| North | 30% |\n");
  press(RATING_READ_TEXT.start);
  const list = await screen.findByRole("list", { name: NO_RATING });
  expect(screen.getByRole("status", { name: RATING_READ_TEXT.title }).textContent).toContain("SchemeServe gives no price for this scheme before it has a rating");
  expect(list.textContent).toContain('"Lesson | Premium" has 1 row with £40');
  expect(list.textContent).toContain("The premium for June is £12");
  expect(screen.getByText(/Assist did not look for prices in these sections.*"3\. Areas"/)).toBeTruthy();
  expect(reasons).toEqual([RATINGS_HAND_OVER_TEXT.acceptNoRating]);
  press("Import with no price");
  expect(reasons).toEqual([]);
  press(`Ask again: ${NO_RATING}`);
  expect(reasons).toHaveLength(1);
});

it("blocks for a note of the table until an accepted rule of the review tests its number", async () => {
  const text = SHED_SPEC.replace("| Kind | Rate |", "| Kind | Rate | Notes |").replace("| --- | --- |", "| --- | --- | --- |").replace("£0.85 |", "£0.85 | Up to 5 days empty |").replace("£0.75 |", "£0.75 | - |").replace("£1.25 |", "£1.25 | - |").replace("Ask us |", "Ask us | - |");
  const rule = checkResult({ unitId: "u", kind: "refer", anyOf: [[{ question: "MP_EmptyDays", measure: "answer", test: "more-than", answers: ["5"] }]], reason: "More than 5 days empty", authorityLevel: 5, endorsement: null, untested: null, untestedKinds: [] }, { set, endorsements: [] });
  if (!rule.ok) throw new Error(JSON.stringify(rule.faults));
  const accepted = { rules: [{ result: rule.result, reference: "R1", id: "r1", insurerId: 0, sources: [], covers: [], levels: [5], untested: [], isCompared: true, needsDecision: false }], endorsements: [], warnings: [] };
  const read = async (rules: SpecReferrals) => {
    open(good, text, { rules });
    press(RATING_READ_TEXT.start);
    await screen.findByRole("grid", { name: "Buildings rate" });
    const found = reasons.join(" ");
    cleanup();
    return found;
  };
  expect(await read({})).toContain("Up to 5 days empty");
  expect(await read(specReferrals({ items: [], accepted }))).not.toContain("Up to 5 days empty");
});
