import { FIGURE_MARKS, type FigureClass, type FigureMark, type FigureName, type FigureSource } from "../../domain/usage/report";

// The words of each figure of the usage report: its label, its class, its source, and its value. The marks come from
// FIGURE_MARKS, so each view of the report shows the same marks.

export const NOT_KNOWN = "not known";

export const FIGURE_LABELS: Readonly<Record<FigureName, string>> = {
  jobs: "Jobs",
  jobsNotComplete: "Jobs not complete",
  modelCalls: "Model calls",
  conversions: "Conversions",
  tokensIn: "Tokens in",
  tokensOut: "Tokens out",
  neurons: "Neurons",
  usdEstimate: "USD estimate",
  modelCallsWithNoNeurons: "Model calls with no neurons",
  conversionsWithNoNeurons: "Conversions with no neurons",
  jobsWithNoModelCall: "Ingestion jobs with no model call",
  model: "Model",
  workflow: "Workflow",
  jobsWithBrowserSize: "Jobs with a size from the browser",
  jobsWithUnpricedCalls: "Jobs with a model call of unknown cost",
  outcome: "Outcome",
  callRows: "Call records",
  browserEvents: "Calls that the browser counted",
  inputKind: "Input kind",
  inputBytes: "Input bytes",
  inputPages: "Input pages",
  inputFiles: "Input files",
  inputChars: "Input characters",
  mappingUnits: "Mapping units",
  mappingCalls: "Mapping calls",
  usdPerPage: "USD for each page",
  usdPer1000Chars: "USD for each 1,000 characters",
  usdPerMappingUnit: "USD for each mapping unit",
  coreRecords: "Core records",
  coreNotGet: "Core records that are not a GET",
  coreStatus400OrMore: "Core records with status 400 or more",
  coreResponseMs: "Core response time",
};

const CLASS_TEXT: Readonly<Record<FigureClass, string>> = { "cloudflare-ai": "Cloudflare cost", "core-load": "load on Core" };

export const SOURCE_TEXT: Readonly<Record<FigureSource, string>> = { measured: "measured", browser: "reported by the browser" };

// The class, the source, and the value of a figure. rateDate is the date of the rate table that holds the USD price.
export function markText(name: FigureName, rateDate: string): string {
  return markWords(FIGURE_MARKS[name], rateDate);
}

export function markWords(mark: FigureMark, rateDate: string): string {
  const parts: string[] = mark.class === null ? [] : [CLASS_TEXT[mark.class]];
  parts.push(mark.source === "in-result" ? "source in each row" : SOURCE_TEXT[mark.source]);
  if (mark.value === "computed") parts.push("computed");
  if (mark.value === "estimate") parts.push(`estimate, rate table of ${rateDate}`);
  return parts.join(", ");
}

// The digits of a small value. A value that is not zero then never shows as zero.
const SMALL: Intl.NumberFormatOptions = { maximumSignificantDigits: 3 };

// A null figure is not known. It is never zero.
export function countText(value: number | null): string {
  return value === null ? NOT_KNOWN : value.toLocaleString("en-GB", value > 0 && value < 0.1 ? SMALL : { maximumFractionDigits: 1 });
}

// A cost below one cent keeps 3 significant digits, by the rule of SMALL.
export function usdText(value: number | null): string {
  if (value === null) return NOT_KNOWN;
  const digits: Intl.NumberFormatOptions = value > 0 && value < 0.01 ? SMALL : { minimumFractionDigits: 2, maximumFractionDigits: 4 };
  return `$${value.toLocaleString("en-US", digits)}`;
}
