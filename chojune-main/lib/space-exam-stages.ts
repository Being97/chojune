import { EXAM_DURATION_SECONDS } from "./space-exam";

export type ExamStage = "selection" | "leader";

export interface StageRun {
  id: number | string;
  team_name: string;
  created_at: string;
  hint_count: number | null;
  answer_count: number | null;
  selection_completed_at: string | null;
  leader_completed_at: string | null;
}

export function getStageRanking(runs: StageRun[], stage: ExamStage) {
  const field = stage === "selection" ? "selection_completed_at" : "leader_completed_at";
  return runs.flatMap((run) => {
    const started = Date.parse(run.created_at);
    const completed = run[field] ? Date.parse(run[field]) : NaN;
    const selection = run.selection_completed_at ? Date.parse(run.selection_completed_at) : NaN;
    if (!Number.isFinite(started) || !Number.isFinite(completed) ||
      completed < started || completed - started >= EXAM_DURATION_SECONDS * 1000 ||
      (stage === "leader" && (!Number.isFinite(selection) || selection > completed || selection < started))) return [];
    return [{
      id: String(run.id),
      teamName: run.team_name,
      hintCount: run.hint_count ?? 0,
      answerCount: run.answer_count ?? 0,
      durationMilliseconds: completed - started,
      durationSeconds: Math.floor((completed - started) / 1000),
      completedAt: new Date(completed).toISOString(),
    }];
  }).sort((a, b) => a.answerCount - b.answerCount ||
    a.hintCount - b.hintCount ||
    a.durationMilliseconds - b.durationMilliseconds ||
    Date.parse(a.completedAt) - Date.parse(b.completedAt) ||
    a.id.localeCompare(b.id, "en", { numeric: true }));
}

export function validateStageSubmission(stage: unknown, code: unknown, selectionCompletedAt: string | null) {
  if (stage !== "selection" && stage !== "leader") return "올바른 인증 단계를 선택해 주세요.";
  if (stage === "leader" && !selectionCompletedAt) return "먼저 선발시험 인증을 통과해 주세요.";
  const expected = stage === "selection" ? "EDEN" : "UNITY";
  if (typeof code !== "string" || code.trim().toUpperCase() !== expected) return "인증 코드가 일치하지 않습니다.";
  return null;
}
