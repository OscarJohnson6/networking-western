/**
 * VerticalBar v7 — stepped glow for peripheral readability.
 *
 * Three glow stages:
 *   50%+ : subtle static glow
 *   75%+ : stronger glow
 *   90%+ : distinct animation (ripple for accuracy, pulse for nerves)
 *
 * Solves change-blindness — "I'm nearly maxed" reads without looking at
 * the number. Nerves pulse uses a fixed 1.2s period (not BPM-synced) so it
 * doesn't compete with the beat ring for attention.
 */
const VerticalBar = ({ percentage = 0, label, isNerves = false }) => {
  const v = Math.min(Math.max(percentage, 0), 100);

  let barClass;
  if (isNerves) {
    barClass =
      v < 35 ? 'bg-emerald-500' :
      v < 70 ? 'bg-amber-400' :
               'bg-red-500';
  } else {
    barClass = 'bg-gradient-to-t from-amber-700 to-amber-300';
  }

  const level = v >= 90 ? 3 : v >= 75 ? 2 : v >= 50 ? 1 : 0;

  let glowHex;
  if (isNerves) {
    glowHex = v >= 70 ? '239,68,68' : v >= 35 ? '251,191,36' : '16,185,129';
  } else {
    glowHex = '251,191,36';
  }

  const borderColor =
    level === 0 ? 'border-slate-700' :
    (isNerves && v >= 70) ? 'border-red-500' :
    'border-amber-500';

  const shadowStyle = level === 0
    ? {}
    : {
        boxShadow:
          level === 1 ? `0 0 10px rgba(${glowHex},0.35)` :
          level === 2 ? `0 0 18px rgba(${glowHex},0.55)` :
                        `0 0 28px rgba(${glowHex},0.75)`,
      };

  const showRipple = level === 3 && !isNerves;
  const showPulse = level === 3 && isNerves;

  return (
    <div className="flex flex-col items-center gap-2">
      <div
        className={`relative w-12 h-56 rounded-lg overflow-hidden border-2 shadow-inner bg-slate-900 transition-all ${borderColor} ${
          showPulse ? 'animate-[nerve-pulse_1.2s_ease-in-out_infinite]' : ''
        }`}
        style={shadowStyle}
      >
        <div
          className={`absolute bottom-0 left-0 w-full transition-all duration-150 ease-linear ${barClass}`}
          style={{ height: `${v}%` }}
        />
        {showRipple && (
          <div
            className="absolute inset-x-0 bottom-0 pointer-events-none"
            style={{
              height: `${v}%`,
              background:
                'linear-gradient(0deg, transparent 0%, rgba(255,255,255,0.35) 50%, transparent 100%)',
              backgroundSize: '100% 40%',
              animation: 'acc-ripple 1.1s linear infinite',
            }}
          />
        )}
      </div>

      {label && (
        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-widest">
          {label}
        </span>
      )}
      <span className="text-xs font-mono text-slate-500">{Math.round(v)}%</span>

      <style>{`
        @keyframes nerve-pulse {
          0%, 100% { box-shadow: 0 0 22px rgba(239,68,68,0.55); }
          50%      { box-shadow: 0 0 36px rgba(239,68,68,0.9); }
        }
        @keyframes acc-ripple {
          0%   { background-position: 0 100%; }
          100% { background-position: 0 -100%; }
        }
      `}</style>
    </div>
  );
};

export default VerticalBar;