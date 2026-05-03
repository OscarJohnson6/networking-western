import { useEffect, useRef } from 'react';

/**
 * OpponentWave
 *
 * Shows the opponent's composure as a waveform. Smooth sine = they're calm
 * and ready (danger). Jagged spikes = they're rattled (your opportunity).
 *
 * We intentionally DO NOT show their accuracy, nerves, or hit chance as
 * numbers. The wave conveys state, not stats. A skilled player learns to
 * read it the way you'd read a poker opponent.
 *
 * The composure value is computed on the server (see instant_composure)
 * and EMA-smoothed so it reacts gradually — like watching someone breathe,
 * not a number ticker.
 *
 * Props:
 *   name       — opponent's display name
 *   composure  — 0 (chaotic) to 1 (serene), already smoothed server-side
 *   reloading  — if true, wave goes choppy and dim (they just missed)
 *   active     — false during LOBBY/COUNTDOWN/MATCH_OVER (show flat line)
 */
export default function OpponentWave({
  name = 'Opponent',
  composure = 0.5,
  reloading = false,
  active = true,
}) {
  const pathRef = useRef(null);
  const pathBlurRef = useRef(null);

  const stateRef = useRef({
    animPhase: 0,
    composure: 0.5,
    reloading: false,
    active: true,
  });

  useEffect(() => {
    stateRef.current.composure = composure;
    stateRef.current.reloading = reloading;
    stateRef.current.active = active;
  }, [composure, reloading, active]);

  useEffect(() => {
    let raf;
    const width = 520;
    const height = 60;
    const midY = height / 2;

    const loop = () => {
      const s = stateRef.current;
      s.animPhase += 0.07;

      // Inverse: lower composure = more chaos
      const chaos = (1 - s.composure) ** 1.1;

      // Amplitude grows slightly with chaos too — rattled = bigger swings
      const baseAmp = 3 + chaos * 9;

      let d = 'M ';
      for (let x = 0; x <= width; x += 4) {
        const taper = Math.sin((x / width) * Math.PI);

        // Smooth carrier — low frequency, composure shapes feel
        const carrier = Math.sin(x * 0.045 + s.animPhase) * baseAmp * taper;

        // Chaos layer — high-frequency jitter scaled by (1 - composure)
        const jitter = chaos * 13 * (
          Math.sin(x * 0.48 + s.animPhase * 3.1) *
          Math.cos(x * 0.87 + s.animPhase * 1.6)
        );

        const y = s.active ? (midY + carrier + jitter) : midY;
        d += `${x},${y.toFixed(2)} `;
        if (x < width) d += 'L ';
      }

      // Color reads composure directly: calm (emerald) through warm (amber)
      // to rattled (red). The color is a stronger visual signal than the
      // jaggedness alone because it's legible in peripheral vision.
      let stroke;
      if (!s.active) stroke = '#334155';
      else if (s.reloading) stroke = '#dc2626';
      else if (s.composure > 0.7) stroke = '#34d399';      // emerald, calm
      else if (s.composure > 0.45) stroke = '#f59e0b';     // amber, mid
      else if (s.composure > 0.25) stroke = '#f97316';     // orange, rattled
      else stroke = '#ef4444';                              // red, panicked

      if (pathRef.current) {
        pathRef.current.setAttribute('d', d);
        pathRef.current.setAttribute('stroke', stroke);
      }
      if (pathBlurRef.current) {
        pathBlurRef.current.setAttribute('d', d);
        pathBlurRef.current.setAttribute('stroke', stroke);
      }

      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="w-full max-w-2xl rounded-xl border border-slate-800 bg-black/30 p-3 overflow-hidden">
      <div className="flex justify-between items-center mb-1 px-1">
        <span className="text-[10px] uppercase tracking-[0.3em] text-slate-500 font-bold">
          Across the street
        </span>
        <span className="text-xs font-bold text-slate-300 truncate max-w-[200px]">
          {name}
        </span>
      </div>
      <svg viewBox="0 0 520 60" className="w-full h-[60px] overflow-visible" preserveAspectRatio="none">
        <path
          ref={pathBlurRef}
          fill="none"
          strokeWidth={4}
          strokeLinecap="round"
          opacity={0.3}
          style={{ filter: 'blur(4px)' }}
        />
        <path
          ref={pathRef}
          fill="none"
          strokeWidth={1.5}
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}
