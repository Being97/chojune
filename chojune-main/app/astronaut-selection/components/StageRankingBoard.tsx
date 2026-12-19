import { formatTime } from "@/lib/space-exam";

export interface RankingRun {
  id: string;
  teamName: string;
  hintCount: number;
  answerCount: number;
  durationSeconds: number;
  completedAt: string;
}

const medals = ["🥇", "🥈", "🥉"];

export default function StageRankingBoard({ title, label, description, runs, loading, leader = false }: {
  title: string;
  label: string;
  description: string;
  runs: RankingRun[];
  loading: boolean;
  leader?: boolean;
}) {
  return (
    <section aria-label={title} className="min-w-0">
      <div className={`mb-5 rounded-2xl border p-5 ${leader ? "border-violet-300/20 bg-violet-300/5" : "border-cyan-300/20 bg-cyan-300/5"}`}>
        <p className={`text-[10px] font-bold tracking-[0.18em] ${leader ? "text-violet-300" : "text-cyan-300"}`}>{label}</p>
        <h2 className="mt-2 text-2xl font-black tracking-tight text-white">{title}</h2>
        <p className="mt-2 text-xs leading-5 text-slate-400">{description}</p>
        <p className={`mt-3 text-sm font-bold ${leader ? "text-violet-200" : "text-cyan-200"}`}>{runs.length}팀 인증 완료</p>
      </div>
      <div className="space-y-3">
        {runs.map((run, index) => (
          <article key={run.id} className={`grid grid-cols-[40px_minmax(0,1fr)] items-center gap-3 rounded-2xl border p-4 ${index === 0 ? leader ? "border-violet-300/30 bg-violet-300/10" : "border-cyan-300/30 bg-cyan-300/10" : "border-white/10 bg-slate-900/60"}`}>
            <div className="text-center text-2xl font-black text-white">{medals[index] ?? index + 1}</div>
            <div className="min-w-0">
              <h3 className="break-words text-lg font-black text-white">{run.teamName}</h3>
              <dl className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-white/5 px-3 py-2.5">
                <div><dt className="text-[10px] font-bold text-slate-400">힌트</dt><dd className="mt-0.5 text-base font-black tabular-nums text-amber-300">{run.hintCount}회</dd></div>
                <div><dt className="text-[10px] font-bold text-slate-400">정답 확인</dt><dd className="mt-0.5 text-base font-black tabular-nums text-rose-300">{run.answerCount}회</dd></div>
                <div><dt className="text-[10px] font-bold text-slate-400">소요 시간</dt><dd className="mt-0.5 font-mono text-base font-black tabular-nums text-slate-200">{formatTime(run.durationSeconds)}</dd></div>
              </dl>
            </div>
          </article>
        ))}
        {runs.length === 0 && <div className="event-glass rounded-2xl px-5 py-12 text-center text-sm text-slate-500">{loading ? "인증 기록을 불러오는 중입니다." : "아직 인증을 완료한 팀이 없습니다."}</div>}
      </div>
    </section>
  );
}
