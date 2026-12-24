// One Core record of a SchemeServe call that a job made, as the usage page keeps it. An Arden row of Core also holds
// the logged headers and bodies of the call. The parser keeps none of them
// (docs/specs/doing/slice-14-usage-cost-logging.md, The usage page).
export type CoreRecord = {
  // The Arden message id. The report counts a repeated id once.
  messageId: string;
  // The Arden CorrelationId. For a call of a job it is the job id.
  correlationId: string;
  siteId: number;
  userId: number;
  method: string;
  path: string;
  statusCode: number;
  // ISO 8601 times.
  startedAt: string;
  endedAt: string;
};
