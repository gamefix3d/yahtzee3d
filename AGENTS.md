# Yahtzee 3D — Agent Guide
- Stack: Three.js, Tailwind CSS v4, Vite, Node test runner (`npm test`), PeerJS (online mode only).
- Files: `src/yahtzee-engine.js`, `src/renderer.js`, `src/themes.js`, `src/main.js`.
- **Online (P2P)**: `src/p2p-core.js` (shared session/heartbeat/room codes), `src/p2p-ui.js` (shared panel + QR modal), `src/p2p-lan.js`/`src/qr.js`/`src/p2p-scan.js` (same-network mode, QR, camera scan), `qrcode-generator`+`jsqr` dependencies, `src/online.js` (Yahtzee-specific payload validation/apply), `peerjs` dependency.

## Common Commands
```bash
npm install
npm test
npm run dev
VITE_BASE=/yahtzee3d/ npm run build
```

## Online (P2P) mode
- Mode selector: `vs AI` / `Online` (`btn-seg`) in the Match card; `#p2p-panel` is shown only in online mode. Switching back to AI closes the session.
- Seats: the local player is always engine seat 0 ("You"), the remote player is seat 1 (the engine's former AI seat), so each client sees itself as "You" and the other as "Opponent". Host takes the first turn (`startOnlineGame`), guest starts with `turn = 1`.
- `p2p-core.js`/`p2p-ui.js` are identical across GameFix3D games; keep them game-agnostic.
- **Authority**: the roller is authoritative. It rolls with its own RNG and sends the outcome; the other side replays it with `game.roll(forcedDice)`. Nobody rolls on behalf of the opponent.
- Protocol (`P2PSession.send(type, data)`):

| type | payload | sender | validation on receiver |
| --- | --- | --- | --- |
| `roll` | `{dice:[5×1..6], held:[5×bool]}` (dice after the roll, held mask used) | player whose turn it is | opponent's turn, rolls left, first roll has no held dice, held dice unchanged |
| `hold` | `{held:[5×bool]}` | roller | opponent's turn, already rolled, rolls left > 0 |
| `score` | `{category, points, dice}` | roller | known category, still open, dice equal what the roller sent, `points` equals engine score |
| `newgame` | `null` | either | applies to both; host moves first again |

- Remote payloads go through `applyRemote` (never throws; invalid or out-of-turn payloads are ignored), are queued while an animation runs (`remoteQueue`/`drainRemote`) and use the same render path as local actions. Yahtzee bonus (+100) and upper bonus (+35) are computed by the engine on both sides from identical dice, so totals converge.
- Game over when both sheets are full; the endgame overlay is shown from the local player's perspective (`localOutcome`).
- Test hook: opening the page with `?e2e` exposes `window.__gf3d = { p2p, game, getMode, getRole, roll, toggleHold, score, isBusy }`.
- Unit tests: `tests/p2p-core.test.js` (fake network) and `tests/online.test.js`. Two-browser check: from the shell repo run `node e2e/p2p/yahtzee3d.mjs http://localhost:<port>/yahtzee3d/` against `VITE_BASE=/yahtzee3d/ npx vite preview --port <port> --strictPort` (needs `npm i` in `gamefix3d.github.io/e2e/p2p`).
- **Same-network (LAN) mode + QR**: serverless WebRTC with `iceServers: []` (host candidates only) and a manual two-code exchange. `src/p2p-lan.js` (code format `GFO|GFA` + `z|r` + base64url of `gameId\n` + slimmed SDP, `LanLink`), `src/qr.js` (QR matrix/SVG/RGBA via `qrcode-generator`), `src/p2p-scan.js` (camera scanner; `jsqr` loaded lazily). `P2PSession` gained `hostLan()`, `joinLan(code)`, `submitLanAnswer(code)` → `{ok, error?}`, and snapshot fields `transport` (`internet|lan`), `lanStep`, `lanCode`; `join()` auto-routes LAN codes, and `readJoinCodeFromUrl` also reads `?lan=` so each game's existing `?join=` handler works unchanged. These files are identical across games; keep them game-agnostic.
- UI hooks (`data-p2p`): `tab-net`, `tab-lan`, `host-lan`, `lan-qr`, `lan-copy-link`, `lan-copy-code`, `lan-answer-input`, `lan-scan-answer`, `lan-connect`, `lan-error`, `lan-join-input`, `lan-scan-join`, `lan-join`, `qr-net`, plus `qr-modal` (with `data-qr-payload`) / `qr-svg`. The QR modal closes on connect/leave/ESC and never blocks the board.
- Tests: `tests/qr.test.js`, `tests/p2p-lan.test.js` (fake RTCPeerConnection pair). Browser check: `node e2e/p2p/lan.mjs <id> http://localhost:<port>/<id>/` from the shell repo (real Chrome pair, faked camera).

## Documentation Maintenance
- See [FEATURES.md](./FEATURES.md) for all currently implemented features.
- See [BACKLOG.md](./BACKLOG.md) for prioritized unimplemented features and improvements.
- **Always update `FEATURES.md` and `BACKLOG.md` whenever a backlog item is implemented or a new feature is added**, and ensure `npm test` passes with full coverage of the new behavior.
