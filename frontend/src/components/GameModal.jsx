/**
 * GameModal — match-over screen.
 * Props:
 *   isVisible, isWinner, myScore, opponentScore, roundsPlayed, onRestart
 */
const GameModal = ({
  isVisible,
  isWinner,
  myScore = 0,
  opponentScore = 0,
  roundsPlayed = 0,
  onRestart,
}) => {
  if (!isVisible) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
      <div className="bg-[#1a1f28] border-2 border-amber-700 rounded-2xl p-8 max-w-sm w-full text-center shadow-2xl">
        <h2
          className={`text-4xl font-black mb-3 tracking-tight ${
            isWinner ? 'text-amber-400' : 'text-red-400'
          }`}
        >
          {isWinner ? 'YOU WIN' : 'MATCH LOST'}
        </h2>

        <p className="text-slate-400 mb-2 uppercase tracking-[0.2em] text-xs">
          {roundsPlayed} round{roundsPlayed === 1 ? '' : 's'} played
        </p>

        <p className="text-slate-300 mb-6 text-lg">
          <span className="font-mono font-bold text-amber-400">{myScore}</span>
          <span className="text-slate-600 mx-2">—</span>
          <span className="font-mono font-bold text-slate-400">{opponentScore}</span>
        </p>

        <button
          onClick={onRestart}
          className="w-full py-3 px-6 border-2 border-amber-500 text-amber-400 hover:bg-amber-500 hover:text-black font-bold rounded-lg transition-colors tracking-widest"
        >
          RESTART MATCH
        </button>
      </div>
    </div>
  );
};

export default GameModal;