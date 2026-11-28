# inputs/

Local source material. Git ignores everything here except this file.

Nic copied this folder from `ss-intent-assistant` on 2026-11-25 and added new material.
Much of the old material answers questions that `../SchemeServe.Core` now answers directly.
Check the source before you rely on an old note.

| Material | What it is |
|----------|------------|
| `DataIngestionExamples/` | Four real broker presentations. A client approved their use here. They contain personal data. |
| `zoom-rec/` | The 2026-11-23 session with the underwriters who set up schemes: recording and transcript. |
| `*-questionset-*.json` | Question sets exported from schemes. They cover the range of schemes the tool must handle. |
| `*-submission-*.md`, `*-submission-fake.md` | Generated broker submissions. Use them as test material. |
| `*Spec*.txt` | Scheme specifications, written or generated for the experiment. |
| `schemeserve-api-1-*.json` | OpenAPI exports. |
| `*-probe-*.json`, `case-checkpoint.json`, request and response bodies | API captures from the experiment. Prefer the Core source. |
| `*-runs/`, `*-diagnostics/` | Evaluation runs from the experiment: mapping, generation, repair. |
| `0?-SchemeServe-*-v23.md` | Grounding corpus copies. |
| `notes/`, research `.md` and `.txt` files | Answers and research gathered while the API source was not available. |

The two Acturis data-capture workbooks sit in the repo root. Git ignores the root copies.
Nic approved them as test fixtures on 2026-11-25.

The client's approval covers our use of the four presentations in `DataIngestionExamples/`.
It does not make them test fixtures. One embeds a broker confidentiality agreement. One names a third-party claimant.
Never commit them. A fixture made from one must have every identifying feature removed first.

Rules:

- Never commit these files.
- Do not copy personal data, client names, or policy identifiers into docs, tests, fixtures, prompts, or commit messages.
- Write derived knowledge in `docs/`, in our own words.
- An agent session does not call the SchemeServe APIs or the database to add material, except through `ss-query run` (see `CLAUDE.md`). Nic runs the call, or approves the ss-query run, and the result lands here.
- A test fixture built from this material must be synthetic, or Nic must approve it by name.
