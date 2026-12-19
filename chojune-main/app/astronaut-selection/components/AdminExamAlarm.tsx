"use client";

import { useEffect, useState } from "react";
import { EXAM_DURATION_SECONDS, formatTime, getRemainingSeconds } from "@/lib/space-exam";
import { useExamAlarm } from "@/lib/use-exam-alarm";

interface MonitoredRun {
  id: string;
  teamName: string;
  createdAt: string;
  status: "playing" | "completed" | "timeout";
  selectionCompletedAt?: string | null;
}

const ACK_KEY = "chojune-astronaut-desk-alarm-ack-v1";
const PENDING_KEY = "chojune-astronaut-desk-alarm-pending-v1";

export default function AdminExamAlarm({ runs, serverClockOffsetMs = 0 }: { runs: MonitoredRun[]; serverClockOffsetMs?: number }) {
  const [clock, setClock] = useState<number | null>(null);
  const [acknowledged, setAcknowledged] = useState<string[]>([]);
  const [restoredPendingIds, setRestoredPendingIds] = useState<string[]>([]);
  // Do not ring for historical timeouts when opening the desk. Runs observed
  // playing remain eligible even when the student subsequently saves timeout.
  const [historicalTimeoutIds] = useState(() => runs.filter((run) => run.status === "timeout").map((run) => run.id));
  const [storageWarning, setStorageWarning] = useState("");

  useEffect(() => {
    const update = () => setClock(Date.now());
    const restore = window.setTimeout(() => {
      try {
        const saved: unknown = JSON.parse(window.localStorage.getItem(ACK_KEY) || "[]");
        if (Array.isArray(saved)) setAcknowledged(saved.filter((id): id is string => typeof id === "string"));
        const pending: unknown = JSON.parse(window.localStorage.getItem(PENDING_KEY) || "[]");
        if (Array.isArray(pending)) setRestoredPendingIds(pending.filter((id): id is string => typeof id === "string"));
      } catch { setStorageWarning("호출 확인 내역을 불러오지 못했습니다."); }
      update();
    }, 0);
    const timer = window.setInterval(update, 250);
    document.addEventListener("visibilitychange", update);
    window.addEventListener("focus", update);
    return () => {
      window.clearTimeout(restore);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("focus", update);
    };
  }, []);

  const pending = clock !== null ? runs.filter((run) => {
    const deadline = Date.parse(run.createdAt) + EXAM_DURATION_SECONDS * 1000;
    return Number.isFinite(deadline) && deadline <= clock + serverClockOffsetMs &&
      !acknowledged.includes(run.id) &&
      (run.status === "playing" || (run.status === "timeout" &&
        (!historicalTimeoutIds.includes(run.id) || restoredPendingIds.includes(run.id))));
  }) : [];
  const pendingSnapshot = JSON.stringify(pending.map((run) => run.id));
  const restored = clock !== null;
  useEffect(() => {
    if (!restored) return;
    try { window.localStorage.setItem(PENDING_KEY, pendingSnapshot); }
    catch { /* The visible queue and sound continue without persistence. */ }
  }, [pendingSnapshot, restored]);
  const { ready, soundError, enableSound } = useExamAlarm(pending.length > 0);
  const playing = runs.filter((run) => run.status === "playing")
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));

  function acknowledge(id: string) {
    const next = [...acknowledged, id];
    setAcknowledged(next);
    try { window.localStorage.setItem(ACK_KEY, JSON.stringify(next)); }
    catch { setStorageWarning("호출 확인을 저장하지 못했습니다. 새로고침하면 다시 알릴 수 있습니다."); }
  }

  return (
    <section aria-label="안내데스크 종료 알림" className="event-glass mt-6 rounded-2xl border border-cyan-300/15 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-white">안내데스크 종료 알림</h2>
          <p className="mt-1 text-xs text-slate-400">학생 기기와 별도로 팀별 30분 마감을 확인합니다. 이 화면을 켜 두세요.</p>
        </div>
        <button type="button" onClick={() => void enableSound(true)} className="rounded-xl bg-cyan-300/10 px-4 py-3 text-xs font-bold text-cyan-200 hover:bg-cyan-300/20">{ready ? "알림음 켜짐 · 소리 테스트" : "알림 켜기 · 소리 테스트"}</button>
      </div>
      {!ready && <p className="mt-3 text-xs font-bold text-amber-200">소리를 들으려면 위 버튼을 한 번 누르고 스피커 음량을 확인해 주세요.</p>}
      {(soundError || storageWarning) && <p role="alert" className="mt-3 text-xs text-rose-300">{soundError || storageWarning}</p>}
      <div aria-live="polite" className="mt-4 space-y-2">
        {pending.map((run) => (
          <div key={run.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-300/30 bg-rose-300/10 p-4">
            <div><strong className="text-rose-200">선발 테스트 종료 · {run.teamName}</strong><p className="mt-1 text-xs text-slate-300">30분이 지났습니다. 해당 팀을 호출해 주세요.</p></div>
            <button type="button" onClick={() => acknowledge(run.id)} className="rounded-lg bg-white/10 px-4 py-2 text-xs font-bold text-white hover:bg-white/20">호출 완료</button>
          </div>
        ))}
      </div>
      {playing.length > 0 && (
        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {playing.map((run) => {
            const remaining = clock !== null ? getRemainingSeconds(Date.parse(run.createdAt), clock + serverClockOffsetMs) : EXAM_DURATION_SECONDS;
            return <div key={run.id} className="flex items-center justify-between gap-3 rounded-xl bg-white/5 px-4 py-3"><div className="min-w-0"><span className="block truncate text-sm font-bold text-slate-200">{run.teamName}</span><span className="text-[10px] text-slate-400">{run.selectionCompletedAt ? "선발 통과 · 리더 미션 중" : "선발시험 진행 중"}</span></div><span className={`shrink-0 font-mono font-bold tabular-nums ${remaining <= 60 ? "text-rose-300" : "text-cyan-200"}`}>{formatTime(remaining)}</span></div>;
          })}
        </div>
      )}
      <p className="mt-3 text-[11px] text-slate-500">미확인 종료 알림은 5초마다 울립니다. PC 절전·음소거를 해제하고 관리자 탭을 앞에 유지해 주세요.</p>
    </section>
  );
}
