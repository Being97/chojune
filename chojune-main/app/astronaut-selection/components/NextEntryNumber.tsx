"use client";

import { FormEvent, useRef, useState, useSyncExternalStore } from "react";

const STORAGE_KEY = "chojune-astronaut-next-entry-number";
const CHANGE_EVENT = "astronaut-entry-number-change";
const MAX_NUMBER = 9999;

async function verifyAdmin(password: string) {
  const response = await fetch("/api/astronaut-selection/admin/runs", {
    method: "POST",
    cache: "no-store",
    headers: { Authorization: `Bearer ${password}` },
    signal: AbortSignal.timeout(10000),
  });
  const data = await response.json() as { authorized?: boolean; error?: string };
  if (!response.ok || !data.authorized) {
    const error = new Error(data.error || "관리자 인증을 확인하지 못했습니다.");
    error.name = response.status === 401 ? "UnauthorizedError" : "AdminRequestError";
    throw error;
  }
}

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
  const [authenticated, setAuthenticated] = useState(false);
  const [passwordInput, setPasswordInput] = useState("");
  const [busy, setBusy] = useState(false);
  const verifiedPassword = useRef("");

  function lock() {
    verifiedPassword.current = "";
    setAuthenticated(false);
    setExpanded(false);
    setPasswordInput("");
    setDraft("");
  }

  async function unlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const password = passwordInput.trim();
    if (!password) { setError("관리자 비밀번호를 입력해 주세요."); return; }
    setBusy(true);
    setError("");
    try {
      await verifyAdmin(password);
      verifiedPassword.current = password;
      setAuthenticated(true);
      setExpanded(false);
      setPasswordInput("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "관리자 인증에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  }

  async function save(value: number) {
    if (busy || !authenticated || !verifiedPassword.current) return;
    if (!Number.isInteger(value) || value < 1 || value > MAX_NUMBER) {
      setError("1~9999 사이의 정수를 입력해 주세요.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await verifyAdmin(verifiedPassword.current);
    } catch (cause) {
      if (cause instanceof Error && cause.name === "UnauthorizedError") lock();
      setError(cause instanceof Error ? cause.message : "관리자 인증을 확인하지 못했습니다.");
      setBusy(false);
      return;
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, String(value));
      window.dispatchEvent(new Event(CHANGE_EVENT));
      setDraft(String(value));
      setError("");
    } catch {
      setError("번호를 저장하지 못했습니다. 브라우저 저장소 설정을 확인해 주세요.");
    } finally {
      setBusy(false);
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
          {authenticated && <button type="button" disabled={busy || number >= MAX_NUMBER} onClick={() => void save(getNumber() + 1)} className="w-full rounded-xl border border-cyan-300/25 bg-cyan-300/10 px-4 py-3 text-sm font-bold text-cyan-200 transition hover:bg-cyan-300/20 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-cyan-300 disabled:cursor-not-allowed disabled:opacity-40">다음 번호로 +1</button>}
          <button type="button" disabled={busy} aria-expanded={expanded} aria-controls="entry-number-controls" onClick={() => { setExpanded(!expanded); setDraft(String(getNumber())); setError(""); }} className="mt-2 flex w-full items-center justify-between rounded-lg px-1 py-1 text-xs font-bold text-slate-400 transition hover:text-cyan-200 focus-visible:outline-2 focus-visible:outline-cyan-300 disabled:opacity-50">
            <span>{authenticated ? "번호 직접 설정" : "번호 관리"}</span>
            <span aria-hidden="true">{expanded ? "−" : "⌄"}</span>
          </button>

          {expanded && (
            <div id="entry-number-controls" className="mt-3">
              {authenticated ? <form onSubmit={(event) => { event.preventDefault(); void save(Number(draft)); }}>
                <label htmlFor="next-entry-number" className="mb-2 block text-xs font-bold text-slate-400">입장 번호 직접 설정</label>
                <div className="flex gap-2">
                  <input id="next-entry-number" type="number" inputMode="numeric" min={1} max={MAX_NUMBER} step={1} required disabled={busy} value={draft} onChange={(event) => setDraft(event.target.value)} className={inputClass} />
                  <button type="submit" disabled={busy} className="shrink-0 rounded-xl border border-white/15 bg-white/5 px-4 text-xs font-bold text-white transition hover:bg-white/10 disabled:opacity-50">적용</button>
                </div>
              </form> : <form onSubmit={unlock}>
                <label htmlFor="entry-admin-password" className="mb-2 block text-xs font-bold text-slate-400">관리자 비밀번호</label>
                <input id="entry-admin-password" type="password" autoComplete="off" required disabled={busy} value={passwordInput} onChange={(event) => setPasswordInput(event.target.value)} className={inputClass} />
                <button type="submit" disabled={busy} className="mt-2 w-full rounded-xl bg-cyan-300/10 px-4 py-2.5 text-xs font-bold text-cyan-200 transition hover:bg-cyan-300/20 disabled:opacity-50">{busy ? "인증 중…" : "관리 잠금 해제"}</button>
              </form>}
              <p className="mt-2 text-center text-[10px] text-slate-500">{authenticated ? "이 브라우저에 자동 저장됩니다" : "관리자만 번호를 변경할 수 있습니다"}</p>
            </div>
          )}
          {authenticated && <button type="button" disabled={busy} onClick={() => { lock(); setError(""); }} className="mt-2 w-full rounded-lg py-1 text-[11px] font-bold text-slate-500 transition hover:text-slate-200 disabled:opacity-50">관리 잠금</button>}
          {error && <p role="alert" className="mt-2 text-xs leading-5 text-rose-300">{error}</p>}
        </div>
      </div>
    </section>
  );
}
