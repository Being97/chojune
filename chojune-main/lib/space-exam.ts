export const EXAM_DURATION_SECONDS = 30 * 60;
export const FINAL_CODE = "ORBIT";
export const SESSION_STORAGE_KEY = "chojune-space-exam-sessions-v1";
export const CURRENT_SESSION_KEY = "chojune-space-exam-current-session-v1";

export type ExamStatus = "playing" | "completed" | "timeout";

export interface ExamSession {
  id: string;
  runToken?: string;
  teamName: string;
  startedAt: number;
  endedAt?: number;
  status: ExamStatus;
  usedHints: string[];
  usedAnswers: string[];
}

export function readSessions(): ExamSession[] {
  if (typeof window === "undefined") return [];

  try {
    const value = window.localStorage.getItem(SESSION_STORAGE_KEY);
    return value ? (JSON.parse(value) as ExamSession[]) : [];
  } catch {
    return [];
  }
}

export function writeSessions(sessions: ExamSession[]) {
  window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(sessions));
}

export function upsertSession(session: ExamSession) {
  const sessions = readSessions();
  const index = sessions.findIndex((item) => item.id === session.id);

  if (index >= 0) sessions[index] = session;
  else sessions.push(session);

  writeSessions(sessions);
}

export function getDurationSeconds(session: ExamSession) {
  const end = session.endedAt ?? Date.now();
  return Math.max(0, Math.floor((end - session.startedAt) / 1000));
}

export function formatTime(totalSeconds: number) {
  const safeSeconds = Math.max(0, totalSeconds);
  const minutes = Math.floor(safeSeconds / 60);
  const seconds = safeSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}
