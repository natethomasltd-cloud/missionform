# Planning Center workflows: capabilities, gaps and design

The founder's clarification of Directive 001 (2026-12-09, see `DIRECTIVE.md`) makes MissionForm a two-way integration with Planning Center workflows. This page records what the Planning Center API supports for that, checked against the official documentation on 2026-12-09 (People API version 2026-10-05), the gaps against each requirement, and how MissionForm covers them. Nothing here has been tried against the fictional development organization yet (MF-019). That check comes before any code (CLAUDE.md).

## What the API supports

| Need | Planning Center endpoint | Notes |
|---|---|---|
| List a workflow's steps | `GET /people/v2/workflows/{workflow_id}/steps` | Steps have `sequence`, `action_type` (`assign` or `automate`) and skip conditions. |
| Create a card for a person | `POST /people/v2/workflows/{workflow_id}/cards` | Settable: `person_id`, `assignee_id`, `sticky_assignment`. The card always starts at the first step; no starting step can be chosen. |
| Find a person's cards | `GET /people/v2/people/{person_id}/workflow_cards?include=workflow,current_step` | Filters: `stage`, `overdue`, `assignee_id`. **No filter by workflow**, so we filter client-side. Also listed per workflow at `/workflows/{id}/cards`. |
| Read one card | `GET /people/v2/people/{person_id}/workflow_cards/{id}` | Gives `current_step`, `stage`, `completed_at`, `removed_at`, `moved_to_step_at`. |
| Move to the next step | `POST .../workflow_cards/{id}/promote` | Relative move. |
| Move back a step | `POST .../workflow_cards/{id}/go_back` | Relative move. |
| Move on without completing | `POST .../workflow_cards/{id}/skip_step` | Relative move. |
| Remove / restore | `POST .../workflow_cards/{id}/remove`, `.../restore` | Remove is reversible. |
| Snooze / unsnooze | `POST .../snooze` (days), `.../unsnooze` | Editor or the card's assignee only. |
| Email the person | `POST .../send_email` | Not used by this integration. |
| Delete | `DELETE .../workflow_cards/{id}` | Permanent. **MissionForm never calls it** (archive, never delete). |
| Notice changes made in Planning Center | Webhooks | Each delivery has a unique ID and attempt number, is retried up to 16 times, and is signed (HMAC-SHA256, `X-PCO-Webhooks-Authenticity`). Which workflow-card events exist is still to verify. |

Access: the OAuth scope is `people`. Every request acts as the Planning Center user who connected the church, with that user's permissions. Rate limit: 100 requests per 20 seconds per user today, read from the `X-PCO-API-Request-Rate-*` headers and `Retry-After` on 429, never hard-coded.

## Gaps against the four requirements

| Requirement (founder) | Gap in the API | How MissionForm covers it |
|---|---|---|
| Enrolling a person in a connected pathway creates a workflow card | Create is supported. It isn't idempotent and has no idempotency key; the docs ask apps to send a single create and return 409 on some simultaneous creates. | The enrollment writes an outbox row with an idempotency key in the same transaction (PATTERNS "outbox"). Before every create, and again before any retry after a timeout or 5xx, the job lists the person's cards for that workflow. It creates only when there are none, then stores the new card's ID. |
| Reuse an existing card when the match is unambiguous | No filter by workflow, and nothing marks a card as MissionForm's. | Match on the Planning Center person ID from `external_ids` (never email) and the workflow ID. Exactly one card that is neither removed nor completed: reuse it and store its ID. None at all: create. Anything else (two or more open cards, or only a removed or completed one): do nothing and show it to the church admin to decide. |
| Completing a mapped step updates the same card | There's no "complete" action and no "move to step X". Moves are relative (next, back, skip), and Planning Center automations or skip conditions can move a card on their own. | MissionForm steps map to Planning Center step **IDs**, not sequence numbers. We store the card ID and the step we expect it to be on. Before a promote, the job re-reads the card and acts only if it is on the expected step; afterwards it reads back and records the new step. If the card is somewhere else, the job records drift and stops for an admin. Several mapped steps completed at once are several guarded promotes, one at a time. How a card finishes after its last step is to verify in the development organization. |
| Retrying never creates a duplicate card or advances someone twice | Nothing in the API guarantees this, and there's no compare-and-set. | Check, act, verify: the expected-step guard makes a replayed promote a no-op, and the pre-create list makes a replayed create a no-op. One worker per church handles a card at a time, which narrows the remaining race. `go_back` is used only as an admin's recorded reversal. |

Other gaps to carry into the build:
- **Permissions.** Writes succeed only as far as the connecting Planning Center user's role allows. Diagnostics must show a 403 as "this connection can't change workflows", not as a sync failure.
- **Removed cards.** A removed card is restored by an admin's choice, never replaced by a new one automatically.
- **Planning Center changes.** Moves made in Planning Center flow back through webhooks or the read sync (MF-031). Until then, the guard catches them as drift.

## Built (MF-050, 0031)

- **Switches:** `planning_center_write_switches`, append-only, one per kind (`workflow_cards`, `shadow_schedule`). Off by default; a church admin switches each on in Review import → Writes.
- **Outbox:** triggers on `enrollments`, `activity_events` and `shadow_plans` write `planning_center_outbox` rows in the same transaction, with idempotency keys (`card:<enrollment>`, `promote:<enrollment>:<step>`, `shadow:<shadow plan>`, `unshadow:<shadow plan>`). `src/lib/pco-writes.ts` works them after leader, mentor and admin requests (Next.js `after()`), at most 10 at a time.
- **Cards:** before creating, it lists the person's cards in the workflow. One open card is reused, none is created, and anything else waits for an admin. A promote re-reads the card and moves it only from the step mapped to the MissionForm step. A card already past that step is fine; anywhere else is drift and waits for an admin.
- **Shadow Sundays (MF-D-42):** it finds that Sunday's plan for the team's service type, checks the roster, and adds the person in the team's shadow position as unconfirmed, with no notification prepared. A changed or cancelled Sunday is set to declined (`PATCH /services/v2/people/{person}/plan_people/{id}`), never deleted.
- **Not yet verified live:** the write calls haven't run against the dev org from this code, because the build workspace can't reach Planning Center. The first real run shows its result per item under Writes.

## Cards by stage (0034, MF-D-45)

- Card created on acceptance (`enrollment_responses` trigger), never at invite.
- `planning_center_pathway_links.stage_map` maps stage keys to step ids (by name by default). `step_map` is retired.
- `pco_queue_cards(church, person)` queues one `create_card` per linked workflow and one `move_card` to the furthest step reached (idempotency key `move:<person>:<workflow>:<step>`). It runs on acceptance, on every completed activity, on linking a pathway and on switching cards on.
- The worker's `moveCard` finds the one open card, promotes one step at a time, reads back after each, and stops for an admin if the card doesn't move forward or closes. Forward only.
- Background checks: `GET /people/v2/background_checks?filter=current&include=person` (read-only), checked against the dev org 10 Dec 2026. Raw status lives in `planning_center_background_checks`, readable only by the safeguarding lead.

## Before building (MF-050) (kept as the original plan)

1. Verify each row above against the fictional development organization (MF-019) and mark it in Studio OS's `PLANNING_CENTER_CAPABILITIES.md`.
2. A migration that allows write runs (`sync_runs.direction`) and adds the card map (church, enrollment, Planning Center person, workflow, card, expected step) with row-level security and isolation tests.
3. Per-church authorization to write, an audit row per write, and the reversal plan (`go_back`, `restore`), as MF-050's acceptance requires.
