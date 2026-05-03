import { useRef } from 'react';

/**
 * NameEntry v4
 *
 * The server auto-generates a default name (e.g. "Gunslinger_4821") so users
 * don't HAVE to type one. This input is uncontrolled — we use a ref and the
 * defaultValue prop so prop changes from the server don't fight with user
 * typing. No setState in useEffect.
 *
 * We use a `key` prop keyed on the server name to reset the input when the
 * canonical name changes externally.
 */
export default function NameEntry({ currentName, onSubmit }) {
  const inputRef = useRef(null);

  const handleSubmit = () => {
    const val = inputRef.current?.value?.trim().slice(0, 20);
    if (val && val !== currentName) onSubmit(val);
  };

  return (
    <div className="flex flex-col gap-2 w-full">
      <label className="text-xs font-bold tracking-widest text-slate-500">
        GUNSLINGER NAME
      </label>
      <div className="flex gap-2">
        <input
          key={currentName /* remount if server changes it externally */}
          ref={inputRef}
          type="text"
          defaultValue={currentName ?? ''}
          maxLength={20}
          placeholder="e.g. Deadeye Pete"
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleSubmit();
          }}
          className="flex-1 px-4 py-3 bg-slate-900 border border-slate-700 rounded-lg text-white placeholder:text-slate-600 focus:outline-none focus:border-amber-500 transition-colors"
        />
        <button
          onClick={handleSubmit}
          className="px-5 py-3 bg-slate-700 hover:bg-slate-600 text-slate-200 font-bold rounded-lg transition-colors"
        >
          Set
        </button>
      </div>
      <p className="text-[10px] text-slate-600 italic">
        Optional — the server gave you a default. Edit if you'd like.
      </p>
    </div>
  );
}