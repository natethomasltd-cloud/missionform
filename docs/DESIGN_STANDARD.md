# MF-DES-001 — MissionForm Platform Design Standard

Issued by the founder 2026-12-08. The directive below is his text. Engineering notes follow it; where they differ, the directive wins.

**Canonical references** (checksummed in CI)

- [`reference/design/volunteer-onboarding-mobile.png`](../reference/design/volunteer-onboarding-mobile.png)
- [`reference/design/weekend-recap-desktop.png`](../reference/design/weekend-recap-desktop.png)

---

## The directive

**Status:** Founder-directed
**Scope:** Entire MissionForm platform
**Duration:** Effective until explicitly superseded by the founder

The attached volunteer onboarding mobile interface and weekend recap desktop interface are the canonical UI/UX references for MissionForm. They are not merely inspirational examples.

All current and future MissionForm applications, modules, dashboards, administrative interfaces, volunteer experiences, settings, onboarding flows and reporting experiences must maintain this established visual and experiential language.

### Visual requirements

- Warm, neutral, off-white workspaces.
- Near-black charcoal navigation and prominent headers.
- Restrained, purposeful use of MissionForm orange.
- Clean white content surfaces with subtle neutral borders.
- Modest corner radii and minimal shadows.
- Modern sans-serif typography with clear hierarchy.
- Generous, intentional spacing.
- Simple and consistent line iconography.
- Restrained semantic colors for success, caution, required action and informational states.
- Accessible contrast and responsive layouts.

Preserve the existing exact typography, color and spacing tokens where available.

### Experience requirements

Leadership interfaces must prioritize decision-making, contextual metrics, actionable insights, information provenance and organizational visibility.

Volunteer-facing interfaces must prioritize hospitality, personal development, clear progress, encouraging language and an obvious next action.

Every screen should reduce cognitive load rather than increase it.

MissionForm should feel like thoughtfully designed ministry infrastructure, not generic administrative software or an AI-generated SaaS template.

### Engineering requirements

Establish and maintain a shared design system using centralized semantic design tokens and reusable components.

Standardize navigation, typography, buttons, forms, cards, tables, status indicators, progress indicators, empty states, loading states, error states and responsive behavior.

Individual modules may introduce purpose-specific layouts, but must remain recognizably MissionForm.

Preserve the separation between reusable engineering capabilities and industry-specific presentation. Shared architectural foundations with Vigilem must not result in shared customer-facing branding.

### Governance

Document this directive in the authoritative MissionForm repository and reference it during future implementation assignments.

Include visual consistency in acceptance testing and release reviews.

Do not independently reinterpret, redesign or replace the established design language. Material deviations require explicit founder approval.

Continue the currently authorized development scope. Do not initiate an unnecessary redesign or delay the current deliverable to construct an overly elaborate design system.

**Design principle:** Technology is not the mission. It should serve it.

---

## Engineering notes

**Tokens.** `src/app/tokens.css` (`--mf-*`) holds the exact values from the source files of the two screens. Use those, not colours sampled from the PNGs: screenshots shift colour. Components get built when a screen needs them, not ahead of time.

**Resolved (MF-D-22, MF-016): the app now matches.** History: The app was ported from the Riverbend prototype (MF-006): a top tab bar, sand neutrals, and the church's own colours (Riverbend teal and gold) on buttons, headers and progress. The references use a charcoal sidebar and header, warm white, and MissionForm orange. Nothing has been restyled, because two earlier founder rules meet this one:

1. "Preserve the Riverbend prototype experience" (Directive 001, priority 1).
2. Church colours are configuration, applied at runtime.

Proposed, awaiting the founder: MF-DES-001 governs the look; the prototype keeps governing the journey, lesson structure and words; a church shows through its name and logo, not through interface colours.

**Decided 2026-12-08 (MF-D-22).** MF-DES-001 governs the frame: layout, type, spacing, charcoal navigation, warm neutral pages. A church shows through its full-colour logo and its own colours, which replace MissionForm orange everywhere a church is in view (orange would clash with many churches' branding). Palettes are suggested from the logo or chosen by the church, and always adjusted to pass AA. The prototype keeps governing the journey, lesson structure and words. The shell was restyled to this in MF-016 (charcoal sidebar, warm page, church accent kept AA-safe by `src/lib/brand.ts`); logo upload and palette in MF-018.

**Since MF-016:** the prototype's names (`--teal`, `--card`, `--bg`...) are aliases onto `--mf-*` and the church accent (`--mf-accent`, `--mf-on-accent`, `--mf-accent-text`). Use the `--mf-*` names in anything new.

**The shared design layer (2026-12-08).** `src/app/ui.css` holds the components every screen uses, matched to the references: the page header (orange eyebrow, one title, actions on the right), the section card (title left, context right, a rule under it, rows divided by rules), tags, buttons, notices, form rows and the main-plus-side page layout. `src/components/ui.tsx` has `PageHead` and `Section`. New screens use these, not inline styles. `npm run check:ui` runs in CI and fails on raw colours, on the prototype's old colour names, and when inline styles go above the ceiling in `scripts/ui-baseline.json` (lower the ceiling whenever you remove some; it never goes up).

**Founder additions (2026-12-09, MF-D-34).** Card headers sit in a shaded band (`--mf-surface`) above the white body. A list inside a card shows at most six items and scrolls for the rest, with a "↓ N more" band; `src/components/list-limit.tsx` applies this to every `.rows`, `.list`, `.table-wrap` table, journey step list, invite pathway list and `[data-limit]` container, so new lists get it by using those classes.

**Things in the reference pictures that are sample content, not rules**

- *Path progress ("58% complete")* is worked out from finished steps when the screen is drawn. It is never stored and never compares people (MF-D-07).
- *Dates.* December 6–7 and December 14 are not a weekend and a Sunday in 2026. Use real dates in built screens.
- *Button heights* are 40 px and 32 px. On touch screens the target is at least 44 px.

## Visual acceptance check

Every pull request that changes a screen, and every release review, answers these with screenshots at phone and desktop width beside the matching reference.

- [ ] Recognizably the same product as the reference.
- [ ] Colours, type, spacing and radii come from `--mf-*`; no raw hex in components.
- [ ] The church's accent (MissionForm orange where no church is in view) marks the one thing that matters most; text on it passes AA.
- [ ] Status is words plus colour, never colour alone.
- [ ] Leader screens: what needs a decision comes first, numbers have context, every figure names its source.
- [ ] Volunteer screens: welcoming words, clear progress, one obvious next action.
- [ ] Empty, loading and error states are designed, in plain language.
- [ ] Contrast meets WCAG AA, focus is visible, touch targets are 44 px, nothing scrolls sideways on a phone.
- [ ] No Vigilem branding or fire-service wording.
- [ ] Any material deviation links to the founder's approval.
