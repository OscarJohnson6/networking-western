import { useEffect, useRef } from 'react';

/**
 * BeatRing v6
 *
 * Primary rhythm cue. Outer ring expands from scale 1.7 down to 1.0 across
 * each beat interval. Tap when rings meet (outer at target = smallest).
 *
 * Fixes from v5:
 *   - Tab backgrounding no longer strands the ring. When the tab regains
 *     focus, if our lastBeatAt is stale (older than one beat interval),
 *     we clamp progress to 1.0 and wait for the next real beat instead of
 *     showing stuck state. The next BEAT message will re-anchor.
 *   - Adds 'fail' flash state for missed beats (server detected no tap).
 *
 * Props:
 *   beatIndex, beatIntervalMs, tapQuality, tapCounter, isReloading, phase
 */
export default function BeatRing({
  beatIndex = 0,
  beatIntervalMs = 800,
  tapQuality = 'none',
  tapCounter = 0,
  isReloading = false,
  phase = 'PLAYING',
}) {
  const outerRingRef = useRef(null);
  const labelRef = useRef(null);
  const hintRef = useRef(null);

  const animStateRef = useRef({
    lastBeatAt: 0,
    beatIntervalMs: 800,
    isActive: true,
    flash: null,
    flashStart: 0,
    beatsSeen: 0,
  });

  const isActive = phase === 'PLAYING' && !isReloading;

  useEffect(() => {
    animStateRef.current.beatIntervalMs = beatIntervalMs;
    animStateRef.current.isActive = isActive;
  }, [beatIntervalMs, isActive]);

  useEffect(() => {
    if (isActive && beatIndex > 0) {
      animStateRef.current.lastBeatAt = performance.now();
      animStateRef.current.beatsSeen = beatIndex;
    }
  }, [beatIndex, isActive]);

  // Flash keyed on tapCounter so every tap triggers, even two perfects in a row
  useEffect(() => {
    if (tapCounter > 0 && tapQuality && tapQuality !== 'none') {
      animStateRef.current.flash = tapQuality;
      animStateRef.current.flashStart = performance.now();
    }
  }, [tapCounter, tapQuality]);

  // Visibility handler — when tab comes back, re-anchor to avoid stuck ring
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        // Mark lastBeatAt as "just expired" — ring will show collapsed
        // briefly until the next real BEAT message arrives and re-anchors
        const s = animStateRef.current;
        s.lastBeatAt = performance.now() - s.beatIntervalMs;
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    let raf;

    const loop = () => {
      const s = animStateRef.current;
      const now = performance.now();

      // Compute progress. If lastBeatAt is stale (e.g. tab was backgrounded),
      // progress will be > 1 — clamp it so the ring doesn't vanish.
      let progress = 0;
      if (s.isActive && s.lastBeatAt > 0) {
        const elapsed = now - s.lastBeatAt;
        progress = Math.min(elapsed / s.beatIntervalMs, 1);
      }

      const flashElapsed = now - s.flashStart;
      const flashActive = s.flash && flashElapsed < 600;
      if (!flashActive && s.flash) s.flash = null;

      // When inactive (reloading, not in PLAYING), freeze the ring
      // fully-expanded so it reads as a static "dimmed target" instead of
      // collapsing to invisible. This also avoids the gap between reload-end
      // and the next BEAT where the ring would otherwise sit collapsed.
      const displayProgress = s.isActive ? progress : 0;

      const outerScale = 1.0 + (1 - displayProgress) * 0.7;
      const outerOpacity = s.isActive
        ? 0.35 + (1 - displayProgress) * 0.45
        : 0.25;

      let ringColor = '#f59e0b';
      let hintText = '';

      if (!s.isActive) {
        ringColor = '#475569';
        hintText = 'reloading';
      } else if (s.beatsSeen < 2) {
        hintText = 'listen for the beat...';
      } else if (s.beatsSeen < 5) {
        hintText = 'tap when rings meet';
      }

      if (flashActive) {
        if (s.flash === 'perfect') ringColor = '#fcd34d';
        else if (s.flash === 'good') ringColor = '#fbbf24';
        else if (s.flash === 'miss') ringColor = '#dc2626';
        else if (s.flash === 'calibrate') ringColor = '#94a3b8';
        else if (s.flash === 'fail') ringColor = '#b91c1c';
      }

      if (outerRingRef.current) {
        outerRingRef.current.style.transform = `translate(-50%, -50%) scale(${outerScale})`;
        outerRingRef.current.style.borderColor = ringColor;
        outerRingRef.current.style.opacity = outerOpacity;
        outerRingRef.current.style.boxShadow =
          displayProgress > 0.85 ? `0 0 24px ${ringColor}` : 'none';
      }

      if (labelRef.current) {
        if (flashActive) {
          const textMap = {
            perfect: 'PERFECT',
            good: 'GOOD',
            miss: 'OFF BEAT',
            calibrate: 'LOCK IN...',
            fail: 'FAIL',
          };
          const classMap = {
            perfect: 'text-amber-300',
            good: 'text-amber-400',
            miss: 'text-red-500',
            calibrate: 'text-slate-400',
            fail: 'text-red-600',
          };
          labelRef.current.textContent = textMap[s.flash] ?? '';
          labelRef.current.className = `text-base font-black tracking-[0.3em] ${classMap[s.flash] ?? 'text-slate-400'}`;
        } else {
          labelRef.current.textContent = '';
          labelRef.current.className = 'text-base font-black tracking-[0.3em] text-slate-400';
        }
      }

      if (hintRef.current) {
        hintRef.current.textContent = hintText;
      }

      raf = requestAnimationFrame(loop);
    };

    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="relative w-[260px] h-[260px] flex items-center justify-center select-none">
      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[120px] h-[120px] rounded-full border-2 border-dashed border-slate-600/60" />

      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[90px] h-[90px] rounded-full bg-[#1a1f28] border border-slate-700 flex flex-col items-center justify-center gap-0.5">
        <div ref={labelRef} className="text-base font-black tracking-[0.3em] text-slate-400" />
      </div>

      <div
        ref={outerRingRef}
        className="absolute left-1/2 top-1/2 w-[120px] h-[120px] rounded-full border-4"
        style={{
          transform: 'translate(-50%, -50%) scale(1.7)',
          borderColor: '#f59e0b',
          opacity: 0.6,
          transitionProperty: 'border-color, box-shadow',
          transitionDuration: '120ms',
        }}
      />

      <div
        ref={hintRef}
        className="absolute -bottom-2 left-1/2 -translate-x-1/2 text-[10px] uppercase tracking-[0.4em] text-slate-500 font-bold whitespace-nowrap"
      />
    </div>
  );
}