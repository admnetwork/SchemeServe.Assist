// A number of five digits or more with separators, such as 1,000,000, for the sentences only. A number of four digits can be a
// year, so it stays as it is. Another text also stays as it is.
export function withSeparators(raw: string): string {
  const match = /^(-?)([1-9]\d{4,})(\.\d+)?$/.exec(raw);
  return match === null ? raw : `${match[1]}${match[2].replace(/\B(?=(\d{3})+$)/g, ",")}${match[3] ?? ""}`;
}
