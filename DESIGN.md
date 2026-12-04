---
name: BugFix
description: Find Bugs. Fix Code.
colors:
  bg-canvas: "#0b0d12"
  bg-surface: "#11141c"
  bg-elevated: "#171b26"
  bg-hover: "#1e2433"
  bg-inset: "#090b0f"
  text-primary: "#f4f6fa"
  text-secondary: "#a1acc2"
  text-muted: "#78849e"
  accent-primary: "#2563eb"
  accent-hover: "#3b82f6"
  danger: "#f43f5e"
  warning: "#f59e0b"
  info: "#38bdf8"
  success: "#10b981"
typography:
  heading:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.02em"
  body:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "0em"
  mono:
    fontFamily: "'JetBrains Mono', 'Fira Code', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.45
    letterSpacing: "0em"
rounded:
  sm: "6px"
  md: "8px"
  lg: "12px"
spacing:
  sm: "8px"
  md: "16px"
  lg: "24px"
components:
  button-primary:
    backgroundColor: "{colors.accent-primary}"
    textColor: "#ffffff"
    rounded: "{rounded.md}"
    padding: "0 14px"
    height: "36px"
  button-primary-hover:
    backgroundColor: "{colors.accent-hover}"
  button-secondary:
    backgroundColor: "{colors.bg-elevated}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.md}"
    padding: "0 14px"
    height: "36px"
---

## Overview

BugFix uses an **Operate-mode** enterprise developer aesthetic: crisp dark neutral layers, hairline borders, a single cobalt accent (`#2563eb`) reserved for primary actions and active states, and tabular monospace typography strictly for code, line numbers, and counts.

## Colors

- **Surfaces:** `#0b0d12` canvas, `#11141c` primary cards/sidebar, `#171b26` elevated controls, `#090b0f` inset code/status wells.
- **Text:** `#f4f6fa` primary, `#a1acc2` secondary, `#78849e` muted (maintaining >= 4.5:1 contrast on `#11141c`).
- **Semantic States:** `#f43f5e` (Critical/Bugs), `#f59e0b` (Warning/Unsupported/Outdated), `#38bdf8` (Low/Info), `#10b981` (Clean/Success).

## Typography

- **Sans (`Inter` / system-ui):** Carries all headings, navigation, labels, buttons, and descriptions using a fixed `rem` scale.
- **Monospace (`JetBrains Mono` / `Fira Code`):** Used strictly for Monaco Editor, code snippets, file extensions, and `tabular-nums` counts.

## Layout

- Fixed `256px` left sidebar on desktop (`> 960px`), collapsible off-canvas drawer on tablet/mobile.
- Sticky `60px` top bar with page title, subtitle, and engine status badge.
- Split-pane Code Analyzer (`1.35fr` editor / `0.95fr` results) collapsing to single-column below `1200px`.

## Elevation & Depth

- Subtle hairline borders (`rgba(255, 255, 255, 0.08)` to `0.14`) define hierarchy without heavy drop shadows or glowing halos.
- `box-shadow` is reserved for floating overlays (mobile drawer) and keyboard `:focus-visible` rings.

## Shapes

- `6px` for compact chips, code snippets, and line-jump buttons.
- `8px` for buttons, inputs, selects, and navigation items.
- `12px` for primary surface panels.

## Components

- Consistent `36px` control height across primary buttons, ghost buttons, and `<select>` dropdowns.
- Accessible `:focus-visible` rings on all interactive elements and `prefers-reduced-motion: reduce` support.
- Flat, hairline-separated finding rows inside category sections rather than deeply nested cards.

## Do's and Don'ts

- **Do** keep accent color strictly on primary CTAs, active nav items, and focus indicators.
- **Do** use `tabular-nums` on line numbers, character counts, and metric values.
- **Don't** add eyebrow/kicker badges above headings, gradient text, decorative blurs, or nested cards.
