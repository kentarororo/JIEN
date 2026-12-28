---
name: design-system
description: Visual language and UI implementation rules for JIEN. Use whenever designing, building, or reviewing an Expo Router screen, shared component, navigation treatment, theme token, typography, spacing, color, or interaction state.
---

# JIEN design system

Apply the chosen token set from `src/theme/` rather than embedding visual values in screens.

## Required workflow

1. Read the current tokens and component primitives before editing UI.
2. Do not build a product screen until the initial visual direction has been approved and recorded here.
3. Reuse shared components before adding one-off screen styles.
4. Include loading, empty, error, offline, disabled, pressed, and focus states wherever they apply.
5. Prefer platform-native behavior, restrained motion, strong hierarchy, and decoration only when it improves comprehension.
6. Verify light and dark themes, dynamic type, contrast, reduced motion, and touch targets of at least 44 by 44 points.
7. Apply `docs/product-voice.md` to every user-visible label, status, empty state, error, notification, and AI disclosure.

## Product voice

Use direct product language in the order **state → consequence → action**.

- Keep JIEN as a product name, not a character. Do not write copy that says JIEN will
  guide, carry, keep, build, recommend, wait, or understand on the user's behalf.
- Prefer verifiable outcomes over reassurance: `No records were deleted` rather than
  `Your data is safe`.
- Avoid generic assistant and motivational language such as `next small win`, `when you
  are ready`, `starts here`, `at a glance`, or `make it your own`.
- Name the affected record or process and the next available action.
- Preserve precise safety, privacy, consent, billing, and medical limitations.
- Run the copy-quality harness and update it when a repeated failure mode is found.

## Ken's design direction (5 Nov 2026)

Decided by Ken after Grok's UI audit (#59). These override older visual choices.

1. **Human-centred, Apple-in-its-prime.** Clarity, deference to content, depth only
   where it explains. Calm, quiet, generous whitespace; the data is the hero.
2. **Flatter lists over nested cards.** Grouped lists with hairline dividers, like
   iOS Settings and Health. A card only when it is a genuinely separate object.
   The warm palette can stay, but quieter: fewer tinted surfaces.
3. **Minimal text.** No uppercase eyebrow labels above titles by default; add one only
   when the screen would be ambiguous without it. No explanatory sub-copy under every
   heading, no "AI" filler, no motivational lines. If a label can go, it goes.
4. **Food hero: logged first, with the target in view.** Show calories logged as the
   big number, a progress ring or bar toward the target, and "x left" as a quiet
   secondary value next to it. Same pattern for protein. Never show a macro without
   its target.

## Approved tokens

Direction: **Warm Utility**, softened with pastel cream, royal-brown, and restrained wood accents.

| Group | Token | Approved values |
| --- | --- | --- |
| Color | `colors.*` | Semantic light/dark roles in `src/theme/tokens.ts`; WCAG AA text/background pairs |
| Type | `typography.*` | `12/16`, `14/20`, `16/24`, `18/24`, `22/28`, `28/34`, `36/42` |
| Weight | `fontWeight` | `400`, `500`, `600`, `700` |
| Spacing | `spacing.*` | `4`, `8`, `12`, `16`, `20`, `24`, `32`, `40`, `48` |
| Radius | `radii.*` | `8`, `12`, `16`, `24`, full pill |
| Controls | `controls.*` | 44-point minimum target, 48-point standard height |
| Elevation | `elevation.floating` | One shadow recipe for floating surfaces only |

`pnpm typecheck` runs the design-token check before TypeScript. Screen and shared-component source must not add raw colours, font sizes, spacing, radii, shadows, or unsupported weights.

### Color

Use semantic tokens from `src/theme/tokens.ts` only.

- Light: canvas `#F7F1E7`, surface `#FFFBF5`, raised surface `#FFFDF9`, primary text `#2B211B`, secondary text `#6E6056`, border `#E4D7C8`, royal-brown action `#71452F`, pastel brown `#E8D3C2`, wood accent `#B98462`.
- Dark: canvas `#17120F`, surface `#211A16`, raised surface `#2A211B`, primary text `#F7EFE4`, secondary text `#BDAEA1`, border `#49392F`, royal-brown action `#D7A47E`, pastel brown `#4A352A`, wood accent `#AA7554`.
- Semantic feedback: sage success, ochre warning, muted terracotta danger. Do not use accent colors as decoration.
- Follow the OS theme by default and allow an explicit light/dark override. Dark mode is separately mapped, never mechanically inverted.

### Typography

Use the platform system face (SF Pro on iOS, Roboto on Android) and dynamic type. Scale: caption `12/16`, label `14/20`, body `16/24`, body-large `18/24`, section `22/28`, title `28/34`, display `36/42`. Use weights 400, 500, 600, and 700. Use tabular numerals for loads, reps, calories, and macros.

### Layout

- Spacing: `4, 8, 12, 16, 20, 24, 32, 40, 48`.
- Radius: `8` compact controls, `12` buttons and inputs, `16` cards, `24` sheets. Use full pills only for chips and statuses.
- Minimum touch target: 44 by 44 points.
- Use one subtle shadow only for floating surfaces; prefer borders and tonal separation elsewhere.

## App shell (issue 207)

- Tab bar: icon plus a short label; the selected tab is the accent colour with a filled icon, no tinted pill. It sits above the home indicator and hides while the on-screen keyboard is up.
- Each tab opens with a large title (`typography.title`, 28/34) that scrolls away with the content, and at most one action at its top right. The screen's primary action lives in the footer, in thumb reach.
- Installed web app: the status bar, overscroll and launch screens use `colors.canvas` for the active theme. Shell rules live in `src/lib/ui/app-shell.ts`; regenerate the iPhone launch screens with `scripts/generate-splash-screens.mjs` when the icon or canvas changes.

### Motion and states (issue 206)

- **Loading:** tab screens show `ScreenSkeleton` (from `src/components/motion.tsx`) shaped like their content, not a spinner panel. Errors keep `StatePanel` with Try again.
- **Pressed:** every pressable uses `pressedFeedback` from `ui.tsx` (opacity 0.7, scale 0.98), applied on touch-down.
- **Transitions:** native stacks keep the platform's own push and sheet movement. On the web, `WebScreenTransition` slides pushed screens in, raises sheets and slides the previous screen back. Durations live in `src/lib/ui/motion.ts`; keep them at or under 300 ms.
- **Big numbers:** calories and macros use `AnimatedNumber`, which settles onto the new value after a log. The text is always the real value.
- **Reduced motion:** every animation checks `useReducedMotion` and stays still when the system asks.
- **Web animations run as CSS keyframes** declared in `StyleSheet.create` (React Native Web ignores inline keyframes). Don't drive web motion from `Date.now()` frames: tests hold the clock.
- **Empty states:** `EmptyState` — one short sentence and the one action that fills the space. Leave the action out when the screen's primary action is already pinned in reach.
