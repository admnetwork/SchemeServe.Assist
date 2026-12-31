import type { ControlType } from "../../question-set/control-types";
import { countText, plainOf, wordsOf } from "./words";

// The matches that code makes with certainty from the form of a question and from its type. Each rule accepts a small number of forms. A
// question with another form stays a match to check, or a decision, because a wrong match with no check hides an item that is missing.

// A question of a document. table is null for a question that is not in a table.
export type Asked = { label: string; type: ControlType | null; table: string | null };

const YES_NO: readonly (ControlType | null)[] = ["YesNo", "YesNoDropDown"];
const CHOICES: readonly (ControlType | null)[] = [...YES_NO, "Radio", "DropDown", "CheckBox"];
const isYesNo = ({ type }: Asked) => YES_NO.includes(type);
const raw = (text: string) => countText(text).toLowerCase().replace(/\s+/g, " ").trim();

// "Please check the claims" is an instruction to the broker, and not an answer.
export const isInstruction = (label: string) => /^\s*please\b/i.test(label);

const ADJECTIVES: Readonly<Record<string, string>> = { unoccupancy: "unoccupied", occupancy: "occupied", vacancy: "vacant" };
// "Is the property unoccupied?" and "Is the property undergoing building works?".
const STATE = /^(?:is|are) (?:the |this |each )?(?:property|properties|premises|buildings?) (?:currently )?(?:undergoing )?(.+?)\??$/;
// "Any history of flood at the premises?". With no "history of", only a claim counts: "Any flood defences?" asks for another thing.
const HISTORY = /^(?:is there |are there |has there been |have there been )?any (?:known )?history of (.+)$/;
const CLAIMS = /^(?:are there |have there been )?any ((?:claims?|losses|incidents?)\b.*)$/;
const ENDS = /^\s*(?:$|[?,]|(?:or|and|at|in|on|within|during|to|from)\b)/;

const startsWithThing = (text: string, thing: string) => text.startsWith(thing) && ENDS.test(text.slice(thing.length));

// The question for an item such as "Building works status", "Claims declared", or "Flood disclosures". thing is the item with no such word.
export function stateQuestion<Q extends Asked>(item: string, part: string, questions: readonly Q[]): Q[] {
  const isState = /\bstatus$/i.test(item.trim());
  if (!isState && !/\b(?:declared|disclosures?|disclosed)$/i.test(item.trim())) return [];
  const thing = raw(part).replace(/\s*\b(?:status|declared|disclosures?|disclosed)$/, "").trim();
  if (thing === "") return [];
  const found = questions.filter((question) => {
    if (!isYesNo(question)) return false;
    const label = raw(question.label);
    if (isState) return plainOf(STATE.exec(label)?.[1] ?? "") === plainOf(ADJECTIVES[thing] ?? thing);
    return [HISTORY, CLAIMS].some((form) => startsWithThing(form.exec(label)?.[1] ?? "", thing));
  });
  // With two questions, code does not know which one the item asks for.
  return found.length === 1 ? found : [];
}

// "Contents cover required?" and "Contents sum insured" ask for the contents.
const COVER_CHOICE = /^(.+?)(?: cover)? (?:required|selected|needed)\s*\??$/;
const COVER_AMOUNT = /^(.+?) sums? insured$/;
const NOT_THIS = /\b(?:no|not|without|other|another|previous|existing|current)\b/;
// "Liability" is a class of covers, so "Employers liability" is one of them. "Tenants contents" is not with certainty "contents".
function isOfCover(subject: string, cover: string): boolean {
  const [own, wanted] = [plainOf(subject), plainOf(cover.replace(/\s+cover$/i, ""))];
  return own !== "" && (own === wanted || (wanted === "liability" && own.endsWith(" liability") && !NOT_THIS.test(subject)));
}
const choiceSubject = ({ label, type }: Asked) => (CHOICES.includes(type) ? (COVER_CHOICE.exec(raw(label))?.[1] ?? "") : "");
const amountSubject = ({ label, type }: Asked) => (type === "Money" ? (COVER_AMOUNT.exec(raw(label))?.[1] ?? "") : "");

export const coverQuestions = <Q extends Asked>(cover: string, questions: readonly Q[]): Q[] => questions.filter((question) => isOfCover(choiceSubject(question), cover) || isOfCover(amountSubject(question), cover));

const SELECTED = new Set(["Selected covers", "Covers selected", "Cover selections"].map(plainOf));
const AMOUNTS = new Set(["Sums insured"].map(plainOf));
// The questions for "selected covers" or "sums insured". covers has the covers that the specification lists. When the document has no
// question for one of them, the match is not certain, and code gives nothing.
export function coverList<Q extends Asked>(part: string, covers: readonly string[], questions: readonly Q[]): Q[] {
  if (AMOUNTS.has(plainOf(part))) return questions.filter((question) => amountSubject(question) !== "");
  if (!SELECTED.has(plainOf(part)) || covers.length === 0) return [];
  const choices = covers.map((cover) => questions.filter((question) => isOfCover(choiceSubject(question), cover)));
  return choices.some((own) => own.length === 0) ? [] : questions.filter((question) => choices.some((own) => own.includes(question)));
}

const CLIENT_WORDS = new Set(["proposer", "insured", "client", "policyholder"]);
export const isClient = (text: string) => {
  const words = wordsOf(text).filter((word) => word !== "detail");
  return words.length === 1 && CLIENT_WORDS.has(words[0] ?? "");
};
const NAMES: readonly (ControlType | null)[] = ["Client.CompanyName", "Client.ContactName"];
const CONTACT: readonly (ControlType | null)[] = ["Client.ContactName", "Standard.ContactName", "Client.Email", "Client.Phone", "Client.MobilePhone"];
const REACH: readonly (ControlType | null)[] = ["Client.Email", "Client.Phone", "Client.MobilePhone"];

// The questions about the client of the case. SchemeServe has its own answer types for them, so the words of the question do not matter.
// group is the row of the specification that has the item, such as "Insured details".
export function clientQuestions<Q extends Asked>(part: string, group: string | null, questions: readonly Q[]): Q[] {
  const own = questions.filter(({ table }) => table === null);
  if (/\bdetails$/i.test(part.trim()) && isClient(part)) {
    const found = own.filter(({ type }) => type?.startsWith("Client.") || CONTACT.includes(type));
    return found.some(({ type }) => NAMES.includes(type)) ? found : [];
  }
  if (plainOf(part) !== plainOf("contact details") || group === null || !isClient(group)) return [];
  const found = own.filter(({ type }) => CONTACT.includes(type));
  return found.some(({ type }) => REACH.includes(type)) ? found : [];
}
