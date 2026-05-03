"""
ProjectCodeServerV1.py — Rhythm Sync game server (initial version)

This is the first-pass code generated against the design document. It accepts
two WebSocket connections, runs a beat timer, classifies taps, and resolves
shot rolls.

Known limitations of this version (addressed in V2):
  - Match history append performs synchronous I/O on the event loop
  - Linear scan of PLAYERS dict for every state broadcast
  - No anti-spam guard on TAP messages
  - No third-player rejection
  - File reads on every history request even if cached
"""

import asyncio
import json
import math
import os
import random
import time

import websockets

TICK_RATE         = 0.1
COUNTDOWN_SECONDS = 3
ROLL_BUILDUP_TIME = 2.2
RELOAD_TIME       = 2.5
ROUNDS_TO_WIN     = 2
BEAT_INTERVAL     = 0.80
BEAT_PERFECT      = 0.10
BEAT_GOOD         = 0.24

PLAYERS = {}
game_state = {
    "phase": "LOBBY",
    "round_number": 1,
    "round_winner": None,
    "match_winner": None,
    "last_roll": None,
    "beat_index": 0,
    "last_beat_at": 0.0,
}

HISTORY_FILE = "match_history.json"


def make_player(pid):
    return {
        "id": pid, "name": f"Player_{pid[-4:]}",
        "accuracy": 0.0, "nerves": 0.0,
        "ready": False, "is_reloading": False,
        "round_wins": 0, "rhythm_streak": 0,
        "last_tap_at": 0.0, "last_tap_quality": "none",
    }


async def broadcast(msg):
    if not PLAYERS:
        return
    encoded = json.dumps(msg)
    for ws in list(PLAYERS.keys()):
        try:
            await ws.send(encoded)
        except Exception:
            pass


async def send_state():
    await broadcast({
        "type": "STATE_UPDATE",
        "state": game_state,
        "players": list(PLAYERS.values()),
    })


def compute_shot(accuracy, nerves, streak):
    a = accuracy / 10.0
    n = nerves / 10.0
    raw = (a ** 1.5) * 3.0 - (n ** 1.1) * 2.5 + (max(0, streak - 4) * 1.5)
    hit_chance = max(5.0, min(95.0, raw))
    roll = random.randint(1, 100)
    return {
        "roll": 101 - roll,
        "target_to_beat": max(1, round(101 - hit_chance)),
        "hit_chance": round(hit_chance, 1),
        "hit": roll <= hit_chance,
    }


def write_history_sync(entry):
    """SYNCHRONOUS — blocks the event loop. Fixed in V2."""
    history = []
    if os.path.exists(HISTORY_FILE):
        try:
            with open(HISTORY_FILE) as f:
                history = json.load(f)
        except json.JSONDecodeError:
            pass
    history.append(entry)
    with open(HISTORY_FILE, "w") as f:
        json.dump(history, f, indent=2)


async def beat_loop():
    while game_state["phase"] == "PLAYING":
        game_state["beat_index"] += 1
        game_state["last_beat_at"] = time.time()
        await broadcast({
            "type": "BEAT",
            "beat_index": game_state["beat_index"],
            "interval_ms": int(BEAT_INTERVAL * 1000),
        })
        await asyncio.sleep(BEAT_INTERVAL)


def classify_tap(distance):
    if distance <= BEAT_PERFECT: return "perfect"
    if distance <= BEAT_GOOD: return "good"
    return "miss"


async def handler(websocket, path=None):
    pid = str(id(websocket))
    PLAYERS[websocket] = make_player(pid)
    await websocket.send(json.dumps({"type": "INIT", "id": pid}))
    await send_state()

    try:
        async for message in websocket:
            data = json.loads(message)
            msg_type = data.get("type")
            player = PLAYERS[websocket]

            if msg_type == "READY":
                player["ready"] = True
                if all(p["ready"] for p in PLAYERS.values()) and len(PLAYERS) == 2:
                    game_state["phase"] = "PLAYING"
                    asyncio.create_task(beat_loop())
                await send_state()

            elif msg_type == "TAP":
                now = time.time()
                if game_state["last_beat_at"] > 0:
                    bi = BEAT_INTERVAL
                    elapsed = now - game_state["last_beat_at"]
                    distance = min(abs(elapsed), abs(bi - elapsed))
                    quality = classify_tap(distance)
                    player["last_tap_quality"] = quality
                    if quality in ("perfect", "good"):
                        player["rhythm_streak"] += 1
                        gain = 5.0 if quality == "perfect" else 3.0
                        player["accuracy"] = min(100.0, player["accuracy"] + gain)
                    else:
                        player["rhythm_streak"] = 0
                        player["nerves"] = min(100.0, player["nerves"] + 5.0)
                    player["last_tap_at"] = now
                await send_state()

            elif msg_type == "SHOOT":
                shot = compute_shot(player["accuracy"], player["nerves"], player["rhythm_streak"])
                game_state["last_roll"] = {"player_id": player["id"], **shot}
                game_state["phase"] = "ROLLING"
                await broadcast({"type": "ROLL_START", "state": game_state, "players": list(PLAYERS.values())})
                await asyncio.sleep(ROLL_BUILDUP_TIME)
                if shot["hit"]:
                    player["round_wins"] += 1
                    if player["round_wins"] >= ROUNDS_TO_WIN:
                        game_state["match_winner"] = player["id"]
                        game_state["phase"] = "MATCH_OVER"
                        # SYNCHRONOUS write — known issue
                        write_history_sync({
                            "winner": player["name"],
                            "timestamp": time.strftime("%Y-%m-%d %H:%M:%S"),
                        })
                else:
                    player["accuracy"] = 0.0
                    player["nerves"] = min(100.0, player["nerves"] + 25.0)
                    game_state["phase"] = "PLAYING"
                await send_state()

    finally:
        PLAYERS.pop(websocket, None)


async def main():
    print("Server listening on ws://0.0.0.0:8765")
    async with websockets.serve(handler, "0.0.0.0", 8765):
        await asyncio.Future()


if __name__ == "__main__":
    asyncio.run(main())
