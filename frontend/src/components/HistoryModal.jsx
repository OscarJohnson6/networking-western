/**
 * HistoryModal — displays past duels fetched from the server.
 * Triggered by App.jsx sending {type:"GET_HISTORY"} over the WebSocket;
 * server replies with {type:"HISTORY", history:[...]}.
 */
export default function HistoryModal({ isOpen, onClose, history }) {
  if (!isOpen) return null;

  const entries = [...(history || [])].reverse(); // newest first

  return (
    <div
      className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50 p-4"
      onClick={onClose}
    >
      <div
        className="bg-[#1a1f28] border-2 border-amber-700 rounded-2xl shadow-2xl max-w-2xl w-full max-h-[80vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-700">
          <h2 className="text-2xl font-black tracking-tight text-white">Past Duels</h2>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white text-2xl leading-none"
            aria-label="Close"
          >
            ×
          </button>
        </div>

        <div className="overflow-y-auto p-6 flex-1">
          {entries.length === 0 ? (
            <div className="text-center text-slate-500 italic py-12">
              No duels recorded yet. Go make some history.
            </div>
          ) : (
            <ul className="flex flex-col gap-3">
              {entries.map((entry, idx) => (
                <li
                  key={idx}
                  className="bg-[#252d3a] border border-slate-700 rounded-xl p-4 flex flex-col gap-2"
                >
                  <div className="flex justify-between items-center">
                    <div className="font-bold text-amber-400">
                      🏆 {entry.match_winner_name ?? "Unknown"}
                    </div>
                    <div className="text-xs text-slate-500 font-mono">
                      {entry.timestamp}
                    </div>
                  </div>
                  <div className="flex gap-4 text-sm text-slate-300">
                    {(entry.players || []).map((p) => (
                      <div key={p.id} className="flex gap-1">
                        <span className="text-slate-400">{p.name}</span>
                        <span className="text-amber-500 font-bold">{p.wins}</span>
                      </div>
                    ))}
                    <div className="ml-auto text-slate-500 text-xs">
                      {entry.total_rounds_played} rounds
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}