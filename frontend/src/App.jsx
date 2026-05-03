/* eslint-disable react-hooks/set-state-in-effect */
import { useEffect, useMemo, useRef, useState } from 'react';
import VerticalBar from './components/VerticalBar';
import GameModal from './components/GameModal';
import ScoreBoard from './components/ScoreBoard';
import BeatRing from './components/BeatRing';
import SlotMachineRoll from './components/SlotMachineRoll';
import HistoryModal from './components/HistoryModal';
import TutorialModal from './components/TutorialModal';
import NameEntry from './components/NameEntry';

// ---- LAN / deployment override --------------------------------------------
// Leave null to auto-detect (uses window.location.hostname, port 8765).
// To test across devices on a LAN, set e.g. 'ws://192.168.1.4:8765'.
const BACKEND_URL = 'ws://192.168.1.4:8765';
// ---------------------------------------------------------------------------

function resolveBackend() {
  if (BACKEND_URL) return BACKEND_URL;
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const host = window.location.hostname || 'localhost';
  return `${proto}//${host}:8765`;
}

function App() {
  const [gameState, setGameState] = useState({
    phase: 'LOBBY',
    timer: 0,
    match_time: 0,
    connected: 0,
    ready: 0,
    round_number: 1,
    rounds_to_win: 2,
    round_winner: null,
    match_winner: null,
    last_roll: null,
    beat_interval_ms: 800,
    beat_index: 0,
    wild_west: false,
    wild_west_votes: 0,
  });

  const [players, setPlayers] = useState([]);
  const [myId, setMyId] = useState(null);
  const [notification, setNotification] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [history, setHistory] = useState([]);
  const [beatIndex, setBeatIndex] = useState(0);
  const [beatIntervalMs, setBeatIntervalMs] = useState(800);
  const [rejected, setRejected] = useState(null);
  const [shakeKey, setShakeKey] = useState(0);

  const socketRef = useRef(null);
  const pressedKeys = useRef(new Set());
  const phaseRef = useRef('LOBBY');
  const notifTimerRef = useRef(null);
  const prevTauntUntilRef = useRef(0);
  const clockOffsetRef = useRef(0);
  const iAmSandedRef = useRef(false);

  const me = useMemo(
    () => players.find((p) => p.id === myId) ?? null,
    [players, myId]
  );
  const opponent = useMemo(
    () => players.find((p) => p.id !== myId) ?? null,
    [players, myId]
  );

  useEffect(() => {
    phaseRef.current = gameState.phase;
  }, [gameState.phase]);

  // Trigger screen shake when my taunt_until goes up (server hit me with a taunt)
  useEffect(() => {
    const tu = me?.taunt_until ?? 0;
    if (tu > prevTauntUntilRef.current) {
      setShakeKey((k) => k + 1);
    }
    prevTauntUntilRef.current = tu;
  }, [me?.taunt_until]);

  useEffect(() => {
    const url = resolveBackend();
    const socket = new WebSocket(url);
    socketRef.current = socket;

    socket.onopen = () => console.log('Connected:', url);
    socket.onerror = (e) => console.error('WS error', e);
    socket.onclose = () => console.log('Disconnected');

    socket.onmessage = (event) => {
      const data = JSON.parse(event.data);
  if (data.server_time) {
    clockOffsetRef.current = data.server_time * 1000 - Date.now();
  }

  if (data.players) {
    setPlayers(data.players);
    // Compute the taunt flag here, where a side effect is acceptable,
    // rather than during render
    const correctedNow = Date.now() + clockOffsetRef.current;
    const myPlayer = data.players.find((p) => p.id === myId);
    iAmSandedRef.current = (myPlayer?.taunt_until ?? 0) * 1000 > correctedNow;
  }

      switch (data.type) {
        case 'INIT':
          setMyId(data.id);
          break;
        case 'REJECTED':
          setRejected(data.reason ?? 'Connection refused.');
          break;
        case 'STATE_UPDATE':
        case 'ACTION_RESOLVED':
        case 'ROLL_START':
          if (data.state) setGameState(data.state);
          if (data.players) setPlayers(data.players);
          break;
        case 'BEAT':
          setBeatIndex(data.beat_index);
          if (data.interval_ms) setBeatIntervalMs(data.interval_ms);
          break;
        case 'NOTIFY':
          setNotification(data.msg);
          if (notifTimerRef.current) clearTimeout(notifTimerRef.current);
          notifTimerRef.current = setTimeout(() => setNotification(''), 3000);
          break;
        case 'HISTORY':
          setHistory(data.history || []);
          break;
        default:
          break;
      }
    };

    return () => {
      if (notifTimerRef.current) clearTimeout(notifTimerRef.current);
      socket.close();
    };
  }, []);

  useEffect(() => {
    const onDown = (e) => {
      if (pressedKeys.current.has(e.code)) return;
      pressedKeys.current.add(e.code);
      const sock = socketRef.current;
      if (!sock || sock.readyState !== WebSocket.OPEN) return;

      if (e.code === 'Space' && phaseRef.current === 'PLAYING') {
        e.preventDefault();
        sock.send(JSON.stringify({ type: 'TAP' }));
      } else if (e.code === 'Enter' && phaseRef.current === 'PLAYING') {
        sock.send(JSON.stringify({ type: 'SHOOT' }));
      } else if ((e.code === 'KeyT') && phaseRef.current === 'PLAYING') {
        sock.send(JSON.stringify({ type: 'TAUNT' }));
      }
    };
    const onUp = (e) => pressedKeys.current.delete(e.code);
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, []);

  const send = (payload) => {
    const sock = socketRef.current;
    if (sock?.readyState === WebSocket.OPEN) sock.send(JSON.stringify(payload));
  };

  const submitName = (name) => send({ type: 'SET_NAME', name });
  const readyUp = () => send({ type: 'READY' });
  const restart = () => send({ type: 'RESTART_MATCH' });
  const taunt = () => send({ type: 'TAUNT' });
  const toggleWildWest = () =>
    send({ type: 'VOTE_WILD_WEST', value: !(me?.vote_wild_west ?? false) });
  const openHistory = () => {
    send({ type: 'GET_HISTORY' });
    setHistoryOpen(true);
  };

  const myAcc = me?.accuracy ?? 0;
  const myNerves = me?.nerves ?? 0;
  const myTapCounter = me?.tap_counter ?? 0;
  const nowMs = (gameState.server_time ?? 0) * 1000;
  const iAmSanded = (me?.taunt_until ?? 0) * 1000 > nowMs;

  const canTaunt =
    me &&
    !me.is_reloading &&
    myAcc >= 20 &&
    (me.taunt_ready_at ?? 0) * 1000 <= nowMs;

  const isLobby = gameState.phase === 'LOBBY' || gameState.phase === 'READY_UP';
  const isMatchOver = gameState.phase === 'MATCH_OVER';
  const isRolling = gameState.phase === 'ROLLING';
  const isRoundOver = gameState.phase === 'ROUND_OVER';

  let lobbyStatus = null;
  if (isLobby) {
    if (gameState.connected < 2) {
      lobbyStatus = 'Waiting for a second gunslinger…';
    } else if (me?.ready && !opponent?.ready) {
      lobbyStatus = `Waiting for ${opponent?.name ?? 'opponent'} to ready up…`;
    } else if (!me?.ready && opponent?.ready) {
      lobbyStatus = `${opponent?.name ?? 'Opponent'} is ready. Your move.`;
    } else if (me?.ready && opponent?.ready) {
      lobbyStatus = 'Both ready — duel starting…';
    }
  }

  const rollKey = gameState.last_roll
    ? `r${gameState.round_number}-${gameState.last_roll.player_id}-${gameState.last_roll.roll}`
    : 'none';

  if (rejected) {
    return (
      <div className="min-h-screen bg-[#1b222c] text-slate-100 font-sans flex items-center justify-center p-6">
        <div className="bg-[#252d3a] border-2 border-amber-700 rounded-2xl p-8 max-w-md text-center shadow-2xl">
          <h2 className="text-3xl font-black text-amber-400 mb-3">Saloon's full</h2>
          <p className="text-slate-300 mb-6">{rejected}</p>
          <button
            onClick={() => window.location.reload()}
            className="px-6 py-3 border-2 border-amber-500 text-amber-400 hover:bg-amber-500 hover:text-black font-bold rounded-lg transition-colors tracking-widest"
          >
            TRY AGAIN
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      // Re-keyed on taunt hit so the animation restarts
      key={`shake-root-${shakeKey}`}
      className={`min-h-screen bg-[#1b222c] text-slate-100 font-sans flex flex-col items-center p-6 select-none overflow-hidden relative ${
        iAmSanded ? 'animate-[sand-shake_0.6s_ease-out]' : ''
      }`}
    >
      <div
        className="pointer-events-none absolute inset-0 opacity-30"
        style={{
          background:
            'radial-gradient(ellipse at center, transparent 40%, rgba(0,0,0,0.6) 100%)',
        }}
      />

      {/* Sand overlay — amber vignette when you got taunted */}
      {iAmSanded && (
        <div className="pointer-events-none absolute inset-0 z-20 animate-[sand-fade_1.5s_ease-out_forwards]"
             style={{
               background:
                 'radial-gradient(ellipse at center, transparent 20%, rgba(180,83,9,0.45) 100%)',
             }}
        />
      )}

      <div className="w-full max-w-4xl flex flex-col items-center gap-3 mt-2 z-10">
        <div className="w-full flex justify-between items-center">
          <div className="flex gap-2">
            <button
              onClick={openHistory}
              className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm font-bold rounded-lg border border-slate-700 transition-colors"
            >
              Past Duels
            </button>
            <button
              onClick={() => setTutorialOpen(true)}
              className="w-9 h-9 flex items-center justify-center bg-slate-800 hover:bg-slate-700 text-amber-400 text-lg font-black rounded-lg border border-slate-700 transition-colors"
              aria-label="How to play"
              title="How to play"
            >
              ?
            </button>
          </div>
          <div className="text-xs text-slate-500 font-mono">
            {gameState.connected}/2 online · {Math.round(60000 / beatIntervalMs)} BPM
            {gameState.wild_west && <span className="text-amber-400 ml-1">· WW</span>}
          </div>
        </div>

        <ScoreBoard
          me={me}
          opponent={opponent}
          round={gameState.round_number}
          roundsToWin={gameState.rounds_to_win ?? 2}
          phase={gameState.phase}
          matchTime={gameState.match_time}
          wildWest={gameState.wild_west}
        />

        <div className="h-8 flex items-center">
          {notification && (
            <div className="px-6 py-2 bg-amber-600 text-white font-bold rounded-lg shadow-lg text-sm">
              {notification}
            </div>
          )}
        </div>
      </div>

      <div className="flex-1 w-full max-w-5xl flex items-center justify-between px-4 my-6 relative z-10 gap-6">
        <div className="flex flex-col items-center gap-3 bg-[#252d3a] p-4 rounded-xl shadow-lg border border-slate-700">
          <span className="font-bold text-slate-300 tracking-wide text-xs">ACCURACY</span>
          <VerticalBar percentage={myAcc} isNerves={false} />
        </div>

        <div className="flex-1 flex flex-col items-center justify-center gap-5 min-h-[400px]">
          {isLobby ? (
            <div className="flex flex-col items-center gap-6 bg-[#252d3a] p-10 rounded-2xl shadow-xl border border-slate-700 w-full max-w-md">
              <h1 className="text-5xl font-extrabold tracking-tight text-white drop-shadow-md">
                Rhythm Sync
              </h1>
              <p className="text-slate-400 text-sm italic text-center">
                Tap the beat. Hold your nerves. Draw when the moment is right.
              </p>

              {lobbyStatus && (
                <div className="text-amber-400 text-sm font-bold text-center px-4 py-2 bg-black/30 rounded-lg border border-slate-700 w-full">
                  {lobbyStatus}
                </div>
              )}

              <NameEntry currentName={me?.name} onSubmit={submitName} />

              {/* Wild West mode — both players must vote yes */}
              <div className="w-full flex items-center justify-between px-4 py-3 bg-black/30 rounded-lg border border-slate-700">
                <div className="flex flex-col">
                  <label htmlFor="ww-toggle" className="text-sm font-bold text-amber-300 cursor-pointer">
                    Wild West Mode
                  </label>
                  <span className="text-[10px] text-slate-500">
                    Faster tempo, tighter windows
                    {gameState.wild_west_votes > 0 &&
                      ` · ${gameState.wild_west_votes}/2 voted`}
                  </span>
                </div>
                <input
                  id="ww-toggle"
                  type="checkbox"
                  checked={me?.vote_wild_west ?? false}
                  onChange={toggleWildWest}
                  disabled={me?.ready}
                  className="w-5 h-5 accent-amber-500 cursor-pointer disabled:cursor-not-allowed"
                />
              </div>

              <button
                onClick={readyUp}
                disabled={me?.ready || gameState.connected < 2}
                className="w-full px-8 py-4 bg-amber-600 text-white text-xl font-bold rounded-xl shadow-[0_6px_0_rgb(120,53,15)] hover:bg-amber-500 active:shadow-[0_0px_0_rgb(120,53,15)] active:translate-y-[6px] transition-all disabled:bg-slate-600 disabled:shadow-[0_6px_0_rgb(30,41,59)] disabled:cursor-not-allowed"
              >
                {gameState.connected < 2
                  ? 'Waiting for opponent…'
                  : me?.ready
                  ? '✓ Ready — waiting…'
                  : 'Ready Up'}
              </button>

              <button
                onClick={() => setTutorialOpen(true)}
                className="text-xs text-slate-500 hover:text-amber-400 underline italic"
              >
                New? Read how to play
              </button>
            </div>
          ) : isRolling && gameState.last_roll ? (
            <SlotMachineRoll
              key={rollKey}
              roll={gameState.last_roll}
              isMe={gameState.last_roll.player_id === myId}
              players={players}
            />
          ) : (
            <>
              <BeatRing
                beatIndex={beatIndex}
                beatIntervalMs={beatIntervalMs}
                tapQuality={me?.last_tap_quality ?? 'none'}
                tapCounter={myTapCounter}
                isReloading={me?.is_reloading}
                phase={gameState.phase}
              />

              {gameState.phase === 'COUNTDOWN' && (
                <div className="text-7xl font-black text-amber-400 drop-shadow-lg tabular-nums">
                  {gameState.timer}
                </div>
              )}

              {gameState.phase === 'PLAYING' && (
                <div className="flex flex-col items-center gap-3">
                  <div className="flex gap-4">
                    <button
                      onClick={() => send({ type: 'TAP' })}
                      disabled={me?.is_reloading}
                      className="px-6 py-3 bg-slate-700 text-slate-200 text-sm font-bold rounded-xl shadow-[0_6px_0_rgb(51,65,85)] hover:bg-slate-600 active:shadow-[0_0px_0_rgb(51,65,85)] active:translate-y-[6px] transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      TAP [Space]
                    </button>
                    <button
                      onClick={() => send({ type: 'SHOOT' })}
                      disabled={me?.is_reloading}
                      className="px-6 py-3 bg-amber-600 text-white text-sm font-bold rounded-xl shadow-[0_6px_0_rgb(120,53,15)] hover:bg-amber-500 active:shadow-[0_0px_0_rgb(120,53,15)] active:translate-y-[6px] transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {me?.is_reloading ? 'RELOADING…' : 'DRAW [Enter]'}
                    </button>
                    <button
                      onClick={taunt}
                      disabled={!canTaunt}
                      title="Spend 20 accuracy to rattle your opponent"
                      className="px-6 py-3 bg-red-800 text-amber-200 text-sm font-bold rounded-xl shadow-[0_6px_0_rgb(127,29,29)] hover:bg-red-700 active:shadow-[0_0px_0_rgb(127,29,29)] active:translate-y-[6px] transition-all disabled:opacity-30 disabled:cursor-not-allowed"
                    >
                      🏜️ TAUNT [T]
                    </button>
                  </div>
                  <div className="text-[10px] text-slate-600 uppercase tracking-[0.25em]">
                    Taunt costs 20 accuracy · cooldown 6s
                  </div>
                </div>
              )}

              {isRoundOver && gameState.last_roll && (
                <div className="bg-[#252d3a] p-5 rounded-2xl shadow-xl border-2 border-amber-500 flex flex-col items-center gap-1">
                  <span className="text-xs font-bold text-slate-400 tracking-widest">
                    ROUND {gameState.round_number}
                  </span>
                  <div className="text-2xl font-extrabold text-white">
                    Rolled {gameState.last_roll.roll}
                    <span className="text-slate-500"> · needed </span>
                    {gameState.last_roll.target_to_beat ?? Math.round(101 - (gameState.last_roll.hit_chance ?? 50))}+
                  </div>
                  <div className="text-amber-400 font-bold mt-1">
                    {gameState.round_winner === myId ? 'You won the round.' : 'Round lost.'}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex flex-col items-center gap-3 bg-[#252d3a] p-4 rounded-xl shadow-lg border border-slate-700">
          <span className="font-bold text-slate-300 tracking-wide text-xs">NERVES</span>
          <VerticalBar percentage={myNerves} isNerves={true} />
        </div>
      </div>

      <GameModal
        isVisible={isMatchOver}
        isWinner={gameState.match_winner === myId}
        myScore={me?.round_wins ?? 0}
        opponentScore={opponent?.round_wins ?? 0}
        roundsPlayed={gameState.round_number}
        onRestart={restart}
      />

      <HistoryModal
        isOpen={historyOpen}
        onClose={() => setHistoryOpen(false)}
        history={history}
      />

      <TutorialModal
        isOpen={tutorialOpen}
        onClose={() => setTutorialOpen(false)}
      />

      <style>{`
        @keyframes sand-shake {
          0%, 100% { transform: translate3d(0, 0, 0); }
          10%      { transform: translate3d(-6px, 2px, 0); }
          20%      { transform: translate3d(5px, -3px, 0); }
          30%      { transform: translate3d(-4px, 3px, 0); }
          40%      { transform: translate3d(4px, -2px, 0); }
          50%      { transform: translate3d(-3px, 2px, 0); }
          60%      { transform: translate3d(3px, -2px, 0); }
          70%      { transform: translate3d(-2px, 1px, 0); }
          80%      { transform: translate3d(2px, -1px, 0); }
          90%      { transform: translate3d(-1px, 0, 0); }
        }
        @keyframes sand-fade {
          0%   { opacity: 1; }
          100% { opacity: 0; }
        }
      `}</style>
    </div>
  );
}

export default App;