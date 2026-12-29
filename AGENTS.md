# Ukihashi (浮橋) — Agent Engineering & UI Guidelines

## Project Stack & Boundaries
- **Runtime & Build**: Electron + Vite + TypeScript (`strict: true`), Vitest for unit/integration tests.
- **Renderer Stack**: **React 18** (`^18.3.18`) + **Tailwind CSS 3** (`^3.4.17`) + `lucide-react`.
- **Path Aliases**: `@renderer/*` → `src/renderer/*`, `@shared/*` → `src/shared/*`, `@main/*` → `src/main/*`.
- **Do NOT** upgrade React or Tailwind major versions unless explicitly requested.

## Frontend & Design System (Mandatory)
Before creating or modifying any UI component, page, modal, card, or style under `src/renderer/`:
1. **Read `docs/DESIGN_STANDARD.md` first** and verify every UI delivery against its **11 pre-delivery redlines** (quiet native chrome, single top bar, ≤ 1 primary CTA per viewport, anti-border-hell, zero-lecture copy, Light/Dark parity, semantic tokens, motion tiers & one-light restraint, layout stability).
2. **Design Tokens & Primitives**:
   - Use existing `--ag-*` semantic CSS variables in `src/renderer/index.css` (`--ag-canvas`, `--ag-surface`, `--ag-subtle`, `--ag-elevated`, `--ag-hover`, `--ag-active`, `--ag-border`, `--ag-text`, etc.). Avoid hardcoded hex colors in TSX.
   - Reuse existing primitives in `src/renderer/components/MotionPrimitives.tsx` and `src/renderer/index.css` before introducing new animations.

## Adopting Tahoe UI (`github.com/bravohenry/tahoeui`)
Ukihashi absorbs Tahoe UI's **design language and selected component/hook patterns** without adopting its CLI or incompatible runtime dependencies:
- **Never run `npx tahoeui init` or `npx tahoeui add`** in this repository — Tahoe UI's CLI assumes React 19, Tailwind CSS 4 (`@theme` / `@custom-variant` / `@source`), `@ui-sdk/react`, and `ai@^7`.
- **When building or polishing interactive primitives** (buttons, tabs, segmented controls, selects, dropdowns, dialogs, tooltips, fluid hover lists, conversation threads, streaming reasoning/tool-call steps, inline approval cards):
  - Follow Section 6 of `docs/DESIGN_STANDARD.md` (monochrome ink-as-light with no decorative accent hue, tactile physical-keycap primary/send buttons, `28px`/`36px` control ladder with optical icon padding, loading buttons staying opaque under `aria-busy="true"`, Fast/Moderate/Slow motion tiers with faster crisp exits, fluid hover with keyboard/pointer gating, single-light active step, and non-jumping approval collapse).
  - If referencing or selectively porting a specific implementation pattern from `https://github.com/bravohenry/tahoeui/tree/main/source`, adapt it cleanly to Ukihashi's React 18 + Tailwind CSS 3 + `--ag-*` + `lucide-react` architecture (do not add `@ui-sdk/react` or `ai@^7` without explicit approval).
  - If a substantial portion of source code is adapted from Tahoe UI (MIT License), record attribution in `THIRD_PARTY_NOTICES.md` following the existing format.

## Verification
Run relevant checks after edits:
- `npm run typecheck`
- `npm test`
- `npm run build` (when changing renderer bundling or Electron main/preload code)
