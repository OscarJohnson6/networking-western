export default function TutorialModal({ isOpen, onClose }) {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center z-50 p-4"
      onClick={onClose}
    >
      <div
        className="bg-[#1a1f28] border-2 border-amber-700 rounded-2xl shadow-2xl max-w-xl w-full max-h-[85vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-700">
          <h2 className="text-2xl font-black tracking-tight text-white">How to Duel</h2>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white text-2xl leading-none"
            aria-label="Close"
          >
            ×
          </button>
        </div>

        <div className="overflow-y-auto p-6 flex-1 space-y-5 text-slate-300 text-sm leading-relaxed">
          <Section title="The goal">
            Best of 3. Take a shot when your odds are good. First to 2 rounds wins.
            Tempo climbs each round — round 1 is 75 BPM, round 3 is 105.
          </Section>

          <Section title="The beat">
            A ring expands outward every beat. Tap <Kbd>Space</Kbd> when the
            outer ring meets the inner target. On-beat taps build
            <span className="text-amber-400 font-bold"> accuracy</span>. A long
            streak earns bigger rewards. Mashing faster than 4 taps per second
            is silently ignored — the beat is the beat.
          </Section>

          <Section title="Labels you'll see">
            <span className="text-amber-300 font-bold">PERFECT</span> and{' '}
            <span className="text-amber-400 font-bold">GOOD</span> = on-beat.{' '}
            <span className="text-red-500 font-bold">OFF BEAT</span> = tapped
            between beats. <span className="text-red-600 font-bold">FAIL</span> =
            you ignored a beat; nerves tick up a little.
          </Section>

          <Section title="Nerves">
            <span className="text-red-400 font-bold">Nerves</span> climb while
            actively playing and spike when you tap off-beat. Pause a few seconds
            and nerves decay — a real breathing window. Low nerves + high accuracy
            = better odds.
          </Section>

          <Section title="Reading your opponent">
            Watch the status icon next to their name:
            <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
              <span>💤 idle — not a threat</span>
              <span>🎯 aimed — watch out</span>
              <span>🔥 lethal — they could fire any moment</span>
              <span>😤 stressed — your opening</span>
              <span>🏜️ sand in eyes — they just got taunted</span>
              <span>🔄 reloading — they whiffed</span>
            </div>
          </Section>

          <Section title="Taunt (press T)">
            Spend <span className="text-amber-400 font-bold">20 accuracy</span>{' '}
            to throw sand at your opponent: they get <span className="text-red-400 font-bold">+20 nerves</span> and
            their screen shakes for a second. 6-second cooldown. Use it right
            before they draw — or as a Hail Mary when you're behind.
          </Section>

          <Section title="The shot">
            Press <Kbd>Enter</Kbd> to draw. You roll 1–100. Your accuracy and
            nerves set a <span className="text-amber-400 font-bold">target to
            beat</span>: roll above the target and you hit. High accuracy and
            low nerves drive the target down — a calm, practiced shot might
            only need to beat 10. A rattled shot might need 80+. Miss and you
            reload for 2.5s with reset accuracy and spiked nerves.
          </Section>

          <Section title="Wild West Mode">
            Both players can vote for it in the lobby. If both vote yes, the
            duel runs at <span className="text-amber-400 font-bold">120–150 BPM</span> with
            tighter windows. Faster, meaner, quicker matches.
          </Section>
        </div>

        <div className="px-6 py-4 border-t border-slate-700">
          <button
            onClick={onClose}
            className="w-full py-3 bg-amber-600 hover:bg-amber-500 text-white font-bold rounded-lg transition-colors tracking-widest"
          >
            GOT IT
          </button>
        </div>
      </div>
    </div>
  );
}

function Section({ title, children }) {
  return (
    <div>
      <h3 className="text-amber-400 font-bold text-xs uppercase tracking-widest mb-2">
        {title}
      </h3>
      <div>{children}</div>
    </div>
  );
}

function Kbd({ children }) {
  return (
    <kbd className="px-2 py-0.5 bg-slate-800 border border-slate-600 rounded text-xs font-mono text-amber-300 mx-0.5">
      {children}
    </kbd>
  );
}