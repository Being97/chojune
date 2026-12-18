"use client";

import { useState, useSyncExternalStore } from "react";

const STORAGE_KEY = "chojune-astronaut-next-entry-number";
const CHANGE_EVENT = "astronaut-entry-number-change";
const MAX_NUMBER = 9999;

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

function getNumber() {
  try {
    const value = Number(window.localStorage.getItem(STORAGE_KEY));
    return Number.isInteger(value) && value >= 1 && value <= MAX_NUMBER ? value : 1;
  } catch {
    return 1;
  }
}

export default function NextEntryNumber() {
  const number = useSyncExternalStore(subscribe, getNumber, () => 1);
  const [expanded, setExpanded] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");

  function save(value: number) {
    if (!Number.isInteger(value) || value < 1 || value > MAX_NUMBER) {
      setError("1~9999 사이의 정수를 입력해 주세요.");
      return;
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, String(value));
      window.dispatchEvent(new Event(CHANGE_EVENT));
      setDraft(String(value));
      setError("");
    } catch {
      setError("번호를 저장하지 못했습니다. 브라우저 저장소 설정을 확인해 주세요.");
    }
  }

  const inputClass = "min-w-0 w-full rounded-xl border border-white/15 bg-slate-950/70 px-3 py-2.5 text-sm text-white outline-none transition focus:border-cyan-300/60 focus:ring-2 focus:ring-cyan-300/15";

  return (
    <section aria-label="다음 입장 번호 안내" className="w-full">
      <div className="event-glass overflow-hidden rounded-2xl border border-cyan-300/20">
        <div className="bg-gradient-to-br from-cyan-300/10 via-transparent to-violet-500/10 px-6 pb-5 pt-5 text-center">
          <p className="flex items-center justify-center gap-2 text-[10px] font-bold tracking-[0.2em] text-cyan-300"><span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-cyan-300 shadow-[0_0_8px_rgba(34,211,238,0.7)]" />NEXT BOARDING</p>
          <h2 className="mt-2 text-base font-bold text-slate-200">다음 입장 번호</h2>
          <p role="status" aria-live="polite" aria-atomic="true" className="mt-1 flex items-baseline justify-center gap-2">
            <span className="font-mono text-6xl font-black tabular-nums tracking-tight text-white">{String(number).padStart(2, "0")}</span>
            <span className="text-lg font-bold text-cyan-200">번</span>
          </p>
          <p className="mt-2 text-xs text-slate-400">해당 번호는 입장을 준비해 주세요</p>
        </div>

        <div className="border-t border-white/10 px-4 py-3">
          <button type="button" disabled={number >= MAX_NUMBER} onClick={() => save(getNumber() + 1)} className="w-full rounded-xl border border-cyan-300/25 bg-cyan-300/10 px-4 py-3 text-sm font-bold text-cyan-200 transition hover:bg-cyan-300/20 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-cyan-300 disabled:cursor-not-allowed disabled:opacity-40">다음 번호로 +1</button>
          <button type="button" aria-expanded={expanded} aria-controls="entry-number-controls" onClick={() => { setExpanded(!expanded); setDraft(String(getNumber())); setError(""); }} className="mt-2 flex w-full items-center justify-between rounded-lg px-1 py-1 text-xs font-bold text-slate-400 transition hover:text-cyan-200 focus-visible:outline-2 focus-visible:outline-cyan-300">
            <span>번호 직접 설정</span>
            <span aria-hidden="true">{expanded ? "−" : "⌄"}</span>
          </button>

          {expanded && (
            <div id="entry-number-controls" className="mt-3">
                  <form onSubmit={(event) => { event.preventDefault(); save(Number(draft)); }}>
                    <label htmlFor="next-entry-number" className="mb-2 block text-xs font-bold text-slate-400">입장 번호 직접 설정</label>
                    <div className="flex gap-2">
                      <input id="next-entry-number" type="number" inputMode="numeric" min={1} max={MAX_NUMBER} step={1} required value={draft} onChange={(event) => setDraft(event.target.value)} className={inputClass} />
                      <button type="submit" className="shrink-0 rounded-xl border border-white/15 bg-white/5 px-4 text-xs font-bold text-white transition hover:bg-white/10">적용</button>
                    </div>
                  </form>
                  <p className="mt-2 text-center text-[10px] text-slate-500">이 브라우저에 자동 저장됩니다</p>
            </div>
          )}
          {error && <p role="alert" className="mt-2 text-xs leading-5 text-rose-300">{error}</p>}
        </div>
      </div>
    </section>
  );
}
