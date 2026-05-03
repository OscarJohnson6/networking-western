# Rhythm Sync

A real-time two-player dueling game built on WebSockets. Two players connect, match the server's rhythm, and draw against each other — accuracy and nerve management determine who hits.

Built as a networking class project demonstrating server-authoritative state, async I/O, non-blocking disk persistence, and ref-based browser animation.

---

## What It Is

Both players watch an expanding ring and tap in time with a server-driven beat. On-beat taps build accuracy; off-beat taps spike nerves. Nerves decay during deliberate pauses, creating real decisions about when to stop tapping and take the shot. The server rolls a d100, compares it against a threshold derived from each player's accuracy and nerves, and broadcasts the result as a Balatro-style slot-machine reveal. Best of 3 rounds. Tempo escalates each round. An optional Wild West mode runs at 120–150 BPM with tighter windows.

---

## Technologies

| Layer | Stack |
| --- | --- |
| Server | Python 3.11+, `asyncio`, `websockets` |
| Client | React 18, Vite, Tailwind CSS |
| Persistence | JSON flat-file (`match_history.json`) |
| Transport | WebSocket (ws:// / wss://) |

---

## Project Structure

```
rhythm-sync/
├── server.py                  # Authoritative game server — all logic lives here
├── match_history.json         # Written on every match completion (auto-created)
│
└── src/
    ├── App.jsx                # Root component: WebSocket lifecycle, keyboard
    │                          #   bindings, phase routing, taunt + WW vote logic
    └── components/
        ├── BeatRing.jsx       # Primary rhythm cue — expanding ring animation,
        │                      #   ref-based RAF loop (no per-frame setState)
        ├── SlotMachineRoll.jsx# Shot reveal animation: SPIN → SETTLE → REVEAL
        │                      #   Snapshots props on mount, immune to re-render churn
        ├── VerticalBar.jsx    # Accuracy / Nerves gauge with stepped glow at
        │                      #   50%, 75%, 90%+ thresholds
        ├── ScoreBoard.jsx     # Round tracker + opponent status emoji
        │                      #   (💤 idle, 🎯 aimed, 🔥 lethal, 😤 stressed, 🏜️ sanded)
        ├── GameModal.jsx      # Match-over overlay with final score
        ├── HistoryModal.jsx   # Past matches browser (fetched from server on demand)
        ├── TutorialModal.jsx  # How-to-play overlay
        └── NameEntry.jsx      # Uncontrolled input — pre-filled with auto-generated name
```

---

## Getting Started

### Server

```bash
pip install websockets
python server.py
# Listening on ws://0.0.0.0:8765
```

### Client

```bash
npm install
npm run dev
# Open http://localhost:5173 in two browser windows (or two machines on the same LAN)
```

### LAN / Cross-device Testing

Set `BACKEND_URL` at the top of `src/App.jsx`:

```js
const BACKEND_URL = 'ws://192.168.1.42:8765'; // replace with your machine's LAN IP
```

Leave it as `null` to auto-detect from `window.location.hostname`.

---

## WebSocket Protocol

All messages are JSON objects with a `type` field. The server is the single source of truth — no game logic runs on the client.

### Client → Server

| Type | Payload | When |
| --- | --- | --- |
| `SET_NAME` | `{ name: string }` | Lobby — change display name |
| `READY` | — | Lobby — signal ready to start |
| `TAP` | — | PLAYING — rhythm tap (rate-limited to 250ms min interval) |
| `SHOOT` | — | PLAYING — attempt to fire |
| `TAUNT` | — | PLAYING — spend 20 accuracy to spike opponent nerves by 20 |
| `VOTE_WILD_WEST` | `{ value: bool }` | Lobby — vote for WW mode (requires both players) |
| `RESTART_MATCH` | — | MATCH_OVER — reset to lobby |
| `GET_HISTORY` | — | Any — request past match records |

### Server → Client

| Type | Payload | Purpose |
| --- | --- | --- |
| `INIT` | `{ id }` | Sent once on connect — client's unique player ID |
| `REJECTED` | `{ reason }` | Server full (>2 players) — connection is closed after this |
| `STATE_UPDATE` | `{ state, players }` | General broadcast — phase changes, timers, lobby status |
| `ACTION_RESOLVED` | `{ state, players }` | Semantic variant of STATE_UPDATE after a meaningful event |
| `ROLL_START` | `{ state, players }` | Shot fired — begin slot-machine animation |
| `BEAT` | `{ beat_index, interval_ms, server_time }` | Fires every beat during PLAYING — clients anchor ring animation here |
| `NOTIFY` | `{ msg }` | Transient banner message (miss result, taunt, player joined/left) |
| `HISTORY` | `{ history: [...] }` | Response to GET_HISTORY |

### Game Phase State Machine

```
LOBBY → READY_UP → COUNTDOWN → PLAYING → ROLLING → ROUND_OVER → (next round or) MATCH_OVER
                                                          ↑                              ↓
                                                    (back to COUNTDOWN)           RESTART_MATCH
```

### Player Object (broadcast in every STATE_UPDATE)

```jsonc
{
  "id": "string",
  "name": "Gunslinger_4821",
  "accuracy": 73.4,          // 0–100, built via on-beat taps
  "nerves": 28.1,            // 0–100, climbs while engaged, decays while resting
  "round_wins": 1,
  "rhythm_streak": 9,
  "is_reloading": false,
  "last_tap_quality": "perfect",  // perfect | good | miss | calibrate | fail | none
  "tap_counter": 42,         // bumps on every tap — client uses this to trigger flash
  "ready": false,
  "vote_wild_west": false,
  "taunt_until": 0.0,        // unix timestamp; non-zero = currently sanded
  "taunt_ready_at": 0.0      // unix timestamp; cooldown for outgoing taunts
}
```

### Shot Payload (inside ROLL_START state)

```jsonc
{
  "player_id": "string",
  "roll": 72,                // display-facing: 101 - raw_d100
  "target_to_beat": 16,      // display-facing: 101 - hit_chance. Roll above this to hit.
  "hit": true,               // server's authoritative result
  "hit_chance": 85.0,        // underlying probability (0–100)
  "accuracy_component": 81.0,
  "nerves_component": 4.5,
  "streak_bonus": 7.5,
  "raw_accuracy": 90.0,
  "raw_nerves": 15.0,
  "was_clamped": false        // true if raw threshold exceeded the 5–95 floor/ceiling
}
```

---

## Architecture Notes

### Server-authoritative timing

Beat classification runs on the server using `time.time()`. When a player sends a TAP, the server measures how far from the nearest beat that tap landed and assigns `perfect`, `good`, or `miss`. Clients never participate in this calculation — a manipulated client cannot earn fake perfects.

### Non-blocking disk I/O

Match history is written to `match_history.json` using `asyncio.to_thread(write_match_to_disk, ...)`. This offloads the blocking `fsync` to a worker thread so the event loop — which is also driving the beat timer and state broadcasts — never stalls. Without this, a slow disk write at match-end would cause visible jitter in the final frames of the game. The history file is capped at 200 entries.

### Ref-based animation (no 60fps re-renders)

`BeatRing` and `SlotMachineRoll` animate at 60fps without triggering React re-renders. All per-frame state lives in `useRef` objects; the RAF callback mutates SVG/DOM attributes directly. React re-renders only on discrete WebSocket events (new beat, tap quality change, phase change) — roughly 2–10 times per second.

### Snapshot-on-mount for the slot machine

`SlotMachineRoll` captures its `roll` prop into local state via a lazy `useState` initializer on mount and never reads the prop again. The parent's `key={rollKey}` handles remounting per roll. This immunizes the 2-second animation sequence from re-render churn during ROLLING phase.

### Third-player rejection

If a third connection arrives while a match is in progress, the server sends a `REJECTED` message and closes the socket immediately. The two active players are not affected.

---

## Game Balance Reference

| Parameter | Normal | Wild West | Notes |
| --- | --- | --- | --- |
| Tempo by round | 75 / 90 / 105 BPM | 120 / 135 / 150 BPM | Escalates automatically |
| Perfect window | ±100ms | ±60ms | Distance to nearest beat |
| Good window | ±240ms | ±140ms | Tighter in WW so off-beat zone still exists |
| Accuracy per tap | 1.8–6.0% | same | Streak-scaled; ~22 perfects to fill from 0 |
| Taunt cost | 20 accuracy | same | Gives opponent +20 nerves, 6s cooldown |
| Miss shot accuracy | reset to 20 | same | Not 0 — some recovery is intentional |
| Nerve resting level | 15 | same | Nerves decay toward here when you pause |

---

## Future Work

- **Multi-match support** — Requires a `Match` class to encapsulate per-match state. The `PLAYERS` dict would key on `(match_id, player_id)`. History writes would need an `asyncio.Lock` for safe concurrent appends. Matchmaking (queue order, room codes) is a separate design question.
- **Reconnect grace period** — A 30-second reconnect window would let a disconnected player rejoin their match without resetting state.
- **Spectator mode** — Third connections could receive state broadcasts as read-only spectators rather than being rejected outright.
