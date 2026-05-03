# Rhythm Sync - WebSocket Server

## Overview
This is the authoritative backend server for the Rhythm Sync network project. Written in Python using the `asyncio` and `websockets` libraries, it manages concurrent TCP connections, handles the authoritative state machine, and broadcasts game updates in real-time.

## Architecture
* **0.0.0.0 Binding:** The server is bound to all available network interfaces (`"0.0.0.0"`). This allows it to accept connections from the local machine (localhost) as well as any other device on the local network.
* **Asynchronous Event Loop:** The server utilizes a continuous `game_loop()` running at a fixed `TICK_RATE` (0.1s) to handle time-based degradation of player stats (stress and sync drift).
* **Authoritative State:** To prevent client-side manipulation, all critical game variables (accuracy, nerves, connection counts, and rhythm streak calculations) are stored exclusively in the `game_state` and `PLAYERS` dictionaries on the server.
* **Broadcast Mechanism:** Updates are serialized into JSON and pushed simultaneously to all connected clients using `asyncio.gather`. Disconnected or dead sockets are automatically caught and purged from the active players list.

## Core Mechanics
The rhythm evaluation calculates the delta between a player's `last_tap_time` and the current time (`time.monotonic()`). It categorizes the interval against a target baseline, assigning an exponential reward for consecutive "perfect" taps, while immediately penalizing "spam" inputs (intervals < 0.08s) with heavy system stress.

## Running Locally
Ensure you have Python installed and your virtual environment activated (if using one).

```bash
pip install websockets
python server.py