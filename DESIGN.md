---
version: 1.0
name: Northstar Obsidian Quant
description: A high-density, machined-dark quantitative research workbench with specular glass surfaces, telemetry typography, and precision mint-emerald accents.
colors:
  primary: "#5CE1A6"
  primary-strong: "#38C98A"
  primary-muted: "rgba(92, 225, 166, 0.14)"
  secondary: "#38BDF8"
  tertiary: "#64748B"
  neutral: "#070B0E"
  surface: "#0F161B"
  surface-elevated: "#151F26"
  on-surface: "#F8FAFC"
  on-surface-muted: "#94A3B8"
  border: "rgba(255, 255, 255, 0.08)"
  border-specular: "rgba(255, 255, 255, 0.14)"
  muted: "#64748B"
  success: "#5CE1A6"
  warning: "#FBBF24"
  error: "#F87171"
typography:
  headline-display:
    fontFamily: "Inter"
    fontSize: 22px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: "-0.02em"
  headline-lg:
    fontFamily: "Inter"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: "-0.015em"
  headline-md:
    fontFamily: "Inter"
    fontSize: 15px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: "-0.01em"
  headline-sm:
    fontFamily: "Inter"
    fontSize: 13px
    fontWeight: 600
    lineHeight: 18px
    letterSpacing: "0em"
  body-lg:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 450
    lineHeight: 20px
    letterSpacing: "0em"
  body-md:
    fontFamily: "Inter"
    fontSize: 13px
    fontWeight: 450
    lineHeight: 18px
    letterSpacing: "0em"
  body-sm:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 450
    lineHeight: 16px
    letterSpacing: "0em"
  label-lg:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: "0.02em"
  label-md:
    fontFamily: "Inter"
    fontSize: 11px
    fontWeight: 600
    lineHeight: 14px
    letterSpacing: "0.04em"
  label-sm:
    fontFamily: "JetBrains Mono"
    fontSize: 10px
    fontWeight: 500
    lineHeight: 14px
    letterSpacing: "0.06em"
  code-md:
    fontFamily: "JetBrains Mono"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: "-0.01em"
  code-sm:
    fontFamily: "JetBrains Mono"
    fontSize: 11px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: "0em"
rounded:
  none: 0px
  sm: 4px
  md: 6px
  lg: 10px
  xl: 12px
  full: 9999px
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "#06130D"
    typography: "{typography.headline-sm}"
    rounded: "{rounded.md}"
    padding: "7px 14px"
    height: 34px
  button-primary-hover:
    backgroundColor: "{colors.primary-strong}"
    textColor: "#06130D"
    typography: "{typography.headline-sm}"
    rounded: "{rounded.md}"
    padding: "7px 14px"
    height: 34px
  button-secondary:
    backgroundColor: "{colors.surface-elevated}"
    textColor: "{colors.on-surface}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.md}"
    padding: "6px 12px"
    height: 32px
  button-tertiary:
    backgroundColor: "transparent"
    textColor: "{colors.on-surface-muted}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.sm}"
    padding: "4px 8px"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.on-surface}"
    typography: "{typography.body-md}"
    rounded: "{rounded.lg}"
    padding: 16px
  input:
    backgroundColor: "#0A1014"
    textColor: "{colors.on-surface}"
    typography: "{typography.code-md}"
    rounded: "{rounded.md}"
    padding: "7px 12px"
  chip:
    backgroundColor: "{colors.primary-muted}"
    textColor: "{colors.primary}"
    typography: "{typography.code-sm}"
    rounded: "{rounded.sm}"
    padding: "3px 8px"
---

# Northstar Obsidian Quant

## Overview

Northstar Research is an institutional-grade quantitative strategy workbench engineered for maximum information density, tactile depth, and zero wasted vertical chrome. Inspired by **Linear**, **TradingView**, and **Raycast**, the interface pairs deep obsidian micro-dot canvases with machined dark-slate panels, top-edge specular highlights, and razor-sharp monospace telemetry. At least 75% of a `1440x900` viewport must remain dedicated to interactive charts, KPI ribbons, and signal tables above the fold.

## Colors

- **Primary (`#5CE1A6`):** High-luminance electric mint reserved strictly for the single primary `Run analysis` CTA per view, active navigation highlights, and positive return series.
- **Primary Strong (`#38C98A`):** Pressed and hover state for primary mint controls.
- **Primary Muted (`rgba(92, 225, 166, 0.14)`):** Subtle translucent wash for active sidebar rows, selected range pills, and positive telemetry badges.
- **Secondary (`#38BDF8`):** Cool quantitative cyan used exclusively for secondary comparison curves (e.g., Put payoff curves, benchmark overlays, or upper Bollinger/Z-score thresholds).
- **Neutral (`#070B0E`):** Deep obsidian base canvas overlaid with a subtle
