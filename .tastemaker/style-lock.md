# Style lock — Bet-R Play-R

Status: approved by the rebuild plan. Direction: Tactical Instrument; macrostructure: Command Deck; app-shell / technical. Target: dense split-window use at 522×828 and 390×900.

- Palette: graphite surfaces, amber primary/side A, cyan side B; exact values in `tokens.css`.
- Type: Barlow Condensed 600/700 display, IBM Plex Sans variable 400/500/600 body, IBM Plex Mono 400 numeric/technical.
- Motion: 120ms state tint, 180ms panel crossfade, urgent opacity pulse; reduced-motion ≤150ms crossfade or instant.
- Shape: 2px/4px/8px radii; 2px micro-step plus 4px spacing base.
- Contrast matrix required: text/bg 16.33, text/surface 14.98, text/border 10.81, bg/accent 9.15, bg/side-b 9.22, surface/accent 8.39, surface/side-b 8.45, muted/bg 7.77, muted/surface 7.13, win/surface 8.42, loss/surface 5.81, warn/surface 10.27, draw/surface 6.66, focus/bg 11.74. Re-run scanner against actual tokens before claiming verification.
- No external references viewed. Font files and licenses are bundled in `web/fonts/`.
- Preserve keyboard access, visible focus, semantic labels, and no page-level scrolling at listed viewport sizes.
