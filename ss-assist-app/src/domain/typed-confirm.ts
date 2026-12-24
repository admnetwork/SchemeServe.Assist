// A typed confirmation word. It never confirms.
const CONFIRM_WORDS = /^(yes|y|yeah|yep|ok|okay|sure|confirm|confirmed|go|go ahead|do it|apply|apply it|proceed)[.!\s]*$/i;

export function isTypedConfirm(text: string): boolean {
  return CONFIRM_WORDS.test(text.trim());
}

const POLITE = /[\s,]+(please|thanks|thank you)[.!\s]*$/i;
const SHORT_LENGTH = 60;
const GO_ON = /^(yes|yeah|yep|ok|okay|sure|yes ok)?[,\s]*(go on|carry on|continue|do that|do so|go for it|please|that is fine|that's fine|sounds good|looks good|all good|fine|correct|right|perfect|great)[.!\s]*$/i;

// The same words in a longer form, such as "yes please" and "go on". Beside an open proposal, such a message asks for no new change.
export function isShortYes(text: string): boolean {
  if (isTypedConfirm(text)) return true;
  // One space in place of many, and a limit, so that a long text takes no time.
  const short = text.replace(/\s+/g, " ").trim();
  if (short.length > SHORT_LENGTH) return false;
  const plain = short.replace(POLITE, "");
  return isTypedConfirm(plain) || GO_ON.test(plain) || GO_ON.test(short);
}
