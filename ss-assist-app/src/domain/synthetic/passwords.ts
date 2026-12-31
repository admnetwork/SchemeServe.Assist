import { upper } from "../ingest/rule-match";
import { parseControlType } from "../question-set/control-types";
import type { QuestionSet } from "../question-set/types";
import { between, pick, shuffled, type Random } from "./scenario";

// The made-up password of a Client.EmailAndPassword question. Only the request of the check sends it. The page, the chat,
// the document, and the rule test do not get it.

export const PASSWORD_PARTS = ["Password", "ConfirmPassword"] as const;

const LOWER = "abcdefghijkmnopqrstuvwxyz";
const CAPITAL = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const DIGIT = "23456789";
const SPECIAL = "!?*#$%&";
// The first length that the limits of the question accept wins. Eight is the shortest password that Assist makes.
const LENGTHS = [14, 12, 10, 8, 16, 20] as const;

// Some passwords, each with a small letter, a capital, a digit, and a special character.
export function passwords(random: Random): string[] {
  const characters = (from: string, count: number) => Array.from({ length: count }, () => pick(random, [...from]));
  return LENGTHS.map((length) => {
    const [capitals, digits] = [between(random, 1, 2), between(random, 1, 2)];
    return shuffled(random, [...characters(CAPITAL, capitals), ...characters(DIGIT, digits), ...characters(SPECIAL, 1), ...characters(LOWER, length - capitals - digits - 1)]).join("");
  });
}

// True for an answer name that holds the password of a question of the set, with or without a row.
export function passwordNames(set: QuestionSet): (questionName: string) => boolean {
  const isPassword = ({ controlType }: { controlType: string | null }) => parseControlType(controlType) === "Client.EmailAndPassword";
  const names = set.questionPages.flatMap(({ questions }) =>
    questions.flatMap((question) => [...(isPassword(question) ? [question.formName] : []), ...question.columns.filter(isPassword).map(({ formName }) => `${question.formName}_${formName}`)]),
  );
  const known = new Set(names.flatMap((name) => PASSWORD_PARTS.map((part) => upper(`${name}_${part}`))));
  return (questionName) => known.has(upper(questionName.replace(/_Row#\d+$/i, "")));
}
