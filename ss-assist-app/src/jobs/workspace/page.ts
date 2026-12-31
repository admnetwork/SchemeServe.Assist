import type { FetchLike } from "../../client/auth";
import { isAdmSuperUser } from "../../client/claims";
import type { Session } from "../../client/session";
import type { useConfirm } from "../useConfirm";
import type { useOpenScheme } from "../scheme/useOpenScheme";
import type { Loop } from "../useLoop";

// The parts of the page that the hooks of this folder share (slice 19 Task 22). This folder connects the jobs: which subject is
// open, which panel shows, what starts what, what a finished write reads again, and what asks before work is lost.
// Each UI calls the hooks in the order of LoopWorkspace.tsx, because the effects of a later hook use the state of an earlier one.

export type Page = { session: Session; fetch: FetchLike; onSessionEnded: () => void; loop: Loop };

export type OpenSchemeState = ReturnType<typeof useOpenScheme>;
export type Confirmer = ReturnType<typeof useConfirm>;

export const isSuperUser = ({ identity }: Session): boolean => isAdmSuperUser(identity.accessGroup);
