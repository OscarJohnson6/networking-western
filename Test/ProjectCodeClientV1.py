"""
ProjectCodeClientV1.py — Rhythm Sync terminal client (initial version)

This is the first-pass code generated against the design document. It connects
to the Rhythm Sync server, displays game state, and accepts player input.

Known limitations of this version (addressed in V2):
  - Single-threaded blocking input prevents simultaneous render and keystroke
  - No protocol version handshake or message validation
  - Linear scan of player list on every render
  - Hardcoded host/port
"""

import asyncio
import json
import sys

import websockets

SERVER_URL = "ws://localhost:8765"


async def receiver(socket):
    """Read messages from the server and print them."""
    async for message in socket:
        data = json.loads(message)
        msg_type = data.get("type")

        if msg_type == "INIT":
            print(f"[CONNECTED] Player ID: {data['id']}")
        elif msg_type == "STATE_UPDATE":
            state = data.get("state", {})
            players = data.get("players", [])
            print(f"[STATE] phase={state.get('phase')} round={state.get('round_number')}")
            for p in players:
                print(f"  {p['name']}: acc={p['accuracy']:.0f} nrv={p['nerves']:.0f}")
        elif msg_type == "BEAT":
            print(f"[BEAT] #{data['beat_index']}")
        elif msg_type == "NOTIFY":
            print(f"[NOTIFY] {data['msg']}")
        elif msg_type == "ROLL_START":
            roll = data.get("state", {}).get("last_roll", {})
            print(f"[ROLL] {roll.get('roll')} vs {roll.get('target_to_beat')}")


async def sender(socket):
    """Read user input and send commands."""
    while True:
        cmd = input("> ").strip().lower()
        if cmd == "ready":
            await socket.send(json.dumps({"type": "READY"}))
        elif cmd == "tap":
            await socket.send(json.dumps({"type": "TAP"}))
        elif cmd == "shoot":
            await socket.send(json.dumps({"type": "SHOOT"}))
        elif cmd == "taunt":
            await socket.send(json.dumps({"type": "TAUNT"}))
        elif cmd.startswith("name "):
            name = cmd[5:].strip()
            await socket.send(json.dumps({"type": "SET_NAME", "name": name}))
        elif cmd == "quit":
            break


async def main():
    async with websockets.connect(SERVER_URL) as socket:
        await asyncio.gather(receiver(socket), sender(socket))


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        sys.exit(0)
