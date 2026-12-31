# Tactical Instrument

## Direction

Technical app-shell for a live betting workbench. Macrostructure: **Command Deck**. Dense split-window hierarchy; graphite surfaces; amber primary/side A; cyan side B; restrained borders; no decorative enrichment.

## Tokens

`tokens.css` is the color, typography, spacing, shape, and motion source of truth. Outcome colors always pair with labels or symbols. Text on amber/cyan fills uses only `--color-on-accent`. Avoid gradients, shadows, fake browser chrome, emoji, and invented metrics.

## Typography

Bundle Barlow Condensed 600/700 for display, IBM Plex Sans variable 400/500/600 for body, and IBM Plex Mono 400 for technical values. Use tabular numbers. Preserve legibility at 522×828 and 390×900.

## Motion

Three primitives only: 120ms state tint, 180ms panel crossfade, urgent-alert opacity pulse. Reduced motion uses instant changes or crossfade ≤150ms; focus state is immediate.

## Responsive and accessibility contract

Page-level horizontal and vertical scrolling are forbidden at 600×800, 522×828, 390×900, 650×900, 760×900, and 960×900. Keep settings and recorder controls reachable. Every control needs visible focus and text/symbol state, not color alone. Use internal scrolling only for bounded panels.
