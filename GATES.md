# Gates: Sic Bo recorder cleanup, reliability, all-games Watch winner, and New Session fix

OWNS: js/screen.js, js/capture.js, js/app.js, js/games/sicbo.js, js/vision.js, index.html, styles.css, ocr.js, test/**

Scope: Remove Sic Bo history calibration UI, make Watch winner reliable across consecutive rounds on all four games (including rotated vertical monitors), and fix New Session deadlock.

- [x] G1: Sic Bo Visual Recorder has no history calibration UI or Start synced button and shows Watch winner
  CHECK: node test/sicbo-watch-e2e.test.js --ui-only
  EXPECT: UI_GATES_PASSED
  EVIDENCE: exit=0; shell=/bin/sh; cwd=/home/ox/Projects/Bet-R Play-R; path=acac15765352/24 entries; EXPECT=matched; output-sha256=701c07923e8c1e9be0782e3478fdaebdb74e785bbf9338f625e398b5f761cfec; output-bytes=16

- [x] G2: Sic Bo Watch winner reliably records 5 consecutive rounds including back-to-back identical results, noisy/glitched frames, and real sicbo-screen.png bowl crop
  CHECK: node test/sicbo-watch-e2e.test.js --sicbo-multi
  EXPECT: SICBO_MULTI_PASSED
  EVIDENCE: exit=0; shell=/bin/sh; cwd=/home/ox/Projects/Bet-R Play-R; path=acac15765352/24 entries; EXPECT=matched; output-sha256=95c69282d33f67d46fa8d1a08641040058dc131539e44c95bf83b60bd193cc6e; output-bytes=6089

- [x] G3: New Session and game switching are never deadlocked by pending screen observations and work after Stop and during recording
  CHECK: node test/sicbo-watch-e2e.test.js --new-session
  EXPECT: NEW_SESSION_PASSED
  EVIDENCE: exit=0; shell=/bin/sh; cwd=/home/ox/Projects/Bet-R Play-R; path=acac15765352/24 entries; EXPECT=matched; output-sha256=16d0e73afa6e4c8241e7a32180a05f2f183a9512776ea165ad696b9f25e1f961; output-bytes=2852

- [x] G4: All four games (sicbo, teenpatti, baccarat, kickoff) record via Watch winner with Rotate 90 support on real local server
  CHECK: node test/sicbo-watch-e2e.test.js --all-games
  EXPECT: ALL_GAMES_PASSED
  EVIDENCE: exit=0; shell=/bin/sh; cwd=/home/ox/Projects/Bet-R Play-R; path=acac15765352/24 entries; EXPECT=matched; output-sha256=9d9ca3a67654b01fe64da2e52db57487fb5a2330a949e0e21dfae87f8608d14f; output-bytes=6738

- [x] G5: Existing unit tests pass and live betrplayr.service serves updated assets cleanly
  CHECK: node test/capture.test.js && node test/data.test.js && node test/vision.test.js && node test/app.test.js && node test/ocr.test.js && systemctl --user is-active betrplayr.service
  EXPECT: active
  EVIDENCE: exit=0; shell=/bin/sh; cwd=/home/ox/Projects/Bet-R Play-R; path=acac15765352/24 entries; EXPECT=matched; output-sha256=edb8141d927c27d85a3174cd542d03580b95321f47d74414c8d22197ba4f7c3f; output-bytes=145
