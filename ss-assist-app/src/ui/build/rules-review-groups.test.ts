import { describe, expect, it } from "vitest";
import { test } from "../../../test/rule-result";
import { adds, decline, listSpec, refer, reviewSet, runMatch } from "../../../test/rules-review";
import { decideGroup, decisionGroups, type Decisions, type DecisionGroup, type GroupMember } from "../../domain/build/rules/decision-groups";
import { specEndorsements } from "../../domain/build/rules/endorsement-record";
import { matchedUnits } from "../../domain/build/rules/match";
import type { GivenResult } from "../../domain/build/rules/match-reply";
import { UNTESTED_KINDS } from "../../domain/build/rules/result";
import { buildReview, type ReviewPair } from "../../domain/build/rules/review";
import { decide, NO_CHOICES } from "../../domain/build/rules/review-choice";
import { specSections } from "../../domain/build/spec-sections";
import { besideGroups, groupsSeenNow, NO_GROUPS_SEEN, openedAgain, openIn, shownGroups } from "./rules-review-groups";
import { entriesOf, type Entry, type Row } from "./rules-review-list";

// Which groups show, and where each rule has its actions (slice 18 Task 8c). Synthetic values only.

const row = (id: string) => ({ id, sources: [{ key: id, decides: true }], state: "decision", choice: {} }) as unknown as Row;
const pair = (id: string, a: string, b: string) => ({ id, itemIds: [a, b], isOpen: true, chosen: null }) as unknown as ReviewPair;
const member = (id: string, isOpen = true, key = id): GroupMember => ({ id, itemIds: [id], key, isOpen, isOut: false, hasOwnLevel: false, testsAll: false, untested: [] });
const group = (id: DecisionGroup["kind"], ...members: GroupMember[]): DecisionGroup => ({ id, kind: id, suggestionId: null, members, choices: [], isOpen: members.some(({ isOpen }) => isOpen) });
const entry = (items: Row[], pairs: ReviewPair[] = []): Entry => ({ key: items[0]!.id, items, pairs });
const [A, B, C, D] = ["a", "b", "c", "d"].map(row) as [Row, Row, Row, Row];
const BC = pair("bc", "b", "c");
const DECISIONS: Decisions = { groups: [group("exception", member("a"), member("b")), group("level", member("d"))], singles: [{ itemId: "c", why: ["levels"] }], pairs: ["bc"], toMake: 4 };
const seen = groupsSeenNow(NO_GROUPS_SEEN, DECISIONS, [A, B, C, D], [BC], false);

describe("the choices that are open", () => {
  it("are each at one place, and together they are the one number", () => {
    const shown = shownGroups(DECISIONS, seen);
    expect(shown.map(({ id }) => id)).toEqual(["exception"]);
    const entries = [entry([A]), entry([B, C], [BC]), entry([D])];
    const beside = besideGroups(entries, shown, seen, DECISIONS);
    // The pair of B has its question in the list, so B is there too.
    expect(beside.map(({ key }) => key)).toEqual(["b", "d"]);
    const open = openIn(DECISIONS, shown);
    expect(beside.map(open)).toEqual([2, 1]);
    expect(shown.length + beside.reduce((sum, one) => sum + open(one), 0)).toBe(DECISIONS.toMake);
  });
});

it("keeps a group with one member left, and an item that had its own question", () => {
  const next: Decisions = { groups: [group("exception", member("a", false), member("c", false))], singles: [], pairs: [], toMake: 0 };
  const after = groupsSeenNow(seen, next, [A, C], [], false);
  expect(besideGroups([entry([A]), entry([C])], next.groups, after, next).map(({ key }) => key)).toEqual(["c"]);
  const one = { ...next, groups: [group("exception", member("a", false))] };
  expect(shownGroups(one, groupsSeenNow(after, one, [A], [], false))).toHaveLength(1);
});

it("tells a new rule from one whose answer the person takes back", () => {
  const answered = groupsSeenNow(NO_GROUPS_SEEN, { groups: [group("exception", member("a", false), member("b", false))], singles: [], pairs: [], toMake: 0 }, [A, B], [], false);
  expect(openedAgain(group("exception", member("a"), member("b", false)), answered)).toEqual({ added: new Set(), back: 1 });
  expect(openedAgain(group("exception", member("a", false), member("b", true, "other"), member("c")), answered)).toEqual({ added: new Set(["b", "c"]), back: 0 });
  expect(openedAgain(group("exception", member("a")), NO_GROUPS_SEEN)).toBeNull();
});

it("does not keep a rule in the lists because its group had one rule during the run", () => {
  const during = groupsSeenNow(NO_GROUPS_SEEN, { groups: [group("exception", member("a"))], singles: [], pairs: [], toMake: 1 }, [A], [], true);
  const after: Decisions = { groups: [group("exception", member("a"), member("b"))], singles: [], pairs: [], toMake: 1 };
  const last = groupsSeenNow(during, after, [A, B], [], false);
  expect(besideGroups([entry([A]), entry([B])], shownGroups(after, last), last, after)).toEqual([]);
});

// A small generator with a seed, so that a failure comes back.
function randomOf(seed: number) {
  let state = seed;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  return { next, pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)]! };
}

describe("each open decision has a place on the page", () => {
  const SET = reviewSet();
  const TEXTS = ["A rule", "B rule", "C rule", "D rule", "E rule over 20", "F rule over 30"];
  const asked = new Set<string>();
  const TEXT = `${listSpec(...TEXTS)}\n## 2. Endorsements\n\n| Ref | Title | Wording |\n| --- | --- | --- |\n| K-01 | Turf | Turf is not covered. |\n`;
  const SECTIONS = specSections(TEXT);
  const limits = (name: string, low: string, high?: string) => refer(name, "VetYN", { anyOf: [[test("Dogs", "more-than", low), ...(high === undefined ? [] : [test("Dogs", "at-most", high)])]], authorityLevel: null });
  const results = (name: string): GivenResult[] => [
    refer(name, "VetYN", { authorityLevel: null }),
    ...[3, 3, 4, 4].map((authorityLevel) => refer(name, "VetYN", { authorityLevel })),
    decline(name, "VetYN"),
    decline(name, "Ghost"),
    limits(name, "5"),
    // No number, so Assist takes the one of the text, and no endorsement.
    ...[1, 2, 3].flatMap(() => [refer(name, "VetYN", { anyOf: [[test("Dogs", "more-than")]] }), adds(name, "K-01", { endorsement: null })]),
    adds(name, "K-01", { endorsement: null, anyOf: [[test("FenceYN", "is", "No")]], untested: "exception", untestedKinds: ["exception"] }),
    limits(name, "5", "9"),
    ...UNTESTED_KINDS.flatMap((kind) => ["VetYN", "FenceYN", "AlarmYN"].flatMap((question) => [
      refer(name, question, { untested: kind, untestedKinds: [kind], authorityLevel: null }),
      adds(name, "K-01", { untested: kind, untestedKinds: [kind] }),
      decline(name, question, { untested: kind, untestedKinds: [kind], ...(question === "AlarmYN" ? { anyOf: [] } : {}) }),
    ])),
    ...["VetYN", "FenceYN"].map((question) => refer(name, question, { untested: "both", untestedKinds: ["doubt", "missing-fact"], authorityLevel: null })),
  ];

  it.each(Array.from({ length: 150 }, (_, index) => index + 1))("the open groups and the lists add up to the one number, with seed %i", (seed) => {
    const { next, pick } = randomOf(seed);
    const replies = Object.fromEntries(TEXTS.map((name) => [`- ${name}`, next() < 0.1 ? null : Array.from({ length: Math.floor(next() * 3) }, () => pick(results(name)))]));
    const units = matchedUnits(runMatch(SECTIONS, replies, SET), SET);
    let choices = NO_CHOICES;
    let remembered = NO_GROUPS_SEEN;
    for (let turn = 0; turn < 12; turn += 1) {
      const review = buildReview({ units, set: SET, endorsements: specEndorsements(SECTIONS), sections: SECTIONS, pictures: [], toPlain: (html) => html }, choices);
      const rows = review.items.map((item): Row => ({ ...item, suggestionIds: [] })).filter(({ reason }) => reason !== "waiting");
      const decisions = decisionGroups(review, ({ sources }) => sources.flatMap(({ unit }) => (/^- [ABC]/.test(unit.text) ? ["one"] : [])));
      remembered = groupsSeenNow(remembered, decisions, rows, review.pairs, false);
      const shown = shownGroups(decisions, remembered);
      const lists = besideGroups(entriesOf(rows, review.pairs), shown, remembered, decisions);
      const open = openIn(decisions, shown);
      expect(shown.filter(({ isOpen }) => isOpen).length + lists.reduce((sum, one) => sum + open(one), 0)).toBe(decisions.toMake);
      for (const why of review.open.flatMap((one) => one.why)) asked.add(why);
      const act = next();
      if (act < 0.4 && decisions.groups.length > 0) {
        const one = pick(decisions.groups);
        const choice = pick(one.choices);
        choices = decideGroup(choices, review, one, choice === "set-level" ? { level: 4 } : choice === "set-question" ? { question: "" } : choice);
      } else if (act < 0.5 && review.pairs.length > 0) {
        const one = pick(review.pairs);
        choices = decide(choices, review, { do: "pair", pairId: one.id, keep: pick([...one.itemIds, "both"]) });
      } else if (review.items.length > 0) {
        const { id } = pick(review.items);
        choices = decide(choices, review, pick([{ do: "accept", ids: [id] }, { do: "leave-out", ids: [id] }, { do: "level", ids: [id], level: 2 }, { do: "endorsement", id, identifier: "K-01" }, { do: "set-back", id }, { do: "action", ids: [id], action: pick(["refer", "decline"] as const) }, { do: "divide", id }, { do: "join", id }]));
      }
    }
  });

  it("and the random reviews have each question", () => {
    expect([...asked]).toEqual(expect.arrayContaining(["changed", "pair", "untested", "level", "levels", "number", "endorsement", "record"]));
  });
});
