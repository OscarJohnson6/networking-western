import { useEffect, useState, useRef } from 'react';

/**
 * SlotMachineRoll v5
 *
 * Three-phase reveal: SPIN (1.2s) -> SETTLE (0.6s) -> REVEAL.
 * Parent remounts this component per roll via a `key` prop.
 *
 * Bug fix: the roll data is SNAPSHOTTED into local state on mount via the
 * lazy initializer. After mount, the component does not read the `roll`
 * prop again — any subsequent parent re-renders don't disturb the animation.
 * This fixes the "everything disappears then reappears" bug where the roll
 * reference changing mid-animation caused re-renders at bad moments.
 */
export default function SlotMachineRoll({ roll, isMe, players }) {
  // Snapshot everything we need on mount. Prop changes after this are ignored.
  const [snapshot] = useState(() => ({
    roll,
    isMe,
    shooterName:
      players.find((p) => p.id === roll.player_id)?.name ??
      (isMe ? 'You' : 'Opponent'),
  }));

  const [phase, setPhase] = useState('SPIN');
  const [displayRoll, setDisplayRoll] = useState(
    () => Math.floor(Math.random() * 100) + 1
  );
  const spinRef = useRef(null);

  useEffect(() => {
    spinRef.current = setInterval(() => {
      setDisplayRoll(Math.floor(Math.random() * 100) + 1);
    }, 55);

    const settleT = setTimeout(() => {
      clearInterval(spinRef.current);
      setPhase('SETTLE');
      setDisplayRoll(snapshot.roll.roll);
    }, 1200);

    const revealT = setTimeout(() => setPhase('REVEAL'), 1800);

    return () => {
      clearInterval(spinRef.current);
      clearTimeout(settleT);
      clearTimeout(revealT);
    };
  }, [snapshot.roll.roll]);

  const r = snapshot.roll;
  const hit = r.hit;
  const accentColor =
    phase === 'REVEAL' ? (hit ? 'text-emerald-400' : 'text-red-500') : 'text-amber-300';
  const borderColor =
    phase === 'REVEAL' ? (hit ? 'border-emerald-500' : 'border-red-600') : 'border-amber-600';

  return (
    <div className={`
      relative bg-[#1a1f28] p-8 rounded-3xl shadow-2xl border-4 ${borderColor}
      flex flex-col items-center gap-5 min-w-[460px]
      transition-colors duration-300
      ${phase === 'REVEAL' ? 'animate-[pulse_0.6s_ease-out]' : ''}
    `}>
      <div className="text-xs font-bold tracking-[0.25em] text-slate-400 uppercase">
        {snapshot.shooterName} drew their piece
      </div>

      <div className="flex items-center gap-4">
        <div className="flex flex-col items-center">
          <div className="text-[10px] font-bold text-slate-500 tracking-widest mb-1">ROLLED</div>
          <div className={`
            relative text-7xl font-black tabular-nums
            ${phase === 'SPIN' ? 'text-slate-300 blur-[1px]' : accentColor}
            ${phase === 'SETTLE' ? 'animate-[bounce_0.4s_ease-out]' : ''}
            transition-all duration-200
            w-[140px] text-center
            bg-black/40 rounded-xl py-2 border-2 border-slate-700
          `}>
            {String(displayRoll).padStart(2, '0')}
          </div>
        </div>

        <div className="text-4xl text-slate-600 font-thin pb-1">vs</div>

        <div className="flex flex-col items-center">
          <div className="text-[10px] font-bold text-slate-500 tracking-widest mb-1">
            BEAT
          </div>
          <div className="text-7xl font-black tabular-nums text-amber-300 w-[140px] text-center bg-black/40 rounded-xl py-2 border-2 border-slate-700">
            {r.target_to_beat ?? Math.round(101 - (r.hit_chance ?? r.needed ?? 50))}
          </div>
        </div>
      </div>

      {(phase === 'SETTLE' || phase === 'REVEAL') && (
        <>
          <div className="flex gap-3 text-xs font-mono text-slate-400 animate-[fadeIn_0.3s_ease-out]">
            <StatChip label="acc" value={`+${r.accuracy_component}`} tone="pos" />
            <StatChip label="nrv" value={`-${r.nerves_component}`} tone="neg" />
            {r.streak_bonus > 0 && (
              <StatChip label={`×${r.streak}`} value={`+${r.streak_bonus}`} tone="pos" />
            )}
          </div>

          {r.was_clamped && (
            <div className="text-[10px] text-slate-500 italic animate-[fadeIn_0.3s_ease-out]">
              target floored at {r.target_to_beat ?? 5} — can't get easier than this
            </div>
          )}
        </>
      )}

      {phase === 'REVEAL' && (
        <div className={`
          text-3xl font-black tracking-widest mt-1 animate-[fadeIn_0.25s_ease-out]
          ${hit ? 'text-emerald-400' : 'text-red-500'}
        `}>
          {hit ? '★ HIT ★' : 'MISS'}
        </div>
      )}

      <style>{`
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(4px); }
          to   { opacity: 1; transform: translateY(0); }
        }
      `}</style>
    </div>
  );
}

function StatChip({ label, value, tone }) {
  const color = tone === 'pos' ? 'text-emerald-400' : 'text-red-400';
  return (
    <span className="px-2 py-1 bg-black/40 rounded border border-slate-700">
      <span className="text-slate-500">{label}</span>{' '}
      <span className={color}>{value}</span>
    </span>
  );
}