"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import EventHeader from "@/app/astronaut-selection/components/EventHeader";
import {
  CURRENT_SESSION_KEY,
  ExamSession,
  SESSION_STORAGE_KEY,
  formatTime,
  getDurationSeconds,
  getTimestamp,
  readSessions,
  removeSession,
  seedDemoSessions,
  upsertSession,
} from "@/lib/space-exam";

const statusLabel = {
  playing: "진행 중",
  completed: "선발 완료",
  timeout: "시간 종료",
};

export default function AdminPage() {
  const [sessions, setSessions] = useState<ExamSession[]>([]);
  const [filter, setFilter] = useState<"all" | ExamSession["status"]>("all");

  const refresh = () => setSessions(readSessions());

  useEffect(() => {
    const initial = window.setTimeout(() => {
      seedDemoSessions();
      refresh();
    }, 0);
    const timer = window.setInterval(refresh, 1000);
    window.addEventListener("storage", refresh);
    window.addEventListener("space-exam-update", refresh);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
      window.removeEventListener("storage", refresh);
      window.removeEventListener("space-exam-update", refresh);
    };
  }, []);

  const completeNow = (session: ExamSession) => {
    upsertSession({ ...session, status: "completed", endedAt: getTimestamp() });
    refresh();
  };

  const deleteTeam = (session: ExamSession) => {
    if (!window.confirm(`${session.teamName} 팀의 기록을 삭제할까요?`)) return;
    removeSession(session.id);
    refresh();
  };

  const resetAll = () => {
    if (!window.confirm("모든 팀 기록을 삭제하고 MVP 데이터를 초기화할까요?")) return;
    window.localStorage.removeItem(SESSION_STORAGE_KEY);
    window.localStorage.removeItem(CURRENT_SESSION_KEY);
    setSessions([]);
  };

  const visibleSessions = sessions
    .filter((session) => filter === "all" || session.status === filter)
    .sort((a, b) => b.startedAt - a.startedAt);

  return (
    <main className="mx-auto min-h-screen w-full max-w-7xl px-5 pb-12 sm:px-8 lg:px-12">
      <EventHeader />

      <section className="flex flex-wrap items-center justify-between gap-5 border-t border-b border-white/10 py-6">
        <div>
          <h1 className="text-3xl font-black tracking-tight text-white">우주비행사 선발시험 관리자페이지</h1>
        </div>
        <div className="flex gap-2">
          <Link href="/astronaut-selection" className="rounded-xl bg-cyan-400 px-4 py-3 text-xs font-black text-slate-950">참가 화면</Link>
          <Link href="/astronaut-selection/ranking" className="rounded-xl bg-cyan-400 px-4 py-3 text-xs font-black text-slate-950">TV 순위판</Link>
        </div>
      </section>

      <section className="grid gap-3 py-7 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["전체 지원팀", sessions.length, "text-white"],
          ["진행 중", sessions.filter((item) => item.status === "playing").length, "text-emerald-300"],
          ["선발 완료", sessions.filter((item) => item.status === "completed").length, "text-cyan-300"],
          ["시간 종료", sessions.filter((item) => item.status === "timeout").length, "text-rose-300"],
        ].map(([label, value, color]) => (
          <div key={String(label)} className="event-glass rounded-2xl p-5">
            <span className="text-xs font-bold text-slate-500">{label}</span>
            <strong className={`mt-2 block text-3xl ${color}`}>{value}</strong>
          </div>
        ))}
      </section>

      <section className="event-glass overflow-hidden rounded-3xl">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 px-5 py-5 sm:px-7">
          <div className="flex flex-wrap gap-2">
            {(["all", "playing", "completed", "timeout"] as const).map((value) => (
              <button
                key={value}
                onClick={() => setFilter(value)}
                className={`rounded-full px-4 py-2 text-xs font-bold transition ${filter === value ? "bg-white text-slate-950" : "bg-white/5 text-slate-500 hover:text-white"}`}
              >
                {value === "all" ? "전체" : statusLabel[value]}
              </button>
            ))}
          </div>
          <button onClick={resetAll} className="text-xs font-bold text-rose-400/70 hover:text-rose-300">전체 기록 초기화</button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[850px] text-left text-sm">
            <thead className="bg-slate-950/40 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-7 py-4">팀 이름</th>
                <th className="px-4 py-4">상태</th>
                <th className="px-4 py-4">경과 시간</th>
                <th className="px-4 py-4">힌트</th>
                <th className="px-4 py-4">정답</th>
                <th className="px-7 py-4 text-right">운영</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {visibleSessions.map((session) => (
                <tr key={session.id} className="text-slate-300 transition hover:bg-white/[0.025]">
                  <td className="px-7 py-5"><strong className="block text-white">{session.teamName}</strong><span className="mt-1 block text-[10px] text-slate-600">{new Date(session.startedAt).toLocaleString("ko-KR", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })}</span></td>
                  <td className="px-4 py-5"><span className={`rounded-full px-3 py-1.5 text-[11px] font-bold ${session.status === "playing" ? "bg-emerald-300/10 text-emerald-300" : session.status === "completed" ? "bg-cyan-300/10 text-cyan-300" : "bg-rose-300/10 text-rose-300"}`}>{statusLabel[session.status]}</span></td>
                  <td className="px-4 py-5 font-mono font-bold text-white">{formatTime(getDurationSeconds(session))}</td>
                  <td className="px-4 py-5 font-bold text-amber-300">{session.usedHints.length}</td>
                  <td className="px-4 py-5 font-bold text-rose-300">{session.usedAnswers.length}</td>
                  <td className="px-7 py-5 text-right">
                    {session.status === "playing" && <button onClick={() => completeNow(session)} className="mr-4 text-xs font-bold text-cyan-300 hover:text-cyan-200">완료 처리</button>}
                    <button onClick={() => deleteTeam(session)} className="text-xs font-bold text-slate-600 hover:text-rose-300">삭제</button>
                  </td>
                </tr>
              ))}
              {visibleSessions.length === 0 && (
                <tr><td colSpan={6} className="px-7 py-16 text-center text-slate-600">해당 상태의 팀 기록이 없습니다.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

    </main>
  );
}
