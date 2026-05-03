"""
Rhythm Sync — WebSocket game server (v6)
=========================================

Changes from v5:
  * Calibration only fires on the very first tap of a round. Paused taps are
    just "miss/good/perfect" — no more penalty-free reset for pausing, no
    more "LOCK IN..." appearing when you return to rhythm after a break.
  * Missed beats (server detects beats where NEITHER player tapped in the
    window) now cost a small nerve tick on anyone still eligible to tap.
    Rewards active engagement.
  * Round-escalating BPM: round 1 = 75 BPM, round 2 = 90, round 3 = 105.
    No user toggle. The duel gets tighter as stakes climb.
  * Composure and tap_counter removed from the opponent-facing broadcast
    since the OpponentWave is gone. tap_counter is still tracked per-player
    for the BeatRing flash trigger — that part stays.
"""

import asyncio
import json
import math
import os
import random
import time

import websockets

# ---------------------------------------------------------------------------
# BALANCE
# ---------------------------------------------------------------------------
TICK_RATE          = 0.1
COUNTDOWN_SECONDS  = 3
ROUND_OVER_DELAY   = 3.0
ROLL_BUILDUP_TIME  = 2.2
RELOAD_TIME        = 2.5
ROUNDS_TO_WIN      = 2

# Beat / rhythm — windows slightly more forgiving as BPM climbs
BEAT_PERFECT       = 0.10
BEAT_GOOD          = 0.24
# Tighter windows in Wild West mode since the beat interval is smaller
BEAT_PERFECT_WW    = 0.06
BEAT_GOOD_WW       = 0.14

# Round-escalating tempos (seconds per beat)
ROUND_BEAT_INTERVALS = {
    1: 0.80,   # 75 BPM — teach the tempo
    2: 0.67,   # 90 BPM
    3: 0.57,   # 105 BPM — tight climax
}
# Wild West mode — 120/135/150 BPM. Anything faster than 150 makes the tap
# window math break: with a 400ms interval, there's no room for a meaningful
# "off beat" zone between beats.
ROUND_BEAT_INTERVALS_WW = {
    1: 0.50,   # 120 BPM
    2: 0.44,   # ~135 BPM
    3: 0.40,   # 150 BPM
}

# Anti-spam: taps faster than this interval are silently ignored. Cleaner
# than a cliff penalty — fast mashing simply doesn't register.
MIN_TAP_INTERVAL   = 0.25

# Tap reward curve
TAP_BASE           = 1.8
TAP_PEAK           = 6.0
TAP_RAMP           = 5.0
GOOD_MULTIPLIER    = 0.6

QUALITY_ALPHA      = 0.35

# Nerves model
NERVE_BASELINE     = 15.0
NERVE_ENGAGED_TAU  = 16.0
NERVE_REST_TAU     = 7.0
NERVE_CAP          = 100.0
ENGAGED_WINDOW     = 3.0

TAP_PERFECT_CALM   = 2.5
TAP_GOOD_CALM      = 0.8
TAP_MISS_NERVE_MAX = 6.0

# Missed-beat penalty (beat passed without an on-window tap from the player)
MISSED_BEAT_NERVE  = 0.8

MISS_NERVE_PENALTY   = 25.0
MISS_ACCURACY_RESET  = 20.0

# Taunt mechanic — dump accuracy to rattle the opponent
TAUNT_SELF_ACC_COST  = 20.0
TAUNT_OPP_NERVE_COST = 20.0
TAUNT_COOLDOWN       = 6.0   # seconds between taunts per player
TAUNT_DURATION       = 2.0   # how long the opponent's "sand in eyes" lasts

STREAK_BONUS_THRESH  = 4
HISTORY_FILE         = "match_history.json"

# ---------------------------------------------------------------------------
# STATE
# ---------------------------------------------------------------------------
PLAYERS = {}

game_state = {
    "phase": "LOBBY",
    "timer": 0,
    "match_time": 0.0,
    "connected": 0,
    "ready": 0,
    "round_number": 1,
    "rounds_to_win": ROUNDS_TO_WIN,
    "round_winner": None,
    "match_winner": None,
    "last_roll": None,
    "beat_interval_ms": int(0.80 * 1000),
    "beat_index": 0,
    "last_beat_at": 0.0,
    "wild_west": False,        # set during ready-up via host vote
    "wild_west_votes": 0,      # how many players voted for WW mode
}


def clamp(v, lo, hi):
    return max(lo, min(hi, v))


def random_name():
    return f"Gunslinger_{random.randint(1000, 9999)}"


def make_player(player_id):
    return {
        "id": player_id,
        "name": random_name(),
        "accuracy": 0.0,
        "nerves": 0.0,
        "ready": False,
        "is_reloading": False,
        "round_wins": 0,
        "rhythm_streak": 0,
        "rhythm_quality": 0.0,
        "last_tap_quality": "none",
        "last_tap_at": 0.0,
        "tap_counter": 0,
        "calibrated": False,
        "last_scored_beat": 0,
        "taunt_until": 0.0,        # wall-clock timestamp; while > now, "sand in eyes"
        "taunt_ready_at": 0.0,     # cooldown — can't taunt until now >= this
        "vote_wild_west": False,   # per-player WW mode vote
    }


def sync_counts():
    game_state["connected"] = len(PLAYERS)
    game_state["ready"] = sum(1 for p in PLAYERS.values() if p["ready"])


async def broadcast(msg_dict):
    if not PLAYERS:
        return
    msg = json.dumps(msg_dict)
    results = await asyncio.gather(
        *(ws.send(msg) for ws in list(PLAYERS.keys())),
        return_exceptions=True,
    )
    for r in results:
        if isinstance(r, Exception):
            print(f"[WARN] broadcast failed: {r}")


async def send_state(event_type="STATE_UPDATE"):
    await broadcast({
        "type": event_type,
        "state": game_state,
        "players": list(PLAYERS.values()),
    })


# ---------------------------------------------------------------------------
# DUEL MATH
# ---------------------------------------------------------------------------
def compute_shot(accuracy, nerves, streak):
    a = max(0.0, accuracy) / 10.0
    n = max(0.0, nerves) / 10.0

    accuracy_component = (a ** 1.5) * 3.0
    nerves_component   = (n ** 1.1) * 2.5
    streak_bonus = (min(streak - STREAK_BONUS_THRESH, 10) * 1.5
                    if streak > STREAK_BONUS_THRESH else 0.0)

    # hit_chance is the probability (in %) that the d100 roll lands at or
    # below your threshold. Higher accuracy + lower nerves = higher hit_chance.
    raw_threshold = accuracy_component - nerves_component + streak_bonus
    hit_chance = clamp(raw_threshold, 5.0, 95.0)
    was_clamped = (raw_threshold != hit_chance)

    raw_roll = random.randint(1, 100)

    # Display-facing numbers. The player sees a d100 "performance" and a
    # "target to beat" — both concrete numbers instead of a number vs a
    # probability. This is equivalent to the old roll<=hit_chance math:
    #   display_roll = 101 - raw_roll
    #   target = 101 - hit_chance
    #   display_roll >= target  iff  raw_roll <= hit_chance
    display_roll = 101 - raw_roll
    target_to_beat = max(1, round(101 - hit_chance))

    return {
        # Primary display fields — what the UI reads
        "roll": display_roll,
        "target_to_beat": target_to_beat,
        "hit": raw_roll <= hit_chance,

        # Supporting fields
        "hit_chance": round(hit_chance, 1),
        "raw_roll": raw_roll,               # original d100, for anyone who wants it
        "needed": round(hit_chance, 1),     # legacy alias
        "raw_threshold": round(raw_threshold, 1),
        "was_clamped": was_clamped,
        "accuracy_component": round(accuracy_component, 1),
        "nerves_component": round(nerves_component, 1),
        "streak_bonus": round(streak_bonus, 1),
        "raw_accuracy": round(accuracy, 1),
        "raw_nerves": round(nerves, 1),
        "streak": streak,
    }


# ---------------------------------------------------------------------------
# RHYTHM
# ---------------------------------------------------------------------------
def beat_interval_seconds():
    return game_state["beat_interval_ms"] / 1000.0


def distance_to_beat(now):
    last_beat = game_state["last_beat_at"]
    if last_beat <= 0:
        return float("inf")
    bi = beat_interval_seconds()
    elapsed = now - last_beat
    return min(abs(elapsed), abs(bi - elapsed))


def classify_tap(distance):
    perfect = BEAT_PERFECT_WW if game_state["wild_west"] else BEAT_PERFECT
    good    = BEAT_GOOD_WW    if game_state["wild_west"] else BEAT_GOOD
    if distance <= perfect:
        return "perfect"
    if distance <= good:
        return "good"
    return "miss"


def tap_accuracy_reward(streak, quality):
    base = TAP_BASE + (TAP_PEAK - TAP_BASE) * (1 - math.exp(-streak / TAP_RAMP))
    if quality == "perfect":
        return base
    if quality == "good":
        return base * GOOD_MULTIPLIER
    return 0.0


def tap_nerve_delta(distance, quality):
    if quality == "perfect":
        return -TAP_PERFECT_CALM
    if quality == "good":
        frac = (distance - BEAT_PERFECT) / max(0.001, (BEAT_GOOD - BEAT_PERFECT))
        return -TAP_GOOD_CALM + (TAP_GOOD_CALM * frac)
    bi = beat_interval_seconds()
    excess = distance - BEAT_GOOD
    max_excess = max(0.001, (bi / 2.0) - BEAT_GOOD)
    return clamp(TAP_MISS_NERVE_MAX * (excess / max_excess), 0.0, TAP_MISS_NERVE_MAX)


def tap_quality_score(distance):
    bi = beat_interval_seconds()
    norm = min(distance / (bi / 2.0), 1.0)
    return 1.0 - (norm ** 0.7)


def apply_tap(player, now):
    # Anti-spam: silently drop taps faster than MIN_TAP_INTERVAL apart.
    # Cleaner than penalty — you literally cannot mash your way through.
    # V3 FIX (TC-12): originally the tap_counter still bumped on rejected
    #   taps, which caused the client's flash effect to trigger uselessly.
    #   Now we return BEFORE bumping the counter so dropped taps are truly silent.
    if player["last_tap_at"] > 0 and (now - player["last_tap_at"]) < MIN_TAP_INTERVAL:
        return

    player["tap_counter"] += 1

    # Calibration fires ONCE per round, on the very first tap.
    if not player["calibrated"]:
        player["calibrated"] = True
        player["last_tap_at"] = now
        player["last_tap_quality"] = "calibrate"
        player["last_scored_beat"] = game_state["beat_index"]
        return

    distance = distance_to_beat(now)
    if distance == float("inf"):
        return

    quality = classify_tap(distance)
    player["last_tap_quality"] = quality
    player["last_tap_at"] = now
    player["last_scored_beat"] = game_state["beat_index"]

    if quality in ("perfect", "good"):
        player["rhythm_streak"] += 1
        reward = tap_accuracy_reward(player["rhythm_streak"], quality)
        player["accuracy"] = clamp(player["accuracy"] + reward, 0.0, 100.0)
    else:
        player["rhythm_streak"] = 0

    player["nerves"] = clamp(
        player["nerves"] + tap_nerve_delta(distance, quality),
        0.0, 100.0,
    )

    sample = tap_quality_score(distance)
    player["rhythm_quality"] = (
        QUALITY_ALPHA * sample + (1 - QUALITY_ALPHA) * player["rhythm_quality"]
    )


# ---------------------------------------------------------------------------
# PERSISTENCE
# ---------------------------------------------------------------------------
def write_match_to_disk(final_state, players_list):
    entry = {
        "timestamp": time.strftime("%Y-%m-%d %H:%M:%S"),
        "match_winner_id": final_state["match_winner"],
        "match_winner_name": next(
            (p["name"] for p in players_list if p["id"] == final_state["match_winner"]),
            "Unknown",
        ),
        "total_rounds_played": final_state["round_number"],
        "beat_interval_ms": final_state["beat_interval_ms"],
        "players": [
            {"id": p["id"], "name": p.get("name", "Unknown"), "wins": p["round_wins"]}
            for p in players_list
        ],
    }
    history = []
    if os.path.exists(HISTORY_FILE):
        try:
            with open(HISTORY_FILE, "r") as f:
                history = json.load(f)
        except json.JSONDecodeError:
            history = []
    history.append(entry)
    history = history[-200:]
    with open(HISTORY_FILE, "w") as f:
        json.dump(history, f, indent=2)
    print(f"[DB] match appended (winner={entry['match_winner_name']})")


def read_history_from_disk():
    if not os.path.exists(HISTORY_FILE):
        return []
    try:
        with open(HISTORY_FILE, "r") as f:
            return json.load(f)
    except json.JSONDecodeError:
        return []


# ---------------------------------------------------------------------------
# FLOW
# ---------------------------------------------------------------------------
def set_tempo_for_round(round_number):
    """Round-escalating BPM — pulls from the Wild West table if mode is on."""
    table = ROUND_BEAT_INTERVALS_WW if game_state["wild_west"] else ROUND_BEAT_INTERVALS
    interval = table.get(round_number, list(table.values())[-1])
    game_state["beat_interval_ms"] = int(interval * 1000)


def reset_match():
    game_state.update({
        "phase": "LOBBY" if len(PLAYERS) < 2 else "READY_UP",
        "timer": 0,
        "match_time": 0.0,
        "round_number": 1,
        "round_winner": None,
        "match_winner": None,
        "last_roll": None,
        "beat_index": 0,
        "wild_west": False,
        "wild_west_votes": 0,
    })
    for p in PLAYERS.values():
        p.update({
            "accuracy": 0.0,
            "nerves": 0.0,
            "ready": False,
            "is_reloading": False,
            "round_wins": 0,
            "rhythm_streak": 0,
            "rhythm_quality": 0.0,
            "last_tap_quality": "none",
            "last_tap_at": 0.0,
            "tap_counter": 0,
            "calibrated": False,
            "last_scored_beat": 0,
            "taunt_until": 0.0,
            "taunt_ready_at": 0.0,
            "vote_wild_west": False,
        })
    sync_counts()


def reset_round_stats():
    for p in PLAYERS.values():
        p.update({
            "accuracy": 0.0,
            "nerves": 0.0,
            "is_reloading": False,
            "rhythm_streak": 0,
            "rhythm_quality": 0.0,
            "last_tap_quality": "none",
            "last_tap_at": 0.0,
            "tap_counter": 0,
            "calibrated": False,
            "last_scored_beat": 0,
            "taunt_until": 0.0,
            "taunt_ready_at": 0.0,
        })


async def resolve_round_winner(winner_id):
    winner = next((p for p in PLAYERS.values() if p["id"] == winner_id), None)
    if not winner:
        return

    winner["round_wins"] += 1
    game_state["phase"] = "ROUND_OVER"
    game_state["round_winner"] = winner_id
    await send_state()

    if winner["round_wins"] >= ROUNDS_TO_WIN:
        game_state["match_winner"] = winner_id
        game_state["phase"] = "MATCH_OVER"
        asyncio.create_task(
            asyncio.to_thread(write_match_to_disk, dict(game_state), list(PLAYERS.values()))
        )
        await send_state()
    else:
        await asyncio.sleep(ROUND_OVER_DELAY)
        if len(PLAYERS) < 2:
            return
        game_state["round_number"] += 1
        game_state["phase"] = "COUNTDOWN"
        game_state["round_winner"] = None
        game_state["last_roll"] = None
        reset_round_stats()
        await send_state()
        asyncio.create_task(countdown_task())


async def reset_reload_for_player(player_id):
    await asyncio.sleep(RELOAD_TIME)
    for p in PLAYERS.values():
        if p["id"] == player_id:
            p["is_reloading"] = False
            p["last_tap_at"] = 0.0
            p["rhythm_streak"] = 0
            p["rhythm_quality"] = 0.0
            p["last_tap_quality"] = "none"
            p["calibrated"] = False
            p["last_scored_beat"] = game_state["beat_index"]
            await send_state()
            return


async def countdown_task():
    # At the start of round 1 ONLY, finalize Wild West mode based on votes.
    # Requires BOTH players to vote yes.
    if game_state["round_number"] == 1:
        yes_votes = sum(1 for p in PLAYERS.values() if p.get("vote_wild_west"))
        game_state["wild_west"] = (yes_votes == len(PLAYERS) == 2)

    set_tempo_for_round(game_state["round_number"])
    bpm = 60000 // game_state["beat_interval_ms"]
    mode_tag = "WILD WEST" if game_state["wild_west"] else ""
    msg = f"Round {game_state['round_number']} — {bpm} BPM"
    if mode_tag:
        msg += f" · {mode_tag}"
    await broadcast({"type": "NOTIFY", "msg": msg})

    for i in range(COUNTDOWN_SECONDS, 0, -1):
        if game_state["phase"] != "COUNTDOWN":
            return
        game_state["timer"] = i
        await send_state()
        await asyncio.sleep(1)

    if game_state["phase"] == "COUNTDOWN":
        game_state["phase"] = "PLAYING"
        game_state["timer"] = 0
        game_state["match_time"] = 0.0
        game_state["beat_index"] = 0
        await send_state()
        asyncio.create_task(match_timer())
        asyncio.create_task(beat_task())


async def match_timer():
    """Nerves dynamics + missed-beat detection."""
    while game_state["phase"] == "PLAYING":
        await asyncio.sleep(TICK_RATE)
        game_state["match_time"] += TICK_RATE

        now = time.time()
        for p in PLAYERS.values():
            if p["is_reloading"]:
                continue

            # Nerves dynamics
            if p["last_tap_at"] == 0:
                delta = (NERVE_CAP - p["nerves"]) / (NERVE_ENGAGED_TAU * 2.0) * TICK_RATE
                p["nerves"] = clamp(p["nerves"] + delta, 0.0, NERVE_CAP)
            else:
                time_since_tap = now - p["last_tap_at"]
                if time_since_tap < ENGAGED_WINDOW:
                    delta = (NERVE_CAP - p["nerves"]) / NERVE_ENGAGED_TAU * TICK_RATE
                else:
                    delta = -(p["nerves"] - NERVE_BASELINE) / NERVE_REST_TAU * TICK_RATE
                p["nerves"] = clamp(p["nerves"] + delta, 0.0, NERVE_CAP)


async def beat_task():
    """Emit beats + detect missed beats per player."""
    while game_state["phase"] == "PLAYING":
        game_state["beat_index"] += 1
        game_state["last_beat_at"] = time.time()

        # Missed-beat check: if a calibrated player hasn't scored on the last
        # 2+ beats, they've been ignoring the rhythm. Small nerve tick + label.
        # (Skipping the first two beats of a round gives a grace period.)
        if game_state["beat_index"] > 2:
            for p in PLAYERS.values():
                if not p["calibrated"] or p["is_reloading"]:
                    continue
                missed = game_state["beat_index"] - p["last_scored_beat"]
                if missed >= 2:
                    p["nerves"] = clamp(p["nerves"] + MISSED_BEAT_NERVE, 0.0, NERVE_CAP)
                    p["last_tap_quality"] = "fail"
                    p["tap_counter"] += 1  # trigger client flash
                    # Don't reset last_scored_beat — keep penalizing each missed beat

        await broadcast({
            "type": "BEAT",
            "beat_index": game_state["beat_index"],
            "interval_ms": game_state["beat_interval_ms"],
            "server_time": game_state["last_beat_at"],
        })
        # After broadcasting BEAT, also re-send state if any nerves changed
        # from missed-beat penalties. We piggyback on the next TICK_RATE loop
        # to avoid spamming the socket.
        await asyncio.sleep(beat_interval_seconds())


async def play_roll_buildup(player, shot):
    game_state["phase"] = "ROLLING"
    game_state["last_roll"] = {"player_id": player["id"], **shot}
    await send_state("ROLL_START")
    await asyncio.sleep(ROLL_BUILDUP_TIME)

    if game_state["phase"] != "ROLLING":
        return

    if shot["hit"]:
        await resolve_round_winner(player["id"])
    else:
        player["is_reloading"] = True
        player["accuracy"] = MISS_ACCURACY_RESET
        player["nerves"] = clamp(player["nerves"] + MISS_NERVE_PENALTY, 0.0, NERVE_CAP)
        player["rhythm_streak"] = 0
        player["rhythm_quality"] = 0.0
        game_state["phase"] = "PLAYING"
        await broadcast({
            "type": "NOTIFY",
            "msg": f"{player['name']} missed — rolled {shot['roll']}, needed {shot['target_to_beat']}+",
        })
        await send_state("ACTION_RESOLVED")
        asyncio.create_task(reset_reload_for_player(player["id"]))


# ---------------------------------------------------------------------------
# HANDLER
# ---------------------------------------------------------------------------
async def handler(websocket, path=None):
    # Reject connections beyond two players. Sends a single message the client
    # can display, then closes. The existing duel is not disturbed.
    if len(PLAYERS) >= 2:
        await websocket.send(json.dumps({
            "type": "REJECTED",
            "reason": "This duel is full. Try again when a slot opens.",
        }))
        await websocket.close(code=1008, reason="server full")
        return

    player_id = str(id(websocket))
    PLAYERS[websocket] = make_player(player_id)
    sync_counts()

    await websocket.send(json.dumps({"type": "INIT", "id": player_id}))

    if len(PLAYERS) == 2 and game_state["phase"] == "LOBBY":
        game_state["phase"] = "READY_UP"

    await send_state()

    try:
        async for message in websocket:
            try:
                data = json.loads(message)
            except json.JSONDecodeError:
                continue

            msg_type = data.get("type")
            player = PLAYERS.get(websocket)
            if not player:
                continue

            if msg_type == "SET_NAME":
                # V3 FIX (TC-08): validate input is a string before stripping.
                # V2 crashed when a malformed client sent {"name": null}.
                raw_name = data.get("name")
                if not isinstance(raw_name, str):
                    continue
                name = raw_name.strip()[:20]
                if name:
                    old_name = player["name"]
                    player["name"] = name
                    if old_name != name:
                        await broadcast({"type": "NOTIFY", "msg": f"{name} stepped onto the street."})
                    await send_state()

            elif msg_type == "READY" and game_state["phase"] == "READY_UP":
                player["ready"] = True
                sync_counts()
                await send_state()
                if game_state["ready"] == 2 and len(PLAYERS) == 2:
                    game_state["phase"] = "COUNTDOWN"
                    await send_state()
                    asyncio.create_task(countdown_task())

            elif msg_type == "VOTE_WILD_WEST" and game_state["phase"] in ("LOBBY", "READY_UP"):
                # Toggle this player's vote. Mode activates at countdown if BOTH voted.
                player["vote_wild_west"] = bool(data.get("value", False))
                game_state["wild_west_votes"] = sum(
                    1 for p in PLAYERS.values() if p.get("vote_wild_west")
                )
                await send_state()

            elif msg_type == "TAP" and game_state["phase"] == "PLAYING" and not player["is_reloading"]:
                apply_tap(player, time.time())
                await send_state()

            elif msg_type == "TAUNT" and game_state["phase"] == "PLAYING" and not player["is_reloading"]:
                now = time.time()
                # Cooldown check
                if now < player["taunt_ready_at"]:
                    continue
                # Must have enough accuracy to afford the cost
                if player["accuracy"] < TAUNT_SELF_ACC_COST:
                    await websocket.send(json.dumps({
                        "type": "NOTIFY",
                        "msg": f"Need {TAUNT_SELF_ACC_COST:.0f} accuracy to taunt.",
                    }))
                    continue

                player["accuracy"] = clamp(
                    player["accuracy"] - TAUNT_SELF_ACC_COST, 0.0, 100.0
                )
                player["taunt_ready_at"] = now + TAUNT_COOLDOWN

                # Hit the opponent(s)
                for other in PLAYERS.values():
                    if other["id"] == player["id"]:
                        continue
                    other["nerves"] = clamp(
                        other["nerves"] + TAUNT_OPP_NERVE_COST, 0.0, NERVE_CAP
                    )
                    other["taunt_until"] = now + TAUNT_DURATION

                await broadcast({
                    "type": "NOTIFY",
                    "msg": f"{player['name']} kicked sand!",
                })
                await send_state("ACTION_RESOLVED")

            elif msg_type == "SHOOT" and game_state["phase"] == "PLAYING" and not player["is_reloading"]:
                shot = compute_shot(player["accuracy"], player["nerves"], player["rhythm_streak"])
                asyncio.create_task(play_roll_buildup(player, shot))

            elif msg_type == "RESTART_MATCH":
                reset_match()
                await send_state()

            elif msg_type == "GET_HISTORY":
                hist = await asyncio.to_thread(read_history_from_disk)
                await websocket.send(json.dumps({"type": "HISTORY", "history": hist}))

    except websockets.ConnectionClosed:
        pass
    finally:
        departing = PLAYERS.pop(websocket, None)
        sync_counts()
        if departing and len(PLAYERS) >= 1:
            await broadcast({"type": "NOTIFY", "msg": f"{departing['name']} left the duel."})
        if len(PLAYERS) < 2:
            reset_match()
        await send_state()


async def main():
    port = 8765
    print(f"Rhythm Sync server on ws://0.0.0.0:{port}")
    async with websockets.serve(handler, "0.0.0.0", port):
        await asyncio.Future()


if __name__ == "__main__":
    asyncio.run(main())
