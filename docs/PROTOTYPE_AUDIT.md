# Riverbend prototype audit (MF-001)

The approved prototype is `reference/riverbend/index.html` (checksum in `reference/riverbend/SHA256`). This audit lists every screen, flow, data shape and rule in it and maps each to the MissionForm task that delivers it, so nothing in the approved experience falls through.

Status as of 2026-12-08 (main after MF-022):
- **Built**: in `main`, tested.
- **Partly**: the foundation is built; the prototype's screen or behaviour isn't yet.
- **Planned**: covered by a task that hasn't started.
- **Gap**: no task clearly covered it. All four were decided on 2026-12-08 (section 5).

## 1. Screens

The prototype has five tabs. "The journey" is a guided tour for founder review; the other four are perspectives a signed-in person sees.

| # | Screen | What it shows | Task | Status |
|---|---|---|---|---|
| S1 | The journey (tour) | Six stages plus invitation, each linking to the screen that shows it | Reference only; becomes onboarding help in MF-038 | Planned |
| S2 | Volunteer · invitation | Church name, personal invite from the ministry leader, pastor's welcome video, "Six stages, at your pace", Yes / Not right now | MF-016 (volunteer side), MF-017 (leader sends it) | Built (MF-016): church, the leader and mentor by name, the six-stage promise, Yes / Not right now. Pastor’s video waits for uploads (MF-011); the leader sending it is MF-017 |
| S3 | Volunteer · home | "Hi Jordan. You're in Belong. 2 things left in this stage. No rush." Stages listed; current one open; each step Done / 8 min / Open | MF-016 | Built (MF-016): headline in the reference’s words, progress from finished steps, stages with the current one open, one next action, step back |
| S4 | Volunteer · lesson | Source document, why it matters, the heart behind it, how we do it here, what it looks like (photo), a real situation with choices and feedback, reflection box, source citation | MF-016; content shape MF-012; photos MF-011 | Built (MF-016): the seven parts from the church’s approved words only (unapproved lessons say so), the situation to tap through, reflection, source. Photos wait for MF-011 |
| S5 | Volunteer · step detail | Welcome video, meet your mentor, shadow Sunday (date, arrive early), reflection, leader conversation, first Sunday, refresher, "I might be interested in leading", custom step | MF-016; shadow dates MF-021 | Built (MF-016) for every step kind, in the prototype’s words; shadow dates come with MF-021 |
| S6 | Volunteer · procedure update | Banner for people already serving: "Side doors now staffed…", "I've read this" | MF-017 (acknowledgments), MF-022 (what changed) | Built (MF-017): banner for people serving, "I’ve read this" |
| S7 | Mentor | Mentor picker; each mentee with stage, status (Learning / Shadowing soon / Serving or ready), their reflections, shadow date, past feedback; write feedback with "ready for a conversation" tick | MF-017 | Built (MF-017): mentees with stage, status, reflections and notes; feedback with "ready for a conversation" |
| S8 | Ministry leader · lanes | Ministry filter; people in six stage lanes | MF-017 | Built (MF-017): ministry filter, six stage lanes, who is waiting or said not right now |
| S9 | Ministry leader · ready for a conversation | People their mentor suggested; mentor's words; "Safeguarding not complete" flag; Record conversation | MF-017 | Built (MF-017): mentor-suggested people first, safeguarding flag |
| S10 | Ministry leader · record conversation (dialog) | Notes visible to leader and mentor; "ready for a first Sunday" tick; "your judgement, not a test result" | MF-017 | Built (MF-017): notes, ready or not yet; ready refused while safeguarding is incomplete |
| S11 | Ministry leader · shadowing coming up, mentors | Upcoming shadow Sundays; assign or change a mentor | MF-017; schedules MF-021 | Built (MF-017): changing mentors; shadow Sundays picked by the volunteer and confirmed by the mentor (MF-D-25); reading Planning Center schedules comes with MF-021 |
| S12 | Ministry leader · encourage someone | Prompts ("Jordan reached the role lessons. A short note goes a long way.") and a note dialog | MF-017 | Built (MF-017) (MF-D-19) |
| S13 | Ministry leader · Next Gen safeguarding | Per person: background check (from Planning Center), policy signed, training; "Lessons finished do not change these" | MF-017; background checks MF-021; policy forms MF-052 | Built (MF-017): background check only from Planning Center (MF-021 fills it), policy and training recorded by the leader with name and date |
| S14 | Ministry leader · procedure updates | Who has read each update, who hasn't | MF-017, MF-022 | Built (MF-017) |
| S15 | Ministry leader · future leaders | People who said they might like to help others start | MF-017 | Built (MF-017) (MF-D-19) |
| S16 | Administrator · pathways | Pathway picker; six stages with steps; turn a step off; add a custom step; required safeguarding steps can't be turned off | MF-015 | Built: edit, add, remove, reorder, preview, publish, copy for another role, archive (MF-015). Required safeguarding steps that can't be removed come with MF-017 |
| S17 | Administrator · knowledge library | Documents with ministry, status, last revised, owner; "only approved documents are used" | MF-010 | Built (PR #2, #7, #8) |
| S18 | Administrator · publish a procedure update | Send an update to people serving on a pathway | MF-022, MF-017 | Built (MF-017) (from the leader view); from a changed document, with what it teaches and who is on it (MF-022) |
| S19 | Administrator · Planning Center fit | Which Planning Center data the Playbook reads and why (investigation only) | MF-019 (verify), MF-021 (read) | Planned |
| S20 | Shell | Church name and colours, perspective tabs, saved notice | MF-006, MF-018, MF-036 | Built: MF-DES-001 frame with the church’s accent (MF-D-22, MF-016); logo upload and palette from the logo (MF-018) |

## 2. Flows

| # | Flow | Task | Status |
|---|---|---|---|
| F1 | Leader invites a person by name → person accepts, or declines and the leader is told kindly | MF-016, MF-017 | Built (MF-017): leader invites by name with a personal word; the volunteer answers; decline shows to the leader calmly |
| F2 | Volunteer works through stages in order; steps within a stage in any order | MF-014, MF-016 | Built in the engine (PR #9) |
| F3 | Open a lesson → pick an answer to the situation → see feedback → write a reflection → mark done | MF-016 | Built (MF-016) |
| F4 | Mentor reads reflections, writes feedback, may suggest a leader conversation | MF-017 | Built (MF-017) |
| F5 | Leader has the conversation → records notes → confirms ready, or not yet | MF-017 | Built (MF-017) |
| F6 | Leader conversation and first Sunday can't be completed until the leader confirms | MF-014, MF-017 | Built: recording "ready" marks the leader conversation done, and the first Sunday is refused until then (MF-017) |
| F7 | Next Gen: confirmation blocked until background check, policy and training are complete | MF-017 | Built (MF-017) |
| F8 | Admin turns a step off or adds a custom step; it applies to that pathway | MF-015 | Built: changes reach new people; an admin can move everyone, recorded (MF-015) |
| F9 | Admin publishes a procedure update → people serving acknowledge → leader sees who has | MF-017, MF-022 | Built (MF-017) |
| F10 | A person moves through more than one ministry without repeating the foundations | MF-014 | Built (PR #9) |
| F11 | Knowledge is drafted, reviewed by a named approver, approved, and only then used | MF-010, MF-012 | Built (PR #2, #7, #8) |

## 3. Data shapes

| Prototype | Where it lives | Status |
|---|---|---|
| `PEOPLE` (name, ministry, mentor, title) | `people`, `church_memberships`, `enrollments.mentor_person_id`; matched to Planning Center People by ID by the import (MF-021, 0026) | Built |
| `MIN` (ministry, role name, leader, needs safeguarding) | `ministries`, `teams`, `serving_roles`, ministry roles in `church_memberships` | Built, except the safeguarding flag (MF-017) |
| `STAGES` (six stages with descriptions) | Pathway definition JSON (`pathway_versions.definition`) | Built |
| Step types: welcome, lesson, mentor, shadow, reflect, convo, first, refresh, lead, custom | Activity `kind` in the definition; who records it comes from `activity_recorder()` | Built for recording; screens per type are MF-016 |
| `L` lessons (why, heart, how, practice, situation with options and feedback, reflect, source) | `knowledge_revisions.body` lesson shape; templates in `templates/*.v1.json` | Built |
| Progress `done` | `activity_events` (append-only); state computed by `pathway_progress()` | Built |
| `inv` (invitation accepted) | `enrollment_responses` (append-only: accepted, declined, stepped back) | Built (MF-016) |
| `ref` (reflections), `sc` (situation answers, unscored) | `reflections` (append-only, the person’s own words); situation answers are never stored | Built (MF-016) |
| `fb` (mentor feedback, ready suggestion), `notes` | `journey_notes` (invitation, feedback, encouragement; append-only; feedback readers set by the church) | Built (MF-017) |
| `confirmed` | `readiness_confirmations` (append-only, named person and date) | Built (MF-017) |
| `safe` (background, policy, training) | `safeguarding_records` (source `planning_center`), filled by the import when Planning Center's flag changes; never our own check | Built (MF-017, MF-021) |
| `acks`, `updates` | `procedure_updates` (optionally naming the changed document), `update_acknowledgments` | Built (MF-017, MF-022) |
| `shadow` date | `shadow_plans` (volunteer asks, mentor confirms; append-only); later checked against Planning Center Services schedules | Built (MF-017); MF-021 |
| `leadInterest` | The pathway's "interested in leading" step, done | Built (MF-017) |
| `cfg.off`, `cfg.custom` | Edits to a draft version, published as a new version; moves in `enrollment_moves` | Built (MF-015) |
| `DOCS` | `knowledge_records`, `current_knowledge` view | Built |

## 4. Rules the prototype states

| Rule (prototype wording) | Enforced by | Status |
|---|---|---|
| "This is practice, not a test. Nothing is scored." / "Feedback is words, never a score." | No score, rank, rating or percent column can exist (integrity test); progress has states, never numbers (pathways test) | Built |
| "You decide, after you talk." Readiness is the leader's judgement | `readiness_confirmations` names the person and date; append-only | Built in schema; screen MF-017 |
| "Only approved documents are used in lessons and answers." | `current_knowledge` view; named approvers | Built |
| "Every change keeps a revision history." | Immutable approved revisions; new revision supersedes | Built |
| "Required for this pathway (not configurable). Set by elder-approved policy." | Safeguarding is required by the ministry, outside the pathway, so no pathway edit can remove it | Built (MF-017) |
| "Lessons finished do not change these." (safeguarding separate from learning) | `guard_readiness()`: ready refused until all three items are complete; lessons never touch them | Built (MF-017) |
| "Status comes from Planning Center background checks." Never stored or re-run here | `safeguarding_records`: background checks only with source Planning Center, never by a person | Built (MF-017); filled by the Planning Center import (MF-021, 0026) |
| "Six stages, at your pace." "You can step back any time." | Stages and order built; stepping back is an answer, kept, and starting again keeps what was done | Built (MF-016) |
| "Turning a step off removes it for everyone on that pathway." | People stay on the version they started; admins may move everyone, recorded in `enrollment_moves` | Built (MF-015) |
| One church's data never seen by another | Row-level security, tested on every deploy | Built |

## 5. Gaps and differences: decided 2026-12-08 (MF-D-19)

The founder accepted all four recommendations below; the tasks named now carry them as acceptance criteria.

1. **Turning a step off.** The prototype says it "removes it for everyone on that pathway". The build pins each person to the version they started (MF-D-06), so a published change reaches new people only. Options: keep pinning (history never moves, people mid-way aren't surprised), or let admins choose to move everyone on the pathway to the new version, recorded as a new enrollment version. Recommendation: keep pinning, add the opt-in move in MF-015.
2. **Background checks and signed policy.** MF-021's read-only sync lists people, campuses, teams, positions and schedules, not background checks; signed forms are in MF-052 (Later). The prototype's Next Gen gate depends on both. Recommendation: add background-check status to MF-021 and let a leader mark the policy signed by hand in MF-017 until Forms arrive.
3. **Encourage someone and future leaders.** Leader notes to volunteers and "I might be interested in leading" aren't named in any task. Recommendation: fold both into MF-017 (leader view), since both are small and the prototype shows them on the leader screen.
4. **Invitation.** Leader-sends and volunteer-accepts are implied by MF-016 and MF-017 but not stated. Recommendation: name it in MF-017's acceptance criteria.

## 6. How this audit stays true

Each MF task's acceptance in Studio OS is checked against the rows above that name it. When a task ships, its rows move to Built in the same pull request.
