# Authority

**MissionForm Commercial Product Development Directive 001** and **MissionForm Founder Authorization 001** (approved, December 2026). The founder's full text is held in Studio OS with the MF workspace; this is the working summary engineers build against. Where they differ, the founder's text wins.

## What is authorized

The comprehensive product, not a lean release: Ministry Knowledge and Ministry Playbook as one configurable, multi-church platform.

- One codebase. One shared PostgreSQL database with strict church isolation. Configurable church environments, no forks.
- JSON for flexible content and pathway definitions; relational records for security, permissions and history.
- Managed infrastructure. No microservices.

## Founder priorities, in order

1. Preserve the Riverbend prototype experience.
2. Complete, editable templates.
3. An exceptional visual pathway authoring experience.
4. Knowledge as the approved foundation.
5. Comprehensive Planning Center connection, mapping, sync and diagnostics, based on verified API support.
6. Transparent, configurable data flows.
7. Repeatable implementation without code changes.
8. Premium design.
9. Scalability, security and integrity.
10. The shortest responsible path to revenue.

## Founder clarification (2026-12-09): two-way Planning Center workflows

In the founder's words:

> "well technically the goal is to change appropriate records, because it acts as an automation tool.. so when they complete steps in MissionForm, it updates the Workflows and when people are added to pathways in Mission Form it adds them to workflows in PCO"

> "clarification for Directive 001 so the build matches your intent: MissionForm is a two-way integration with Planning Center. When a church connects a MissionForm pathway to a Planning Center workflow, enrolling a person in that pathway should create a workflow card for that person. Completing a mapped step in MissionForm should update the same card. If a matching card already exists, reuse it when the match is unambiguous. Retrying an action should never create a duplicate card or advance someone twice. Verify which card and step actions the Planning Center API supports, and flag any gaps before implementing the automation."

This changes priority 5 from read-only sync to a two-way connection for workflows (MF-D-36). The constraint above on real church systems still holds: everything is built and verified against the fictional development organization first.

### Planning Center workflow API: capabilities and gaps

Checked against Planning Center's official documentation on 2026-12-09; not yet tried in the development organization. Full table and design in `PLANNING_CENTER_WORKFLOWS.md`.

- **Supported:** create a card for a person in a workflow; list a person's cards with their workflow and current step; move a card to the next step, back a step, or skip a step; remove and restore a card; webhooks for changes made in Planning Center.
- **Gaps:** no "complete" or "move to step X" action, only relative moves; no idempotency key on any request; no way to filter a person's cards by workflow; Planning Center automations can move a card on their own; every write runs with the connecting user's permissions.
- **How MissionForm covers them:** match people on Planning Center IDs and reuse a card only when exactly one open card exists; store the card ID and the step it should be on, re-read the card before every move and act only if it's still there; record drift and hand it to an admin instead of guessing; an outbox with an idempotency key so a retry never repeats a create or a move.

## Constraints

- "Do not connect real church systems, import real personal information, incur expenses or deploy production infrastructure without explicit authorization."
- Delivery targets (supervised founding-church pilot in 30 days, commercially repeatable release in 45) "are targets, not authorization to compromise security, reliability or information integrity."
- Never quantify spiritual maturity. Not a conventional LMS.

## Workstreams

WS1 Implementation center · WS2 Templates · WS3 Visual pathway studio · WS4 Knowledge administration · WS5 Planning Center integration center · WS6 Leadership and volunteer experience · WS7 Commercial infrastructure · WS8 Validation. Tasks MF-001 to MF-052 in Studio OS.
