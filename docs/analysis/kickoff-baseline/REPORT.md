# The Kickoff: Player 1 Martingale Baseline Simulation Report

## 1. Locked Baseline Rules & Invariants
- **Player & Game**: Player 1 on *The Kickoff* (`shuff:kickoff`).
- **Initial Buy-in**: `100.0` units (`1x = 1 unit`).
- **Progression**: Martingale 5-step (`1, 2, 4, 8, 16` units).
- **Worst-case Loss**: `-31.0` units (loss at step 5: `-(1 + 2 + 4 + 8 + 16)`).
- **Payout & Settlement**:
  - Colour win (`outcome === betSide`): `+1.3 × stake` net profit (`2.3 × stake` return).
  - Colour loss (opposite colour OR Draw `'D'`): `-1.0 × stake` net loss. Draw is a full loss for colour bets.
  - Step net P&L:
    - Step 1 win (`1x`): `+1.30`
    - Step 2 win (`2x` after `-1`): `+1.60`
    - Step 3 win (`4x` after `-3`): `+2.20`
    - Step 4 win (`8x` after `-7`): `+3.40`
    - Step 5 win (`16x` after `-15`): `+5.80`
    - Step 5 bust: `-31.00`
- **Base, Factor Set & Drop-Add**:
  - Collect first 6 colour outcomes (`'A'` or `'B'`) from start roll. Draws during base collection are skipped.
  - Next colour outcome is factor roll (`factor = X`, 1st colour outcome in factor set).
  - Step `k` (`0 ≤ k ≤ 4`, pattern index `k + 1`):
    - `repeatSide = (base[k + 1] === base[0]) ? factor : opp(factor)`
    - `betSide = opp(repeatSide)` (Player 1 bets against pattern continuation).
  - During betting:
    - Colour outcome appends to `factorColours` (`N` increments).
    - Draw outcome loses stake (`-stake`), advances step, but is excluded from `factorColours`.
  - When set finishes (WIN or BUST): `base = base.concat(factorColours).slice(-6)`.
  - Invariant checked: `base.length === 6` before every factor set.
  - Invariant checked: `sum(set.net) === finalBankroll - 100`.
- **Waits & Recovery**:
  - `waitWin = 0`, `waitBust = 0`, `recovery = 0`, `draw = off`.
- **Start Points & Wrap-Around**:
  - Separate start-point sessions: Roll 1, 2, 3, 4, 5 (never merged).
  - If a set is actively in `BETTING` when rolls exhaust, wrap around to roll 1 solely to finish that straddling set.

---

## 2. Summary Results

### 2.1 Canonical 223-Roll History (`data/betrplayr.json`)
Total rolls: 223 (84 Red, 93 Blue, 46 Draw)

| Metric | Start 1 | Start 2 | Start 3 | Start 4 | Start 5 | 5-Start Average |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Total Sets** | 61 | 60 | 60 | 59 | 59 | **59.8** |
| **Wins** | 57 | 56 | 56 | 55 | 55 | **55.8** |
| **Busts** | 4 | 4 | 4 | 4 | 4 | **4.0** |
| **Bust Rate** | 6.56% | 6.67% | 6.67% | 6.78% | 6.78% | **6.69%** |
| **Total Wagered** | 455 | 456 | 454 | 455 | 453 | **454.6** |
| **Net P&L** | **-8.80** | **-9.80** | **-10.10** | **-11.10** | **-11.40** | **-10.24** |
| **Ending Bankroll** | 91.20 | 90.20 | 89.90 | 88.90 | 88.60 | **89.76** |
| **Min Bankroll** | 55.40 | 54.40 | 54.10 | 53.10 | 52.80 | **52.80 (min)** |
| **Max Drawdown** | 56.90 | 56.90 | 56.90 | 56.90 | 56.90 | **56.90** |
| **ROI** | -1.93% | -2.15% | -2.22% | -2.44% | -2.52% | **-2.25%** |

### 2.2 Historical 128-Roll 4-Session Subset Cross-Check
Total rolls: 128 (Sessions 1–4)

| Metric | Start 1 | Start 2 | Start 3 | Start 4 | Start 5 | 5-Start Average |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Total Sets** | 36 | 35 | 35 | 34 | 34 | **34.8** |
| **Wins** | 33 | 32 | 32 | 31 | 31 | **31.8** |
| **Busts** | 3 | 3 | 3 | 3 | 3 | **3.0** |
| **Bust Rate** | 8.33% | 8.57% | 8.57% | 8.82% | 8.82% | **8.62%** |
| **Total Wagered** | 264 | 265 | 263 | 264 | 262 | **263.6** |
| **Net P&L** | **-29.40** | **-30.40** | **-30.70** | **-31.70** | **-32.00** | **-30.84** |
| **Ending Bankroll** | 70.60 | 69.60 | 69.30 | 68.30 | 68.00 | **69.16** |
| **Min Bankroll** | 49.80 | 48.80 | 48.50 | 47.50 | 47.20 | **47.20 (min)** |
| **Max Drawdown** | 62.50 | 62.50 | 62.50 | 62.50 | 62.50 | **62.50** |
| **ROI** | -11.14% | -11.47% | -11.67% | -12.01% | -12.21% | **-11.70%** |

### 2.3 Individual Recorded Sessions (Kept Separate)
Per-session wrap-around applied when active set straddles session end.

| Session ID | Rolls | Colours | Draws | Avg Sets | Avg Wins | Avg Busts | Avg Wagered | Avg MaxDD | Avg Net P&L |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **mw4y4o1bnovu** (S1) | 29 | 25 | 4 | 7.8 | 7.8 | 0.0 | 12.6 | 1.00 | **+10.86** |
| **mw4yhazzcgh3** (S2) | 24 | 20 | 4 | 4.6 | 4.6 | 0.0 | 24.2 | 3.80 | **+8.92** |
| **mw54dq90giw7** (S3) | 46 | 36 | 10 | 9.6 | 9.0 | 0.6 | 89.2 | 27.90 | **+2.34** |
| **mw54w8oxkkt7** (S4) | 29 | 22 | 7 | 6.4 | 6.4 | 0.0 | 23.6 | 7.00 | **+10.90** |
| **mw8l3ufsdvht** (S5) | 7 | 5 | 2 | 0.0 | 0.0 | 0.0 | 0.0 | 0.00 | **+0.00** |
| **mw8l7oea6k5o** (S6) | 57 | 44 | 13 | 12.0 | 12.0 | 0.0 | 74.8 | 7.00 | **+25.02** |
| **mw8lwn7avdv3** (S7) | 31 | 25 | 6 | 5.6 | 5.0 | 0.6 | 97.2 | 32.64 | **-1.06** |
| **Grand Total / Sum** | **223** | **177** | **46** | **52.4** | **50.4** | **2.0** | **326.6** | — | **+56.98** |

*Note on Session 5*: Only 5 colour outcomes recorded (`2 B, 3 A, 2 D`), which is fewer than the 6 colour outcomes required to establish the base pattern. Zero sets played; net is exactly `0.00`.

---

## 3. Set-by-Set Progression Breakdown (223-Roll Canonical)

### 3.1 Step Distribution Across Start Points

| Start Point | Step 1 Wins (+1.30) | Step 2 Wins (+1.60) | Step 3 Wins (+2.20) | Step 4 Wins (+3.40) | Step 5 Wins (+5.80) | Busts (-31.00) | Total Sets | Net P&L |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Start 1** | 26 (42.6%) | 14 (23.0%) | 7 (11.5%) | 6 (9.8%) | 4 (6.6%) | 4 (6.6%) | 61 | -8.80 |
| **Start 2** | 24 (40.0%) | 15 (25.0%) | 7 (11.7%) | 6 (10.0%) | 4 (6.7%) | 4 (6.7%) | 60 | -9.80 |
| **Start 3** | 25 (41.7%) | 14 (23.3%) | 7 (11.7%) | 6 (10.0%) | 4 (6.7%) | 4 (6.7%) | 60 | -10.10 |
| **Start 4** | 23 (39.0%) | 15 (25.4%) | 7 (11.9%) | 6 (10.2%) | 4 (6.8%) | 4 (6.8%) | 59 | -11.10 |
| **Start 5** | 24 (40.7%) | 14 (23.7%) | 7 (11.9%) | 6 (10.2%) | 4 (6.8%) | 4 (6.8%) | 59 | -11.40 |
| **Average** | **24.4 (40.8%)** | **14.4 (24.1%)** | **7.0 (11.7%)** | **6.0 (10.0%)** | **4.0 (6.7%)** | **4.0 (6.7%)** | **59.8** | **-10.24** |

### 3.2 Straddling-Set Wrap-Around Verification
At roll 223 (end of canonical sequence), all 5 start points were in state `BETTING` with step 3 resolved as a loss.
- In each start point, the active set wrapped around to `roll 1` (index `0`, outcome `'A'`).
- Step 4 bet stake `8` units was placed.
- In each case, `outcome === betSide` (`'A'`), winning `+1.3 × 8 = +10.4` units (net `+3.40` units after prior losses `-1 - 2 - 4 = -7`).
- The straddling set completed as a `WIN` at Step 4, and the simulation stopped immediately.
- Wrap-around rolls consumed: exactly 1 roll (`roll 1`).

---

## 4. Key Findings & Baseline Invariant Confirmation
1. **Mathematical Consistency**: `sum(set.net) === finalBankroll - 100` holds across every start and every session.
2. **Bust Clustering & Negative Net on Continuous Rollout**: Across the full continuous 223-roll sequence, 4 busts occur in each start point (`4 × -31 = -124.0` units), outweighing the `+113.8` to `+115.2` units won across the 55–57 winning sets, producing an average net of `-10.24` units.
3. **Session Fragmentation Effect**: When evaluated as 7 independent recorded sessions (where base pattern is reset per session), the 5-start average net is **`+56.98`** units because only 2 total busts occur across all sessions (Session 3 and Session 7), while Session 6 contributes `+25.02` and Session 1, 2, 4 contribute `+8.92` to `+10.90` each without a bust. Continuous concatenation forces base pattern transitions across session boundaries that alter bust timing.
