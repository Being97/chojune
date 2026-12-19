import { createHash, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { EXAM_DURATION_SECONDS } from "@/lib/space-exam";
import { stageSchemaErrorResponse } from "@/lib/space-exam-schema";
import { readAllExamPages } from "@/lib/space-exam-pages";

const PROJECT_NAME = "우주비행사 선발시험";
const TABLE_NAME = "escape_game_runs";
const ADMIN_FIELDS = "id, team_name, status, hint_count, answer_count, elapsed_tm, created_at, selection_completed_at, leader_completed_at";
// Server-only desk password, explicitly fixed for this event.
const ADMIN_PASSWORD = "7979";

function getServerConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret =
    process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !secret) return null;

  return {
    adminPassword: ADMIN_PASSWORD,
    supabase: createClient(url, secret, {
      auth: { persistSession: false, autoRefreshToken: false },
    }),
  };
}

function isAuthorized(request: Request, expectedPassword: string) {
  const authorization = request.headers.get("authorization") ?? "";
  const password = authorization.startsWith("Bearer ")
    ? authorization.slice("Bearer ".length)
    : "";
  const actual = createHash("sha256").update(password).digest();
  const expected = createHash("sha256").update(expectedPassword).digest();

  return timingSafeEqual(actual, expected);
}

function configErrorResponse() {
  return NextResponse.json(
    { error: "Supabase 서버 연결 환경 변수가 설정되지 않았습니다." },
    { status: 500 },
  );
}

function unauthorizedResponse() {
  return NextResponse.json(
    { error: "관리자 비밀번호가 올바르지 않습니다." },
    { status: 401 },
  );
}

// Password verification only. Does not read, create or modify game records.
export async function POST(request: Request) {
  if (!isAuthorized(request, ADMIN_PASSWORD)) return unauthorizedResponse();
  return NextResponse.json({ authorized: true }, { headers: { "Cache-Control": "no-store" } });
}

function mapRun(run: {
  id: number | string;
  team_name: string;
  status: "playing" | "completed" | "timeout";
  hint_count: number | null;
  answer_count: number | null;
  created_at: string;
  elapsed_tm: string | null;
  selection_completed_at: string | null;
  leader_completed_at: string | null;
}) {
  const startedAt = new Date(run.created_at).getTime();
  const endedAt = run.status === "playing" ? Date.now()
    : run.status === "timeout" ? startedAt + EXAM_DURATION_SECONDS * 1000
    : Date.parse(run.leader_completed_at ?? run.elapsed_tm ?? run.selection_completed_at ?? run.created_at);

  return {
    id: String(run.id),
    teamName: run.team_name,
    status: run.status,
    hintCount: run.hint_count ?? 0,
    answerCount: run.answer_count ?? 0,
    createdAt: run.created_at,
    selectionCompletedAt: run.selection_completed_at,
    leaderCompletedAt: run.leader_completed_at,
    durationSeconds:
      Number.isFinite(startedAt) && Number.isFinite(endedAt)
        ? Math.max(0, Math.floor((endedAt - startedAt) / 1000))
        : 0,
  };
}

export async function GET(request: Request) {
  try {
    const config = getServerConfig();
    if (!config) return configErrorResponse();
    if (!isAuthorized(request, config.adminPassword)) {
      return unauthorizedResponse();
    }

    const { data, error } = await readAllExamPages((from, to) => config.supabase
      .from(TABLE_NAME)
      .select(ADMIN_FIELDS, { count: "exact" })
      .eq("project", PROJECT_NAME)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to));

    if (error) {
      const schemaError = stageSchemaErrorResponse(error);
      if (schemaError) return schemaError;
      console.error("관리자 기록 조회 실패:", error);
      return NextResponse.json(
        { error: "게임 기록을 불러오지 못했습니다." },
        { status: 500 },
      );
    }

    return NextResponse.json(
      { runs: (data ?? []).map(mapRun), serverNow: Date.now() },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("관리자 기록 조회 API 오류:", error);
    return NextResponse.json(
      { error: "관리자 요청을 처리하지 못했습니다." },
      { status: 500 },
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const config = getServerConfig();
    if (!config) return configErrorResponse();
    if (!isAuthorized(request, config.adminPassword)) {
      return unauthorizedResponse();
    }

    const input = (await request.json()) as { id?: unknown };
    const id = typeof input.id === "string" ? input.id.trim() : "";
    if (!/^\d+$/.test(id)) {
      return NextResponse.json(
        { error: "올바른 게임 기록 ID가 필요합니다." },
        { status: 400 },
      );
    }

    const { data: current, error: readError } = await config.supabase
      .from(TABLE_NAME)
      .select(ADMIN_FIELDS)
      .eq("id", id)
      .eq("project", PROJECT_NAME)
      .single();

    if (readError || !current) {
      const schemaError = stageSchemaErrorResponse(readError);
      if (schemaError) return schemaError;
      return NextResponse.json(
        { error: "게임 기록을 찾을 수 없습니다." },
        { status: 404 },
      );
    }

    if (current.status !== "playing") {
      return NextResponse.json({ run: mapRun(current) });
    }

    const now = new Date();
    const startedAt = new Date(current.created_at).getTime();
    const hasTimedOut =
      !Number.isFinite(startedAt) ||
      now.getTime() - startedAt >= EXAM_DURATION_SECONDS * 1000;
    const status = hasTimedOut ? "timeout" : "completed";

    const { data, error } = await config.supabase
      .from(TABLE_NAME)
      .update({ status, elapsed_tm: hasTimedOut && Number.isFinite(startedAt)
        ? new Date(startedAt + EXAM_DURATION_SECONDS * 1000).toISOString() : now.toISOString() })
      .eq("id", id)
      .eq("project", PROJECT_NAME)
      .eq("status", "playing")
      .select(ADMIN_FIELDS)
      .maybeSingle();

    if (error) {
      console.error("관리자 완료 처리 실패:", error);
      return NextResponse.json(
        { error: "완료 상태를 저장하지 못했습니다." },
        { status: 500 },
      );
    }

    if (!data) {
      return NextResponse.json(
        { error: "다른 요청에서 상태가 먼저 변경되었습니다." },
        { status: 409 },
      );
    }

    return NextResponse.json({ run: mapRun(data) });
  } catch (error) {
    console.error("관리자 완료 처리 API 오류:", error);
    return NextResponse.json(
      { error: "관리자 요청을 처리하지 못했습니다." },
      { status: 500 },
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const config = getServerConfig();
    if (!config) return configErrorResponse();
    if (!isAuthorized(request, config.adminPassword)) {
      return unauthorizedResponse();
    }

    const input = (await request.json()) as { id?: unknown; all?: unknown };
    const id = typeof input.id === "string" ? input.id.trim() : "";
    const deleteAll = input.all === true;

    if (!deleteAll && !/^\d+$/.test(id)) {
      return NextResponse.json(
        { error: "삭제할 게임 기록을 확인할 수 없습니다." },
        { status: 400 },
      );
    }

    let query = config.supabase
      .from(TABLE_NAME)
      .delete()
      .eq("project", PROJECT_NAME);

    if (!deleteAll) query = query.eq("id", id);

    const { data, error } = await query.select("id");
    if (error) {
      console.error("관리자 기록 삭제 실패:", error);
      return NextResponse.json(
        { error: "게임 기록을 삭제하지 못했습니다." },
        { status: 500 },
      );
    }

    return NextResponse.json({ deletedCount: data?.length ?? 0 });
  } catch (error) {
    console.error("관리자 기록 삭제 API 오류:", error);
    return NextResponse.json(
      { error: "관리자 요청을 처리하지 못했습니다." },
      { status: 500 },
    );
  }
}
