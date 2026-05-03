import React, { useMemo } from 'react';

const STATUS_MAP = {
  sand:     { emoji: '🏜️', label: 'sand in eyes' },
  lethal:   { emoji: '🔥', label: 'lethal' },
  aimed:    { emoji: '🎯', label: 'aimed' },
  stressed: { emoji: '😤', label: 'stressed' },
  idle:     { emoji: '💤', label: 'idle' },
  ready:    { emoji: '✓',  label: 'ready' },
  reload:   { emoji: '🔄', label: 'reloading' },
};

// Moved outside to stay pure and reusable
function statusFor(player) {
  if (!player) return null;
  if (player.is_reloading) return STATUS_MAP.reload;
  
  // Use the player's own 'is_taunted' flag if the server handles the timer
  // or stick to the timestamp logic if preferred
  if (player.is_taunted) return STATUS_MAP.sand;

  const acc = player.accuracy ?? 0;
  const nrv = player.nerves ?? 0;
  
  if (nrv >= 70) return STATUS_MAP.stressed;
  if (acc >= 85 && nrv < 40) return STATUS_MAP.lethal;
  if (acc >= 55 && nrv < 50) return STATUS_MAP.aimed;
  
  return STATUS_MAP.idle;
}

const ScoreBoard = ({
  me = null,
  opponent = null,
  round = 1,
  roundsToWin = 2,
  phase = 'LOBBY',
  matchTime = 0,
  wildWest = false,
}) => {
  const formatTime = (seconds) => {
    const s = Math.max(0, Math.floor(seconds));
    const mm = Math.floor(s / 60).toString().padStart(2, '0');
    const ss = (s % 60).toString().padStart(2, '0');
    return `${mm}:${ss}`;
  };

  const inLobby = phase === 'LOBBY' || phase === 'READY_UP';

  // useMemo prevents "Impure" jitter and only runs when stats change
  const myStatus = useMemo(() => !inLobby ? statusFor(me) : null, [me, inLobby]);
  const oppStatus = useMemo(() => !inLobby ? statusFor(opponent) : null, [opponent, inLobby]);

  return (
    <nav className="w-full bg-[#131820] text-white px-4 py-3 rounded-xl shadow-xl border border-slate-800 flex justify-between items-center gap-4">
      <PlayerSlot
        player={me}
        fallback="You"
        roundsToWin={roundsToWin}
        tone="self"
        inLobby={inLobby}
        status={myStatus}
      />

      <div className="text-center min-w-[120px]">
        <p className="text-[10px] uppercase tracking-[0.25em] text-slate-500">
          Round {round} / {roundsToWin * 2 - 1}
          {wildWest && <span className="text-amber-400 ml-1 font-bold animate-pulse">· WILD WEST</span>}
        </p>
        <p className="text-xl font-mono font-bold text-amber-400 drop-shadow-[0_0_8px_rgba(251,191,36,0.4)]">
          {formatTime(matchTime)}
        </p>
        <p className="text-[10px] text-slate-400 uppercase tracking-widest font-semibold mt-1">
          {phase.replace('_', ' ')}
        </p>
      </div>

      <PlayerSlot
        player={opponent}
        fallback="Waiting…"
        roundsToWin={roundsToWin}
        tone="opp"
        inLobby={inLobby}
        status={oppStatus}
      />
    </nav>
  );
};

function PlayerSlot({ player, fallback, roundsToWin, tone, inLobby, status }) {
  const isSelf = tone === 'self';
  const nameColor = isSelf ? 'text-amber-300' : 'text-slate-300';
  const align = isSelf ? 'items-start' : 'items-end';
  const name = player?.name ?? fallback;
  const wins = player?.round_wins ?? 0;
  const ready = player?.ready;

  let lobbyText = '';
  let lobbyColor = 'text-slate-500';
  if (inLobby) {
    if (ready) { lobbyText = 'READY'; lobbyColor = 'text-emerald-400'; }
    else if (player) { lobbyText = 'PREPARING...'; lobbyColor = 'text-slate-500'; }
  }

  return (
    <div className={`flex flex-col ${align} flex-1 min-w-0`}>
      <div className={`flex items-center gap-2 ${!isSelf ? 'flex-row-reverse' : ''}`}>
        {status && (
          <span
            className="text-2xl transition-all duration-300 transform scale-110"
            title={status.label}
          >
            {status.emoji}
          </span>
        )}
        <p className={`text-sm font-black uppercase tracking-tight truncate max-w-[140px] ${nameColor}`}>
          {name}
        </p>
      </div>
      
      <div className={`flex gap-1.5 mt-1.5 ${!isSelf ? 'flex-row-reverse' : ''}`}>
        {Array.from({ length: roundsToWin }).map((_, i) => (
          <div
            key={i}
            className={`w-3.5 h-3.5 rounded-full border-2 transition-colors duration-500 ${
              i < wins
                ? 'bg-amber-500 border-amber-300 shadow-[0_0_5px_rgba(245,158,11,0.6)]'
                : 'bg-slate-900 border-slate-700'
            }`}
          />
        ))}
      </div>
      
      <p className={`text-[10px] uppercase tracking-tighter mt-1.5 h-3 font-black ${lobbyColor}`}>
        {lobbyText}
      </p>
    </div>
  );
}

export default ScoreBoard;