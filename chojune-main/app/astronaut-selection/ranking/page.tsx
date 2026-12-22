"use client";

import { useEffect, useState } from "react";
import EventHeader from "@/app/astronaut-selection/components/EventHeader";
import NextEntryNumber from "@/app/astronaut-selection/components/NextEntryNumber";
import StageRankingBoard, { RankingRun } from "@/app/astronaut-selection/components/StageRankingBoard";

export default function RankingPage() {
  const [ranked, setRanked] = useState<RankingRun[]>([]);
  const [leaders, setLeaders] = useState<RankingRun[]>([]);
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
          selectionRuns?: RankingRun[];
          leaderRuns?: RankingRun[];
          error?: string;
        };

        if (!response.ok || !data.selectionRuns || !data.leaderRuns) {
          throw new Error(data.error || "순위 기록을 불러오지 못했습니다.");
        }

        if (!disposed) {
          setRanked(data.selectionRuns);
          setLeaders(data.leaderRuns);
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
    <main className="mx-auto flex min-h-screen w-full max-w-[1600px] flex-col px-5 pb-12 sm:px-8 lg:px-12">
      <EventHeader />

      <section className="grid flex-1 items-start gap-6 border-t border-white/10 py-8 xl:grid-cols-[minmax(0,1fr)_260px]">
        <div className="min-w-0">
          {error && <div role="alert" className="mb-5 rounded-2xl border border-rose-300/20 bg-rose-300/10 p-4 text-center text-sm font-bold text-rose-200">{error}</div>}
          <div className="grid items-start gap-6 md:grid-cols-2">
            <StageRankingBoard title="우주개척단 리더" label="SPACE PIONEER LEADERS" description="정답 확인, 힌트 사용, 리더 인증까지의 소요 시간 순으로 순위가 결정됩니다." runs={leaders} loading={loading} leader />
            <StageRankingBoard title="우주비행사 선발시험 결과" label="ASTRONAUT SELECTION" description="정답 확인, 힌트 사용, 1차 인증까지의 소요 시간 순으로 순위가 결정됩니다." runs={ranked} loading={loading} />
          </div>
        </div>

        <aside className="space-y-5 lg:sticky lg:top-8">
          <div className="event-glass rounded-2xl p-5">
            <p className="text-[10px] font-bold tracking-[0.18em] text-cyan-300">SELECTION RULE</p>
            <h3 className="mt-1.5 text-base font-black text-white">순위 기준</h3>
            <ol className="mt-4 space-y-3 text-xs font-bold text-slate-300">
              <li className="flex gap-2.5"><span className="text-rose-300">01</span> 정답 확인이 적을수록</li>
              <li className="flex gap-2.5"><span className="text-amber-300">02</span> 힌트 사용이 적을수록</li>
              <li className="flex gap-2.5"><span className="text-cyan-300">03</span> 소요 시간이 짧을수록</li>
            </ol>
          </div>
          <NextEntryNumber />
        </aside>
      </section>
    </main>
  );
}
