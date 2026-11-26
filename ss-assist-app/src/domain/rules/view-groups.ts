// The groups of the rules view when it groups by insurer scope or record type, or lists the matches of a search
// or a filter by status. Each rule keeps its run position at its status, because the rules run by status.
import { rulesInRunOrder, scopeGroup, type RuleInRunOrder } from "./run-order";
import { compareStatus, runsWhenOn } from "./status-groups";
import type { Rule } from "./types";

// Every rule: the statuses in display order, each in run order, then the rules with no status by id.
// Reading NULL_STATUS: a rule with no status matches no status, so it has no run position.
export function rulesInViewOrder(rules: readonly Rule[]): RuleInRunOrder[] {
  const statuses = [...new Set(rules.flatMap((rule) => (rule.caseRecordStatus === null ? [] : [rule.caseRecordStatus])))].sort(
    compareStatus,
  );
  const noStatus = rules
    .filter((rule) => rule.caseRecordStatus === null)
    .sort((a, b) => a.ruleId - b.ruleId)
    .map((rule) => ({ rule, position: null, group: scopeGroup(rule), tieWith: [] }));
  return [...statuses.flatMap((status) => rulesInRunOrder(rules, status, { runs: runsWhenOn })), ...noStatus];
}

// The items by key, in the order of the first item of each key. Each group keeps the order of the items.
function groupBy<K>(items: readonly RuleInRunOrder[], key: (item: RuleInRunOrder) => K): { key: K; rules: RuleInRunOrder[] }[] {
  const groups = new Map<K, RuleInRunOrder[]>();
  for (const item of items) {
    const k = key(item);
    const list = groups.get(k);
    if (list) list.push(item);
    else groups.set(k, [item]);
  }
  return [...groups].map(([k, rules]) => ({ key: k, rules }));
}

export type InsurerGroup = { insurerId: number; rules: RuleInRunOrder[] };

// Any insurer (0) first, then the named insurers by the number of rules, most first, then by id.
export function groupByInsurer(items: readonly RuleInRunOrder[]): InsurerGroup[] {
  return groupBy(items, (item) => item.rule.insurerId)
    .map(({ key, rules }) => ({ insurerId: key, rules }))
    .sort(
      (a, b) =>
        Number(b.insurerId === 0) - Number(a.insurerId === 0) || b.rules.length - a.rules.length || a.insurerId - b.insurerId,
    );
}

export type RecordTypeGroup = { recordType: string | null; rules: RuleInRunOrder[] };

function rank(recordType: string | null): number {
  return recordType === "All" ? 0 : recordType === null ? 2 : 1;
}

// "All" first, then the record types by name, then no record type (reading NULL_RECORD_TYPE).
export function groupByRecordType(items: readonly RuleInRunOrder[]): RecordTypeGroup[] {
  return groupBy(items, (item) => item.rule.caseRecordType)
    .map(({ key, rules }) => ({ recordType: key, rules }))
    .sort((a, b) => {
      const byRank = rank(a.recordType) - rank(b.recordType);
      if (byRank !== 0 || a.recordType === null || b.recordType === null) return byRank;
      return a.recordType < b.recordType ? -1 : a.recordType > b.recordType ? 1 : 0;
    });
}

export type StatusMatches = { status: string | null; rules: RuleInRunOrder[] };

// A list in view order, by status. The order of the list gives the status order, with no status last.
export function groupByStatus(items: readonly RuleInRunOrder[]): StatusMatches[] {
  return groupBy(items, (item) => item.rule.caseRecordStatus).map(({ key, rules }) => ({ status: key, rules }));
}
