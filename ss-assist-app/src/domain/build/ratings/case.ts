// A made-up case for the price calculations of slice 12 Part B. Each key is a question name as a rating uses it, such as
// "MP_PropertyType". A blank answer is "". This file holds types only, because the two calculations must share no code.
export type PriceCase = { answers: Record<string, string>; properties: Record<string, string>[] };
