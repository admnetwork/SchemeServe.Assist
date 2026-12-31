import type { SampleAnswers } from "../src/domain/build/documents/sample";
import type { QuestionSet } from "../src/domain/question-set/types";

// Fills the tokens of a document file, as SchemeServe does for a new policy or an adjustment: the blocks, then the formulas, then the plain tokens. It uses
// no code of tokens.ts or of the preview.

const MONEY = (text: string) => `£${Number(text).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const DATE = (text: string) => new Date(`${text}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric", timeZone: "UTC" });
// The facts of the case. SchemeServe gives the endorsements and the referral notes as HTML.
const FACTS: Readonly<Record<string, keyof SampleAnswers["facts"]>> = {
  SchemeName: "scheme",
  PolicyReference: "reference",
  InsurerFullName: "insurer",
  "Agent.Name": "broker",
  "Agent.AccountRef": "broker-reference",
  "Policy.InceptionDate": "start",
  InceptionDate: "effective",
  ExpiryDate: "end",
  CurrentDate: "today",
  TotalPremiumNet_Result: "net-premium",
  PolicyFee_Result: "fee",
  IPT_Result: "tax",
  TotalPremium_Result: "total-premium",
};
const PARTS: Readonly<Record<string, keyof SampleAnswers["facts"]>> = { "Underwriting.Memorandum.Policy": "policy-endorsements", RecordReferralsHtml: "referral-notes" };
const html = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function fillTokens(file: string, { single, rows, facts }: SampleAnswers, set: QuestionSet, recordType = "Policy"): Document {
  const tables = new Map(set.questionPages.flatMap(({ questions }) => questions).map((question) => [question.formName ?? "", question]));

  const valueOf = (name: string, row: number | null): string => {
    if (name === "Record.Type") return recordType;
    const table = row === null ? undefined : Object.keys(rows).find((one) => name.replace(/^Policy_/, "").startsWith(`${one}_`));
    if (table !== undefined && name === `${table}_RowNumber`) return String(row! + 1);
    const answers = table === undefined ? single : rows[table]![row!]!;
    const own = (table === undefined ? name : name.replace(`${table}_`, "")).replace(/^Policy_/, "").replace(/_(?:Value|DateValue|Cover)$/, "");
    const answer = answers[own];
    if (answer === undefined) throw new Error(`No made-up answer for ${name}.`);
    return answer;
  };
  const print = (text: string, row: number | null): string => {
    const match = /^\[([^\]]+)\](?:\.ToString\("([^"]*)"\))?$/.exec(text);
    if (!match) {
      if (/^'[^']*'$/.test(text)) return text.slice(1, -1);
      const [, lead = "", rest = ""] = /^'([^']*)'\+(.*)$/.exec(text) ?? [];
      if (rest === "") throw new Error(`Not a value: ${text}`);
      return lead + print(rest, row);
    }
    const fact = FACTS[match[1]!];
    if (fact !== undefined) return html(facts[fact]);
    const value = valueOf(match[1]!, row);
    return match[2] === undefined ? html(value) : match[2] === "C2" ? MONEY(value) : DATE(value);
  };
  const isTrue = (test: string, row: number | null) => test.split(" AND ").every((one) => {
    const [, name = "", sign, text] = /^\[([^\]]+)\](=|<>)'([^']*)'$/.exec(one) ?? [];
    return (valueOf(name, row) === text) === (sign === "=");
  });
  const formulas = (text: string, row: number | null) => text.replace(/##(.*?)##/g, (_, formula: string) => {
    const [, test, yes, no] = /^IF\((.*?),((?:'[^']*'\+)?\[[^\]]+\]|'[^']*'),(.*)\)$/.exec(formula) ?? [];
    return test === undefined ? print(formula, row) : print(isTrue(test, row) ? yes! : no!, row);
  });
  const plain = (text: string, row: number | null) => text.replace(/\[([^[\]]+)\]/g, (_, name: string) => {
    const part = PARTS[name] ?? (name.startsWith("Underwriting.Memorandum.") ? "row-endorsements" : undefined);
    if (part !== undefined) return `<p>${html(facts[part])}</p>`;
    if (FACTS[name] !== undefined) return html(facts[FACTS[name]]);
    if (name === "TotalCommission_1") return html(facts.commission.replace("£", ""));
    const table = tables.get(name);
    if (table?.controlType !== "TableControl") return html(valueOf(name, row)).replace(/(\d+)-(Month|Year)/, "$1 $2");
    const columns = table.columns.filter(({ excludeOnDocuments }) => !excludeOnDocuments);
    const line = (tag: string, cells: string[]) => `<tr>${cells.map((cell) => `<${tag}>${html(cell)}</${tag}>`).join("")}</tr>`;
    return `<table>${line("th", columns.map(({ text: label }) => label ?? ""))}${rows[name]!.map((answers) => line("td", columns.map(({ formName }) => answers[formName ?? ""]!))).join("")}</table>`;
  });

  const blocks = file.replace(/\[GroupBy Field="([^"]*)"\]([\s\S]*?)\[\/GroupBy\]/g, (_, table: string, inside: string) => rows[table]!.map((__, row) => plain(formulas(inside, row), row)).join(""));
  return new DOMParser().parseFromString(plain(formulas(blocks, null), null), "text/html");
}

// The text of each part that a person sees, in order.
export function textsOf(root: ParentNode): string[] {
  const parts = [...root.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6,p,th,td")].filter((part) => part.closest('[style*="display:none"]') === null);
  return parts.map((part) => {
    // A mark of the preview is not a text of the document.
    for (const mark of part.querySelectorAll("[data-mark]")) mark.remove();
    for (const line of part.querySelectorAll("br")) line.replaceWith("\n");
    return (part.textContent ?? "").trim();
  });
}
