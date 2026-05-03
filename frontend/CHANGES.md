# Rhythm Sync — Changes & Design Notes

This rewrite addresses every item in your improvement list and tunes the core
game feel so it's actually fun to play.

## What changed

### `server.py`
- **Balanced duel formula** in `compute_shot()`. Inputs are normalized to `/10`
  before applying exponents so values stay in a sensible 0–100 range. Accuracy
  uses exponent 1.5 (slightly superlinear — rewards full commitment), nerves
  uses 1.1 (almost linear — punishes but doesn't crush), and a streak bonus
  kicks in after 5 consecutive taps.
- **Non-blocking file I/O** via `asyncio.to_thread(write_match_to_disk, ...)`
  so disk writes never block the WebSocket tick. This is the bit to flag in
  your class writeup — explain that without it, a slow `fsync` on match end
  would visibly jitter any ongoing state updates.
- **Name handling**: new `SET_NAME` message, players can't ready up until named,
  and a `NOTIFY` broadcast announces "X stepped onto the street" to opponents.
- **History endpoint**: new `GET_HISTORY` message reads
  `match_history.json` (also via `asyncio.to_thread`) and returns it as a
  `HISTORY` payload.
- **Graceful disconnects**: `finally` block always reaps the player, notifies
  the room, and resets match state. `websockets.ConnectionClosed` is caught so
  the handler exits cleanly instead of logging tracebacks.
- **ROLLING phase**: server freezes the game for `ROLL_BUILDUP_TIME` seconds
  after a SHOOT so clients can animate the slot-machine reveal without being
  interrupted by tapped state updates.
- **Rhythm nerve decay**: tapping now bleeds off nerves slowly. This gives the
  "stay in rhythm to stay calm" mechanic real meaning instead of nerves being
  a one-way ratchet.
- **Corrupt history files** are tolerated (falls back to empty list rather
  than crashing).
- **Bounded history**: only the last 200 entries are kept on disk.

### Frontend
- **`App.jsx`** rewritten to handle the new message types (`INIT`,
  `STATE_UPDATE`, `ACTION_RESOLVED`, `ROLL_START`, `NOTIFY`, `HISTORY`),
  matching the server's phases, and with the stray `<h1>This might be broken</h1>`
  removed. Also fixed the port (8080 → 8765 to match the server) and added
  `e.preventDefault()` on Space to stop the page scrolling.
- **`SlotMachineRoll.jsx`** — the Balatro-style buildup:
  - **SPIN (1.2s)**: numbers churn at 55ms intervals, blurred
  - **SETTLE (0.6s)**: final roll locks in with a bounce, math breakdown fades in
  - **REVEAL**: border flashes green or red, verdict appears
- **`NameEntry.jsx`** — lobby name input. Disables Ready button until set.
- **`HistoryModal.jsx`** — "Past Duels" button in the header opens a modal
  listing every recorded match (winner, round count, timestamp, both players'
  round wins).

## Balance notes (for defending tuning choices)

Run `python3 -c "from server import compute_shot; ..."` to spot-check. Some
reference thresholds:

| scenario              | accuracy | nerves | streak | needed |
| --------------------- | -------- | ------ | ------ | ------ |
| Fresh start           | 0        | 0      | 0      | 5 (floor) |
| Mid-build             | 60       | 15     | 5      | ~40    |
| High-build            | 90       | 25     | 10     | ~82    |
| Perfect + long streak | 100      | 0      | 15     | 95 (ceiling) |
| Rattled               | 50       | 80     | 3      | ~9     |
| Desperate clutch      | 100      | 90     | 5      | ~67    |

The 5/95 floor and ceiling matter: they guarantee that (a) a panicked early
shot is never a free win and (b) a calm, built-up shot is never guaranteed.

## Why best-of-3 (not 5)

Each round is ~10–30 seconds once players learn the rhythm. Best-of-5 puts
match length at 1.5–4 minutes which starts to drag. Best-of-3 lands around
40s–2min, which matches the tempo of a western standoff. If you want to
change it, flip `ROUNDS_TO_WIN` at the top of `server.py` — the value is
broadcast to clients in `game_state.rounds_to_win` so your ScoreBoard will
render correctly either way.

## Things still worth doing (optional)
- Adjust `TAP_ACCURACY_GAIN` if testing shows rounds end too fast/slow.
- Surface `last_roll.accuracy_component`/`nerves_component` in ScoreBoard for
  a full "show your work" vibe between rounds.
- Consider a short grace period on disconnect (5–10s) where the other player
  can wait for a reconnect instead of forcing a full reset.
