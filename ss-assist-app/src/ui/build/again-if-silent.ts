import type { FetchLike } from "../../client/auth";

// A second try of a model call of a specification build that gave no sign (slice 11 Task 39). The adapter of the Worker stops such a call
// (MODEL_SILENCE_LIMIT_MS in src/worker/model.ts), and the act route then gives a 502 with silent. The page gives the same reply for a dead connection (withActStream in ../usage/job.ts). There is one second try and no third one,
// so it cannot repeat without end. The eval runner has the same rule for E4 (eval/runner.ts).

async function isSilent(response: Response): Promise<boolean> {
  if (response.status !== 502) return false;
  const body: unknown = await response.clone().json().catch(() => null);
  return typeof body === "object" && body !== null && (body as { silent?: unknown }).silent === true;
}

// onAgain hears of the start and the end of each second try.
export function againIfSilent(send: FetchLike, onAgain: (isOn: boolean) => void): FetchLike {
  return async (url, init) => {
    const first = await send(url, init);
    if (!(await isSilent(first)) || init.signal?.aborted) return first;
    onAgain(true);
    try {
      return await send(url, init);
    } finally {
      onAgain(false);
    }
  };
}
