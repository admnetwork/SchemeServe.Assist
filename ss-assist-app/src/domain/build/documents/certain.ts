import type { ControlType } from "../../question-set/control-types";
import { countText, hasWords, plainOf, wordsOf } from "./words";

// The matches that code makes with certainty from the form of a question and from its type. Each rule accepts a small number of forms. A
// question with another form stays a match to check, or a decision, because a wrong match with no check hides an item that is missing.

// A question of a document. table is null for a question that is not in a table.
export type Asked = { label: string; type: ControlType | null; table: string | null };

const YES_NO: readonly (ControlType | null)[] = ["YesNo", "YesNoDropDown"];
const CHOICES: readonly (ControlType | null)[] = [...YES_NO, "Radio", "DropDown", "CheckBox"];
const isYesNo = ({ type }: Asked) => YES_NO.includes(type);
const raw = (text: string) => countText(text).toLowerCase().replace(/\s+/g, " ").trim();

const ADJECTIVES: Readonly<Record<string, string>> = { unoccupancy: "unoccupied", occupancy: "occupied", vacancy: "vacant" };
// "Is the property unoccupied?" and "Is the property undergoing building works?".
const STATE = /^(?:is|are) (?:the |this |each )?(?:property|properties|premises|buildings?) (?:currently )?(?:undergoing )?(.+?)\??$/;
// "Any history of flood at the premises?". With no "history of", only a claim counts: "Any flood defences?" asks for another thing.
const HISTORY = /^(?:is there |are there |has there been |have there been )?any (?:known )?history of (.+)$/;
const CLAIMS = /^(?:are there |have there been )?any ((?:claims?|losses|incidents?)\b.*)$/;
// The words that can follow the thing: another peril, this property, a distance, and a period. "At neighbouring properties" is not here.
const PERIL = "(?:flood(?:ing)?|subsidence|landslip|heave|fire|theft|storm|claims?|losses|incidents?)";
const ENDS = new RegExp(`^(?:(?:,? (?:or|and) |, )${PERIL})*(?: (?:at|to) (?:this|the) (?:property|premises|building))?(?: (?:or )?within \\d+ (?:metres|m))?(?: (?:in|within|during) the (?:last|past) (?:\\d+|two|three|five|ten) (?:years|months))?\\s*\\??$`);

const startsWithThing = (text: string, thing: string) => text.startsWith(thing) && ENDS.test(text.slice(thing.length));

// "Has the property flooded?" is about a flood too. A question for the details of the thing is no second answer to the item.
function isAlsoAbout({ label }: Asked, thing: string): boolean {
  const [own, words, plain] = [wordsOf(label), wordsOf(thing), plainOf(thing)];
  const isFollowUp = [`${plain} detail`, `detail of ${plain}`, `${plain} description`, `description of ${plain}`, `number of ${plain}`].includes(plainOf(label));
  return !isFollowUp && words.every((word) => own.some((other) => other.startsWith(word)));
}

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
  if (found.length !== 1) return [];
  return !isState && questions.some((question) => !found.includes(question) && isAlsoAbout(question, thing)) ? [] : found;
}

// "Contents cover required?" and "Contents sum insured" ask for the contents.
const COVER_CHOICE = /^(.+?)(?: cover)? (?:required|selected|needed)\s*\??$/;
const COVER_AMOUNT = /^(.+?) sums? insured$/;
// The usual classes of liability. "Tenants liability" can be the liability of another person, and "Waiver of liability" is no cover.
const LIABILITIES = new Set(["Employers liability", "Public liability", "Products liability", "Product liability", "Public and products liability", "Property owners liability", "Third party liability"].map(plainOf));
const nameOf = (cover: string) => plainOf(cover.replace(/\s+cover$/i, ""));
const isLiability = (cover: string) => nameOf(cover) === "liability" || LIABILITIES.has(nameOf(cover));
export function isOfCover(subject: string, cover: string): boolean {
  const [own, wanted] = [plainOf(subject), nameOf(cover)];
  return own !== "" && (own === wanted || (wanted === "liability" && LIABILITIES.has(own)));
}
const choiceSubject = ({ label, type }: Asked) => (CHOICES.includes(type) ? (COVER_CHOICE.exec(raw(label))?.[1] ?? "") : "");
const amountSubject = ({ label, type }: Asked) => (type === "Money" ? (COVER_AMOUNT.exec(raw(label))?.[1] ?? "") : "");

// questions has the covers of the document. When one of them has the word of the cover and code does not know it, code gives nothing. The
// person then sees all of them.
export function coverQuestions<Q extends Asked>(cover: string, questions: readonly Q[]): Q[] {
  const isKnown = (question: Q) => isOfCover(choiceSubject(question), cover) || isOfCover(amountSubject(question), cover);
  const about = questions.filter(({ label }) => hasWords(label, wordsOf(nameOf(cover))));
  return about.every(isKnown) ? about : [];
}

const SELECTED = new Set(["Selected covers", "Covers selected", "Cover selections"].map(plainOf));
const AMOUNTS = new Set(["Sums insured"].map(plainOf));
// The covers that usually have no sum insured. Liability has a limit.
const NO_AMOUNT = new Set(["Accidental damage", "Legal expenses", "Terrorism"].map(plainOf));
// The questions for "selected covers" or "sums insured". covers has the covers that the specification lists. The match is certain only when
// each of them has its question, and when code knows the cover of each question of this form.
export function coverList<Q extends Asked>(part: string, covers: readonly string[], questions: readonly Q[]): Q[] {
  const isAmounts = AMOUNTS.has(plainOf(part));
  if (covers.length === 0 || (!isAmounts && !SELECTED.has(plainOf(part)))) return [];
  const subjectOf = isAmounts ? amountSubject : choiceSubject;
  const asked = questions.filter((question) => (isAmounts ? question.type === "Money" && /\bsums? insured\b/i.test(question.label) : subjectOf(question) !== ""));
  const wanted = isAmounts ? covers.filter((cover) => !isLiability(cover) && !NO_AMOUNT.has(nameOf(cover))) : covers;
  const isKnown = asked.every((question) => covers.some((cover) => isOfCover(subjectOf(question), cover)));
  return isKnown && wanted.every((cover) => asked.some((question) => isOfCover(subjectOf(question), cover))) ? asked : [];
}

const CLIENT_WORDS = new Set(["proposer", "insured", "client", "policyholder"]);
export const isClient = (text: string) => {
  const words = wordsOf(text).filter((word) => word !== "detail");
  return words.length === 1 && CLIENT_WORDS.has(words[0] ?? "");
};
const NAMES: readonly (ControlType | null)[] = ["Client.CompanyName", "Client.ContactName"];
const REACH: readonly (ControlType | null)[] = ["Client.Email", "Client.Phone", "Client.MobilePhone"];

// A contact name that is not of a client type can be a surveyor or a broker. So its label must be one of these forms.
const CLIENT_CONTACT = /^(?:(?:main )?contact name|main contact|(?:main )?(?:proposer|insured|client|policyholder) contact(?: name)?|(?:proposer|insured|client|policyholder) name)$/;
const isContactName = ({ type, label }: Asked) => type === "Client.ContactName" || (type === "Standard.ContactName" && CLIENT_CONTACT.test(plainOf(label)));

// The questions about the client of the case. SchemeServe has its own answer types for them, so the words of the question do not matter.
// group is the row of the specification that has the item, such as "Insured details".
export function clientQuestions<Q extends Asked>(part: string, group: string | null, questions: readonly Q[]): Q[] {
  const own = questions.filter(({ table }) => table === null);
  if (/\bdetails$/i.test(part.trim()) && isClient(part)) {
    const found = own.filter((question) => question.type?.startsWith("Client.") || isContactName(question));
    return found.some(({ type }) => NAMES.includes(type)) ? found : [];
  }
  if (plainOf(part) !== plainOf("contact details") || group === null || !isClient(group)) return [];
  const found = own.filter((question) => REACH.includes(question.type) || isContactName(question));
  return found.some(({ type }) => REACH.includes(type)) ? found : [];
}
