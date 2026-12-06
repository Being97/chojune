"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";
import EventHeader from "@/app/astronaut-selection/components/EventHeader";
import {
  CURRENT_SESSION_KEY,
  EXAM_DURATION_SECONDS,
  FINAL_CODE,
  ExamSession,
  formatTime,
  getDurationSeconds,
  readSessions,
  upsertSession,
} from "@/lib/space-exam";

interface HintLookupResult {
  code: string;
  hint: string;
  answer?: string;
}

async function createRemoteRun(teamName: string) {
  const response = await fetch("/api/astronaut-selection/runs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ teamName }),
  });
  const data = (await response.json()) as {
    run?: { created_at?: string };
    runToken?: string;
    error?: string;
  };

  if (!response.ok || !data.runToken) {
    throw new Error(data.error || "게임 기록을 생성하지 못했습니다.");
  }

  const startedAt = data.run?.created_at
    ? new Date(data.run.created_at).getTime()
    : Number.NaN;

  return {
    runToken: data.runToken,
    startedAt: Number.isFinite(startedAt) ? startedAt : Date.now(),
  };
}

async function syncRemoteRun(session: ExamSession) {
  if (!session.runToken) return;

  const response = await fetch("/api/astronaut-selection/runs", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      runToken: session.runToken,
      status: session.status,
      hintCount: session.usedHints.length,
      answerCount: session.usedAnswers.length,
    }),
  });
  const data = (await response.json()) as { error?: string };

  if (!response.ok) {
    throw new Error(data.error || "게임 기록을 저장하지 못했습니다.");
  }
}

export default function SpaceExamPage() {
  const [teamName, setTeamName] = useState("");
  const [session, setSession] = useState<ExamSession | null>(null);
  const [remaining, setRemaining] = useState(EXAM_DURATION_SECONDS);
  const [finalCode, setFinalCode] = useState("");
  const [message, setMessage] = useState("");
  const [hydrated, setHydrated] = useState(false);
  const [hintCode, setHintCode] = useState("");
  const [hintResult, setHintResult] = useState<HintLookupResult | null>(null);
  const [hintError, setHintError] = useState("");
  const [hintLoading, setHintLoading] = useState<"hint" | "answer" | null>(null);
  const [starting, setStarting] = useState(false);
  const [finalSubmitting, setFinalSubmitting] = useState(false);

  useEffect(() => {
    const restore = window.setTimeout(() => {
      const id = window.localStorage.getItem(CURRENT_SESSION_KEY);
      const saved = id ? readSessions().find((item) => item.id === id) : undefined;
      if (saved) setSession(saved);
      setHydrated(true);
    }, 0);
    return () => window.clearTimeout(restore);
  }, []);

  useEffect(() => {
    if (!session || session.status !== "playing") return;

    const tick = () => {
      const next = EXAM_DURATION_SECONDS - Math.floor((Date.now() - session.startedAt) / 1000);
      setRemaining(Math.max(0, next));

      if (next <= 0) {
        const timedOut = { ...session, status: "timeout" as const, endedAt: Date.now() };
        upsertSession(timedOut);
        setSession(timedOut);
        void syncRemoteRun(timedOut).catch(() => {
          setMessage("시간 종료 기록을 서버에 저장하지 못했습니다. 운영자에게 알려 주세요.");
        });
      }
    };

    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [session]);

  const progress = useMemo(
    () => ((EXAM_DURATION_SECONDS - remaining) / EXAM_DURATION_SECONDS) * 100,
    [remaining],
  );

  const startExam = async (event: FormEvent) => {
    event.preventDefault();
    const cleanedName = teamName.trim().slice(0, 12);
    if (cleanedName.length < 2) {
      setMessage("팀 이름을 2글자 이상 입력해 주세요.");
      return;
    }

    setStarting(true);
    setMessage("");

    try {
      const { runToken, startedAt } = await createRemoteRun(cleanedName);
      const newSession: ExamSession = {
        id: crypto.randomUUID(),
        runToken,
        teamName: cleanedName,
        startedAt,
        status: "playing",
        usedHints: [],
        usedAnswers: [],
      };

      upsertSession(newSession);
      window.localStorage.setItem(CURRENT_SESSION_KEY, newSession.id);
      setSession(newSession);
      setRemaining(EXAM_DURATION_SECONDS);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "게임을 시작하지 못했습니다.");
    } finally {
      setStarting(false);
    }
  };

  const requestHintContent = async (type: "hint" | "answer") => {
    if (!session || session.status !== "playing" || hintLoading) return;

    const code = hintCode.trim();
    if (!code) {
      setHintError("문제지에 적힌 힌트코드를 입력해 주세요.");
      return;
    }

    const warning =
      type === "hint"
        ? "힌트를 확인하면 사용 횟수에 기록됩니다. 관제센터에 요청할까요?"
        : "정답을 확인하면 사용 횟수에 기록됩니다. 확인할까요?";
    if (!window.confirm(warning)) return;

    setHintLoading(type);
    setHintError("");

    try {
      const response = await fetch("/api/notion/astronaut-hints", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, reveal: type }),
      });
      const data = (await response.json()) as { content?: string; error?: string };
      if (!response.ok || !data.content) throw new Error(data.error || "내용을 찾을 수 없습니다.");

      setHintResult((current) =>
        type === "hint"
          ? { code, hint: data.content! }
          : {
              code,
              hint: current?.code === code ? current.hint : "",
              answer: data.content,
            },
      );

      const used = type === "hint" ? session.usedHints : session.usedAnswers;
      if (!used.includes(code)) {
        const updated: ExamSession = {
          ...session,
          usedHints: type === "hint" ? [...session.usedHints, code] : session.usedHints,
          usedAnswers: type === "answer" ? [...session.usedAnswers, code] : session.usedAnswers,
        };
        upsertSession(updated);
        setSession(updated);
        try {
          await syncRemoteRun(updated);
        } catch {
          setHintError("내용은 확인됐지만 사용 기록을 서버에 저장하지 못했습니다.");
        }
      }
    } catch (error) {
      setHintError(error instanceof Error ? error.message : "내용을 불러오지 못했습니다.");
      if (type === "hint") setHintResult(null);
    } finally {
      setHintLoading(null);
    }
  };

  const submitHintCode = (event: FormEvent) => {
    event.preventDefault();
    void requestHintContent("hint");
  };

  const submitFinalCode = async (event: FormEvent) => {
    event.preventDefault();
    if (!session || session.status !== "playing" || finalSubmitting) return;

    if (finalCode.trim().toUpperCase() !== FINAL_CODE) {
      setMessage("인증 코드가 일치하지 않습니다.");
      return;
    }

    const completed = { ...session, status: "completed" as const, endedAt: Date.now() };
    setFinalSubmitting(true);
    setMessage("");

    try {
      await syncRemoteRun(completed);
      upsertSession(completed);
      setSession(completed);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "완료 기록을 저장하지 못했습니다.");
    } finally {
      setFinalSubmitting(false);
    }
  };

  const restart = () => {
    window.localStorage.removeItem(CURRENT_SESSION_KEY);
    setSession(null);
    setTeamName("");
    setFinalCode("");
    setHintCode("");
    setHintResult(null);
    setHintError("");
    setMessage("");
    setRemaining(EXAM_DURATION_SECONDS);
  };

  if (!hydrated) return null;

  return (
    <main className="mx-auto min-h-screen w-full max-w-5xl px-5 pb-12 sm:px-8">
      <EventHeader />

      {!session ? (
        <section className="grid min-h-[calc(100vh-110px)] items-center gap-10 pb-16 pt-8 lg:grid-cols-[1.15fr_0.85fr]">
          <div>
            <h1 className="max-w-2xl text-4xl font-black leading-[1.08] tracking-[-0.04em] text-white sm:text-6xl">
              오픈형 진로 방탈출
              <span className="mt-2 block bg-gradient-to-r from-cyan-300 via-blue-400 to-violet-400 bg-clip-text text-transparent">
                우주비행사 선발시험
              </span>
            </h1>
            <p className="mt-6 max-w-xl break-keep text-base leading-7 text-slate-400">
              <span className="block">우주비행사 선발 미션을 찾아 해결하고, 주어진 시간 안에 최종 인증 코드를 완성하세요.</span>
              <span className="block">관제센터의 도움을 적게 받을수록 높은 순위를 얻습니다.</span>
            </p>
          </div>

          <form onSubmit={startExam} className="event-glass rounded-[2rem] p-6 sm:p-8">
            <div className="mb-7 flex items-center justify-between">
              <div>
                <p className="text-xs font-bold tracking-widest text-cyan-300">CANDIDATE CHECK-IN</p>
                <h2 className="mt-1 text-2xl font-black text-white">지원팀 등록</h2>
              </div>
              <span className="text-3xl">🚀</span>
            </div>
            <label htmlFor="team-name" className="mb-2 block text-sm font-bold text-slate-300">팀 이름</label>
            <input
              id="team-name"
              value={teamName}
              onChange={(event) => setTeamName(event.target.value)}
              maxLength={12}
              placeholder="예: 은하수 탐험대"
              className="w-full rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-4 text-base font-bold text-white outline-none transition placeholder:text-slate-600 focus:border-cyan-400/60 focus:ring-4 focus:ring-cyan-400/10"
            />
            <p className="mt-2 text-xs text-slate-500">2–12자 · 입력한 이름은 현장 순위판에 표시됩니다.</p>
            {message && <p className="mt-4 rounded-xl bg-rose-400/10 px-4 py-3 text-sm font-bold text-rose-300">{message}</p>}
            <button disabled={starting} className="mt-6 w-full rounded-2xl bg-gradient-to-r from-cyan-400 to-blue-500 px-5 py-4 text-sm font-black text-slate-950 shadow-[0_12px_40px_rgba(34,211,238,0.18)] transition hover:brightness-110 active:scale-[0.98] disabled:cursor-wait disabled:opacity-60">
              {starting ? "게임 기록 생성 중…" : "선발시험 시작하기 →"}
            </button>
            <div className="mt-5 border-t border-white/10 pt-5 text-center text-[11px] leading-5 text-slate-500">
              시작 버튼을 누르면 타이머가 즉시 작동합니다.<br />팀원 모두 준비되었는지 확인하세요.
            </div>
          </form>
        </section>
      ) : session.status === "playing" ? (
        <>
          <section className="event-glass mt-3 rounded-2xl px-4 py-4 sm:px-6">
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-[10px] font-bold tracking-[0.2em] text-cyan-300">CANDIDATE TEAM</p>
                <h1 className="truncate text-lg font-black text-white">{session.teamName}</h1>
              </div>
              <div className="text-right">
                <p className="text-[10px] font-bold tracking-widest text-slate-500">시험 잔여 시간</p>
                <p className={`font-mono text-3xl font-black tabular-nums ${remaining <= 300 ? "text-rose-400" : "text-white"}`}>
                  {formatTime(remaining)}
                </p>
              </div>
            </div>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
              <div className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-blue-500 transition-all" style={{ width: `${progress}%` }} />
            </div>
          </section>

          <section className="py-10">
            <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-xs font-bold tracking-[0.2em] text-cyan-300">MISSION CONTROL</p>
                <h2 className="mt-1 text-3xl font-black tracking-tight text-white">관제센터 지원</h2>
              </div>
              <div className="flex gap-2 text-xs font-bold">
                <span className="rounded-full bg-amber-300/10 px-3 py-2 text-amber-200">힌트 {session.usedHints.length}</span>
                <span className="rounded-full bg-rose-300/10 px-3 py-2 text-rose-200">정답 {session.usedAnswers.length}</span>
              </div>
            </div>

            <article className="event-glass overflow-hidden rounded-3xl p-5 sm:p-8">
              <div className={`grid gap-8 ${hintResult ? "md:grid-cols-[0.8fr_1.2fr]" : ""}`}>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-amber-300">Hint code access</p>
                  <h3 className="mt-1 text-2xl font-black text-white">힌트코드 입력</h3>
                  <p className="mt-3 break-keep text-sm leading-6 text-slate-400">
                    문제지에서 확인한 힌트코드를 입력하면 해당 미션의 힌트를 요청할 수 있습니다.
                  </p>
                  <form onSubmit={submitHintCode} className="mt-6">
                    <input
                      value={hintCode}
                      onChange={(event) => {
                        setHintCode(event.target.value.slice(0, 20));
                        setHintError("");
                        if (hintResult?.code !== event.target.value.trim()) setHintResult(null);
                      }}
                      autoComplete="off"
                      placeholder="힌트코드 입력"
                      className="w-full rounded-2xl border border-white/10 bg-slate-950/70 px-5 py-4 text-center font-mono text-xl font-black tracking-[0.18em] text-white outline-none placeholder:text-sm placeholder:tracking-normal placeholder:text-slate-600 focus:border-amber-300/50"
                    />
                    <button
                      disabled={hintLoading !== null}
                      className="mt-3 w-full rounded-2xl bg-amber-300 px-5 py-4 text-sm font-black text-slate-950 transition hover:bg-amber-200 disabled:cursor-wait disabled:opacity-60"
                    >
                      {hintLoading === "hint" ? "관제센터 연결 중…" : "힌트 요청하기"}
                    </button>
                  </form>
                  {hintError && <p className="mt-3 rounded-xl bg-rose-400/10 px-4 py-3 text-sm font-bold leading-5 text-rose-300">{hintError}</p>}
                </div>

                {hintResult && (
                  <div className="min-h-64 rounded-3xl border border-white/10 bg-slate-950/45 p-5 sm:p-6">
                    <div className="space-y-4">
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-xs font-bold tracking-widest text-slate-500">CODE {hintResult.code}</span>
                        <span className="rounded-full bg-emerald-300/10 px-3 py-1 text-[10px] font-bold text-emerald-300">연결 완료</span>
                      </div>
                      <div className="rounded-2xl border border-amber-300/20 bg-amber-300/10 p-5 text-sm leading-7 text-amber-50">
                        <strong className="mb-2 block text-xs text-amber-300">관제센터 힌트</strong>
                        {hintResult.hint}
                      </div>
                      {hintResult.answer ? (
                        <div className="rounded-2xl border border-rose-300/20 bg-rose-300/10 p-5 text-sm leading-7 text-rose-50">
                          <strong className="mb-2 block text-xs text-rose-300">미션 정답</strong>
                          {hintResult.answer}
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void requestHintContent("answer")}
                          disabled={hintLoading !== null}
                          className="w-full rounded-2xl border border-rose-300/20 px-5 py-3 text-xs font-bold text-rose-300 transition hover:bg-rose-300/10 disabled:cursor-wait disabled:opacity-60"
                        >
                          {hintLoading === "answer" ? "정답 확인 중…" : "정답 확인"}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </article>
          </section>

          <section className="event-glass mb-12 rounded-[2rem] p-6 sm:p-8">
            <div className="grid items-center gap-8 md:grid-cols-[1fr_0.9fr]">
              <div>
                <p className="text-xs font-bold tracking-[0.2em] text-violet-300">FINAL AUTHORIZATION</p>
                <h2 className="mt-2 text-2xl font-black text-white">최종 인증 코드</h2>
                <p className="mt-3 break-keep text-sm leading-6 text-slate-400">선발 미션에서 얻은 단서를 조합해 우주비행사 인증 코드를 입력하세요.</p>
              </div>
              <form onSubmit={submitFinalCode}>
                <input
                  value={finalCode}
                  onChange={(event) => setFinalCode(event.target.value)}
                  placeholder="인증 코드 입력"
                  className="w-full rounded-2xl border border-white/10 bg-slate-950/70 px-5 py-4 text-center font-mono text-xl font-black uppercase tracking-[0.2em] text-white outline-none focus:border-violet-400/60"
                />
                <button disabled={finalSubmitting} className="mt-3 w-full rounded-2xl bg-white px-5 py-4 text-sm font-black text-slate-950 transition hover:bg-cyan-100 active:scale-[0.98] disabled:cursor-wait disabled:opacity-60">{finalSubmitting ? "완료 기록 저장 중…" : "인증 코드 전송"}</button>
              </form>
            </div>
            {message && <p className="mt-5 rounded-xl bg-rose-400/10 px-4 py-3 text-center text-sm font-bold text-rose-300">{message}</p>}
          </section>
        </>
      ) : (
        <section className="grid min-h-[calc(100vh-100px)] place-items-center py-12 text-center">
          <div className="event-glass w-full max-w-xl rounded-[2.5rem] p-8 sm:p-12">
            <div className={`event-pulse-ring mx-auto grid size-20 place-items-center rounded-full text-4xl ${session.status === "completed" ? "bg-cyan-300/15" : "bg-rose-300/15"}`}>
              {session.status === "completed" ? "✦" : "⌛"}
            </div>
            <p className="mt-8 text-xs font-bold tracking-[0.24em] text-cyan-300">
              {session.status === "completed" ? "SELECTION COMPLETE" : "MISSION CLOSED"}
            </p>
            <h1 className="mt-3 text-3xl font-black text-white sm:text-4xl">
              {session.status === "completed" ? "우주비행사 선발 완료!" : "선발시험이 종료되었습니다"}
            </h1>
            <p className="mt-3 text-slate-400"><strong className="text-white">{session.teamName}</strong> 팀의 도전 기록이 저장되었습니다.</p>
            {message && <p className="mt-5 rounded-xl bg-rose-400/10 px-4 py-3 text-sm font-bold text-rose-300">{message}</p>}
            <div className="mt-8 grid grid-cols-3 gap-2">
              <div className="rounded-2xl bg-white/5 p-4"><span className="block text-[10px] font-bold text-slate-500">기록</span><strong className="mt-1 block text-lg text-white">{formatTime(getDurationSeconds(session))}</strong></div>
              <div className="rounded-2xl bg-white/5 p-4"><span className="block text-[10px] font-bold text-slate-500">힌트</span><strong className="mt-1 block text-lg text-amber-300">{session.usedHints.length}</strong></div>
              <div className="rounded-2xl bg-white/5 p-4"><span className="block text-[10px] font-bold text-slate-500">정답</span><strong className="mt-1 block text-lg text-rose-300">{session.usedAnswers.length}</strong></div>
            </div>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link href="/astronaut-selection/ranking" className="flex-1 rounded-2xl bg-gradient-to-r from-cyan-400 to-blue-500 px-5 py-4 text-sm font-black text-slate-950">선발 순위 확인</Link>
              <button onClick={restart} className="flex-1 rounded-2xl border border-white/10 bg-white/5 px-5 py-4 text-sm font-bold text-white">새 팀으로 체험</button>
            </div>
          </div>
        </section>
      )}

    </main>
  );
}
