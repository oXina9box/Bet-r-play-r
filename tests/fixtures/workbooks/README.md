# Betting test workbooks

Kickoff uses **Results**, **Test Options**, and **Test Results**. Other games use:

1. **Results** — the imported game history.
2. **Configurations** — edit blue cells. Basics, stakes, progression, pauses, payouts and Draw triggers are visible. Live metrics update for each slot. Expand advanced groups for pushes, rules, custom ladders and overrides.
3. **Config Results** — compare all slots, inspect the active strategy's settings and round-by-round ledger, and expand saved reviews.

Open the `.xlsx` file in Excel or LibreOffice Calc. If you generate an `.ods` copy, use that in Calc. Changes to the blue controls recalculate the results automatically; no macros are needed. Dollar amounts and stake units are labelled separately. Hidden calculation columns keep the result page clean.

## Kickoff test options

Kickoff keeps both players visible. Enter inputs in blue cells; P1 always bets Red and P2 Blue. Payouts are net profit per stake, excluding returned stake. Amounts are dollars in whole cents. Bankroll, starting wagers, payouts, and progression amounts begin blank; defaults apply only to behavior selectors.

**Player settings** (`B11:C18`) choose group size 5 or 6, bankroll, starting color wager, waits after wins/busts (0–5 rows), and optional entry conditions based on the other player’s completed color bet. `Always` begins on first history row. Other triggers are Win, Loss, or final-position Bust; choose Any position or exact position. `Start own group` uses a match to start and stay through that group; `One matching bet` requires fresh previous-row match for each bet; `Stay active after entry` latches after first match. Both gated players without an initiating completed bet remain idle. A wait skips exactly its next N history rows; matches during waits are ignored, not queued.

**Progressions** map array positions directly to a player’s own numbered bet positions (`A21:E27` for P1, `A29:E35` for P2). For a positive color stake, choose next wager after win/loss in that position’s row. Blank repeats current amount; explicit zero keeps color stake off; neither blank Draw nor Draw results alter color progression. Each player owns and funds their own Draw wager. Blank Draw is zero. First wager uses Starting color wager. Win action can end group or continue; final-position win always ends group, and final-position loss busts. Group size 5 uses positions 1–4; position 5 stays editable for later group-size changes, but is inactive and ignored until group size 6.

Every positive color win applies its win wait, including Continue group. Ended groups restart at position 1 with the selected next amount, not the starting wager. A zero-color position still settles its own Draw wager and consumes the position; the final zero-color position ends as Skipped. It does not select an after-loss wager, start a wait, or emit a Win/Loss/Bust trigger.

Color and Draw payouts (`B5:B6`) are net multipliers. Draw ties win each positive Draw wager while both color stakes lose. Profit target (`B7`) and loss limit (`B8`) are optional; blank/zero turns each off. Targets stop after settlement. If either player cannot fund own scheduled color plus Draw stakes, whole round remains unsettled and test stops.

Edits on **Test Options** recalculate **Test Results** without regeneration. Blank/zero player remains visible but inactive. Empty history has no result rows; when setup is Ready, summary shows Awaiting history, zero totals, active players’ starting bankrolls, and blank inactive-player bankrolls.

Refresh preserves V4 numbers, explicit zeros, blanks, dropdown values, and inactive fifth-position inputs. Older layouts are incompatible and retained in timestamped backups; their values are never mapped to V4 controls. Saved `.ods` takes precedence over `.xlsx`; `--no-convert` refuses refresh while `.ods` exists. Archive Kickoff S1 with `npm run store:tests -- --game kickoff --slot S1`; archive locks all controls. Store clears money cells and restores selector defaults. Close workbook before refresh or archive.

Historical replay describes supplied outcomes only, not future profitability.

## Other games

Slots S1–S5 start as one-player Flat, Martingale, Fibonacci, Win Press and Draw Protection examples. Slots S6–S10 start as two-player Split Draw, Cover 2u+, Cover 4u+, Momentum Flip and Dual Ladders. These are editable historical examples, not recommendations or forecasts.

Set **Active strategy** to TRUE on one slot. If several are TRUE, the leftmost wins; if none are TRUE, S1 is shown. The selector can also be edited manually.

## Store a review

Set **Lock & store result** to TRUE on each desired slot and run `npm run sync:tests`. Alternatively run `npm run store:tests -- --game sicbo --slot S6`; without `--slot`, the active slot is stored when no slots are flagged. An explicit slot is stored alongside any flagged slots. Close the workbook before running either command.

Each stored strategy receives a protected snapshot in `bet tests/saved/` and a frozen review on **Config Results**. Its slot resets to a flat ready template; its active rules and overrides are removed. Other slots remain unchanged. Sheet protection prevents accidental edits, not deliberate changes by someone who unprotects the workbook.

## Create and refresh

Close the workbook before refreshing:

```sh
npm run generate:tests -- --source-dir "live results"
npm run sync:tests
```

Refresh remembers the existing workbook's source file. An explicit source directory overrides that setting. Saved `.ods` inputs take precedence over `.xlsx`. Refresh upgrades older layouts, keeps a timestamped backup, and refuses open-file locks. For other games, it preserves scenarios, custom ladders, rules and overrides. A disappearing or empty source cannot erase populated history.

Source filenames: `Sic_Bo_Results.xlsx`, `The_Kickoff_Results.xlsx`, `Teen_Patti_Results.xlsx`, `Baccarat_Results.xlsx`. Master files are read-only. Missing masters create an empty workbook marked **Awaiting history**. Baccarat waits for the master producer to supply its history.

Explicit CSV or application backup import:

```sh
npm run generate:tests -- --game kickoff --source "/absolute/path/to/master.csv"
npm run generate:tests -- --game kickoff --source "/absolute/path/to/betrplayr.json"
```

Other games support `--capacity 1000` for additional prepared formula rows and `--rule-slots 24` for more rule rows per scenario. Kickoff prepares one result row per imported round. Refresh automatically makes room for additional historical rounds. Close and refresh after adding history. Limits are checked, never silently truncated.

`--no-convert` generates `.xlsx` without invoking LibreOffice. Other games also write CSV snapshots under `csv/<game>_Tests/`, one file per scenario plus a comparison. They do not recalculate by themselves.

## Other games: common settings

- **Unit:** dollar value of one unit. **Increment:** minimum stake increment in units. Starting bankrolls are dollars.
- **Players:** one player may bet only one color plus Draw. Two players: P1 owns A, P2 owns B, either or both can fund Draw. No transfers or borrowing.
- **Color selection:** `fixed`, `swap1`, `swap2`, `dual`, `trend2`, `cover2`, `cover4`, `cover_quarter` and `momentum`. Cover, momentum and dual require two players; cover places an opposite-side wager when the leader reaches its threshold.
- **Ladder:** `double`, `linear`, `fib`, `gentle` (1,2,3,6,12), `partial` (1,2,3,5,8), flat or custom. After-win/loss controls determine movement.
- **Fibonacci:** `1,1,2,3,5,8…`; after-loss `up 1`, after-win `down 2` is configurable. Custom values belong in **Configurations → Advanced: Ladders**, contiguous and positive; the final listed value repeats.
- **Pause:** preserves ladder position. `winPause`/`lossPause`/`pushPause` pauses after applying that progression action. `enter` resumes; `reset` resumes at the starting stake.
- **Caps:** before a scheduled bet exceeds the cap, repeat clamps, reset restarts, or pause sits out. Uncapped ladders have no hidden ceiling, but unsafe arithmetic stops the test.
- **Draw modes:** `high` uses the color stake threshold; `streak` uses the preceding same-color run; `cold` uses consecutive leader losses; `gap` uses consecutive non-Draw outcomes. Trigger count and Draw win-pause control cycle entry.
- **Targets:** profit/loss targets stop future wagering after a settled round; they may overshoot. Insufficient cash stops the entire scenario before that round is wagered.

## Rules and timing

Lower numeric priority wins within each lane/phase. Two conditions in one row mean AND; separate rows provide alternatives. Entry and stake phases inspect completed previous rounds. After rules inspect the just-settled round and control the next bet. An after rule replaces the normal after-win/loss/push action.

`observedA`, `observedB`, `observedD` count actual game outcomes. `betA`, `betB`, `betD` count only placed bets. Skipped bets never become losses. Pushes return stake and break consecutive win/loss counters.

**Third possible win:** threshold 3 with timing `entering` requires two completed wins. **After third win:** threshold 3 with timing `after` requires three completed wins. Neither predicts the next result.

**Delayed Blue entry:** choose two players/fixed mode; B enabled/start paused. Add an entry rule targeting B, action `enter`, conditions `betA losses >= 1` AND `betA stake >= 2`, timing `after`. Blue remains active after entering unless another rule pauses it.

**Independent Draw ladder:** enable D, mode `progression`, select ladder, configure win/loss changes. For down-two then pause, choose win action `down`, value `2`, and Pause after win TRUE. Add an entry/enter rule to resume saved position. For example, `observedD losses >= 3` waits for three completed non-draw outcomes; this is different from three losing color wagers.

## Draw protection

Choose D enabled / mode `protection`. Activation is the largest current color stake; protected exposure is the combined current color stake multiplied by the selected percentage. Sizing includes Draw commission and rounds upward to the configured stake increment. Manual color overrides update the protection amount; a manual Draw override replaces protection.

For example, gross Draw odds 5.8 require Draw stakes $1/$2/$4 to fully protect color stakes $4/$8/$16 before commission. Protection is calculated fresh each round. It has no saved growing Draw ladder. Opposite-color wins still lose both bets.

## Manual bets and new scenarios

Expand the history detail columns on **Results** to copy the original round key. Add it to a prepared row in **Configurations → Advanced: Overrides**. Supply scenario ID. Blank amount is automatic; zero sits out. A positive outside-ladder bet requires that lane's explicit next step. Invalid amounts, duplicate overrides, prohibited cross-bets, or insufficient cash do not bypass simulation controls.

Duplicate a configuration column on **Configurations**, assign a unique Excel-safe scenario ID, and add matching custom ladder/rule/override rows. Close and refresh to build that scenario's ledger. Rename related IDs consistently; orphaned inputs are rejected rather than discarded. Insert/copy prepared input rows as needed and refresh to rebuild expanded rule ranges. Keep the advanced section headings intact when inserting rows.

## Payouts and verification

Other games require you to enter and confirm enabled-market payouts before financial tests run. Their gross decimal payouts include returned stake; commission is a percentage of winnings excluding returned stake.

Kickoff ties lose colors. Sic Bo triples lose Big/Small and win the optional Any Triple market. Teen Patti/Baccarat ties push side bets. Their displayed labels use actual market names.

```sh
npm run test:betting
npm run verify:tests
npm test
```

`verify:tests` opens isolated headless Calc instances and compares actual recalculated wagers, payouts and bankrolls with the independent JavaScript simulator, including rule/override cases, four-game settlement and edits made inside Calc. Verification requires LibreOffice and its Python UNO module.

Historical results describe the selected history only. They do not establish future profitability.
