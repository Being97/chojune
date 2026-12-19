import { NextResponse } from "next/server";

export function stageSchemaErrorResponse(error: { code?: string; message?: string } | null) {
  if (!error || !["42703", "PGRST204"].includes(error.code ?? "") ||
    !/selection_completed_at|leader_completed_at/.test(error.message ?? "")) return null;
  return NextResponse.json({
    code: "EXAM_STAGE_SCHEMA_MISSING",
    error: "연결된 Supabase DB에 필수 인증 기록 컬럼이 없습니다. DB 설정을 적용해야 시험을 시작할 수 있습니다. 로컬 서버도 이 DB를 사용합니다.",
  }, { status: 503 });
}
