"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import EventHeader from "@/app/astronaut-selection/components/EventHeader";
import AdminExamAlarm from "@/app/astronaut-selection/components/AdminExamAlarm";
import { formatTime, getServerClockOffset } from "@/lib/space-exam";

type RunStatus = "playing" | "completed" | "timeout";

interface AdminRun {
  id: string;
  teamName: string;
  status: RunStatus;
  hintCount: number;
  answerCount: number;
  createdAt: string;
  durationSeconds: number;
  selectionCompletedAt: string | null;
  leaderCompletedAt: string | null;
}

const ADMIN_SESSION_KEY = "chojune-astronaut-admin-password";
const ADMIN_API = "/api/astronaut-selection/admin/runs";

const statusLabel: Record<RunStatus, string> = {
  playing: "진행 중",
  completed: "진행 종료",
  timeout: "시간 종료",
};

async function requestAdmin(
  password: string,
  init?: Omit<RequestInit, "headers">,
) {
  const response = await fetch(ADMIN_API, {
    ...init,
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${password}`,
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
    },
  });
  const data = (await response.json()) as {
    runs?: AdminRun[];
    run?: AdminRun;
    deletedCount?: number;
    error?: string;
    serverNow?: number;
  };

  if (!response.ok) {
    const error = new Error(data.error || "관리자 요청을 처리하지 못했습니다.");
    error.name = response.status === 401 ? "UnauthorizedError" : "AdminApiError";
    throw error;
  }

  return { ...data, serverClockOffsetMs: getServerClockOffset(data.serverNow) };
}

export default function AdminPage() {
  const [runs, setRuns] = useState<AdminRun[]>([]);
  const [filter, setFilter] = useState<"all" | RunStatus>("all");
  const [password, setPassword] = useState("");
  const [passwordInput, setPasswordInput] = useState("");
  const [authenticated, setAuthenticated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionId, setActionId] = useState<string | null>(null);
  const [serverClockOffsetMs, setServerClockOffsetMs] = useState(0);

  const loadRuns = async (adminPassword: string) => {
    const data = await requestAdmin(adminPassword);
    setRuns(data.runs ?? []);
    setServerClockOffsetMs(data.serverClockOffsetMs);
    setError("");
  };

  useEffect(() => {
    const restore = window.setTimeout(() => {
      const savedPassword = window.sessionStorage.getItem(ADMIN_SESSION_KEY);
      if (!savedPassword) {
        setLoading(false);
        return;
      }

      void loadRuns(savedPassword)
        .then(() => {
          setPassword(savedPassword);
          setAuthenticated(true);
        })
        .catch(() => {
          window.sessionStorage.removeItem(ADMIN_SESSION_KEY);
        })
        .finally(() => setLoading(false));
    }, 0);

    return () => window.clearTimeout(restore);
  }, []);

  useEffect(() => {
    if (!authenticated || !password) return;

    let inFlight = false;

    const refresh = async () => {
      if (inFlight || document.hidden) return;

      inFlight = true;
      try {
        await loadRuns(password);
      } catch (refreshError) {
        if (
          refreshError instanceof Error &&
          refreshError.name === "UnauthorizedError"
        ) {
          window.sessionStorage.removeItem(ADMIN_SESSION_KEY);
          setPassword("");
          setAuthenticated(false);
          setRuns([]);
        }
        setError(
          refreshError instanceof Error
            ? refreshError.message
            : "게임 기록을 갱신하지 못했습니다.",
        );
      } finally {
        inFlight = false;
      }
    };

    const timer = window.setInterval(() => {
      void refresh();
    }, 5000);
    const handleVisibilityChange = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [authenticated, password]);

  const login = async (event: FormEvent) => {
    event.preventDefault();
    const nextPassword = passwordInput.trim();
    if (!nextPassword) {
      setError("관리자 비밀번호를 입력해 주세요.");
      return;
    }

    setLoading(true);
    setError("");
    try {
      await loadRuns(nextPassword);
      window.sessionStorage.setItem(ADMIN_SESSION_KEY, nextPassword);
      setPassword(nextPassword);
      setPasswordInput("");
      setAuthenticated(true);
    } catch (loginError) {
      setError(
        loginError instanceof Error
          ? loginError.message
          : "관리자 인증에 실패했습니다.",
      );
    } finally {
      setLoading(false);
    }
  };

  const logout = () => {
    window.sessionStorage.removeItem(ADMIN_SESSION_KEY);
    setPassword("");
    setAuthenticated(false);
    setRuns([]);
    setError("");
  };

  const completeNow = async (run: AdminRun) => {
    if (!window.confirm(`${run.teamName} 팀의 진행을 종료할까요? 인증하지 않은 단계의 통과 기록은 추가하지 않습니다.`)) return;

    setActionId(run.id);
    setError("");
    try {
      await requestAdmin(password, {
        method: "PATCH",
        body: JSON.stringify({ id: run.id }),
      });
      await loadRuns(password);
    } catch (actionError) {
      setError(
        actionError instanceof Error
          ? actionError.message
          : "완료 처리에 실패했습니다.",
      );
    } finally {
      setActionId(null);
    }
  };

  const deleteTeam = async (run: AdminRun) => {
    if (!window.confirm(`${run.teamName} 팀의 기록을 삭제할까요?`)) return;

    setActionId(run.id);
    setError("");
    try {
      await requestAdmin(password, {
        method: "DELETE",
        body: JSON.stringify({ id: run.id }),
      });
      await loadRuns(password);
    } catch (actionError) {
      setError(
        actionError instanceof Error
          ? actionError.message
          : "기록 삭제에 실패했습니다.",
      );
    } finally {
      setActionId(null);
    }
  };

  const resetAll = async () => {
    if (
      !window.confirm(
        "우주비행사 선발시험의 모든 Supabase 기록을 삭제할까요? 이 작업은 되돌릴 수 없습니다.",
      )
    ) {
      return;
    }

    setActionId("all");
    setError("");
    try {
      await requestAdmin(password, {
        method: "DELETE",
        body: JSON.stringify({ all: true }),
      });
      await loadRuns(password);
    } catch (actionError) {
      setError(
        actionError instanceof Error
          ? actionError.message
          : "전체 기록 삭제에 실패했습니다.",
      );
    } finally {
      setActionId(null);
    }
  };

  const visibleRuns = runs.filter(
    (run) => filter === "all" || run.status === filter,
  );

  if (!authenticated) {
    return (
      <main className="mx-auto min-h-screen w-full max-w-7xl px-5 pb-12 sm:px-8 lg:px-12">
        <EventHeader />
        <section className="grid min-h-[calc(100vh-110px)] place-items-center border-t border-white/10 py-12">
          <form
            onSubmit={login}
            className="event-glass w-full max-w-md rounded-3xl p-7 sm:p-9"
          >
            <p className="text-xs font-bold tracking-[0.2em] text-cyan-300">ADMIN ACCESS</p>
            <h1 className="mt-2 text-2xl font-black text-white">관리자 인증</h1>
            <p className="mt-3 text-sm leading-6 text-slate-400">
              Supabase 기록을 관리하려면 운영자 비밀번호를 입력하세요.
            </p>
            <input
              type="password"
              value={passwordInput}
              onChange={(event) => setPasswordInput(event.target.value)}
              autoComplete="current-password"
              placeholder="관리자 비밀번호"
              className="mt-6 w-full rounded-2xl border border-white/10 bg-slate-950/60 px-4 py-4 text-sm text-white outline-none transition focus:border-cyan-300/50"
            />
            {error && (
              <p className="mt-3 rounded-xl bg-rose-300/10 px-4 py-3 text-xs font-bold text-rose-300">
                {error}
              </p>
            )}
            <button
              disabled={loading}
              className="mt-4 w-full rounded-2xl bg-cyan-400 px-5 py-4 text-sm font-black text-slate-950 disabled:cursor-wait disabled:opacity-60"
            >
              {loading ? "인증 확인 중…" : "관리자 페이지 입장"}
            </button>
          </form>
        </section>
      </main>
    );
  }

  return (
    <main className="mx-auto min-h-screen w-full max-w-7xl px-5 pb-12 sm:px-8 lg:px-12">
      <EventHeader />

      <section className="flex flex-wrap items-center justify-between gap-5 border-t border-b border-white/10 py-6">
        <h1 className="text-3xl font-black tracking-tight text-white">
          우주비행사 선발시험 관리자페이지
        </h1>
        <div className="flex flex-wrap gap-2">
          <Link href="/astronaut-selection" className="rounded-xl bg-cyan-400 px-4 py-3 text-xs font-black text-slate-950">참가 화면</Link>
          <Link href="/astronaut-selection/ranking" className="rounded-xl bg-cyan-400 px-4 py-3 text-xs font-black text-slate-950">TV 순위판</Link>
          <button onClick={logout} className="rounded-xl border border-white/10 px-4 py-3 text-xs font-bold text-slate-400 hover:text-white">로그아웃</button>
        </div>
      </section>

      {error && (
        <p className="mt-5 rounded-xl border border-rose-300/20 bg-rose-300/10 px-4 py-3 text-sm font-bold text-rose-200">
          {error}
        </p>
      )}

      <AdminExamAlarm runs={runs} serverClockOffsetMs={serverClockOffsetMs} />

      <section className="grid gap-3 py-7 sm:grid-cols-2 lg:grid-cols-5">
        {[
          ["전체 지원팀", runs.length, "text-white"],
          ["진행 중", runs.filter((item) => item.status === "playing").length, "text-emerald-300"],
          ["선발시험 통과", runs.filter((item) => item.selectionCompletedAt).length, "text-cyan-300"],
          ["리더 인증", runs.filter((item) => item.leaderCompletedAt).length, "text-violet-300"],
          ["시간 종료", runs.filter((item) => item.status === "timeout").length, "text-rose-300"],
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
          <button
            onClick={() => void resetAll()}
            disabled={actionId !== null || runs.length === 0}
            className="text-xs font-bold text-rose-400/70 hover:text-rose-300 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {actionId === "all" ? "삭제 중…" : "전체 기록 초기화"}
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[850px] text-left text-sm">
            <thead className="bg-slate-950/40 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-7 py-4">팀 이름</th>
                <th className="px-4 py-4">상태</th>
                <th className="px-4 py-4">인증 단계</th>
                <th className="px-4 py-4">경과 시간</th>
                <th className="px-4 py-4">힌트</th>
                <th className="px-4 py-4">정답</th>
                <th className="px-7 py-4 text-right">운영</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {visibleRuns.map((run) => (
                <tr key={run.id} className="text-slate-300 transition hover:bg-white/[0.025]">
                  <td className="px-7 py-5">
                    <strong className="block text-white">{run.teamName}</strong>
                    <span className="mt-1 block text-[10px] text-slate-600">
                      {new Date(run.createdAt).toLocaleString("ko-KR", {
                        year: "numeric",
                        month: "2-digit",
                        day: "2-digit",
                        hour: "2-digit",
                        minute: "2-digit",
                        hour12: false,
                      })}
                    </span>
                  </td>
                  <td className="px-4 py-5">
                    <span className={`rounded-full px-3 py-1.5 text-[11px] font-bold ${run.status === "playing" ? "bg-emerald-300/10 text-emerald-300" : run.status === "completed" ? "bg-cyan-300/10 text-cyan-300" : "bg-rose-300/10 text-rose-300"}`}>
                      {statusLabel[run.status]}
                    </span>
                  </td>
                  <td className="px-4 py-5 text-xs">
                    <strong className={run.leaderCompletedAt ? "text-violet-200" : run.selectionCompletedAt ? "text-cyan-200" : "text-slate-500"}>{run.leaderCompletedAt ? "리더 인증 완료" : run.selectionCompletedAt ? "선발시험 통과" : "선발시험 도전"}</strong>
                    {run.selectionCompletedAt && <span className="mt-1 block text-slate-400">선발 {new Date(run.selectionCompletedAt).toLocaleTimeString("ko-KR", { hour12: false, timeZone: "Asia/Seoul" })}</span>}
                    {run.leaderCompletedAt && <span className="mt-1 block text-slate-400">리더 {new Date(run.leaderCompletedAt).toLocaleTimeString("ko-KR", { hour12: false, timeZone: "Asia/Seoul" })}</span>}
                  </td>
                  <td className="px-4 py-5 font-mono font-bold text-white">{formatTime(run.durationSeconds)}</td>
                  <td className="px-4 py-5 font-bold text-amber-300">{run.hintCount}</td>
                  <td className="px-4 py-5 font-bold text-rose-300">{run.answerCount}</td>
                  <td className="px-7 py-5 text-right">
                    {run.status === "playing" && (
                      <button
                        onClick={() => void completeNow(run)}
                        disabled={actionId !== null}
                        className="mr-4 text-xs font-bold text-cyan-300 hover:text-cyan-200 disabled:opacity-40"
                      >
                        {actionId === run.id ? "처리 중…" : "진행 종료"}
                      </button>
                    )}
                    <button
                      onClick={() => void deleteTeam(run)}
                      disabled={actionId !== null}
                      className="text-xs font-bold text-slate-600 hover:text-rose-300 disabled:opacity-40"
                    >
                      삭제
                    </button>
                  </td>
                </tr>
              ))}
              {visibleRuns.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-7 py-16 text-center text-slate-600">
                    해당 상태의 Supabase 기록이 없습니다.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
