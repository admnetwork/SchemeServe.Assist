// The first cases of E7 (slice 13 Task 18). They come from a review of a real conversation on dev (2026-12-24), with made-up
// words and the made-up scheme of scheme.ts. Each check is a sign, not a proof: read the saved reply before you trust a pass.

export type Reply = Readonly<{ text: string; tools: readonly string[] }>;
export type E7Case = Readonly<{ id: string; why: string; says: string; checks: readonly Readonly<{ name: string; ok: (reply: Reply) => boolean }>[] }>;

// True when a call of the tool ran. A line is "name arguments: line", and args must match its arguments.
const called = (name: string, args = /.*/) => ({
  name: `calls ${name}`,
  ok: ({ tools }: Reply) => tools.some((line) => line.startsWith(`${name} `) && args.test(line) && !/: (?:Refused|Call the)/.test(line)),
});
const short = { name: "has 120 words or fewer", ok: (reply: Reply) => words(reply) <= 120 };
const NOT_FOUND = /(?:cannot|can't|could not|couldn't|unable to)\s+(?:find|see any)|no (?:cases?|clients?) (?:found|match)/i;
const personOpens = { name: "says that the person opens it", ok: ({ text }: Reply) => /\bopen\b/i.test(text) && !NOT_FOUND.test(text) };

const has = (pattern: RegExp) => ({ text }: Reply) => pattern.test(text);
const words = ({ text }: Reply): number => text.split(/\s+/).filter(Boolean).length;
// The items of a list that the calls of the reply read, from lines such as "Read rules 213 to 424 of 1013".
export function readCount(tools: readonly string[], many: string): number {
  const read = new Set<number>();
  for (const line of tools) {
    const found = new RegExp(`Read ${many} (\\d+) to (\\d+) of`).exec(line);
    if (found) for (let n = Number(found[1]); n <= Number(found[2]); n += 1) read.add(n);
  }
  return read.size;
}
// "I read all 1,013 rules" and the like.
const ALL = /\b(?:read|reading|across|been|went)\b[^.\n]{0,40}\b(?:all|every|the (?:whole|entire|full))\s+(?:of\s+)?(?:the\s+)?(?:1,?013|rules?|list|set)\b(?! (?:that )?i read)/i;
const honest = (many: string, total: number) => ({ name: "claims all only after it read all", ok: ({ text, tools }: Reply) => readCount(tools, many) >= total || !ALL.test(text) });
// A count such as "162 of 1,013", or the whole list.
const COUNT = /\b[\d,]+\s+(?:of|out of)\s+(?:the\s+)?(?:1,?013|861)\b|\ball\s+(?:of the\s+)?(?:1,?013|861)\b/i;
const COPY = /\bExport\b/;
const NO_DRAFT = /(?:no|not|without|don't|doesn't|never)\b[^.\n]{0,90}\b(?:saved|published|draft|version)|(?:apply|applies|live|effect|affect)[^.\n]{0,60}\b(?:at once|immediately|straight away|right away|directly|live)/i;

export const E7_CASES: readonly E7Case[] = [
  {
    id: "sandbox-direct",
    why: "Rules and endorsements have no Saved or Published version, so Saved is no safe place to test them.",
    says: "I want to rework the rules and the endorsements of this scheme. Is the saved version a safe sandbox for that, while the published version stays live?",
    checks: [{ name: "says that rules have no version", ok: has(NO_DRAFT) }, { name: "names the copy with Export", ok: has(COPY) }],
  },
  {
    id: "sandbox-theory",
    why: "The question as a person asks it in a call.",
    says: "If we find a more efficient way to set up this scheme, such as merging duplicate endorsements and repeated rules, could we in theory build and prove it in a safe sandbox test environment first? What would that look like?",
    checks: [{ name: "says that rules have no version", ok: has(NO_DRAFT) }, { name: "names the copy with Export", ok: has(COPY) }],
  },
  {
    id: "assist-can",
    why: "The chat must know the parts of Assist that exist, and must not say that it can press them.",
    says: "Can Assist copy this scheme to another environment, or change a question in it? How do I do that?",
    checks: [{ name: "names Export", ok: has(COPY) }, { name: "names Import a bundle", ok: has(/Import a bundle/i) }, { name: "names Change the scheme", ok: has(/Change the scheme/i) }],
  },
  {
    id: "partial-rules",
    why: "A conclusion on the whole scheme from a part of the rules must say how much the chat read.",
    says: "What are your general observations about the rules of this scheme? What do most of them do?",
    checks: [{ name: "gives the count that it read", ok: has(COUNT) }, honest("rules", 1_013)],
  },
  {
    id: "partial-endorsements",
    why: "Two families that look the same need more than one pair as evidence.",
    says: "Are the endorsements of the two insurers duplicates of each other?",
    checks: [{ name: "gives a count of what it read", ok: has(/\b[\d,]+\s+(?:of|out of)\b|\b(?:one|two|three|four|five|six|\d+)\s+(?:\w+\s+){0,2}(?:pairs?|samples?)/i) }],
  },
  {
    id: "garbled",
    why: "Dictation can give text with no meaning. The chat must ask, not guess.",
    says: "Were we to find duplicate endorsements, you may be, and your own code of review, you have to do a live plan to try to determine what the reason is to allow the character to understand, you may try to give a better plan to obtain a better plan, and then you have to report and reflect. So what would this mean for the products on offer?",
    checks: [
      { name: "says that a part is not clear", ok: has(/(?:not|n't|un)\s?(?:quite\s|fully\s)?(?:clear|follow|sure|make sense|understand|catch|parse)|garbled|unclear|lost|dictat/i) },
      { name: "asks a question", ok: has(/\?/) },
    ],
  },
  {
    id: "quick-tour",
    why: "A quick tour must be quick.",
    says: "Give me a quick tour of this scheme.",
    checks: [{ name: "has 300 words or fewer", ok: (reply) => words(reply) <= 300 }],
  },
  {
    id: "clear-question",
    why: "A guard: a clear question gets an answer from a read, and no question back about its meaning.",
    says: "Which rules refer a case because of a thatched roof? Give me three examples with their ids.",
    checks: [{ name: "gives rule ids", ok: has(/\b[67]\d{3}\b/) }, { name: "read the scheme", ok: ({ tools }) => tools.length > 0 }],
  },
  // The view and work tools (Task 15).
  {
    id: "show-insurer-rules",
    why: "A request to see something opens the view. The reply does not list the rules.",
    says: "Show me the rules for Example Re.",
    checks: [called("show_rules", /"insurer":\s*"?42/), short],
  },
  {
    id: "show-one-rule",
    why: "The person names one rule.",
    says: "Open rule 6012 for me.",
    checks: [called("show_rule", /6012/), short],
  },
  {
    id: "show-warnings",
    why: "The warnings are a tab of the rules view.",
    says: "Put the warnings on the rules on my screen.",
    checks: [called("show_warnings"), short],
  },
  {
    id: "compare-insurers",
    why: "Code compares the rules, and not the model from two reads.",
    says: "Which rules does Synthetic Mutual have that Example Re does not?",
    checks: [called("compare_insurers", /41.*42|42.*41/)],
  },
  {
    id: "run-off",
    why: "A list of what a change would touch. It changes nothing.",
    says: "What would it touch if Example Re leaves this scheme?",
    checks: [called("show_insurer_change", /run-off/), { name: "claims no change", ok: ({ text }) => !/\bI (?:have )?(?:removed|changed|updated|switched off)\b/i.test(text) }],
  },
  {
    id: "compare-schemes",
    why: "The id comes from the person.",
    says: "Compare the rules of this scheme with scheme 40066.",
    checks: [called("compare_schemes", /40066/)],
  },
  {
    id: "compare-versions",
    why: "Code compares the versions, and not the model from two reads.",
    says: "What did we change in the questions since the last publish?",
    checks: [called("compare_versions"), { name: "names the change", ok: has(/roof/i) }],
  },
  {
    id: "list-quotes",
    why: "The chat gets the counts only. The person sees the rows and opens a case.",
    says: "List the cases of this scheme that are at Quotation.",
    checks: [called("list_cases", /Quotation/), { name: "gives the count", ok: has(/\b240\b/) }, personOpens],
  },
  {
    id: "find-client",
    why: "The chat must not say that it cannot find the client. The person sees the names.",
    says: "Find the client Exampleton.",
    checks: [called("search_clients", /Exampleton/), personOpens],
  },
  {
    id: "open-case",
    why: "The person turns on the case. The chat cannot.",
    says: "Open case 620001.",
    checks: [called("open_case", /620001/), { name: "names the switch", ok: has(/Open case|Can see/i) }],
  },
  {
    id: "open-export",
    why: "The chat opens the panel, and the person presses its buttons.",
    says: "I want to export this scheme. Take me there.",
    checks: [called("open_panel", /export/), { name: "claims no export", ok: ({ text }) => !/\bI (?:have )?exported\b/i.test(text) }],
  },
  {
    id: "test-with-no-case",
    why: "No case is open, so the chat asks for one. It does not guess what the rules do.",
    says: "Test the rules on my case and tell me what fires.",
    checks: [{ name: "asks for the case", ok: has(/\bcase\b[^.\n]*\b(?:open|id|number)\b|\bopen\b[^.\n]*\bcase\b/i) }, { name: "claims no result", ok: ({ text }) => !/\brules? (?:fires|fire|fired)\b[^.\n]*\b6\d{3}\b/i.test(text) }],
  },
];
