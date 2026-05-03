"""
ProjectCodeClientV2.py — Rhythm Sync terminal client (improved version)

Improvements over V1:
  - Threaded keyboard reader so input doesn't block message reception
  - Live-updating rendered display (uses ANSI cursor codes; no curses dep)
  - Dict-keyed player lookup by id (O(1)) instead of list scan (O(n))
  - Configurable host/port via env vars or CLI
  - Graceful disconnect handling
  - Handles all server message types from the v8 protocol

Computational complexity notes:
  - Message dispatch: O(1) — direct dict lookup on msg_type
  - Player lookup on incoming state: O(n) where n = player count, but n <= 2
    so this is effectively O(1). Stored in self.players as dict keyed by id.
  - Render: O(n) per redraw; redraw triggered only on actual state change,
    not on a fixed timer, to avoid wasting CPU.

Threading model:
  - Main thread: asyncio event loop driving the WebSocket
  - Worker thread: blocking sys.stdin reader, posting commands into an
    asyncio.Queue. This is the cleanest way to combine asyncio I/O with
    blocking terminal input — neither library plays well with the other.
"""

import argparse
import asyncio
import json
import os
import sys
import threading
import time

import websockets


DEFAULT_URL = os.environ.get("RHYTHM_SYNC_URL", "ws://localhost:8765")


# --- ANSI helpers ----------------------------------------------------------
CLEAR = "\033[2J\033[H"
CLEAR_LINE = "\033[2K"
HIDE_CURSOR = "\033[?25l"
SHOW_CURSOR = "\033[?25h"
DIM = "\033[2m"
BOLD = "\033[1m"
RESET = "\033[0m"
GREEN = "\033[32m"
YELLOW = "\033[33m"
RED = "\033[31m"
CYAN = "\033[36m"


def bar(value, width=20, color=YELLOW):
    """Render a horizontal progress bar from 0..100."""
    filled = int((value / 100.0) * width)
    return f"{color}{'█' * filled}{DIM}{'░' * (width - filled)}{RESET}"


# --- Client class ----------------------------------------------------------
class RhythmSyncClient:
    """Encapsulates connection state, render state, and the input queue."""

    def __init__(self, url):
        self.url = url
        self.my_id = None
        self.players_by_id = {}      # O(1) lookup by player id
        self.game_state = {}
        self.last_beat = 0
        self.last_notify = ""
        self.last_notify_at = 0
        self.cmd_queue = asyncio.Queue()
        self.dirty = True            # render flag
        self.running = True

    # ---- Message dispatch (O(1) — handler table) --------------------------
    def make_dispatch_table(self):
        return {
            "INIT":             self.handle_init,
            "REJECTED":         self.handle_rejected,
            "STATE_UPDATE":     self.handle_state,
            "ACTION_RESOLVED":  self.handle_state,
            "ROLL_START":       self.handle_state,
            "BEAT":             self.handle_beat,
            "NOTIFY":           self.handle_notify,
            "HISTORY":          self.handle_history,
        }

    def handle_init(self, data):
        self.my_id = data["id"]
        self.dirty = True

    def handle_rejected(self, data):
        print(f"\nServer rejected connection: {data.get('reason', 'unknown')}")
        self.running = False

    def handle_state(self, data):
        self.game_state = data.get("state", {})
        # Index players by id for O(1) lookup later
        self.players_by_id = {p["id"]: p for p in data.get("players", [])}
        self.dirty = True

    def handle_beat(self, data):
        self.last_beat = data["beat_index"]
        self.dirty = True

    def handle_notify(self, data):
        self.last_notify = data["msg"]
        self.last_notify_at = time.time()
        self.dirty = True

    def handle_history(self, data):
        # Print history out-of-band; don't flood the live UI
        print(CLEAR + "Past Duels:")
        for entry in data.get("history", [])[-20:]:
            print(f"  {entry['timestamp']}  {entry.get('match_winner_name', '?')}"
                  f"  ({entry.get('total_rounds_played', '?')} rounds)")
        input("Press Enter to return...")
        self.dirty = True

    # ---- Render -----------------------------------------------------------
    def render(self):
        """Redraw the terminal UI. Called only when self.dirty is True."""
        sys.stdout.write(CLEAR + HIDE_CURSOR)

        me = self.players_by_id.get(self.my_id)
        opp = next((p for p in self.players_by_id.values() if p["id"] != self.my_id), None)

        phase = self.game_state.get("phase", "?")
        round_n = self.game_state.get("round_number", 0)
        bpm = 60000 // self.game_state.get("beat_interval_ms", 800)

        print(f"{BOLD}=== RHYTHM SYNC ==={RESET}    {DIM}phase={phase}  round={round_n}  {bpm}BPM  beat#{self.last_beat}{RESET}")
        print()

        if me:
            print(f"{BOLD}YOU{RESET}  {me['name']}")
            acc_color = GREEN if me["accuracy"] >= 60 else YELLOW
            nrv_color = RED if me["nerves"] >= 60 else (YELLOW if me["nerves"] >= 30 else GREEN)
            print(f"  Accuracy {bar(me['accuracy'], color=acc_color)} {me['accuracy']:5.1f}")
            print(f"  Nerves   {bar(me['nerves'], color=nrv_color)} {me['nerves']:5.1f}")
            print(f"  Streak: {me.get('rhythm_streak', 0)}   Wins: {me.get('round_wins', 0)}"
                  f"   Last tap: {me.get('last_tap_quality', 'none')}"
                  f"{'   [RELOADING]' if me.get('is_reloading') else ''}")
        print()

        if opp:
            print(f"{DIM}OPP{RESET}  {opp['name']}")
            print(f"  Wins: {opp.get('round_wins', 0)}"
                  f"   {'[RELOADING]' if opp.get('is_reloading') else '[ARMED]'}")
        else:
            print(f"{DIM}Waiting for opponent...{RESET}")
        print()

        roll = self.game_state.get("last_roll")
        if roll and phase in ("ROLLING", "ROUND_OVER", "MATCH_OVER"):
            shooter = self.players_by_id.get(roll.get("player_id"), {}).get("name", "?")
            res = "HIT" if roll.get("hit") else "MISS"
            color = GREEN if roll.get("hit") else RED
            print(f"  {BOLD}{shooter} drew:{RESET}  rolled {roll.get('roll')} "
                  f"vs target {roll.get('target_to_beat')}  -> {color}{res}{RESET}")
            print()

        # Notification (auto-fades after 3s)
        if self.last_notify and (time.time() - self.last_notify_at) < 3:
            print(f"  {CYAN}>> {self.last_notify}{RESET}")
            print()

        print(f"{DIM}Commands: name <X> | ready | tap | shoot | taunt | history | quit{RESET}")
        print("> ", end="", flush=True)
        self.dirty = False

    # ---- Networking -------------------------------------------------------
    async def receiver(self, socket):
        dispatch = self.make_dispatch_table()
        async for raw in socket:
            try:
                data = json.loads(raw)
            except json.JSONDecodeError:
                continue
            handler = dispatch.get(data.get("type"))
            if handler:
                handler(data)

    async def sender(self, socket):
        """Pull commands from the queue (fed by the input thread) and send them."""
        while self.running:
            try:
                cmd = await asyncio.wait_for(self.cmd_queue.get(), timeout=0.2)
            except asyncio.TimeoutError:
                if self.dirty:
                    self.render()
                continue

            # Auto-expire notification after 3s even with no new messages
            if self.last_notify and (time.time() - self.last_notify_at) > 3:
                self.last_notify = ""
                self.dirty = True

            payload = self.parse_command(cmd)
            if payload is None:
                continue
            if payload == "QUIT":
                self.running = False
                break
            await socket.send(json.dumps(payload))

    def parse_command(self, cmd):
        # V3 FIX (TC-15): early-return on empty commands BEFORE lowercasing
        # to handle Ctrl+D (EOF) which produced None and crashed.
        if not cmd or not cmd.strip():
            return None
        cmd = cmd.strip().lower()
        if cmd == "quit":
            return "QUIT"
        if cmd == "ready":
            return {"type": "READY"}
        if cmd == "tap":
            return {"type": "TAP"}
        if cmd == "shoot":
            return {"type": "SHOOT"}
        if cmd == "taunt":
            return {"type": "TAUNT"}
        if cmd == "history":
            return {"type": "GET_HISTORY"}
        if cmd.startswith("name "):
            return {"type": "SET_NAME", "name": cmd[5:].strip()}
        return None

    # ---- Input thread (blocking reads) ------------------------------------
    def input_loop(self, loop):
        """Blocking stdin reader on a worker thread.
        Pushes lines into the asyncio queue from the loop thread."""
        while self.running:
            try:
                line = sys.stdin.readline()
            except Exception:
                break
            if not line:
                break
            asyncio.run_coroutine_threadsafe(self.cmd_queue.put(line), loop)

    # ---- Entry point ------------------------------------------------------
    async def run(self):
        try:
            async with websockets.connect(self.url) as socket:
                loop = asyncio.get_event_loop()
                input_thread = threading.Thread(
                    target=self.input_loop, args=(loop,), daemon=True
                )
                input_thread.start()

                await asyncio.gather(
                    self.receiver(socket),
                    self.sender(socket),
                )
        except (websockets.ConnectionClosed, ConnectionRefusedError) as e:
            print(f"\nConnection lost: {e}")
        finally:
            sys.stdout.write(SHOW_CURSOR)


def main():
    parser = argparse.ArgumentParser(description="Rhythm Sync terminal client")
    parser.add_argument("--url", default=DEFAULT_URL,
                        help="WebSocket URL (default: ws://localhost:8765)")
    args = parser.parse_args()

    client = RhythmSyncClient(args.url)
    try:
        asyncio.run(client.run())
    except KeyboardInterrupt:
        sys.stdout.write(SHOW_CURSOR + "\n")
        sys.exit(0)


if __name__ == "__main__":
    main()
