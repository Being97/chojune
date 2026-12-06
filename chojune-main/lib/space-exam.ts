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
  window.dispatchEvent(new Event("space-exam-update"));
}

export function upsertSession(session: ExamSession) {
  const sessions = readSessions();
  const index = sessions.findIndex((item) => item.id === session.id);

  if (index >= 0) sessions[index] = session;
  else sessions.push(session);

  writeSessions(sessions);
}

export function removeSession(id: string) {
  writeSessions(readSessions().filter((session) => session.id !== id));
}

export function getDurationSeconds(session: ExamSession) {
  const end = session.endedAt ?? Date.now();
  return Math.max(0, Math.floor((end - session.startedAt) / 1000));
}

export function getTimestamp() {
  return Date.now();
}

export function formatTime(totalSeconds: number) {
  const safeSeconds = Math.max(0, totalSeconds);
  const minutes = Math.floor(safeSeconds / 60);
  const seconds = safeSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function rankCompletedSessions(sessions: ExamSession[]) {
  return sessions
    .filter((session) => session.status === "completed")
    .sort(
      (a, b) =>
        a.usedAnswers.length - b.usedAnswers.length ||
        a.usedHints.length - b.usedHints.length ||
        getDurationSeconds(a) - getDurationSeconds(b),
    );
}

export function seedDemoSessions() {
  if (readSessions().length > 0) return;

  const now = Date.now();
  const demo: ExamSession[] = [
    {
      id: "demo-aurora",
      teamName: "오로라 원정대",
      startedAt: now - 421_000,
      endedAt: now,
      status: "completed",
      usedHints: ["mission-2"],
      usedAnswers: [],
    },
    {
      id: "demo-zero-g",
      teamName: "무중력 탐험대",
      startedAt: now - 738_000,
      endedAt: now,
      status: "completed",
      usedHints: [],
      usedAnswers: [],
    },
    {
      id: "demo-orbit",
      teamName: "궤도 개척자",
      startedAt: now - 318_000,
      endedAt: now,
      status: "completed",
      usedHints: [],
      usedAnswers: ["mission-3"],
    },
  ];

  writeSessions(demo);
}
