# Vigilem architecture whiteboard

Working design for Vigilem Core, informed by MissionForm implementation and observable Planning Center behavior. The arrows show proposed Vigilem relationships. The evidence behind them belongs in [Engineering patterns](PATTERNS.md#planning-center-architecture-lessons-for-vigilem-core).

## People, assignments and scheduling

```mermaid
flowchart TD
  P["Person"] --> M["Department membership"]
  D["Department"] --> M
  M --> T["Company or team assignment"]
  M --> Q["Verified qualification"]
  T --> E["Scheduling eligibility"]
  Q --> E
  E --> S["Dated shift position"]
  S --> U["UnitID staffing view"]
```

A team assignment records where someone normally serves and in what role. A scheduled assignment fills a particular position for a particular time. A firefighter can belong to two departments. Evaluate qualifications, granting authority and assignment permissions in the department scheduling the shift.

## Workflow cards and qualification evidence

```mermaid
flowchart TD
  T["Proving Ground pathway template"] --> C["Member’s workflow card"]
  M["Department membership"] --> C
  C --> S["Current step and assigned reviewer"]
  S --> R{"Reviewer signs off?"}
  R -->|Yes| E["Dated qualification evidence"]
  R -->|Needs work| S
  E --> A["Roster qualification status"]
  E --> V["VISURA readiness view"]
```

## Decisions and next observations

| Proposed Vigilem decision | Evidence today | Next observation or test |
|---|---|---|
| Reference department membership across modules. Keep a durable organization ID separate from its display name. | The Riverbend workspace displayed Storyside branding and reported a successful connection to Vigilem Church. The founder deliberately chose these three labels to distinguish the layers at a glance. This verifies the authorization milestone only. | Trace a fictional person across People, Groups and Services. Record the identifiers and ownership of each relationship. |
| Give each workflow enrollment a persistent card ID and record its step, reviewer and transition history. | Design proposal. Card synchronization is unverified. | Advance one test card in each direction separately and check its identity, assignee and behavior on retry. |
| Model team membership, position eligibility and dated shift assignment separately. | Design proposal. | Observe what happens to past and future assignments when a test member changes team or role. Determine which changes require officer approval. |
| Recheck eligibility when a shift assignment changes. Preserve both parties’ agreement for a UnitID trade. | Mutual acceptance is a UnitID product rule. The cross-module qualification check is proposed. | Walk through a trade where a qualification expires between request and acceptance. Identify the deciding module and the evidence retained. |

## Keeping the board current

When a MissionForm change reveals or revises a cross-product relationship, update the affected arrow or decision row in the same PR. Link the source, test or reproducible observation in PATTERNS.md. Mark what was observed in Planning Center, what MissionForm proved, and what Vigilem still needs to decide. If work adds no architectural evidence, leave the board as it stands.
