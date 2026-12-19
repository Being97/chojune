export const EXAM_DURATION_SECONDS = 30 * 60;
export const SESSION_STORAGE_KEY = "chojune-space-exam-sessions-v1";
export const CURRENT_SESSION_KEY = "chojune-space-exam-current-session-v1";

export function getRemainingSeconds(startedAt: number, now = Date.now()) {
  if (!Number.isFinite(startedAt)) return 0;
  return Math.min(EXAM_DURATION_SECONDS, Math.max(0,
    Math.ceil((startedAt + EXAM_DURATION_SECONDS * 1000 - now) / 1000),
  ));
}

export function getServerClockOffset(serverNow: unknown, receivedAt = Date.now()) {
  if (typeof serverNow !== "number" || !Number.isFinite(serverNow)) return 0;
  // Do not add request processing time: that could end the exam prematurely.
  return serverNow - receivedAt;
}

export function getSessionRemainingSeconds(session: ExamSession, now = Date.now()) {
  return getRemainingSeconds(session.startedAt, now + (session.serverClockOffsetMs ?? 0));
}

export type ExamStatus = "playing" | "completed" | "timeout";

export interface ExamSession {
  id: string;
  runToken?: string;
  teamName: string;
  startedAt: number;
  endedAt?: number;
  selectionCompletedAt?: number;
  leaderCompletedAt?: number;
  leaderInvitationDismissed?: boolean;
  serverClockOffsetMs?: number;
  status: ExamStatus;
  usedHints: string[];
  usedAnswers: string[];
}

export function readSessions(): ExamSession[] {
  if (typeof window === "undefined") return [];

  try {
    const value = window.localStorage.getItem(SESSION_STORAGE_KEY);
    const parsed: unknown = value ? JSON.parse(value) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is ExamSession => Boolean(item) &&
      typeof item.id === "string" && typeof item.teamName === "string" &&
      typeof item.startedAt === "number" && Number.isFinite(item.startedAt) &&
      [item.endedAt, item.selectionCompletedAt, item.leaderCompletedAt, item.serverClockOffsetMs]
        .every(value => value === undefined || (typeof value === "number" && Number.isFinite(value))) &&
      ["playing", "completed", "timeout"].includes(item.status) &&
      Array.isArray(item.usedHints) && item.usedHints.every((code: unknown) => typeof code === "string") &&
      Array.isArray(item.usedAnswers) && item.usedAnswers.every((code: unknown) => typeof code === "string"));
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
  const end = session.endedAt ?? (Date.now() + (session.serverClockOffsetMs ?? 0));
  return Math.max(0, Math.floor((end - session.startedAt) / 1000));
}

export function formatTime(totalSeconds: number) {
  const safeSeconds = Number.isFinite(totalSeconds) ? Math.max(0, Math.floor(totalSeconds)) : 0;
  const minutes = Math.floor(safeSeconds / 60);
  const seconds = safeSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}
