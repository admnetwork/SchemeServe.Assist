import type { PageButton, PageState } from "./page-state";
import type { Screen } from "./steps";

// Opens each closed page of the build, card, and list before the run saves the text, and closes them after it, so that the next step starts with the page
// of the person. The details of one rule, the text of a section, and the previews stay closed, because there are hundreds of them and the
// lists have the same words.

const NOT_A_LIST = /details|\bthe (text|preview|whole)\b|\bmenu\b/i;
const LIST = /^(Open|Show) (the |\d)/;
const MORE = /^Show \d+ more$/;
const MOST = 200;
const keyOf = (name: string) => name.replace(/^(Open|Close|Show|Hide) /, "");

async function pressEach(screen: Screen, find: (buttons: readonly PageButton[]) => PageButton | undefined): Promise<string[]> {
  const pressed: string[] = [];
  for (let times = 0; times < MOST; times += 1) {
    const button = find((await screen.read()).buttons.filter(({ isOff }) => !isOff));
    if (button === undefined) break;
    pressed.push(button.name);
    await screen.press(button);
  }
  return pressed;
}

type Find = (button: PageButton) => boolean;
const isAny: Find = ({ name, isToggle, isOpen, isPart }) => (isToggle && !isOpen && (isPart === true || (LIST.test(name) && !NOT_A_LIST.test(name)))) || MORE.test(name);

// Gives the names of the lists that it opened, for closeLists. Two lists can have the same name.
export async function openLists(screen: Screen, isWanted: Find = isAny): Promise<string[]> {
  const opened = await pressEach(screen, (buttons) => buttons.find(isWanted));
  return opened.filter((name) => !MORE.test(name)).map(keyOf);
}

export async function closeLists(screen: Screen, opened: readonly string[]): Promise<void> {
  const left = [...opened];
  await pressEach(screen, (buttons) => {
    const button = buttons.find(({ name, isToggle, isOpen }) => isToggle && isOpen && left.includes(keyOf(name)));
    if (button !== undefined) left.splice(left.indexOf(keyOf(button.name)), 1);
    return button;
  });
}

// Reads the page with some closed parts open, because the page does not have the content of a closed part. Then it closes them.
export async function readOpened(screen: Screen, isWanted: Find): Promise<PageState> {
  const opened = await openLists(screen, isWanted);
  const state = await screen.read();
  await closeLists(screen, opened);
  return state;
}
export const isClosedPart: Find = ({ isToggle, isOpen, isPart }) => isToggle && isPart === true && !isOpen;
export const isClosedNoPage: Find = ({ name, isToggle, isOpen }) => isToggle && !isOpen && name.startsWith("Open the sections with no question");
