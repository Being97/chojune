"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import EventHeader from "@/app/astronaut-selection/components/EventHeader";
import LeaderInvitation from "@/app/astronaut-selection/components/LeaderInvitation";
import { useExamAlarm } from "@/lib/use-exam-alarm";
import { hintUsageKey, openedHintCount } from "@/lib/space-exam-hints";
import {
  CURRENT_SESSION_KEY,
  EXAM_DURATION_SECONDS,
  ExamSession,
  formatTime,
  getDurationSeconds,
  getSessionRemainingSeconds,
  getServerClockOffset,
  readSessions,
  upsertSession,
} from "@/lib/space-exam";

interface HintLookupResult {
  code: string;
  hints: { number: number; content: string }[];
  totalHints: number;
  answer?: string;
}

interface RemoteRun {
  status: ExamSession["status"];
  created_at: string;
  elapsed_tm: string | null;
  selection_completed_at: string | null;
  leader_completed_at: string | null;
  serverClockOffsetMs?: number;
}

function applyRemoteRun(session: ExamSession, run: RemoteRun): ExamSession {
  return {
    ...session,
    status: run.status,
    serverClockOffsetMs: run.serverClockOffsetMs ?? session.serverClockOffsetMs,
    startedAt: Date.parse(run.created_at),
    selectionCompletedAt: run.selection_completed_at ? Date.parse(run.selection_completed_at) : undefined,
    leaderCompletedAt: run.leader_completed_at ? Date.parse(run.leader_completed_at) : undefined,
    endedAt: run.status === "playing" ? undefined : run.status === "timeout"
      ? Date.parse(run.created_at) + EXAM_DURATION_SECONDS * 1000
      : run.leader_completed_at ? Date.parse(run.leader_completed_at)
      : run.elapsed_tm ? Date.parse(run.elapsed_tm) : session.endedAt,
  };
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
    serverNow?: number;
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
    serverClockOffsetMs: getServerClockOffset(data.serverNow),
  };
}

async function syncRemoteRun(session: ExamSession, submission?: { stage: "selection" | "leader"; code: string }) {
  if (!session.runToken) {
    if (submission) throw new Error("서버 기록을 확인할 수 없습니다. 안내데스크에 문의해 주세요.");
    return;
  }

  const response = await fetch("/api/astronaut-selection/runs", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      runToken: session.runToken,
      status: session.status,
      hintCount: session.usedHints.length,
      answerCount: session.usedAnswers.length,
      ...submission,
    }),
  });
  const data = (await response.json()) as {
    error?: string;
    run?: RemoteRun;
    serverNow?: number;
  };

  if (!response.ok) {
    throw new Error(data.error || "게임 기록을 저장하지 못했습니다.");
  }
  return data.run ? { ...data.run, serverClockOffsetMs: getServerClockOffset(data.serverNow) } : undefined;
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
  const nextHintNumber = (hintResult?.hints.at(-1)?.number ?? 0) + 1;
  const [hintError, setHintError] = useState("");
  const [hintLoading, setHintLoading] = useState<"hint" | "answer" | null>(null);
  const [starting, setStarting] = useState(false);
  const [finalSubmitting, setFinalSubmitting] = useState(false);
  const [alarmAcknowledged, setAlarmAcknowledged] = useState(false);
  const codeInputRef = useRef<HTMLInputElement>(null);
  const invitationOpen = session?.status === "playing" &&
    Boolean(session.selectionCompletedAt) && !session.leaderInvitationDismissed;
  const { ready: soundReady, soundError, enableSound } = useExamAlarm(
    session?.status === "timeout" && !alarmAcknowledged,
  );

  const expireSession = useCallback((current: ExamSession) => {
    const timedOut: ExamSession = {
      ...current,
      status: "timeout",
      endedAt: current.startedAt + EXAM_DURATION_SECONDS * 1000,
    };
    setRemaining(0);
    setSession(timedOut);
    try { upsertSession(timedOut); }
    catch { setMessage("시간이 종료되었습니다. 기기에 기록을 저장하지 못했습니다."); }
    void syncRemoteRun(timedOut).then((remote) => {
      if (!remote) return;
      const latest = readSessions().find((item) => item.id === current.id) ?? timedOut;
      const confirmed = applyRemoteRun(latest, remote);
      setSession(confirmed);
      setRemaining(getSessionRemainingSeconds(confirmed));
      upsertSession(confirmed);
    }).catch(() => {
      setMessage("시간 종료 기록을 서버에 저장하지 못했습니다. 운영자에게 알려 주세요.");
    });
  }, []);

  useEffect(() => {
    let disposed = false;
    const controller = new AbortController();
    const restore = window.setTimeout(async () => {
      try {
        const id = window.localStorage.getItem(CURRENT_SESSION_KEY);
        const saved = id ? readSessions().find((item) => item.id === id) : undefined;
        if (saved) {
          let restored = saved;
          setAlarmAcknowledged(window.localStorage.getItem(`exam-alarm-ack-${saved.id}`) === "1");
          if (saved.runToken) {
            const timeout = window.setTimeout(() => controller.abort(), 10000);
            try {
              const response = await fetch("/api/astronaut-selection/runs", {
                cache: "no-store",
                headers: { Authorization: `Bearer ${saved.runToken}` },
                signal: controller.signal,
              });
              if (response.status === 401 || response.status === 404) {
                if (!disposed) {
                  window.localStorage.removeItem(CURRENT_SESSION_KEY);
                  setMessage("이전 시험 기록을 사용할 수 없습니다. 팀을 다시 등록해 주세요.");
                }
                return;
              }
              if (!response.ok) throw new Error("기록 복원 실패");
              const data = await response.json() as { run: RemoteRun; serverNow?: number };
              restored = applyRemoteRun(saved, { ...data.run, serverClockOffsetMs: getServerClockOffset(data.serverNow) });
            } catch {
              if (!disposed) setMessage("최신 서버 기록을 불러오지 못했습니다. 연결을 확인해 주세요.");
            } finally {
              window.clearTimeout(timeout);
            }
          }
          if (disposed) return;
          setSession(restored);
          setRemaining(getSessionRemainingSeconds(restored));
          upsertSession(restored);
        }
      } catch {
        if (!disposed) setMessage("브라우저 저장 기록을 읽지 못했습니다. 저장소 설정을 확인해 주세요.");
      } finally {
        if (!disposed) setHydrated(true);
      }
    }, 0);
    return () => { disposed = true; controller.abort(); window.clearTimeout(restore); };
  }, []);

  useEffect(() => {
    if (!session || session.status !== "playing") return;

    let finished = false;
    const tick = () => {
      if (finished) return;
      const next = getSessionRemainingSeconds(session);
      setRemaining(next);

      if (next <= 0) {
        finished = true;
        expireSession(session);
      }
    };

    tick();
    const timer = window.setInterval(tick, 250);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("focus", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("focus", tick);
    };
  }, [session, expireSession]);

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
    setAlarmAcknowledged(false);
    // Must happen within the user's click, before the network request.
    void enableSound();

    try {
      const { runToken, startedAt, serverClockOffsetMs } = await createRemoteRun(cleanedName);
      const newSession: ExamSession = {
        id: crypto.randomUUID(),
        runToken,
        teamName: cleanedName,
        startedAt,
        serverClockOffsetMs,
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

  const requestHintContent = async (type: "hint" | "answer", hintNumber = 1) => {
    if (!session || session.status !== "playing" || hintLoading) return;
    if (getSessionRemainingSeconds(session) === 0) { expireSession(session); return; }

    const code = hintCode.trim();
    if (!code) {
      setHintError("문제지에 적힌 힌트코드를 입력해 주세요.");
      return;
    }

    const key = type === "hint" ? hintUsageKey(code, hintNumber) : code;
    const alreadyOpened = (type === "hint" ? session.usedHints : session.usedAnswers).includes(key);
    if (type === "hint" && hintNumber > openedHintCount(session.usedHints, code) + 1) return;
    const warning = type === "hint"
      ? `힌트 ${hintNumber}을 확인하면 힌트 사용 횟수가 1회 추가됩니다. 확인할까요?`
      : "정답을 확인하면 정답 확인 횟수가 1회 추가됩니다. 확인할까요?";
    if (!alreadyOpened && !window.confirm(warning)) return;
    if (getSessionRemainingSeconds(session) === 0) { expireSession(session); return; }

    setHintLoading(type);
    setHintError("");

    try {
      const response = await fetch("/api/notion/astronaut-hints", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, reveal: type, ...(type === "hint" ? { hintNumber } : {}) }),
      });
      const data = (await response.json()) as { content?: string; error?: string; totalHints?: number; hintNumber?: number };
      if (!response.ok || !data.content) throw new Error(data.error || "내용을 찾을 수 없습니다.");

      // A delayed hint response must not revive an ended game.
      const latest = readSessions().find((item) => item.id === session.id);
      if (!latest || latest.status !== "playing") return;
      if (getSessionRemainingSeconds(latest) === 0) { expireSession(latest); return; }

      if (type === "hint" && data.hintNumber !== hintNumber) throw new Error("힌트 번호를 확인하지 못했습니다. 다시 시도해 주세요.");

      setHintResult((current) => {
        const previous = current?.code === code ? current : undefined;
        const hints = previous?.hints ?? [];
        return {
          code,
          hints: type === "hint" ? [...hints.filter(hint => hint.number !== hintNumber),
            { number: hintNumber, content: data.content! }].sort((a, b) => a.number - b.number) : hints,
          totalHints: data.totalHints ?? previous?.totalHints ?? 1,
          answer: type === "answer" ? data.content : previous?.answer,
        };
      });

      const used = type === "hint" ? latest.usedHints : latest.usedAnswers;
      if (!used.includes(key)) {
        const updated: ExamSession = {
          ...latest,
          usedHints: type === "hint" ? [...latest.usedHints, key] : latest.usedHints,
          usedAnswers: type === "answer" ? [...latest.usedAnswers, key] : latest.usedAnswers,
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
    if (!session || session.status !== "playing" || finalSubmitting || invitationOpen) return;
    if (getSessionRemainingSeconds(session) === 0) { expireSession(session); return; }

    if (!finalCode.trim()) {
      setMessage("인증 코드를 입력해 주세요.");
      return;
    }

    const stage = session.selectionCompletedAt ? "leader" : "selection";
    setFinalSubmitting(true);
    setMessage("");

    try {
      const remote = await syncRemoteRun(session, { stage, code: finalCode });
      if (!remote) throw new Error("서버 인증 결과를 확인할 수 없습니다.");
      const latest = readSessions().find((item) => item.id === session.id) ?? session;
      const finalSession = applyRemoteRun(latest, remote);
      upsertSession(finalSession);
      setSession(finalSession);
      setFinalCode("");
      if (finalSession.status === "timeout") setRemaining(0);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "완료 기록을 저장하지 못했습니다.");
    } finally {
      setFinalSubmitting(false);
    }
  };

  const setInvitationDismissed = (dismissed: boolean) => {
    if (!session || session.status !== "playing" || !session.selectionCompletedAt) return;
    const latest = readSessions().find((item) => item.id === session.id) ?? session;
    const updated = { ...latest, leaderInvitationDismissed: dismissed };
    setSession(updated);
    try { upsertSession(updated); }
    catch { setMessage("초대장 확인 상태를 기기에 저장하지 못했습니다."); }
    if (dismissed) window.requestAnimationFrame(() => codeInputRef.current?.focus());
  };

  if (!hydrated) return <main className="grid min-h-screen place-items-center text-sm text-slate-400" role="status">시험 기록을 확인하고 있습니다…</main>;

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
              <span className="block">우주비행사 선발 미션을 해결하고 선발 인증 코드를 완성하세요.</span>
              <span className="block">주어진 시간 안에 미션의 단서를 모아 선발시험에 도전하세요.</span>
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
            <button type="button" onClick={() => void enableSound(true)} className="mt-4 rounded-xl border border-cyan-300/20 px-4 py-2 text-xs font-bold text-cyan-200">{soundReady ? "종료 알림음 테스트" : "소리 켜기 · 종료 알림음 테스트"}</button>
            <p className="mt-2 text-xs text-slate-500">미디어 음량을 켜 주세요. 시간이 끝나면 알림음이 울립니다.</p>
            {soundError && <p role="alert" className="mt-2 text-xs text-rose-300">{soundError}</p>}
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
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className={soundReady ? "text-slate-400" : "font-bold text-amber-200"}>{soundReady ? "종료 알림음 켜짐 · 시험 화면을 열어 두세요" : "종료 알림음이 꺼져 있습니다. 소리를 켜 주세요."}</span>
              <button type="button" onClick={() => void enableSound(true)} className="rounded-lg bg-white/5 px-3 py-2 font-bold text-cyan-200">{soundReady ? "소리 테스트" : "소리 켜기"}</button>
            </div>
            {soundError && <p role="alert" className="mt-2 text-xs text-rose-300">{soundError}</p>}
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
                      disabled={hintLoading !== null}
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
                      {hintResult.hints.map(hint => (
                        <div key={hint.number} className="rounded-2xl border border-amber-300/20 bg-amber-300/10 p-5 text-sm leading-7 text-amber-50">
                          <strong className="mb-2 block text-xs text-amber-300">{hintResult.totalHints > 1 ? `관제센터 힌트 ${hint.number}` : "관제센터 힌트"}</strong>
                          <p className="whitespace-pre-wrap break-words">{hint.content}</p>
                        </div>
                      ))}
                      {hintResult.hints.length > 0 && nextHintNumber <= hintResult.totalHints && (
                        <button type="button" disabled={hintLoading !== null} onClick={() => void requestHintContent("hint", nextHintNumber)} className="w-full rounded-2xl border border-amber-300/30 bg-amber-300/10 px-5 py-3 text-sm font-bold text-amber-200 transition hover:bg-amber-300/20 disabled:cursor-wait disabled:opacity-60">
                          {hintLoading === "hint" ? "관제센터 연결 중…" : `다음 힌트 ${nextHintNumber} 보기`}
                        </button>
                      )}
                      {hintResult.answer ? (
                        <div className="rounded-2xl border border-rose-300/20 bg-rose-300/10 p-5 text-sm leading-7 text-rose-50">
                          <strong className="mb-2 block text-xs text-rose-300">미션 정답</strong>
                          <p className="whitespace-pre-wrap break-words">{hintResult.answer}</p>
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
            {session.selectionCompletedAt && <div role="status" className="mb-7 rounded-2xl border border-emerald-300/25 bg-emerald-300/10 p-5">
              <h2 className="text-xl font-black text-emerald-200">우주비행사 선발시험 통과!</h2>
              <p className="mt-2 text-sm leading-6 text-slate-300">선발 기록이 저장되었습니다. 이제 추가 히든 미션을 해결하고 우주개척단 리더에 도전하세요.</p>
              <p className="mt-2 font-mono text-sm font-bold text-emerald-200">1차 기록 {formatTime(Math.max(0, Math.floor((session.selectionCompletedAt - session.startedAt) / 1000)))}</p>
              <p className="mt-2 text-xs text-slate-400">타이머는 계속 진행되며, 리더 미션도 처음 시작한 30분 안에 완료해야 합니다.</p>
              <button type="button" onClick={() => setInvitationDismissed(false)} className="mt-3 rounded-lg border border-amber-200/20 bg-amber-200/5 px-3 py-2 text-xs font-bold text-amber-200 transition hover:bg-amber-200/10">특별 초대장 다시 보기</button>
            </div>}
            <div className="grid items-center gap-8 md:grid-cols-[1fr_0.9fr]">
              <div>
                <p className="text-xs font-bold tracking-[0.2em] text-violet-300">{session.selectionCompletedAt ? "HIDDEN LEADER MISSION" : "SELECTION AUTHORIZATION"}</p>
                <h2 className="mt-2 text-2xl font-black text-white">{session.selectionCompletedAt ? "리더 인증 코드" : "선발 인증 코드"}</h2>
                <p className="mt-3 break-keep text-sm leading-6 text-slate-400">{session.selectionCompletedAt ? "추가 히든 미션의 단서를 조합해 리더 인증 코드를 입력하세요." : "선발 미션에서 얻은 단서를 조합해 우주비행사 인증 코드를 입력하세요."}</p>
              </div>
              {!invitationOpen && <form onSubmit={submitFinalCode}>
                <input
                  ref={codeInputRef}
                  value={finalCode}
                  onChange={(event) => setFinalCode(event.target.value)}
                  aria-label={session.selectionCompletedAt ? "리더 인증 코드" : "선발 인증 코드"}
                  placeholder={session.selectionCompletedAt ? "리더 인증 코드 입력" : "선발 인증 코드 입력"}
                  autoComplete="off"
                  maxLength={40}
                  className="w-full rounded-2xl border border-white/10 bg-slate-950/70 px-5 py-4 text-center font-mono text-xl font-black uppercase tracking-[0.2em] text-white outline-none focus:border-violet-400/60"
                />
                <button disabled={finalSubmitting} className="mt-3 w-full rounded-2xl bg-white px-5 py-4 text-sm font-black text-slate-950 transition hover:bg-cyan-100 active:scale-[0.98] disabled:cursor-wait disabled:opacity-60">{finalSubmitting ? "인증 확인 중…" : session.selectionCompletedAt ? "리더 인증 코드 전송" : "선발 인증 코드 전송"}</button>
              </form>}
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
              {session.status === "completed" ? session.leaderCompletedAt ? "우주개척단 리더 인증 완료!" : "선발시험 운영 종료" : "선발 테스트 종료"}
            </h1>
            {session.status === "timeout" && (
              <div role="alert" className="mt-5 rounded-2xl border border-rose-300/20 bg-rose-300/10 p-5">
                <p className="text-lg font-bold text-rose-200">30분이 지났습니다. 문제 풀이를 멈춰 주세요.</p>
                <p className="mt-2 text-sm text-slate-300">안내데스크의 안내를 따라 주세요.</p>
                {!alarmAcknowledged && <>
                  {!soundReady && <button type="button" onClick={() => void enableSound()} className="mt-4 rounded-xl bg-cyan-300/10 px-4 py-3 text-sm font-bold text-cyan-200">종료 알림 소리 켜기</button>}
                  <button type="button" onClick={() => {
                    setAlarmAcknowledged(true);
                    try { window.localStorage.setItem(`exam-alarm-ack-${session.id}`, "1"); } catch { /* The current screen still acknowledges the alarm. */ }
                  }} className="mt-4 ml-2 rounded-xl bg-white/10 px-5 py-3 text-sm font-bold text-white">알림 확인 · 소리 끄기</button>
                </>}
                {alarmAcknowledged && <p className="mt-3 text-xs text-slate-400">종료 알림을 확인했습니다.</p>}
                {soundError && <p className="mt-2 text-xs text-rose-300">{soundError}</p>}
              </div>
            )}
            <p className="mt-3 text-slate-400"><strong className="text-white">{session.teamName}</strong> 팀의 도전 기록이 저장되었습니다.</p>
            {session.status === "completed" && session.leaderCompletedAt ? (
              <div className="mt-6 space-y-4 rounded-2xl border border-amber-200/20 bg-gradient-to-br from-amber-200/10 to-transparent p-5 text-left text-sm leading-7 text-slate-300 sm:p-6">
                <p>마침내 빛을 밝혀냈군.<br />작은 단서에서 길을 찾고, 끝까지 포기하지 않은 자네의 모습을 똑똑히 지켜보았네.</p>
                <p><strong className="font-bold text-amber-100">우주개척단의 리더가 된 것을 진심으로 축하하네.</strong><br />이제 낯선 별에서 마주할 수많은 선택 앞에서도, 오늘처럼 동료들과 함께 나아가 주게.</p>
                <p>새로운 세상을 향한 여정을 자네에게 맡기겠네.<br /><span className="font-bold text-amber-200">앞으로 잘 부탁하네, 우주개척단의 리더여.</span></p>
              </div>
            ) : session.selectionCompletedAt ? (
              <p className="mt-4 rounded-xl bg-emerald-300/10 p-4 text-sm font-bold text-emerald-200">우주비행사 선발시험 통과 기록은 유지됩니다. 리더 미션은 완료하지 못했습니다.</p>
            ) : null}
            {message && <p className="mt-5 rounded-xl bg-rose-400/10 px-4 py-3 text-sm font-bold text-rose-300">{message}</p>}
            <div className="mt-8 grid grid-cols-3 gap-2">
              <div className="rounded-2xl bg-white/5 p-4"><span className="block text-[10px] font-bold text-slate-500">기록</span><strong className="mt-1 block text-lg text-white">{formatTime(getDurationSeconds(session))}</strong></div>
              <div className="rounded-2xl bg-white/5 p-4"><span className="block text-[10px] font-bold text-slate-500">힌트</span><strong className="mt-1 block text-lg text-amber-300">{session.usedHints.length}</strong></div>
              <div className="rounded-2xl bg-white/5 p-4"><span className="block text-[10px] font-bold text-slate-500">정답</span><strong className="mt-1 block text-lg text-rose-300">{session.usedAnswers.length}</strong></div>
            </div>
            <Link href="/astronaut-selection/ranking" className="mt-8 block w-full rounded-2xl bg-gradient-to-r from-cyan-400 to-blue-500 px-5 py-4 text-sm font-black text-slate-950">선발 순위 확인</Link>
          </div>
        </section>
      )}

      {invitationOpen && <LeaderInvitation onDismiss={() => setInvitationDismissed(true)} />}
    </main>
  );
}
