"use client";

import { useEffect, useState } from "react";
import EventHeader from "@/app/astronaut-selection/components/EventHeader";
import NextEntryNumber from "@/app/astronaut-selection/components/NextEntryNumber";
import { formatTime } from "@/lib/space-exam";

interface RankingRun {
  id: string;
  teamName: string;
  hintCount: number;
  answerCount: number;
  durationSeconds: number;
}

const medals = ["🥇", "🥈", "🥉"];

export default function RankingPage() {
  const [ranked, setRanked] = useState<RankingRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let controller: AbortController | null = null;
    let inFlight = false;
    let disposed = false;

    const refresh = async () => {
      if (inFlight || document.hidden) return;

      inFlight = true;
      controller = new AbortController();
      try {
        const response = await fetch("/api/astronaut-selection/runs", {
          cache: "no-store",
          signal: controller.signal,
        });
        const data = (await response.json()) as {
          runs?: RankingRun[];
          error?: string;
        };

        if (!response.ok || !data.runs) {
          throw new Error(data.error || "순위 기록을 불러오지 못했습니다.");
        }

        if (!disposed) {
          setRanked(data.runs);
          setError("");
        }
      } catch (refreshError) {
        if (refreshError instanceof Error && refreshError.name === "AbortError") {
          return;
        }
        if (!disposed) {
          setError(
            refreshError instanceof Error
              ? refreshError.message
              : "순위 기록을 불러오지 못했습니다.",
          );
        }
      } finally {
        inFlight = false;
        if (!disposed) setLoading(false);
      }
    };

    void refresh();
    const timer = window.setInterval(() => void refresh(), 5000);
    const handleVisibilityChange = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      disposed = true;
      controller?.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-7xl flex-col px-5 pb-12 sm:px-8 lg:px-12">
      <EventHeader />

      <section className="grid flex-1 items-start gap-8 border-t border-white/10 py-8 lg:grid-cols-[1fr_260px]">
        <div>
          <div className="mb-5 flex items-end justify-between gap-4">
            <div>
              <p className="text-xs font-bold tracking-[0.2em] text-violet-300">ASTRONAUT SELECTION BOARD</p>
              <h2 className="mt-1 text-3xl font-black tracking-tight text-white sm:text-4xl">우주비행사 선발 명단</h2>
            </div>
            <span className="text-xs font-bold text-slate-500">총 {ranked.length}팀 선발 완료</span>
          </div>

          <div className="space-y-3">
            {ranked.map((session, index) => (
              <article
                key={session.id}
                className={`grid grid-cols-[55px_1fr] items-center gap-3 rounded-2xl border px-4 py-4 sm:grid-cols-[70px_1fr_100px_100px_120px] sm:px-6 ${
                  index === 0 ? "border-cyan-300/30 bg-gradient-to-r from-cyan-300/15 to-blue-500/5 shadow-[0_0_50px_rgba(34,211,238,0.08)]" : "border-white/10 bg-slate-900/60"
                }`}
              >
                <div className="text-center text-2xl font-black text-white">{medals[index] ?? index + 1}</div>
                <div className="min-w-0">
                  <h3 className="truncate text-base font-black text-white sm:text-lg">{session.teamName}</h3>
                </div>
                <div className="hidden text-center sm:block"><span className="block text-[10px] font-bold text-slate-500">정답</span><strong className="text-lg text-rose-300">{session.answerCount}</strong></div>
                <div className="hidden text-center sm:block"><span className="block text-[10px] font-bold text-slate-500">힌트</span><strong className="text-lg text-amber-300">{session.hintCount}</strong></div>
                <div className="col-span-2 text-right sm:col-span-1"><span className="mr-2 text-[10px] font-bold text-slate-500 sm:block sm:mr-0">기록</span><strong className="font-mono text-xl text-white">{formatTime(session.durationSeconds)}</strong></div>
              </article>
            ))}
            {error && (
              <div className="rounded-2xl border border-rose-300/20 bg-rose-300/10 p-4 text-center text-sm font-bold text-rose-200">{error}</div>
            )}
            {!loading && ranked.length === 0 && !error && (
              <div className="event-glass rounded-3xl p-16 text-center text-slate-500">아직 선발시험을 완료한 팀이 없습니다.</div>
            )}
            {loading && ranked.length === 0 && (
              <div className="event-glass rounded-3xl p-16 text-center text-slate-500">선발 기록을 불러오는 중입니다.</div>
            )}
          </div>
        </div>

        <aside className="space-y-5 lg:sticky lg:top-8">
          <div className="event-glass rounded-2xl p-5">
            <p className="text-[10px] font-bold tracking-[0.18em] text-cyan-300">SELECTION RULE</p>
            <h3 className="mt-1.5 text-base font-black text-white">선발 순위 기준</h3>
            <ol className="mt-4 space-y-3 text-xs font-bold text-slate-300">
              <li className="flex gap-2.5"><span className="text-rose-300">01</span> 정답을 적게 확인한 팀</li>
              <li className="flex gap-2.5"><span className="text-amber-300">02</span> 힌트를 적게 사용한 팀</li>
              <li className="flex gap-2.5"><span className="text-cyan-300">03</span> 더 빠르게 완료한 팀</li>
            </ol>
            <p className="mt-4 rounded-xl bg-white/5 p-3 text-[10px] leading-4 text-slate-500">30분 안에 완료한 팀만 집계합니다. 스스로 해결한 팀이 우선이며, 같은 조건에서는 빠른 팀이 우선합니다.</p>
          </div>
          <NextEntryNumber />
        </aside>
      </section>
    </main>
  );
}
