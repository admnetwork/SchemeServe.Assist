import { describe, expect, it } from "vitest";
import type { Decisions, DecisionGroup, GroupMember } from "../../domain/build/rules/decision-groups";
import type { ReviewPair } from "../../domain/build/rules/review";
import { besideGroups, groupsSeenNow, NO_GROUPS_SEEN, openedAgain, openIn, shownGroups } from "./rules-review-groups";
import type { Entry, Row } from "./rules-review-list";

// Which groups show, and where each rule has its actions (slice 18 Task 8c). Synthetic values only.

const row = (id: string) => ({ id, sources: [{ key: id, decides: true }], state: "decision", choice: {} }) as unknown as Row;
const pair = (id: string, a: string, b: string) => ({ id, itemIds: [a, b], isOpen: true, chosen: null }) as unknown as ReviewPair;
const member = (id: string, isOpen = true, key = id): GroupMember => ({ id, itemIds: [id], key, isOpen, isOut: false, hasOwnLevel: false, untested: [] });
const group = (id: DecisionGroup["kind"], ...members: GroupMember[]): DecisionGroup => ({ id, kind: id, suggestionId: null, members, choices: [], isOpen: members.some(({ isOpen }) => isOpen) });
const entry = (items: Row[], pairs: ReviewPair[] = []): Entry => ({ key: items[0]!.id, items, pairs });
const [A, B, C, D] = ["a", "b", "c", "d"].map(row) as [Row, Row, Row, Row];
const BC = pair("bc", "b", "c");
const DECISIONS: Decisions = { groups: [group("exception", member("a"), member("b")), group("level", member("d"))], singles: [{ itemId: "c", why: ["levels"] }], pairs: ["bc"], toMake: 4 };
const seen = groupsSeenNow(NO_GROUPS_SEEN, DECISIONS, [A, B, C, D], [BC]);

describe("the choices that are open", () => {
  it("are each at one place, and together they are the one number", () => {
    const shown = shownGroups(DECISIONS, seen);
    expect(shown.map(({ id }) => id)).toEqual(["exception"]);
    const entries = [entry([A]), entry([B, C], [BC]), entry([D])];
    const beside = besideGroups(entries, shown, seen);
    // The pair of B has its question in the list, so B is there too.
    expect(beside.map(({ key }) => key)).toEqual(["b", "d"]);
    const open = openIn(DECISIONS, shown);
    expect(beside.map(open)).toEqual([2, 1]);
    expect(shown.length + beside.reduce((sum, one) => sum + open(one), 0)).toBe(DECISIONS.toMake);
  });
});

it("keeps a group with one member left, and an item that had its own question", () => {
  const next: Decisions = { groups: [group("exception", member("a", false), member("c", false))], singles: [], pairs: [], toMake: 0 };
  const after = groupsSeenNow(seen, next, [A, C], []);
  expect(besideGroups([entry([A]), entry([C])], next.groups, after).map(({ key }) => key)).toEqual(["c"]);
  const one = { ...next, groups: [group("exception", member("a", false))] };
  expect(shownGroups(one, groupsSeenNow(after, one, [A], []))).toHaveLength(1);
});

it("tells a new rule from one that the person set back", () => {
  const answered = groupsSeenNow(NO_GROUPS_SEEN, { groups: [group("exception", member("a", false), member("b", false))], singles: [], pairs: [], toMake: 0 }, [A, B], []);
  expect(openedAgain(group("exception", member("a"), member("b", false)), answered)).toEqual({ added: new Set(), back: 1 });
  expect(openedAgain(group("exception", member("a", false), member("b", true, "other"), member("c")), answered)).toEqual({ added: new Set(["b", "c"]), back: 0 });
  expect(openedAgain(group("exception", member("a")), NO_GROUPS_SEEN)).toBeNull();
});
