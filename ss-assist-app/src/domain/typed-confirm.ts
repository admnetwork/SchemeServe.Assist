// A typed confirmation word. It never confirms.
const CONFIRM_WORDS = /^(yes|y|yeah|yep|ok|okay|sure|confirm|confirmed|go|go ahead|do it|apply|apply it|proceed)[.!\s]*$/i;

export function isTypedConfirm(text: string): boolean {
  return CONFIRM_WORDS.test(text.trim());
}
