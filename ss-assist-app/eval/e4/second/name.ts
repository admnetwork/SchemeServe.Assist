// The name of the second specification for --spec. It is in a file of its own, because build.ts and suggest.ts both read it.
export const SECOND_SPEC = "motor-trade-pdf";
export const isSecond = (spec: string | undefined): boolean => spec === SECOND_SPEC;
