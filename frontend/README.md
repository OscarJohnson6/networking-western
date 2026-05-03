# Rhythm Sync - Client Application

## Overview
This is the React + Vite frontend for the Rhythm Sync project. It functions as a lightweight, real-time client that connects to an authoritative WebSocket server. 

The UI design utilizes a tactile, early-2000s minimalist aesthetic (inspired by games like Balatro) to clearly present network statistics and game state without distracting from the core rhythm mechanics.

## Architecture
This frontend is strictly a "dumb terminal." It does not compute game logic, hit chances, or damage calculations.
1. **Dynamic Connection:** On load, the client checks `window.location.hostname` and automatically binds the WebSocket to the host machine's IP on port `8080`.
2. **Event Dispatch:** User inputs (Spacebar for TAP, Enter for SHOOT) are captured and dispatched as raw JSON payloads (`{"type": "TAP"}`) to the server.
3. **Reactive Rendering:** When the server broadcasts a state update, React intercepts the JSON, updates the local state, and instantly triggers a re-render of the UI components.

## Socket Payload API (Events)

Since WebSockets are stateful and bi-directional, communication is handled via JSON payloads with a designated `type` key. This acts similarly to routing in a traditional REST API.

### Incoming (Client ➔ Server)
These are the actions the client can dispatch to the server:

| Event Type | Description |
| :--- | :--- |
| `READY` | Signals the player is ready in the LOBBY phase. |
| `TAP` | Pulses the rhythm system. Evaluates the time since the last `TAP`. |
| `SHOOT` | Attempts to fire. Triggers an RNG roll against the player's effective accuracy. |
| `RESTART_MATCH`| Resets the server state back to the LOBBY phase after a match concludes. |

### Outgoing (Server ➔ Client)
These are the broadcasts the server sends to update the frontend:

| Event Type | Description |
| :--- | :--- |
| `ASSIGN_ID` | Sent only once upon connection to give the client its unique ID. |
| `STATE_UPDATE` | General broadcast for lobby status, countdown timers, and phase shifts. |
| `PLAYER_UPDATE` | High-frequency broadcast during the `DUEL` phase to sync accuracy and stress bars. |
| `SHOT_RESOLVED`| Broadcasts the math (roll vs. needed) immediately after a player fires. |
| `ROUND_RESULT` | Signals a round has ended and updates the win counters. |
| `MATCH_RESULT` | Signals the final game-over state. |
| `NOTIFY` | A transient string message meant to be flashed on the UI (e.g., "RELOADED", "MISS!"). |

## Running Locally
```bash
npm install
npm run dev